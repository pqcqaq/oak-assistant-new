import * as fs from 'node:fs';
import * as path from 'node:path';
import * as ts from 'typescript';
import type {
    ComponentKind,
    ComponentMetadata,
    ComponentProp,
    FileSystemLike,
} from '../types';

const CONFIG_FILE_NAMES = [
    'index.config.ts',
    'index.config.tsx',
    'index.config.js',
    'index.config.jsx',
];

const COMPONENT_SOURCE_EXTENSIONS = [
    '.ts',
    '.tsx',
    '.js',
    '.jsx',
];

interface ConfiguredComponentOptions {
    fileSystem?: FileSystemLike;
    workspaceRootPath?: string;
}

interface PackageRequest {
    packageName: string;
    subPath: string;
}

function getPropertyName(node: ts.PropertyName | undefined): string | undefined {
    if (!node) {
        return undefined;
    }
    if (ts.isIdentifier(node) || ts.isStringLiteral(node)) {
        return node.text;
    }
    return undefined;
}

function unwrapExpression(expression: ts.Expression): ts.Expression {
    let current = expression;
    while (
        ts.isParenthesizedExpression(current) ||
        ts.isAsExpression(current) ||
        ts.isTypeAssertionExpression(current) ||
        ts.isSatisfiesExpression(current)
    ) {
        current = current.expression;
    }
    return current;
}

function getObjectLiteralProperty(
    objectLiteral: ts.ObjectLiteralExpression,
    propertyName: string
): ts.Expression | undefined {
    const property = objectLiteral.properties.find((entry) => (
        ts.isPropertyAssignment(entry) &&
        getPropertyName(entry.name) === propertyName
    ));
    return property && ts.isPropertyAssignment(property)
        ? unwrapExpression(property.initializer)
        : undefined;
}

function findUsingComponentsObject(
    sourceFile: ts.SourceFile
): ts.ObjectLiteralExpression | undefined {
    let result: ts.ObjectLiteralExpression | undefined;

    function inspectConfigObject(objectLiteral: ts.ObjectLiteralExpression): void {
        const mp = getObjectLiteralProperty(objectLiteral, 'mp');
        if (!mp || !ts.isObjectLiteralExpression(mp)) {
            return;
        }
        const usingComponents = getObjectLiteralProperty(mp, 'usingComponents');
        if (usingComponents && ts.isObjectLiteralExpression(usingComponents)) {
            result = usingComponents;
        }
    }

    function visit(node: ts.Node): void {
        if (result) {
            return;
        }
        if (
            ts.isCallExpression(node) &&
            node.arguments.length > 0
        ) {
            const config = unwrapExpression(node.arguments[0]);
            if (ts.isObjectLiteralExpression(config)) {
                inspectConfigObject(config);
            }
        }
        ts.forEachChild(node, visit);
    }

    visit(sourceFile);
    return result;
}

function collectUsingComponents(
    source: string,
    configFilePath: string
): Array<{ request: string; tagName: string }> {
    const sourceFile = ts.createSourceFile(
        configFilePath,
        source,
        ts.ScriptTarget.Latest,
        true,
        /\.[jt]sx$/iu.test(configFilePath)
            ? ts.ScriptKind.TSX
            : /\.js$/iu.test(configFilePath)
                ? ts.ScriptKind.JS
                : ts.ScriptKind.TS
    );
    const usingComponents = findUsingComponentsObject(sourceFile);
    if (!usingComponents) {
        return [];
    }
    return usingComponents.properties.flatMap((property) => {
        if (!ts.isPropertyAssignment(property)) {
            return [];
        }
        const tagName = getPropertyName(property.name);
        const initializer = unwrapExpression(property.initializer);
        if (
            !tagName ||
            !(ts.isStringLiteral(initializer) || ts.isNoSubstitutionTemplateLiteral(initializer))
        ) {
            return [];
        }
        return [{
            request: initializer.text,
            tagName,
        }];
    });
}

function findWechatComponentObject(
    sourceFile: ts.SourceFile
): ts.ObjectLiteralExpression | undefined {
    let result: ts.ObjectLiteralExpression | undefined;
    function visit(node: ts.Node): void {
        if (
            ts.isCallExpression(node) &&
            ts.isIdentifier(node.expression) &&
            node.expression.text === 'Component' &&
            node.arguments.length > 0
        ) {
            const options = unwrapExpression(node.arguments[0]);
            if (ts.isObjectLiteralExpression(options)) {
                result = options;
                return;
            }
        }
        ts.forEachChild(node, visit);
    }
    visit(sourceFile);
    return result;
}

function getWechatComponentType(expression: ts.Expression): string | undefined {
    const value = unwrapExpression(expression);
    if (!ts.isIdentifier(value)) {
        return undefined;
    }
    const types: Record<string, string> = {
        Array: 'array',
        Boolean: 'boolean',
        Number: 'number',
        Object: 'object',
        String: 'string',
    };
    return types[value.text];
}

function getWechatComponentValues(
    expression: ts.Expression
): Array<{ name: string }> {
    const value = unwrapExpression(expression);
    if (!ts.isObjectLiteralExpression(value)) {
        return [];
    }
    const options = getObjectLiteralProperty(value, 'options');
    if (!options || !ts.isArrayLiteralExpression(options)) {
        return [];
    }
    return options.elements.flatMap((entry) => (
        ts.isStringLiteral(entry) || ts.isNoSubstitutionTemplateLiteral(entry)
            ? [{ name: entry.text }]
            : []
    ));
}

function readStaticStringArray(
    expression: ts.Expression | undefined
): string[] {
    const value = expression && unwrapExpression(expression);
    if (!value || !ts.isArrayLiteralExpression(value)) {
        return [];
    }
    return value.elements.flatMap((entry) => (
        ts.isStringLiteral(entry) || ts.isNoSubstitutionTemplateLiteral(entry)
            ? [entry.text]
            : []
    ));
}

function extractNativeComponentProperties(
    sourcePath: string,
    fileSystem: FileSystemLike
): { externalClasses: string[]; props: ComponentProp[] } {
    if (!fileSystem.readFileSync) {
        return { externalClasses: [], props: [] };
    }
    let source: string;
    try {
        source = fileSystem.readFileSync(sourcePath, 'utf8');
    } catch (_error) {
        return { externalClasses: [], props: [] };
    }
    const sourceFile = ts.createSourceFile(
        sourcePath,
        source,
        ts.ScriptTarget.Latest,
        true,
        ts.ScriptKind.JS
    );
    const options = findWechatComponentObject(sourceFile);
    if (!options) {
        return { externalClasses: [], props: [] };
    }
    const properties = getObjectLiteralProperty(options, 'properties');
    const props = properties && ts.isObjectLiteralExpression(properties)
        ? properties.properties.flatMap((property): ComponentProp[] => {
            if (!ts.isPropertyAssignment(property)) {
                return [];
            }
            const name = getPropertyName(property.name);
            if (!name) {
                return [];
            }
            const initializer = unwrapExpression(property.initializer);
            const declaredType = ts.isObjectLiteralExpression(initializer)
                ? getObjectLiteralProperty(initializer, 'type')
                : undefined;
            const type = getWechatComponentType(initializer) || (
                declaredType ? getWechatComponentType(declaredType) : undefined
            );
            return [{
                name,
                type,
                values: getWechatComponentValues(initializer),
            }];
        })
        : [];
    return {
        externalClasses: readStaticStringArray(
            getObjectLiteralProperty(options, 'externalClasses')
        ),
        props,
    };
}

function findSiblingComponentConfigPath(
    templateFilePath: string,
    fileSystem: FileSystemLike = fs
): string | undefined {
    const directory = path.dirname(templateFilePath);
    return CONFIG_FILE_NAMES
        .map((fileName) => path.join(directory, fileName))
        .find((filePath) => fileSystem.existsSync(filePath));
}

function readPackageName(
    directory: string,
    fileSystem: FileSystemLike
): string | undefined {
    const packageJsonPath = path.join(directory, 'package.json');
    if (!fileSystem.existsSync(packageJsonPath) || !fileSystem.readFileSync) {
        return undefined;
    }
    try {
        const packageJson = JSON.parse(
            fileSystem.readFileSync(packageJsonPath, 'utf8')
        ) as { name?: unknown };
        return typeof packageJson.name === 'string'
            ? packageJson.name
            : undefined;
    } catch (_error) {
        return undefined;
    }
}

function getAncestorDirectories(directory: string): string[] {
    const directories: string[] = [];
    let current = path.resolve(directory);
    while (true) {
        directories.push(current);
        const parent = path.dirname(current);
        if (parent === current) {
            return directories;
        }
        current = parent;
    }
}

function findNearestPackageRoot(
    templateFilePath: string,
    fileSystem: FileSystemLike
): string | undefined {
    return getAncestorDirectories(path.dirname(templateFilePath)).find((directory) => (
        Boolean(readPackageName(directory, fileSystem))
    ));
}

function parsePackageRequest(request: string): PackageRequest | undefined {
    if (request.startsWith('@project/')) {
        return undefined;
    }
    const segments = request.split('/').filter(Boolean);
    if (!segments.length) {
        return undefined;
    }
    if (segments[0].startsWith('@oak-') || segments[0] === '@oak') {
        return {
            packageName: segments[0].slice(1),
            subPath: segments.slice(1).join('/'),
        };
    }
    if (segments[0].startsWith('@')) {
        if (segments.length < 2) {
            return undefined;
        }
        return {
            packageName: `${segments[0]}/${segments[1]}`,
            subPath: segments.slice(2).join('/'),
        };
    }
    if (request.startsWith('.') || request.startsWith('/')) {
        return undefined;
    }
    return {
        packageName: segments[0],
        subPath: segments.slice(1).join('/'),
    };
}

function findPackageRoot(
    packageName: string,
    templateFilePath: string,
    projectRootPath: string | undefined,
    workspaceRootPath: string | undefined,
    fileSystem: FileSystemLike
): string | undefined {
    if (
        projectRootPath &&
        readPackageName(projectRootPath, fileSystem) === packageName
    ) {
        return projectRootPath;
    }
    const roots = new Set<string>([
        ...getAncestorDirectories(path.dirname(templateFilePath)),
        ...(projectRootPath ? getAncestorDirectories(projectRootPath) : []),
        ...(workspaceRootPath ? getAncestorDirectories(workspaceRootPath) : []),
    ]);
    const packageSegments = packageName.split('/');
    return Array.from(roots)
        .map((root) => path.join(root, 'node_modules', ...packageSegments))
        .find((candidate) => fileSystem.existsSync(
            path.join(candidate, 'package.json')
        ));
}

function findComponentSourceFile(
    candidates: readonly string[],
    fileSystem: FileSystemLike
): string | undefined {
    for (const candidate of candidates) {
        const extension = path.extname(candidate);
        if (extension && fileSystem.existsSync(candidate)) {
            return candidate;
        }
        for (const sourceExtension of COMPONENT_SOURCE_EXTENSIONS) {
            const sourceCandidate = `${candidate}${sourceExtension}`;
            if (fileSystem.existsSync(sourceCandidate)) {
                return sourceCandidate;
            }
        }
        for (const sourceExtension of COMPONENT_SOURCE_EXTENSIONS) {
            const indexCandidate = path.join(candidate, `index${sourceExtension}`);
            if (fileSystem.existsSync(indexCandidate)) {
                return indexCandidate;
            }
        }
    }
    return undefined;
}

function resolveConfiguredComponentSource(
    request: string,
    templateFilePath: string,
    options: ConfiguredComponentOptions
): string | undefined {
    const fileSystem = options.fileSystem || fs;
    const projectRootPath = findNearestPackageRoot(templateFilePath, fileSystem);
    if (request.startsWith('.')) {
        return findComponentSourceFile([
            path.resolve(path.dirname(templateFilePath), request),
        ], fileSystem);
    }
    if (request.startsWith('/')) {
        const root = projectRootPath || options.workspaceRootPath;
        return root
            ? findComponentSourceFile([
                path.join(root, request.replace(/^\/+/, '')),
                path.join(root, 'src', request.replace(/^\/+/, '')),
            ], fileSystem)
            : undefined;
    }
    if (request.startsWith('@project/')) {
        const root = projectRootPath || options.workspaceRootPath;
        const subPath = request.slice('@project/'.length);
        return root
            ? findComponentSourceFile([
                path.join(root, 'src', subPath),
                path.join(root, subPath),
            ], fileSystem)
            : undefined;
    }
    const packageRequest = parsePackageRequest(request);
    if (!packageRequest) {
        return undefined;
    }
    const packageRootPath = findPackageRoot(
        packageRequest.packageName,
        templateFilePath,
        projectRootPath,
        options.workspaceRootPath,
        fileSystem
    );
    if (!packageRootPath) {
        return undefined;
    }
    return findComponentSourceFile([
        path.join(packageRootPath, 'src', packageRequest.subPath),
        path.join(packageRootPath, packageRequest.subPath),
        path.join(packageRootPath, 'es', packageRequest.subPath),
        path.join(packageRootPath, 'lib', packageRequest.subPath),
    ], fileSystem);
}

function inferComponentKind(
    request: string,
    sourcePath: string | undefined
): ComponentKind {
    const normalized = `${request} ${sourcePath || ''}`.replace(/\\/gu, '/');
    if (normalized.includes('/miniprogram_npm/')) {
        return 'native';
    }
    return normalized.includes('/components/')
        ? 'oak'
        : 'native';
}

function loadConfiguredComponents(
    templateFilePath: string,
    options: ConfiguredComponentOptions = {}
): ComponentMetadata[] {
    const fileSystem = options.fileSystem || fs;
    const configFilePath = findSiblingComponentConfigPath(
        templateFilePath,
        fileSystem
    );
    if (!configFilePath || !fileSystem.readFileSync) {
        return [];
    }
    let source: string;
    try {
        source = fileSystem.readFileSync(configFilePath, 'utf8');
    } catch (_error) {
        return [];
    }
    return collectUsingComponents(source, configFilePath).map((component) => {
        const sourcePath = resolveConfiguredComponentSource(
            component.request,
            templateFilePath,
            options
        );
        const componentKind = inferComponentKind(component.request, sourcePath);
        const nativeProperties = componentKind === 'native' && sourcePath
            ? extractNativeComponentProperties(sourcePath, fileSystem)
            : { externalClasses: [], props: [] };
        return {
            componentKind,
            componentPath: component.request,
            externalClasses: nativeProperties.externalClasses,
            props: nativeProperties.props,
            sourcePath,
            tagName: component.tagName,
        };
    });
}

export {
    collectUsingComponents,
    findSiblingComponentConfigPath,
    inferComponentKind,
    loadConfiguredComponents,
    parsePackageRequest,
    resolveConfiguredComponentSource,
};

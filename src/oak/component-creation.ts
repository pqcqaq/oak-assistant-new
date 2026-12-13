import * as fs from 'node:fs';
import * as path from 'node:path';

type OakComponentSourceKind = 'components' | 'pages';
type OakComponentPlatform = 'webPc' | 'miniProgram' | 'native' | 'desktop';
type OakComponentCreationErrorCode =
    | 'invalid-target'
    | 'invalid-component-path'
    | 'invalid-entity'
    | 'missing-platform'
    | 'target-exists';

type JsonObject = Record<string, unknown>;

interface PackageJson {
    name?: string;
    dependencies?: Record<string, string>;
    devDependencies?: Record<string, string>;
    optionalDependencies?: Record<string, string>;
    peerDependencies?: Record<string, string>;
    oak?: JsonObject;
}

interface OakComponentCreationContext {
    projectRoot: string;
    sourceKind: OakComponentSourceKind;
    sourceRoot: string;
    selectedDirectory: string;
}

interface OakEntityCandidate {
    entityName?: string;
    packageName?: string;
    sourcePath?: string;
    virtual: boolean;
}

interface OakComponentCreationRequestBase {
    componentPath: string;
    platforms: OakComponentPlatform[];
}

interface OakEntityComponentCreationRequest extends OakComponentCreationRequestBase {
    entityName: string;
    isList: boolean;
}

interface OakVirtualComponentCreationRequest extends OakComponentCreationRequestBase {
    entityName?: undefined;
    isList?: never;
}

type OakComponentCreationRequest =
    | OakEntityComponentCreationRequest
    | OakVirtualComponentCreationRequest;

interface OakComponentFile {
    fileName: string;
    content: string;
}

interface OakComponentCreationPlan {
    componentName: string;
    componentPath: string;
    files: OakComponentFile[];
}

interface OakComponentCreationResult extends OakComponentCreationPlan {
    createdFiles: string[];
}

class OakComponentCreationError extends Error {
    readonly code: OakComponentCreationErrorCode;

    constructor(code: OakComponentCreationErrorCode, message: string) {
        super(message);
        this.name = 'OakComponentCreationError';
        this.code = code;
    }
}

const PLATFORM_ORDER: OakComponentPlatform[] = [
    'webPc',
    'miniProgram',
    'native',
    'desktop',
];

function isObject(value: unknown): value is JsonObject {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readPackageJson(packageRoot: string): PackageJson | undefined {
    const packageFilePath = path.join(packageRoot, 'package.json');
    try {
        const parsed: unknown = JSON.parse(fs.readFileSync(packageFilePath, 'utf8'));
        return isObject(parsed) ? parsed as PackageJson : undefined;
    } catch (_error) {
        return undefined;
    }
}

function normalizeForComparison(filePath: string): string {
    const normalized = path.resolve(filePath);
    return process.platform === 'win32' ? normalized.toLowerCase() : normalized;
}

function isPathInside(filePath: string, parentPath: string): boolean {
    const normalizedFile = normalizeForComparison(filePath);
    const normalizedParent = normalizeForComparison(parentPath);
    const relative = path.relative(normalizedParent, normalizedFile);
    return relative === '' || (
        relative !== '..'
        && !relative.startsWith(`..${path.sep}`)
        && !path.isAbsolute(relative)
    );
}

function getStringRecord(value: unknown): Record<string, string> {
    if (!isObject(value)) {
        return {};
    }
    return Object.fromEntries(
        Object.entries(value).filter((entry): entry is [string, string] => (
            typeof entry[1] === 'string'
        ))
    );
}

function getOakBusinessDependencyNames(packageJson: PackageJson): string[] {
    const oak = packageJson.oak;
    const business = isObject(oak?.business) ? oak.business : undefined;
    const dependencies = business?.dependencies;
    if (Array.isArray(dependencies)) {
        return dependencies.filter((value): value is string => typeof value === 'string');
    }
    return isObject(dependencies) ? Object.keys(dependencies) : [];
}

function getDependencyNames(packageJson: PackageJson): string[] {
    return Array.from(new Set([
        ...Object.keys(getStringRecord(packageJson.dependencies)),
        ...Object.keys(getStringRecord(packageJson.devDependencies)),
        ...Object.keys(getStringRecord(packageJson.optionalDependencies)),
        ...Object.keys(getStringRecord(packageJson.peerDependencies)),
        ...getOakBusinessDependencyNames(packageJson),
    ])).sort((left, right) => left.localeCompare(right, 'en'));
}

function isOakPackage(packageJson: PackageJson | undefined): boolean {
    if (!packageJson) {
        return false;
    }
    const oak = packageJson.oak;
    if (!isObject(oak)) {
        return false;
    }
    const business = isObject(oak.business) ? oak.business : undefined;
    return oak.package === true || oak.isLib === true || business?.module === true;
}

function isOakProject(projectRoot: string): boolean {
    if (fs.existsSync(path.join(projectRoot, 'oak.config.ts')) || fs.existsSync(path.join(projectRoot, 'oak.config.json'))) {
        return true;
    }
    const packageJson = readPackageJson(projectRoot);
    if (isOakPackage(packageJson)) {
        return true;
    }
    if (!packageJson) {
        return false;
    }
    const dependencyNames = getDependencyNames(packageJson);
    return dependencyNames.some((name) => (
        name === '@xuchangzju/oak-cli'
        || name.startsWith('@oak-')
        || name.startsWith('oak-')
    ));
}

function resolveOakComponentCreationTarget(
    selectedDirectory: string
): OakComponentCreationContext | undefined {
    const resolvedSelected = path.resolve(selectedDirectory);
    const selected = fs.statSync(resolvedSelected, { throwIfNoEntry: false });
    if (selected && !selected.isDirectory()) return undefined;

    let current = resolvedSelected;
    while (true) {
        if (isOakProject(current)) {
            for (const sourceKind of ['components', 'pages'] as const) {
                const sourceRoot = path.join(current, 'src', sourceKind);
                // The CLI can create the first component before the source root exists.
                if (selected ? isPathInside(resolvedSelected, sourceRoot) : resolvedSelected === sourceRoot) {
                    return {
                        projectRoot: current,
                        selectedDirectory: resolvedSelected,
                        sourceKind,
                        sourceRoot,
                    };
                }
            }
        }
        const parent = path.dirname(current);
        if (parent === current) {
            return undefined;
        }
        current = parent;
    }
}

function resolveInstalledPackageRoot(
    ownerRoot: string,
    packageName: string
): string | undefined {
    const packageSegments = packageName.split('/');
    let current = path.resolve(ownerRoot);
    while (true) {
        const candidate = path.join(current, 'node_modules', ...packageSegments);
        if (fs.existsSync(path.join(candidate, 'package.json'))) {
            return candidate;
        }
        const parent = path.dirname(current);
        if (parent === current) {
            return undefined;
        }
        current = parent;
    }
}

function getEntityDirectory(packageRoot: string): string | undefined {
    for (const relativePath of [
        path.join('src', 'entities'),
        path.join('es', 'entities'),
        path.join('lib', 'entities'),
    ]) {
        const candidate = path.join(packageRoot, relativePath);
        try {
            if (fs.statSync(candidate).isDirectory()) {
                return candidate;
            }
        } catch (_error) {
            // A published Oak package may expose only one of these layouts.
        }
    }
    return undefined;
}

function lowerFirst(value: string): string {
    return value ? `${value[0].toLowerCase()}${value.slice(1)}` : value;
}

function getEntityNameFromFile(fileName: string): string | undefined {
    const baseName = fileName
        .replace(/\.d\.ts$/u, '')
        .replace(/\.(?:ts|js)$/u, '');
    if (
        baseName === fileName
        || baseName === 'index'
        || baseName === 'EntityDict'
        || baseName.startsWith('_')
        || !/^[A-Za-z_$][A-Za-z0-9_$]*$/u.test(baseName)
    ) {
        return undefined;
    }
    return lowerFirst(baseName);
}

function collectPackageEntityCandidates(
    packageRoot: string,
    packageName: string | undefined
): OakEntityCandidate[] {
    const entityDirectory = getEntityDirectory(packageRoot);
    if (!entityDirectory) {
        return [];
    }
    return fs.readdirSync(entityDirectory, { withFileTypes: true })
        .filter((entry) => entry.isFile())
        .map((entry) => ({
            entry,
            entityName: getEntityNameFromFile(entry.name),
        }))
        .filter((entry): entry is { entry: fs.Dirent; entityName: string } => (
            Boolean(entry.entityName)
        ))
        .map(({ entry, entityName }) => ({
            entityName,
            packageName,
            sourcePath: path.join(entityDirectory, entry.name),
            virtual: false,
        }));
}

function discoverOakEntityCandidates(
    context: OakComponentCreationContext
): OakEntityCandidate[] {
    const projectPackage = readPackageJson(context.projectRoot);
    const candidates = new Map<string, OakEntityCandidate>();
    const addCandidates = (values: OakEntityCandidate[]) => {
        values.forEach((candidate) => {
            if (candidate.entityName && !candidates.has(candidate.entityName)) {
                candidates.set(candidate.entityName, candidate);
            }
        });
    };
    addCandidates(collectPackageEntityCandidates(
        context.projectRoot,
        projectPackage?.name
    ));

    const queue = getDependencyNames(projectPackage || {}).map((packageName) => ({
        ownerRoot: context.projectRoot,
        packageName,
    }));
    const visited = new Set<string>();
    while (queue.length) {
        const next = queue.shift()!;
        const packageRoot = resolveInstalledPackageRoot(
            next.ownerRoot,
            next.packageName
        );
        if (!packageRoot) {
            continue;
        }
        let identity = normalizeForComparison(packageRoot);
        try {
            identity = normalizeForComparison(fs.realpathSync(packageRoot));
        } catch (_error) {
            // Keep the resolved logical package path when realpath is unavailable.
        }
        if (visited.has(identity)) {
            continue;
        }
        visited.add(identity);
        const packageJson = readPackageJson(packageRoot);
        const packageCandidates = collectPackageEntityCandidates(
            packageRoot,
            packageJson?.name || next.packageName
        );
        addCandidates(packageCandidates);
        if (isOakPackage(packageJson) || packageCandidates.length > 0) {
            getDependencyNames(packageJson || {}).forEach((packageName) => {
                queue.push({ ownerRoot: packageRoot, packageName });
            });
        }
    }

    return [
        { virtual: true },
        ...Array.from(candidates.values()).sort((left, right) => (
            String(left.entityName).localeCompare(String(right.entityName), 'en')
        )),
    ];
}

function getComponentPathSegments(componentPath: string): string[] {
    const normalized = String(componentPath || '').trim().replace(/\\/gu, '/');
    if (!normalized || normalized.startsWith('/') || /^[A-Za-z]:\//u.test(normalized)) {
        throw new OakComponentCreationError(
            'invalid-component-path',
            'The component path must be relative.'
        );
    }
    const segments = normalized.split('/');
    if (segments.some((segment) => (
        !segment
        || segment === '.'
        || segment === '..'
        || !/^[A-Za-z][A-Za-z0-9_-]*$/u.test(segment)
    ))) {
        throw new OakComponentCreationError(
            'invalid-component-path',
            'The component path contains an invalid segment.'
        );
    }
    return segments;
}

function normalizeOakComponentName(componentPath: string): string {
    return getComponentPathSegments(componentPath)
        .flatMap((segment) => segment.split(/[-_]+/u))
        .filter(Boolean)
        .map((segment) => `${segment[0].toUpperCase()}${segment.slice(1)}`)
        .join('');
}

function createIndexSource(request: OakComponentCreationRequest): string {
    if (request.entityName === undefined) {
        return 'export default OakComponent({});\n';
    }
    const lines = ['export default OakComponent({'];
    lines.push(`    entity: '${request.entityName}',`);
    lines.push(`    isList: ${request.isList ? 'true' : 'false'},`);
    lines.push(
        '    projection: {',
        '        id: 1,',
        '    },'
    );
    lines.push('});', '');
    return lines.join('\n');
}

function createLocaleFiles(componentName: string): OakComponentFile[] {
    const content = `${JSON.stringify({ title: componentName }, null, 4)}\n`;
    return ['zh_CN', 'en_US'].map((locale) => ({
        fileName: `locales/${locale}.json`,
        content,
    }));
}

function createConfigSource(
    sourceKind: OakComponentSourceKind,
    miniProgram: boolean
): string {
    const factory = sourceKind === 'pages'
        ? 'CreatePageConfig'
        : 'CreateComponentConfig';
    const lines = [
        `import { ${factory} } from '@oak-frontend-base/config';`,
        '',
        `export default ${factory}({`,
    ];
    if (miniProgram) {
        lines.push('    mp: {},');
    }
    lines.push('});', '');
    return lines.join('\n');
}

function createWebPcFiles(componentName: string): OakComponentFile[] {
    return [{
        fileName: 'web.pc.tsx',
        content: [
            "import React from 'react';",
            "import Styles from './web.pc.module.less';",
            '',
            `export default function ${componentName}(props) {`,
            '    const { t } = props.methods;',
            '',
            '    return (',
            "        <div className={Styles.container}>{t('title')}</div>",
            '    );',
            '}',
            '',
        ].join('\n'),
    }, {
        fileName: 'web.pc.module.less',
        content: [
            '.container {',
            '    display: flex;',
            '    align-items: center;',
            '    min-height: 100%;',
            '}',
            '',
        ].join('\n'),
    }];
}

function createMiniProgramFiles(): OakComponentFile[] {
    return [{
        fileName: 'index.xml',
        content: '<view class="container">{{t(\'title\')}}</view>\n',
    }, {
        fileName: 'index.less',
        content: [
            '.container {',
            '    display: flex;',
            '    align-items: center;',
            '    min-height: 100%;',
            '}',
            '',
        ].join('\n'),
    }];
}

function createNativeFiles(componentName: string): OakComponentFile[] {
    return [{
        fileName: 'render.native.tsx',
        content: [
            "import React from 'react';",
            "import { Text, View } from 'react-native';",
            "import Styles from './render.native.scss';",
            '',
            `export default function ${componentName}(props) {`,
            '    const { t } = props.methods;',
            '',
            '    return (',
            '        <View style={Styles.container}>',
            "            <Text>{t('title')}</Text>",
            '        </View>',
            '    );',
            '}',
            '',
        ].join('\n'),
    }, {
        fileName: 'render.native.scss',
        content: [
            '.container {',
            '    flex: 1;',
            '    align-items: center;',
            '    justify-content: center;',
            '}',
            '',
        ].join('\n'),
    }];
}

function createDesktopFiles(componentName: string): OakComponentFile[] {
    return [{
        fileName: 'render.desktop.tsx',
        content: [
            "import React from 'react';",
            "import Styles from './render.desktop.module.less';",
            '',
            `export default function ${componentName}(props) {`,
            '    const { t } = props.methods;',
            '',
            '    return (',
            "        <div className={Styles.container}>{t('title')}</div>",
            '    );',
            '}',
            '',
        ].join('\n'),
    }, {
        fileName: 'render.desktop.module.less',
        content: [
            '.container {',
            '    display: flex;',
            '    align-items: center;',
            '    min-height: 100%;',
            '}',
            '',
        ].join('\n'),
    }];
}

function createOakComponentPlan(
    context: OakComponentCreationContext,
    request: OakComponentCreationRequest
): OakComponentCreationPlan {
    const resolvedContext = resolveOakComponentCreationTarget(context.selectedDirectory);
    if (
        !resolvedContext
        || normalizeForComparison(resolvedContext.projectRoot) !==
            normalizeForComparison(context.projectRoot)
        || resolvedContext.sourceKind !== context.sourceKind
    ) {
        throw new OakComponentCreationError(
            'invalid-target',
            'The selected directory is not an Oak components or pages directory.'
        );
    }
    const segments = getComponentPathSegments(request.componentPath);
    if (
        request.entityName !== undefined
        && !/^[A-Za-z_$][A-Za-z0-9_$]*$/u.test(request.entityName)
    ) {
        throw new OakComponentCreationError('invalid-entity', 'The entity name is invalid.');
    }
    const platforms = Array.from(new Set(request.platforms));
    if (!platforms.length || platforms.some((value) => !PLATFORM_ORDER.includes(value))) {
        throw new OakComponentCreationError(
            'missing-platform',
            'At least one supported platform is required.'
        );
    }
    const componentPath = path.resolve(context.selectedDirectory, ...segments);
    if (!isPathInside(componentPath, context.sourceRoot)) {
        throw new OakComponentCreationError(
            'invalid-component-path',
            'The component path escapes the selected source root.'
        );
    }
    if (fs.existsSync(componentPath)) {
        throw new OakComponentCreationError(
            'target-exists',
            `The target already exists: ${componentPath}`
        );
    }
    const componentName = normalizeOakComponentName(request.componentPath);
    const files: OakComponentFile[] = [{
        fileName: 'index.ts',
        content: createIndexSource(request),
    }, {
        fileName: 'index.config.ts',
        content: createConfigSource(
            context.sourceKind,
            platforms.includes('miniProgram')
        ),
    }, ...createLocaleFiles(componentName)];
    PLATFORM_ORDER.forEach((platform) => {
        if (!platforms.includes(platform)) {
            return;
        }
        if (platform === 'webPc') {
            files.push(...createWebPcFiles(componentName));
        } else if (platform === 'miniProgram') {
            files.push(...createMiniProgramFiles());
        } else if (platform === 'native') {
            files.push(...createNativeFiles(componentName));
        } else {
            files.push(...createDesktopFiles(componentName));
        }
    });
    return { componentName, componentPath, files };
}

function createOakComponent(
    context: OakComponentCreationContext,
    request: OakComponentCreationRequest
): OakComponentCreationResult {
    const plan = createOakComponentPlan(context, request);
    const createdFiles: string[] = [];
    const createdDirectories = new Set<string>();
    const ensureDirectory = (directoryPath: string): void => {
        const missingDirectories: string[] = [];
        let current = directoryPath;
        while (!fs.existsSync(current)) {
            missingDirectories.push(current);
            current = path.dirname(current);
        }
        fs.mkdirSync(directoryPath, { recursive: true });
        missingDirectories.forEach((directory) => createdDirectories.add(directory));
    };
    try {
        ensureDirectory(plan.componentPath);
        plan.files.forEach((file) => {
            const filePath = path.resolve(plan.componentPath, file.fileName);
            if (
                filePath === path.resolve(plan.componentPath)
                || !isPathInside(filePath, plan.componentPath)
            ) {
                throw new OakComponentCreationError(
                    'invalid-component-path',
                    `The generated file path is invalid: ${file.fileName}`
                );
            }
            ensureDirectory(path.dirname(filePath));
            fs.writeFileSync(filePath, file.content, { encoding: 'utf8', flag: 'wx' });
            createdFiles.push(filePath);
        });
    } catch (error) {
        createdFiles.reverse().forEach((filePath) => {
            try {
                fs.unlinkSync(filePath);
            } catch (_rollbackError) {
                // Preserve the original write failure.
            }
        });
        Array.from(createdDirectories)
            .sort((left, right) => right.length - left.length)
            .forEach((directory) => {
                try {
                    fs.rmdirSync(directory);
                } catch (_rollbackError) {
                    // A non-empty directory is left intact rather than removed recursively.
                }
            });
        throw error;
    }
    return { ...plan, createdFiles };
}

export {
    OakComponentCreationError,
    PLATFORM_ORDER,
    createOakComponent,
    createOakComponentPlan,
    discoverOakEntityCandidates,
    isOakProject,
    normalizeOakComponentName,
    resolveOakComponentCreationTarget,
};

export type {
    OakComponentCreationContext,
    OakComponentCreationRequest,
    OakComponentCreationResult,
    OakComponentFile,
    OakComponentPlatform,
    OakEntityCandidate,
};

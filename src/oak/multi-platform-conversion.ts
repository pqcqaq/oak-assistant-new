import * as fs from 'node:fs';
import * as path from 'node:path';
import * as ts from 'typescript';

type MultiPlatformPlatform = 'web' | 'mp' | 'native' | 'backend';
type MultiPlatformLayout = 'directory' | 'flat';

type MultiPlatformConversionErrorCode =
    | 'invalid-target'
    | 'missing-platform'
    | 'unsupported-module'
    | 'target-exists'
    | 'source-changed'
    | 'undo-conflict';

const MULTI_PLATFORM_ORDER: readonly MultiPlatformPlatform[] = [
    'web',
    'mp',
    'native',
    'backend',
];

const MULTI_PLATFORM_RENDER_PLATFORMS: readonly MultiPlatformPlatform[] = [
    'web',
    'mp',
    'native',
];

const PLATFORM_SUFFIX_PATTERN =
    /\.(?:web|mp|native|backend|wechat|ali|pc|desktop|server|frontend|prod|staging|dev)\.(?:ts|tsx)$/iu;

interface MultiPlatformConversionTarget {
    sourcePath: string;
    sourceDirectory: string;
    sourceExtension: '.ts' | '.tsx';
    baseName: string;
    isIndexFile: boolean;
}

interface MultiPlatformConversionOptions {
    layout: MultiPlatformLayout;
    platforms: readonly MultiPlatformPlatform[];
}

interface MultiPlatformFileOperation {
    kind: 'create' | 'replace' | 'delete';
    path: string;
    content?: string;
    previousContent?: string;
}

interface MultiPlatformConversionPlan {
    sourcePath: string;
    sourceContent: string;
    layout: MultiPlatformLayout;
    platforms: MultiPlatformPlatform[];
    targetDirectory: string;
    barrelPath?: string;
    operations: MultiPlatformFileOperation[];
    createdDirectories: string[];
}

interface MultiPlatformConversionUndo {
    createdPaths: string[];
    createdFiles: Array<{ path: string; content: string }>;
    deletedFiles: Array<{ path: string; content: string }>;
    replacedFiles: Array<{ path: string; content: string; expectedContent: string }>;
    createdDirectories: string[];
}

interface MultiPlatformConversionResult {
    sourcePath: string;
    layout: MultiPlatformLayout;
    platforms: MultiPlatformPlatform[];
    createdPaths: string[];
    deletedPaths: string[];
    replacedPaths: string[];
    barrelPath?: string;
    undo: MultiPlatformConversionUndo;
}

class MultiPlatformConversionError extends Error {
    readonly code: MultiPlatformConversionErrorCode;

    constructor(code: MultiPlatformConversionErrorCode, message: string) {
        super(message);
        this.name = 'MultiPlatformConversionError';
        this.code = code;
    }
}

function isMultiPlatformPlatform(value: string): value is MultiPlatformPlatform {
    return (MULTI_PLATFORM_ORDER as readonly string[]).includes(value);
}

function resolveMultiPlatformConversionTarget(
    sourcePath: string
): MultiPlatformConversionTarget | undefined {
    const resolvedSourcePath = path.resolve(sourcePath);
    const extension = path.extname(resolvedSourcePath).toLowerCase();
    if (extension !== '.ts' && extension !== '.tsx') {
        return undefined;
    }
    if (/\.d\.(?:ts|tsx)$/iu.test(resolvedSourcePath)) {
        return undefined;
    }
    if (PLATFORM_SUFFIX_PATTERN.test(resolvedSourcePath)) {
        return undefined;
    }
    let stat: fs.Stats;
    try {
        stat = fs.statSync(resolvedSourcePath);
    } catch (_error) {
        return undefined;
    }
    if (!stat.isFile()) {
        return undefined;
    }

    const segments = resolvedSourcePath.split(/[\\/]+/u);
    if (segments.some((segment) => segment.toLowerCase() === 'node_modules')) {
        return undefined;
    }
    let srcIndex = -1;
    for (let index = segments.length - 1; index >= 0; index -= 1) {
        if (segments[index].toLowerCase() === 'src') {
            srcIndex = index;
            break;
        }
    }
    if (srcIndex < 0 || srcIndex >= segments.length - 1) {
        return undefined;
    }

    const baseName = path.basename(resolvedSourcePath, extension);
    return {
        sourcePath: resolvedSourcePath,
        sourceDirectory: path.dirname(resolvedSourcePath),
        sourceExtension: extension as '.ts' | '.tsx',
        baseName,
        isIndexFile: baseName.toLowerCase() === 'index',
    };
}

function normalizePlatforms(
    platforms: readonly MultiPlatformPlatform[]
): MultiPlatformPlatform[] {
    const selected = new Set<MultiPlatformPlatform>();
    for (const platform of platforms) {
        if (!isMultiPlatformPlatform(platform)) {
            throw new MultiPlatformConversionError(
                'invalid-target',
                `Unknown target platform: ${String(platform)}`
            );
        }
        selected.add(platform);
    }
    if (!selected.size) {
        throw new MultiPlatformConversionError(
            'missing-platform',
            'Select at least one target platform.'
        );
    }
    return MULTI_PLATFORM_ORDER.filter((platform) => selected.has(platform));
}

function analyzeModuleExports(
    sourceText: string,
    fileName: string
): { hasDefaultExport: boolean; hasNamedExports: boolean } {
    const scriptKind = fileName.toLowerCase().endsWith('.tsx')
        ? ts.ScriptKind.TSX
        : ts.ScriptKind.TS;
    const sourceFile = ts.createSourceFile(
        fileName,
        sourceText,
        ts.ScriptTarget.Latest,
        true,
        scriptKind
    );
    let hasDefaultExport = false;
    let hasNamedExports = false;
    for (const statement of sourceFile.statements) {
        if (ts.isExportAssignment(statement)) {
            if (statement.isExportEquals) {
                throw new MultiPlatformConversionError(
                    'unsupported-module',
                    `The file uses "export =" and cannot be converted: ${fileName}`
                );
            }
            hasDefaultExport = true;
            continue;
        }
        if (ts.isExportDeclaration(statement)) {
            if (!statement.exportClause) {
                hasNamedExports = true;
            } else if (ts.isNamespaceExport(statement.exportClause)) {
                if (statement.exportClause.name.text === 'default') {
                    hasDefaultExport = true;
                } else {
                    hasNamedExports = true;
                }
            } else {
                for (const element of statement.exportClause.elements) {
                    if (element.name.text === 'default') {
                        hasDefaultExport = true;
                    } else {
                        hasNamedExports = true;
                    }
                }
            }
            continue;
        }
        const modifiers = ts.canHaveModifiers(statement)
            ? ts.getModifiers(statement)
            : undefined;
        if (!modifiers?.some((modifier) => (
            modifier.kind === ts.SyntaxKind.ExportKeyword
        ))) {
            continue;
        }
        if (modifiers.some((modifier) => (
            modifier.kind === ts.SyntaxKind.DefaultKeyword
        ))) {
            hasDefaultExport = true;
        } else {
            hasNamedExports = true;
        }
    }
    return { hasDefaultExport, hasNamedExports };
}

function createMultiPlatformBarrelSource(
    moduleSpecifier: string,
    sourceText: string,
    fileName: string
): string {
    const { hasDefaultExport, hasNamedExports } = analyzeModuleExports(
        sourceText,
        fileName
    );
    if (hasDefaultExport && hasNamedExports) {
        return `export { default } from '${moduleSpecifier}';\nexport * from '${moduleSpecifier}';\n`;
    }
    if (hasDefaultExport) {
        return `export { default } from '${moduleSpecifier}';\n`;
    }
    if (hasNamedExports) {
        return `export * from '${moduleSpecifier}';\n`;
    }
    return `import '${moduleSpecifier}';\n`;
}

function rewriteRelativeModuleSpecifiers(
    sourceText: string,
    fileName: string
): string {
    const scriptKind = fileName.toLowerCase().endsWith('.tsx')
        ? ts.ScriptKind.TSX
        : ts.ScriptKind.TS;
    const sourceFile = ts.createSourceFile(
        fileName,
        sourceText,
        ts.ScriptTarget.Latest,
        true,
        scriptKind
    );
    const replacements: Array<{ start: number; end: number; text: string }> = [];
    const collectReplacement = (literal: ts.StringLiteral): void => {
        const value = literal.text;
        if (!value.startsWith('./') && !value.startsWith('../')) {
            return;
        }
        replacements.push({
            start: literal.getStart(sourceFile) + 1,
            end: literal.getEnd() - 1,
            text: value.startsWith('./') ? `../${value.slice(2)}` : `../${value}`,
        });
    };
    const visit = (node: ts.Node): void => {
        if (
            (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) &&
            node.moduleSpecifier &&
            ts.isStringLiteral(node.moduleSpecifier)
        ) {
            collectReplacement(node.moduleSpecifier);
        } else if (
            ts.isImportTypeNode(node) &&
            ts.isLiteralTypeNode(node.argument) &&
            ts.isStringLiteral(node.argument.literal)
        ) {
            collectReplacement(node.argument.literal);
        } else if (
            ts.isCallExpression(node) &&
            node.arguments.length === 1 &&
            ts.isStringLiteral(node.arguments[0]) &&
            (
                node.expression.kind === ts.SyntaxKind.ImportKeyword ||
                (ts.isIdentifier(node.expression) &&
                    node.expression.text === 'require')
            )
        ) {
            collectReplacement(node.arguments[0]);
        } else if (
            ts.isImportEqualsDeclaration(node) &&
            ts.isExternalModuleReference(node.moduleReference) &&
            node.moduleReference.expression &&
            ts.isStringLiteral(node.moduleReference.expression)
        ) {
            collectReplacement(node.moduleReference.expression);
        }
        ts.forEachChild(node, visit);
    };
    visit(sourceFile);
    if (!replacements.length) {
        return sourceText;
    }
    let result = sourceText;
    for (const replacement of replacements.sort((left, right) => (
        right.start - left.start
    ))) {
        result = result.slice(0, replacement.start) +
            replacement.text +
            result.slice(replacement.end);
    }
    return result;
}

function createMultiPlatformConversionPlan(
    sourcePath: string,
    options: MultiPlatformConversionOptions
): MultiPlatformConversionPlan {
    const target = resolveMultiPlatformConversionTarget(sourcePath);
    if (!target) {
        throw new MultiPlatformConversionError(
            'invalid-target',
            `The selected file is not a convertible TypeScript file under src: ${sourcePath}`
        );
    }
    const platforms = normalizePlatforms(options.platforms);
    const sourceContent = fs.readFileSync(target.sourcePath, 'utf8');
    analyzeModuleExports(sourceContent, target.sourcePath);
    const movedContent =
        options.layout === 'directory' && !target.isIndexFile
            ? rewriteRelativeModuleSpecifiers(sourceContent, target.sourcePath)
            : sourceContent;

    const renderPlatforms = platforms.filter(
        (platform) => platform !== 'backend'
    );
    const includeBackend = platforms.includes('backend');
    const firstRenderPlatform = renderPlatforms[0];
    const extension = target.sourceExtension;
    const operations: MultiPlatformFileOperation[] = [];
    const createdDirectories: string[] = [];
    let targetDirectory: string;
    let barrelPath: string;

    if (options.layout === 'directory') {
        if (target.isIndexFile) {
            targetDirectory = target.sourceDirectory;
            barrelPath = target.sourcePath;
        } else {
            targetDirectory = path.join(
                target.sourceDirectory,
                target.baseName
            );
            barrelPath = path.join(targetDirectory, `index${extension}`);
            createdDirectories.push(targetDirectory);
            if (fs.existsSync(targetDirectory)) {
                throw new MultiPlatformConversionError(
                    'target-exists',
                    `The target directory already exists: ${targetDirectory}`
                );
            }
        }
        if (includeBackend) {
            operations.push({
                kind: 'create',
                path: path.join(targetDirectory, `index.backend${extension}`),
                content: movedContent,
            });
        }
        for (const platform of renderPlatforms) {
            operations.push({
                kind: 'create',
                path: path.join(targetDirectory, `index.${platform}${extension}`),
                content: movedContent,
            });
        }
        const barrelSpecifier = includeBackend
            ? './index.backend'
            : `./index.${firstRenderPlatform}`;
        const barrelContent = createMultiPlatformBarrelSource(
            barrelSpecifier,
            sourceContent,
            target.sourcePath
        );
        if (target.isIndexFile) {
            operations.push({
                kind: 'replace',
                path: barrelPath,
                content: barrelContent,
                previousContent: sourceContent,
            });
        } else {
            operations.push({
                kind: 'create',
                path: barrelPath,
                content: barrelContent,
            });
            operations.push({
                kind: 'delete',
                path: target.sourcePath,
                previousContent: sourceContent,
            });
        }
    } else {
        targetDirectory = target.sourceDirectory;
        barrelPath = target.sourcePath;
        if (includeBackend) {
            operations.push({
                kind: 'create',
                path: path.join(targetDirectory, `${target.baseName}.backend${extension}`),
                content: sourceContent,
            });
        }
        for (const platform of renderPlatforms) {
            operations.push({
                kind: 'create',
                path: path.join(targetDirectory, `${target.baseName}.${platform}${extension}`),
                content: sourceContent,
            });
        }
        if (includeBackend) {
            const barrelContent = createMultiPlatformBarrelSource(
                `./${target.baseName}.backend`,
                sourceContent,
                target.sourcePath
            );
            operations.push({
                kind: 'replace',
                path: target.sourcePath,
                content: barrelContent,
                previousContent: sourceContent,
            });
        }
    }

    const conflicts = operations
        .filter((operation) => operation.kind === 'create')
        .map((operation) => operation.path)
        .filter((filePath) => fs.existsSync(filePath));
    if (conflicts.length) {
        throw new MultiPlatformConversionError(
            'target-exists',
            `Some target files already exist: ${conflicts.join(', ')}`
        );
    }

    return {
        sourcePath: target.sourcePath,
        sourceContent,
        layout: options.layout,
        platforms,
        targetDirectory,
        barrelPath,
        operations,
        createdDirectories,
    };
}

function applyMultiPlatformConversion(
    plan: MultiPlatformConversionPlan
): MultiPlatformConversionResult {
    const createdPaths: string[] = [];
    const deletedPaths: string[] = [];
    const replacedPaths: string[] = [];
    const undo: MultiPlatformConversionUndo = {
        createdPaths: [],
        createdFiles: [],
        deletedFiles: [],
        replacedFiles: [],
        createdDirectories: [...plan.createdDirectories],
    };
    try {
        let currentSource: string;
        try {
            currentSource = fs.readFileSync(plan.sourcePath, 'utf8');
        } catch (_error) {
            throw new MultiPlatformConversionError(
                'source-changed',
                `The source file is no longer available: ${plan.sourcePath}`
            );
        }
        if (currentSource !== plan.sourceContent) {
            throw new MultiPlatformConversionError(
                'source-changed',
                `The source file changed after the conversion was prepared: ${plan.sourcePath}`
            );
        }
        for (const operation of plan.operations) {
            if (operation.kind === 'create') {
                fs.mkdirSync(path.dirname(operation.path), { recursive: true });
                try {
                    fs.writeFileSync(operation.path, operation.content ?? '', {
                        encoding: 'utf8',
                        flag: 'wx',
                    });
                } catch (error) {
                    if ((error as NodeJS.ErrnoException).code === 'EEXIST') {
                        throw new MultiPlatformConversionError(
                            'target-exists',
                            `The target already exists: ${operation.path}`
                        );
                    }
                    throw error;
                }
                createdPaths.push(operation.path);
                undo.createdPaths.push(operation.path);
                undo.createdFiles.push({
                    path: operation.path,
                    content: operation.content ?? '',
                });
            } else if (operation.kind === 'replace') {
                fs.writeFileSync(operation.path, operation.content ?? '', 'utf8');
                replacedPaths.push(operation.path);
                undo.replacedFiles.push({
                    path: operation.path,
                    content: operation.previousContent ?? '',
                    expectedContent: operation.content ?? '',
                });
            } else {
                fs.unlinkSync(operation.path);
                deletedPaths.push(operation.path);
                undo.deletedFiles.push({
                    path: operation.path,
                    content: operation.previousContent ?? '',
                });
            }
        }
    } catch (error) {
        revertMultiPlatformConversion(undo);
        throw error;
    }
    return {
        sourcePath: plan.sourcePath,
        layout: plan.layout,
        platforms: [...plan.platforms],
        createdPaths,
        deletedPaths,
        replacedPaths,
        barrelPath: plan.barrelPath,
        undo,
    };
}

function revertMultiPlatformConversion(undo: MultiPlatformConversionUndo): void {
    for (const file of undo.createdFiles) {
        if (!fs.existsSync(file.path) || fs.readFileSync(file.path, 'utf8') !== file.content) {
            throw new MultiPlatformConversionError(
                'undo-conflict',
                `A generated file changed after conversion: ${file.path}`
            );
        }
    }
    for (const file of undo.replacedFiles) {
        if (!fs.existsSync(file.path) || fs.readFileSync(file.path, 'utf8') !== file.expectedContent) {
            throw new MultiPlatformConversionError(
                'undo-conflict',
                `A replaced file changed after conversion: ${file.path}`
            );
        }
    }
    for (const file of undo.deletedFiles) {
        if (fs.existsSync(file.path)) {
            throw new MultiPlatformConversionError(
                'undo-conflict',
                `A file now exists at the original source path: ${file.path}`
            );
        }
    }
    for (const filePath of [...undo.createdPaths].reverse()) {
        fs.rmSync(filePath, { force: true });
    }
    for (const file of undo.replacedFiles) {
        fs.mkdirSync(path.dirname(file.path), { recursive: true });
        fs.writeFileSync(file.path, file.content, 'utf8');
    }
    for (const file of undo.deletedFiles) {
        fs.mkdirSync(path.dirname(file.path), { recursive: true });
        fs.writeFileSync(file.path, file.content, 'utf8');
    }
    for (const directory of [...undo.createdDirectories].reverse()) {
        try {
            fs.rmdirSync(directory);
        } catch (_error) {
            // Keep the directory when it is not empty.
        }
    }
}

export {
    MULTI_PLATFORM_ORDER,
    MULTI_PLATFORM_RENDER_PLATFORMS,
    MultiPlatformConversionError,
    analyzeModuleExports,
    applyMultiPlatformConversion,
    createMultiPlatformBarrelSource,
    createMultiPlatformConversionPlan,
    resolveMultiPlatformConversionTarget,
    revertMultiPlatformConversion,
};

export type {
    MultiPlatformConversionErrorCode,
    MultiPlatformConversionOptions,
    MultiPlatformConversionPlan,
    MultiPlatformConversionResult,
    MultiPlatformConversionTarget,
    MultiPlatformConversionUndo,
    MultiPlatformFileOperation,
    MultiPlatformLayout,
    MultiPlatformPlatform,
};

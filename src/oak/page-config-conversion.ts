import * as fs from 'node:fs';
import * as path from 'node:path';
import * as ts from 'typescript';
import { resolveOakComponentCreationTarget } from './component-creation';

type LegacyPageConfigConversionErrorCode =
    | 'invalid-target'
    | 'invalid-json'
    | 'target-exists';

type JsonValue =
    | null
    | boolean
    | number
    | string
    | JsonValue[]
    | { [key: string]: JsonValue };

interface LegacyPageConfigTarget {
    projectRoot: string;
    pageDirectory: string;
    sourcePath: string;
    targetPath: string;
}

interface LegacyPageConfigConversionResult extends LegacyPageConfigTarget {
    content: string;
}

class LegacyPageConfigConversionError extends Error {
    readonly code: LegacyPageConfigConversionErrorCode;

    constructor(code: LegacyPageConfigConversionErrorCode, message: string) {
        super(message);
        this.name = 'LegacyPageConfigConversionError';
        this.code = code;
    }
}

function isPlainJsonObject(value: unknown): value is Record<string, JsonValue> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function resolveLegacyPageConfigTarget(
    sourcePath: string
): LegacyPageConfigTarget | undefined {
    const resolvedSourcePath = path.resolve(sourcePath);
    if (path.basename(resolvedSourcePath).toLowerCase() !== 'index.json') {
        return undefined;
    }
    try {
        if (!fs.statSync(resolvedSourcePath).isFile()) {
            return undefined;
        }
    } catch (_error) {
        return undefined;
    }

    const pageDirectory = path.dirname(resolvedSourcePath);
    const context = resolveOakComponentCreationTarget(pageDirectory);
    if (!context || context.sourceKind !== 'pages') {
        return undefined;
    }
    const relativePageDirectory = path.relative(context.sourceRoot, pageDirectory);
    const pageSegments = relativePageDirectory.split(path.sep).filter(Boolean);
    if (
        !relativePageDirectory
        || path.isAbsolute(relativePageDirectory)
        || relativePageDirectory === '..'
        || relativePageDirectory.startsWith(`..${path.sep}`)
        || pageSegments.length < 2
    ) {
        return undefined;
    }

    return {
        projectRoot: context.projectRoot,
        pageDirectory,
        sourcePath: resolvedSourcePath,
        targetPath: path.join(pageDirectory, 'index.config.ts'),
    };
}

function convertLegacyPageConfig(
    legacyConfig: Record<string, JsonValue>
): Record<string, JsonValue> {
    const converted: Record<string, JsonValue> = {};
    const mp: Record<string, JsonValue> = {};

    for (const [key, value] of Object.entries(legacyConfig)) {
        if (key === 'enablePullDownRefresh') {
            converted.enablePullDownRefresh = value;
        } else if (key === 'path' && typeof value === 'string') {
            converted.route = { path: value };
        } else {
            mp[key] = value;
        }
    }
    if (Object.keys(mp).length > 0) {
        converted.mp = mp;
    }
    return converted;
}

function createJsonExpression(value: JsonValue): ts.Expression {
    if (value === null) {
        return ts.factory.createNull();
    }
    if (typeof value === 'string') {
        return ts.factory.createStringLiteral(value, true);
    }
    if (typeof value === 'number') {
        return value < 0
            ? ts.factory.createPrefixUnaryExpression(
                ts.SyntaxKind.MinusToken,
                ts.factory.createNumericLiteral(Math.abs(value))
            )
            : ts.factory.createNumericLiteral(value);
    }
    if (typeof value === 'boolean') {
        return value ? ts.factory.createTrue() : ts.factory.createFalse();
    }
    if (Array.isArray(value)) {
        return ts.factory.createArrayLiteralExpression(
            value.map((item) => createJsonExpression(item)),
            true
        );
    }
    return ts.factory.createObjectLiteralExpression(
        Object.entries(value).map(([key, child]) => (
            ts.factory.createPropertyAssignment(
                /^[A-Za-z_$][A-Za-z0-9_$]*$/u.test(key)
                    ? ts.factory.createIdentifier(key)
                    : ts.factory.createStringLiteral(key),
                createJsonExpression(child)
            )
        )),
        true
    );
}

function createLegacyPageConfigSource(
    legacyConfig: Record<string, JsonValue>
): string {
    const converted = convertLegacyPageConfig(legacyConfig);
    const importDeclaration = ts.factory.createImportDeclaration(
        undefined,
        ts.factory.createImportClause(
            false,
            undefined,
            ts.factory.createNamedImports([
                ts.factory.createImportSpecifier(
                    false,
                    undefined,
                    ts.factory.createIdentifier('CreatePageConfig')
                ),
            ])
        ),
        ts.factory.createStringLiteral('oak-frontend-base/config', true),
        undefined
    );
    const exportDeclaration = ts.factory.createExportAssignment(
        undefined,
        false,
        ts.factory.createCallExpression(
            ts.factory.createIdentifier('CreatePageConfig'),
            undefined,
            [createJsonExpression(converted)]
        )
    );
    const sourceFile = ts.factory.createSourceFile(
        [importDeclaration, exportDeclaration],
        ts.factory.createToken(ts.SyntaxKind.EndOfFileToken),
        ts.NodeFlags.None
    );
    return ts.createPrinter({ newLine: ts.NewLineKind.LineFeed }).printFile(sourceFile);
}

function convertLegacyPageConfigFile(
    sourcePath: string
): LegacyPageConfigConversionResult {
    const target = resolveLegacyPageConfigTarget(sourcePath);
    if (!target) {
        throw new LegacyPageConfigConversionError(
            'invalid-target',
            'The selected file is not a page index.json under an Oak src/pages namespace.'
        );
    }
    if (fs.existsSync(target.targetPath)) {
        throw new LegacyPageConfigConversionError(
            'target-exists',
            `The target already exists: ${target.targetPath}`
        );
    }

    let parsed: unknown;
    try {
        const source = fs.readFileSync(target.sourcePath, 'utf8').replace(/^\uFEFF/u, '');
        parsed = JSON.parse(source);
    } catch (error) {
        throw new LegacyPageConfigConversionError(
            'invalid-json',
            error instanceof Error ? error.message : String(error)
        );
    }
    if (!isPlainJsonObject(parsed)) {
        throw new LegacyPageConfigConversionError(
            'invalid-json',
            'The page index.json root must be an object.'
        );
    }

    const content = createLegacyPageConfigSource(parsed);
    try {
        fs.writeFileSync(target.targetPath, content, { encoding: 'utf8', flag: 'wx' });
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'EEXIST') {
            throw new LegacyPageConfigConversionError(
                'target-exists',
                `The target already exists: ${target.targetPath}`
            );
        }
        throw error;
    }
    return { ...target, content };
}

export {
    LegacyPageConfigConversionError,
    convertLegacyPageConfig,
    convertLegacyPageConfigFile,
    createLegacyPageConfigSource,
    resolveLegacyPageConfigTarget,
};

export type {
    LegacyPageConfigConversionResult,
    LegacyPageConfigTarget,
};

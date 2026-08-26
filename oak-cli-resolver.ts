import * as fs from 'node:fs';
import { createRequire } from 'node:module';
import * as path from 'node:path';
import type {
    ComponentPropertiesModule,
    LessClassesModule,
    NativeComponentsModule,
    OakTypeScriptRuntime,
    TemplateChecksModule,
    WxmlTagsModule,
} from './src/types';

const projectRequire = createRequire(__filename);

const OAK_CLI_PACKAGE = '@xuchangzju/oak-cli';
const projectRoot = path.basename(__dirname) === 'dist'
    ? path.resolve(__dirname, '..')
    : path.resolve(__dirname);
const bundledOakCliRoot = path.join(
    projectRoot,
    'node_modules',
    '@xuchangzju',
    'oak-cli'
);
let bundledPackageRequire: NodeRequire | undefined;
let resolvedBundledRoot: string | null | undefined;
interface FindOakCliRootOptions {
    searchPaths?: string[];
}

interface MiniProgramProviderRuntime {
    getMiniProgramTemplateSyntax(provider?: 'wechat' | 'alipay'): unknown;
    inferMiniProgramTemplateProvider(filePath?: string): 'wechat' | 'alipay';
    isMiniProgramEventAttribute?(
        name: string,
        provider?: 'wechat' | 'alipay'
    ): boolean;
    getMiniProgramSourceFileNames(
        provider: 'wechat' | 'alipay',
        kind: 'config' | 'style' | 'script' | 'template' | 'package-template',
        baseName?: string
    ): string[];
    isMiniProgramTemplateFileName?(filePath: string): boolean;
    getMiniProgramTemplateFileProviders?(
        filePath: string,
        scope?: 'project' | 'package'
    ): Array<'wechat' | 'alipay'>;
    getMiniProgramEditorMetadata?(provider?: 'wechat' | 'alipay'): {
        cacheDirectory: string;
        metadataFile: string;
        htmlCustomDataFile: string;
        schemaFile: string;
        vscodeHtmlCustomDataFile: string;
        vscodeSchemaFile: string;
    };
}

function hasErrorCode(error: unknown, code: string): boolean {
    return error instanceof Error &&
        'code' in error &&
        error.code === code;
}

function configureOakCliSearchPaths(_paths: string[] = []): void {
    // Kept as a no-op for callers compiled against older extension versions.
}

function getBundledOakCliRoot(): string {
    return bundledOakCliRoot;
}

function getSearchPaths(_extraPaths: string[] = []): string[] {
    return [getBundledOakCliRoot()];
}

function isOakCliRoot(directory: string | undefined): boolean {
    if (!directory || !fs.existsSync(path.join(directory, 'package.json'))) {
        return false;
    }
    try {
        const packageJson = JSON.parse(
            fs.readFileSync(path.join(directory, 'package.json'), 'utf8')
        );
        return packageJson.name === OAK_CLI_PACKAGE &&
            fs.existsSync(path.join(directory, 'lib', 'vscode', 'wechatMpTypeScript')) &&
            fs.existsSync(path.join(directory, 'lib', 'vscode', 'wechatMpShared'));
    } catch (_error) {
        return false;
    }
}

function resolvePackageRoot(_searchPath: string): string | undefined {
    if (resolvedBundledRoot === undefined) {
        resolvedBundledRoot = isOakCliRoot(bundledOakCliRoot)
            ? bundledOakCliRoot
            : null;
    }
    return resolvedBundledRoot || undefined;
}

function findOakCliRoot(options: FindOakCliRootOptions = {}): string | undefined {
    return resolvePackageRoot(getSearchPaths(options.searchPaths)[0]);
}

function requireOakCliExport(
    exportPath: 'wechat-mp/runtime',
    options?: FindOakCliRootOptions
): OakTypeScriptRuntime;
function requireOakCliExport(
    exportPath: 'mini-program/runtime',
    options?: FindOakCliRootOptions
): OakTypeScriptRuntime;
function requireOakCliExport(
    exportPath: 'wechat-mp/shared/component-properties',
    options?: FindOakCliRootOptions
): ComponentPropertiesModule;
function requireOakCliExport(
    exportPath: 'wechat-mp/shared/native-components',
    options?: FindOakCliRootOptions
): NativeComponentsModule;
function requireOakCliExport(
    exportPath: 'wechat-mp/shared/less-classes',
    options?: FindOakCliRootOptions
): LessClassesModule;
function requireOakCliExport(
    exportPath: 'wechat-mp/shared/template-checks',
    options?: FindOakCliRootOptions
): TemplateChecksModule;
function requireOakCliExport(
    exportPath: 'wechat-mp/shared/wxml-tags',
    options?: FindOakCliRootOptions
): WxmlTagsModule;
function requireOakCliExport(
    exportPath: 'mini-program/shared/template-checks',
    options?: FindOakCliRootOptions
): TemplateChecksModule;
function requireOakCliExport(
    exportPath: 'mini-program/shared/xml-tags',
    options?: FindOakCliRootOptions
): WxmlTagsModule;
function requireOakCliExport(
    exportPath: 'mini-program/shared/xml-parser',
    options?: FindOakCliRootOptions
): import('./src/types').WxmlParserModule;
function requireOakCliExport(
    exportPath: 'mini-program/shared/provider',
    options?: FindOakCliRootOptions
): MiniProgramProviderRuntime;
function requireOakCliExport<T = Record<string, unknown>>(
    exportPath: string,
    options?: FindOakCliRootOptions
): T;
function requireOakCliExport(
    exportPath: string,
    options: FindOakCliRootOptions = {}
): unknown {
    const root = findOakCliRoot(options);
    if (!root) {
        throw new Error(
            `Cannot resolve ${OAK_CLI_PACKAGE}. ` +
            'The bundled Oak CLI runtime is missing from this extension.'
        );
    }

    bundledPackageRequire ||= createRequire(path.join(root, 'package.json'));
    try {
        return bundledPackageRequire(`${OAK_CLI_PACKAGE}/${exportPath}`);
    } catch (error) {
        if (!hasErrorCode(error, 'ERR_PACKAGE_PATH_NOT_EXPORTED')) {
            throw error;
        }
        // The fallback remains inside the bundled package and supports runtime
        // snapshots created before every public export was declared.
        const fallbackPath = exportPath === 'wechat-mp/runtime' ||
            exportPath === 'mini-program/runtime'
            ? path.join(root, 'lib', 'vscode', 'wechatMpTypeScript', 'index.js')
            : exportPath.startsWith('wechat-mp/runtime/') ||
                exportPath.startsWith('mini-program/runtime/')
                ? path.join(
                    root,
                    'lib',
                    'vscode',
                    'wechatMpTypeScript',
                    `${exportPath
                        .replace(/^mini-program\/runtime\//u, '')
                        .replace(/^wechat-mp\/runtime\//u, '')}.js`
                )
                : exportPath === 'render-types/runtime'
                    ? path.join(root, 'lib', 'vscode', 'renderTypeScript', 'index.js')
                    : exportPath.startsWith('render-types/runtime/')
                        ? path.join(
                            root,
                            'lib',
                            'vscode',
                            'renderTypeScript',
                            `${exportPath.slice('render-types/runtime/'.length)}.js`
                        )
                : exportPath === 'mini-program/shared/provider'
                    ? path.join(
                        root,
                        'lib',
                        'vscode',
                        'miniProgramShared',
                        'provider.js'
                    )
                : exportPath.startsWith('mini-program/shared/')
                    ? path.join(
                        root,
                        'lib',
                        'vscode',
                        'wechatMpShared',
                        `${exportPath.slice('mini-program/shared/'.length)
                            .replace(/^xml-(?:tags|parser)$/u, (value) => value === 'xml-tags' ? 'wxml-tags' : 'wxml-parser')}.js`
                    )
                    : path.join(
                    root,
                    'lib',
                    'vscode',
                    'wechatMpShared',
                    `${exportPath.slice('wechat-mp/shared/'.length)}.js`
                    );
        return projectRequire(fallbackPath);
    }
}

export {
    FindOakCliRootOptions,
    OAK_CLI_PACKAGE,
    configureOakCliSearchPaths,
    findOakCliRoot,
    getSearchPaths,
    isOakCliRoot,
    requireOakCliExport,
    resolvePackageRoot,
};

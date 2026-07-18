import * as fs from 'node:fs';
import { createRequire } from 'node:module';
import * as path from 'node:path';
import type {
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
let configuredSearchPaths: string[] = [];

interface FindOakCliRootOptions {
    searchPaths?: string[];
}

function isString(value: string | undefined): value is string {
    return typeof value === 'string';
}

function hasErrorCode(error: unknown, code: string): boolean {
    return error instanceof Error &&
        'code' in error &&
        error.code === code;
}

function normalizeSearchPath(value: string | undefined): string | undefined {
    if (!value) {
        return undefined;
    }
    try {
        return path.resolve(String(value));
    } catch (_error) {
        return undefined;
    }
}

function configureOakCliSearchPaths(paths: string[] = []): void {
    configuredSearchPaths = Array.from(new Set(
        Array.from(paths || [])
            .map(normalizeSearchPath)
            .filter(isString)
    ));
}

function getSearchPaths(extraPaths: string[] = []): string[] {
    return Array.from(new Set([
        ...configuredSearchPaths,
        ...Array.from(extraPaths || []).map(normalizeSearchPath).filter(isString),
        normalizeSearchPath(process.env.OAK_CLI_ROOT),
        normalizeSearchPath(process.cwd()),
        path.resolve(projectRoot, '..', 'oak-cli'),
        projectRoot,
    ].filter(isString)));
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

function resolvePackageRoot(searchPath: string): string | undefined {
    if (isOakCliRoot(searchPath)) {
        return searchPath;
    }

    try {
        const packageJsonPath = projectRequire.resolve(
            `${OAK_CLI_PACKAGE}/package.json`,
            { paths: [searchPath] }
        );
        const packageRoot = path.dirname(packageJsonPath);
        return isOakCliRoot(packageRoot) ? packageRoot : undefined;
    } catch (_error) {
        const packageRoot = path.join(
            searchPath,
            'node_modules',
            '@xuchangzju',
            'oak-cli'
        );
        return isOakCliRoot(packageRoot) ? packageRoot : undefined;
    }
}

function findOakCliRoot(options: FindOakCliRootOptions = {}): string | undefined {
    for (const searchPath of getSearchPaths(options.searchPaths)) {
        const root = resolvePackageRoot(searchPath);
        if (root) {
            return root;
        }
    }
    return undefined;
}

function requireOakCliExport(
    exportPath: 'wechat-mp/runtime',
    options?: FindOakCliRootOptions
): OakTypeScriptRuntime;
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
            'Install it in the Oak workspace or set OAK_CLI_ROOT.'
        );
    }

    const packageRequire = createRequire(path.join(root, 'package.json'));
    try {
        return packageRequire(`${OAK_CLI_PACKAGE}/${exportPath}`);
    } catch (error) {
        if (!hasErrorCode(error, 'ERR_PACKAGE_PATH_NOT_EXPORTED')) {
            throw error;
        }
        // Keep local development compatible with an older checked-out oak-cli
        // while the package export is being adopted by published versions.
        const fallbackPath = exportPath === 'wechat-mp/runtime'
            ? path.join(root, 'lib', 'vscode', 'wechatMpTypeScript', 'index.js')
            : exportPath.startsWith('wechat-mp/runtime/')
                ? path.join(
                    root,
                    'lib',
                    'vscode',
                    'wechatMpTypeScript',
                    `${exportPath.slice('wechat-mp/runtime/'.length)}.js`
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

'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');

const OAK_CLI_PACKAGE = '@xuchangzju/oak-cli';
const projectRoot = path.basename(__dirname) === 'dist'
    ? path.resolve(__dirname, '..')
    : path.resolve(__dirname);
let configuredSearchPaths = [];

function normalizeSearchPath(value) {
    if (!value) {
        return undefined;
    }
    try {
        return path.resolve(String(value));
    } catch (_error) {
        return undefined;
    }
}

function configureOakCliSearchPaths(paths) {
    configuredSearchPaths = Array.from(new Set(
        Array.from(paths || [])
            .map(normalizeSearchPath)
            .filter(Boolean)
    ));
}

function getSearchPaths(extraPaths = []) {
    return Array.from(new Set([
        ...configuredSearchPaths,
        ...Array.from(extraPaths || []).map(normalizeSearchPath).filter(Boolean),
        normalizeSearchPath(process.env.OAK_CLI_ROOT),
        normalizeSearchPath(process.cwd()),
        path.resolve(projectRoot, '..', 'oak-cli'),
        projectRoot,
    ].filter(Boolean)));
}

function isOakCliRoot(directory) {
    if (!directory || !fs.existsSync(path.join(directory, 'package.json'))) {
        return false;
    }
    try {
        const packageJson = JSON.parse(
            fs.readFileSync(path.join(directory, 'package.json'), 'utf8')
        );
        return packageJson.name === OAK_CLI_PACKAGE &&
            fs.existsSync(path.join(directory, 'lib', 'vscode', 'wechatMpTypeScript')) &&
            fs.existsSync(path.join(directory, 'tooling', 'shared', 'wechat-mp'));
    } catch (_error) {
        return false;
    }
}

function resolvePackageRoot(searchPath) {
    if (isOakCliRoot(searchPath)) {
        return searchPath;
    }

    try {
        const packageJsonPath = require.resolve(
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

function findOakCliRoot(options: { searchPaths?: string[] } = {}) {
    for (const searchPath of getSearchPaths(options.searchPaths)) {
        const root = resolvePackageRoot(searchPath);
        if (root) {
            return root;
        }
    }
    return undefined;
}

function requireOakCliExport(exportPath, options = {}) {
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
        if (error?.code !== 'ERR_PACKAGE_PATH_NOT_EXPORTED') {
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
                : path.join(
                    root,
                    'tooling',
                    'shared',
                    'wechat-mp',
                    `${exportPath.slice('wechat-mp/shared/'.length)}.js`
                );
        return require(fallbackPath);
    }
}

module.exports = {
    OAK_CLI_PACKAGE,
    configureOakCliSearchPaths,
    findOakCliRoot,
    getSearchPaths,
    isOakCliRoot,
    requireOakCliExport,
    resolvePackageRoot,
};

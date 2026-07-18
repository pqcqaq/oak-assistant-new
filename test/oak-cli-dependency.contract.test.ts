import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import { createRequire } from 'node:module';
import * as os from 'node:os';
import * as path from 'node:path';
import test from 'node:test';
import {
    configureOakCliSearchPaths,
    findOakCliRoot,
    requireOakCliExport,
    resolvePackageRoot,
} from '../oak-cli-resolver';
import { collectOakCliSearchPaths } from '../src/support/bootstrap';
import type { VscodeApi } from '../src/types';

const runtimeRequire = createRequire(__filename);

function writeFile(filePath, source) {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, source, 'utf8');
}

test('resolves Oak CLI language exports from the current workspace dependency', () => {
    const workspace = fs.mkdtempSync(path.join(os.tmpdir(), 'oak-assistant-peer-'));
    const packageRoot = path.join(
        workspace,
        'node_modules',
        '@xuchangzju',
        'oak-cli'
    );
    try {
        writeFile(
            path.join(packageRoot, 'package.json'),
            `${JSON.stringify({
                name: '@xuchangzju/oak-cli',
                version: '99.0.0',
                exports: {
                    './package.json': './package.json',
                    './wechat-mp/runtime': './lib/vscode/wechatMpTypeScript/index.js',
                    './wechat-mp/runtime/*': './lib/vscode/wechatMpTypeScript/*.js',
                    './wechat-mp/shared/native-components': './lib/vscode/wechatMpShared/native-components.js',
                    './wechat-mp/shared/less-classes': './lib/vscode/wechatMpShared/less-classes.js',
                    './wechat-mp/shared/template-checks': './lib/vscode/wechatMpShared/template-checks.js',
                    './wechat-mp/shared/wxml-tags': './lib/vscode/wechatMpShared/wxml-tags.js',
                    './wechat-mp/shared/wxml-parser': './lib/vscode/wechatMpShared/wxml-parser.js',
                },
            }, null, 2)}\n`
        );
        writeFile(
            path.join(packageRoot, 'lib', 'vscode', 'wechatMpTypeScript', 'index.js'),
            'module.exports = { source: "workspace-runtime" };\n'
        );
        writeFile(
            path.join(packageRoot, 'lib', 'vscode', 'wechatMpTypeScript', 'tsserverPlugin.js'),
            'module.exports = () => ({ create: () => "workspace-plugin" });\n'
        );
        writeFile(
            path.join(packageRoot, 'lib', 'vscode', 'wechatMpShared', 'native-components.js'),
            'module.exports = { source: "workspace-shared" };\n'
        );

        configureOakCliSearchPaths([workspace]);
        assert.equal(resolvePackageRoot(workspace), packageRoot);
        assert.equal(findOakCliRoot(), packageRoot);
        assert.equal(
            requireOakCliExport('wechat-mp/runtime').source,
            'workspace-runtime'
        );
        assert.equal(
            requireOakCliExport('wechat-mp/shared/native-components').source,
            'workspace-shared'
        );
    } finally {
        configureOakCliSearchPaths([]);
        fs.rmSync(workspace, { recursive: true, force: true });
    }
});

test('collects nested project document directories for Oak CLI resolution', () => {
    const vscode = {
        window: {
            activeTextEditor: {
                document: {
                    uri: {
                        fsPath: 'D:/workspace/TripSlayer/src/pages/demo/index.xml',
                        scheme: 'file',
                    },
                },
            },
        },
        workspace: {
            textDocuments: [{
                uri: {
                    fsPath: 'D:/workspace/TripSlayer/src/pages/demo/index.xml',
                    scheme: 'file',
                },
            }],
            workspaceFolders: [{
                uri: {
                    fsPath: 'D:/workspace',
                },
            }],
        },
    } as unknown as VscodeApi;

    assert.deepEqual(collectOakCliSearchPaths(vscode), [
        'D:/workspace',
        'D:/workspace/TripSlayer/src/pages/demo',
    ]);
});

test('loads the checked-out Oak CLI through its public language exports', () => {
    const runtime = requireOakCliExport('wechat-mp/runtime');
    const shared = requireOakCliExport('wechat-mp/shared/native-components');
    assert.equal(typeof runtime.createOakVirtualTsx, 'function');
    assert.ok(Array.isArray(shared.COMPONENTS));
});

test('loads the compiled TypeScript server plugin from the installed VSIX layout', () => {
    const extensionRoot = fs.mkdtempSync(
        path.join(os.tmpdir(), 'oak-assistant-installed-layout-')
    );
    const pluginRoot = path.join(
        extensionRoot,
        'node_modules',
        'oak-wechat-mp-typescript-plugin'
    );
    const resolverPath = path.join(
        extensionRoot,
        'dist',
        'oak-cli-resolver.js'
    );
    const pluginPath = path.join(pluginRoot, 'index.js');
    try {
        fs.mkdirSync(pluginRoot, { recursive: true });
        fs.mkdirSync(path.dirname(resolverPath), { recursive: true });
        fs.copyFileSync(
            path.resolve(__dirname, '..', 'typescript-plugin', 'index.js'),
            pluginPath
        );
        fs.copyFileSync(
            path.resolve(__dirname, '..', 'oak-cli-resolver.js'),
            resolverPath
        );

        assert.equal(typeof runtimeRequire(pluginPath), 'function');
    } finally {
        delete runtimeRequire.cache[pluginPath];
        delete runtimeRequire.cache[resolverPath];
        fs.rmSync(extensionRoot, { recursive: true, force: true });
    }
});

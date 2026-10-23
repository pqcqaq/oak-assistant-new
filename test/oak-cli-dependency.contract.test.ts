import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import { createRequire } from 'node:module';
import * as os from 'node:os';
import * as path from 'node:path';
import test from 'node:test';
import {
    configureOakCliSearchPaths,
    findOakCliRoot,
    getSearchPaths,
    requireOakCliExport,
    resolvePackageRoot,
} from '../oak-cli-resolver';

const runtimeRequire = createRequire(__filename);

function writeFile(filePath, source) {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, source, 'utf8');
}

test('always resolves the Oak CLI runtime bundled with the extension', () => {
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

        process.env.OAK_CLI_ROOT = workspace;
        configureOakCliSearchPaths([workspace]);
        const bundledRoot = path.resolve(
            __dirname,
            '..',
            '..',
            'node_modules',
            '@xuchangzju',
            'oak-cli'
        );
        assert.equal(resolvePackageRoot(workspace), bundledRoot);
        assert.equal(findOakCliRoot(), bundledRoot);
        assert.deepEqual(getSearchPaths([workspace]), [bundledRoot]);
        assert.notEqual(findOakCliRoot(), packageRoot);
        assert.equal(
            typeof requireOakCliExport('wechat-mp/runtime').createOakVirtualTsx,
            'function'
        );
    } finally {
        delete process.env.OAK_CLI_ROOT;
        configureOakCliSearchPaths([]);
        fs.rmSync(workspace, { recursive: true, force: true });
    }
});

test('loads the bundled Oak CLI through its public language exports', () => {
    const runtime = requireOakCliExport('wechat-mp/runtime');
    const shared = requireOakCliExport('wechat-mp/shared/native-components');
    const provider = requireOakCliExport('mini-program/shared/provider');
    assert.equal(typeof runtime.createOakVirtualTsx, 'function');
    assert.ok(Array.isArray(shared.COMPONENTS));
    assert.equal(typeof provider.getMiniProgramTemplateSyntax, 'function');
    assert.equal(provider.inferMiniProgramTemplateProvider('index.ali.xml'), 'alipay');
    assert.equal(provider.isMiniProgramEventAttribute('onTap', 'alipay'), true);
    const alipaySyntax = provider.getMiniProgramTemplateSyntax('alipay') as {
        events: { bindingPrefixes: readonly string[] };
    };
    assert.deepEqual(alipaySyntax.events.bindingPrefixes, ['on', 'catch']);
    assert.equal(provider.isMiniProgramTemplateFileName('index.wechat.xml'), true);
    assert.deepEqual(
        provider.getMiniProgramTemplateFileProviders('index.xml', 'package').sort(),
        ['alipay', 'wechat']
    );
    assert.deepEqual(
        provider.getMiniProgramTemplateFileProviders('index.ali.xml', 'package'),
        ['alipay']
    );
    assert.equal(
        provider.getMiniProgramEditorMetadata('alipay').metadataFile,
        'alipay-mp-component-props.json'
    );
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
    const bundledOakCliRoot = path.join(
        extensionRoot,
        'node_modules',
        '@xuchangzju',
        'oak-cli'
    );
    const pluginPath = path.join(pluginRoot, 'index.js');
    try {
        fs.mkdirSync(pluginRoot, { recursive: true });
        fs.mkdirSync(path.dirname(resolverPath), { recursive: true });
        for (const fileName of ['index.js', 'entityDiagnostics.js', 'entityRules.js', 'entitySyntax.js', 'nativeEntityDiagnostics.js', 'i18n.js']) {
            fs.copyFileSync(
                path.resolve(__dirname, '..', 'typescript-plugin', fileName),
                path.join(pluginRoot, fileName)
            );
        }
        for (const fileName of ['en_US.json', 'zh_CN.json']) {
            fs.mkdirSync(path.join(extensionRoot, 'locales'), { recursive: true });
            fs.copyFileSync(
                path.resolve(__dirname, '..', '..', 'locales', fileName),
                path.join(extensionRoot, 'locales', fileName)
            );
        }
        fs.copyFileSync(
            path.resolve(__dirname, '..', 'oak-cli-resolver.js'),
            resolverPath
        );
        writeFile(
            path.join(bundledOakCliRoot, 'package.json'),
            `${JSON.stringify({
                name: '@xuchangzju/oak-cli',
                version: '1.0.0-test',
            })}\n`
        );
        fs.mkdirSync(
            path.join(bundledOakCliRoot, 'lib', 'vscode', 'wechatMpTypeScript'),
            { recursive: true }
        );
        fs.mkdirSync(
            path.join(bundledOakCliRoot, 'lib', 'vscode', 'wechatMpShared'),
            { recursive: true }
        );

        assert.equal(typeof runtimeRequire(pluginPath), 'function');
        const installedResolver = runtimeRequire(resolverPath) as typeof import('../oak-cli-resolver');
        assert.equal(installedResolver.findOakCliRoot(), bundledOakCliRoot);
    } finally {
        delete runtimeRequire.cache[pluginPath];
        delete runtimeRequire.cache[resolverPath];
        fs.rmSync(extensionRoot, { recursive: true, force: true });
    }
});

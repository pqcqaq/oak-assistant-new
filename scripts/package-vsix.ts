import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const runtimeRequire = createRequire(__filename);

type PackageManifest = {
    name: string;
    version: string;
    dependencies?: Record<string, string>;
    devDependencies?: Record<string, string>;
    [key: string]: unknown;
};

type OakCliPackageManifest = {
    name: string;
    version: string;
};

type MiniProgramProviderRuntime = {
    getMiniProgramTemplateSyntax(provider?: 'wechat' | 'alipay'): unknown;
    inferMiniProgramTemplateProvider(filePath?: string): 'wechat' | 'alipay';
};

type MiniProgramTypeScriptRuntime = {
    createOakVirtualTsx?: unknown;
};

type CopyEntryOptions = {
    dereference?: boolean;
    filter?: (source: string, destination: string) => boolean;
};

const projectRoot = path.resolve(__dirname, '../..');
const packageJson = JSON.parse(
    fs.readFileSync(path.join(projectRoot, 'package.json'), 'utf8')
) as PackageManifest;
const outputFileName = `${packageJson.name}-${packageJson.version}.vsix`;
const outputPath = path.join(projectRoot, outputFileName);

const projectEntries = [
    '.vscodeignore',
    'assets',
    'CHANGELOG.md',
    'README.md',
    'LICENSE',
    'dist',
    'locales',
    'package.nls.json',
    'package.nls.zh-cn.json',
    'package.nls.zh-tw.json',
    'syntaxes',
];

function copyEntry(stagingRoot: string, relativePath: string, options: CopyEntryOptions = {}) {
    const source = path.join(projectRoot, relativePath);
    const target = path.join(stagingRoot, relativePath);
    fs.cpSync(source, target, {
        dereference: options.dereference === true,
        filter: options.filter,
        recursive: fs.statSync(source).isDirectory(),
    });
}

function stageTypeScriptServerPlugin(stagingRoot: string) {
    const pluginRoot = path.join(
        stagingRoot,
        'node_modules',
        'oak-wechat-mp-typescript-plugin'
    );
    fs.rmSync(pluginRoot, { force: true, recursive: true });
    fs.mkdirSync(pluginRoot, { recursive: true });
    fs.cpSync(
        path.join(projectRoot, 'dist', 'typescript-plugin'),
        pluginRoot,
        { recursive: true }
    );
    fs.writeFileSync(
        path.join(pluginRoot, 'package.json'),
        `${JSON.stringify({
            name: 'oak-wechat-mp-typescript-plugin',
            version: '0.0.1',
            private: true,
            main: './index.js',
        }, null, 4)}\n`,
        'utf8'
    );

    const pluginFactory = runtimeRequire(pluginRoot);
    if (typeof pluginFactory !== 'function') {
        throw new TypeError('The staged TypeScript server plugin is not loadable.');
    }
}

function resolveOakCliRoot(): string {
    const candidates = [
        process.env.OAK_CLI_ROOT,
        path.resolve(projectRoot, '..', 'oak-cli'),
    ].filter((candidate): candidate is string => Boolean(candidate));
    try {
        candidates.push(path.dirname(
            runtimeRequire.resolve('@xuchangzju/oak-cli/package.json', {
                paths: [projectRoot],
            })
        ));
    } catch (_error) {
        // The sibling checkout is the normal source for the local VSIX build.
    }
    const root = candidates.find((candidate) => (
        fs.existsSync(path.join(candidate, 'package.json')) &&
        fs.existsSync(path.join(candidate, 'lib', 'vscode', 'wechatMpTypeScript')) &&
        fs.existsSync(path.join(candidate, 'lib', 'vscode', 'wechatMpShared'))
    ));
    if (!root) {
        throw new Error(
            'Cannot package the Oak CLI WXML runtime. Set OAK_CLI_ROOT or place oak-cli beside oak-assistant-new.'
        );
    }
    return root;
}

function stageOakCliRuntime(stagingRoot: string): OakCliPackageManifest {
    const oakCliRoot = resolveOakCliRoot();
    const oakCliManifest = JSON.parse(
        fs.readFileSync(path.join(oakCliRoot, 'package.json'), 'utf8')
    ) as OakCliPackageManifest;
    const packageRoot = path.join(
        stagingRoot,
        'node_modules',
        '@xuchangzju',
        'oak-cli'
    );
    // Replace any development dependency copy with the exact compiled runtime
    // snapshot selected for this VSIX.
    fs.rmSync(packageRoot, { force: true, recursive: true });
    fs.mkdirSync(packageRoot, { recursive: true });
    const runtimeEntries = [
        ['lib', 'vscode', 'wechatMpTypeScript'],
        ['lib', 'vscode', 'wechatMpShared'],
        ['lib', 'vscode', 'miniProgramShared'],
        ['lib', 'vscode', 'renderTypeScript'],
        ['lib', 'vscode', 'componentReuse'],
        ['lib', 'compiler', 'projectOptions.js'],
        ['lib', 'shared', 'mini-program.js'],
        ['lib', 'shared', 'mini-program.d.ts'],
    ];
    runtimeEntries.forEach((segments) => {
        const source = path.join(oakCliRoot, ...segments);
        const destination = path.join(packageRoot, ...segments);
        fs.mkdirSync(path.dirname(destination), { recursive: true });
        fs.cpSync(source, destination, {
            recursive: fs.statSync(source).isDirectory(),
        });
    });
    fs.writeFileSync(
        path.join(packageRoot, 'package.json'),
        `${JSON.stringify({
            name: '@xuchangzju/oak-cli',
            version: oakCliManifest.version,
            private: true,
            exports: {
                './package.json': './package.json',
                './wechat-mp/runtime': './lib/vscode/wechatMpTypeScript/index.js',
                './wechat-mp/runtime/*': './lib/vscode/wechatMpTypeScript/*.js',
                './mini-program/runtime': './lib/vscode/wechatMpTypeScript/index.js',
                './mini-program/runtime/*': './lib/vscode/wechatMpTypeScript/*.js',
                './mini-program/shared/provider': './lib/vscode/miniProgramShared/provider.js',
                './render-types/runtime': './lib/vscode/renderTypeScript/index.js',
                './render-types/runtime/*': './lib/vscode/renderTypeScript/*.js',
                './component-reuse/runtime': './lib/vscode/componentReuse/index.js',
                './component-reuse/runtime/*': './lib/vscode/componentReuse/*.js',
                './wechat-mp/shared/native-components': './lib/vscode/wechatMpShared/native-components.js',
                './wechat-mp/shared/component-properties': './lib/vscode/wechatMpShared/component-properties.js',
                './wechat-mp/shared/less-classes': './lib/vscode/wechatMpShared/less-classes.js',
                './wechat-mp/shared/template-checks': './lib/vscode/wechatMpShared/template-checks.js',
                './wechat-mp/shared/wxml-tags': './lib/vscode/wechatMpShared/wxml-tags.js',
                './wechat-mp/shared/wxml-parser': './lib/vscode/wechatMpShared/wxml-parser.js',
                './mini-program/shared/native-components': './lib/vscode/wechatMpShared/native-components.js',
                './mini-program/shared/component-properties': './lib/vscode/wechatMpShared/component-properties.js',
                './mini-program/shared/less-classes': './lib/vscode/wechatMpShared/less-classes.js',
                './mini-program/shared/template-checks': './lib/vscode/wechatMpShared/template-checks.js',
                './mini-program/shared/wxml-tags': './lib/vscode/wechatMpShared/wxml-tags.js',
                './mini-program/shared/wxml-parser': './lib/vscode/wechatMpShared/wxml-parser.js',
                './mini-program/shared/xml-tags': './lib/vscode/wechatMpShared/wxml-tags.js',
                './mini-program/shared/xml-parser': './lib/vscode/wechatMpShared/wxml-parser.js',
            },
        }, null, 4)}\n`,
        'utf8'
    );
    const stagedRequire = createRequire(path.join(packageRoot, 'package.json'));
    const provider = stagedRequire(
        '@xuchangzju/oak-cli/mini-program/shared/provider'
    ) as MiniProgramProviderRuntime;
    const runtime = stagedRequire(
        '@xuchangzju/oak-cli/mini-program/runtime'
    ) as MiniProgramTypeScriptRuntime;
    const templatePlugin = stagedRequire(
        '@xuchangzju/oak-cli/mini-program/runtime/tsserverPlugin'
    );
    const renderPlugin = stagedRequire(
        '@xuchangzju/oak-cli/render-types/runtime/tsserverPlugin'
    );
    const nativeRender = stagedRequire('@xuchangzju/oak-cli/render-types/runtime/nativeContract') as { createOakNativeRenderContract?: unknown };
    const nativeTemplate = stagedRequire('@xuchangzju/oak-cli/mini-program/runtime/nativeVirtualTsx') as { createOakNativeVirtualTsx?: unknown };
    const nativeReuse = stagedRequire('@xuchangzju/oak-cli/component-reuse/runtime/native') as { expandOakNativeComponent?: unknown };
    if (
        typeof provider.getMiniProgramTemplateSyntax !== 'function'
        || provider.inferMiniProgramTemplateProvider('index.ali.xml') !== 'alipay'
        || typeof runtime.createOakVirtualTsx !== 'function'
        || typeof templatePlugin !== 'function'
        || typeof renderPlugin !== 'function'
        || typeof nativeRender.createOakNativeRenderContract !== 'function'
        || typeof nativeTemplate.createOakNativeVirtualTsx !== 'function'
        || typeof nativeReuse.expandOakNativeComponent !== 'function'
    ) {
        throw new TypeError('The staged Oak CLI language runtime is incomplete.');
    }
    return oakCliManifest;
}

function packageVsix() {
const stagingRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'oak-assistant-vsix-'));
try {
    projectEntries.forEach((entry) => copyEntry(stagingRoot, entry));
    const developmentOakCliRoot = path.join(
        projectRoot,
        'node_modules',
        '@xuchangzju',
        'oak-cli'
    );
    copyEntry(stagingRoot, 'node_modules', {
        dereference: true,
        filter: (source) => (
            source !== developmentOakCliRoot
            && !source.startsWith(`${developmentOakCliRoot}${path.sep}`)
        ),
    });
    stageTypeScriptServerPlugin(stagingRoot);
    const oakCliManifest = stageOakCliRuntime(stagingRoot);

    const stagingScripts = {
        ...(packageJson.scripts as Record<string, string> | undefined),
    };
    // The staging tree contains compiled output only; the source tree already ran this hook.
    delete stagingScripts['vscode:prepublish'];
    const stagingManifest = {
        ...packageJson,
        scripts: stagingScripts,
        devDependencies: Object.fromEntries(
            Object.entries(packageJson.devDependencies || {})
                .filter(([name]) => name !== '@xuchangzju/oak-cli')
        ),
        dependencies: {
            ...packageJson.dependencies,
            // The compiled local plugin is staged as an ordinary dependency so
            // VS Code can discover it without following a development symlink.
            'oak-wechat-mp-typescript-plugin': '0.0.1',
            // Ship the public Oak CLI WXML runtime under its real package name.
            '@xuchangzju/oak-cli': oakCliManifest.version,
        },
    };
    fs.writeFileSync(
        path.join(stagingRoot, 'package.json'),
        `${JSON.stringify(stagingManifest, null, 4)}\n`,
        'utf8'
    );

    const vsceCli = path.join(
        path.dirname(runtimeRequire.resolve('@vscode/vsce/package.json')),
        'vsce'
    );
    const stagingOutput = path.join(stagingRoot, outputFileName);
    const result = spawnSync(
        process.execPath,
        [vsceCli, 'package', '--out', stagingOutput],
        {
            cwd: stagingRoot,
            encoding: 'utf8',
            stdio: 'inherit',
        }
    );
    if (result.error) {
        throw result.error;
    }
    if (result.status !== 0) {
        throw new Error(`vsce exited with code ${result.status}`);
    }
    fs.copyFileSync(stagingOutput, outputPath);
    console.log(`Created ${outputPath}`);
    if (process.argv.includes('--publish')) {
        const publishResult = spawnSync(
            process.execPath,
            [vsceCli, 'publish', '--packagePath', outputPath],
            {
                cwd: projectRoot,
                encoding: 'utf8',
                stdio: 'inherit',
            }
        );
        if (publishResult.error) {
            throw publishResult.error;
        }
        if (publishResult.status !== 0) {
            throw new Error(`vsce publish exited with code ${publishResult.status}`);
        }
    }
} finally {
    fs.rmSync(stagingRoot, { recursive: true, force: true });
}
}

if (require.main === module) packageVsix();

export { stageOakCliRuntime, stageTypeScriptServerPlugin };

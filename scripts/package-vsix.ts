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
    [key: string]: unknown;
};

const projectRoot = path.resolve(__dirname, '../..');
const packageJson = JSON.parse(
    fs.readFileSync(path.join(projectRoot, 'package.json'), 'utf8')
) as PackageManifest;
const outputFileName = `${packageJson.name}-${packageJson.version}.vsix`;
const outputPath = path.join(projectRoot, outputFileName);
const stagingRoot = fs.mkdtempSync(
    path.join(os.tmpdir(), 'oak-assistant-vsix-')
);

const projectEntries = [
    '.vscodeignore',
    'README.md',
    'LICENSE',
    'dist',
    'locales',
    'package.nls.json',
    'package.nls.zh-cn.json',
    'package.nls.zh-tw.json',
    'syntaxes',
];

function copyEntry(relativePath: string, options: { dereference?: boolean } = {}) {
    const source = path.join(projectRoot, relativePath);
    const target = path.join(stagingRoot, relativePath);
    fs.cpSync(source, target, {
        dereference: options.dereference === true,
        recursive: fs.statSync(source).isDirectory(),
    });
}

function stageTypeScriptServerPlugin() {
    const pluginRoot = path.join(
        stagingRoot,
        'node_modules',
        'oak-wechat-mp-typescript-plugin'
    );
    fs.rmSync(pluginRoot, { force: true, recursive: true });
    fs.mkdirSync(pluginRoot, { recursive: true });
    fs.copyFileSync(
        path.join(projectRoot, 'dist', 'typescript-plugin', 'index.js'),
        path.join(pluginRoot, 'index.js')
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

try {
    projectEntries.forEach((entry) => copyEntry(entry));
    copyEntry('node_modules', { dereference: true });
    stageTypeScriptServerPlugin();

    const stagingManifest = {
        ...packageJson,
        dependencies: {
            ...packageJson.dependencies,
            // The compiled local plugin is staged as an ordinary dependency so
            // VS Code can discover it without following a development symlink.
            'oak-wechat-mp-typescript-plugin': '0.0.1',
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
} finally {
    fs.rmSync(stagingRoot, { recursive: true, force: true });
}

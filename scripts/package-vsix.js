'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const projectRoot = path.resolve(__dirname, '..');
const packageJson = require(path.join(projectRoot, 'package.json'));
const outputFileName = `${packageJson.name}-${packageJson.version}.vsix`;
const outputPath = path.join(projectRoot, outputFileName);
const stagingRoot = fs.mkdtempSync(
    path.join(os.tmpdir(), 'oak-assistant-vsix-')
);

const projectEntries = [
    '.vscodeignore',
    'README.md',
    'LICENSE',
    'extension.js',
    'locales',
    'oak-cli-lib',
    'package.nls.json',
    'package.nls.zh-cn.json',
    'package.nls.zh-tw.json',
    'src',
    'syntaxes',
];

function copyEntry(relativePath, options = {}) {
    const source = path.join(projectRoot, relativePath);
    const target = path.join(stagingRoot, relativePath);
    fs.cpSync(source, target, {
        dereference: options.dereference === true,
        recursive: fs.statSync(source).isDirectory(),
    });
}

try {
    projectEntries.forEach((entry) => copyEntry(entry));
    copyEntry('node_modules', { dereference: true });

    const stagingManifest = {
        ...packageJson,
        dependencies: {
            ...packageJson.dependencies,
            // The local file dependency is copied as an ordinary package into
            // staging so vsce can traverse and include it on Windows.
            'oak-wechat-mp-typescript-plugin': '0.0.1',
        },
    };
    fs.writeFileSync(
        path.join(stagingRoot, 'package.json'),
        `${JSON.stringify(stagingManifest, null, 4)}\n`,
        'utf8'
    );

    const vsceCli = path.join(
        path.dirname(require.resolve('@vscode/vsce/package.json')),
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

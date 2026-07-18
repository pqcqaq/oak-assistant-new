'use strict';

const fs = require('node:fs');
const path = require('node:path');

const projectRoot = path.resolve(__dirname, '..');
const oakCliRoot = path.resolve(
    process.env.OAK_CLI_ROOT || path.join(projectRoot, '..', 'oak-cli')
);
const runtimeSource = path.join(
    oakCliRoot,
    'lib',
    'vscode',
    'wechatMpTypeScript'
);
const sharedSource = path.join(
    oakCliRoot,
    'tooling',
    'shared',
    'wechat-mp'
);
const runtimeTarget = path.join(projectRoot, 'oak-cli-lib');

function assertDirectory(directory, description) {
    if (!fs.existsSync(directory) || !fs.statSync(directory).isDirectory()) {
        throw new Error(
            `Cannot find ${description} at ${directory}. Build oak-cli first or set OAK_CLI_ROOT.`
        );
    }
}

assertDirectory(runtimeSource, 'oak-cli TypeScript runtime');
assertDirectory(sharedSource, 'oak-cli WeChat shared modules');

fs.rmSync(runtimeTarget, { recursive: true, force: true });
fs.cpSync(path.dirname(runtimeSource), path.join(runtimeTarget, 'vscode'), {
    recursive: true,
});
fs.cpSync(sharedSource, path.join(runtimeTarget, 'shared', 'wechat-mp'), {
    recursive: true,
});

console.log(`Synced Oak CLI runtime from ${oakCliRoot}`);

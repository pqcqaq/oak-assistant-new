'use strict';

const path = require('path');

const candidates = [
    path.resolve(__dirname, '..', 'oak-cli-lib', 'vscode', 'wechatMpTypeScript', 'tsserverPlugin'),
    path.resolve(__dirname, '..', '..', 'oak-cli-lib', 'vscode', 'wechatMpTypeScript', 'tsserverPlugin'),
    path.resolve(__dirname, '..', '..', '..', '..', 'lib', 'vscode', 'wechatMpTypeScript', 'tsserverPlugin'),
    path.resolve(__dirname, '..', '..', '..', '..', '..', 'lib', 'vscode', 'wechatMpTypeScript', 'tsserverPlugin'),
];

let plugin;
for (const candidate of candidates) {
    try {
        plugin = require(candidate);
        break;
    } catch (error) {
        if (error?.code !== 'MODULE_NOT_FOUND') {
            throw error;
        }
    }
}

if (!plugin) {
    throw new Error(`Cannot load Oak WXML tsserver plugin from: ${candidates.join(', ')}`);
}

module.exports = plugin;

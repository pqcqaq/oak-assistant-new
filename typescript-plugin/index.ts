'use strict';

const fs = require('node:fs');
const path = require('node:path');

const resolverPath = [
    path.resolve(__dirname, '..', 'oak-cli-resolver.js'),
    path.resolve(__dirname, '..', '..', 'oak-cli-resolver.js'),
    path.resolve(__dirname, '..', '..', 'dist', 'oak-cli-resolver.js'),
].find((candidate) => fs.existsSync(candidate));

if (!resolverPath) {
    throw new Error('Cannot find the Oak CLI dependency resolver.');
}

const { requireOakCliExport } = require(resolverPath);

module.exports = function oakWechatMpTypeScriptPlugin(modules) {
    return {
        create(info) {
            const plugin = requireOakCliExport(
                'wechat-mp/runtime/tsserverPlugin',
                { searchPaths: [info.project.getCurrentDirectory()] }
            )(modules);
            return plugin.create(info);
        },
    };
};

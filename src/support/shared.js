'use strict';

const fs = require('fs');
const path = require('path');
const { t } = require('../i18n');

function findSharedWechatMpRoot() {
    const candidates = [
        path.resolve(__dirname, '..', '..', 'oak-cli-lib', 'shared', 'wechat-mp'),
        path.resolve(__dirname, '..', '..', 'shared', 'wechat-mp'),
        path.resolve(__dirname, '..', '..', '..', '..', 'shared', 'wechat-mp'),
    ];
    return candidates.find((candidate) => fs.existsSync(candidate));
}

function requireWechatMpShared(moduleName) {
    const root = findSharedWechatMpRoot();
    if (!root) {
        throw new Error(t('error.sharedModulesMissing'));
    }
    return require(path.join(root, moduleName));
}

module.exports = {
    findSharedWechatMpRoot,
    requireWechatMpShared,
};

'use strict';

const path = require('path');
const { t } = require('../i18n');
const {
    findOakCliRoot,
    requireOakCliExport,
} = require('../../oak-cli-resolver');

function findSharedWechatMpRoot(options = {}) {
    const root = findOakCliRoot(options);
    return root
        ? path.join(root, 'tooling', 'shared', 'wechat-mp')
        : undefined;
}

function requireWechatMpShared(moduleName, options = {}) {
    try {
        return requireOakCliExport(`wechat-mp/shared/${moduleName}`, options);
    } catch (error) {
        if (error?.code === 'MODULE_NOT_FOUND' || error?.code === 'ERR_PACKAGE_PATH_NOT_EXPORTED') {
            throw new Error(t('error.sharedModulesMissing'), { cause: error });
        }
        throw error;
    }
}

module.exports = {
    findSharedWechatMpRoot,
    requireWechatMpShared,
};

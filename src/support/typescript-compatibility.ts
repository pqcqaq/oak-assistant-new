'use strict';

const { t } = require('../i18n');

const TYPESCRIPT_EXTENSION_ID = 'vscode.typescript-language-features';

function getConfigurationBoolean(vscode, section, name) {
    try {
        return vscode.workspace.getConfiguration(section).get(name, false) === true;
    } catch (_error) {
        return false;
    }
}

function isTypeScriptGoEnabled(vscode) {
    return getConfigurationBoolean(
        vscode,
        'js/ts',
        'experimental.useTsgo'
    ) || getConfigurationBoolean(
        vscode,
        'typescript',
        'experimental.useTsgo'
    );
}

function getTypeScriptVersionString(version) {
    if (typeof version === 'string') {
        return version;
    }
    return version?.versionString || version?.version;
}

function getTypeScriptMajorVersion(version) {
    const match = /^(\d+)/u.exec(String(version || '').trim());
    return match ? Number(match[1]) : undefined;
}

async function detectTypeScriptCompatibility(vscode) {
    if (isTypeScriptGoEnabled(vscode)) {
        return {
            enabled: false,
            isTypeScript7: true,
            source: 'tsgo',
            version: '7 (tsgo)',
        };
    }

    const extension = vscode.extensions.getExtension(TYPESCRIPT_EXTENSION_ID);
    if (!extension) {
        return {
            enabled: false,
            isTypeScript7: false,
            source: 'unavailable',
            version: undefined,
        };
    }

    try {
        await extension.activate();
        const api = extension.exports?.getAPI?.(0);
        const version = getTypeScriptVersionString(
            api?.getTypeScriptVersion?.()
        );
        const major = getTypeScriptMajorVersion(version);
        return {
            enabled: major === undefined || major <= 6,
            isTypeScript7: major !== undefined && major >= 7,
            source: 'typescript',
            version,
        };
    } catch (_error) {
        return {
            enabled: true,
            isTypeScript7: false,
            source: 'typescript',
            version: undefined,
        };
    }
}

function showTypeScriptCompatibilityWarning(vscode, compatibility) {
    if (!compatibility.isTypeScript7) {
        return Promise.resolve(undefined);
    }
    const selectAction = t('warning.selectCompatibleTypeScript');
    const settingsAction = t('warning.openTypeScriptSettings');
    return vscode.window.showWarningMessage(
        t('warning.typescript7Unsupported', {
            version: compatibility.version || '7',
        }),
        selectAction,
        settingsAction
    ).then((selection) => {
        if (selection === selectAction) {
            return vscode.commands.executeCommand(
                'typescript.selectTypeScriptVersion'
            );
        }
        if (selection === settingsAction) {
            return vscode.commands.executeCommand(
                'workbench.action.openSettings',
                '@id:js/ts.experimental.useTsgo'
            );
        }
        return undefined;
    });
}

module.exports = {
    TYPESCRIPT_EXTENSION_ID,
    detectTypeScriptCompatibility,
    getTypeScriptMajorVersion,
    getTypeScriptVersionString,
    isTypeScriptGoEnabled,
    showTypeScriptCompatibilityWarning,
};

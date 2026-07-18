import { t } from '../i18n';
import type { VscodeCompatibilityApi } from '../types';

const TYPESCRIPT_EXTENSION_ID = 'vscode.typescript-language-features';

interface TypeScriptCompatibility {
    enabled: boolean;
    isTypeScript7: boolean;
    source?: string;
    version?: string;
}

interface TypeScriptVersionInfo {
    versionString?: string;
    version?: string;
}

interface TypeScriptExtensionExports {
    getAPI?(version: number): {
        getTypeScriptVersion?(): string | TypeScriptVersionInfo;
    };
}

function getTypeScriptExtensionExports(value: unknown): TypeScriptExtensionExports | undefined {
    if (!value || typeof value !== 'object') {
        return undefined;
    }
    const candidate = value as { getAPI?: unknown };
    return typeof candidate.getAPI === 'function'
        ? value as TypeScriptExtensionExports
        : undefined;
}

function getConfigurationBoolean(
    vscode: VscodeCompatibilityApi,
    section: string,
    name: string
): boolean {
    try {
        return vscode.workspace.getConfiguration(section).get<boolean>(name, false) === true;
    } catch (_error) {
        return false;
    }
}

function isTypeScriptGoEnabled(vscode: VscodeCompatibilityApi): boolean {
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

function getTypeScriptVersionString(
    version: string | TypeScriptVersionInfo | undefined
): string | undefined {
    if (typeof version === 'string') {
        return version;
    }
    return version?.versionString || version?.version;
}

function getTypeScriptMajorVersion(version: string | undefined): number | undefined {
    const match = /^(\d+)/u.exec(String(version || '').trim());
    return match ? Number(match[1]) : undefined;
}

async function detectTypeScriptCompatibility(
    vscode: VscodeCompatibilityApi
): Promise<TypeScriptCompatibility> {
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
        const extensionExports = getTypeScriptExtensionExports(extension.exports);
        const api = extensionExports?.getAPI?.(0);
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

function showTypeScriptCompatibilityWarning(
    vscode: VscodeCompatibilityApi,
    compatibility: TypeScriptCompatibility
): PromiseLike<unknown> {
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

export {
    TYPESCRIPT_EXTENSION_ID,
    TypeScriptCompatibility,
    detectTypeScriptCompatibility,
    getTypeScriptMajorVersion,
    getTypeScriptVersionString,
    isTypeScriptGoEnabled,
    showTypeScriptCompatibilityWarning,
};

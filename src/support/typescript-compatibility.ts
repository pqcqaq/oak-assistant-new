import { getLocale, t } from '../i18n';
import type { VscodeCompatibilityApi } from '../types';
import type { ExtensionAPI } from 'typescript-native-api/dist/vscode/extensionApi';

const TYPESCRIPT_EXTENSION_ID = 'vscode.typescript-language-features';
const OAK_TYPESCRIPT_PLUGIN_ID = 'oak-wechat-mp-typescript-plugin';

interface TypeScriptCompatibility {
    enabled: boolean;
    isTypeScript7: boolean;
    source?: string;
    version?: string;
    nativeAPI?: ExtensionAPI;
}

function nativeAPI(value: unknown): ExtensionAPI | undefined {
    if (!value || typeof value !== 'object') return undefined;
    const candidate = value as Partial<ExtensionAPI>;
    return typeof candidate.onLanguageServerInitialized === 'function'
        && typeof candidate.registerLspMiddleware === 'function'
        && typeof candidate.registerContentMappers === 'function' ? candidate as ExtensionAPI : undefined;
}

interface TypeScriptVersionInfo {
    versionString?: string;
    version?: string;
}

interface TypeScriptExtensionExports {
    getAPI?(version: number): {
        configurePlugin?(pluginId: string, configuration: unknown): void;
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
    const preview = vscode.extensions.getExtension('typescriptteam.native-preview');
    if (preview) {
        await preview.activate();
        const api = nativeAPI(preview.exports);
        if (api) return { enabled: false, isTypeScript7: true, source: 'native-api', version: '7', nativeAPI: api };
    }
    if (isTypeScriptGoEnabled(vscode)) {
        const extension = vscode.extensions.getExtension(TYPESCRIPT_EXTENSION_ID);
        if (extension) {
            await extension.activate();
            const api = nativeAPI(extension.exports);
            if (api) return { enabled: false, isTypeScript7: true, source: 'native-api', version: '7', nativeAPI: api };
        }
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
        const native = nativeAPI(extension.exports);
        if (native) return { enabled: false, isTypeScript7: true, source: 'native-api', version: '7', nativeAPI: native };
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

async function configureOakTypeScriptPlugin(
    vscode: VscodeCompatibilityApi
): Promise<boolean> {
    const extension = vscode.extensions.getExtension(TYPESCRIPT_EXTENSION_ID);
    if (!extension) {
        return false;
    }
    try {
        await extension.activate();
        const extensionExports = getTypeScriptExtensionExports(extension.exports);
        const api = extensionExports?.getAPI?.(0);
        if (!api?.configurePlugin) {
            return false;
        }
        api.configurePlugin(OAK_TYPESCRIPT_PLUGIN_ID, {
            locale: getLocale(),
            renderDebug: {
                enabled: getConfigurationBoolean(
                    vscode,
                    'oak-assistant',
                    'debug.enabled'
                ),
            },
        });
        return true;
    } catch (_error) {
        return false;
    }
}

function showTypeScriptCompatibilityWarning(
    vscode: VscodeCompatibilityApi,
    compatibility: TypeScriptCompatibility
): PromiseLike<unknown> {
    if (!compatibility.isTypeScript7 || compatibility.nativeAPI) {
        return Promise.resolve(undefined);
    }
    const settingsAction = t('warning.openTypeScriptSettings');
    return vscode.window.showWarningMessage(
        t('warning.typescriptNativeUpgrade', {
            version: compatibility.version || '7',
        }),
        settingsAction
    ).then((selection) => {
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
    OAK_TYPESCRIPT_PLUGIN_ID,
    TYPESCRIPT_EXTENSION_ID,
    TypeScriptCompatibility,
    configureOakTypeScriptPlugin,
    detectTypeScriptCompatibility,
    getTypeScriptMajorVersion,
    getTypeScriptVersionString,
    isTypeScriptGoEnabled,
    showTypeScriptCompatibilityWarning,
};

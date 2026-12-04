import assert from 'node:assert/strict';
import test from 'node:test';
import {
    initializeI18n,
} from '../src/i18n';
import {
    configureOakTypeScriptPlugin,
    detectTypeScriptCompatibility,
    getTypeScriptMajorVersion,
    isTypeScriptGoEnabled,
    showTypeScriptCompatibilityWarning,
} from '../src/support/typescript-compatibility';
import { supportsNativeTypeScriptSDK } from '../src/support/native-typescript-session';
import { NativeTypeScriptSession } from '../src/support/native-typescript-session';

test('Native session skips cancelled queued work and discards an in-flight cancelled result', async () => {
    const overlay = {};
    const sdk = { isCurrent: () => true };
    const Session = NativeTypeScriptSession as unknown as new (...args: unknown[]) => NativeTypeScriptSession;
    const session = new Session({}, sdk, () => undefined);
    Object.assign(session, { overlay, preparedRevision: 0 });
    const token = { isCancellationRequested: false };
    let release!: () => void;
    let started!: () => void;
    const begun = new Promise<void>(resolve => { started = resolve; });
    const gate = new Promise<void>(resolve => { release = resolve; });
    const running = session.withSnapshot([], [], async () => { started(); await gate; return 'obsolete'; }, token);
    await begun;
    const queuedToken = { isCancellationRequested: false };
    const queued = session.withSnapshot([], [], async () => assert.fail('Cancelled queued request ran'), queuedToken);
    queuedToken.isCancellationRequested = true;
    token.isCancellationRequested = true;
    release();
    assert.equal(await running, undefined);
    assert.equal(await queued, undefined);
    assert.equal(await session.withSnapshot([], [], async () => 'current'), 'current');
});

function createVscode({
    legacyTsgo = false,
    tsgo = false,
    version = '6.0.0',
    warningSelection,
    renderDebug = false,
}: any = {}) {
    const commandCalls = [];
    const configurePluginCalls = [];
    const warningCalls = [];
    return {
        commandCalls,
        configurePluginCalls,
        commands: {
            executeCommand(...args) {
                commandCalls.push(args);
                return Promise.resolve(undefined);
            },
        },
        extensions: {
            getExtension() {
                return {
                    activate() {
                        return Promise.resolve(undefined);
                    },
                    exports: {
                        getAPI() {
                            return {
                                configurePlugin(...args) {
                                    configurePluginCalls.push(args);
                                },
                                getTypeScriptVersion() {
                                    return { versionString: version };
                                },
                            };
                        },
                    },
                };
            },
        },
        warningCalls,
        window: {
            showWarningMessage(...args) {
                warningCalls.push(args);
                return Promise.resolve(warningSelection);
            },
        },
        workspace: {
            getConfiguration(section) {
                return {
                    get(name, defaultValue) {
                        if (
                            section === 'oak-assistant'
                            && name === 'debug.enabled'
                        ) {
                            return renderDebug;
                        }
                        if (name !== 'experimental.useTsgo') {
                            return defaultValue;
                        }
                        if (section === 'js/ts') {
                            return tsgo;
                        }
                        if (section === 'typescript') {
                            return legacyTsgo;
                        }
                        return defaultValue;
                    },
                };
            },
        },
    };
}

test.afterEach(() => {
    initializeI18n('en-US');
});

test('requires native TS7.1 and accepts beta versions', () => {
    for (const [version, supported] of [['7.0.2', false], ['7.1.0-beta', true], ['7.1.0', true], ['8.0.0', true], ['6.0.3', false]] as const) {
        assert.equal(supportsNativeTypeScriptSDK({ version } as import('typescript-native-api/dist/vscode/extensionApi').TypeScriptSDK), supported);
    }
});

test('detects both current and legacy global tsgo settings', async () => {
    for (const vscode of [
        createVscode({ tsgo: true }),
        createVscode({ legacyTsgo: true }),
    ]) {
        assert.equal(isTypeScriptGoEnabled(vscode), true);
        assert.deepEqual(await detectTypeScriptCompatibility(vscode), {
            enabled: false,
            isTypeScript7: true,
            source: 'tsgo',
            version: '7 (tsgo)',
        });
    }
});

test('enables tsserver plugins through TypeScript 6 and falls back on TypeScript 7', async () => {
    assert.equal(
        (await detectTypeScriptCompatibility(createVscode({ version: '6.1.0' }))).enabled,
        true
    );
    assert.deepEqual(
        await detectTypeScriptCompatibility(createVscode({ version: '7.0.0-dev' })),
        {
            enabled: false,
            isTypeScript7: true,
            source: 'typescript',
            version: '7.0.0-dev',
        }
    );
    assert.equal(getTypeScriptMajorVersion('7.0.0-dev'), 7);
});

test('forwards the render debug setting to the contributed tsserver plugin', async () => {
    const vscode = createVscode({ renderDebug: true });
    assert.equal(await configureOakTypeScriptPlugin(vscode), true);
    assert.deepEqual(vscode.configurePluginCalls, [[
        'oak-wechat-mp-typescript-plugin',
        {
            locale: 'en_US',
            renderDebug: {
                enabled: true,
            },
        },
    ]]);
});

test('detects the native API even when the built-in extension has no legacy version selector', async () => {
    const vscode = createVscode();
    vscode.extensions.getExtension = () => ({
        activate: async () => undefined,
        exports: { registerLspMiddleware() {}, registerContentMappers() {}, onLanguageServerInitialized() {} },
    } as any);
    const result = await detectTypeScriptCompatibility(vscode);
    assert.equal(result.isTypeScript7, true);
    assert.equal(result.source, 'native-api');
});

test('shows a localized TS7.1 upgrade notice without starting or suggesting a TS5 fallback', async () => {
    initializeI18n('zh-CN');
    const vscode = createVscode({
        version: '7.0.0',
        warningSelection: '选择 TypeScript 版本',
    });
    await showTypeScriptCompatibilityWarning(vscode, {
        enabled: false,
        isTypeScript7: true,
        version: '7.0.0',
    });

    assert.equal(vscode.warningCalls.length, 1);
    assert.match(vscode.warningCalls[0][0], /7\.1/u);
    assert.deepEqual(vscode.commandCalls, []);
});

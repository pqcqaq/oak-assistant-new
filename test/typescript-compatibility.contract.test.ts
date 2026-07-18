'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
    initializeI18n,
} = require('../src/i18n');
const {
    detectTypeScriptCompatibility,
    getTypeScriptMajorVersion,
    isTypeScriptGoEnabled,
    showTypeScriptCompatibilityWarning,
} = require('../src/support/typescript-compatibility');

function createVscode({
    legacyTsgo = false,
    tsgo = false,
    version = '6.0.0',
    warningSelection,
}: any = {}) {
    const commandCalls = [];
    const warningCalls = [];
    return {
        commandCalls,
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

test('shows a localized TypeScript 7 warning and opens version selection', async () => {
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
    assert.match(vscode.warningCalls[0][0], /TypeScript 6 或更低版本/u);
    assert.match(vscode.warningCalls[0][0], /重启 VS Code/u);
    assert.match(vscode.warningCalls[0][0], /元数据/u);
    assert.deepEqual(vscode.commandCalls, [
        ['typescript.selectTypeScriptVersion'],
    ]);
});

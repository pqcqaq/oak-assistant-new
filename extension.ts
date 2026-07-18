'use strict';

import type { ExtensionContext, TextDocument } from 'vscode';

const vscode = require('vscode');
const {
    configureOakCliSearchPaths,
} = require('./oak-cli-resolver');
configureOakCliSearchPaths(
    (vscode.workspace.workspaceFolders || []).map((folder) => folder.uri.fsPath)
);
const {
    getLocale,
    initializeI18n,
    t,
} = require('./src/i18n');
initializeI18n(vscode.env?.language);
const { analyzeTemplateDocument } = require('./src/analysis/document-analysis');
const { LessClassStore } = require('./src/analysis/less-classes');
const {
    MetadataStore,
    createBuiltinAttributeProp,
    createComponentAliases,
    createPropAliases,
    createPropCompletionNames,
    findNearestDefaultMetadataPath,
    normalizeMetadataComponents,
} = require('./src/metadata/store');
const {
    createSemanticTokensBuilder,
    buildSemanticTokens,
} = require('./src/providers/semantic-tokens');
const {
    formatCompletionDebugInfo,
    getActiveCompletionDebugInfo,
    getCompletionDebugInfo,
    getPropCompletionContext,
    pickCurrentProp,
    provideCompletionItems,
} = require('./src/providers/completion');
const {
    findComponentProp,
    formatComponentHover,
    formatPropHover,
    isComponentTagHoverEnabled,
    provideHover,
    toggleComponentTagHover,
} = require('./src/providers/hover');
const {
    analyzeDocument,
    provideDefinition,
} = require('./src/providers/definition');
const { updateDiagnostics } = require('./src/providers/diagnostics');
const {
    formatXmlDocument,
    isXmlFormattingDocument,
} = require('./src/providers/formatting');
const { RainbowTagsController } = require('./src/providers/rainbow-tags');
const { OakTypeScriptTemplateService } = require('./src/providers/typescript');
const {
    StyleLinksController,
    createStyleLinkDecorationOptions,
    createStyleLinkRanges,
} = require('./src/providers/style-links');
const {
    getAttributeAtPosition,
    getAttributeNames,
    getCurrentAttributeNameInfo,
    getOpenTagRangeAt,
    isInsideQuotedValue,
} = require('./src/providers/template-context');
const {
    TEMPLATE_FILE_PATTERNS,
    TEMPLATE_LANGUAGES,
    WXML_SEMANTIC_TOKEN_TYPES,
} = require('./src/support/constants');
const {
    isMpTemplateDocument,
    normalizePath,
} = require('./src/support/paths');
const {
    detectTypeScriptCompatibility,
    showTypeScriptCompatibilityWarning,
} = require('./src/support/typescript-compatibility');

const XML_DOCUMENT_SELECTOR = TEMPLATE_LANGUAGES.flatMap((language) => (
    TEMPLATE_FILE_PATTERNS.map((pattern) => ({
        scheme: 'file',
        language,
        pattern,
    }))
));

const FORMAT_DOCUMENT_SELECTOR = TEMPLATE_LANGUAGES.flatMap((language) => (
    ['**/*.xml', '**/*.wxml'].map((pattern) => ({
        scheme: 'file',
        language,
        pattern,
    }))
));

function createMetadataStore(
    context: ExtensionContext,
    options: { useOakComponentMetadata?: boolean } = {}
) {
    const lessClassStore = new LessClassStore({
        sourceProvider(filePath) {
            const normalizedFilePath = normalizePath(filePath);
            return vscode.workspace.textDocuments.find((document) => (
                document.uri?.fsPath &&
                normalizePath(document.uri.fsPath) === normalizedFilePath
            ))?.getText();
        },
    });
    let metadataStore;
    metadataStore = new MetadataStore({
        vscode,
        context,
        analysisDependencies: [lessClassStore],
        analyzeDocument: (document) => analyzeTemplateDocument(document, {
            vscode,
            lessClassStore,
            templateSymbols: metadataStore?.getTemplateSymbols(document),
        }),
        useOakComponentMetadata: options.useOakComponentMetadata,
    });
    return metadataStore;
}

function getErrorMessage(error) {
    if (error && typeof error.stack === 'string' && error.stack) {
        return error.stack;
    }
    return error && error.message ? error.message : String(error);
}

function getErrorSummary(error) {
    return error && error.message ? error.message : String(error);
}

function logExtensionError(
    metadataStore: any,
    phase: string,
    error: unknown,
    document?: TextDocument
) {
    const file = document?.uri?.fsPath ? ` ${document.uri.fsPath}` : '';
    metadataStore.output?.appendLine?.(
        `[${t('log.error')}] ${phase}${file}: ${getErrorMessage(error)}`
    );
}

function safeReloadMetadata(metadataStore) {
    try {
        metadataStore.reload();
    } catch (error) {
        logExtensionError(metadataStore, t('phase.reloadMetadata'), error);
    }
}

function safeUpdateDiagnostics(metadataStore, diagnosticsCollection, document) {
    try {
        updateDiagnostics(metadataStore, diagnosticsCollection, document);
    } catch (error) {
        logExtensionError(metadataStore, t('phase.updateDiagnostics'), error, document);
        if (!document?.uri) {
            return;
        }
        try {
            const start = new vscode.Position(0, 0);
            const diagnostic = new vscode.Diagnostic(
                new vscode.Range(start, start),
                t('diagnostic.analysisFailed', {
                    error: getErrorSummary(error),
                }),
                vscode.DiagnosticSeverity.Error
            );
            diagnostic.code = 'oak-wxml-analysis-failed';
            diagnostic.source = 'oak-wechat-mp-xml';
            diagnosticsCollection.set(document.uri, [diagnostic]);
        } catch (publishError) {
            logExtensionError(
                metadataStore,
                t('phase.publishFailureDiagnostic'),
                publishError,
                document
            );
        }
    }
}

function registerCommands(context, metadataStore, diagnosticsCollection) {
    context.subscriptions.push(
        vscode.commands.registerCommand('oak.wechatMpXml.reloadMetadata', () => {
            safeReloadMetadata(metadataStore);
            vscode.workspace.textDocuments.forEach((document) => {
                safeUpdateDiagnostics(metadataStore, diagnosticsCollection, document);
            });
            vscode.window.showInformationMessage(t('command.metadataReloaded'));
        }),
        vscode.commands.registerCommand('oak.wechatMpXml.showStatus', () => {
            const editor = vscode.window.activeTextEditor;
            const document = editor?.document;
            const status = metadataStore.getStatus(document);
            const completionStatus = formatCompletionDebugInfo(
                getActiveCompletionDebugInfo(metadataStore)
            );
            metadataStore.output.show(true);
            metadataStore.output.appendLine(`[${t('log.status')}]\n${status}\n${completionStatus}`);
            vscode.window.showInformationMessage(t('status.message', {
                status: status.split('\n')[0],
            }));
        }),
        vscode.commands.registerCommand('oak.wechatMpXml.showCurrentProps', async () => {
            const info = getActiveCompletionDebugInfo(metadataStore);
            metadataStore.output.show(true);
            metadataStore.output.appendLine(`[${t('log.currentProps')}]\n${formatCompletionDebugInfo(info)}`);

            if (!info.supported || info.reason) {
                vscode.window.showWarningMessage(t('status.message', {
                    status: info.reason,
                }));
                return;
            }

            const props = info.propNames.length
                ? info.propNames.join(', ')
                : t('common.none');
            vscode.window.showInformationMessage(t('status.currentProps', {
                props,
                tag: info.tagName,
            }));
        }),
        vscode.commands.registerCommand('oak.wechatMpXml.pickCurrentProp', () => (
            pickCurrentProp(metadataStore)
        )),
        vscode.commands.registerCommand('oak.wechatMpXml.toggleComponentTagHover', () => (
            toggleComponentTagHover()
        ))
    );
}

function registerLanguageProviders(
    context,
    metadataStore,
    diagnosticsCollection,
    typeScriptService,
    semanticLegend,
    styleLinksController
) {
    const lessWatcher = vscode.workspace.createFileSystemWatcher('**/*.less');
    let styleRefreshTimer;
    const refreshStyleDiagnostics = () => {
        styleRefreshTimer = undefined;
        metadataStore.invalidateAnalysis();
        vscode.workspace.textDocuments
            .filter(isMpTemplateDocument)
            .forEach((document) => {
                safeUpdateDiagnostics(metadataStore, diagnosticsCollection, document);
            });
        styleLinksController.refreshVisibleEditors();
    };
    const scheduleStyleDiagnosticsRefresh = () => {
        if (styleRefreshTimer) {
            clearTimeout(styleRefreshTimer);
        }
        styleRefreshTimer = setTimeout(refreshStyleDiagnostics, 100);
    };
    const isLessDocument = (document) => (
        document?.uri?.scheme === 'file' &&
        document.uri.fsPath?.toLowerCase().endsWith('.less')
    );
    context.subscriptions.push(
        vscode.languages.registerDocumentFormattingEditProvider(
            FORMAT_DOCUMENT_SELECTOR,
            {
                provideDocumentFormattingEdits(document, formattingOptions) {
                    if (!isXmlFormattingDocument(document)) {
                        return [];
                    }
                    const source = document.getText();
                    const formatConfig = vscode.workspace.getConfiguration(
                        'oak.wechatMpXml.format',
                        document.uri
                    );
                    const formatted = formatXmlDocument(source, {
                        insertSpaces: formattingOptions.insertSpaces,
                        maxLineLength: formatConfig.get('maxLineLength', 120),
                        tabSize: formattingOptions.tabSize,
                    });
                    if (formatted === undefined || formatted === source) {
                        return [];
                    }
                    return [vscode.TextEdit.replace(
                        new vscode.Range(
                            document.positionAt(0),
                            document.positionAt(source.length)
                        ),
                        formatted
                    )];
                },
            }
        ),
        vscode.languages.registerCompletionItemProvider(
            XML_DOCUMENT_SELECTOR,
            {
                async provideCompletionItems(document, position) {
                    return await typeScriptService.provideCompletionItems(document, position) ||
                        provideCompletionItems(metadataStore, document, position);
                },
            },
            '<',
            ' ',
            '\n',
            '\t',
            '-',
            ':',
            '.'
        ),
        vscode.languages.registerDefinitionProvider(
            XML_DOCUMENT_SELECTOR,
            {
                async provideDefinition(document, position) {
                    return await typeScriptService.provideDefinition(document, position) ||
                        provideDefinition(metadataStore, document, position);
                },
            }
        ),
        vscode.languages.registerHoverProvider(
            XML_DOCUMENT_SELECTOR,
            {
                async provideHover(document, position) {
                    return await typeScriptService.provideHover(document, position) ||
                        provideHover(metadataStore, document, position);
                },
            }
        ),
        vscode.languages.registerDocumentSemanticTokensProvider(
            XML_DOCUMENT_SELECTOR,
            {
                provideDocumentSemanticTokens(document) {
                    if (!isMpTemplateDocument(document)) {
                        return undefined;
                    }
                    return buildSemanticTokens(metadataStore, document, semanticLegend);
                },
            },
            semanticLegend
        ),
        vscode.workspace.onDidOpenTextDocument((document) => {
            if (isLessDocument(document)) {
                scheduleStyleDiagnosticsRefresh();
                return;
            }
            safeUpdateDiagnostics(metadataStore, diagnosticsCollection, document);
            typeScriptService.scheduleDiagnostics(document);
        }),
        vscode.workspace.onDidChangeTextDocument((event) => {
            if (isLessDocument(event.document)) {
                scheduleStyleDiagnosticsRefresh();
                return;
            }
            safeUpdateDiagnostics(metadataStore, diagnosticsCollection, event.document);
            typeScriptService.scheduleDiagnostics(event.document);
        }),
        vscode.workspace.onDidChangeConfiguration((event) => {
            if (!event.affectsConfiguration('oak.wechatMpXml.debug.enabled')) {
                return;
            }
            typeScriptService.clear();
            vscode.workspace.textDocuments
                .filter(isMpTemplateDocument)
                .forEach((document) => {
                    typeScriptService.scheduleDiagnostics(document, 0);
                });
        }),
        vscode.workspace.onDidCloseTextDocument((document) => {
            diagnosticsCollection.delete(document.uri);
            typeScriptService.deleteDiagnostics(document);
            if (isLessDocument(document)) {
                scheduleStyleDiagnosticsRefresh();
            }
        }),
        lessWatcher.onDidCreate(scheduleStyleDiagnosticsRefresh),
        lessWatcher.onDidChange(scheduleStyleDiagnosticsRefresh),
        lessWatcher.onDidDelete(scheduleStyleDiagnosticsRefresh),
        lessWatcher,
        {
            dispose() {
                if (styleRefreshTimer) {
                    clearTimeout(styleRefreshTimer);
                }
            },
        }
    );
}

async function activate(context) {
    initializeI18n(vscode.env?.language);
    const typeScriptCompatibility = await detectTypeScriptCompatibility(vscode);
    const metadataStore = createMetadataStore(context, {
        useOakComponentMetadata: !typeScriptCompatibility.enabled,
    });
    const rainbowTagsController = new RainbowTagsController(vscode);
    const styleLinksController = new StyleLinksController(vscode, metadataStore);
    const diagnosticsCollection = vscode.languages.createDiagnosticCollection('oak-wechat-mp-xml');
    const typeScriptDiagnosticsCollection = vscode.languages.createDiagnosticCollection(
        'oak-wechat-mp-typescript'
    );
    const typeScriptService = new OakTypeScriptTemplateService({
        diagnosticsCollection: typeScriptDiagnosticsCollection,
        enabled: typeScriptCompatibility.enabled,
        metadataStore,
        onDebugArtifacts(artifacts) {
            metadataStore.output.appendLine(
                `[${t('log.debug')}] ${t('log.typescriptDebugArtifacts', {
                    map: artifacts.mapFilePath,
                    virtual: artifacts.outputFilePath,
                })}`
            );
        },
        onDebugError(error, document) {
            logExtensionError(
                metadataStore,
                t('phase.writeTypeScriptDebugArtifacts'),
                error,
                document
            );
        },
        onError(error, document) {
            logExtensionError(
                metadataStore,
                t('phase.typescriptRequest'),
                error,
                document
            );
        },
    });
    const semanticLegend = new vscode.SemanticTokensLegend(WXML_SEMANTIC_TOKEN_TYPES, []);
    metadataStore.output.appendLine(
        `[activate] ${t('log.activated', { locale: getLocale() })}`
    );
    metadataStore.output.appendLine(
        `[typescript] ${t(typeScriptCompatibility.enabled
            ? 'log.typescriptFull'
            : 'log.typescriptFallback', {
            version: typeScriptCompatibility.version || t('common.unknown'),
        })}`
    );
    void showTypeScriptCompatibilityWarning(
        vscode,
        typeScriptCompatibility
    );
    safeReloadMetadata(metadataStore);
    context.subscriptions.push(diagnosticsCollection);
    context.subscriptions.push(typeScriptService);
    context.subscriptions.push(rainbowTagsController);
    context.subscriptions.push(styleLinksController);

    metadataStore.onDidReload = () => {
        typeScriptService.clear();
        vscode.workspace.textDocuments
            .filter(isMpTemplateDocument)
            .forEach((document) => {
                safeUpdateDiagnostics(metadataStore, diagnosticsCollection, document);
                typeScriptService.scheduleDiagnostics(document, 0);
            });
    };

    registerCommands(context, metadataStore, diagnosticsCollection);
    registerLanguageProviders(
        context,
        metadataStore,
        diagnosticsCollection,
        typeScriptService,
        semanticLegend,
        styleLinksController
    );

    vscode.workspace.textDocuments.forEach((document) => {
        safeUpdateDiagnostics(metadataStore, diagnosticsCollection, document);
        typeScriptService.scheduleDiagnostics(document, 0);
    });

    context.subscriptions.push({
        dispose() {
            metadataStore.dispose();
            diagnosticsCollection.dispose();
        },
    });
}

function deactivate() {}

module.exports = {
    activate,
    deactivate,
    __test: {
        analyzeDocument,
        createBuiltinAttributeProp,
        createComponentAliases,
        createPropAliases,
        createPropCompletionNames,
        createSemanticTokensBuilder,
        createStyleLinkDecorationOptions,
        createStyleLinkRanges,
        detectTypeScriptCompatibility,
        getLocale,
        initializeI18n,
        findNearestDefaultMetadataPath,
        findComponentProp,
        formatCompletionDebugInfo,
        formatComponentHover,
        formatPropHover,
        formatXmlDocument,
        getAttributeAtPosition,
        getAttributeNames,
        getActiveCompletionDebugInfo,
        getCompletionDebugInfo,
        getCurrentAttributeNameInfo,
        getPropCompletionContext,
        getOpenTagRangeAt,
        isInsideQuotedValue,
        isComponentTagHoverEnabled,
        isXmlFormattingDocument,
        normalizeMetadataComponents,
        pickCurrentProp,
        provideCompletionItems,
        provideDefinition,
        provideHover,
        safeUpdateDiagnostics,
        showTypeScriptCompatibilityWarning,
        toggleComponentTagHover,
    },
};

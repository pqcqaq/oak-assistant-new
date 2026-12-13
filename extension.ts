import * as vscode from 'vscode';
import type { ExtensionContext, TextDocument } from 'vscode';
import './src/support/bootstrap';
import { analyzeTemplateDocument } from './src/analysis/document-analysis';
import { LessClassStore } from './src/analysis/less-classes';
import {
    getLocale,
    initializeI18n,
    t,
} from './src/i18n';
import {
    MetadataStore,
    createBuiltinAttributeProp,
    createComponentAliases,
    createPropAliases,
    createPropCompletionNames,
    findNearestDefaultMetadataPath,
    mergeComponentMaps,
    normalizeMetadataComponents,
} from './src/metadata/store';
import {
    formatCompletionDebugInfo,
    getActiveCompletionDebugInfo,
    getCompletionDebugInfo,
    getPropCompletionContext,
    isMetadataOnlyCompletionContext,
    mergeCompletionLists,
    pickCurrentProp,
    provideCompletionItems,
} from './src/providers/completion';
import {
    analyzeDocument,
    provideComponentDefinition,
    provideDefinition,
} from './src/providers/definition';
import { updateDiagnostics } from './src/providers/diagnostics';
import {
    formatXmlDocument,
    isXmlFormattingDocument,
} from './src/providers/formatting';
import {
    findComponentProp,
    formatComponentHover,
    formatPropHover,
    isComponentTagHoverEnabled,
    provideHover,
    toggleComponentTagHover,
} from './src/providers/hover';
import {
    collectI18nCallRanges,
    createI18nLinkRanges,
    I18nLinksController,
} from './src/providers/i18n-links';
import { RainbowTagsController } from './src/providers/rainbow-tags';
import {
    createSemanticTokensBuilder,
    buildSemanticTokens,
} from './src/providers/semantic-tokens';
import {
    StyleLinksController,
    createStyleLinkDecorationOptions,
    createStyleLinkRanges,
} from './src/providers/style-links';
import {
    getAttributeAtPosition,
    getAttributeNames,
    getCurrentAttributeNameInfo,
    getOpenTagRangeAt,
    isInsideQuotedValue,
} from './src/providers/template-context';
import {
    OakTypeScriptTemplateService,
    resolveTemplateProjectRootPath,
    writeProjectDebugArtifacts,
} from './src/providers/typescript';
import {
    TEMPLATE_FILE_PATTERNS,
    TEMPLATE_LANGUAGES,
    WXML_SEMANTIC_TOKEN_TYPES,
} from './src/support/constants';
import {
    isMpTemplateDocument,
    normalizePath,
} from './src/support/paths';
import {
    getPerformanceSnapshot,
    measurePerformance,
    measurePerformanceAsync,
    recordPerformance,
    startPerformance,
} from './src/support/performance';
import {
    configureOakTypeScriptPlugin,
    detectTypeScriptCompatibility,
    showTypeScriptCompatibilityWarning,
} from './src/support/typescript-compatibility';
import { OakNativeTypeScriptService } from './src/providers/typescript-native';
import type { VscodeTextDocumentLike } from './src/types';
import type { MetadataStore as MetadataStoreType } from './src/metadata/store';
import type { DebugArtifactPaths } from './src/support/debug-artifacts';
import { registerCreateOakComponentCommand } from './src/commands/create-oak-component';
import { registerConvertLegacyPageConfigCommand } from './src/commands/convert-page-config';
import { registerConvertToMultiPlatformCommand } from './src/commands/convert-multi-platform';
import {
    createOakComponent,
    createOakComponentPlan,
    discoverOakEntityCandidates,
    normalizeOakComponentName,
    resolveOakComponentCreationTarget,
} from './src/oak/component-creation';
import {
    convertLegacyPageConfig,
    createLegacyPageConfigSource,
    resolveLegacyPageConfigTarget,
} from './src/oak/page-config-conversion';


const XML_DOCUMENT_SELECTOR = TEMPLATE_LANGUAGES.flatMap((language) => (
    TEMPLATE_FILE_PATTERNS.map((pattern) => ({
        scheme: 'file',
        language,
        pattern,
    }))
));

const FORMAT_DOCUMENT_SELECTOR = TEMPLATE_LANGUAGES.flatMap((language) => (
    ['**/*.xml', '**/*.wxml', '**/*.axml'].map((pattern) => ({
        scheme: 'file',
        language,
        pattern,
    }))
));

function createMetadataStore(
    context: ExtensionContext,
    options: { useOakComponentMetadata?: boolean } = {}
): MetadataStoreType {
    const lessClassStore = new LessClassStore({
        sourceProvider(filePath) {
            const normalizedFilePath = normalizePath(filePath);
            return vscode.workspace.textDocuments.find((document) => (
                document.uri?.fsPath &&
                normalizePath(document.uri.fsPath) === normalizedFilePath
            ))?.getText();
        },
    });
    let metadataStore: MetadataStoreType | undefined;
    metadataStore = new MetadataStore({
        vscode,
        context,
        analysisDependencies: [lessClassStore],
        analyzeDocument: (document: VscodeTextDocumentLike) => analyzeTemplateDocument(document, {
            vscode,
            lessClassStore,
            templateSymbols: metadataStore?.getTemplateSymbols(document),
        }),
        useOakComponentMetadata: options.useOakComponentMetadata,
    });
    return metadataStore;
}

function getErrorMessage(error: unknown): string {
    if (error instanceof Error && error.stack) {
        return error.stack;
    }
    return error instanceof Error ? error.message : String(error);
}

function getErrorSummary(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
}

function isTypeScriptServerError(error: unknown): boolean {
    return /TypeScript Server Error/iu.test(getErrorSummary(error));
}

function publishTypeScriptServerErrorDiagnostic(
    diagnosticsCollection: vscode.DiagnosticCollection,
    document: TextDocument,
    error: unknown
): boolean {
    if (!isTypeScriptServerError(error) || !document?.uri) {
        return false;
    }
    const firstLineLength = document.lineAt(0).text.length;
    const diagnostic = new vscode.Diagnostic(
        new vscode.Range(
            new vscode.Position(0, 0),
            new vscode.Position(0, firstLineLength)
        ),
        t('diagnostic.typeScriptServerCrashed', {
            error: getErrorSummary(error),
        }),
        vscode.DiagnosticSeverity.Error
    );
    diagnostic.code = 'oak-wxml-typescript-server-error';
    diagnostic.source = 'oak-assistant';
    diagnosticsCollection.set(document.uri, [diagnostic]);
    return true;
}

function logExtensionError(
    metadataStore: MetadataStoreType,
    phase: string,
    error: unknown,
    document?: TextDocument
) {
    const file = document?.uri?.fsPath ? ` ${document.uri.fsPath}` : '';
    metadataStore.output?.appendLine?.(
        `[${t('log.error')}] ${phase}${file}: ${getErrorMessage(error)}`
    );
}

function safeReloadMetadata(metadataStore: MetadataStoreType): void {
    try {
        measurePerformance('extension.safeReloadMetadata', () => metadataStore.reload());
    } catch (error) {
        logExtensionError(metadataStore, t('phase.reloadMetadata'), error);
    }
}

function safeUpdateDiagnostics(
    metadataStore: MetadataStoreType,
    diagnosticsCollection: vscode.DiagnosticCollection,
    document: TextDocument
): void {
    try {
        measurePerformance(
            'diagnostics.static.update',
            () => updateDiagnostics(metadataStore, diagnosticsCollection, document)
        );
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
            diagnostic.source = 'oak-assistant';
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

function registerCommands(
    context: ExtensionContext,
    metadataStore: MetadataStoreType
): void {
    registerCreateOakComponentCommand(context);
    registerConvertLegacyPageConfigCommand(context);
    registerConvertToMultiPlatformCommand(context);
    context.subscriptions.push(
        vscode.commands.registerCommand('oak-assistant.reloadMetadata', () => {
            safeReloadMetadata(metadataStore);
            vscode.window.showInformationMessage(t('command.metadataReloaded'));
        }),
        vscode.commands.registerCommand('oak-assistant.showStatus', () => {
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
        vscode.commands.registerCommand('oak-assistant.showCurrentProps', async () => {
            const info = getActiveCompletionDebugInfo(metadataStore);
            metadataStore.output.show(true);
            metadataStore.output.appendLine(`[${t('log.currentProps')}]\n${formatCompletionDebugInfo(info)}`);

            if (!info.supported || info.reason) {
                vscode.window.showWarningMessage(t('status.message', {
                    status: info.reason,
                }));
                return;
            }

            const propNames = info.propNames || [];
            const props = propNames.length
                ? propNames.join(', ')
                : t('common.none');
            vscode.window.showInformationMessage(t('status.currentProps', {
                props,
                tag: info.tagName,
            }));
        }),
        vscode.commands.registerCommand('oak-assistant.pickCurrentProp', () => (
            pickCurrentProp(metadataStore)
        )),
        vscode.commands.registerCommand('oak-assistant.toggleComponentTagHover', () => (
            toggleComponentTagHover()
        ))
    );
}

function registerLanguageProviders(
    context: ExtensionContext,
    metadataStore: MetadataStoreType,
    diagnosticsCollection: vscode.DiagnosticCollection,
    typeScriptService: OakTypeScriptTemplateService,
    semanticLegend: vscode.SemanticTokensLegend,
    styleLinksController: StyleLinksController
): void {
    const lessWatcher = vscode.workspace.createFileSystemWatcher('**/*.less');
    let styleRefreshTimer: ReturnType<typeof setTimeout> | undefined;
    const refreshStyleDiagnostics = () => {
        measurePerformance('style.diagnostics.refresh', () => {
            styleRefreshTimer = undefined;
            metadataStore.invalidateAnalysis();
            vscode.workspace.textDocuments
                .filter(isMpTemplateDocument)
                .forEach((document) => {
                    safeUpdateDiagnostics(metadataStore, diagnosticsCollection, document);
                });
            styleLinksController.refreshVisibleEditors();
        });
    };
    const scheduleStyleDiagnosticsRefresh = () => {
        if (styleRefreshTimer) {
            clearTimeout(styleRefreshTimer);
        }
        styleRefreshTimer = setTimeout(refreshStyleDiagnostics, 100);
    };
    const isLessDocument = (document: TextDocument): boolean => (
        document?.uri?.scheme === 'file' &&
        document.uri.fsPath?.toLowerCase().endsWith('.less')
    );
    context.subscriptions.push(
        vscode.languages.registerDocumentFormattingEditProvider(
            FORMAT_DOCUMENT_SELECTOR,
            {
                provideDocumentFormattingEdits(document, formattingOptions) {
                    return measurePerformance('provider.format', () => {
                        if (!isXmlFormattingDocument(document)) {
                            return [];
                        }
                        const source = document.getText();
                        const formatConfig = vscode.workspace.getConfiguration(
                            'oak-assistant.format',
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
                    });
                },
            }
        ),
        vscode.languages.registerCompletionItemProvider(
            XML_DOCUMENT_SELECTOR,
            {
                async provideCompletionItems(document, position) {
                    return await measurePerformanceAsync('provider.completion', async () => {
                        const metadataItems = provideCompletionItems(
                            metadataStore,
                            document,
                            position
                        );
                        const metadataOnly = isMetadataOnlyCompletionContext(
                            metadataStore,
                            document,
                            position
                        );
                        if (metadataOnly) {
                            recordPerformance('provider.completion.metadata-only', 0);
                        }
                        const typeScriptItems = metadataOnly
                            ? undefined
                            : await typeScriptService.provideCompletionItems(
                                document,
                                position
                            );
                        return mergeCompletionLists(metadataItems, typeScriptItems);
                    });
                },
                async resolveCompletionItem(item) {
                    return await typeScriptService.resolveCompletionItem(item);
                },
            },
            '<',
            ' ',
            '\n',
            '\t',
            '-',
            ':',
            '.',
            '=',
            '"',
            "'"
        ),
        vscode.languages.registerDefinitionProvider(
            XML_DOCUMENT_SELECTOR,
            {
                async provideDefinition(document, position) {
                    return await measurePerformanceAsync('provider.definition', async () => (
                        provideComponentDefinition(metadataStore, document, position) ||
                            await typeScriptService.provideDefinition(document, position) ||
                            provideDefinition(metadataStore, document, position)
                    ));
                },
            }
        ),
        vscode.languages.registerHoverProvider(
            XML_DOCUMENT_SELECTOR,
            {
                async provideHover(document, position) {
                    return await measurePerformanceAsync('provider.hover', async () => (
                        await typeScriptService.provideHover(document, position) ||
                            provideHover(metadataStore, document, position)
                    ));
                },
            }
        ),
        vscode.languages.registerDocumentSemanticTokensProvider(
            XML_DOCUMENT_SELECTOR,
            {
                provideDocumentSemanticTokens(document) {
                    return measurePerformance('provider.semantic-tokens', () => {
                        if (!isMpTemplateDocument(document)) {
                            return undefined;
                        }
                        return buildSemanticTokens(metadataStore, document, semanticLegend);
                    });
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
            if (!event.affectsConfiguration('oak-assistant.debug.enabled')) {
                return;
            }
            typeScriptService.clear();
            void configureOakTypeScriptPlugin(vscode);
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

async function activate(context: ExtensionContext): Promise<void> {
    const finishActivation = startPerformance('activation.total');
    measurePerformance('activation.i18n', () => initializeI18n(vscode.env?.language));
    const typeScriptCompatibility = await measurePerformanceAsync(
        'activation.typescript.detect',
        () => detectTypeScriptCompatibility(vscode)
    );
    if (typeScriptCompatibility.enabled) {
        await measurePerformanceAsync(
            'activation.typescript.configure-plugin',
            () => configureOakTypeScriptPlugin(vscode)
        );
    }
    const finishConstruction = startPerformance('activation.construct-services');
    const metadataStore = createMetadataStore(context, {
        useOakComponentMetadata: !typeScriptCompatibility.enabled && !typeScriptCompatibility.nativeAPI,
    });
    const rainbowTagsController = new RainbowTagsController(vscode);
    const styleLinksController = new StyleLinksController(vscode, metadataStore);
    const i18nLinksController = new I18nLinksController(vscode);
    const diagnosticsCollection = vscode.languages.createDiagnosticCollection('oak-assistant');
    const typeScriptDiagnosticsCollection = vscode.languages.createDiagnosticCollection(
        'oak-wechat-mp-typescript'
    );
    const nativeService = typeScriptCompatibility.nativeAPI
        ? new OakNativeTypeScriptService(typeScriptCompatibility.nativeAPI, metadataStore.output)
        : undefined;
    if (nativeService) context.subscriptions.push(nativeService);
    const typeScriptService = new OakTypeScriptTemplateService({
        diagnosticsCollection: typeScriptDiagnosticsCollection,
        enabled: typeScriptCompatibility.enabled || Boolean(nativeService),
        transport: nativeService,
        metadataStore,
        onDebugArtifacts(artifacts: DebugArtifactPaths) {
            metadataStore.output.appendLine(
                `[${t('log.debug')}] ${t('log.typescriptDebugArtifacts', {
                    map: artifacts.mapFilePath,
                    virtual: artifacts.outputFilePath,
                })}`
            );
        },
        onDebugError(error: unknown, document: TextDocument) {
            logExtensionError(
                metadataStore,
                t('phase.writeTypeScriptDebugArtifacts'),
                error,
                document
            );
        },
        onError(error: unknown, document: TextDocument) {
            logExtensionError(
                metadataStore,
                t('phase.typescriptRequest'),
                error,
                document
            );
            publishTypeScriptServerErrorDiagnostic(
                typeScriptDiagnosticsCollection,
                document,
                error
            );
        },
    });
    const semanticLegend = new vscode.SemanticTokensLegend(WXML_SEMANTIC_TOKEN_TYPES, []);
    finishConstruction();
    metadataStore.output.appendLine(
        `[activate] ${t('log.activated', { locale: getLocale() })}`
    );
    metadataStore.output.appendLine(
        `[typescript] ${t(typeScriptCompatibility.enabled || nativeService
            ? 'log.typescriptFull'
            : 'log.typescriptFallback', {
            version: typeScriptCompatibility.version || t('common.unknown'),
        })}`
    );
    void showTypeScriptCompatibilityWarning(
        vscode,
        typeScriptCompatibility
    );
    measurePerformance('activation.metadata.reload', () => safeReloadMetadata(metadataStore));
    context.subscriptions.push(diagnosticsCollection);
    context.subscriptions.push(typeScriptService);
    context.subscriptions.push(rainbowTagsController);
    context.subscriptions.push(styleLinksController);
    context.subscriptions.push(i18nLinksController);

    metadataStore.onDidReload = () => {
        typeScriptService.clear();
        vscode.workspace.textDocuments
            .filter(isMpTemplateDocument)
            .forEach((document) => {
                safeUpdateDiagnostics(metadataStore, diagnosticsCollection, document);
                typeScriptService.scheduleDiagnostics(document, 0);
            });
    };

    measurePerformance('activation.register-providers', () => {
        registerCommands(context, metadataStore);
        registerLanguageProviders(
            context,
            metadataStore,
            diagnosticsCollection,
            typeScriptService,
            semanticLegend,
            styleLinksController
        );
    });
    i18nLinksController.refreshVisibleEditors();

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
    finishActivation();
}

function deactivate(): void {}

const __test = {
    analyzeDocument,
    createBuiltinAttributeProp,
    createComponentAliases,
    collectI18nCallRanges,
    createOakComponent,
    createOakComponentPlan,
    createPropAliases,
    createPropCompletionNames,
    createSemanticTokensBuilder,
    createStyleLinkDecorationOptions,
    createStyleLinkRanges,
    createI18nLinkRanges,
    detectTypeScriptCompatibility,
    getLocale,
    getPerformanceSnapshot,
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
    isMetadataOnlyCompletionContext,
    isComponentTagHoverEnabled,
    isXmlFormattingDocument,
    mergeComponentMaps,
    normalizeMetadataComponents,
    normalizeOakComponentName,
    pickCurrentProp,
    publishTypeScriptServerErrorDiagnostic,
    provideCompletionItems,
    provideDefinition,
    provideHover,
    safeUpdateDiagnostics,
    discoverOakEntityCandidates,
    resolveOakComponentCreationTarget,
    convertLegacyPageConfig,
    createLegacyPageConfigSource,
    resolveLegacyPageConfigTarget,
    resolveTemplateProjectRootPath,
    showTypeScriptCompatibilityWarning,
    toggleComponentTagHover,
    writeProjectDebugArtifacts,
};

export {
    activate,
    deactivate,
    __test,
};

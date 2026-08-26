import * as fs from 'node:fs';
import * as path from 'node:path';
import { t } from '../i18n';
import { analyzeOakComponentSource } from '../oak/component-source';
import { resolveSiblingOakComponentPathForProvider } from '../support/paths';
import { getMiniProgramTemplateProvider } from '../support/mini-program-provider';
import { analyzeTemplateResources } from './resource-references';
import { LessClassStore } from './less-classes';
import { buildOakTemplateLinking } from './oak-linking';
import { analyzeWxmlDocument } from './wxml-document';
import { analyzeWxmlReferences } from './wxml-references';
import { analyzeWxmlTagPairs } from './wxml-tags';
import type * as vscodeTypes from 'vscode';
import type {
    ComponentAnalysis,
    FileSystemLike,
    LinkingEntry,
    ResourceAnalysis,
    ReferenceAnalysis,
    StyleAnalysis,
    TemplateAnalysisOptions,
    TemplateDocumentAnalysis,
    TemplateSymbols,
    TemplateLinking,
    VscodeApi,
    VscodeTextDocumentLike,
    WxmlAnalysis,
} from '../types';

function createEmptyComponentAnalysis(): ComponentAnalysis {
    return {
        propertyNames: [],
        dataFieldNames: [],
        methodNames: [],
        formDataKeys: [],
        propertyEntries: [],
        dataEntries: [],
        methodEntries: [],
        formDataEntries: [],
    };
}

function createEmptyLinking(): TemplateLinking {
    return {
        boundDataExpressions: [],
        eventHandlers: [],
        undeclaredData: [],
        unresolved: [],
    };
}

function createComponentAnalysisFromTemplateSymbols(
    templateSymbols: TemplateSymbols
): ComponentAnalysis {
    const propertyEntries = templateSymbols?.properties || [];
    const dataEntries = templateSymbols?.data || [];
    const methodEntries = templateSymbols?.methods || [];
    const formDataEntries = templateSymbols?.formData || [];
    return {
        propertyNames: propertyEntries.map((entry) => entry.name),
        dataFieldNames: dataEntries.map((entry) => entry.name),
        methodNames: methodEntries.map((entry) => entry.name),
        formDataKeys: formDataEntries.map((entry) => entry.name),
        propertyEntries,
        dataEntries,
        methodEntries,
        formDataEntries,
        source: 'metadata',
    };
}

function isTemplateMetadataFresh(
    templateSymbols: TemplateSymbols | undefined,
    fileSystem: FileSystemLike = fs
): boolean {
    if (
        !templateSymbols?.scriptPath ||
        typeof templateSymbols.scriptMtimeMs !== 'number' ||
        typeof fileSystem.statSync !== 'function'
    ) {
        return true;
    }
    try {
        return fileSystem.statSync(templateSymbols.scriptPath).mtimeMs <=
            templateSymbols.scriptMtimeMs;
    } catch (_error) {
        return false;
    }
}

function createEmptyWxmlAnalysis(): WxmlAnalysis {
    return {
        diagnostics: [],
        bindings: [],
        classReferences: [],
        eventHandlers: [],
        imports: [],
        includes: [],
        localReferences: [],
        wxsModules: [],
        templateDefinitions: [],
        templateUsages: [],
        semanticTokens: [],
    };
}

function createStyleDiagnostic(
    vscode: VscodeApi,
    range: vscodeTypes.Range,
    message: string,
    severity: vscodeTypes.DiagnosticSeverity,
    code: string
): vscodeTypes.Diagnostic {
    const diagnostic = new vscode.Diagnostic(range, message, severity);
    diagnostic.code = code;
    diagnostic.source = 'oak-assistant';
    return diagnostic;
}

function analyzeTemplateClasses(
    document: VscodeTextDocumentLike,
    wxmlAnalysis: WxmlAnalysis,
    options: TemplateAnalysisOptions
): StyleAnalysis {
    const vscode = options.vscode;
    const references = wxmlAnalysis.classReferences || [];
    if (!vscode || !references.length || !document?.uri?.fsPath) {
        return {
            diagnostics: [],
        };
    }

    const provider = options.provider || getMiniProgramTemplateProvider(document);
    const styleCandidates = provider === 'alipay'
        ? ['index.ali.less', 'index.less']
        : ['index.wechat.less', 'index.less'];
    const lessFilePath = styleCandidates
        .map((fileName) => path.join(path.dirname(document.uri.fsPath), fileName))
        .find((filePath) => (options.fileSystem || fs).existsSync(filePath))
        || path.join(path.dirname(document.uri.fsPath), styleCandidates[styleCandidates.length - 1]);
    const styleFileName = path.basename(lessFilePath);
    const lessClassStore = options.lessClassStore || new LessClassStore({
        fileSystem: options.fileSystem || fs,
    });
    const lessAnalysis = lessClassStore.get(lessFilePath);

    if (lessAnalysis.missing) {
        return {
            diagnostics: [createStyleDiagnostic(
                vscode,
                references[0].range,
                t(styleFileName === 'index.less'
                    ? 'diagnostic.lessMissing'
                    : 'diagnostic.lessMissingForFile', { file: styleFileName }),
                vscode.DiagnosticSeverity.Warning,
                'oak-wxml-less-missing'
            )],
            lessAnalysis,
        };
    }
    if (lessAnalysis.error) {
        return {
            diagnostics: [createStyleDiagnostic(
                vscode,
                references[0].range,
                t(styleFileName === 'index.less'
                    ? 'diagnostic.lessParse'
                    : 'diagnostic.lessParseForFile', {
                    error: lessAnalysis.errorMessage,
                    file: styleFileName,
                }),
                vscode.DiagnosticSeverity.Error,
                'oak-wxml-less-parse'
            )],
            lessAnalysis,
        };
    }

    return {
        diagnostics: references
            .filter((reference) => !lessAnalysis.classNames.has(reference.name))
            .map((reference) => createStyleDiagnostic(
                vscode,
                reference.range,
                t(styleFileName === 'index.less'
                    ? 'diagnostic.classNotFound'
                    : 'diagnostic.classNotFoundForFile', {
                    className: reference.name,
                    file: styleFileName,
                }),
                vscode.DiagnosticSeverity.Warning,
                'oak-wxml-class-not-found'
            )),
        lessAnalysis,
    };
}

function createDocumentRange(
    vscode: VscodeApi,
    document: VscodeTextDocumentLike
): vscodeTypes.Range {
    const lastLine = Math.max((document?.lineCount || 1) - 1, 0);
    const lastCharacter = document?.lineAt?.(lastLine)?.text?.length || 0;
    return new vscode.Range(0, 0, lastLine, lastCharacter);
}

function createParseDiagnostic(
    vscode: VscodeApi,
    document: VscodeTextDocumentLike,
    error: unknown
): vscodeTypes.Diagnostic {
    const diagnostic = new vscode.Diagnostic(
        createDocumentRange(vscode, document),
        t('diagnostic.syntaxError', {
            error: error instanceof Error ? error.message : String(error),
        }),
        vscode.DiagnosticSeverity.Error
    );
    diagnostic.source = 'oak-assistant';
    return diagnostic;
}

function createFailedWxmlAnalysis(
    diagnostics: vscodeTypes.Diagnostic[]
): TemplateDocumentAnalysis {
    return {
        diagnostics,
        semanticTokens: [],
        wxmlAnalysis: createEmptyWxmlAnalysis(),
        referenceAnalysis: {
            diagnostics: [],
        },
        resourceAnalysis: {
            diagnostics: [],
            references: [],
        },
        componentAnalysis: createEmptyComponentAnalysis(),
        linking: createEmptyLinking(),
        scriptFilePath: undefined,
    };
}

function createRangeFromLocation(
    vscode: VscodeApi,
    location: { lineNumber?: number; columnNumber?: number } | undefined,
    text: string | undefined
): vscodeTypes.Range {
    const line = Math.max((location?.lineNumber || 1) - 1, 0);
    const startCharacter = Math.max((location?.columnNumber || 1) - 1, 0);
    const length = Math.max(String(text || '').length, 1);
    return new vscode.Range(
        line,
        startCharacter,
        line,
        startCharacter + length
    );
}

function createUnresolvedDiagnostic(
    vscode: VscodeApi,
    entry: LinkingEntry,
    scriptFilePath: string | undefined
): vscodeTypes.Diagnostic {
    const range = entry.range || createRangeFromLocation(vscode, entry.location, entry.name);
    const isEvent = entry.context === 'event';
    const source = scriptFilePath ? ` (${scriptFilePath})` : '';
    const diagnostic = new vscode.Diagnostic(
        range,
        t(
            isEvent
                ? 'diagnostic.undeclaredMethod'
                : 'diagnostic.undeclaredData',
            { name: entry.name, source }
        ),
        isEvent
            ? vscode.DiagnosticSeverity.Warning
            : vscode.DiagnosticSeverity.Hint
    );
    diagnostic.source = 'oak-assistant';
    diagnostic.code = isEvent
        ? 'oak-wxml-undeclared-method'
        : 'oak-wxml-undeclared-data';
    return diagnostic;
}

function createUnresolvedDiagnostics(
    vscode: VscodeApi,
    linking: TemplateLinking,
    scriptFilePath: string | undefined
): vscodeTypes.Diagnostic[] {
    if (!vscode) {
        return [];
    }
    return (linking.unresolved || [])
        .filter((entry) => entry.name)
        .map((entry) => createUnresolvedDiagnostic(vscode, entry, scriptFilePath));
}

function createUndeclaredDataDiagnostics(
    vscode: VscodeApi,
    linking: TemplateLinking,
    scriptFilePath: string | undefined
): vscodeTypes.Diagnostic[] {
    if (!vscode) {
        return [];
    }
    return (linking.undeclaredData || []).map((entry) => {
        const diagnostic = new vscode.Diagnostic(
            entry.range || createRangeFromLocation(vscode, entry.location, entry.name),
            t('diagnostic.formDataNotDeclared', {
                name: entry.name,
                source: scriptFilePath ? ` (${scriptFilePath})` : '',
            }),
            vscode.DiagnosticSeverity.Warning
        );
        diagnostic.code = 'oak-wxml-formdata-not-declared-in-data';
        diagnostic.source = 'oak-assistant';
        return diagnostic;
    });
}

function findSiblingOakComponentSource(
    templatePath: string,
    fileSystem: FileSystemLike = fs
): string | undefined {
    return resolveSiblingOakComponentPathForProvider(
        templatePath,
        getMiniProgramTemplateProvider(templatePath)
    )
        .find((candidate) => fileSystem.existsSync(candidate));
}

function analyzeTemplateDocument(
    document: VscodeTextDocumentLike,
    options: TemplateAnalysisOptions
): TemplateDocumentAnalysis {
    const vscode = options.vscode;
    const fileSystem = options.fileSystem || fs;
    const tagDiagnostics = analyzeWxmlTagPairs(document, { vscode });
    if (tagDiagnostics.length > 0) {
        return createFailedWxmlAnalysis(tagDiagnostics);
    }
    let wxmlAnalysis;
    try {
        wxmlAnalysis = analyzeWxmlDocument(document, { vscode });
    } catch (error) {
        return createFailedWxmlAnalysis([
            createParseDiagnostic(vscode, document, error),
        ]);
    }
    const referenceAnalysis = analyzeWxmlReferences(document, wxmlAnalysis, {
        vscode,
        fileSystem,
    });
    const resourceAnalysis = analyzeTemplateResources(document, {
        vscode,
        fileSystem,
        wxmlAnalysis,
    });
    const styleAnalysis = analyzeTemplateClasses(document, wxmlAnalysis, options);
    const discoveredScriptFilePath = document?.uri?.fsPath
        ? findSiblingOakComponentSource(document.uri.fsPath, fileSystem)
        : undefined;
    const templateSymbols = options.templateSymbols;
    const freshTemplateSymbols = templateSymbols &&
        isTemplateMetadataFresh(templateSymbols, fileSystem)
        ? templateSymbols
        : undefined;
    const scriptFilePath = freshTemplateSymbols
        ? freshTemplateSymbols.scriptPath || discoveredScriptFilePath
        : discoveredScriptFilePath;

    if (!scriptFilePath) {
        return {
            diagnostics: [
                ...wxmlAnalysis.diagnostics,
                ...referenceAnalysis.diagnostics,
                ...resourceAnalysis.diagnostics,
                ...styleAnalysis.diagnostics,
            ],
            semanticTokens: wxmlAnalysis.semanticTokens,
            wxmlAnalysis,
            referenceAnalysis,
            resourceAnalysis,
            componentAnalysis: createEmptyComponentAnalysis(),
            linking: createEmptyLinking(),
            styleAnalysis,
            scriptFilePath: undefined,
        };
    }

    const componentAnalysis = freshTemplateSymbols
        ? createComponentAnalysisFromTemplateSymbols(freshTemplateSymbols)
        : analyzeOakComponentSource(
            fileSystem.readFileSync?.(scriptFilePath, 'utf8') || '',
            {
                filePath: scriptFilePath,
                vscode,
            }
        );
    const linking = buildOakTemplateLinking({
        wxmlAnalysis,
        componentAnalysis,
    });
    const useTypeScriptSymbolDiagnostics =
        componentAnalysis.source === 'component-reuse';
    const diagnostics = [
        ...wxmlAnalysis.diagnostics,
        ...referenceAnalysis.diagnostics,
        ...resourceAnalysis.diagnostics,
        ...styleAnalysis.diagnostics,
        ...useTypeScriptSymbolDiagnostics
            ? []
            : createUndeclaredDataDiagnostics(vscode, linking, scriptFilePath),
        ...useTypeScriptSymbolDiagnostics
            ? []
            : createUnresolvedDiagnostics(vscode, linking, scriptFilePath),
    ];

    return {
        diagnostics,
        semanticTokens: wxmlAnalysis.semanticTokens,
        wxmlAnalysis,
        referenceAnalysis,
        resourceAnalysis,
        componentAnalysis,
        linking,
        styleAnalysis,
        scriptFilePath,
    };
}

export {
    analyzeTemplateClasses,
    analyzeTemplateDocument,
    createComponentAnalysisFromTemplateSymbols,
    findSiblingOakComponentSource,
    isTemplateMetadataFresh,
};

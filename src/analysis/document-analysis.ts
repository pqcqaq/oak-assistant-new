'use strict';

const fs = require('fs');
const path = require('path');
const { analyzeOakComponentSource } = require('../oak/component-source');
const { LessClassStore } = require('./less-classes');
const { buildOakTemplateLinking } = require('./oak-linking');
const { analyzeWxmlDocument } = require('./wxml-document');
const { analyzeWxmlReferences } = require('./wxml-references');
const { analyzeWxmlTagPairs } = require('./wxml-tags');
const { analyzeTemplateResources } = require('./resource-references');
const { resolveSiblingOakComponentPath } = require('../support/paths');
const { t } = require('../i18n');

function createEmptyComponentAnalysis() {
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

function createEmptyLinking() {
    return {
        boundDataExpressions: [],
        eventHandlers: [],
        undeclaredData: [],
        unresolved: [],
    };
}

function createComponentAnalysisFromTemplateSymbols(templateSymbols) {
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

function isTemplateMetadataFresh(templateSymbols, fileSystem = fs) {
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

function createEmptyWxmlAnalysis() {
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

function createStyleDiagnostic(vscode, range, message, severity, code) {
    const diagnostic = new vscode.Diagnostic(range, message, severity);
    diagnostic.code = code;
    diagnostic.source = 'oak-wechat-mp-xml';
    return diagnostic;
}

function analyzeTemplateClasses(document, wxmlAnalysis, options: any = {}) {
    const vscode = options.vscode;
    const references = wxmlAnalysis.classReferences || [];
    if (!vscode || !references.length || !document?.uri?.fsPath) {
        return {
            diagnostics: [],
        };
    }

    const lessFilePath = path.join(path.dirname(document.uri.fsPath), 'index.less');
    const lessClassStore = options.lessClassStore || new LessClassStore({
        fileSystem: options.fileSystem || fs,
    });
    const lessAnalysis = lessClassStore.get(lessFilePath);

    if (lessAnalysis.missing) {
        return {
            diagnostics: [createStyleDiagnostic(
                vscode,
                references[0].range,
                t('diagnostic.lessMissing'),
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
                t('diagnostic.lessParse', { error: lessAnalysis.errorMessage }),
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
                t('diagnostic.classNotFound', { className: reference.name }),
                vscode.DiagnosticSeverity.Warning,
                'oak-wxml-class-not-found'
            )),
        lessAnalysis,
    };
}

function createDocumentRange(vscode, document) {
    const lastLine = Math.max((document?.lineCount || 1) - 1, 0);
    const lastCharacter = document?.lineAt?.(lastLine)?.text?.length || 0;
    return new vscode.Range(0, 0, lastLine, lastCharacter);
}

function createParseDiagnostic(vscode, document, error) {
    const diagnostic = new vscode.Diagnostic(
        createDocumentRange(vscode, document),
        t('diagnostic.syntaxError', {
            error: error instanceof Error ? error.message : String(error),
        }),
        vscode.DiagnosticSeverity.Error
    );
    diagnostic.source = 'oak-wechat-mp-xml';
    return diagnostic;
}

function createFailedWxmlAnalysis(diagnostics) {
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

function createRangeFromLocation(vscode, location, text) {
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

function createUnresolvedDiagnostic(vscode, entry, scriptFilePath) {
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
    diagnostic.source = 'oak-wechat-mp-xml';
    diagnostic.code = isEvent
        ? 'oak-wxml-undeclared-method'
        : 'oak-wxml-undeclared-data';
    return diagnostic;
}

function createUnresolvedDiagnostics(vscode, linking, scriptFilePath) {
    if (!vscode) {
        return [];
    }
    return (linking.unresolved || [])
        .filter((entry) => entry.name)
        .map((entry) => createUnresolvedDiagnostic(vscode, entry, scriptFilePath));
}

function createUndeclaredDataDiagnostics(vscode, linking, scriptFilePath) {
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
        diagnostic.source = 'oak-wechat-mp-xml';
        return diagnostic;
    });
}

function findSiblingOakComponentSource(templatePath, fileSystem = fs) {
    return resolveSiblingOakComponentPath(templatePath)
        .find((candidate) => fileSystem.existsSync(candidate));
}

function analyzeTemplateDocument(document, options: any = {}) {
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
    });
    const styleAnalysis = analyzeTemplateClasses(document, wxmlAnalysis, options);
    const discoveredScriptFilePath = document?.uri?.fsPath
        ? findSiblingOakComponentSource(document.uri.fsPath, fileSystem)
        : undefined;
    const templateSymbols = options.templateSymbols;
    const useTemplateSymbols = Boolean(
        templateSymbols && isTemplateMetadataFresh(templateSymbols, fileSystem)
    );
    const scriptFilePath = useTemplateSymbols
        ? templateSymbols.scriptPath || discoveredScriptFilePath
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

    const componentAnalysis = useTemplateSymbols
        ? createComponentAnalysisFromTemplateSymbols(templateSymbols)
        : analyzeOakComponentSource(
            fileSystem.readFileSync(scriptFilePath, 'utf8'),
            {
                filePath: scriptFilePath,
                vscode,
            }
        );
    const linking = buildOakTemplateLinking({
        wxmlAnalysis,
        componentAnalysis,
    });
    const diagnostics = [
        ...wxmlAnalysis.diagnostics,
        ...referenceAnalysis.diagnostics,
        ...resourceAnalysis.diagnostics,
        ...styleAnalysis.diagnostics,
        ...createUndeclaredDataDiagnostics(vscode, linking, scriptFilePath),
        ...createUnresolvedDiagnostics(vscode, linking, scriptFilePath),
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

module.exports = {
    analyzeTemplateClasses,
    analyzeTemplateDocument,
    createComponentAnalysisFromTemplateSymbols,
    findSiblingOakComponentSource,
    isTemplateMetadataFresh,
};

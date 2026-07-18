'use strict';

const fs = require('fs');
const { getDocumentText, positionAt } = require('../support/document');
const { requireWechatMpShared } = require('../support/shared');
const { t } = require('../i18n');

const {
    analyzeLoopScopeDeclarations,
    analyzeNativeComponentAttributes,
    analyzeRelativeResourcePaths,
} = requireWechatMpShared('template-checks');

function createRange(vscode, document, offset, length) {
    const start = positionAt(document, offset, vscode);
    const end = positionAt(document, offset + Math.max(length || 1, 1), vscode);
    return new vscode.Range(
        start.line,
        start.character,
        end.line,
        end.character
    );
}

function createDiagnostic(vscode, document, issue) {
    const severity = issue.severity === 'error'
        ? vscode.DiagnosticSeverity.Error
        : vscode.DiagnosticSeverity.Warning;
    const messageKeyByCode = {
        OAK_MP_XML_UNKNOWN_NATIVE_ATTRIBUTE: 'diagnostic.unknownNativeAttribute',
        OAK_MP_XML_INVALID_NATIVE_BOOLEAN: 'diagnostic.invalidNativeBoolean',
        OAK_MP_XML_INVALID_NATIVE_NUMBER: 'diagnostic.invalidNativeNumber',
        OAK_MP_XML_RESOURCE_NOT_FOUND: 'diagnostic.resourceNotFound',
        OAK_MP_XML_DUPLICATE_LOOP_SCOPE_NAME: 'diagnostic.duplicateLoopScopeName',
    };
    const messageKey = messageKeyByCode[issue.code];
    const diagnostic = new vscode.Diagnostic(
        createRange(vscode, document, issue.offset, issue.length),
        messageKey
            ? t(messageKey, {
                attribute: issue.attrName,
                tag: issue.tagName,
                value: issue.value,
                name: issue.name,
            })
            : t('diagnostic.templateIssue', { code: issue.code }),
        severity
    );
    diagnostic.code = String(issue.code || '').toLowerCase().replaceAll('_', '-');
    diagnostic.source = 'oak-wechat-mp-xml';
    return diagnostic;
}

function analyzeTemplateResources(document, options: any = {}) {
    const vscode = options.vscode;
    const fileSystem = options.fileSystem || fs;
    const filePath = document?.uri?.fsPath;
    if (!vscode || !filePath) {
        return { diagnostics: [], references: [] };
    }
    const source = getDocumentText(document);
    const nativeIssues = analyzeNativeComponentAttributes(source);
    const scopeIssues = analyzeLoopScopeDeclarations(source);
    const resourceAnalysis = analyzeRelativeResourcePaths(filePath, source, {
        fileSystem,
    });
    const resourceDiagnostics = resourceAnalysis.diagnostics.filter((issue) => !(
        issue.attrName === 'src' &&
        (issue.tagName === 'import' || issue.tagName === 'include')
    ));
    return {
        diagnostics: [...nativeIssues, ...scopeIssues, ...resourceDiagnostics]
            .map((issue) => createDiagnostic(vscode, document, issue)),
        references: resourceAnalysis.references.map((reference) => ({
            ...reference,
            range: createRange(vscode, document, reference.offset, reference.length),
        })),
        watchFiles: resourceAnalysis.watchFiles,
    };
}

module.exports = {
    analyzeTemplateResources,
    createRange,
};

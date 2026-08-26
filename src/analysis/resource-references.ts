import * as fs from 'node:fs';
import * as path from 'node:path';
import { t } from '../i18n';
import { getDocumentText, positionAt } from '../support/document';
import { requireMiniProgramShared } from '../support/shared';
import { getMiniProgramTemplateProvider } from '../support/mini-program-provider';
import type * as vscodeTypes from 'vscode';
import type {
    FileSystemLike,
    ResourceAnalysis,
    RuntimeIssue,
    VscodeApi,
    VscodeTextDocumentLike,
    WxmlAnalysis,
} from '../types';

const {
    analyzeLoopScopeDeclarations,
    analyzeNativeComponentAttributes,
    analyzeRelativeResourcePaths,
} = requireMiniProgramShared('template-checks');

function createRange(
    vscode: VscodeApi,
    document: VscodeTextDocumentLike,
    offset: number,
    length: number
): vscodeTypes.Range {
    const start = positionAt(document, offset, vscode);
    const end = positionAt(document, offset + Math.max(length || 1, 1), vscode);
    return new vscode.Range(
        start.line,
        start.character,
        end.line,
        end.character
    );
}

function createDiagnostic(
    vscode: VscodeApi,
    document: VscodeTextDocumentLike,
    issue: RuntimeIssue
): vscodeTypes.Diagnostic {
    const severity = issue.severity === 'error'
        ? vscode.DiagnosticSeverity.Error
        : vscode.DiagnosticSeverity.Warning;
    const messageKeyByCode: Record<string, string> = {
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
    diagnostic.source = 'oak-assistant';
    return diagnostic;
}

function analyzeTemplateResources(
    document: VscodeTextDocumentLike,
    options: { vscode?: VscodeApi; fileSystem?: FileSystemLike; wxmlAnalysis?: WxmlAnalysis } = {}
): ResourceAnalysis {
    const vscode = options.vscode;
    const fileSystem = options.fileSystem || fs;
    const filePath = document?.uri?.fsPath;
    if (!vscode || !filePath) {
        return { diagnostics: [], references: [] };
    }
    const source = getDocumentText(document);
    const provider = getMiniProgramTemplateProvider(document);
    const nativeIssues = analyzeNativeComponentAttributes(source, undefined, { provider });
    const scopeIssues = analyzeLoopScopeDeclarations(source, undefined, provider);
    const resourceAnalysis = analyzeRelativeResourcePaths(filePath, source, {
        fileSystem,
        provider,
    });
    const resourceDiagnostics = resourceAnalysis.diagnostics.filter((issue) => !(
        issue.attrName === 'src' &&
        (issue.tagName === 'import' || issue.tagName === 'include')
    ));
    const moduleReferences = (options.wxmlAnalysis?.wxsModules || [])
        .filter((entry) => entry.src)
        .map((entry) => {
            const sourcePath = path.resolve(path.dirname(filePath), String(entry.src));
            const sourceRange = entry.sourceRange as vscodeTypes.Range | undefined;
            const offset = sourceRange
                ? document.offsetAt?.(sourceRange.start) || 0
                : document.offsetAt?.(entry.range.start) || 0;
            return {
                offset,
                length: Math.max(String(entry.src).length, 1),
                path: String(entry.src),
                filePath: sourcePath,
                value: String(entry.src),
                tagName: entry.tagName,
                attributeName: typeof entry.sourceAttributeName === 'string'
                    ? entry.sourceAttributeName
                    : undefined,
                exists: fileSystem.existsSync(sourcePath),
                range: sourceRange || createRange(
                    vscode,
                    document,
                    offset,
                    Math.max(String(entry.src).length, 1)
                ),
            };
        });
    const watchFiles = Array.from(new Set([
        ...(resourceAnalysis.watchFiles || []),
        ...moduleReferences
            .filter((reference) => reference.exists)
            .map((reference) => reference.filePath),
    ]));
    return {
        diagnostics: [...nativeIssues, ...scopeIssues, ...resourceDiagnostics]
            .map((issue) => createDiagnostic(vscode, document, issue)),
        references: [...resourceAnalysis.references.map((reference) => ({
            ...reference,
            range: createRange(vscode, document, reference.offset, reference.length),
        })), ...moduleReferences],
        watchFiles,
    };
}

export {
    analyzeTemplateResources,
    createRange,
};

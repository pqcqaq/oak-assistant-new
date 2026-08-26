import { t } from '../i18n';
import { getDocumentText, positionAt } from '../support/document';
import { requireMiniProgramShared } from '../support/shared';
import type * as vscodeTypes from 'vscode';
import type {
    VscodeApi,
    VscodeTextDocumentLike,
    WxmlTag,
} from '../types';

const {
    collectTagIssues,
    scanWxmlTags,
} = requireMiniProgramShared('xml-tags');

function createTagRange(
    vscode: VscodeApi,
    document: VscodeTextDocumentLike,
    tag: WxmlTag
): vscodeTypes.Range {
    const start = positionAt(document, tag.startOffset, vscode);
    const end = positionAt(document, tag.nameEndOffset, vscode);
    return new vscode.Range(
        start.line,
        start.character,
        end.line,
        end.character
    );
}

function analyzeWxmlTagPairs(
    document: VscodeTextDocumentLike,
    options: { vscode: VscodeApi }
): vscodeTypes.Diagnostic[] {
    const vscode = options.vscode;
    return collectTagIssues(getDocumentText(document))
        .map((issue) => {
        let message = t('diagnostic.tagIssue', { code: issue.code });
        if (issue.code === 'wxml-duplicate-attribute') {
            const parserIssue = issue as typeof issue & {
                attributeName?: string;
                firstStartOffset?: number;
                startOffset?: number;
            };
            const first = typeof parserIssue.firstStartOffset === 'number'
                ? positionAt(document, parserIssue.firstStartOffset, vscode)
                : undefined;
            message = t('diagnostic.duplicateAttribute', {
                attribute: parserIssue.attributeName || issue.tag.attributes
                    .find((attribute) => attribute.nameStartOffset === parserIssue.startOffset)?.name || issue.tag.name,
                column: first ? first.character + 1 : 1,
                line: first ? first.line + 1 : 1,
            });
        } else if (issue.code === 'wxml-tag-unexpected-close') {
            message = issue.expectedTagName
                ? t('diagnostic.unexpectedCloseExpected', {
                    expected: issue.expectedTagName,
                    tag: issue.tag.name,
                })
                : t('diagnostic.unexpectedCloseNoOpen', {
                    tag: issue.tag.name,
                });
        } else if (issue.code === 'wxml-tag-unclosed') {
            message = issue.beforeTagName
                ? t('diagnostic.unclosedBefore', {
                    before: issue.beforeTagName,
                    tag: issue.tag.name,
                })
                : t('diagnostic.unclosed', { tag: issue.tag.name });
        } else if (issue.code === 'wxml-tag-incomplete') {
            message = t('diagnostic.incompleteTag', {
                kind: t(issue.tag.closing
                    ? 'diagnostic.closing'
                    : 'diagnostic.opening'),
                prefix: issue.tag.closing ? '</' : '<',
                tag: issue.tag.name,
            });
        }
        const parserIssue = issue as typeof issue & {
            endOffset?: number;
            startOffset?: number;
        };
        const diagnosticRange = (issue.code === 'wxml-duplicate-attribute' ||
            issue.code === 'wxml-attribute-quote-incomplete') &&
            typeof parserIssue.startOffset === 'number' &&
            typeof parserIssue.endOffset === 'number'
            ? new vscode.Range(
                positionAt(document, parserIssue.startOffset, vscode).line,
                positionAt(document, parserIssue.startOffset, vscode).character,
                positionAt(document, parserIssue.endOffset, vscode).line,
                positionAt(document, parserIssue.endOffset, vscode).character
            )
            : createTagRange(vscode, document, issue.tag);
        const diagnostic = new vscode.Diagnostic(
            diagnosticRange,
            message,
            vscode.DiagnosticSeverity.Error
        );
        diagnostic.code = issue.code === 'wxml-duplicate-attribute'
            ? 'oak-wxml-duplicate-attribute'
            : issue.code;
        diagnostic.source = 'oak-assistant';
        return diagnostic;
        });
}

export {
    analyzeWxmlTagPairs,
    collectTagIssues,
    scanWxmlTags,
};

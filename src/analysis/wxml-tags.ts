import { t } from '../i18n';
import { getDocumentText, positionAt } from '../support/document';
import { requireWechatMpShared } from '../support/shared';
import type * as vscodeTypes from 'vscode';
import type {
    VscodeApi,
    VscodeTextDocumentLike,
    WxmlTag,
} from '../types';

const {
    collectTagIssues,
    scanWxmlTags,
} = requireWechatMpShared('wxml-tags');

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
    return collectTagIssues(getDocumentText(document)).map((issue) => {
        let message = t('diagnostic.tagIssue', { code: issue.code });
        if (issue.code === 'wxml-tag-unexpected-close') {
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
        const diagnostic = new vscode.Diagnostic(
            createTagRange(vscode, document, issue.tag),
            message,
            vscode.DiagnosticSeverity.Error
        );
        diagnostic.code = issue.code;
        diagnostic.source = 'oak-wechat-mp-xml';
        return diagnostic;
    });
}

export {
    analyzeWxmlTagPairs,
    collectTagIssues,
    scanWxmlTags,
};

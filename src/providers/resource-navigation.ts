import { t } from '../i18n';
import { normalizePath } from '../support/paths';
import type * as vscodeTypes from 'vscode';
import type {
    ResourceReference,
    TemplateDocumentAnalysis,
    VscodeApi,
} from '../types';

function findResourceReferenceAtPosition(
    analysis: TemplateDocumentAnalysis,
    position: vscodeTypes.Position
): ResourceReference | undefined {
    return (analysis?.resourceAnalysis?.references || []).find((reference) => (
        reference.range?.contains(position)
    ));
}

function provideResourceDefinition(
    vscode: VscodeApi,
    analysis: TemplateDocumentAnalysis,
    position: vscodeTypes.Position
): vscodeTypes.Location | undefined {
    const reference = findResourceReferenceAtPosition(analysis, position);
    if (!reference?.exists || !reference.filePath) {
        return undefined;
    }
    return new vscode.Location(
        vscode.Uri.file(reference.filePath),
        new vscode.Position(0, 0)
    );
}

function provideResourceHover(
    vscode: VscodeApi,
    analysis: TemplateDocumentAnalysis,
    position: vscodeTypes.Position
): vscodeTypes.Hover | undefined {
    const reference = findResourceReferenceAtPosition(analysis, position);
    if (!reference) {
        return undefined;
    }
    const markdown = new vscode.MarkdownString();
    markdown.appendMarkdown(`**${t('hover.relativeResource')}**\n\n`);
    markdown.appendMarkdown(`${t('hover.path')}: \`${normalizePath(reference.filePath)}\`\n\n`);
    markdown.appendMarkdown(reference.exists
        ? t('hover.resourceExists')
        : t('hover.resourceMissing'));
    return new vscode.Hover(markdown, reference.range);
}

export {
    findResourceReferenceAtPosition,
    provideResourceDefinition,
    provideResourceHover,
};

'use strict';

const { normalizePath } = require('../support/paths');
const { t } = require('../i18n');

function findResourceReferenceAtPosition(analysis, position) {
    return (analysis?.resourceAnalysis?.references || []).find((reference) => (
        reference.range?.contains(position)
    ));
}

function provideResourceDefinition(vscode, analysis, position) {
    const reference = findResourceReferenceAtPosition(analysis, position);
    if (!reference?.exists) {
        return undefined;
    }
    return new vscode.Location(
        vscode.Uri.file(reference.filePath),
        new vscode.Position(0, 0)
    );
}

function provideResourceHover(vscode, analysis, position) {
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

module.exports = {
    findResourceReferenceAtPosition,
    provideResourceDefinition,
    provideResourceHover,
};

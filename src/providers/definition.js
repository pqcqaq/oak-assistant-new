'use strict';

const fs = require('fs');
const vscode = require('vscode');
const { provideLinkedDefinition } = require('./linked-definition');
const { analyzeTemplateDocument } = require('../analysis/document-analysis');
const { isMpTemplateDocument } = require('../support/paths');
const { getOpenTagRangeAt } = require('./template-context');
const { provideStyleDefinition } = require('./style-navigation');
const { provideResourceDefinition } = require('./resource-navigation');

function analyzeDocument(document) {
    return analyzeTemplateDocument(document, { vscode });
}

function provideDefinition(metadataStore, document, position) {
    if (!isMpTemplateDocument(document)) {
        return undefined;
    }

    const analysis = typeof metadataStore.getAnalysis === 'function'
        ? metadataStore.getAnalysis(document)
        : analyzeDocument(document);
    const styleDefinition = provideStyleDefinition(
        vscode,
        analysis,
        position
    );
    if (styleDefinition) {
        return styleDefinition;
    }
    const resourceDefinition = provideResourceDefinition(
        vscode,
        analysis,
        position
    );
    if (resourceDefinition) {
        return resourceDefinition;
    }
    const linkedDefinition = provideLinkedDefinition({
        vscode,
        document,
        position,
        linking: analysis.linking,
        scriptFilePath: analysis.scriptFilePath,
        wxmlAnalysis: analysis.wxmlAnalysis,
        referenceAnalysis: analysis.referenceAnalysis,
    });
    if (linkedDefinition) {
        return linkedDefinition;
    }

    const tag = getOpenTagRangeAt(document, position, {
        allowClosingTag: true,
    });
    if (!tag || !tag.tagNameRange.contains(position)) {
        return undefined;
    }

    const component = metadataStore.getComponent(document, tag.tagName);
    const sourcePath = component?.sourcePath || component?.componentPath;
    if (!sourcePath || !fs.existsSync(sourcePath)) {
        return undefined;
    }

    return new vscode.Location(
        vscode.Uri.file(sourcePath),
        new vscode.Position(0, 0)
    );
}

module.exports = {
    analyzeDocument,
    provideDefinition,
};

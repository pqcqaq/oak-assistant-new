'use strict';

const vscode = require('vscode');

function createSemanticTokensBuilder(legend) {
    return new vscode.SemanticTokensBuilder(legend);
}

function buildSemanticTokens(metadataStore, document, legend) {
    const analysis = metadataStore.getAnalysis(document);
    const builder = createSemanticTokensBuilder(legend);
    analysis.semanticTokens.forEach((token) => {
        builder.push(
            token.range,
            token.tokenType,
            []
        );
    });
    return builder.build();
}

module.exports = {
    buildSemanticTokens,
    createSemanticTokensBuilder,
};

import * as vscode from 'vscode';
import type { MetadataStore } from '../metadata/store';
import type { VscodeTextDocumentLike } from '../types';

function createSemanticTokensBuilder(
    legend: vscode.SemanticTokensLegend
): vscode.SemanticTokensBuilder {
    return new vscode.SemanticTokensBuilder(legend);
}

function buildSemanticTokens(
    metadataStore: MetadataStore,
    document: VscodeTextDocumentLike,
    legend: vscode.SemanticTokensLegend
): vscode.SemanticTokens {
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

export {
    buildSemanticTokens,
    createSemanticTokensBuilder,
};

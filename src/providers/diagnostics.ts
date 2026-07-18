import { isMpTemplateDocument } from '../support/paths';
import type * as vscodeTypes from 'vscode';
import type { MetadataStore } from '../metadata/store';
import type { VscodeTextDocumentLike } from '../types';

function updateDiagnostics(
    metadataStore: MetadataStore,
    diagnosticsCollection: vscodeTypes.DiagnosticCollection,
    document: VscodeTextDocumentLike | undefined
): void {
    if (!document || !isMpTemplateDocument(document)) {
        return;
    }
    const analysis = metadataStore.getAnalysis(document);
    diagnosticsCollection.set(document.uri as vscodeTypes.Uri, analysis.diagnostics);
}

export {
    updateDiagnostics,
};

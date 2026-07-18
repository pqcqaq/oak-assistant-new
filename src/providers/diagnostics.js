'use strict';

const { isMpTemplateDocument } = require('../support/paths');

function updateDiagnostics(metadataStore, diagnosticsCollection, document) {
    if (!document || !isMpTemplateDocument(document)) {
        return;
    }
    const analysis = metadataStore.getAnalysis(document);
    diagnosticsCollection.set(document.uri, analysis.diagnostics);
}

module.exports = {
    updateDiagnostics,
};

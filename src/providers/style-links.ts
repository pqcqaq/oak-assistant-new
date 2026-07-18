'use strict';

const { isMpTemplateDocument } = require('../support/paths');
const { getClassDefinitions } = require('./style-navigation');

function createStyleLinkRanges(metadataStore, document) {
    const analysis = metadataStore.getAnalysis(document);
    return (analysis?.wxmlAnalysis?.classReferences || [])
        .filter((reference) => getClassDefinitions(analysis, reference.name).length > 0)
        .map((reference) => reference.range);
}

function createStyleLinkDecorationOptions(vscode) {
    return {
        textDecoration: 'underline solid',
        rangeBehavior: vscode.DecorationRangeBehavior?.ClosedClosed,
    };
}

class StyleLinksController {
    [key: string]: any;

    constructor(vscode, metadataStore) {
        this.vscode = vscode;
        this.metadataStore = metadataStore;
        this.refreshTimers = new Map();
        this.decorationType = vscode.window.createTextEditorDecorationType(
            createStyleLinkDecorationOptions(vscode)
        );
        this.disposables = [
            vscode.window.onDidChangeVisibleTextEditors((editors) => {
                editors.forEach((editor) => this.schedule(editor, 0));
            }),
            vscode.window.onDidChangeActiveTextEditor((editor) => {
                if (editor) {
                    this.schedule(editor, 0);
                }
            }),
            vscode.workspace.onDidChangeTextDocument((event) => {
                vscode.window.visibleTextEditors
                    .filter((editor) => editor.document === event.document)
                    .forEach((editor) => this.schedule(editor));
            }),
        ];
        this.refreshVisibleEditors();
    }

    clear(editor) {
        editor.setDecorations(this.decorationType, []);
    }

    update(editor) {
        if (!isMpTemplateDocument(editor.document)) {
            this.clear(editor);
            return;
        }
        try {
            editor.setDecorations(
                this.decorationType,
                createStyleLinkRanges(this.metadataStore, editor.document)
            );
        } catch (_error) {
            this.clear(editor);
        }
    }

    schedule(editor, delay = 50) {
        const previous = this.refreshTimers.get(editor);
        if (previous) {
            clearTimeout(previous);
        }
        const timer = setTimeout(() => {
            this.refreshTimers.delete(editor);
            if (this.vscode.window.visibleTextEditors.includes(editor)) {
                this.update(editor);
            }
        }, delay);
        this.refreshTimers.set(editor, timer);
    }

    refreshVisibleEditors() {
        this.vscode.window.visibleTextEditors.forEach((editor) => {
            this.schedule(editor, 0);
        });
    }

    dispose() {
        this.refreshTimers.forEach((timer) => clearTimeout(timer));
        this.refreshTimers.clear();
        this.disposables.forEach((disposable) => disposable.dispose());
        this.decorationType.dispose();
    }
}

module.exports = {
    StyleLinksController,
    createStyleLinkDecorationOptions,
    createStyleLinkRanges,
};

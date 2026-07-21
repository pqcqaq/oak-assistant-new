import { isMpTemplateDocument } from '../support/paths';
import { getClassDefinitions } from './style-navigation';
import { startPerformance } from '../support/performance';
import type * as vscodeTypes from 'vscode';
import type { MetadataStore } from '../metadata/store';
import type { VscodeApi, VscodeTextDocumentLike } from '../types';

function createStyleLinkRanges(
    metadataStore: MetadataStore,
    document: VscodeTextDocumentLike
): vscodeTypes.Range[] {
    const analysis = metadataStore.getAnalysis(document);
    return (analysis?.wxmlAnalysis?.classReferences || [])
        .filter((reference) => getClassDefinitions(analysis, reference.name).length > 0)
        .map((reference) => reference.range);
}

function createStyleLinkDecorationOptions(
    vscode: VscodeApi
): vscodeTypes.DecorationRenderOptions {
    return {
        textDecoration: 'underline solid',
        rangeBehavior: vscode.DecorationRangeBehavior?.ClosedClosed,
    };
}

class StyleLinksController {
    readonly vscode: VscodeApi;
    readonly metadataStore: MetadataStore;
    readonly refreshTimers = new Map<
        vscodeTypes.TextEditor,
        ReturnType<typeof setTimeout>
    >();
    readonly decorationType: vscodeTypes.TextEditorDecorationType;
    readonly disposables: vscodeTypes.Disposable[];

    constructor(vscode: VscodeApi, metadataStore: MetadataStore) {
        this.vscode = vscode;
        this.metadataStore = metadataStore;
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

    clear(editor: vscodeTypes.TextEditor): void {
        editor.setDecorations(this.decorationType, []);
    }

    update(editor: vscodeTypes.TextEditor): void {
        const finish = startPerformance('decorations.style.update');
        try {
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
        } finally {
            finish();
        }
    }

    schedule(editor: vscodeTypes.TextEditor, delay = 50): void {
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

    refreshVisibleEditors(): void {
        this.vscode.window.visibleTextEditors.forEach((editor) => {
            this.schedule(editor, 0);
        });
    }

    dispose(): void {
        this.refreshTimers.forEach((timer) => clearTimeout(timer));
        this.refreshTimers.clear();
        this.disposables.forEach((disposable) => disposable.dispose());
        this.decorationType.dispose();
    }
}

export {
    StyleLinksController,
    createStyleLinkDecorationOptions,
    createStyleLinkRanges,
};

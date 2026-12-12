import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { TextDocument as LspTextDocument, type TextDocumentContentChangeEvent } from 'vscode-languageserver-textdocument';
import type { TextDocumentIdentifier, TextDocumentItem } from 'vscode-languageserver-types';

export interface DidChangeTextDocumentParams {
    readonly textDocument: TextDocumentIdentifier & { readonly version: number };
    readonly contentChanges: readonly TextDocumentContentChangeEvent[];
}

export interface ZedDocument {
    readonly uri: string;
    readonly languageId: string;
    readonly version: number;
    readonly text: string;
    readonly projectRoot: string;
}

export interface ZedDocumentStore {
    get(uri: string): ZedDocument | undefined;
    getAll(): readonly ZedDocument[];
    open(document: TextDocumentItem): void;
    change(params: DidChangeTextDocumentParams): ZedDocument | undefined;
    close(document: TextDocumentIdentifier): boolean;
}

function documentUriToPath(uri: string): string {
    return fileURLToPath(uri);
}

export function createZedDocumentStore(workspaceFolders: readonly string[]): ZedDocumentStore {
    const documents = new Map<string, { document: ReturnType<typeof LspTextDocument.create>; projectRoot: string }>();

    const projectRootFor = (uri: string): string => {
        const fileName = path.resolve(documentUriToPath(uri));
        const folder = workspaceFolders.map(root => path.resolve(root)).filter(root => {
            const relative = path.relative(root, fileName);
            return relative === '' || !relative.startsWith('..') && !path.isAbsolute(relative);
        }).sort((left, right) => right.length - left.length)[0];
        return folder || path.dirname(fileName);
    };

    const result = (entry: { document: ReturnType<typeof LspTextDocument.create>; projectRoot: string }): ZedDocument => ({
        uri: entry.document.uri,
        languageId: entry.document.languageId,
        version: entry.document.version,
        text: entry.document.getText(),
        projectRoot: entry.projectRoot,
    });

    return {
        get(uri) {
            const entry = documents.get(uri);
            return entry && result(entry);
        },
        getAll() {
            return [...documents.values()].map(result);
        },
        open(item) {
            const document = LspTextDocument.create(item.uri, item.languageId, item.version, item.text);
            documents.set(item.uri, { document, projectRoot: projectRootFor(item.uri) });
        },
        change(params) {
            const entry = documents.get(params.textDocument.uri);
            if (!entry) return undefined;
            const document = LspTextDocument.update(entry.document, params.contentChanges as TextDocumentContentChangeEvent[], params.textDocument.version);
            entry.document = document;
            return result(entry);
        },
        close(identifier) {
            return documents.delete(identifier.uri);
        },
    };
}

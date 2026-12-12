import { fileURLToPath, pathToFileURL } from 'node:url';
import type * as vscode from 'vscode';
import type { VscodeApi } from '../../types';

export class Position {
    constructor(readonly line: number, readonly character: number) {}
}

class Range {
    readonly start: Position;
    readonly end: Position;

    constructor(start: Position, end: Position);
    constructor(start: number, startColumn: number, end: number, endColumn: number);
    constructor(start: number | Position, end: number | Position, endLine?: number, endColumn?: number) {
        if (typeof start === 'number') {
            this.start = new Position(start, end as number);
            this.end = new Position(endLine!, endColumn!);
        } else {
            this.start = start;
            this.end = end as Position;
        }
    }

    contains(at: Position): boolean {
        return (at.line > this.start.line || (at.line === this.start.line && at.character >= this.start.character))
            && (at.line < this.end.line || (at.line === this.end.line && at.character <= this.end.character));
    }
}

export function fileUri(uri: string) {
    return { scheme: 'file', fsPath: fileURLToPath(uri), toString: () => uri };
}

export class MarkdownString {
    constructor(public value = '') {}
    appendMarkdown(value: string) { this.value += value; return this; }
    appendCodeblock(value: string, language = '') { return this.appendMarkdown(`\n\n\`\`\`${language}\n${value}\n\`\`\`\n`); }
}

export class SnippetString {
    constructor(readonly value: string) {}
}

// Data constructors consumed by the existing XML analyzers. No VS Code module is loaded.
export function templateValues(workspace: Pick<typeof vscode.workspace, 'getConfiguration' | 'getWorkspaceFolder' | 'workspaceFolders'>, log: (message: string) => void): VscodeApi {
    return {
        workspace,
        window: { createOutputChannel: () => ({ appendLine: log, dispose() {} }) },
        Position,
        Range,
        Uri: { file: (file: string) => fileUri(pathToFileURL(file).href) },
        MarkdownString,
        SnippetString,
        Location: class {
            readonly range: Range;
            constructor(readonly uri: ReturnType<typeof fileUri>, range: Range | Position) {
                this.range = range instanceof Range ? range : new Range(range, range);
            }
        },
        DiagnosticSeverity: { Error: 0, Warning: 1, Information: 2, Hint: 3 },
        Diagnostic: class { constructor(readonly range: Range, readonly message: string, readonly severity: number) {} },
        Hover: class { constructor(readonly contents: MarkdownString, readonly range?: Range) {} },
        CompletionItemKind: { Class: 6, EnumMember: 19, Value: 11, Field: 4, Method: 1 },
        CompletionItem: class { constructor(readonly label: string, readonly kind: number) {} },
        CompletionList: class { constructor(readonly items: readonly unknown[], readonly isIncomplete: boolean) {} },
    } as unknown as VscodeApi;
}

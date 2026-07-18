import type * as vscode from 'vscode';
import type { PositionLike, VscodeTextDocumentLike, VscodeApi } from '../types';

function offsetAt(document: VscodeTextDocumentLike, position: PositionLike): number {
    if (typeof document.offsetAt === 'function') {
        return document.offsetAt(position);
    }
    if (!document.lineAt) {
        return position.character;
    }

    let offset = 0;
    for (let lineIndex = 0; lineIndex < position.line; lineIndex += 1) {
        offset += document.lineAt(lineIndex).text.length + 1;
    }
    return offset + position.character;
}

function positionAt(
    document: VscodeTextDocumentLike,
    offset: number,
    vscode: VscodeApi
): vscode.Position {
    if (typeof document.positionAt === 'function') {
    const position = document.positionAt(offset);
    return new vscode.Position(position.line, position.character);
    }
    if (!document.lineAt) {
        return new vscode.Position(0, offset);
    }

    let remaining = offset;
    for (let lineIndex = 0; ; lineIndex += 1) {
        const lineText = document.lineAt(lineIndex).text;
        if (remaining <= lineText.length) {
            return new vscode.Position(lineIndex, remaining);
        }
        remaining -= lineText.length + 1;
    }
}

function getDocumentText(document: VscodeTextDocumentLike): string {
    if (document.getText) {
        return document.getText();
    }
    if (!document.lineAt || document.lineCount === undefined) {
        return '';
    }
    const lines: string[] = [];
    for (let lineIndex = 0; lineIndex < document.lineCount; lineIndex += 1) {
        lines.push(document.lineAt(lineIndex).text);
    }
    return lines.join('\n');
}

export {
    getDocumentText,
    offsetAt,
    positionAt,
};

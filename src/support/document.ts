'use strict';

function offsetAt(document, position) {
    if (typeof document.offsetAt === 'function') {
        return document.offsetAt(position);
    }

    let offset = 0;
    for (let lineIndex = 0; lineIndex < position.line; lineIndex += 1) {
        offset += document.lineAt(lineIndex).text.length + 1;
    }
    return offset + position.character;
}

function positionAt(document, offset, vscode) {
    if (typeof document.positionAt === 'function') {
        return document.positionAt(offset);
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

function getDocumentText(document) {
    if (typeof document.getText === 'function') {
        return document.getText();
    }

    const lines = [];
    for (let lineIndex = 0; lineIndex < document.lineCount; lineIndex += 1) {
        lines.push(document.lineAt(lineIndex).text);
    }
    return lines.join('\n');
}

module.exports = {
    getDocumentText,
    offsetAt,
    positionAt,
};

import * as path from 'node:path';

class Position {
    line: number;
    character: number;

    constructor(line, character) {
        this.line = line;
        this.character = character;
    }
}

class Range {
    start: Position;
    end: Position;

    constructor(startLine, startCharacter, endLine, endCharacter) {
        this.start = new Position(startLine, startCharacter);
        this.end = new Position(endLine, endCharacter);
    }

    contains(position) {
        const startsBefore = position.line > this.start.line ||
            (position.line === this.start.line && position.character >= this.start.character);
        const endsAfter = position.line < this.end.line ||
            (position.line === this.end.line && position.character <= this.end.character);
        return startsBefore && endsAfter;
    }
}

class Diagnostic {
    range: Range;
    message: string;
    severity: number;

    constructor(range, message, severity) {
        this.range = range;
        this.message = message;
        this.severity = severity;
    }
}

function createVscodeStub(): any {
    return {
        Position,
        Range,
        Diagnostic,
        DiagnosticSeverity: {
            Error: 0,
            Warning: 1,
            Information: 2,
            Hint: 3,
        },
        CompletionItem: class CompletionItem {
            label: unknown;
            kind: unknown;

            constructor(label, kind) {
                this.label = label;
                this.kind = kind;
            }
        },
        CompletionList: class CompletionList {
            items: unknown[];
            isIncomplete: boolean;

            constructor(items, isIncomplete) {
                this.items = items;
                this.isIncomplete = isIncomplete;
            }
        },
        CompletionItemKind: {
            Class: 1,
            Property: 2,
            Field: 3,
            Method: 4,
        },
        Hover: class Hover {
            contents: unknown;
            range: Range;

            constructor(contents, range) {
                this.contents = contents;
                this.range = range;
            }
        },
        Location: class Location {
            uri: unknown;
            range: Range;

            constructor(uri, range) {
                this.uri = uri;
                this.range = range;
            }
        },
        MarkdownString: class MarkdownString {
            value: string;

            constructor(value) {
                this.value = value || '';
            }

            appendMarkdown(value) {
                this.value += value;
            }

            appendCodeblock(value, language) {
                this.value += `\n\n\`\`\`${language || ''}\n${value}\n\`\`\`\n`;
            }
        },
        SnippetString: class SnippetString {
            value: string;

            constructor(value) {
                this.value = value;
            }
        },
        SemanticTokensBuilder: class SemanticTokensBuilder {
            data: Array<{ range: Range; tokenType: number }>;

            constructor() {
                this.data = [];
            }

            push(range, tokenType) {
                this.data.push({
                    range,
                    tokenType,
                });
            }

            build() {
                return this.data;
            }
        },
        Uri: {
            file(fsPath) {
                return {
                    fsPath,
                    scheme: 'file',
                };
            },
        },
        workspace: {
            getConfiguration() {
                return {
                    get(_name, defaultValue) {
                        return defaultValue;
                    },
                };
            },
        },
    };
}

function createDocument(text, options: any = {}) {
    const lines = text.split('\n');
    return {
        version: options.version ?? 1,
        languageId: options.languageId || 'xml',
        uri: {
            fsPath: options.fsPath || path.join(
                process.cwd(),
                'src',
                'pages',
                'example',
                options.fileName || 'index.xml'
            ),
            scheme: 'file',
        },
        lineCount: lines.length,
        getText() {
            return text;
        },
        lineAt(lineIndex) {
            return {
                text: lines[lineIndex],
            };
        },
        offsetAt(position) {
            let offset = 0;
            for (let lineIndex = 0; lineIndex < position.line; lineIndex += 1) {
                offset += lines[lineIndex].length + 1;
            }
            return offset + position.character;
        },
        positionAt(offset) {
            let remaining = offset;
            for (let lineIndex = 0; lineIndex < lines.length; lineIndex += 1) {
                if (remaining <= lines[lineIndex].length) {
                    return new Position(lineIndex, remaining);
                }
                remaining -= lines[lineIndex].length + 1;
            }
            return new Position(lines.length - 1, lines[lines.length - 1].length);
        },
    };
}

export {
    Diagnostic,
    Position,
    Range,
    createDocument,
    createVscodeStub,
};

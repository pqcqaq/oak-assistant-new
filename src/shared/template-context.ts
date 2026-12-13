import type * as vscode from 'vscode';
import {
    getDocumentText,
    offsetAt,
    positionAt,
} from '../support/document';
import type { OffsetRange, VscodeApi, VscodeTextDocumentLike } from '../types';

/** TS2322 is often attached to the JSX name, but the XML value needs fixing. */
export function refineAssignmentRange(document: { getText(): string }, range: OffsetRange): OffsetRange {
    const source = document.getText();
    const tail = source.slice(range.start);
    const attribute = /^[A-Za-z0-9_:@.-]+\s*=\s*(["'])([\s\S]*?)\1/u.exec(tail);
    if (!attribute) return range;
    const value = attribute[2];
    const valueStart = range.start + attribute[0].indexOf(attribute[1]) + 1;
    const mustache = /^(\s*\{\{\s*)([\s\S]*?)\s*\}\}\s*$/u.exec(value);
    const start = valueStart + (mustache?.[1].length ?? 0);
    return { start, end: start + Math.max((mustache?.[2] ?? value).length, 1) };
}

interface ParsedTag {
    closing: boolean;
    end: number;
    name: string;
    selfClosing: boolean;
}

interface MarkupContext {
    kind: 'comment' | 'declaration' | 'attributeValue' | 'tag' | 'module';
    tagStart: number;
}

interface OpenTagContext {
    tagName: string;
    tagNameRange: vscode.Range;
    openTagRange: vscode.Range;
    openTagText: string;
    offset: number;
    tagNameStart: number;
    tagNameEnd: number;
}

interface AttributeNameInfo {
    name: string;
    range: vscode.Range;
}

const TAG_NAME_CHAR = /[A-Za-z0-9_:-]/u;

function scanTagEnd(source: string, tagStart: number): number {
    let quote = '';
    for (let index = tagStart + 1; index < source.length; index += 1) {
        const char = source[index];
        if (quote) {
            if (char === quote) {
                quote = '';
            }
        } else if (char === '"' || char === "'") {
            quote = char;
        } else if (char === '>') {
            return index;
        }
    }
    return -1;
}

function parseTagAt(source: string, tagStart: number): ParsedTag | undefined {
    let cursor = tagStart + 1;
    const closing = source[cursor] === '/';
    if (closing) {
        cursor += 1;
    }
    const nameStart = cursor;
    while (cursor < source.length && TAG_NAME_CHAR.test(source[cursor])) {
        cursor += 1;
    }
    const name = source.slice(nameStart, cursor);
    if (!name) {
        return undefined;
    }
    const end = scanTagEnd(source, tagStart);
    return {
        closing,
        end,
        name,
        selfClosing: end >= 0 && !closing && /\/\s*$/u.test(
            source.slice(cursor, end)
        ),
    };
}

function findInlineModuleClose(
    source: string,
    offset: number,
    moduleTag: 'wxs' | 'import-sjs'
): { start: number; end: number } | undefined {
    const pattern = new RegExp(`</${moduleTag}\\s*>`, 'giu');
    pattern.lastIndex = offset;
    const match = pattern.exec(source);
    return match
        ? {
            end: match.index + match[0].length,
            start: match.index,
        }
        : undefined;
}

function getMarkupContextAt(source: string, offset: number): MarkupContext | undefined {
    let index = 0;
    while (index < offset) {
        const start = source.indexOf('<', index);
        if (start < 0 || start >= offset) {
            return undefined;
        }
        if (source.startsWith('<!--', start)) {
            const end = source.indexOf('-->', start + 4);
            if (end < 0 || end + 3 >= offset) {
                return { kind: 'comment', tagStart: start };
            }
            index = end + 3;
            continue;
        }
        if (source.startsWith('<![CDATA[', start)) {
            const end = source.indexOf(']]>', start + 9);
            if (end < 0 || end + 3 >= offset) {
                return { kind: 'declaration', tagStart: start };
            }
            index = end + 3;
            continue;
        }
        if (source[start + 1] === '!' || source[start + 1] === '?') {
            const end = scanTagEnd(source, start);
            if (end < 0 || end >= offset) {
                return { kind: 'declaration', tagStart: start };
            }
            index = end + 1;
            continue;
        }

        const tag = parseTagAt(source, start);
        if (!tag) {
            index = start + 1;
            continue;
        }
        if (tag.end < 0 || tag.end >= offset) {
            let quote = '';
            for (let cursor = start + 1; cursor < offset; cursor += 1) {
                const char = source[cursor];
                if (quote) {
                    if (char === quote) {
                        quote = '';
                    }
                } else if (char === '"' || char === "'") {
                    quote = char;
                }
            }
            return {
                kind: quote ? 'attributeValue' : 'tag',
                tagStart: start,
            };
        }
        if (!tag.closing && !tag.selfClosing &&
            (tag.name.toLowerCase() === 'wxs' || tag.name.toLowerCase() === 'import-sjs')) {
            const moduleTag = tag.name.toLowerCase() as 'wxs' | 'import-sjs';
            const close = findInlineModuleClose(source, tag.end + 1, moduleTag);
            if (!close || close.start >= offset) {
                return { kind: 'module', tagStart: start };
            }
            index = close.end;
            continue;
        }
        index = tag.end + 1;
    }
    return undefined;
}

export function createTemplateContext(vscode: VscodeApi) {
function documentPositionAt(
    document: VscodeTextDocumentLike,
    offset: number
): vscode.Position {
    return positionAt(document, offset, vscode);
}

function isInsideQuotedValue(openTagText: string): boolean {
    let quote = '';

    for (let index = 0; index < openTagText.length; index += 1) {
        const char = openTagText[index];
        if (quote) {
            if (char === quote) {
                quote = '';
            }
        } else if (char === '"' || char === "'") {
            quote = char;
        }
    }

    return Boolean(quote);
}

function getOpenTagRangeAt(
    document: VscodeTextDocumentLike,
    position: vscode.Position,
    options: { allowClosingTag?: boolean } = {}
): OpenTagContext | undefined {
    const text = getDocumentText(document);
    const offset = offsetAt(document, position);
    const markupContext = getMarkupContextAt(text, offset);
    // Comparisons in quoted bindings are not markup delimiters.
    const tagStart = markupContext?.tagStart ?? text.lastIndexOf('<', offset);
    const isClosingTag = text[tagStart + 1] === '/';

    if (
        tagStart < 0 ||
        (!markupContext && tagStart < text.lastIndexOf('>', Math.max(0, offset - 1))) ||
        markupContext?.kind === 'comment' ||
        markupContext?.kind === 'declaration' ||
        markupContext?.kind === 'module' ||
        (isClosingTag && !options.allowClosingTag) ||
        text[tagStart + 1] === '!' ||
        text[tagStart + 1] === '?'
    ) {
        return undefined;
    }

    const tagSource = text.slice(tagStart);
    const match = /^<\/?([A-Za-z0-9_:-]*)/.exec(tagSource);
    if (!match) {
        return undefined;
    }

    const tagName = match[1];
    const tagNameStart = tagStart + (isClosingTag ? 2 : 1);
    const tagNameEnd = tagNameStart + tagName.length;
    if (offset < tagNameStart) {
        return undefined;
    }
    if (offset > tagNameEnd && !/[\s/>]/.test(text[tagNameEnd] || '')) {
        return undefined;
    }

    const tagNameStartPosition = documentPositionAt(document, tagNameStart);
    const tagNameEndPosition = documentPositionAt(document, tagNameEnd);
    const tagStartPosition = documentPositionAt(document, tagStart);
    return {
        tagName,
        tagNameRange: new vscode.Range(
            tagNameStartPosition.line,
            tagNameStartPosition.character,
            tagNameEndPosition.line,
            tagNameEndPosition.character
        ),
        openTagRange: new vscode.Range(
            tagStartPosition.line,
            tagStartPosition.character,
            position.line,
            position.character
        ),
        openTagText: text.slice(tagStart, offset),
        offset,
        tagNameStart,
        tagNameEnd,
    };
}

function getTagNameCompletionContext(
    document: VscodeTextDocumentLike,
    position: vscode.Position
): OpenTagContext | undefined {
    const text = getDocumentText(document);
    const offset = offsetAt(document, position);
    const tagStart = text.lastIndexOf('<', offset);
    const previousTagEnd = text.lastIndexOf('>', Math.max(0, offset - 1));
    const markupContext = getMarkupContextAt(text, offset);

    if (
        tagStart < 0 ||
        tagStart < previousTagEnd ||
        markupContext?.kind === 'attributeValue' ||
        markupContext?.kind === 'comment' ||
        markupContext?.kind === 'declaration' ||
        markupContext?.kind === 'module' ||
        text[tagStart + 1] === '/' ||
        text[tagStart + 1] === '!' ||
        text[tagStart + 1] === '?'
    ) {
        return undefined;
    }

    const source = text.slice(tagStart, offset);
    const match = /^<([A-Za-z0-9_:-]*)$/.exec(source);
    if (!match) {
        return undefined;
    }

    const startPosition = documentPositionAt(document, tagStart + 1);
    const tagStartPosition = documentPositionAt(document, tagStart);
    return {
        tagName: match[1],
        tagNameRange: new vscode.Range(
            startPosition.line,
            startPosition.character,
            position.line,
            position.character
        ),
        openTagRange: new vscode.Range(
            tagStartPosition.line,
            tagStartPosition.character,
            position.line,
            position.character
        ),
        offset,
        tagNameStart: tagStart + 1,
        tagNameEnd: offset,
        openTagText: source,
    };
}

function getAttributeNames(openTagText: string): Set<string> {
    const names = new Set<string>();
    const source = openTagText.replace(/^<\s*[A-Za-z0-9_:-]+/, '');
    let index = 0;

    while (index < source.length) {
        while (index < source.length && /\s/.test(source[index])) {
            index += 1;
        }

        if (index >= source.length || source[index] === '/' || source[index] === '>') {
            break;
        }

        const nameStart = index;
        while (index < source.length && /[A-Za-z0-9_:@.-]/.test(source[index])) {
            index += 1;
        }

        const name = source.slice(nameStart, index);
        if (name) {
            names.add(name);
        }

        while (index < source.length && /\s/.test(source[index])) {
            index += 1;
        }

        if (source[index] !== '=') {
            continue;
        }

        index += 1;
        while (index < source.length && /\s/.test(source[index])) {
            index += 1;
        }

        const quote = source[index];
        if (quote === '"' || quote === "'") {
            index += 1;
            while (index < source.length && source[index] !== quote) {
                index += 1;
            }
            if (source[index] === quote) {
                index += 1;
            }
            continue;
        }

        while (index < source.length && !/[\s/>]/.test(source[index])) {
            index += 1;
        }
    }

    return names;
}

function getCurrentAttributeNameInfo(
    document: VscodeTextDocumentLike,
    tag: OpenTagContext
): AttributeNameInfo {
    const cursorPosition = documentPositionAt(document, tag.offset);
    const emptyRange = new vscode.Range(
        cursorPosition.line,
        cursorPosition.character,
        cursorPosition.line,
        cursorPosition.character
    );
    const match = /([A-Za-z0-9_:@.-]+)$/.exec(tag.openTagText);
    if (!match) {
        return {
            name: '',
            range: emptyRange,
        };
    }

    const name = match[1];
    const nameStart = tag.offset - name.length;
    const beforeName = tag.openTagText.slice(0, -name.length);
    if (nameStart <= tag.tagNameEnd || !/[\s<]$/.test(beforeName)) {
        return {
            name: '',
            range: emptyRange,
        };
    }

    const startPosition = documentPositionAt(document, nameStart);
    return {
        name,
        range: new vscode.Range(
            startPosition.line,
            startPosition.character,
            cursorPosition.line,
            cursorPosition.character
        ),
    };
}

function getAttributeAtPosition(
    document: VscodeTextDocumentLike,
    tag: OpenTagContext,
    position: vscode.Position
): AttributeNameInfo | undefined {
    const cursorOffset = offsetAt(document, position);
    const text = getDocumentText(document);
    let quote = '';
    let tagEndOffset = text.length;
    for (let index = tag.tagNameEnd; index < text.length; index += 1) {
        const char = text[index];
        if (quote) {
            if (char === quote) {
                quote = '';
            }
        } else if (char === '"' || char === "'") {
            quote = char;
        } else if (char === '>') {
            tagEndOffset = index;
            break;
        }
    }

    const source = text.slice(tag.tagNameEnd, tagEndOffset);
    const sourceStartOffset = tag.tagNameEnd;
    const attributePattern = /([A-Za-z0-9_:@.-]+)(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s/>]+))?/g;
    let match;

    while ((match = attributePattern.exec(source))) {
        const name = match[1];
        const nameStartOffset = sourceStartOffset + match.index;
        const nameEndOffset = nameStartOffset + name.length;
        if (cursorOffset >= nameStartOffset && cursorOffset <= nameEndOffset) {
            const start = documentPositionAt(document, nameStartOffset);
            const end = documentPositionAt(document, nameEndOffset);
            return {
                name,
                range: new vscode.Range(
                    start.line,
                    start.character,
                    end.line,
                    end.character
                ),
            };
        }
    }

    return undefined;
}

return {
    getAttributeAtPosition,
    getAttributeNames,
    getCurrentAttributeNameInfo,
    getOpenTagRangeAt,
    getTagNameCompletionContext,
    isInsideQuotedValue,
};
}

export type { AttributeNameInfo, OpenTagContext };

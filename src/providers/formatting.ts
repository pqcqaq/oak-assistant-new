import {
    collectTagIssues,
    scanWxmlTags,
} from '../analysis/wxml-tags';
import type {
    FormattingContext,
    FormattingElement,
    FormattingNode,
    FormattingTagToken,
    FormattingTextToken,
    FormattingToken,
    VscodeTextDocumentLike,
    WxmlTag,
} from '../types';

type ElementNode = FormattingElement & {
    type: 'element';
    open: FormattingTagToken;
    close?: FormattingTagToken;
};

function isElementNode(node: FormattingNode): node is ElementNode {
    return node.type === 'element' && Boolean(node.open);
}

function isFormattingToken(node: FormattingNode): node is FormattingToken {
    return node.type !== 'element' && node.type !== 'root';
}

interface FormattingOptions {
    insertSpaces?: boolean;
    maxLineLength?: number;
    tabSize?: number;
}

const DEFAULT_MAX_LINE_LENGTH = 120;
const XML_FILE_NAME = /(?:\.(?:wechat|ali)\.xml|\.(?:xml|wxml|axml))$/iu;

function findSequenceEnd(
    source: string,
    startOffset: number,
    sequence: string,
    limit: number
): number {
    const endOffset = source.indexOf(sequence, startOffset);
    if (endOffset < 0 || endOffset + sequence.length > limit) {
        return limit;
    }
    return endOffset + sequence.length;
}

function findDeclarationEnd(source: string, startOffset: number, limit: number): number {
    let bracketDepth = 0;
    let quote = '';
    for (let index = startOffset + 2; index < limit; index += 1) {
        const char = source[index];
        if (quote) {
            if (char === quote) {
                quote = '';
            }
            continue;
        }
        if (char === '"' || char === "'") {
            quote = char;
            continue;
        }
        if (char === '[') {
            bracketDepth += 1;
            continue;
        }
        if (char === ']') {
            bracketDepth = Math.max(0, bracketDepth - 1);
            continue;
        }
        if (char === '>' && bracketDepth === 0) {
            return index + 1;
        }
    }
    return limit;
}

function findNextSpecialStart(source: string, startOffset: number, limit: number): number {
    const sequences = ['<!--', '<![CDATA[', '<?', '<!'];
    let nextOffset = limit;
    sequences.forEach((sequence) => {
        const offset = source.indexOf(sequence, startOffset);
        if (offset >= 0 && offset < nextOffset && offset < limit) {
            nextOffset = offset;
        }
    });
    return nextOffset;
}

function tokenizeGap(
    source: string,
    startOffset: number,
    endOffset: number
): FormattingTextToken[] {
    const tokens: FormattingTextToken[] = [];
    let offset = startOffset;
    while (offset < endOffset) {
        const specialStart = findNextSpecialStart(source, offset, endOffset);
        if (specialStart > offset) {
            tokens.push({
                endOffset: specialStart,
                raw: source.slice(offset, specialStart),
                startOffset: offset,
                type: 'text',
            });
            offset = specialStart;
            continue;
        }

        let type: FormattingTextToken['type'] = 'declaration';
        let specialEnd: number;
        if (source.startsWith('<!--', offset)) {
            type = 'comment';
            specialEnd = findSequenceEnd(source, offset + 4, '-->', endOffset);
        } else if (source.startsWith('<![CDATA[', offset)) {
            type = 'cdata';
            specialEnd = findSequenceEnd(source, offset + 9, ']]>', endOffset);
        } else if (source.startsWith('<?', offset)) {
            type = 'processing';
            specialEnd = findSequenceEnd(source, offset + 2, '?>', endOffset);
        } else {
            specialEnd = findDeclarationEnd(source, offset, endOffset);
        }
        tokens.push({
            endOffset: specialEnd,
            raw: source.slice(offset, specialEnd),
            startOffset: offset,
            type,
        });
        offset = specialEnd;
    }
    return tokens;
}

function tokenizeDocument(source: string): FormattingToken[] {
    const { tags } = scanWxmlTags(source);
    const tokens: FormattingToken[] = [];
    let offset = 0;
    tags.forEach((tag) => {
        tokens.push(...tokenizeGap(source, offset, tag.startOffset));
        tokens.push({
            endOffset: tag.tagEndOffset + 1,
            startOffset: tag.startOffset,
            tag,
            type: 'tag',
        });
        offset = tag.tagEndOffset + 1;
    });
    tokens.push(...tokenizeGap(source, offset, source.length));
    return tokens;
}

function createDocumentTree(source: string): FormattingElement | undefined {
    if (collectTagIssues(source).length) {
        return undefined;
    }

    const root: FormattingElement = {
        children: [],
        endOffset: source.length,
        startOffset: 0,
        type: 'root',
    };
    const stack: FormattingElement[] = [root];
    tokenizeDocument(source).forEach((token) => {
        const parent = stack[stack.length - 1];
        if (token.type !== 'tag') {
            parent.children.push(token);
            return;
        }
        if (token.tag.closing) {
            const element = stack.pop();
            if (!element) {
                return;
            }
            element.close = token;
            element.endOffset = token.endOffset;
            return;
        }

        const element: FormattingElement = {
            children: [],
            endOffset: token.endOffset,
            open: token,
            startOffset: token.startOffset,
            type: 'element',
        };
        parent.children.push(element);
        if (!token.tag.selfClosing) {
            stack.push(element);
        }
    });
    return root;
}

function getAttributeText(
    source: string,
    attribute: WxmlTag['attributes'][number]
): string {
    if (attribute.valueStartOffset === undefined) {
        return attribute.name;
    }
    const value = source.slice(
        attribute.valueStartOffset,
        attribute.valueEndOffset
    );
    return attribute.quote
        ? `${attribute.name}=${attribute.quote}${value}${attribute.quote}`
        : `${attribute.name}=${value}`;
}

function normalizeOptions(
    source: string,
    options: FormattingOptions = {}
): FormattingContext {
    const requestedTabSize = options.tabSize;
    const tabSize = typeof requestedTabSize === 'number' &&
        Number.isInteger(requestedTabSize) && requestedTabSize > 0
        ? requestedTabSize
        : 4;
    const configuredMaxLineLength = Number(options.maxLineLength);
    const maxLineLength = Number.isFinite(configuredMaxLineLength) &&
        configuredMaxLineLength >= 40
        ? Math.floor(configuredMaxLineLength)
        : DEFAULT_MAX_LINE_LENGTH;
    return {
        eol: /\r\n/u.test(source) ? '\r\n' : '\n',
        indentUnit: options.insertSpaces === false
            ? '\t'
            : ' '.repeat(tabSize),
        maxLineLength,
        tabSize,
    };
}

function getIndent(context: FormattingContext, depth: number): string {
    return context.indentUnit.repeat(depth);
}

function getIndentWidth(context: FormattingContext, depth: number): number {
    return context.tabSize * depth;
}

function appendVerbatim(lines: string[], raw: string, indent: string): void {
    const rawLines = raw.replace(/\r\n/gu, '\n').split('\n');
    lines.push(`${indent}${rawLines[0]}`);
    for (let index = 1; index < rawLines.length; index += 1) {
        lines.push(rawLines[index]);
    }
}

function formatOpenTagLines(
    element: ElementNode,
    source: string,
    context: FormattingContext,
    depth: number
): string[] {
    const tag = element.open.tag;
    const indent = getIndent(context, depth);
    const raw = source.slice(element.open.startOffset, element.open.endOffset);
    const attributes = tag.attributes.map((attribute) => (
        getAttributeText(source, attribute)
    ));
    if (attributes.some((attribute) => /[\r\n]/u.test(attribute))) {
        const lines: string[] = [];
        appendVerbatim(lines, raw, indent);
        return lines;
    }

    const suffix = tag.selfClosing ? ' />' : '>';
    const singleLine = `<${tag.name}${attributes.length
        ? ` ${attributes.join(' ')}`
        : ''}${suffix}`;
    const shouldWrap = attributes.length > 0 && (
        /[\r\n]/u.test(raw) ||
        getIndentWidth(context, depth) + singleLine.length > context.maxLineLength
    );
    if (!shouldWrap) {
        return [`${indent}${singleLine}`];
    }

    const attributeIndent = getIndent(context, depth + 1);
    return [
        `${indent}<${tag.name}`,
        ...attributes.map((attribute) => `${attributeIndent}${attribute}`),
        `${indent}${tag.selfClosing ? '/>' : '>'}`,
    ];
}

function isInlineWhitespaceContent(children: FormattingNode[], index: number): boolean {
    const child = children[index];
    if (
        child.type !== 'text' ||
        !child.raw ||
        /[\r\n]/u.test(child.raw) ||
        /\S/u.test(child.raw)
    ) {
        return false;
    }
    if (children.length === 1) {
        return true;
    }
    const previous = children[index - 1];
    const next = children[index + 1];
    return Boolean(
        (previous && previous.type !== 'text') ||
        (next && next.type !== 'text')
    );
}

function getSignificantChildren(element: FormattingElement): FormattingNode[] {
    return element.children.filter((child, index, children) => (
        child.type !== 'text' ||
        /\S/u.test(child.raw) ||
        isInlineWhitespaceContent(children, index)
    ));
}

function hasMixedContent(element: FormattingElement): boolean {
    const significantChildren = getSignificantChildren(element);
    const hasText = significantChildren.some((child) => child.type === 'text');
    const hasStructure = significantChildren.some((child) => child.type !== 'text');
    return hasText && hasStructure;
}

function renderLeafTextElement(
    element: ElementNode,
    source: string,
    context: FormattingContext,
    depth: number,
    textToken: FormattingTextToken
): string[] {
    if (!element.close) {
        return renderRawElement(element, source, context, depth);
    }
    const innerSource = source.slice(element.open.endOffset, element.close.startOffset);
    if (/[\r\n]/u.test(innerSource)) {
        const lines: string[] = [];
        appendVerbatim(
            lines,
            source.slice(element.startOffset, element.endOffset),
            getIndent(context, depth)
        );
        return lines;
    }
    const lines = formatOpenTagLines(element, source, context, depth);
    lines[lines.length - 1] += `${textToken.raw}</${element.close.tag.name}>`;
    return lines;
}

function renderRawElement(
    element: ElementNode,
    source: string,
    context: FormattingContext,
    depth: number
): string[] {
    const lines: string[] = [];
    appendVerbatim(
        lines,
        source.slice(element.startOffset, element.endOffset),
        getIndent(context, depth)
    );
    return lines;
}

function renderToken(
    token: FormattingToken,
    context: FormattingContext,
    depth: number
): string[] {
    if (token.type === 'tag') {
        return [];
    }
    if (token.type === 'text') {
        if (!/\S/u.test(token.raw)) {
            return [];
        }
        const lines: string[] = [];
        appendVerbatim(lines, token.raw, getIndent(context, depth));
        return lines;
    }
    const lines: string[] = [];
    appendVerbatim(lines, token.raw, getIndent(context, depth));
    return lines;
}

function renderChildren(
    children: FormattingNode[],
    source: string,
    context: FormattingContext,
    depth: number
): string[] {
    const lines: string[] = [];
    let pendingBlankLine = false;
    children.forEach((child) => {
        if (child.type === 'text' && !/\S/u.test(child.raw)) {
            pendingBlankLine = /(?:\r?\n)[\t ]*(?:\r?\n)/u.test(child.raw);
            return;
        }
        let childLines: string[];
        if (child.type === 'element') {
            if (!child.open) {
                return;
            }
            childLines = renderElement(child as ElementNode, source, context, depth);
        } else if (child.type === 'root') {
            childLines = renderChildren(child.children, source, context, depth);
        } else if (isFormattingToken(child)) {
            childLines = renderToken(child, context, depth);
        } else {
            childLines = [];
        }
        if (!childLines.length) {
            return;
        }
        if (pendingBlankLine && lines.length && lines[lines.length - 1] !== '') {
            lines.push('');
        }
        pendingBlankLine = false;
        lines.push(...childLines);
    });
    return lines;
}

function renderElement(
    element: ElementNode,
    source: string,
    context: FormattingContext,
    depth: number
): string[] {
    const tag = element.open.tag;
    if (tag.selfClosing) {
        return formatOpenTagLines(element, source, context, depth);
    }
    if (!element.close) {
        return renderRawElement(element, source, context, depth);
    }
    if (
        tag.name.toLowerCase() === 'wxs' ||
        tag.name.toLowerCase() === 'import-sjs' ||
        element.children.some((child) => child.type === 'cdata') ||
        hasMixedContent(element)
    ) {
        return renderRawElement(element, source, context, depth);
    }

    const significantChildren = getSignificantChildren(element);
    if (
        significantChildren.length === 1 &&
        significantChildren[0].type === 'text'
    ) {
        return renderLeafTextElement(
            element,
            source,
            context,
            depth,
            significantChildren[0]
        );
    }

    const openLines = formatOpenTagLines(element, source, context, depth);
    if (!significantChildren.length) {
        if (openLines.length === 1) {
            openLines[0] += `</${element.close.tag.name}>`;
            return openLines;
        }
        return [
            ...openLines,
            `${getIndent(context, depth)}</${element.close.tag.name}>`,
        ];
    }

    return [
        ...openLines,
        ...renderChildren(element.children, source, context, depth + 1),
        `${getIndent(context, depth)}</${element.close.tag.name}>`,
    ];
}

function formatXmlDocument(
    sourceValue: string,
    options: FormattingOptions = {}
): string | undefined {
    const source = String(sourceValue || '');
    if (!source) {
        return source;
    }
    const tree = createDocumentTree(source);
    if (!tree) {
        return undefined;
    }
    const context = normalizeOptions(source, options);
    const lines = renderChildren(tree.children, source, context, 0);
    const trailingLineBreak = /(?:\r\n|\n)$/u.test(source);
    const formatted = lines.join(context.eol);
    return trailingLineBreak ? `${formatted}${context.eol}` : formatted;
}

function isXmlFormattingDocument(document: VscodeTextDocumentLike | undefined): boolean {
    if (!document || document.uri?.scheme !== 'file') {
        return false;
    }
    return XML_FILE_NAME.test(document.uri.fsPath || document.fileName || '');
}

export {
    DEFAULT_MAX_LINE_LENGTH,
    createDocumentTree,
    formatXmlDocument,
    isXmlFormattingDocument,
    tokenizeDocument,
};

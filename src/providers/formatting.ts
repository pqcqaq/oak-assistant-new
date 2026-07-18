'use strict';

const {
    collectTagIssues,
    scanWxmlTags,
} = require('../analysis/wxml-tags');

const DEFAULT_MAX_LINE_LENGTH = 120;
const XML_FILE_NAME = /\.(?:xml|wxml)$/iu;

function findSequenceEnd(source, startOffset, sequence, limit) {
    const endOffset = source.indexOf(sequence, startOffset);
    if (endOffset < 0 || endOffset + sequence.length > limit) {
        return limit;
    }
    return endOffset + sequence.length;
}

function findDeclarationEnd(source, startOffset, limit) {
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

function findNextSpecialStart(source, startOffset, limit) {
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

function tokenizeGap(source, startOffset, endOffset) {
    const tokens = [];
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

        let type = 'declaration';
        let specialEnd;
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

function tokenizeDocument(source) {
    const { tags } = scanWxmlTags(source);
    const tokens = [];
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

function createDocumentTree(source) {
    if (collectTagIssues(source).length) {
        return undefined;
    }

    const root: any = {
        children: [],
        endOffset: source.length,
        startOffset: 0,
        type: 'root',
    };
    const stack: any[] = [root];
    tokenizeDocument(source).forEach((token) => {
        const parent = stack[stack.length - 1];
        if (token.type !== 'tag') {
            parent.children.push(token);
            return;
        }
        if (token.tag.closing) {
            const element = stack.pop();
            element.close = token;
            element.endOffset = token.endOffset;
            return;
        }

        const element: any = {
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

function getAttributeText(source, attribute) {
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

function normalizeOptions(source, options: any = {}) {
    const tabSize = Number.isInteger(options.tabSize) && options.tabSize > 0
        ? options.tabSize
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

function getIndent(context, depth) {
    return context.indentUnit.repeat(depth);
}

function getIndentWidth(context, depth) {
    return context.tabSize * depth;
}

function appendVerbatim(lines, raw, indent) {
    const rawLines = raw.replace(/\r\n/gu, '\n').split('\n');
    lines.push(`${indent}${rawLines[0]}`);
    for (let index = 1; index < rawLines.length; index += 1) {
        lines.push(rawLines[index]);
    }
}

function formatOpenTagLines(element, source, context, depth) {
    const tag = element.open.tag;
    const indent = getIndent(context, depth);
    const raw = source.slice(element.open.startOffset, element.open.endOffset);
    const attributes = tag.attributes.map((attribute) => (
        getAttributeText(source, attribute)
    ));
    if (attributes.some((attribute) => /[\r\n]/u.test(attribute))) {
        const lines = [];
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

function isInlineWhitespaceContent(children, index) {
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

function getSignificantChildren(element) {
    return element.children.filter((child, index, children) => (
        child.type !== 'text' ||
        /\S/u.test(child.raw) ||
        isInlineWhitespaceContent(children, index)
    ));
}

function hasMixedContent(element) {
    const significantChildren = getSignificantChildren(element);
    const hasText = significantChildren.some((child) => child.type === 'text');
    const hasStructure = significantChildren.some((child) => child.type !== 'text');
    return hasText && hasStructure;
}

function renderLeafTextElement(element, source, context, depth, textToken) {
    const innerSource = source.slice(element.open.endOffset, element.close.startOffset);
    if (/[\r\n]/u.test(innerSource)) {
        const lines = [];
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

function renderRawElement(element, source, context, depth) {
    const lines = [];
    appendVerbatim(
        lines,
        source.slice(element.startOffset, element.endOffset),
        getIndent(context, depth)
    );
    return lines;
}

function renderToken(token, context, depth) {
    if (token.type === 'text') {
        if (!/\S/u.test(token.raw)) {
            return [];
        }
        const lines = [];
        appendVerbatim(lines, token.raw, getIndent(context, depth));
        return lines;
    }
    const lines = [];
    appendVerbatim(lines, token.raw, getIndent(context, depth));
    return lines;
}

function renderChildren(children, source, context, depth) {
    const lines = [];
    let pendingBlankLine = false;
    children.forEach((child) => {
        if (child.type === 'text' && !/\S/u.test(child.raw)) {
            pendingBlankLine = /(?:\r?\n)[\t ]*(?:\r?\n)/u.test(child.raw);
            return;
        }
        const childLines = child.type === 'element'
            ? renderElement(child, source, context, depth)
            : renderToken(child, context, depth);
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

function renderElement(element, source, context, depth) {
    const tag = element.open.tag;
    if (tag.selfClosing) {
        return formatOpenTagLines(element, source, context, depth);
    }
    if (
        tag.name.toLowerCase() === 'wxs' ||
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

function formatXmlDocument(sourceValue, options: any = {}) {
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

function isXmlFormattingDocument(document) {
    if (!document || document.uri?.scheme !== 'file') {
        return false;
    }
    return XML_FILE_NAME.test(document.uri.fsPath || document.fileName || '');
}

module.exports = {
    DEFAULT_MAX_LINE_LENGTH,
    createDocumentTree,
    formatXmlDocument,
    isXmlFormattingDocument,
    tokenizeDocument,
};

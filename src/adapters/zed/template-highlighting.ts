import { createRequire } from 'node:module';
import { TextDocument } from 'vscode-languageserver-textdocument';
import { collectRainbowTagEntries, RAINBOW_TAG_PALETTE } from '../../providers/rainbow-tags';
import { requireMiniProgramShared } from '../../support/shared';
import type { TemplateDocumentAnalysis, WxmlParserNode } from '../../types';

const ast = createRequire(__filename)('typescript-native-api/ast') as typeof import('typescript-native-api/dist/ast');
const { parseWxml } = requireMiniProgramShared('xml-parser');
const tagTypes = RAINBOW_TAG_PALETTE.map((_, depth) => `oakTag${depth}`);
export const ZED_TEMPLATE_TOKEN_TYPES = ['keyword', 'function', 'type', 'variable', 'property', 'string', 'number', 'operator', 'comment', ...tagTypes, 'oakAttribute', 'oakPunctuation', 'oakClass'];

interface Highlight { start: number; end: number; type: string; priority: number }

/** Full lexical coloring, independent of the TypeScript project's readiness. */
export function templateSemanticTokens(text: string, analysis: TemplateDocumentAnalysis): { data: number[] } {
    const document = TextDocument.create('untitled:oak-highlight', 'oak-wxml', 0, text);
    const spans: Highlight[] = [];
    const add = (start: number, end: number, type: string, priority = 0) => {
        if (end > start) spans.push({ start, end, type, priority });
    };
    const parsed = parseWxml(text);
    // Match VS Code's decorations, including the brackets. These take precedence
    // over the generic `type` token emitted only for built-in opening tags.
    for (const { depth, segments } of collectRainbowTagEntries(text, parsed.tags)) {
        for (const { startOffset, endOffset } of segments) {
            add(startOffset, endOffset, tagTypes[depth % tagTypes.length], 2);
        }
    }
    for (const tag of parsed.tags) {
        for (const attribute of tag.attributes) {
            if (attribute.nameStartOffset === undefined || attribute.nameEndOffset === undefined) continue;
            add(attribute.nameStartOffset, attribute.nameEndOffset, 'oakAttribute');
            if (attribute.valueStartOffset === undefined || attribute.valueEndOffset === undefined) continue;
            const quote = attribute.quote;
            const start = attribute.valueStartOffset - (quote ? 1 : 0);
            const end = attribute.valueEndOffset + (quote && text[attribute.valueEndOffset] === quote ? 1 : 0);
            const equals = text.indexOf('=', attribute.nameEndOffset);
            if (equals >= 0 && equals < attribute.valueStartOffset) add(equals, equals + 1, 'oakPunctuation');
            add(start, end, 'string');
            if (attribute.name === 'class') add(attribute.valueStartOffset, attribute.valueEndOffset, 'oakClass', 1);
        }
    }
    function visit(node: WxmlParserNode) {
        if (node.nodeType === 'comment') add(node.startOffset, node.endOffset, 'comment');
        else if (node.nodeType === 'processing' || node.nodeType === 'doctype') add(node.startOffset, node.endOffset, 'oakPunctuation');
        for (const child of node.children || []) visit(child);
    }
    visit(parsed.root);
    for (const entry of analysis.semanticTokens) {
        add(document.offsetAt(entry.range.start), document.offsetAt(entry.range.end), entry.tokenType, 1);
    }
    const { SyntaxKind: K } = ast;
    for (const binding of analysis.wxmlAnalysis.bindings) {
        const start = binding.expressionStartOffset;
        add(start - 2, start, 'oakPunctuation', 2);
        const end = start + binding.expression.length;
        if (text.slice(end, end + 2) === '}}') add(end, end + 2, 'oakPunctuation', 2);
        const scanner = ast.createScanner(false, ast.LanguageVariant.Standard, binding.expression);
        const templateDepth: number[] = [];
        let previous: number = K.Unknown;
        for (let kind = scanner.scan(); kind !== K.EndOfFile; kind = scanner.scan()) {
            if (kind === K.CloseBraceToken && templateDepth.length) {
                if (templateDepth[templateDepth.length - 1] === 0) {
                    kind = scanner.reScanTemplateToken(false);
                    if (kind === K.TemplateTail) templateDepth.pop();
                } else templateDepth[templateDepth.length - 1]--;
            } else if (kind === K.OpenBraceToken && templateDepth.length) templateDepth[templateDepth.length - 1]++;
            if (kind === K.TemplateHead) templateDepth.push(0);
            let type: string | undefined;
            if (kind === K.Identifier) {
                const following = binding.expression.slice(scanner.getTokenEnd()).trimStart();
                type = following.startsWith('(') ? 'function' : previous === K.DotToken || previous === K.QuestionDotToken ? 'property' : 'variable';
            } else if (kind === K.StringLiteral || kind === K.NoSubstitutionTemplateLiteral || kind === K.TemplateHead || kind === K.TemplateMiddle || kind === K.TemplateTail) type = 'string';
            else if (kind === K.NumericLiteral || kind === K.BigIntLiteral) type = 'number';
            else if (kind === K.SingleLineCommentTrivia || kind === K.MultiLineCommentTrivia) type = 'comment';
            else if (kind >= K.FirstKeyword && kind <= K.LastKeyword) type = 'keyword';
            else if (kind >= K.FirstPunctuation && kind <= K.LastPunctuation) type = [K.OpenBraceToken, K.CloseBraceToken, K.OpenParenToken, K.CloseParenToken, K.OpenBracketToken, K.CloseBracketToken, K.CommaToken, K.DotToken].includes(kind) ? 'oakPunctuation' : 'operator';
            if (type) add(start + scanner.getTokenStart(), start + scanner.getTokenEnd(), type, 2);
            if (kind > K.LastTriviaToken) previous = kind;
        }
    }
    // Resolve layered captures into disjoint ranges. LSP clients differ in how
    // they render overlapping tokens, particularly expressions inside strings.
    const events = spans.flatMap(span => [{ at: span.start, open: true, span }, { at: span.end, open: false, span }])
        .sort((a, b) => a.at - b.at || Number(a.open) - Number(b.open));
    const active = new Set<Highlight>();
    const resolved: Highlight[] = [];
    let previousOffset = 0;
    for (const event of events) {
        if (event.at > previousOffset && active.size) {
            const top = [...active].reduce((left, right) => left.priority > right.priority ? left : right);
            const last = resolved[resolved.length - 1];
            if (last?.type === top.type && last.end === previousOffset) last.end = event.at;
            else resolved.push({ start: previousOffset, end: event.at, type: top.type, priority: top.priority });
        }
        if (event.open) active.add(event.span);
        else active.delete(event.span);
        previousOffset = event.at;
    }
    const data: number[] = [];
    let previousLine = 0, previousCharacter = 0;
    for (const span of resolved) {
        let start = span.start;
        while (start < span.end) {
            const position = document.positionAt(start);
            const newline = text.indexOf('\n', start);
            const end = newline >= 0 && newline < span.end ? newline : span.end;
            const contentEnd = text[end - 1] === '\r' ? end - 1 : end;
            if (contentEnd > start) {
                data.push(position.line - previousLine, position.character - (position.line === previousLine ? previousCharacter : 0), contentEnd - start, ZED_TEMPLATE_TOKEN_TYPES.indexOf(span.type), 0);
                previousLine = position.line;
                previousCharacter = position.character;
            }
            start = end < span.end ? end + 1 : span.end;
        }
    }
    return { data };
}

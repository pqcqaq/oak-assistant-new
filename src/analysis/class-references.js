'use strict';

const ts = require('typescript');
const { parseExpressionSource } = require('./expression-identifiers');
const { positionAt } = require('../support/document');

const CLASS_NAME = /^-?[_A-Za-z][-_A-Za-z0-9]*$/u;
const LOGICAL_OPERATORS = new Set([
    ts.SyntaxKind.AmpersandAmpersandToken,
    ts.SyntaxKind.BarBarToken,
    ts.SyntaxKind.QuestionQuestionToken,
]);

function createRangeFromOffset(vscode, document, startOffset, length) {
    const start = positionAt(document, startOffset, vscode);
    const end = positionAt(document, startOffset + length, vscode);
    return new vscode.Range(
        start.line,
        start.character,
        end.line,
        end.character
    );
}

function collectClassTokens(source, sourceStartOffset, document, vscode) {
    const references = [];
    const pattern = /\S+/gu;
    let match;
    while ((match = pattern.exec(source))) {
        if (!CLASS_NAME.test(match[0])) {
            continue;
        }
        references.push({
            name: match[0],
            range: createRangeFromOffset(
                vscode,
                document,
                sourceStartOffset + match.index,
                match[0].length
            ),
        });
    }
    return references;
}

function collectPossibleStringNodes(node) {
    if (
        ts.isStringLiteral(node) ||
        ts.isNoSubstitutionTemplateLiteral(node)
    ) {
        return [node];
    }
    if (ts.isConditionalExpression(node)) {
        return [
            ...collectPossibleStringNodes(node.whenTrue),
            ...collectPossibleStringNodes(node.whenFalse),
        ];
    }
    if (
        ts.isParenthesizedExpression(node) ||
        ts.isAsExpression(node) ||
        ts.isTypeAssertionExpression(node) ||
        ts.isNonNullExpression(node) ||
        ts.isSatisfiesExpression?.(node)
    ) {
        return collectPossibleStringNodes(node.expression);
    }
    if (
        ts.isBinaryExpression(node) &&
        LOGICAL_OPERATORS.has(node.operatorToken.kind)
    ) {
        return [
            ...collectPossibleStringNodes(node.left),
            ...collectPossibleStringNodes(node.right),
        ];
    }
    return [];
}

function collectExpressionClassReferences(
    expression,
    expressionStartOffset,
    document,
    vscode
) {
    const parsed = parseExpressionSource(expression);
    if (!parsed) {
        return [];
    }

    return collectPossibleStringNodes(parsed.initializer).flatMap((node) => {
        const rawStart = node.getStart(parsed.sourceFile);
        const rawEnd = node.getEnd();
        const rawText = parsed.sourceFile.text.slice(rawStart, rawEnd);
        if (rawText.length < 2) {
            return [];
        }
        return collectClassTokens(
            rawText.slice(1, -1),
            expressionStartOffset + rawStart - parsed.expressionOffset + 1,
            document,
            vscode
        );
    });
}

function collectPlainClassReferences(value, dynamicRanges, valueStartOffset, document, vscode) {
    const references = [];
    const pattern = /\S+/gu;
    let match;
    while ((match = pattern.exec(value))) {
        const start = match.index;
        const end = start + match[0].length;
        if (dynamicRanges.some((range) => start < range.end && end > range.start)) {
            continue;
        }
        references.push(...collectClassTokens(
            match[0],
            valueStartOffset + start,
            document,
            vscode
        ));
    }
    return references;
}

function collectClassReferences(attribute, document, vscode) {
    if (attribute?.valueStartOffset === undefined) {
        return [];
    }
    const value = String(attribute.value || '');
    const dynamicRanges = [];
    const expressionReferences = [];
    const pattern = /\{\{([\s\S]*?)\}\}/gu;
    let match;

    while ((match = pattern.exec(value))) {
        dynamicRanges.push({
            start: match.index,
            end: match.index + match[0].length,
        });
        const rawExpression = match[1];
        const expression = rawExpression.trim();
        if (!expression) {
            continue;
        }
        const leadingWhitespace = rawExpression.length - rawExpression.trimStart().length;
        expressionReferences.push(...collectExpressionClassReferences(
            expression,
            attribute.valueStartOffset + match.index + 2 + leadingWhitespace,
            document,
            vscode
        ));
    }

    return [
        ...collectPlainClassReferences(
            value,
            dynamicRanges,
            attribute.valueStartOffset,
            document,
            vscode
        ),
        ...expressionReferences,
    ];
}

module.exports = {
    collectClassReferences,
    collectExpressionClassReferences,
};

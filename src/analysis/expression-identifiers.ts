'use strict';

const ts = require('typescript');

const EXPRESSION_GLOBALS = new Set([
    'Array',
    'Boolean',
    'Date',
    'Infinity',
    'JSON',
    'Math',
    'NaN',
    'Number',
    'Object',
    'RegExp',
    'String',
    'undefined',
]);

function createExpressionSourceCandidates(expression) {
    const source = String(expression || '').trim();
    if (!source) {
        return [];
    }

    return [
        {
            source: `const __oak = (${source});`,
            expressionOffset: 'const __oak = ('.length,
        },
        {
            source: `const __oak = ({ ${source} });`,
            expressionOffset: 'const __oak = ({ '.length,
        },
    ];
}

function getExpressionInitializer(sourceFile) {
    let initializer;

    function visit(node) {
        if (initializer) {
            return;
        }
        if (ts.isVariableDeclaration(node) && node.name?.getText(sourceFile) === '__oak') {
            initializer = node.initializer;
            return;
        }
        ts.forEachChild(node, visit);
    }

    visit(sourceFile);
    return initializer;
}

function isPropertyAccessName(node) {
    return ts.isPropertyAccessExpression(node.parent) && node.parent.name === node;
}

function isObjectLiteralPropertyName(node) {
    return (
        (
            ts.isPropertyAssignment(node.parent) ||
            ts.isMethodDeclaration(node.parent)
        ) &&
        node.parent.name === node
    );
}

function parseExpressionSource(expression) {
    return createExpressionSourceCandidates(expression)
        .map((candidate) => {
            const sourceFile = ts.createSourceFile(
                'wxml-expression.ts',
                candidate.source,
                ts.ScriptTarget.Latest,
                true,
                ts.ScriptKind.TS
            );
            return {
                ...candidate,
                sourceFile,
                initializer: getExpressionInitializer(sourceFile),
            };
        })
        .find((candidate) => (
            candidate.sourceFile.parseDiagnostics.length === 0 &&
            candidate.initializer
        ));
}

function shouldCollectIdentifier(node, sourceFile) {
    const name = node.text;
    return (
        name &&
        !EXPRESSION_GLOBALS.has(name) &&
        !isPropertyAccessName(node) &&
        !isObjectLiteralPropertyName(node) &&
        node.getStart(sourceFile) >= 0
    );
}

function collectExpressionIdentifiers(expression) {
    const parsed = parseExpressionSource(expression);
    if (!parsed) {
        return [];
    }

    const expressionLength = String(expression || '').trim().length;
    const identifiers = [];

    function visit(node) {
        if (ts.isIdentifier(node) && shouldCollectIdentifier(node, parsed.sourceFile)) {
            const relativeStart = node.getStart(parsed.sourceFile) - parsed.expressionOffset;
            if (relativeStart >= 0 && relativeStart < expressionLength) {
                identifiers.push({
                    name: node.text,
                    relativeStart,
                    length: node.text.length,
                });
            }
        }
        ts.forEachChild(node, visit);
    }

    visit(parsed.initializer);
    return identifiers;
}

function collectExpressionNames(expression) {
    return Array.from(new Set(
        collectExpressionIdentifiers(expression).map((identifier) => identifier.name)
    ));
}

module.exports = {
    collectExpressionIdentifiers,
    collectExpressionNames,
    createExpressionSourceCandidates,
    parseExpressionSource,
};

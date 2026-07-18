import * as ts from 'typescript';
import type { ExpressionIdentifier } from '../types';

interface ExpressionSourceCandidate {
    source: string;
    expressionOffset: number;
}

interface ParsedExpressionSource extends ExpressionSourceCandidate {
    sourceFile: ts.SourceFile;
    initializer: ts.Expression;
}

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

function createExpressionSourceCandidates(expression: string): ExpressionSourceCandidate[] {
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

function getExpressionInitializer(sourceFile: ts.SourceFile): ts.Expression | undefined {
    let initializer: ts.Expression | undefined;

    function visit(node: ts.Node): void {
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

function isPropertyAccessName(node: ts.Identifier): boolean {
    return ts.isPropertyAccessExpression(node.parent) && node.parent.name === node;
}

function isObjectLiteralPropertyName(node: ts.Identifier): boolean {
    return (
        (
            ts.isPropertyAssignment(node.parent) ||
            ts.isMethodDeclaration(node.parent)
        ) &&
        node.parent.name === node
    );
}

function parseExpressionSource(expression: string): ParsedExpressionSource | undefined {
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
        .find((candidate): candidate is ParsedExpressionSource => (
            ((candidate.sourceFile as ts.SourceFile & {
                parseDiagnostics?: readonly ts.Diagnostic[];
            }).parseDiagnostics || []).length === 0 &&
            Boolean(candidate.initializer)
        ));
}

function shouldCollectIdentifier(node: ts.Identifier, sourceFile: ts.SourceFile): boolean {
    const name = node.text;
    return (
        Boolean(name) &&
        !EXPRESSION_GLOBALS.has(name) &&
        !isPropertyAccessName(node) &&
        !isObjectLiteralPropertyName(node) &&
        node.getStart(sourceFile) >= 0
    );
}

function collectExpressionIdentifiers(expression: string): ExpressionIdentifier[] {
    const parsed = parseExpressionSource(expression);
    if (!parsed) {
        return [];
    }

    const { expressionOffset, initializer, sourceFile } = parsed;

    const expressionLength = String(expression || '').trim().length;
    const identifiers: ExpressionIdentifier[] = [];

    function visit(node: ts.Node): void {
        if (ts.isIdentifier(node) && shouldCollectIdentifier(node, sourceFile)) {
            const relativeStart = node.getStart(sourceFile) - expressionOffset;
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

    visit(initializer);
    return identifiers;
}

function collectExpressionNames(expression: string): string[] {
    return Array.from(new Set(
        collectExpressionIdentifiers(expression).map((identifier) => identifier.name)
    ));
}

export {
    collectExpressionIdentifiers,
    collectExpressionNames,
    createExpressionSourceCandidates,
    parseExpressionSource,
};

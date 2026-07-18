'use strict';

const ts = require('typescript');

function isIdentifierLikeName(node) {
    return ts.isIdentifier(node) || ts.isStringLiteral(node);
}

function getPropertyNameText(nameNode) {
    if (!nameNode || !isIdentifierLikeName(nameNode)) {
        return undefined;
    }
    return nameNode.text;
}

function getRangeForName(vscode, sourceFile, nameNode) {
    if (!vscode || !nameNode) {
        return undefined;
    }

    const start = sourceFile.getLineAndCharacterOfPosition(nameNode.getStart(sourceFile));
    const end = sourceFile.getLineAndCharacterOfPosition(nameNode.getEnd());
    return new vscode.Range(
        start.line,
        start.character,
        end.line,
        end.character
    );
}

function findOakComponentObjectLiteral(sourceFile) {
    let result;

    function visit(node) {
        if (
            ts.isCallExpression(node) &&
            ts.isIdentifier(node.expression) &&
            node.expression.text === 'OakComponent' &&
            node.arguments.length > 0 &&
            ts.isObjectLiteralExpression(node.arguments[0])
        ) {
            result = node.arguments[0];
            return;
        }
        ts.forEachChild(node, visit);
    }

    visit(sourceFile);
    return result;
}

function collectObjectMemberNames(objectLiteral) {
    const names = [];
    objectLiteral.properties.forEach((property) => {
        if (
            ts.isPropertyAssignment(property) ||
            ts.isShorthandPropertyAssignment(property) ||
            ts.isMethodDeclaration(property)
        ) {
            const name = getPropertyNameText(property.name);
            if (name) {
                names.push(name);
            }
        }
    });
    return names;
}

function collectObjectMembersWithRanges(vscode, sourceFile, objectLiteral) {
    const members = [];
    objectLiteral.properties.forEach((property) => {
        if (
            ts.isPropertyAssignment(property) ||
            ts.isShorthandPropertyAssignment(property) ||
            ts.isMethodDeclaration(property)
        ) {
            const name = getPropertyNameText(property.name);
            if (name) {
                members.push({
                    name,
                    type: ts.isMethodDeclaration(property)
                        ? 'function'
                        : undefined,
                    range: getRangeForName(vscode, sourceFile, property.name),
                });
            }
        }
    });
    return members;
}

function collectReturnedObjectKeys(vscode, sourceFile, functionLike) {
    const keys = [];

    function visit(node) {
        if (
            ts.isReturnStatement(node) &&
            node.expression &&
            ts.isObjectLiteralExpression(node.expression)
        ) {
            collectObjectMembersWithRanges(vscode, sourceFile, node.expression).forEach((entry) => {
                keys.push(entry);
            });
        }
        ts.forEachChild(node, visit);
    }

    if (functionLike.body) {
        visit(functionLike.body);
    }

    return keys;
}

function analyzeOakComponentSource(sourceText, options: any = {}) {
    const sourceFile = ts.createSourceFile(
        options.filePath || 'index.ts',
        sourceText,
        ts.ScriptTarget.Latest,
        true,
        ts.ScriptKind.TS
    );

    const objectLiteral = findOakComponentObjectLiteral(sourceFile);
    if (!objectLiteral) {
        return {
            propertyNames: [],
            dataFieldNames: [],
            methodNames: [],
            formDataKeys: [],
        };
    }

    const result = {
        propertyNames: [],
        dataFieldNames: [],
        methodNames: [],
        formDataKeys: [],
        propertyEntries: [],
        dataEntries: [],
        methodEntries: [],
        formDataEntries: [],
    };

    objectLiteral.properties.forEach((property) => {
        const topLevelName = getPropertyNameText(property.name);
        if (!topLevelName) {
            return;
        }

        if (
            topLevelName === 'properties' &&
            ts.isPropertyAssignment(property) &&
            ts.isObjectLiteralExpression(property.initializer)
        ) {
            result.propertyNames = collectObjectMemberNames(property.initializer);
            result.propertyEntries = collectObjectMembersWithRanges(
                options.vscode,
                sourceFile,
                property.initializer
            );
        }

        if (
            topLevelName === 'data' &&
            ts.isPropertyAssignment(property) &&
            ts.isObjectLiteralExpression(property.initializer)
        ) {
            result.dataFieldNames = collectObjectMemberNames(property.initializer);
            result.dataEntries = collectObjectMembersWithRanges(
                options.vscode,
                sourceFile,
                property.initializer
            );
        }

        if (
            topLevelName === 'methods' &&
            ts.isPropertyAssignment(property) &&
            ts.isObjectLiteralExpression(property.initializer)
        ) {
            result.methodNames = collectObjectMemberNames(property.initializer);
            result.methodEntries = collectObjectMembersWithRanges(
                options.vscode,
                sourceFile,
                property.initializer
            );
        }

        if (
            topLevelName === 'formData' &&
            (ts.isMethodDeclaration(property) || ts.isPropertyAssignment(property))
        ) {
            const functionLike = ts.isPropertyAssignment(property)
                ? property.initializer
                : property;
            if (
                ts.isFunctionExpression(functionLike) ||
                ts.isArrowFunction(functionLike) ||
                ts.isMethodDeclaration(functionLike)
            ) {
                result.formDataEntries = collectReturnedObjectKeys(
                    options.vscode,
                    sourceFile,
                    functionLike
                );
                result.formDataKeys = result.formDataEntries.map((entry) => entry.name);
            }
        }
    });

    return {
        propertyNames: Array.from(new Set(result.propertyNames)),
        dataFieldNames: Array.from(new Set(result.dataFieldNames)),
        methodNames: Array.from(new Set(result.methodNames)),
        formDataKeys: Array.from(new Set(result.formDataKeys)),
        propertyEntries: result.propertyEntries,
        dataEntries: result.dataEntries,
        methodEntries: result.methodEntries,
        formDataEntries: result.formDataEntries,
    };
}

module.exports = {
    analyzeOakComponentSource,
};

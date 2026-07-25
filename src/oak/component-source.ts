import * as ts from 'typescript';
import type * as vscodeTypes from 'vscode';
import type {
    ComponentAnalysis,
    ComponentEntry,
    VscodeApi,
} from '../types';

function isIdentifierLikeName(node: ts.Node | undefined): node is ts.Identifier | ts.StringLiteral {
    if (!node) {
        return false;
    }
    return ts.isIdentifier(node) || ts.isStringLiteral(node);
}

function getPropertyNameText(nameNode: ts.PropertyName | undefined): string | undefined {
    if (!nameNode || !isIdentifierLikeName(nameNode)) {
        return undefined;
    }
    return nameNode.text;
}

function getRangeForName(
    vscode: VscodeApi | undefined,
    sourceFile: ts.SourceFile,
    nameNode: ts.PropertyName
): vscodeTypes.Range | undefined {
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

function findOakComponentObjectLiteral(
    sourceFile: ts.SourceFile
): ts.ObjectLiteralExpression | undefined {
    let result: ts.ObjectLiteralExpression | undefined;

    function visit(node: ts.Node): void {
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

function isReusedOakComponentSource(sourceFile: ts.SourceFile): boolean {
    const hasDefaultImport = sourceFile.statements.some((statement) => (
        ts.isImportDeclaration(statement)
        && statement.importClause?.name?.text === 'OakComponent'
        && ts.isStringLiteral(statement.moduleSpecifier)
    ));
    const hasDefaultExport = sourceFile.statements.some((statement) => (
        ts.isExportAssignment(statement)
        && !statement.isExportEquals
        && ts.isIdentifier(statement.expression)
        && statement.expression.text === 'OakComponent'
    ));
    return hasDefaultImport && hasDefaultExport;
}

function collectObjectMemberNames(objectLiteral: ts.ObjectLiteralExpression): string[] {
    const names: string[] = [];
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

function collectObjectMembersWithRanges(
    vscode: VscodeApi | undefined,
    sourceFile: ts.SourceFile,
    objectLiteral: ts.ObjectLiteralExpression
): ComponentEntry[] {
    const members: ComponentEntry[] = [];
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

function collectReturnedObjectKeys(
    vscode: VscodeApi | undefined,
    sourceFile: ts.SourceFile,
    functionLike: ts.FunctionLikeDeclaration
): ComponentEntry[] {
    const keys: ComponentEntry[] = [];

    function visit(node: ts.Node): void {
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

function analyzeOakComponentSource(
    sourceText: string,
    options: { filePath?: string; vscode?: VscodeApi } = {}
): ComponentAnalysis {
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
            propertyEntries: [],
            dataEntries: [],
            methodEntries: [],
            formDataEntries: [],
            source: isReusedOakComponentSource(sourceFile)
                ? 'component-reuse'
                : undefined,
        };
    }

    const result = {
        propertyNames: [] as string[],
        dataFieldNames: [] as string[],
        methodNames: [] as string[],
        formDataKeys: [] as string[],
        propertyEntries: [] as ComponentEntry[],
        dataEntries: [] as ComponentEntry[],
        methodEntries: [] as ComponentEntry[],
        formDataEntries: [] as ComponentEntry[],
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

export {
    analyzeOakComponentSource,
};

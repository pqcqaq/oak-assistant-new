import type * as ts from 'typescript';
import type * as native from 'typescript-native-api/dist/ast';

export type Node = ts.Node | native.Node;
export type SourceFile = ts.SourceFile | native.SourceFile;
export type Declaration = ts.Declaration | native.Declaration;
export type Expression = ts.Expression | native.Expression;
export type ExpressionWithTypeArguments = ts.ExpressionWithTypeArguments | native.ExpressionWithTypeArguments;
export type InterfaceDeclaration = ts.InterfaceDeclaration | native.InterfaceDeclaration;
export type ObjectLiteralExpression = ts.ObjectLiteralExpression | native.ObjectLiteralExpression;
export type PropertyAssignment = ts.PropertyAssignment | native.PropertyAssignment;
export type TypeAliasDeclaration = ts.TypeAliasDeclaration | native.TypeAliasDeclaration;
export type TypeNode = ts.TypeNode | native.TypeNode;
export type VariableDeclaration = ts.VariableDeclaration | native.VariableDeclaration;
export type StringLiteralLike = ts.StringLiteralLike | native.StringLiteralLikeNode;
export type DiagnosticCategory = number;
export interface DiagnosticWithLocation {
    category: number; code: number; file: SourceFile; start: number; length: number; messageText: string; source?: string;
}
export interface EntityBindings { declaration(node: Node, followAlias: boolean): Declaration | undefined; }
type GuardTarget<F> = F extends (node: infer N) => boolean ? F extends (node: N) => node is (infer T extends N) ? T : never : never;
export interface EntitySyntax {
    isPropertyAssignment(node: Node): node is GuardTarget<typeof ts.isPropertyAssignment> | GuardTarget<typeof native.isPropertyAssignment>;
    isStringLiteral(node: Node): node is GuardTarget<typeof ts.isStringLiteral> | GuardTarget<typeof native.isStringLiteral>;
    isNoSubstitutionTemplateLiteral(node: Node): node is GuardTarget<typeof ts.isNoSubstitutionTemplateLiteral> | GuardTarget<typeof native.isNoSubstitutionTemplateLiteral>;
    isVariableStatement(node: Node): node is GuardTarget<typeof ts.isVariableStatement> | GuardTarget<typeof native.isVariableStatement>;
    isTypeReferenceNode(node: Node): node is GuardTarget<typeof ts.isTypeReferenceNode> | GuardTarget<typeof native.isTypeReferenceNode>;
    isObjectLiteralExpression(node: Node): node is GuardTarget<typeof ts.isObjectLiteralExpression> | GuardTarget<typeof native.isObjectLiteralExpression>;
    isLiteralTypeNode(node: Node): node is GuardTarget<typeof ts.isLiteralTypeNode> | GuardTarget<typeof native.isLiteralTypeNode>;
    isUnionTypeNode(node: Node): node is GuardTarget<typeof ts.isUnionTypeNode> | GuardTarget<typeof native.isUnionTypeNode>;
    isParenthesizedTypeNode(node: Node): node is GuardTarget<typeof ts.isParenthesizedTypeNode> | GuardTarget<typeof native.isParenthesizedTypeNode>;
    isTypeAliasDeclaration(node: Node): node is GuardTarget<typeof ts.isTypeAliasDeclaration> | GuardTarget<typeof native.isTypeAliasDeclaration>;
    isInterfaceDeclaration(node: Node): node is GuardTarget<typeof ts.isInterfaceDeclaration> | GuardTarget<typeof native.isInterfaceDeclaration>;
    isIdentifier(node: Node): node is GuardTarget<typeof ts.isIdentifier> | GuardTarget<typeof native.isIdentifier>;
    isImportSpecifier(node: Node): node is GuardTarget<typeof ts.isImportSpecifier> | GuardTarget<typeof native.isImportSpecifier>;
    isPropertySignature(node: Node): node is GuardTarget<typeof ts.isPropertySignature> | GuardTarget<typeof native.isPropertySignatureDeclaration>;
    isArrayTypeNode(node: Node): node is GuardTarget<typeof ts.isArrayTypeNode> | GuardTarget<typeof native.isArrayTypeNode>;
    isNumericLiteral(node: Node): node is GuardTarget<typeof ts.isNumericLiteral> | GuardTarget<typeof native.isNumericLiteral>;
    isArrayLiteralExpression(node: Node): node is GuardTarget<typeof ts.isArrayLiteralExpression> | GuardTarget<typeof native.isArrayLiteralExpression>;
    isExpression(node: Node): node is GuardTarget<typeof ts.isExpression> | GuardTarget<typeof native.isExpression>;
    isImportDeclaration(node: Node): node is GuardTarget<typeof ts.isImportDeclaration> | GuardTarget<typeof native.isImportDeclaration>;
    isNamedImports(node: Node): node is GuardTarget<typeof ts.isNamedImports> | GuardTarget<typeof native.isNamedImports>;
    DiagnosticCategory: { Error: number; Warning: number };
    SyntaxKind: Pick<typeof ts.SyntaxKind, 'TrueKeyword' | 'FalseKeyword'> | Pick<typeof native.SyntaxKind, 'TrueKeyword' | 'FalseKeyword'>;
}

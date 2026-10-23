import * as path from 'node:path';
import type { Project, Symbol } from 'typescript-native-api/dist/api/async/api';
import type { Node, Declaration, SourceFile } from 'typescript-native-api/dist/ast';
import type { OakNativeTypeScriptModules } from '@xuchangzju/oak-cli/lib/vscode/renderTypeScript/nativeContract';
import { analyzeEntitySources, getEntityProjectRoot } from './entityRules';
import type { EntityBindings, EntitySyntax } from './entitySyntax';

/** Resolve the small semantic input up front; both checkers then run identical schema rules. */
export async function analyzeNativeEntityProject(
    { ast, compiler }: OakNativeTypeScriptModules,
    project: Project,
    root: string,
) {
    const fileNames = await project.program.getSourceFileNames();
    const names = fileNames.filter(file => getEntityProjectRoot(file)?.toLowerCase() === path.normalize(root).toLowerCase());
    const sourceFiles = (await Promise.all(names.map(file => project.program.getSourceFile(file)))).filter((file): file is SourceFile => file !== undefined);
    const bindings = new Map<Node, { direct?: Declaration; target?: Declaration }>();
    const pending: Node[] = [...sourceFiles];
    const visited = new Set<Node>();
    const symbols = new Map<Symbol, Promise<{ direct?: Declaration; target?: Declaration }>>();
    for (let index = 0; index < pending.length; index++) {
        const current = pending[index];
        const queries: Node[] = [];
        const visit = (node: Node) => {
            if (visited.has(node)) return;
            visited.add(node);
            if (ast.isTypeReferenceNode(node)) queries.push(node.typeName);
            else if (ast.isExpressionWithTypeArguments(node)) queries.push(node.expression);
            else if (ast.isImportSpecifier(node)) queries.push(node.name);
            node.forEachChild(visit);
        };
        visit(current);
        if (!queries.length) continue;
        const found = await project.checker.getSymbolAtLocation(queries);
        await Promise.all(found.map(async (symbol, index) => {
            if (!symbol) return;
            let resolution = symbols.get(symbol);
            if (!resolution) {
                resolution = (async () => {
                    const direct = await symbol.declarations[0]?.resolve();
                    const targetSymbol = symbol.flags & compiler.SymbolFlags.Alias ? await project.checker.getAliasedSymbol(symbol) : symbol;
                    const target = await targetSymbol.declarations[0]?.resolve();
                    if (target && ast.isTypeAliasDeclaration(target)) pending.push(target);
                    if (target && ast.isInterfaceDeclaration(target) && target.name.text === 'Schema') pending.push(target.getSourceFile());
                    return { direct, target };
                })();
                symbols.set(symbol, resolution);
            }
            bindings.set(queries[index], await resolution);
        }));
    }
    const syntax: EntitySyntax = { ...ast, DiagnosticCategory: compiler.DiagnosticCategory, isPropertySignature: ast.isPropertySignatureDeclaration };
    const resolved: EntityBindings = { declaration(node, followAlias) {
        const binding = bindings.get(node as Node);
        return followAlias ? binding?.target : binding?.direct;
    } };
    return analyzeEntitySources(syntax, resolved, sourceFiles, root);
}

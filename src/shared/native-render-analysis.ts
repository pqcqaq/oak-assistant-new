import * as path from 'node:path';
import type { API, Project, Snapshot } from 'typescript-native-api/dist/api/async/api';
import type { SourceFile } from 'typescript-native-api/dist/ast';
import type { OakNativeI18n } from '@xuchangzju/oak-cli/lib/vscode/renderTypeScript/nativeI18n';
import type { OakNativeTypeScriptModules } from '@xuchangzju/oak-cli/lib/vscode/renderTypeScript/nativeContract';
import type { OakNativeVirtualRender } from '@xuchangzju/oak-cli/lib/vscode/renderTypeScript/nativeRender';
import type { OakRenderContract } from '@xuchangzju/oak-cli/lib/vscode/renderTypeScript/renderContract';
import type { TemplateRequestArguments } from '../providers/typescript';
import type { TypeScriptResponse, TypeScriptDefinition } from '../types';
import { findNearestProjectRoot } from '../support/debug-artifacts';
import { normalizePathKey } from '../support/paths';

export interface NativeRenderRuntime {
    contract: typeof import('@xuchangzju/oak-cli/lib/vscode/renderTypeScript/nativeContract');
    render: typeof import('@xuchangzju/oak-cli/lib/vscode/renderTypeScript/nativeRender');
    style: typeof import('@xuchangzju/oak-cli/lib/vscode/renderTypeScript/lessModule');
    reuse: typeof import('@xuchangzju/oak-cli/lib/vscode/componentReuse/native');
    reuseMapping: typeof import('@xuchangzju/oak-cli/lib/vscode/componentReuse/compilerPlugin');
    sourceMap: typeof import('@xuchangzju/oak-cli/lib/vscode/renderTypeScript/sourceMap');
    filesystem: typeof import('typescript-native-api/dist/api/fs');
}

export interface NativeRenderInput {
    /** The source render and sibling index files, including unsaved contents in `readFile`. */
    indexFileName: string;
    renderFileName: string;
    readFile(fileName: string): string | undefined;
}

export interface NativePreparedRender {
    project: Project;
    source: SourceFile;
    render: OakNativeVirtualRender;
    snapshot: Snapshot;
    base: Snapshot;
    api: API<true>;
    projectRoot: string;
}

/**
 * Resolves the component contract and maps reused members to their source declarations.
 */
export async function createNativeComponentContract(
    modules: OakNativeTypeScriptModules,
    runtime: Pick<NativeRenderRuntime, 'contract' | 'reuse' | 'reuseMapping' | 'sourceMap' | 'filesystem'>,
    base: Snapshot,
    project: Project,
    api: API<true>,
    input: NativeRenderInput,
    template = false,
): Promise<OakRenderContract | undefined> {
    const expansion = await runtime.reuse.expandOakNativeComponent(
        modules,
        api,
        base,
        project,
        input.indexFileName,
        input.readFile,
    );
    if (!expansion) return runtime.contract.createOakNativeRenderContract(
        modules, project, input.indexFileName, input.renderFileName, template, api,
    );
    const contractSnapshot = await base.update({
        openFiles: [input.indexFileName],
        ensurePrograms: true,
        fileSystem: runtime.filesystem.createFileSystemLayer([[input.indexFileName, expansion.code]]),
    });
    try {
        const expandedProject = await contractSnapshot.getDefaultProjectForFile(input.indexFileName);
        if (!expandedProject) throw new Error(`TypeScript cannot analyze reused Oak component ${input.indexFileName}`);
        const contract = await runtime.contract.createOakNativeRenderContract(
            modules, expandedProject, input.indexFileName, input.renderFileName, template, api,
        );
        if (!contract) return undefined;
        const sourceMap = contract.sourceMap;
        return {
            ...contract,
            sourceIndexFileName: expansion.sourceFileName,
            componentReuse: expansion,
            sourceMap: new runtime.sourceMap.OakRenderGeneratedSourceMap(
                sourceMap.getMappings().map(mapping => {
                    const original = runtime.reuseMapping.mapOakComponentReuseRange(expansion, mapping.sourceStart, mapping.sourceLength);
                    return { ...mapping, sourceStart: original.start, sourceLength: original.length };
                }),
                runtime.reuseMapping.mapOakComponentReuseRange(expansion, sourceMap.defaultSourceStart, 1).start,
            ),
        };
    } finally {
        await contractSnapshot.dispose();
    }
}

export async function prepareNativeRender(
    modules: OakNativeTypeScriptModules,
    runtime: NativeRenderRuntime,
    base: Snapshot,
    project: Project,
    api: API<true>,
    input: NativeRenderInput,
): Promise<NativePreparedRender | undefined> {
    const { ast } = modules;
    const contract = await createNativeComponentContract(modules, runtime, base, project, api, input);
    if (!contract) return undefined;
    const source = await project.program.getSourceFile(input.renderFileName);
    if (!source) return undefined;
    const imports = source.statements.flatMap(statement => {
        if (!ast.isImportDeclaration(statement) || !statement.importClause?.name || !ast.isStringLiteral(statement.moduleSpecifier)) return [];
        return [{
            moduleSpecifier: statement.moduleSpecifier.text,
            importName: statement.importClause.name.text,
            importSourceStart: statement.moduleSpecifier.getStart(source) + 1,
            importSourceEnd: statement.moduleSpecifier.end - 1,
        }];
    });
    const aliases = runtime.style.createAliasMapFromCompilerOptions(
        project.parsedCommandLine.options,
        project.configFileName || path.join(project.currentDirectory, 'tsconfig.json'),
    );
    const styles = runtime.style.createOakStyleModulesFromImports(
        source.fileName,
        imports,
        aliases,
        project.configFileName ? [project.configFileName] : [],
    );
    const virtual = runtime.render.createOakNativeVirtualRender(modules, source, contract, styles);
    if (!virtual) return undefined;
    const derived = await base.update({
        openFiles: [input.renderFileName],
        ensurePrograms: true,
        fileSystem: runtime.filesystem.createFileSystemLayer([
            [virtual.fileName, virtual.code],
            [contract.fileName, contract.code],
            ...styles.map(style => [style.fileName, style.code] as const),
        ]),
    });
    const injectedProject = await derived.getDefaultProjectForFile(input.renderFileName);
    const injectedSource = await injectedProject?.program.getSourceFile(input.renderFileName);
    if (!injectedProject || !injectedSource) {
        await derived.dispose();
        throw new Error('TypeScript did not include the opened Oak render in its derived project.');
    }
    return {
        base,
        snapshot: derived,
        project: injectedProject,
        source: injectedSource,
        render: virtual,
        api,
        projectRoot: findNearestProjectRoot(input.indexFileName),
    };
}

export interface NativeTemplateRuntime extends NativeRenderRuntime {
    template: typeof import('@xuchangzju/oak-cli/lib/vscode/wechatMpTypeScript/nativeVirtualTsx');
    i18n: OakNativeI18n;
}

export interface PreparedTemplate {
    base: Snapshot;
    snapshot: Snapshot;
    project: Project;
    source: SourceFile;
    contract?: OakRenderContract;
    input: string;
    contextName?: string;
}

async function prepareNativeTemplate(
    modules: OakNativeTypeScriptModules,
    runtime: NativeTemplateRuntime,
    base: Snapshot,
    api: API<true>,
    args: TemplateRequestArguments,
    readFile: (fileName: string) => string | undefined,
): Promise<PreparedTemplate | undefined> {
    const original = await base.getDefaultProjectForFile(args.scriptFileName);
    if (!original) return;
    const contract = await createNativeComponentContract(modules, runtime, base, original, api, {
        indexFileName: args.scriptFileName,
        renderFileName: path.join(path.dirname(args.scriptFileName), 'web.tsx'),
        readFile,
    }, true);
    const moduleName = contract && './' + path.basename(contract.fileName, '.ts');
    const code = args.virtualCode + `\ntype ${args.sourceContextTypeName} = ${contract ? `import(${JSON.stringify(moduleName)}).OakTemplateContext` : args.fallbackContextTypeName};\n`;
    // A new virtual root can land in TS7's inferred project even next to index.ts.
    // Import it only in this snapshot to inherit the component's paths and globals.
    const script = await original.program.getSourceFile(args.scriptFileName);
    if (!script) return;
    const virtualSnapshot = await base.update({
        openFiles: [args.scriptFileName],
        ensurePrograms: true,
        fileSystem: runtime.filesystem.createFileSystemLayer([
            [args.virtualFileName, code],
            [args.scriptFileName, `${script.text}\nimport "./${path.basename(args.virtualFileName, '.tsx')}";\n`],
            ...(contract ? [[contract.fileName, contract.code] as const] : []),
        ]),
    });
    try {
        const project = virtualSnapshot.getProject(original.id);
        const source = await project?.program.getSourceFile(args.virtualFileName);
        if (!project || !source) throw new Error('TypeScript did not include the Oak virtual template in its project.');
        return { base, snapshot: virtualSnapshot, project, source, contract, input: args.virtualCode, contextName: args.sourceContextTypeName };
    } catch (error) {
        await virtualSnapshot.dispose();
        throw error;
    }
}

/** Both editors query the same typed TSX snapshot until its source changes. */
export async function analyzeNativeTemplateRequest(
    modules: OakNativeTypeScriptModules,
    runtime: NativeTemplateRuntime,
    base: Snapshot,
    api: API<true>,
    args: TemplateRequestArguments,
    templates: Map<string, PreparedTemplate>,
    readFile: (fileName: string) => string | undefined,
): Promise<TypeScriptResponse> {
    let prepared = templates.get(args.virtualFileName);
    if (prepared && (prepared.base !== base || prepared.input !== args.virtualCode || prepared.contextName !== args.sourceContextTypeName)) {
        templates.delete(args.virtualFileName);
        await prepared.snapshot.dispose();
        prepared = undefined;
    }
    if (!prepared) {
        prepared = await prepareNativeTemplate(modules, runtime, base, api, args, readFile);
        if (!prepared) return {};
        templates.set(args.virtualFileName, prepared);
    }
    const { project, source, contract } = prepared;
    const options = {
        source,
        checker: project.checker,
        projectRoot: args.projectRootPath,
        localDirectory: path.join(path.dirname(args.scriptFileName), 'locales'),
        receiver: 'template' as const,
    };
    const { ast, compiler } = modules;
    if (args.kind === 'diagnostics') {
        const diagnostics = [
            ...await project.program.getSyntacticDiagnostics(source.fileName),
            ...await project.program.getSemanticDiagnostics(source.fileName),
        ].map(entry => ({ start: entry.pos, length: entry.end - entry.pos, code: entry.code, category: entry.category, message: entry.text }));
        diagnostics.push(...(await runtime.i18n.getDiagnostics(options)).map(entry => ({ ...entry, category: 0 })));
        return { body: { diagnostics, virtualCode: args.includeVirtualCode ? source.text : undefined } };
    }
    const offset = args.position ?? 0;
    if (args.kind === 'completion') {
        const translation = runtime.i18n.getCompletions(options, offset);
        if (translation) return { body: { entries: translation.keys.map((name: string) => ({ name, kind: 'const', replacementSpan: { start: translation.start, length: translation.end - translation.start } })) } };
        const completion = await project.languageService.getCompletionsAtPosition(source.fileName, offset, { includeSymbol: true });
        return { body: { entries: completion?.entries.map(entry => ({ name: entry.name, kind: 'property', sortText: entry.sortText, insertText: entry.insertText })) } };
    }
    const translation = await runtime.i18n.getHover(api, options, offset);
    if (translation?.definitions.length) return { body: args.kind === 'definition' ? { definitions: [...translation.definitions] } : { textSpan: { start: translation.start, length: translation.end - translation.start }, i18nDefinitions: [...translation.definitions] } };
    const node = ast.getTokenAtPosition(source, offset);
    if (args.kind === 'completionDetails') {
        const completion = await project.languageService.getCompletionsAtPosition(source.fileName, offset, { includeSymbol: true });
        const entry = completion?.entries.find(entry => entry.name === args.entryName);
        if (!entry) return {};
        const text = entry.symbol ? await project.checker.typeToString(await project.checker.getTypeOfSymbol(entry.symbol), node, compiler.TypeFormatFlags.NoTruncation) : entry.detail || entry.name;
        return { body: { displayParts: [{ text }], documentation: entry.symbol ? [{ text: await entry.symbol.getDocumentationComment(project.checker) }] : [] } };
    }
    const attribute = ast.isJsxAttribute(node.parent) && node.parent.name === node ? node.parent : undefined;
    const attributes = attribute && ast.isJsxAttributes(attribute.parent) ? attribute.parent : undefined;
    const props = attributes && await project.checker.getContextualType(attributes);
    const property = props && await project.checker.getPropertyOfType(props, node.getText(source));
    if (args.kind === 'hover') {
        const type = property ? await project.checker.getTypeOfSymbolAtLocation(property, node) : await project.checker.getTypeAtLocation(node);
        const display = await project.checker.typeToString(type, node, compiler.TypeFormatFlags.NoTruncation);
        const text = attribute ? `${node.getText(source)}: ${display}` : display;
        return { body: { displayParts: [{ text }], textSpan: { start: node.getStart(source), length: node.getWidth(source) } } };
    }
    let symbol = attribute ? property : await project.checker.getSymbolAtLocation(node);
    if (symbol && symbol.flags & compiler.SymbolFlags.Alias) symbol = await project.checker.getAliasedSymbol(symbol);
    const definitions: TypeScriptDefinition[] = [];
    for (const handle of symbol?.declarations || []) {
        const declaration = await handle.resolve();
        if (!declaration) continue;
        const fileName = declaration.getSourceFile().fileName;
        const name = ast.getNameOfDeclaration(declaration) || declaration;
        const start = name.getStart();
        const length = name.end - start;
        if (contract && normalizePathKey(fileName) === normalizePathKey(contract.fileName)) {
            const mapped = contract.sourceMap.toSourceRange(start, length);
            // Generated inline union branches have no source declaration.
            if (mapped.start === contract.sourceMap.defaultSourceStart) continue;
            definitions.push({ fileName: contract.sourceIndexFileName, textSpan: { start: mapped.start, length: mapped.end - mapped.start } });
        } else {
            definitions.push({ fileName, textSpan: { start, length } });
        }
    }
    return { body: { definitions } };
}

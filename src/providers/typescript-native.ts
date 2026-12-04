import * as fs from 'node:fs';
import * as path from 'node:path';
import { createRequire } from 'node:module';
import * as vscode from 'vscode';
import type { ExtensionAPI, TypeScriptSDK } from 'typescript-native-api/dist/vscode/extensionApi';
import type { API, Project, Snapshot } from 'typescript-native-api/dist/api/async/api';
import type { SourceFile, Node } from 'typescript-native-api/dist/ast';
import type { OakNativeTypeScriptModules } from '@xuchangzju/oak-cli/lib/vscode/renderTypeScript/nativeContract';
import type { OakNativeVirtualRender } from '@xuchangzju/oak-cli/lib/vscode/renderTypeScript/nativeRender';
import type { OakNativeI18n } from '@xuchangzju/oak-cli/lib/vscode/renderTypeScript/nativeI18n';
import { findNearestProjectRoot } from '../support/debug-artifacts';
import { requireOakCliExport } from '../../oak-cli-resolver';
import { NativeTypeScriptSession, supportsNativeTypeScriptSDK } from '../support/native-typescript-session';
import { t } from '../i18n';
import type { TemplateRequestArguments } from './typescript';
import type { TypeScriptResponse, VirtualTemplate, TypeScriptDefinition } from '../types';
import type { CreateOakVirtualTsxOptions } from '@xuchangzju/oak-cli/lib/vscode/wechatMpTypeScript/virtualTsxCore';
import type { OakRenderContract } from '@xuchangzju/oak-cli/lib/vscode/renderTypeScript/renderContract';

const contractRuntime = requireOakCliExport<typeof import('@xuchangzju/oak-cli/lib/vscode/renderTypeScript/nativeContract')>('render-types/runtime/nativeContract');
const renderRuntime = requireOakCliExport<typeof import('@xuchangzju/oak-cli/lib/vscode/renderTypeScript/nativeRender')>('render-types/runtime/nativeRender');
const i18nRuntime = requireOakCliExport<typeof import('@xuchangzju/oak-cli/lib/vscode/renderTypeScript/nativeI18n')>('render-types/runtime/nativeI18n');
const styleRuntime = requireOakCliExport<typeof import('@xuchangzju/oak-cli/lib/vscode/renderTypeScript/lessModule')>('render-types/runtime/lessModule');
const debugRuntime = requireOakCliExport<typeof import('@xuchangzju/oak-cli/lib/vscode/renderTypeScript/debugArtifacts')>('render-types/runtime/debugArtifacts');
const templateRuntime = requireOakCliExport<typeof import('@xuchangzju/oak-cli/lib/vscode/wechatMpTypeScript/nativeVirtualTsx')>('mini-program/runtime/nativeVirtualTsx');
const localeRuntime = requireOakCliExport<typeof import('@xuchangzju/oak-cli/lib/vscode/renderTypeScript/renderI18nLocale')>('render-types/runtime/renderI18nLocale');
const reuseRuntime = requireOakCliExport<typeof import('@xuchangzju/oak-cli/lib/vscode/componentReuse/native')>('component-reuse/runtime/native');
const reuseMappingRuntime = requireOakCliExport<typeof import('@xuchangzju/oak-cli/lib/vscode/componentReuse/compilerPlugin')>('component-reuse/runtime/compilerPlugin');
const mapRuntime = requireOakCliExport<typeof import('@xuchangzju/oak-cli/lib/vscode/renderTypeScript/sourceMap')>('render-types/runtime/sourceMap');
// The shared rules ship in the tsserver-plugin package, not the excluded dist/typescript-plugin tree.
const pluginRequire = createRequire(createRequire(__filename).resolve('oak-wechat-mp-typescript-plugin'));
const { analyzeNativeEntityProject } = pluginRequire('./nativeEntityDiagnostics') as typeof import('../../typescript-plugin/nativeEntityDiagnostics');
const { getEntityProjectRoot } = pluginRequire('./entityRules') as typeof import('../../typescript-plugin/entityRules');
const { initializeI18n: initializeEntityI18n } = pluginRequire('./i18n') as typeof import('../../typescript-plugin/i18n');
const selector: vscode.DocumentSelector = [{ scheme: 'file', language: 'typescriptreact' }];
const renderName = /^(?:web(?:\.(?:pc|mobile))?|render\.(?:native|ios|android|desktop|windows|macos|linux))\.tsx$/iu;

interface PreparedRender {
    base: Snapshot;
    snapshot: Snapshot;
    project: Project;
    source: SourceFile;
    render: OakNativeVirtualRender;
    api: API<true>;
    i18n: OakNativeI18n;
    projectRoot: string;
}

interface NativeConnection {
    session: NativeTypeScriptSession;
    modules: OakNativeTypeScriptModules;
    filesystem: typeof import('typescript-native-api/dist/api/fs');
    i18n: OakNativeI18n;
}

interface PreparedTemplate {
    base: Snapshot;
    snapshot: Snapshot;
    project: Project;
    source: SourceFile;
    contract?: OakRenderContract;
    input: string;
    contextName?: string;
}

/** Providers use the editor's API connection; no compiler process is spawned here. */
export class OakNativeTypeScriptService implements vscode.Disposable {
    private readonly subscriptions: vscode.Disposable[] = [];
    private readonly diagnostics = vscode.languages.createDiagnosticCollection('oak-native-typescript');
    private readonly timers = new Map<string, ReturnType<typeof setTimeout>>();
    private connection?: Promise<NativeConnection | undefined>;
    private readonly prepared = new Map<string, PreparedRender>();
    private readonly templates = new Map<string, PreparedTemplate>();
    private readonly completionRequests = new WeakMap<vscode.CompletionItem, { document: vscode.TextDocument; position: vscode.Position; version: number; name: string }>();
    private readonly entityAnalyses = new WeakMap<Project, Map<string, ReturnType<typeof analyzeNativeEntityProject>>>();
    private generation = 0;
    private disposed = false;

    constructor(api: ExtensionAPI, private readonly output: vscode.OutputChannel) {
        initializeEntityI18n(vscode.env.language);
        localeRuntime.configureOakRenderI18nLocale(vscode.env.language);
        this.subscriptions.push(api.onLanguageServerInitialized(sdk => this.initialize(sdk)));
        this.subscriptions.push(
            vscode.languages.registerHoverProvider({ scheme: 'file', language: 'typescript' }, { provideHover: (document, position, token) => this.componentTranslation(document, position, 'hover', token) }),
            vscode.languages.registerDefinitionProvider({ scheme: 'file', language: 'typescript' }, { provideDefinition: (document, position, token) => this.componentTranslation(document, position, 'definition', token) }),
            vscode.languages.registerCompletionItemProvider({ scheme: 'file', language: 'typescript' }, { provideCompletionItems: (document, position, token) => this.componentTranslation(document, position, 'completion', token) }, '"', "'"),
            vscode.languages.registerHoverProvider(selector, { provideHover: (document, position, token) => this.hover(document, position, token) }),
            vscode.languages.registerDefinitionProvider(selector, { provideDefinition: (document, position, token) => this.definition(document, position, token) }),
            vscode.languages.registerCompletionItemProvider(selector, {
                provideCompletionItems: (document, position, token) => this.completion(document, position, token),
                resolveCompletionItem: (item, token) => this.resolveCompletion(item, token),
            }, '.', '"', "'"),
            vscode.languages.registerSignatureHelpProvider(selector, {
                provideSignatureHelp: (document, position, token) => this.signature(document, position, token),
            }, '(', ','),
            vscode.workspace.onDidChangeTextDocument(event => {
                if (event.contentChanges.length) this.invalidate();
            }),
            vscode.workspace.onDidOpenTextDocument(document => this.schedule(document)),
            vscode.workspace.onDidCloseTextDocument(document => {
                const key = document.uri.toString();
                clearTimeout(this.timers.get(key));
                this.timers.delete(key);
                this.diagnostics.delete(document.uri);
                this.invalidate();
            }),
        );
        const watcher = vscode.workspace.createFileSystemWatcher('**/*.{ts,tsx,json,less,scss}');
        const changed = (uri: vscode.Uri) => {
            if (!/[\\/]node_modules[\\/]\.cache[\\/]/u.test(uri.fsPath)) this.invalidate();
        };
        this.subscriptions.push(watcher, watcher.onDidCreate(changed), watcher.onDidChange(changed), watcher.onDidDelete(changed));
        // Do not combine native results calculated from untyped source with the injected snapshot.
        for (const method of ['textDocument/hover', 'textDocument/definition', 'textDocument/signatureHelp', 'textDocument/completion'] as const) {
            this.subscriptions.push(api.registerLspMiddleware(method, async (result, context) => {
                const document = vscode.workspace.textDocuments.find(doc => doc.uri.toString() === context.params.textDocument.uri);
                return document && await this.analyze(document, async () => true) ? null : result;
            }));
        }
        this.subscriptions.push(api.registerLspMiddleware('textDocument/diagnostic', async (result, context) => {
            const document = vscode.workspace.textDocuments.find(doc => doc.uri.toString() === context.params.textDocument.uri);
            return document && await this.analyze(document, async () => true)
                ? { kind: 'full', items: [] } : result;
        }));
    }

    private initialize(sdk: TypeScriptSDK): void {
        const previous = this.connection;
        const generation = ++this.generation;
        this.diagnostics.clear();
        this.connection = (async () => {
            const old = await previous?.catch(error => { this.report(error); return undefined; });
            try {
                await old?.session.close(() => this.clearPrepared());
            } catch (error) {
                // Restart closes the old pipe before this event. Cleanup failure must not prevent reconnecting.
                this.report(error);
            } finally {
                this.prepared.clear();
                this.templates.clear();
            }
            if (this.disposed || generation !== this.generation) return undefined;
            if (!supportsNativeTypeScriptSDK(sdk) || !sdk.packageJsonPath) {
                void vscode.window.showWarningMessage(t('warning.typescriptNativeUpgrade', { version: sdk.version }));
                return undefined;
            }
            const [session, ast, compiler, filesystem] = await Promise.all([
                NativeTypeScriptSession.connect(sdk), sdk.importModule('typescript/ast'),
                sdk.importModule('typescript/async'), sdk.importModule('typescript/fs'),
            ]);
            if (this.disposed || generation !== this.generation) {
                await session.close();
                return undefined;
            }
            return { session, modules: { ast, compiler }, filesystem, i18n: new i18nRuntime.OakNativeI18n({ ast, compiler }) };
        })();
        void this.connection.then(() => {
            for (const document of vscode.workspace.textDocuments) this.schedule(document);
        }, error => this.report(error));
    }

    private invalidate(): void {
        void this.connection?.then(connection => connection?.session.invalidate(), error => this.report(error));
        for (const document of vscode.workspace.textDocuments) this.schedule(document);
    }

    private report(error: unknown): void {
        this.output.appendLine(`[typescript-native] ${error instanceof Error ? error.stack || error.message : String(error)}`);
    }

    private async clearPrepared(): Promise<void> {
        for (const prepared of this.prepared.values()) await prepared.snapshot.dispose();
        for (const template of this.templates.values()) await template.snapshot.dispose();
        this.prepared.clear();
        this.templates.clear();
    }

    private snapshotInput(additional: readonly string[]) {
        const documents = vscode.workspace.textDocuments.filter(document => document.uri.scheme === 'file');
        return {
            openFiles: [...new Set([...documents.filter(document => /\.[cm]?[jt]sx?$/iu.test(document.uri.fsPath)).map(document => document.uri.fsPath), ...additional])].sort(),
            entries: documents.filter(document => document.isDirty).map(document => [document.uri.fsPath, document.getText()] as const),
        };
    }

    private async analyzeSource<T>(document: vscode.TextDocument, action: (source: SourceFile, project: Project, connection: NativeConnection, api: API<true>) => Promise<T>, token?: vscode.CancellationToken): Promise<T | undefined> {
        const connection = await this.connection;
        if (!connection || this.disposed || token?.isCancellationRequested || document.uri.scheme !== 'file') return undefined;
        const entityRoot = getEntityProjectRoot(document.uri.fsPath);
        const entityFiles = entityRoot ? fs.readdirSync(path.join(entityRoot, 'src/entities')).filter(name => /(?<!\.d)\.tsx?$/iu.test(name))
            .map(name => path.join(entityRoot, 'src/entities', name)) : [];
        const { openFiles, entries } = this.snapshotInput([document.uri.fsPath, ...entityFiles]);
        const version = document.version;
        const generation = this.generation;
        return connection.session.withSnapshot(openFiles, entries, async (snapshot, api) => {
            const project = await snapshot.getDefaultProjectForFile(document.uri.fsPath);
            const source = await project?.program.getSourceFile(document.uri.fsPath);
            if (token?.isCancellationRequested || document.isClosed || version !== document.version || generation !== this.generation) return undefined;
            const result = project && source ? await action(source, project, connection, api) : undefined;
            return document.isClosed || version !== document.version || generation !== this.generation ? undefined : result;
        }, token);
    }

    private componentTranslation(document: vscode.TextDocument, position: vscode.Position, kind: 'hover', token: vscode.CancellationToken): Promise<vscode.Hover | undefined>;
    private componentTranslation(document: vscode.TextDocument, position: vscode.Position, kind: 'definition', token: vscode.CancellationToken): Promise<vscode.Location[] | undefined>;
    private componentTranslation(document: vscode.TextDocument, position: vscode.Position, kind: 'completion', token: vscode.CancellationToken): Promise<vscode.CompletionItem[] | undefined>;
    private componentTranslation(document: vscode.TextDocument, position: vscode.Position, kind: 'hover' | 'definition' | 'completion', token: vscode.CancellationToken) {
        if (!/^index\.tsx?$/iu.test(path.basename(document.uri.fsPath))) return Promise.resolve(undefined);
        return this.analyzeSource(document, async (source, project, connection, api) => {
            const options = { source, checker: project.checker, projectRoot: findNearestProjectRoot(source.fileName), receiver: 'component' as const };
            if (kind === 'completion') {
                const completion = connection.i18n.getCompletions(options, document.offsetAt(position));
                return completion?.keys.map(key => {
                    const item = new vscode.CompletionItem(key, vscode.CompletionItemKind.Value);
                    item.range = new vscode.Range(document.positionAt(completion.start), document.positionAt(completion.end));
                    return item;
                });
            }
            const translation = await connection.i18n.getHover(api, options, document.offsetAt(position));
            if (!translation?.definitions.length) return undefined;
            const locations: vscode.Location[] = [];
            const markdown = new vscode.MarkdownString();
            for (const definition of translation.definitions) {
                const target = await vscode.workspace.openTextDocument(definition.fileName);
                const start = target.positionAt(definition.textSpan.start);
                locations.push(new vscode.Location(target.uri, new vscode.Range(start, target.positionAt(definition.textSpan.start + definition.textSpan.length))));
                markdown.appendMarkdown(`[${`${definition.locale}: ${definition.value}`.replace(/[\\\[\]]/gu, '\\$&')}](${target.uri.with({ fragment: `L${start.line + 1},${start.character + 1}` }).toString()})  \n`);
            }
            return kind === 'definition' ? locations : new vscode.Hover(markdown);
        }, token);
    }

    async createVirtual(options: CreateOakVirtualTsxOptions): Promise<VirtualTemplate> {
        const connection = await this.connection;
        if (!connection) throw new Error(t('warning.typescriptNativeUpgrade', { version: '7' }));
        const { openFiles, entries } = this.snapshotInput([options.scriptFileName]);
        return connection.session.withSnapshot(openFiles, entries, async (_snapshot, api) => {
            const virtual = await templateRuntime.createOakNativeVirtualTsx(connection.modules, api, options);
            return { ...virtual };
        });
    }

    private async createContract(connection: NativeConnection, base: Snapshot, api: API<true>, project: Project, index: string, render: string, template = false): Promise<OakRenderContract | undefined> {
        const readFile = (file: string) => {
            const document = vscode.workspace.textDocuments.find(document => path.resolve(document.uri.fsPath).toLowerCase() === path.resolve(file).toLowerCase());
            if (document) return document.getText();
            try { return fs.readFileSync(file, 'utf8'); }
            catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined; throw error; }
        };
        const expansion = await reuseRuntime.expandOakNativeComponent(connection.modules, api, base, project, index, readFile);
        if (!expansion) return contractRuntime.createOakNativeRenderContract(connection.modules, project, index, render, template, api);
        const snapshot = await base.update({ openFiles: [index], ensurePrograms: true,
            fileSystem: connection.filesystem.createFileSystemLayer([[index, expansion.code]]) });
        try {
            const expandedProject = await snapshot.getDefaultProjectForFile(index);
            if (!expandedProject) throw new Error(`TypeScript cannot analyze reused Oak component ${index}`);
            const contract = await contractRuntime.createOakNativeRenderContract(connection.modules, expandedProject, index, render, template, api);
            if (!contract) return undefined;
            const sourceMap = contract.sourceMap;
            return { ...contract, componentReuse: expansion, sourceIndexFileName: expansion.sourceFileName,
                sourceMap: new mapRuntime.OakRenderGeneratedSourceMap(sourceMap.getMappings().map(mapping => {
                    const original = reuseMappingRuntime.mapOakComponentReuseRange(expansion, mapping.sourceStart, mapping.sourceLength);
                    return { ...mapping, sourceStart: original.start, sourceLength: original.length };
                }), reuseMappingRuntime.mapOakComponentReuseRange(expansion, sourceMap.defaultSourceStart, 1).start),
            };
        } finally { await snapshot.dispose(); }
    }

    async templateRequest(_command: string, args: TemplateRequestArguments): Promise<TypeScriptResponse> {
        const connection = await this.connection;
        if (!connection) return {};
        const { openFiles, entries } = this.snapshotInput([args.scriptFileName]);
        return connection.session.withSnapshot(openFiles, entries, async (base, api) => {
            for (const [key, template] of this.templates) {
                if (template.base !== base || key === args.virtualFileName && (template.input !== args.virtualCode || template.contextName !== args.sourceContextTypeName)) {
                    await template.snapshot.dispose();
                    this.templates.delete(key);
                }
            }
            let prepared = this.templates.get(args.virtualFileName);
            if (!prepared) {
                const original = await base.getDefaultProjectForFile(args.scriptFileName);
                if (!original) return {};
                const contract = await this.createContract(connection, base, api, original, args.scriptFileName, path.join(path.dirname(args.scriptFileName), 'web.tsx'), true);
                const moduleName = contract && './' + path.basename(contract.fileName, '.ts');
                const code = args.virtualCode + `\ntype ${args.sourceContextTypeName} = ${contract ? `import(${JSON.stringify(moduleName)}).OakTemplateContext` : args.fallbackContextTypeName};\n`;
                const snapshot = await base.update({ openFiles: [args.scriptFileName, args.virtualFileName], ensurePrograms: true,
                    fileSystem: connection.filesystem.createFileSystemLayer([[args.virtualFileName, code], ...(contract ? [[contract.fileName, contract.code] as const] : [])]) });
                const project = await snapshot.getDefaultProjectForFile(args.virtualFileName);
                const source = await project?.program.getSourceFile(args.virtualFileName);
                if (!project || !source) {
                    await snapshot.dispose();
                    throw new Error('TypeScript did not include the Oak virtual template in its project.');
                }
                this.templates.set(args.virtualFileName, prepared = { base, snapshot, project, source, contract, input: args.virtualCode, contextName: args.sourceContextTypeName });
            }
            const { project, source, contract } = prepared;
            const options = { source, checker: project.checker, projectRoot: args.projectRootPath,
                localDirectory: path.join(path.dirname(args.scriptFileName), 'locales'), receiver: 'template' as const };
            const { ast, compiler } = connection.modules;
            if (args.kind === 'diagnostics') {
                const diagnostics = [...await project.program.getSyntacticDiagnostics(source.fileName), ...await project.program.getSemanticDiagnostics(source.fileName)]
                    .map(entry => ({ start: entry.pos, length: entry.end - entry.pos, code: entry.code, category: entry.category, message: entry.text }));
                diagnostics.push(...(await connection.i18n.getDiagnostics(options)).map(entry => ({ ...entry, category: 0 })));
                return { body: { diagnostics, virtualCode: args.includeVirtualCode ? source.text : undefined } };
            }
            const offset = args.position ?? 0;
            if (args.kind === 'completion') {
                const translation = connection.i18n.getCompletions(options, offset);
                if (translation) return { body: { entries: translation.keys.map(name => ({ name, kind: 'const', replacementSpan: { start: translation.start, length: translation.end - translation.start } })) } };
                const completion = await project.languageService.getCompletionsAtPosition(source.fileName, offset, { includeSymbol: true });
                return { body: { entries: completion?.entries.map(entry => ({ name: entry.name, kind: 'property', sortText: entry.sortText, insertText: entry.insertText })) } };
            }
            const translation = await connection.i18n.getHover(api, options, offset);
            if (translation?.definitions.length) return { body: args.kind === 'definition' ? { definitions: [...translation.definitions] }
                : { textSpan: { start: translation.start, length: translation.end - translation.start }, i18nDefinitions: [...translation.definitions] } };
            const node = ast.getTokenAtPosition(source, offset);
            if (args.kind === 'completionDetails') {
                const completion = await project.languageService.getCompletionsAtPosition(source.fileName, offset, { includeSymbol: true });
                const entry = completion?.entries.find(entry => entry.name === args.entryName);
                if (!entry) return {};
                const text = entry.symbol ? await project.checker.typeToString(await project.checker.getTypeOfSymbol(entry.symbol), node, compiler.TypeFormatFlags.NoTruncation) : entry.detail || entry.name;
                return { body: { displayParts: [{ text }], documentation: entry.symbol ? [{ text: await entry.symbol.getDocumentationComment(project.checker) }] : [] } };
            }
            if (args.kind === 'hover') {
                const text = await project.checker.typeToString(await project.checker.getTypeAtLocation(node), node, compiler.TypeFormatFlags.NoTruncation);
                return { body: { displayParts: [{ text }], textSpan: { start: node.getStart(source), length: node.getWidth(source) } } };
            }
            let symbol = await project.checker.getSymbolAtLocation(node);
            if (symbol && symbol.flags & compiler.SymbolFlags.Alias) symbol = await project.checker.getAliasedSymbol(symbol);
            const definitions: TypeScriptDefinition[] = [];
            for (const handle of symbol?.declarations || []) {
                const declaration = await handle.resolve();
                if (!declaration) continue;
                let fileName: string = declaration.getSourceFile().fileName;
                let range = { start: declaration.getStart(), end: declaration.end };
                if (contract && path.resolve(fileName).toLowerCase() === path.resolve(contract.fileName).toLowerCase()) {
                    range = contract.sourceMap.toSourceRange(range.start, range.end - range.start);
                    fileName = contract.sourceIndexFileName;
                }
                definitions.push({ fileName, textSpan: { start: range.start, length: range.end - range.start } });
            }
            return { body: { definitions } };
        });
    }

    private async analyze<T>(document: vscode.TextDocument, action: (prepared: PreparedRender, modules: OakNativeTypeScriptModules) => Promise<T>, token?: vscode.CancellationToken): Promise<T | undefined> {
        if (this.disposed || !renderName.test(path.basename(document.uri.fsPath))) return undefined;
        const index = ['index.ts', 'index.tsx'].map(name => path.join(path.dirname(document.uri.fsPath), name)).find(file => fs.existsSync(file));
        if (!index) return undefined;
        const connection = await this.connection;
        if (!connection) return undefined;
        const { openFiles, entries } = this.snapshotInput([document.uri.fsPath]);
        const version = document.version;
        const generation = this.generation;
        return connection.session.withSnapshot(openFiles, entries, async (base, api) => {
            if (token?.isCancellationRequested || document.isClosed || document.version !== version || generation !== this.generation) return undefined;
            if ([...this.prepared.values()].some(prepared => prepared.base !== base)) await this.clearPrepared();
            const key = document.uri.toString();
            let prepared = this.prepared.get(key);
            if (!prepared) {
                const project = await base.getDefaultProjectForFile(document.uri.fsPath);
                if (!project) return undefined;
                const source = await project.program.getSourceFile(document.uri.fsPath);
                if (!source) return undefined;
                const contract = await this.createContract(connection, base, api, project, index, document.uri.fsPath);
                if (!contract) return undefined;
                const { ast } = connection.modules;
                const imports = source.statements.flatMap(statement => {
                    if (!ast.isImportDeclaration(statement) || !statement.importClause?.name || !ast.isStringLiteral(statement.moduleSpecifier)) return [];
                    return [{ moduleSpecifier: statement.moduleSpecifier.text, importName: statement.importClause.name.text,
                        importSourceStart: statement.moduleSpecifier.getStart(source) + 1, importSourceEnd: statement.moduleSpecifier.end - 1 }];
                });
                const aliases = styleRuntime.createAliasMapFromCompilerOptions(project.parsedCommandLine.options, project.configFileName || path.join(project.currentDirectory, 'tsconfig.json'));
                const styles = styleRuntime.createOakStyleModulesFromImports(source.fileName, imports, aliases, project.configFileName ? [project.configFileName] : []);
                const render = renderRuntime.createOakNativeVirtualRender(connection.modules, source, contract, styles);
                if (!render) return undefined;
                const snapshot = await base.update({
                    openFiles: [document.uri.fsPath], ensurePrograms: true,
                    fileSystem: connection.filesystem.createFileSystemLayer([[render.fileName, render.code], [contract.fileName, contract.code], ...styles.map(style => [style.fileName, style.code] as const)]),
                });
                const injectedProject = await snapshot.getDefaultProjectForFile(document.uri.fsPath);
                const injectedSource = await injectedProject?.program.getSourceFile(document.uri.fsPath);
                if (!injectedProject || !injectedSource) {
                    await snapshot.dispose();
                    throw new Error('TypeScript did not include the opened Oak render in its derived project.');
                }
                prepared = { base, snapshot, project: injectedProject, source: injectedSource, render, api,
                    i18n: connection.i18n, projectRoot: findNearestProjectRoot(document.uri.fsPath) };
                this.prepared.set(key, prepared);
                if (vscode.workspace.getConfiguration('oak-assistant', document.uri).get<boolean>('debug.enabled', false)) {
                    debugRuntime.writeOakRenderDebugArtifacts({ render, virtualFileName: render.fileName.replace(/\.tsx$/iu, '.__oak_render.tsx') });
                }
            }
            if (token?.isCancellationRequested || document.isClosed || document.version !== version || generation !== this.generation) return undefined;
            const result = await action(prepared, connection.modules);
            return token?.isCancellationRequested || document.isClosed || document.version !== version || generation !== this.generation ? undefined : result;
        }, token);
    }

    private schedule(document: vscode.TextDocument): void {
        const renderFile = renderName.test(path.basename(document.uri.fsPath));
        const entityRoot = getEntityProjectRoot(document.uri.fsPath);
        const componentFile = /^index\.tsx?$/iu.test(path.basename(document.uri.fsPath));
        if (!renderFile && !entityRoot && !componentFile) return;
        const key = document.uri.toString();
        clearTimeout(this.timers.get(key));
        this.timers.set(key, setTimeout(() => {
            this.timers.delete(key);
            const generation = this.generation;
            const version = document.version;
            if (!renderFile) {
                void this.analyzeSource(document, async (source, project, connection) => {
                    let entities;
                    if (entityRoot) {
                        let cache = this.entityAnalyses.get(project);
                        if (!cache) this.entityAnalyses.set(project, cache = new Map());
                        let pending = cache.get(entityRoot);
                        if (!pending) cache.set(entityRoot, pending = analyzeNativeEntityProject(connection.modules, project, entityRoot));
                        entities = await pending;
                    }
                    const entries = entities
                        ? [...entities.diagnosticsByFile]
                            .find(([file]) => path.resolve(file).toLowerCase() === path.resolve(document.uri.fsPath).toLowerCase())?.[1] || []
                        : (await connection.i18n.getDiagnostics({ source, checker: project.checker,
                            projectRoot: findNearestProjectRoot(source.fileName), receiver: 'component' }))
                            .map(entry => ({ ...entry, category: 0, messageText: entry.message }));
                    const diagnostics = entries.map(entry => {
                        const diagnostic = new vscode.Diagnostic(new vscode.Range(document.positionAt(entry.start), document.positionAt(entry.start + entry.length)), entry.messageText,
                            entry.category === 1 ? vscode.DiagnosticSeverity.Error : vscode.DiagnosticSeverity.Warning);
                        diagnostic.code = entry.code;
                        diagnostic.source = 'oak-assistant';
                        return diagnostic;
                    });
                    if (!this.disposed && generation === this.generation && !document.isClosed && document.version === version) this.diagnostics.set(document.uri, diagnostics);
                }).catch(error => this.report(error));
                return;
            }
            void this.analyze(document, async prepared => {
                const { project, render, i18n } = prepared;
                const entries = [...await project.program.getSyntacticDiagnostics(render.fileName), ...await project.program.getSemanticDiagnostics(render.fileName)];
                const diagnostics = entries.flatMap(entry => {
                    const range = render.sourceMap.toSourceRange(entry.pos, entry.end - entry.pos);
                    if (!range) return [];
                    const diagnostic = new vscode.Diagnostic(new vscode.Range(document.positionAt(range.start), document.positionAt(range.end)), entry.text,
                        entry.category === 1 ? vscode.DiagnosticSeverity.Error : vscode.DiagnosticSeverity.Warning);
                    diagnostic.code = entry.code;
                    diagnostic.source = 'oak-assistant';
                    return [diagnostic];
                });
                for (const entry of await i18n.getDiagnostics(this.i18nOptions(prepared))) {
                    const range = render.sourceMap.toSourceRange(entry.start, entry.length);
                    if (!range) continue;
                    const diagnostic = new vscode.Diagnostic(new vscode.Range(document.positionAt(range.start), document.positionAt(range.end)), entry.message, vscode.DiagnosticSeverity.Warning);
                    diagnostic.code = entry.code;
                    diagnostic.source = 'oak-assistant';
                    diagnostics.push(diagnostic);
                }
                if (!this.disposed && generation === this.generation && !document.isClosed && document.version === version) this.diagnostics.set(document.uri, diagnostics);
                return true;
            }).then(analyzed => {
                if (!analyzed && !this.disposed && generation === this.generation && !document.isClosed && document.version === version) this.diagnostics.delete(document.uri);
            }).catch(error => this.report(error));
        }, 150));
    }

    private i18nOptions({ source, project, projectRoot }: PreparedRender) {
        return { source, checker: project.checker, projectRoot, receiver: 'render' as const };
    }

    private hover(document: vscode.TextDocument, position: vscode.Position, token?: vscode.CancellationToken) {
        return this.analyze(document, async (prepared, { ast, compiler }) => {
            const { project, source, render, i18n, api } = prepared;
            const offset = document.offsetAt(position);
            const translation = await i18n.getHover(api, this.i18nOptions(prepared), render.sourceMap.toGeneratedOffset(offset));
            if (translation?.definitions.length) {
                const markdown = new vscode.MarkdownString();
                for (const definition of translation.definitions) {
                    const target = await vscode.workspace.openTextDocument(definition.fileName);
                    const at = target.positionAt(definition.textSpan.start);
                    const uri = target.uri.with({ fragment: `L${at.line + 1},${at.character + 1}` });
                    markdown.appendMarkdown(`[${`${definition.locale}: ${definition.value}`.replace(/[\\\[\]]/gu, '\\$&')}](${uri.toString()})  \n`);
                }
                return new vscode.Hover(markdown);
            }
            const node = ast.getTokenAtPosition(source, render.sourceMap.toGeneratedOffset(offset));
            const type = await project.checker.getTypeAtLocation(node);
            const text = offset >= render.propsStart && offset <= render.propsEnd ? render.contract.hoverText
                : await project.checker.typeToString(type, node, compiler.TypeFormatFlags.NoTruncation);
            const range = render.sourceMap.toSourceRange(node.getStart(source), node.getWidth(source));
            return new vscode.Hover(new vscode.MarkdownString().appendCodeblock(text, 'typescript'), range
                ? new vscode.Range(document.positionAt(range.start), document.positionAt(range.end)) : undefined);
        }, token);
    }

    private completion(document: vscode.TextDocument, position: vscode.Position, token?: vscode.CancellationToken) {
        return this.analyze(document, async prepared => {
            const { project, render, i18n } = prepared;
            const translated = i18n.getCompletions(this.i18nOptions(prepared), render.sourceMap.toGeneratedOffset(document.offsetAt(position)));
            if (translated) {
                const range = render.sourceMap.toSourceRange(translated.start, translated.end - translated.start);
                return new vscode.CompletionList(translated.keys.map(key => {
                    const item = new vscode.CompletionItem(key, vscode.CompletionItemKind.Value);
                    if (range) item.range = new vscode.Range(document.positionAt(range.start), document.positionAt(range.end));
                    return item;
                }));
            }
            const result = await project.languageService.getCompletionsAtPosition(render.fileName, render.sourceMap.toGeneratedOffset(document.offsetAt(position)), { includeSymbol: true });
            if (!result) return undefined;
            const word = document.getWordRangeAtPosition(position);
            return new vscode.CompletionList(result.entries.map(entry => {
                const item = new vscode.CompletionItem(entry.labelDetails
                    ? { label: entry.name, detail: entry.labelDetails.detail, description: entry.labelDetails.description } : entry.name,
                    entry.kind === undefined ? vscode.CompletionItemKind.Property : entry.kind - 1);
                item.range = word || new vscode.Range(position, position);
                item.insertText = entry.insertText;
                item.sortText = entry.sortText;
                item.filterText = entry.filterText;
                item.detail = entry.detail;
                this.completionRequests.set(item, { document, position, version: document.version, name: entry.name });
                return item;
            }), result.isIncomplete);
        }, token);
    }

    private async resolveCompletion(item: vscode.CompletionItem, token: vscode.CancellationToken) {
        const request = this.completionRequests.get(item);
        if (!request || request.document.isClosed || request.document.version !== request.version) return item;
        const documentation = await this.analyze(request.document, async ({ project, render }) => {
            const result = await project.languageService.getCompletionsAtPosition(render.fileName,
                render.sourceMap.toGeneratedOffset(request.document.offsetAt(request.position)), { includeSymbol: true });
            const entry = result?.entries.find(entry => entry.name === request.name);
            if (entry?.symbol && !token.isCancellationRequested) {
                return entry.symbol.getDocumentationComment(project.checker);
            }
        }, token);
        if (documentation !== undefined && !token.isCancellationRequested && !request.document.isClosed
            && request.document.version === request.version) item.documentation = new vscode.MarkdownString(documentation);
        return item;
    }

    private definition(document: vscode.TextDocument, position: vscode.Position, token?: vscode.CancellationToken) {
        return this.analyze(document, async (prepared, { ast, compiler }) => {
            const { project, source, render, i18n, api } = prepared;
            const translation = await i18n.getHover(api, this.i18nOptions(prepared), render.sourceMap.toGeneratedOffset(document.offsetAt(position)));
            if (translation?.definitions.length) {
                return Promise.all(translation.definitions.map(async definition => {
                    const target = await vscode.workspace.openTextDocument(definition.fileName);
                    return new vscode.Location(target.uri, new vscode.Range(target.positionAt(definition.textSpan.start), target.positionAt(definition.textSpan.start + definition.textSpan.length)));
                }));
            }
            const token = ast.getTokenAtPosition(source, render.sourceMap.toGeneratedOffset(document.offsetAt(position)));
            const offset = document.offsetAt(position);
            const styleImport = render.lessModules.find(module => offset >= module.importSourceStart && offset <= module.importSourceEnd);
            if (styleImport) return [new vscode.Location(vscode.Uri.file(styleImport.sourceLessFileName), new vscode.Position(0, 0))];
            let symbol = await project.checker.getSymbolAtLocation(token);
            if (!symbol) return undefined;
            if (symbol.flags & compiler.SymbolFlags.Alias) symbol = await project.checker.getAliasedSymbol(symbol);
            const value = await symbol.valueDeclaration?.resolve();
            if (value && ast.isBindingElement(value) && ast.isObjectBindingPattern(value.parent)) {
                const pattern = value.parent;
                const variable = pattern.parent;
                if (ast.isVariableDeclaration(variable) && variable.initializer) {
                    const type = await project.checker.getTypeAtLocation(variable.initializer);
                    const name = value.propertyName || value.name;
                    if (name && (ast.isIdentifier(name) || ast.isStringLiteral(name))) {
                        symbol = await project.checker.getPropertyOfType(type, name.text) || symbol;
                    }
                }
            }
            const result: vscode.Location[] = [];
            for (const handle of symbol.declarations) {
                const declaration = await handle.resolve();
                if (!declaration) continue;
                const name = ast.isPropertyDeclaration(declaration) || ast.isMethodDeclaration(declaration)
                    || ast.isPropertyAssignment(declaration) || ast.isShorthandPropertyAssignment(declaration)
                    || ast.isPropertySignatureDeclaration(declaration) || ast.isMethodSignatureDeclaration(declaration)
                    ? declaration.name : declaration;
                const file = name.getSourceFile();
                let fileName: string = file.fileName;
                let range = { start: name.getStart(file), end: name.end };
                const styleModule = styleRuntime.findOakLessModule(render.lessModules, fileName);
                if (styleModule) {
                    const ranges = styleModule.sourceMap.toSourceRanges(range.start, range.end - range.start);
                    if (!ranges.length) result.push(new vscode.Location(vscode.Uri.file(styleModule.sourceLessFileName), new vscode.Position(0, 0)));
                    for (const range of ranges) {
                        const target = await vscode.workspace.openTextDocument(range.fileName);
                        result.push(new vscode.Location(target.uri, new vscode.Range(target.positionAt(range.start), target.positionAt(range.start + range.length))));
                    }
                    continue;
                }
                if (path.resolve(fileName).toLowerCase() === path.resolve(render.contract.fileName).toLowerCase()) {
                    range = render.contract.sourceMap.toSourceRange(range.start, range.end - range.start);
                    fileName = render.contract.sourceIndexFileName;
                } else if (fileName === render.fileName) {
                    const original = render.sourceMap.toSourceRange(range.start, range.end - range.start);
                    if (!original) continue;
                    range = original;
                }
                const target = await vscode.workspace.openTextDocument(fileName);
                result.push(new vscode.Location(target.uri, new vscode.Range(target.positionAt(range.start), target.positionAt(range.end))));
            }
            return result;
        }, token);
    }

    private signature(document: vscode.TextDocument, position: vscode.Position, token?: vscode.CancellationToken) {
        return this.analyze(document, async ({ project, source, render }, { ast }) => {
            const offset = render.sourceMap.toGeneratedOffset(document.offsetAt(position));
            let node: Node | undefined = ast.getTokenAtPosition(source, Math.max(0, offset - 1));
            while (node && !ast.isCallExpression(node)) node = node.parent;
            if (!node || !ast.isCallExpression(node)) return undefined;
            const signature = await project.checker.getResolvedSignature(node);
            const parameters = await signature.getParameters();
            const texts = await Promise.all(parameters.map(async parameter => {
                const declaration = await parameter.valueDeclaration?.resolve() || node;
                const parameterNode = ast.isParameterDeclaration(declaration) ? declaration : undefined;
                return `${parameterNode?.dotDotDotToken ? '...' : ''}${parameter.name}${parameterNode?.questionToken || parameterNode?.initializer ? '?' : ''}: ${await project.checker.typeToString(await project.checker.getTypeOfSymbolAtLocation(parameter, declaration))}`;
            }));
            const name = node.expression.getText(source);
            const generics = await Promise.all((await signature.getTypeParameters()).map(parameter => project.checker.typeToString(parameter)));
            const information = new vscode.SignatureInformation(`${name}${generics.length ? `<${generics.join(', ')}>` : ''}(${texts.join(', ')}): ${await project.checker.typeToString(await signature.getReturnType())}`);
            information.parameters = texts.map(text => new vscode.ParameterInformation(text));
            const help = new vscode.SignatureHelp();
            help.signatures = [information];
            help.activeSignature = 0;
            help.activeParameter = node.arguments.filter(argument => argument.end < offset).length;
            return help;
        }, token);
    }

    dispose(): void {
        this.disposed = true;
        for (const timer of this.timers.values()) clearTimeout(timer);
        for (const subscription of this.subscriptions) subscription.dispose();
        this.diagnostics.dispose();
        void this.connection?.then(async connection => {
            await connection?.session.close(() => this.clearPrepared());
        }).catch(error => this.report(error));
    }
}

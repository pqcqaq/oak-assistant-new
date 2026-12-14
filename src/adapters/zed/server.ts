import * as path from 'node:path';
import * as fs from 'node:fs';
import * as os from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';
import type { API, Snapshot } from 'typescript-native-api/dist/api/async/api';
import type { OakNativeTypeScriptModules } from '@xuchangzju/oak-cli/lib/vscode/renderTypeScript/nativeContract';
import type { Diagnostic, Position, FormattingOptions, TextDocumentItem } from 'vscode-languageserver-types';
import { requireOakCliExport } from '../../../oak-cli-resolver';
import { analyzeNativeTemplateRequest, type NativeTemplateRuntime, type PreparedTemplate } from '../../shared/native-render-analysis';
import type { VirtualTemplate } from '../../types';
import { initializeI18n } from '../../i18n';
import { resolveRuntime } from '../../runtime/typescript';
import { normalizePathKey } from '../../support/paths';
import { createZedDocumentStore, type DidChangeTextDocumentParams, type ZedDocument } from './document-store';
import { createNativeRenderLsp } from './native-render-lsp';
import { createTemplateService, isTemplateFile, type TemplateSettings } from './template';
import { jsonrpc, startTs7Backend } from './ts7-backend';

type Settings = TemplateSettings & { locale?: string; ts7?: unknown };
type SemanticTokensOptions = { legend: { tokenTypes: string[]; tokenModifiers: string[] }; full?: boolean | { delta?: boolean }; range?: boolean };
type DocumentRequest = { textDocument?: { uri: string }; position?: Position; options?: FormattingOptions };
type InitializeParams = { rootUri?: string; workspaceFolders?: { uri: string; name: string }[]; locale?: string;
    capabilities?: { general?: Record<string, unknown>; textDocument?: { diagnostic?: object }; workspace?: Record<string, unknown> & { diagnostics?: { refreshSupport?: boolean } } }; initializationOptions?: Settings };

export function startOakZedServer(
    editor = jsonrpc.createMessageConnection(process.stdin, process.stdout),
    onBackendExit?: () => void,
) {
    const folders: string[] = [];
    const documents = createZedDocumentStore(folders);
    let modules: OakNativeTypeScriptModules;
    let filesystem: NativeTemplateRuntime['filesystem'];
    let runtime: NativeTemplateRuntime;
    const initializeRuntime = async (overrides?: unknown) => {
        const resolved = await resolveRuntime(overrides);
        const { load } = resolved;
        modules = { ast: load('typescript/ast'), compiler: load('typescript/async') };
        filesystem = load('typescript/fs');
        const { OakNativeI18n } = requireOakCliExport<typeof import('@xuchangzju/oak-cli/lib/vscode/renderTypeScript/nativeI18n')>('render-types/runtime/nativeI18n');
        runtime = {
            contract: requireOakCliExport('render-types/runtime/nativeContract'), render: requireOakCliExport('render-types/runtime/nativeRender'),
            style: requireOakCliExport('render-types/runtime/lessModule'), reuse: requireOakCliExport('component-reuse/runtime/native'),
            reuseMapping: requireOakCliExport('component-reuse/runtime/compilerPlugin'), sourceMap: requireOakCliExport('render-types/runtime/sourceMap'),
            template: requireOakCliExport('mini-program/runtime/nativeVirtualTsx'), filesystem, i18n: new OakNativeI18n(modules),
        };
        return resolved;
    };
    let backend: ReturnType<typeof startTs7Backend> | undefined;
    let backendRoot: string | undefined;
    let api: Promise<API<true>> | undefined;
    let settings: Settings = {};
    let templateTokenIndices: number[] = [];
    let pullDiagnostics = false;
    let backendPull = false;
    let backendDocumentLinks = false;
    let revision = 0;
    let snapshotRevision = -1;
    let canonical: Snapshot | undefined;
    let queue: Promise<unknown> = Promise.resolve();
    const snapshots = new Map<string, Snapshot>();
    const templates = new Map<string, PreparedTemplate>();
    const diagnostics = new Map<string, ReturnType<typeof setTimeout>>();
    const backendDiagnostics = new Map<string, Diagnostic[]>();
    const log = (error: unknown) => process.stderr.write(`[oak] ${error instanceof Error ? error.stack || error.message : String(error)}\n`);

    async function clearSnapshots() {
        await render?.dispose();
        for (const template of templates.values()) await template.snapshot.dispose();
        templates.clear();
        for (const snapshot of snapshots.values()) await snapshot.dispose();
        snapshots.clear();
    }

    function withSnapshot<T>(files: readonly string[], entries: readonly (readonly [string, string])[], action: (snapshot: Snapshot, session: API<true>) => Promise<T>) {
        const request = queue.then(async () => {
            const session = await api;
            if (!session) throw new Error('Oak TypeScript session is unavailable.');
            if (!canonical || snapshotRevision !== revision) {
                await clearSnapshots();
                const previous = canonical;
                canonical = await session.getCurrentLanguageServerSnapshot(undefined, previous);
                if (previous && previous !== canonical) await previous.dispose();
                snapshotRevision = revision;
            }
            const key = JSON.stringify([files, entries]);
            let snapshot = snapshots.get(key);
            if (!snapshot) {
                snapshot = await canonical.update({ openFiles: [...files], ensurePrograms: true, fileSystem: filesystem.createFileSystemLayer(entries) });
                snapshots.set(key, snapshot);
            }
            return action(snapshot, session);
        });
        queue = request.then(() => undefined, () => undefined);
        return request;
    }

    function readFile(file: string) {
        const open = documents.get(pathToFileURL(file).href);
        if (open) return open.text;
        try { return fs.readFileSync(file, 'utf8'); }
        catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
    }

    let render: ReturnType<typeof createNativeRenderLsp>;
    let template: ReturnType<typeof createTemplateService>;
    const initializeServices = () => {
        render = createNativeRenderLsp({ modules, runtime, documents, withSnapshot, debugEnabled: () => Boolean(settings.debug?.enabled) });
        template = createTemplateService({ getDocuments: documents.getAll, settings: () => settings, log, ast: modules.ast,
            semantic: {
                createVirtual: async options => {
                    const session = await api;
                    if (!session) throw new Error('Oak TypeScript session is unavailable.');
                    return await runtime.template.createOakNativeVirtualTsx(modules, session, options) as unknown as VirtualTemplate;
                },
                request: args => withSnapshot([args.scriptFileName], [], (snapshot, session) => (
                    analyzeNativeTemplateRequest(modules, runtime, snapshot, session, args, templates, readFile)
                )),
            },
        });
    };

    async function diagnostic(doc: ZedDocument, params: DocumentRequest, cancelled = () => false) {
        if (isTemplateFile(doc.uri)) return { kind: 'full', items: await template.diagnostics(doc) };
        const oak = await render.request('textDocument/diagnostic', doc, {}, cancelled) as { kind: 'full'; items: Diagnostic[]; supplement?: true } | undefined;
        if (cancelled()) return { kind: 'full', items: [] };
        if (oak && !oak.supplement) return oak;
        const upstream = backendPull ? await backend?.connection.sendRequest<{ items?: Diagnostic[] }>('textDocument/diagnostic', params) : undefined;
        return { kind: 'full', items: [...(upstream?.items ?? backendDiagnostics.get(doc.uri) ?? []), ...(oak?.items ?? [])] };
    }

    function invalidate(contentChanged = true) {
        if (contentChanged) {
            revision++;
            render.invalidate();
            template.invalidate();
        }
        if (pullDiagnostics) return;
        for (const doc of documents.getAll()) {
            clearTimeout(diagnostics.get(doc.uri));
            diagnostics.set(doc.uri, setTimeout(() => {
                diagnostics.delete(doc.uri);
                if (documents.get(doc.uri)?.version !== doc.version) return;
                const version = revision;
                void diagnostic(doc, { textDocument: { uri: doc.uri } }).then(result => {
                    if (version === revision && documents.get(doc.uri)?.version === doc.version) {
                        return editor.sendNotification('textDocument/publishDiagnostics', { uri: doc.uri, version: doc.version, diagnostics: result.items });
                    }
                }).catch(log);
            }, 120));
        }
    }

    editor.onRequest('initialize', async (params: InitializeParams) => {
        folders.push(...(params.workspaceFolders ?? []).filter(folder => folder.uri.startsWith('file:')).map(folder => fileURLToPath(folder.uri)));
        if (!folders.length && params.rootUri?.startsWith('file:')) folders.push(fileURLToPath(params.rootUri));
        settings = params.initializationOptions || {};
        const resolved = await initializeRuntime(settings.ts7);
        initializeServices();
        initializeI18n(settings.locale || params.locale);
        pullDiagnostics = Boolean(params.capabilities?.textDocument?.diagnostic);
        // TS7 discovers configured projects from didOpen and API openFiles. An
        // umbrella workspace root instead makes its resolver watch every sibling.
        backendRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'oak-zed-session-'));
        backend = startTs7Backend(backendRoot, resolved.executable);
        if (onBackendExit) backend.connection.onDispose(() => { if (!shutdown) onBackendExit(); });
        const upstream = backend.connection;
        upstream.onRequest((method, args, token) => {
            if (method === 'workspace/diagnostic/refresh') {
                invalidate();
                return params.capabilities?.workspace?.diagnostics?.refreshSupport
                    ? editor.sendRequest(method, args, token) : null;
            }
            return editor.sendRequest(method, args, token);
        });
        upstream.onNotification('textDocument/publishDiagnostics', ({ uri, diagnostics: items }: { uri: string; diagnostics: Diagnostic[] }) => {
            backendDiagnostics.set(uri, items);
            if (!pullDiagnostics) invalidate();
        });
        upstream.onNotification((method, args) => { void editor.sendNotification(method, args).catch(log); });
        const result = await upstream.sendRequest<{ serverInfo?: { version?: string }; capabilities: Record<string, unknown> }>('initialize', {
            ...params, rootUri: pathToFileURL(backendRoot).href, rootPath: backendRoot, workspaceFolders: [],
            processId: process.pid, initializationOptions: { ...params.initializationOptions, runExternalCode: false },
            capabilities: { ...params.capabilities, general: { ...params.capabilities?.general, positionEncodings: ['utf-16'] },
                workspace: { ...params.capabilities?.workspace, diagnostics: { refreshSupport: true },
                    // The native recursive watcher uses OS notifications without
                    // forcing Zed to index ignored node_modules directories.
                    ...(['win32', 'darwin'].includes(process.platform) ? { didChangeWatchedFiles: { dynamicRegistration: false } } : {}) },
                textDocument: { ...params.capabilities?.textDocument, diagnostic: {} } },
        });
        const version = result.serverInfo?.version;
        if (version !== resolved.version) throw new Error(`Expected TypeScript ${resolved.version}, received ${version || 'unknown'}.`);
        backendPull = Boolean(result.capabilities.diagnosticProvider);
        backendDocumentLinks = Boolean(result.capabilities.documentLinkProvider);
        const upstreamTokens = result.capabilities.semanticTokensProvider as SemanticTokensOptions | undefined;
        const templateTypes = template.capabilities.semanticTokensProvider.legend.tokenTypes;
        const tokenTypes = [...(upstreamTokens?.legend.tokenTypes ?? [])];
        for (const type of templateTypes) if (!tokenTypes.includes(type)) tokenTypes.push(type);
        templateTokenIndices = templateTypes.map(type => tokenTypes.indexOf(type));
        const capabilities = { ...result.capabilities, ...template.capabilities, positionEncoding: 'utf-16',
            semanticTokensProvider: { ...upstreamTokens, full: upstreamTokens?.full || true,
                legend: { tokenTypes, tokenModifiers: upstreamTokens?.legend.tokenModifiers ?? [] } },
            textDocumentSync: { openClose: true, change: 2, save: true }, hoverProvider: true, definitionProvider: true,
            completionProvider: { ...result.capabilities.completionProvider as object, ...template.capabilities.completionProvider,
                resolveProvider: Boolean((result.capabilities.completionProvider as { resolveProvider?: boolean } | undefined)?.resolveProvider) },
            diagnosticProvider: { identifier: 'oak', interFileDependencies: true, workspaceDiagnostics: false },
        };
        return { capabilities, serverInfo: { name: 'Oak Assistant', version } };
    });

    function initialized() {
        if (!backend) return;
        const upstream = backend.connection;
        api = (async () => {
            await upstream.sendNotification('initialized', {});
            const { pipe } = await upstream.sendRequest<{ pipe: string }>('custom/initializeAPISession', {});
            return modules.compiler.API.fromLSPConnection({ pipe });
        })();
        return api;
    }
    editor.onNotification('initialized', () => { void initialized()?.catch(log); });
    editor.onNotification('textDocument/didOpen', (params: { textDocument: TextDocumentItem }) => {
        const { uri, text } = params.textDocument;
        const contentChanged = uri.startsWith('file:') && readFile(fileURLToPath(uri)) !== text;
        if (params.textDocument.uri.startsWith('file:')) documents.open(params.textDocument);
        if (!isTemplateFile(params.textDocument.uri)) void backend?.connection.sendNotification('textDocument/didOpen', params).catch(log);
        // Opening an unchanged disk file does not alter existing contracts.
        // Preserve their snapshots when another editor buffer becomes visible.
        invalidate(contentChanged);
    });
    editor.onNotification('textDocument/didChange', (params: DidChangeTextDocumentParams) => {
        documents.change(params);
        if (!isTemplateFile(params.textDocument.uri)) void backend?.connection.sendNotification('textDocument/didChange', params).catch(log);
        invalidate();
    });
    editor.onNotification('textDocument/didClose', (params: { textDocument: { uri: string } }) => {
        const { uri } = params.textDocument;
        clearTimeout(diagnostics.get(uri));
        diagnostics.delete(uri);
        backendDiagnostics.delete(uri);
        documents.close(params.textDocument);
        if (!render) return;
        if (!isTemplateFile(uri)) void backend?.connection.sendNotification('textDocument/didClose', params).catch(log);
        if (!pullDiagnostics) void editor.sendNotification('textDocument/publishDiagnostics', { uri, diagnostics: [] }).catch(log);
        invalidate();
        // Release prepared snapshots as soon as a buffer closes. Otherwise a
        // retained snapshot keeps the closed project's program and caches alive.
        const release = queue.then(async () => {
            if (render) await clearSnapshots();
            await canonical?.dispose();
            canonical = undefined;
            const session = await api;
            if (session && uri.startsWith('file:')) {
                const snapshot = await session.getCurrentLanguageServerSnapshot({ closeFiles: [fileURLToPath(uri)] });
                await snapshot.dispose();
            }
        });
        queue = release.catch(log);
    });
    editor.onNotification('workspace/didChangeConfiguration', (params: { settings?: { oak?: Settings } }) => {
        settings = { ...settings, ...params.settings?.oak };
        initializeI18n(settings.locale);
        invalidate();
        void backend?.connection.sendNotification('workspace/didChangeConfiguration', params).catch(log);
    });
    editor.onNotification((method, params) => {
        if (method === 'workspace/didChangeWatchedFiles' || method === 'textDocument/didSave') invalidate();
        void backend?.connection.sendNotification(method, params).catch(log);
    });

    editor.onRequest(async (method, params, token) => {
        const request = params as DocumentRequest | undefined;
        const uri = request?.textDocument?.uri;
        const document = uri && documents.get(uri);
        if (document && request) {
            if (token.isCancellationRequested) return null;
            if (method === 'textDocument/diagnostic') return diagnostic(document, request, () => token.isCancellationRequested);
            if (method === 'textDocument/documentLink' && !isTemplateFile(document.uri) && !backendDocumentLinks) return [];
            if (!template || !render) return null;
            if (!template || !render) return null;
            const result = isTemplateFile(document.uri) ? await template.request(method, document, request)
                : await render.request(method, document, request, () => token.isCancellationRequested);
            if (token.isCancellationRequested || documents.get(document.uri)?.version !== document.version) return null;
            if (method === 'textDocument/semanticTokens/full' && result && 'data' in result && Array.isArray(result.data)) {
                for (let offset = 3; offset < result.data.length; offset += 5) {
                    result.data[offset] = templateTokenIndices[result.data[offset]];
                }
            }
            if (result !== undefined || isTemplateFile(document.uri)) return result ?? null;
        }
        return (await backend?.connection.sendRequest(method, params, token)) ?? null;
    });

    let shutdown: Promise<void> | undefined;
    function close() {
        return shutdown ??= (async () => {
            for (const timer of diagnostics.values()) clearTimeout(timer);
            diagnostics.clear();
            await queue;
            if (render) await clearSnapshots();
            await canonical?.dispose();
            await (await api?.catch(() => undefined))?.close();
            if (backend) {
                const pending = backend.connection.sendRequest('shutdown').catch(log);
                let timer: ReturnType<typeof setTimeout> | undefined;
                await Promise.race([pending, new Promise<void>(resolve => { timer = setTimeout(resolve, 1500); })]);
                clearTimeout(timer);
                await backend.stop();
            }
            if (backendRoot) fs.rmSync(backendRoot, { recursive: true, force: true });
        })();
    }
    editor.onRequest('shutdown', async () => { await close(); return null; });
    editor.onNotification('exit', () => { void close().catch(log).finally(() => { editor.dispose(); process.stdin.pause(); }); });
    editor.onClose(() => { void close().catch(log); });
    editor.listen();
    return { initialized, close };
}

if (require.main === module) startOakZedServer();

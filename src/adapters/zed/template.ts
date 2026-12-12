import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { TextDocument } from 'vscode-languageserver-textdocument';
import { CompletionItemKind, InsertTextFormat, MarkupKind } from 'vscode-languageserver-types';
import type * as lsp from 'vscode-languageserver-types';
import type * as vscode from 'vscode';
import type { CreateOakVirtualTsxOptions } from '@xuchangzju/oak-cli/lib/vscode/wechatMpTypeScript/virtualTsxCore';
import { analyzeTemplateDocument } from '../../analysis/document-analysis';
import { LessClassStore } from '../../analysis/less-classes';
import { MetadataStore } from '../../metadata/store';
import { formatXmlDocument, isXmlFormattingDocument } from '../../providers/formatting';
import type { TemplateRequestArguments } from '../../providers/typescript';
import { createTemplateCompletion } from '../../shared/template-completion';
import { createTemplateDefinition } from '../../shared/template-definition';
import { createTemplateHover } from '../../shared/template-hover';
import { WXML_SEMANTIC_TOKEN_TYPES } from '../../support/constants';
import { findNearestProjectRoot, writeDebugArtifacts } from '../../support/debug-artifacts';
import { getMiniProgramTemplateProvider } from '../../support/mini-program-provider';
import { isMpTemplateDocument, normalizePathKey, resolveSiblingOakComponentPathForProvider } from '../../support/paths';
import { t } from '../../i18n';
import type { TypeScriptCompletionEntry, TypeScriptDefinition, TypeScriptDiagnostic, TypeScriptHoverResponse, TypeScriptResponse, VirtualTemplate } from '../../types';
import type { ZedDocument } from './document-store';
import { fileUri, MarkdownString, Position, SnippetString, templateValues } from './template-values';

export interface TemplateSettings {
    metadataPath?: string | string[];
    hoverComponentTags?: boolean;
    format?: { maxLineLength?: number };
    debug?: { enabled?: boolean };
}

export interface TemplateSemantic {
    createVirtual(options: CreateOakVirtualTsxOptions): Promise<VirtualTemplate>;
    request(args: TemplateRequestArguments, document: ZedDocument): Promise<TypeScriptResponse>;
}

interface TemplateOptions {
    getDocument?(uri: string): ZedDocument | undefined;
    getDocuments(): readonly ZedDocument[];
    settings?(): TemplateSettings;
    semantic?: TemplateSemantic;
    log?(message: string): void;
}

function toCompletion(item: vscode.CompletionItem): lsp.CompletionItem {
    const label = typeof item.label === 'string' ? item.label : item.label.label;
    const snippet = item.insertText instanceof SnippetString;
    const text = item.insertText instanceof SnippetString ? item.insertText.value : typeof item.insertText === 'string' ? item.insertText : label;
    return {
        label,
        kind: item.kind === undefined ? undefined : item.kind as unknown as lsp.CompletionItemKind,
        detail: item.detail,
        documentation: item.documentation instanceof MarkdownString ? { kind: MarkupKind.Markdown, value: item.documentation.value } : undefined,
        sortText: item.sortText,
        filterText: item.filterText,
        insertTextFormat: snippet ? InsertTextFormat.Snippet : InsertTextFormat.PlainText,
        ...(item.range && 'start' in item.range ? { textEdit: { range: item.range, newText: text } } : { insertText: text }),
    };
}

export function isTemplateFile(uri: string): boolean {
    return uri.startsWith('file:') && /\.(xml|wxml|axml)$/iu.test(fileURLToPath(uri));
}

export function createTemplateService({ getDocuments, settings, semantic, log = message => process.stderr.write(`${message}\n`) }: TemplateOptions) {
    const documentsByPath = new Map<string, ZedDocument>();
    const fileSystem = {
        existsSync: (file: string) => documentsByPath.has(normalizePathKey(file)) || fs.existsSync(file),
        readFileSync: (file: string) => documentsByPath.get(normalizePathKey(file))?.text ?? fs.readFileSync(file, 'utf8'),
        statSync: (file: string) => {
            const doc = documentsByPath.get(normalizePathKey(file));
            return doc ? { mtimeMs: -doc.version - 1 } : fs.statSync(file);
        },
    };
    const config = (section?: string) => ({
        get: <T>(key: string, fallback: T): T => {
            const values = settings?.();
            if (section === 'oak-assistant.format') return (values?.format?.maxLineLength ?? fallback) as T;
            if (key === 'metadataPath') return (values?.metadataPath ?? fallback) as T;
            if (key === 'hoverComponentTags') return (values?.hoverComponentTags ?? fallback) as T;
            return fallback;
        },
    });
    const workspace = {
        getConfiguration: config,
        getWorkspaceFolder: (uri: vscode.Uri) => {
            const doc = documentsByPath.get(normalizePathKey(uri.fsPath));
            const root = findNearestProjectRoot(uri.fsPath, doc?.projectRoot, fileSystem);
            return { uri: fileUri(pathToFileURL(root).href), name: path.basename(root), index: 0 };
        },
        get workspaceFolders() {
            return [...new Set([...documentsByPath.values()].filter(doc => isTemplateFile(doc.uri))
                .map(doc => findNearestProjectRoot(fileURLToPath(doc.uri), doc.projectRoot, fileSystem)))].map((root, index) => (
                { uri: fileUri(pathToFileURL(root).href), name: path.basename(root), index }
            ));
        },
    } as unknown as Pick<typeof vscode.workspace, 'getConfiguration' | 'getWorkspaceFolder' | 'workspaceFolders'>;
    const values = templateValues(workspace, log);
    const less = new LessClassStore({ sourceProvider: file => documentsByPath.get(normalizePathKey(file))?.text });
    const context = { subscriptions: [] } as unknown as vscode.ExtensionContext;
    const metadata: MetadataStore = new MetadataStore({
        vscode: values, context, fileSystem, watchFiles: false,
        analysisDependencies: [less], useOakComponentMetadata: !semantic,
        analyzeDocument: document => analyzeTemplateDocument(document, {
            vscode: values, fileSystem, lessClassStore: less, templateSymbols: metadata.getTemplateSymbols(document),
        }),
    });
    const { provideCompletionItems, isMetadataOnlyCompletionContext } = createTemplateCompletion(values);
    const { provideHover } = createTemplateHover(values);
    const { provideDefinition } = createTemplateDefinition(values);
    const virtualFiles = new Map<string, Promise<VirtualTemplate>>();
    let stale = true;

    function refreshDocuments() {
        if (!stale) return;
        stale = false;
        documentsByPath.clear();
        for (const open of getDocuments()) {
            if (open.uri.startsWith('file:')) documentsByPath.set(normalizePathKey(fileURLToPath(open.uri)), open);
        }
        metadata.reload();
    }

    function readDocument(doc: ZedDocument) {
        refreshDocuments();
        const source = TextDocument.create(doc.uri, doc.languageId, doc.version, doc.text);
        const uri = fileUri(doc.uri);
        return {
            uri, fileName: uri.fsPath, languageId: /\.axml$/iu.test(uri.fsPath) ? 'axml' : /\.wxml$/iu.test(uri.fsPath) ? 'wxml' : 'xml',
            version: doc.version, lineCount: source.lineCount, getText: () => doc.text,
            positionAt: (offset: number) => source.positionAt(offset), offsetAt: (position: lsp.Position) => source.offsetAt(position),
            lineAt: (line: number) => ({ text: doc.text.slice(source.offsetAt({ line, character: 0 }), source.offsetAt({ line: line + 1, character: 0 })).replace(/\r?\n$/u, '') }),
        };
    }

    async function query(doc: ZedDocument, kind: TemplateRequestArguments['kind'], at?: lsp.Position) {
        if (!semantic) return;
        const document = readDocument(doc);
        const templateSymbols = metadata.getTemplateSymbols(document);
        const scriptFileName = templateSymbols?.scriptPath && fileSystem.existsSync(templateSymbols.scriptPath)
            ? templateSymbols.scriptPath : resolveSiblingOakComponentPathForProvider(document.fileName, getMiniProgramTemplateProvider(document)).find(fileSystem.existsSync);
        if (!scriptFileName) return;
        const projectRootPath = findNearestProjectRoot(document.fileName, doc.projectRoot, fileSystem);
        let pending = virtualFiles.get(doc.uri);
        if (!pending) {
            const components = metadata.getComponents(document).map(component => ({
                componentKind: component.componentKind,
                externalClasses: component.externalClasses || [],
                props: component.componentKind === 'native' ? component.props || [] : [],
                sourcePath: component.sourcePath || component.componentPath,
                tagName: component.originalTagName || component.tagName,
            }));
            pending = semantic.createVirtual({ components, projectRootPath, scriptFileName, source: doc.text, templateFileName: document.fileName, templateSymbols });
            virtualFiles.set(doc.uri, pending);
            void pending.catch(() => { if (virtualFiles.get(doc.uri) === pending) virtualFiles.delete(doc.uri); });
        }
        const virtual = await pending;
        const position = at && virtual.sourceMap.toGeneratedOffset(document.offsetAt(at));
        if (at && position === undefined) return;
        const includeVirtualCode = kind === 'diagnostics' && Boolean(settings?.()?.debug?.enabled);
        const response = await semantic.request({
            scriptFileName, virtualFileName: virtual.fileName, virtualCode: virtual.code,
            projectRootPath, sourceContextTypeName: virtual.sourceContextTypeName, fallbackContextTypeName: virtual.fallbackContextTypeName,
            kind, position, includeVirtualCode,
        }, doc);
        if (includeVirtualCode && response.body && 'virtualCode' in response.body && typeof response.body.virtualCode === 'string') {
            writeDebugArtifacts({ source: doc.text, templateFileName: document.fileName, virtual: { ...virtual, code: response.body.virtualCode }, projectRootPath });
        }
        const mapRange = (start: number, length: number) => {
            const range = virtual.sourceMap.toSourceRange(start, length);
            return range && { start: document.positionAt(range.start), end: document.positionAt(range.end) };
        };
        return { body: response.body, virtual, mapRange };
    }

    function sourceLocation(entry: TypeScriptDefinition): lsp.Location | undefined {
        if (!fileSystem.existsSync(entry.fileName)) return undefined;
        const uri = pathToFileURL(entry.fileName).href;
        const target = TextDocument.create(uri, '', 0, fileSystem.readFileSync(entry.fileName));
        return { uri, range: { start: target.positionAt(entry.textSpan.start), end: target.positionAt(entry.textSpan.start + entry.textSpan.length) } };
    }

    async function diagnostics(doc: ZedDocument): Promise<lsp.Diagnostic[]> {
        const document = readDocument(doc);
        if (!isMpTemplateDocument(document)) return [];
        let structural: lsp.Diagnostic[] = metadata.getAnalysis(document).diagnostics.map(({ range, message, code, severity, source }) => ({
            range: { start: { line: range.start.line, character: range.start.character }, end: { line: range.end.line, character: range.end.character } }, message, code: typeof code === 'object' ? code.value : code, severity: (severity + 1) as lsp.DiagnosticSeverity, source,
        }));
        try {
            const result = await query(doc, 'diagnostics');
            const body = result?.body as { diagnostics?: TypeScriptDiagnostic[] } | undefined;
            if (body?.diagnostics) {
                structural = structural.filter(issue => issue.code !== 'oak-wxml-undeclared-data' && issue.code !== 'oak-wxml-undeclared-method');
            }
            for (const issue of body?.diagnostics || []) {
                const range = result?.mapRange(issue.start, issue.length);
                if (range) structural.push({ range, message: issue.message, code: issue.code, severity: issue.category === 1 ? 1 : issue.category === 0 ? 2 : 3, source: 'oak-assistant' });
            }
        } catch (error) {
            log(`Oak template TypeScript analysis failed for ${doc.uri}: ${String(error)}`);
            structural.push({ range: { start: new Position(0, 0), end: new Position(0, document.lineAt(0).text.length) },
                message: t('diagnostic.typeScriptServerCrashed', { error: String(error) }), code: 'oak-template-ts', severity: 1, source: 'oak-assistant' });
        }
        return structural;
    }

    async function request(method: string, doc: ZedDocument, params: { position?: lsp.Position; options?: lsp.FormattingOptions }) {
        const document = readDocument(doc);
        if (method === 'textDocument/formatting' && isXmlFormattingDocument(document)) {
            const source = formatXmlDocument(doc.text, { ...params.options, maxLineLength: settings?.()?.format?.maxLineLength });
            return source === undefined || source === doc.text ? [] : [{ range: { start: new Position(0, 0), end: document.positionAt(doc.text.length) }, newText: source }];
        }
        if (!isMpTemplateDocument(document)) return undefined;
        if (method === 'textDocument/semanticTokens/full') {
            const tokens = metadata.getAnalysis(document).semanticTokens.filter(({ range }) => range.start.line === range.end.line);
            const data: number[] = [];
            let previous = new Position(0, 0);
            for (const { range, tokenType } of [...tokens].sort((a, b) => a.range.start.line - b.range.start.line || a.range.start.character - b.range.start.character)) {
                const typeIndex = WXML_SEMANTIC_TOKEN_TYPES.indexOf(tokenType);
                if (typeIndex < 0 || range.start.character >= range.end.character) continue;
                data.push(range.start.line - previous.line, range.start.character - (range.start.line === previous.line ? previous.character : 0), range.end.character - range.start.character, typeIndex, 0);
                previous = range.start;
            }
            return { data };
        }
        if (method === 'textDocument/documentLink') {
            const analysis = metadata.getAnalysis(document);
            return analysis.resourceAnalysis.references.flatMap(ref => ref.filePath && fileSystem.existsSync(ref.filePath)
                ? [{ range: ref.range, target: pathToFileURL(ref.filePath).href }] : []);
        }
        const at = params.position;
        if (!at) return undefined;
        const position = new values.Position(at.line, at.character);
        if (method === 'textDocument/completion') {
            const builtin = provideCompletionItems(metadata, document, position);
            const native = isMetadataOnlyCompletionContext(metadata, document, position) ? undefined : await query(doc, 'completion', at);
            const items = new Map<string, lsp.CompletionItem>();
            for (const item of builtin?.items || []) items.set(typeof item.label === 'string' ? item.label : item.label.label, toCompletion(item));
            for (const item of (native?.body as { entries?: TypeScriptCompletionEntry[] } | undefined)?.entries || []) {
                const range = item.replacementSpan && native?.mapRange(item.replacementSpan.start, item.replacementSpan.length);
                items.set(item.name, { label: item.name, kind: CompletionItemKind.Property, sortText: item.sortText,
                    ...(range ? { textEdit: { range, newText: item.insertText || item.name } } : { insertText: item.insertText }) });
            }
            return { items: [...items.values()], isIncomplete: builtin?.isIncomplete || false };
        }
        if (method === 'textDocument/definition') {
            const native = await query(doc, 'definition', at);
            const definitions = (native?.body as { definitions?: TypeScriptDefinition[] } | undefined)?.definitions || [];
            const locations = definitions.flatMap(entry => {
                if (normalizePathKey(entry.fileName) === normalizePathKey(native?.virtual.fileName)) {
                    const range = native?.mapRange(entry.textSpan.start, entry.textSpan.length);
                    return range ? [{ uri: doc.uri, range }] : [];
                }
                const location = sourceLocation(entry);
                return location ? [location] : [];
            });
            if (locations.length) return locations;
            const result = provideDefinition(metadata, document, position);
            return result ? (Array.isArray(result) ? result : [result]).map(({ uri, range }) => ({ uri: uri.toString(), range })) : null;
        }
        if (method === 'textDocument/hover') {
            const native = await query(doc, 'hover', at);
            const body = native?.body as TypeScriptHoverResponse | undefined;
            if (body?.textSpan) {
                const range = native?.mapRange(body.textSpan.start, body.textSpan.length);
                const value = new MarkdownString();
                if (range && body.i18nDefinitions?.length) {
                    for (const entry of body.i18nDefinitions) {
                        const target = sourceLocation(entry);
                        if (target) value.appendMarkdown(`[${`${entry.locale}: ${entry.value}`.replace(/[\\[\]]/gu, '\\$&')}](${target.uri}#L${target.range.start.line + 1}C${target.range.start.character + 1})  \n`);
                    }
                } else if (range && body.displayParts?.length) value.appendCodeblock(body.displayParts.map(part => part.text).join(''), 'typescript');
                if (value.value) return { contents: { kind: MarkupKind.Markdown, value: value.value }, range };
            }
            const hover = provideHover(metadata, document, position);
            const content: unknown = hover?.contents;
            return content instanceof MarkdownString ? { contents: { kind: MarkupKind.Markdown, value: content.value }, range: hover?.range } : null;
        }
        return undefined;
    }

    return {
        request(method: string, doc: ZedDocument, params: { position?: lsp.Position; options?: lsp.FormattingOptions }) { return request(method, doc, params); },
        diagnostics,
        invalidate() { stale = true; virtualFiles.clear(); },
        capabilities: {
            documentFormattingProvider: true,
            documentLinkProvider: { resolveProvider: false },
            semanticTokensProvider: { legend: { tokenTypes: WXML_SEMANTIC_TOKEN_TYPES, tokenModifiers: [] }, full: true },
            completionProvider: { triggerCharacters: ['<', ' ', '-', ':', '.', '=', '"', "'"] },
        },
    };
}

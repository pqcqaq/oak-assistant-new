import * as fs from 'node:fs';
import * as vscode from 'vscode';
import type { CreateOakVirtualTsxOptions } from '@xuchangzju/oak-cli/lib/vscode/wechatMpTypeScript/virtualTsxCore';
import { requireOakCliExport } from '../../oak-cli-resolver';
import {
    isMpTemplateDocument,
    resolveSiblingOakComponentPathForProvider,
} from '../support/paths';
import { getMiniProgramTemplateProvider } from '../support/mini-program-provider';
import {
    TYPESCRIPT_EXTENSION_ID,
} from '../support/typescript-compatibility';
import {
    findNearestProjectRoot,
    writeDebugArtifacts,
} from '../support/debug-artifacts';
import {
    measurePerformance,
    measurePerformanceAsync,
    recordPerformance,
    startPerformance,
} from '../support/performance';
import type { DebugArtifactPaths } from '../support/debug-artifacts';
import { getOpenTagRangeAt } from './template-context';
import type { MetadataStore } from '../metadata/store';
import type {
    ComponentMetadata,
    OffsetRange,
    TypeScriptCompletionEntry,
    TypeScriptCompletionDetailsResponse,
    TypeScriptDefinition,
    TypeScriptDiagnostic,
    TypeScriptDisplayPart,
    TypeScriptHoverResponse,
    TypeScriptI18nDefinition,
    TypeScriptResponse,
    OakTypeScriptRuntime,
    VirtualTemplate,
} from '../types';

type RequestKind = 'completion' | 'completionDetails' | 'hover' | 'definition' | 'diagnostics';

export interface TemplateRequestArguments {
    scriptFileName: string;
    virtualFileName: string;
    virtualCode: string;
    projectRootPath: string;
    sourceContextTypeName?: string;
    fallbackContextTypeName?: string;
    kind: RequestKind;
    position?: number;
    entryName?: string;
    includeVirtualCode: boolean;
}

interface TemplateResponseBody {
    entries?: TypeScriptCompletionEntry[];
    definitions?: TypeScriptDefinition[];
    textSpan?: { start: number; length: number };
    displayParts?: TypeScriptDisplayPart[];
    documentation?: TypeScriptDisplayPart[];
    tags?: Array<{ name: string; text?: string | TypeScriptDisplayPart[] }>;
    diagnostics?: TypeScriptDiagnostic[];
    virtualCode?: string;
    i18nDefinitions?: TypeScriptI18nDefinition[];
}

interface TemplateRequestResult {
    body?: TemplateResponseBody | TypeScriptDiagnostic[];
    virtual: VirtualTemplate;
}

interface CachedVirtual {
    debugWritten: boolean;
    scriptFileName: string;
    version?: number;
    virtual: VirtualTemplate;
}

interface CompletionDetailsRequest {
    document: vscode.TextDocument;
    entryName: string;
    position: vscode.Position;
    version?: number;
}

interface TypeScriptServiceOptions {
    metadataStore: MetadataStore;
    diagnosticsCollection: vscode.DiagnosticCollection;
    enabled?: boolean;
    transport?: {
        createVirtual(options: CreateOakVirtualTsxOptions): Promise<VirtualTemplate>;
        templateRequest(command: string, args: TemplateRequestArguments): Promise<TypeScriptResponse>;
    };
    onDebugArtifacts?: (artifacts: DebugArtifactPaths, document: vscode.TextDocument) => void;
    onDebugError?: (error: unknown, document: vscode.TextDocument) => void;
    onError?: (error: unknown, document: vscode.TextDocument) => void;
}

function loadOakTypeScriptRuntime(): OakTypeScriptRuntime {
    return requireOakCliExport<OakTypeScriptRuntime>('mini-program/runtime');
}

function normalizeFileName(fileName: string | undefined): string {
    const normalized = String(fileName || '').replace(/\\/gu, '/');
    return /^[A-Za-z]:\//u.test(normalized)
        ? normalized.toLowerCase()
        : normalized;
}

function getScriptFileName(
    metadataStore: MetadataStore,
    document: vscode.TextDocument
): string | undefined {
    const metadata = metadataStore.getTemplateSymbols(document);
    if (metadata?.scriptPath && fs.existsSync(metadata.scriptPath)) {
        return metadata.scriptPath;
    }
    return resolveSiblingOakComponentPathForProvider(
        document.uri.fsPath,
        getMiniProgramTemplateProvider(document)
    )
        .find((candidate) => fs.existsSync(candidate));
}

function getComponentDescriptors(
    metadataStore: MetadataStore,
    document: vscode.TextDocument
): ComponentMetadata[] {
    const byTag = new Map<string, ComponentMetadata>();
    metadataStore.getComponents(document).forEach((component) => {
        const tagName = component.originalTagName || component.tagName;
        if (!tagName || byTag.has(tagName)) {
            return;
        }
        byTag.set(tagName, {
            componentKind: component.componentKind,
            externalClasses: component.externalClasses || [],
            // OakComponent props come from the imported component type. Keep
            // metadata props only as a native WeChat Component fallback.
            props: component.componentKind === 'native'
                ? component.props || []
                : [],
            sourcePath: component.sourcePath || component.componentPath,
            tagName,
        });
    });
    return Array.from(byTag.values());
}

function resolveTemplateProjectRootPath(
    templateFileName: string,
    workspaceRootPath?: string
): string {
    return findNearestProjectRoot(templateFileName, workspaceRootPath);
}

function getTemplateProjectRootPath(document: vscode.TextDocument): string {
    return resolveTemplateProjectRootPath(
        document.uri.fsPath,
        vscode.workspace.getWorkspaceFolder(document.uri)?.uri.fsPath
    );
}

function getMappedKind(
    virtual: VirtualTemplate,
    sourceOffset: number
): string | undefined {
    return virtual.sourceMap.mappings.find((mapping) => {
        const sourceEnd = mapping.sourceStart + mapping.sourceLength;
        return sourceOffset >= mapping.sourceStart && sourceOffset <= sourceEnd;
    })?.kind;
}

function completionKind(kind: string | undefined): vscode.CompletionItemKind {
    const kinds = vscode.CompletionItemKind;
    switch (kind) {
        case 'class': return kinds.Class;
        case 'const': return kinds.Constant;
        case 'enum': return kinds.Enum;
        case 'enum member': return kinds.EnumMember;
        case 'function': return kinds.Function;
        case 'interface': return kinds.Interface;
        case 'keyword': return kinds.Keyword;
        case 'method': return kinds.Method;
        case 'module': return kinds.Module;
        case 'property': return kinds.Property;
        case 'type': return kinds.TypeParameter;
        case 'var':
        case 'let':
        case 'local var':
            return kinds.Variable;
        default:
            return kinds.Field;
    }
}

function displayPartsToString(
    parts: TypeScriptDisplayPart[] | string | undefined
): string {
    if (typeof parts === 'string') {
        return parts;
    }
    return (Array.from(parts || []))
        .map((part) => part.text || '')
        .join('');
}

function escapeMarkdownLabel(value: string): string {
    return value.replace(/[\\\[\]]/gu, '\\$&');
}

async function appendI18nDefinitions(
    vscodeApi: typeof vscode,
    markdown: vscode.MarkdownString,
    definitions: TypeScriptI18nDefinition[] | undefined
): Promise<void> {
    for (const definition of definitions || []) {
        try {
            const uri = vscodeApi.Uri.file(definition.fileName);
            const targetDocument = await vscodeApi.workspace.openTextDocument(uri);
            const targetPosition = targetDocument.positionAt(definition.textSpan.start);
            const link = uri.with({
                fragment: `L${targetPosition.line + 1},${targetPosition.character + 1}`,
            });
            markdown.appendMarkdown(
                `[${escapeMarkdownLabel(`${definition.locale}: ${definition.value}`)}](${link.toString()})  \n`
            );
        } catch (_error) {
            markdown.appendMarkdown(
                `${definition.locale}: ${definition.value}  \n`
            );
        }
    }
}

function responseBody(
    response: TypeScriptResponse | undefined
): TemplateResponseBody | TypeScriptDiagnostic[] | undefined {
    return response && Object.prototype.hasOwnProperty.call(response, 'body')
        ? response.body
        : undefined;
}

function refineAssignmentRange(
    document: vscode.TextDocument,
    range: OffsetRange
): OffsetRange {
    const source = document.getText();
    const tail = source.slice(range.start, Math.min(source.length, range.start + 512));
    const attribute = /^[A-Za-z0-9_:@.-]+\s*=\s*(["'])([\s\S]*?)\1/u.exec(tail);
    if (!attribute) {
        return range;
    }
    const value = attribute[2];
    const valueRelativeStart = attribute[0].indexOf(value);
    const mustache = /^(\s*)\{\{([\s\S]*?)\}\}(\s*)$/u.exec(value);
    if (mustache) {
        const expression = mustache[2].trim();
        const innerLeading = mustache[2].length - mustache[2].trimStart().length;
        const start = range.start + valueRelativeStart + mustache[1].length + 2 + innerLeading;
        return {
            start,
            end: start + Math.max(expression.length, 1),
        };
    }
    return {
        start: range.start + valueRelativeStart,
        end: range.start + valueRelativeStart + Math.max(value.length, 1),
    };
}

function isInsideMustache(source: string, offset: number): boolean {
    const open = source.lastIndexOf('{{', offset);
    if (open < 0) {
        return false;
    }
    return source.lastIndexOf('}}', offset) < open;
}

function isInsideEventHandler(
    metadataStore: MetadataStore,
    document: vscode.TextDocument,
    sourceOffset: number
): boolean {
    return metadataStore.getAnalysis(document).wxmlAnalysis.eventHandlers.some((handler) => {
        const start = document.offsetAt(handler.range.start);
        const end = document.offsetAt(handler.range.end);
        return sourceOffset >= start && sourceOffset <= end;
    });
}

function writeProjectDebugArtifacts(
    document: vscode.TextDocument,
    virtual: VirtualTemplate,
    virtualCode: string
): DebugArtifactPaths {
    const workspaceRootPath = vscode.workspace
        .getWorkspaceFolder(document.uri)
        ?.uri.fsPath;
    return writeDebugArtifacts({
        source: document.getText(),
        templateFileName: document.uri.fsPath,
        virtual: {
            ...virtual,
            code: virtualCode,
        },
        workspaceRootPath,
    });
}

class OakTypeScriptTemplateService {
    readonly transport?: TypeScriptServiceOptions['transport'];
    readonly metadataStore: MetadataStore;
    readonly diagnosticsCollection: vscode.DiagnosticCollection;
    readonly enabled: boolean;
    readonly onDebugArtifacts?: TypeScriptServiceOptions['onDebugArtifacts'];
    readonly onDebugError?: TypeScriptServiceOptions['onDebugError'];
    readonly onError?: TypeScriptServiceOptions['onError'];
    readonly runtime: OakTypeScriptRuntime;
    readonly virtualByDocument = new Map<string, CachedVirtual>();
    readonly completionDetailsByItem = new WeakMap<
        vscode.CompletionItem,
        CompletionDetailsRequest
    >();
    readonly diagnosticTimers = new Map<string, ReturnType<typeof setTimeout>>();
    readonly diagnosticRequests = new Map<string, {
        promise: Promise<void>;
        version: number;
    }>();
    readonly scriptProjectInitializations = new Map<string, Promise<boolean>>();
    activationPromise?: Promise<boolean>;
    disposed = false;

    constructor({
        metadataStore,
        diagnosticsCollection,
        enabled = true,
        transport,
        onDebugArtifacts,
        onDebugError,
        onError,
    }: TypeScriptServiceOptions) {
        this.metadataStore = metadataStore;
        this.diagnosticsCollection = diagnosticsCollection;
        this.enabled = Boolean(enabled);
        this.transport = transport;
        this.onDebugArtifacts = onDebugArtifacts;
        this.onDebugError = onDebugError;
        this.onError = onError;
        this.runtime = loadOakTypeScriptRuntime();
    }

    dispose(): void {
        this.disposed = true;
        this.diagnosticTimers.forEach((timer) => clearTimeout(timer));
        this.diagnosticTimers.clear();
        this.diagnosticRequests.clear();
        this.scriptProjectInitializations.clear();
        this.virtualByDocument.clear();
        this.diagnosticsCollection.dispose();
    }

    clear(): void {
        this.virtualByDocument.clear();
        this.diagnosticRequests.clear();
        this.scriptProjectInitializations.clear();
    }

    isEnabled(): boolean {
        return this.enabled;
    }

    async ensureTypeScript(): Promise<boolean> {
        if (!this.enabled) {
            return false;
        }
        if (this.transport) return true;
        if (!this.activationPromise) {
            this.activationPromise = measurePerformanceAsync(
                'typescript.extension.activate',
                async () => {
                const extension = vscode.extensions.getExtension(TYPESCRIPT_EXTENSION_ID);
                if (!extension) {
                    return false;
                }
                await extension.activate();
                return true;
                }
            );
        }
        return this.activationPromise;
    }

    async ensureScriptProject(scriptFileName: string): Promise<boolean> {
        if (this.transport) return true;
        const key = normalizeFileName(scriptFileName);
        const cached = this.scriptProjectInitializations.get(key);
        if (cached) {
            return cached;
        }
        const initialization = measurePerformanceAsync(
            'typescript.script-project.initialize',
            async () => {
                const scriptDocument = await vscode.workspace.openTextDocument(
                    vscode.Uri.file(scriptFileName)
                );
                await vscode.commands.executeCommand(
                    'vscode.executeHoverProvider',
                    scriptDocument.uri,
                    scriptDocument.positionAt(0)
                );
                return true;
            }
        ).catch(() => false);
        this.scriptProjectInitializations.set(key, initialization);
        const initialized = await initialization;
        if (!initialized) {
            this.scriptProjectInitializations.delete(key);
        }
        return initialized;
    }

    async getVirtual(document: vscode.TextDocument): Promise<VirtualTemplate | undefined> {
        const key = normalizeFileName(document.uri.fsPath);
        const version = document.version;
        const cached = this.virtualByDocument.get(key);
        if (cached?.version === document.version) {
            recordPerformance('typescript.virtual.cache-hit', 0);
            return cached.virtual;
        }
        const scriptFileName = getScriptFileName(this.metadataStore, document);
        if (!scriptFileName) {
            return undefined;
        }
        const virtual = await measurePerformanceAsync('typescript.virtual.create', async () => {
            const options = {
                components: getComponentDescriptors(this.metadataStore, document),
                projectRootPath: getTemplateProjectRootPath(document),
                scriptFileName,
                source: document.getText(),
                templateFileName: document.uri.fsPath,
                templateSymbols: this.metadataStore.getTemplateSymbols(document),
            };
            return this.transport ? this.transport.createVirtual(options) : this.runtime.createOakVirtualTsx(options);
        });
        const value: CachedVirtual = {
            debugWritten: false,
            scriptFileName,
            version,
            virtual,
        };
        this.virtualByDocument.set(key, value);
        return virtual;
    }

    isDebugEnabled(document: vscode.TextDocument): boolean {
        return vscode.workspace.getConfiguration(
            'oak-assistant',
            document.uri
        ).get<boolean>('debug.enabled', false) === true;
    }

    writeDebugArtifacts(
        document: vscode.TextDocument,
        virtual: VirtualTemplate,
        virtualCode: string | undefined
    ): void {
        const key = normalizeFileName(document.uri.fsPath);
        const cached = this.virtualByDocument.get(key);
        if (
            !cached ||
            cached.virtual !== virtual ||
            cached.version !== document.version ||
            cached.debugWritten
        ) {
            return;
        }
        if (!this.isDebugEnabled(document) || !virtualCode) {
            return;
        }
        try {
            const artifacts = writeProjectDebugArtifacts(
                document,
                virtual,
                virtualCode
            );
            cached.debugWritten = true;
            this.onDebugArtifacts?.(artifacts, document);
        } catch (error) {
            this.onDebugError?.(error, document);
        }
    }

    async request(
        document: vscode.TextDocument,
        kind: RequestKind,
        position?: vscode.Position,
        entryName?: string
    ): Promise<TemplateRequestResult | undefined> {
        const finishRequest = startPerformance(`typescript.request.${kind}.total`);
        try {
            if (!this.enabled || !isMpTemplateDocument(document)) {
                return undefined;
            }
            let virtual: VirtualTemplate | undefined;
            try {
                virtual = await this.getVirtual(document);
            } catch (error) {
                this.onError?.(error, document);
                return undefined;
            }
            if (!virtual) {
                return undefined;
            }
            const sourceOffset = position === undefined
                ? undefined
                : document.offsetAt(position);
            const insideMustache = sourceOffset !== undefined &&
                isInsideMustache(document.getText(), sourceOffset);
            const insideEventHandler = sourceOffset !== undefined &&
                isInsideEventHandler(this.metadataStore, document, sourceOffset);
            const mappedKind = sourceOffset === undefined
                ? undefined
                : getMappedKind(virtual, sourceOffset);
            const tag = mappedKind === 'tag' && position !== undefined
                ? getOpenTagRangeAt(document, position, { allowClosingTag: true })
                : undefined;
            const tagComponent = tag
                ? this.metadataStore.getComponent(document, tag.tagName)
                : undefined;
            const isOakComponentTag = mappedKind === 'tag' &&
                tagComponent?.componentKind !== 'native' &&
                Boolean(tagComponent?.sourcePath || tagComponent?.componentPath);
            const mappedTemplatePosition = mappedKind !== undefined && [
                'attribute',
                'attributeAnchor',
                'expression',
                'loop',
            ].includes(mappedKind) ||
                insideEventHandler || (
                    ['definition', 'hover'].includes(kind) && isOakComponentTag
                );
            if (
                sourceOffset !== undefined &&
                kind !== 'diagnostics' &&
                !insideMustache &&
                !mappedTemplatePosition
            ) {
                return undefined;
            }
            let generatedOffset = sourceOffset === undefined
                ? undefined
                : virtual.sourceMap.toGeneratedOffset(sourceOffset);
            if (
                generatedOffset === undefined &&
                kind === 'completion' &&
                insideMustache &&
                sourceOffset !== undefined
            ) {
                for (
                    let offset = sourceOffset - 1;
                    offset >= Math.max(0, sourceOffset - 64);
                    offset -= 1
                ) {
                    if (!/[A-Za-z0-9_$.]/u.test(document.getText().charAt(offset))) {
                        break;
                    }
                    const mapped = virtual.sourceMap.toGeneratedOffset(offset);
                    if (mapped !== undefined) {
                        generatedOffset = mapped + (sourceOffset - offset);
                        break;
                    }
                }
            }
            if (position !== undefined && generatedOffset === undefined) {
                return undefined;
            }
            try {
                if (!await this.ensureTypeScript()) {
                    return undefined;
                }
                const scriptFileName = getScriptFileName(this.metadataStore, document);
                if (!scriptFileName || !await this.ensureScriptProject(scriptFileName)) {
                    return undefined;
                }
                const projectRootPath = getTemplateProjectRootPath(document);
                const requestArgs = {
                    fallbackContextTypeName: virtual.fallbackContextTypeName,
                    includeVirtualCode: kind === 'diagnostics' && this.isDebugEnabled(document),
                    entryName,
                    kind,
                    position: generatedOffset,
                    projectRootPath,
                    scriptFileName,
                    sourceContextTypeName: virtual.sourceContextTypeName,
                    virtualCode: virtual.code,
                    virtualFileName: virtual.fileName,
                    provider: getMiniProgramTemplateProvider(document),
                };
                const response = await measurePerformanceAsync(
                    `typescript.request.${kind}.tsserver`,
                    () => this.transport
                        ? this.transport.templateRequest(this.runtime.OAK_WECHAT_MP_TS_REQUEST, requestArgs)
                        : Promise.resolve(vscode.commands.executeCommand<TypeScriptResponse>(
                        'typescript.tsserverRequest',
                        this.runtime.OAK_WECHAT_MP_TS_REQUEST,
                        requestArgs,
                        {
                            isAsync: true,
                            lowPriority: kind === 'diagnostics',
                        }
                    ))
                );
                const rawBody = responseBody(response);
                const diagnosticsResponse = kind === 'diagnostics' &&
                    rawBody &&
                    !Array.isArray(rawBody) &&
                    Array.isArray(rawBody.diagnostics)
                    ? rawBody
                    : undefined;
                if (diagnosticsResponse?.virtualCode) {
                    this.writeDebugArtifacts(
                        document,
                        virtual,
                        diagnosticsResponse.virtualCode
                    );
                }
                return {
                    body: diagnosticsResponse?.diagnostics || rawBody,
                    virtual,
                };
            } catch (error) {
                const scriptFileName = getScriptFileName(this.metadataStore, document);
                if (scriptFileName) {
                    this.scriptProjectInitializations.delete(
                        normalizeFileName(scriptFileName)
                    );
                }
                this.onError?.(error, document);
                return undefined;
            }
        } finally {
            finishRequest();
        }
    }

    async provideCompletionItems(
        document: vscode.TextDocument,
        position: vscode.Position
    ): Promise<vscode.CompletionList | undefined> {
        const result = await this.request(document, 'completion', position);
        if (!result || Array.isArray(result.body)) {
            return undefined;
        }
        const body = result.body;
        if (!body?.entries?.length) {
            return undefined;
        }
        const items = body.entries.map((entry: TypeScriptCompletionEntry) => {
            const item = new vscode.CompletionItem(
                entry.name,
                completionKind(entry.kind)
            );
            item.sortText = entry.sortText;
            if (entry.insertText) {
                item.insertText = entry.insertText;
            }
            if (entry.replacementSpan) {
                const range = result.virtual.sourceMap.toSourceRange(
                    entry.replacementSpan.start,
                    entry.replacementSpan.length
                );
                if (range) {
                    item.range = new vscode.Range(
                        document.positionAt(range.start),
                        document.positionAt(range.end)
                    );
                }
            }
            this.completionDetailsByItem.set(item, {
                document,
                entryName: entry.name,
                position,
                version: document.version,
            });
            return item;
        });
        return new vscode.CompletionList(items, false);
    }

    async resolveCompletionItem(
        item: vscode.CompletionItem
    ): Promise<vscode.CompletionItem> {
        const request = this.completionDetailsByItem.get(item);
        if (!request || request.version !== request.document.version) {
            return item;
        }
        const result = await this.request(
            request.document,
            'completionDetails',
            request.position,
            request.entryName
        );
        if (!result || Array.isArray(result.body)) {
            return item;
        }
        const body = result.body as TypeScriptCompletionDetailsResponse;
        const display = displayPartsToString(body.displayParts);
        if (display) {
            item.detail = display;
        }
        const documentation = displayPartsToString(body.documentation);
        if (documentation) {
            item.documentation = new vscode.MarkdownString(documentation);
        }
        return item;
    }

    async provideHover(
        document: vscode.TextDocument,
        position: vscode.Position
    ): Promise<vscode.Hover | undefined> {
        const result = await this.request(document, 'hover', position);
        if (!result || Array.isArray(result.body)) {
            return undefined;
        }
        const body = result.body;
        if (!body?.textSpan) {
            return undefined;
        }
        const sourceRange = result.virtual.sourceMap.toSourceRange(
            body.textSpan.start,
            body.textSpan.length
        );
        if (!sourceRange) {
            return undefined;
        }
        const markdown = new vscode.MarkdownString();
        const display = displayPartsToString(body.displayParts);
        if (display) {
            markdown.appendCodeblock(display, 'typescript');
        }
        const documentation = displayPartsToString(body.documentation);
        if (documentation) {
            markdown.appendMarkdown(`\n${documentation}`);
        }
        await appendI18nDefinitions(vscode, markdown, body.i18nDefinitions);
        (body.tags || []).forEach((tag) => {
            const text = typeof tag.text === 'string'
                ? tag.text
                : displayPartsToString(tag.text);
            markdown.appendMarkdown(`\n\n\`@${tag.name}\`${text ? ` ${text}` : ''}`);
        });
        return new vscode.Hover(
            markdown,
            new vscode.Range(
                document.positionAt(sourceRange.start),
                document.positionAt(sourceRange.end)
            )
        );
    }

    async provideDefinition(
        document: vscode.TextDocument,
        position: vscode.Position
    ): Promise<vscode.Location[] | undefined> {
        const result = await this.request(document, 'definition', position);
        if (!result || Array.isArray(result.body)) {
            return undefined;
        }
        const body = result.body;
        if (!body?.definitions?.length) {
            return undefined;
        }
        const locations: vscode.Location[] = [];
        for (const definition of body.definitions) {
            if (
                normalizeFileName(definition.fileName) ===
                normalizeFileName(result.virtual.fileName)
            ) {
                const sourceRange = result.virtual.sourceMap.toSourceRange(
                    definition.textSpan.start,
                    definition.textSpan.length
                );
                if (sourceRange) {
                    locations.push(new vscode.Location(
                        document.uri,
                        new vscode.Range(
                            document.positionAt(sourceRange.start),
                            document.positionAt(sourceRange.end)
                        )
                    ));
                }
                continue;
            }
            try {
                const uri = vscode.Uri.file(definition.fileName);
                const target = await vscode.workspace.openTextDocument(uri);
                locations.push(new vscode.Location(
                    uri,
                    new vscode.Range(
                        target.positionAt(definition.textSpan.start),
                        target.positionAt(
                            definition.textSpan.start + definition.textSpan.length
                        )
                    )
                ));
            } catch (error) {
                this.onError?.(error, document);
            }
        }
        return locations.length ? locations : undefined;
    }

    scheduleDiagnostics(
        document: vscode.TextDocument,
        delay = 220
    ): void {
        if (
            !this.enabled ||
            !document?.uri ||
            !isMpTemplateDocument(document) ||
            this.disposed
        ) {
            return;
        }
        const key = normalizeFileName(document.uri.fsPath);
        const existing = this.diagnosticTimers.get(key);
        if (existing) {
            clearTimeout(existing);
        }
        const timer = setTimeout(() => {
            this.diagnosticTimers.delete(key);
            void this.updateDiagnostics(document);
        }, delay);
        this.diagnosticTimers.set(key, timer);
    }

    deleteDiagnostics(document: vscode.TextDocument): void {
        const key = normalizeFileName(document.uri.fsPath);
        const timer = this.diagnosticTimers.get(key);
        if (timer) {
            clearTimeout(timer);
            this.diagnosticTimers.delete(key);
        }
        this.virtualByDocument.delete(key);
        this.diagnosticRequests.delete(key);
        this.diagnosticsCollection.delete(document.uri);
    }

    async updateDiagnostics(document: vscode.TextDocument): Promise<void> {
        const key = normalizeFileName(document.uri.fsPath);
        const version = document.version;
        const existing = this.diagnosticRequests.get(key);
        if (existing?.version === version) {
            recordPerformance('typescript.diagnostics.in-flight-hit', 0);
            await existing.promise;
            return;
        }
        const promise = this.updateDiagnosticsForVersion(document, version);
        const request = { promise, version };
        this.diagnosticRequests.set(key, request);
        try {
            await promise;
        } finally {
            if (this.diagnosticRequests.get(key) === request) {
                this.diagnosticRequests.delete(key);
            }
        }
    }

    async updateDiagnosticsForVersion(
        document: vscode.TextDocument,
        version: number
    ): Promise<void> {
        const result = await this.request(document, 'diagnostics');
        if (!result || document.version !== version || this.disposed) {
            return;
        }
        const body = Array.isArray(result.body) ? result.body : [];
        const diagnostics = body
            .flatMap((diagnostic) => {
            let sourceRange = result.virtual.sourceMap.toSourceRange(
                diagnostic.start,
                diagnostic.length,
                diagnostic.code === 2322 ? 'expression' : undefined
            );
            if (!sourceRange) {
                return [];
            }
            if (diagnostic.code === 2322) {
                sourceRange = refineAssignmentRange(document, sourceRange);
            }
            const severity = diagnostic.category === 1
                ? vscode.DiagnosticSeverity.Error
                : diagnostic.category === 0
                    ? vscode.DiagnosticSeverity.Warning
                    : diagnostic.category === 2
                        ? vscode.DiagnosticSeverity.Hint
                        : vscode.DiagnosticSeverity.Information;
            const value = new vscode.Diagnostic(
                new vscode.Range(
                    document.positionAt(sourceRange.start),
                    document.positionAt(sourceRange.end)
                ),
                diagnostic.message,
                severity
            );
            value.code = `TS${diagnostic.code}`;
            value.source = 'oak-assistant';
            value.tags = [
                ...(diagnostic.reportsDeprecated
                    ? [vscode.DiagnosticTag.Deprecated]
                    : []),
                ...(diagnostic.reportsUnnecessary
                    ? [vscode.DiagnosticTag.Unnecessary]
                    : []),
            ];
            return [value];
            });
        this.diagnosticsCollection.set(document.uri, diagnostics);
    }
}

export {
    OakTypeScriptTemplateService,
    displayPartsToString,
    getComponentDescriptors,
    getMappedKind,
    getScriptFileName,
    getTemplateProjectRootPath,
    isInsideMustache,
    loadOakTypeScriptRuntime,
    normalizeFileName,
    refineAssignmentRange,
    resolveTemplateProjectRootPath,
    writeProjectDebugArtifacts,
};

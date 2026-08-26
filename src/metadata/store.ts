import * as fs from 'node:fs';
import * as path from 'node:path';
import { t } from '../i18n';
import {
    BUILTIN_TAGS,
    BUILTIN_TAGS_BY_PROVIDER,
    OAK_RUNTIME_PROPS,
    OUTPUT_CHANNEL_NAME,
    TEMPLATE_AND_IMPORT_ATTRIBUTES,
    WXML_COMMON_ATTRIBUTES,
    ALIPAY_COMMON_ATTRIBUTES,
    WXML_DIRECTIVE_ATTRIBUTES,
    WXML_EVENT_BINDINGS,
    ALIPAY_DIRECTIVE_ATTRIBUTES,
    ALIPAY_EVENT_BINDINGS,
    ALIPAY_TEMPLATE_AND_IMPORT_ATTRIBUTES,
} from '../support/constants';
import {
    normalizePath,
    normalizePathKey,
} from '../support/paths';
import {
    findNearestDefaultMetadataPath,
    getConfiguredMetadataPaths,
    getWorkspaceFolder,
} from '../support/workspace';
import {
    findSiblingComponentConfigPath,
    loadConfiguredComponents,
} from './component-config';
import {
    measurePerformance,
    recordPerformance,
    startPerformance,
} from '../support/performance';
import type * as vscodeTypes from 'vscode';
import type {
    ComponentMetadata,
    ComponentProp,
    FileSystemLike,
    MetadataDocument,
    NativeTagMetadata,
    TemplateDocumentAnalysis,
    TemplateSymbols,
    VscodeApi,
    VscodeTextDocumentLike,
} from '../types';

interface RawRange {
    start: { line: number; character: number };
    end: { line: number; character: number };
}

interface MetadataStoreOptions {
    vscode: VscodeApi;
    context: vscodeTypes.ExtensionContext;
    analyzeDocument(document: VscodeTextDocumentLike): TemplateDocumentAnalysis;
    analysisDependencies?: Array<{ clear?(): void }>;
    onDidReload?: () => void;
    useOakComponentMetadata?: boolean;
    fileSystem?: FileSystemLike;
}

type NormalizedMetadataDocument = MetadataDocument & {
    templatesByPath: Map<string, TemplateSymbols>;
};

const BUILTIN_TAGS_BY_NAME = new Map<string, NativeTagMetadata>(
    BUILTIN_TAGS.map((tag) => [tag.name, tag])
);

const TEMPLATE_AND_IMPORT_ATTRIBUTES_BY_TAG = new Map<string, ComponentProp[]>();
[...TEMPLATE_AND_IMPORT_ATTRIBUTES, ...ALIPAY_TEMPLATE_AND_IMPORT_ATTRIBUTES]
    .forEach((attribute) => {
    (attribute.tags || []).forEach((tagName) => {
        if (!TEMPLATE_AND_IMPORT_ATTRIBUTES_BY_TAG.has(tagName)) {
            TEMPLATE_AND_IMPORT_ATTRIBUTES_BY_TAG.set(tagName, []);
        }
        TEMPLATE_AND_IMPORT_ATTRIBUTES_BY_TAG.get(tagName)?.push(attribute);
    });
    });

function isString(value: string | undefined): value is string {
    return typeof value === 'string' && value.length > 0;
}

function getFileMtime(
    fileSystem: FileSystemLike,
    filePath: string
): number | undefined {
    try {
        return fileSystem.statSync?.(filePath)?.mtimeMs;
    } catch (_error) {
        return undefined;
    }
}

function loadMetadataFile(
    filePath: string,
    fileSystem: FileSystemLike = fs
): ComponentMetadata[] {
    return loadMetadataDocument(filePath, fileSystem).components;
}

function loadMetadataDocument(
    filePath: string,
    fileSystem: FileSystemLike = fs
): MetadataDocument {
    if (!filePath || !fileSystem.existsSync(filePath)) {
        return {
            components: [],
            templates: [],
        };
    }

    try {
        const json = JSON.parse(
            fileSystem.readFileSync?.(filePath, 'utf8') || '{}'
        ) as Partial<MetadataDocument>;
        return {
            components: Array.isArray(json?.components) ? json.components : [],
            templates: Array.isArray(json?.templates) ? json.templates : [],
            version: json?.version,
        };
    } catch (error) {
        console.warn(`[oak-assistant] ${t('log.metadataReadFailed', {
            error: error instanceof Error ? error.message : String(error),
            file: filePath,
        })}`);
        return {
            components: [],
            templates: [],
        };
    }
}

function createMetadataRange(
    vscode: VscodeApi,
    rawRange: RawRange | vscodeTypes.Range | undefined
): vscodeTypes.Range | undefined {
    if (!rawRange?.start || !rawRange?.end) {
        return undefined;
    }
    return new vscode.Range(
        rawRange.start.line,
        rawRange.start.character,
        rawRange.end.line,
        rawRange.end.character
    );
}

function normalizeTemplateSymbolEntries(
    vscode: VscodeApi,
    entries: TemplateSymbols['data']
) {
    return Array.from(entries || [])
        .filter((entry) => entry?.name)
        .map((entry) => ({
            name: entry.name,
            type: entry.type || 'unknown',
            range: createMetadataRange(vscode, entry.range),
        }));
}

function normalizeTemplateMetadata(
    vscode: VscodeApi,
    templates: TemplateSymbols[] | undefined
): Map<string, TemplateSymbols> {
    const byTemplatePath = new Map<string, TemplateSymbols>();
    Array.from(templates || []).forEach((template) => {
        if (!template?.templatePath) {
            return;
        }
        byTemplatePath.set(normalizePathKey(template.templatePath), {
            ...template,
            templatePath: normalizePath(template.templatePath),
            scriptPath: template.scriptPath
                ? normalizePath(template.scriptPath)
                : undefined,
            data: normalizeTemplateSymbolEntries(vscode, template.data),
            properties: normalizeTemplateSymbolEntries(vscode, template.properties),
            methods: normalizeTemplateSymbolEntries(vscode, template.methods),
            formData: normalizeTemplateSymbolEntries(vscode, template.formData),
        });
    });
    return byTemplatePath;
}

function createComponentAliases(component: ComponentMetadata): string[] {
    return Array.from(
        new Set([
            component.tagName,
            String(component.tagName || '').toLowerCase(),
        ].filter(isString))
    );
}

function createPropAliases(prop: ComponentProp): string[] {
    return Array.from(
        new Set([
            prop.name,
            prop.kebabName,
        ].filter(isString))
    );
}

function createPropCompletionNames(prop: ComponentProp): string[] {
    return Array.from(
        new Set([
            prop.name,
        ].filter(Boolean))
    );
}

function createBuiltinAttributeProp(attribute: ComponentProp): ComponentProp {
    return {
        name: attribute.name,
        type: attribute.type || 'attribute',
        source: attribute.detail || t('source.wxmlBuiltin'),
        builtin: true,
        documentation: attribute.documentation,
        snippet: attribute.snippet,
        values: attribute.values || [],
    };
}

function getBuiltinTag(tagName: string, provider: 'wechat' | 'alipay' = 'wechat'): NativeTagMetadata | undefined {
    return provider === 'alipay'
        ? BUILTIN_TAGS_BY_PROVIDER.alipay.find((tag) => tag.name === tagName)
        : BUILTIN_TAGS_BY_NAME.get(tagName);
}

function getBuiltinAttributesForTag(tagName: string, provider?: 'wechat' | 'alipay'): ComponentProp[] {
    const attributes: ComponentProp[] = provider === 'alipay'
        ? [
            ...ALIPAY_COMMON_ATTRIBUTES,
            ...ALIPAY_DIRECTIVE_ATTRIBUTES,
            ...ALIPAY_EVENT_BINDINGS,
            ...ALIPAY_TEMPLATE_AND_IMPORT_ATTRIBUTES,
        ]
        : [
        ...WXML_COMMON_ATTRIBUTES,
        ...WXML_DIRECTIVE_ATTRIBUTES,
        ...WXML_EVENT_BINDINGS,
        ...(provider ? [] : ALIPAY_DIRECTIVE_ATTRIBUTES),
        ...(provider ? [] : ALIPAY_EVENT_BINDINGS),
        ...(provider ? [] : ALIPAY_TEMPLATE_AND_IMPORT_ATTRIBUTES),
        ];
    const builtinTag = getBuiltinTag(tagName, provider);
    if (builtinTag?.attributes?.length) {
        attributes.push(...builtinTag.attributes);
    }
    const tagSpecific = provider === 'alipay'
        ? undefined
        : TEMPLATE_AND_IMPORT_ATTRIBUTES_BY_TAG.get(tagName);
    if (tagSpecific?.length) {
        attributes.push(...tagSpecific);
    }
    return attributes.map(createBuiltinAttributeProp);
}

function getComponentPropsForEditor(component: ComponentMetadata): ComponentProp[] {
    const props: ComponentProp[] = [];
    const seen = new Set<string>();
    const componentKind = component?.componentKind === 'native'
        ? 'native'
        : 'oak';
    const componentSource = componentKind === 'native'
        ? t('source.wechatComponent')
        : t('source.oakComponent');

    (component.props || []).forEach((prop) => {
        if (!prop?.name || seen.has(prop.name)) {
            return;
        }
        props.push({
            ...prop,
            source: prop.source || componentSource,
        });
        seen.add(prop.name);
    });

    if (componentKind === 'oak') {
        OAK_RUNTIME_PROPS.forEach((prop) => {
            if (seen.has(prop.name)) {
                return;
            }
            props.push(prop);
            seen.add(prop.name);
        });
    }

    return props;
}

function getComponentEventNames(component: ComponentMetadata | undefined): string[] {
    return Array.from(new Set(
        (component?.events || []).flatMap((event) => {
            const name = typeof event === 'string' ? event : event?.name;
            return name ? [name] : [];
        })
    ));
}

function getComponentEventBindingNames(
    eventName: string,
    provider: 'wechat' | 'alipay' = 'wechat'
): string[] {
    if (provider === 'alipay') {
        const normalized = eventName.charAt(0).toUpperCase() + eventName.slice(1);
        return [`on${normalized}`, `catch${normalized}`];
    }
    return [
        'bind',
        'bind:',
        'catch',
        'catch:',
        'mut-bind:',
        'capture-bind:',
        'capture-catch:',
    ].map((prefix) => `${prefix}${eventName}`);
}

function createComponentEventProps(
    component: ComponentMetadata | undefined,
    provider: 'wechat' | 'alipay' = 'wechat'
): ComponentProp[] {
    return getComponentEventNames(component).flatMap((eventName) => (
        getComponentEventBindingNames(eventName, provider).map((name) => {
            return {
                name,
                type: 'event',
                source: provider === 'alipay'
                    ? t('source.alipayComponent')
                    : t('source.wechatComponent'),
                documentation: t('event.customDocumentation', { event: eventName }),
                snippet: `${name}="\${1:handlerName}"`,
            };
        })
    ));
}

function getComponentPropsWithBuiltins(
    component: ComponentMetadata | undefined,
    tagName: string,
    provider?: 'wechat' | 'alipay'
): ComponentProp[] {
    const props = component ? getComponentPropsForEditor(component) : [];
    const seen = new Set(props.map((prop) => prop.name));

    createComponentEventProps(component, provider || 'wechat').forEach((prop) => {
        if (!seen.has(prop.name)) {
            props.push(prop);
            seen.add(prop.name);
        }
    });

    getBuiltinAttributesForTag(
        tagName,
        provider
    ).forEach((prop) => {
        if (!seen.has(prop.name)) {
            props.push(prop);
            seen.add(prop.name);
        }
    });

    return props;
}

function normalizeMetadataComponents(
    components: ComponentMetadata[]
): Map<string, ComponentMetadata> {
    const byTagName = new Map<string, ComponentMetadata>();

    components.forEach((component) => {
        if (!component?.tagName) {
            return;
        }

        createComponentAliases(component).forEach((tagName) => {
            byTagName.set(tagName, {
                ...component,
                tagName,
                originalTagName: component.tagName,
                componentKind: component.componentKind === 'native'
                    ? 'native'
                    : 'oak',
                props: Array.isArray(component.props) ? component.props : [],
            });
        });
    });

    return byTagName;
}

function mergeComponentMaps(
    primary: Map<string, ComponentMetadata>,
    fallback: Map<string, ComponentMetadata>
): Map<string, ComponentMetadata> {
    const merged = new Map(fallback);
    primary.forEach((component, tagName) => {
        const fallbackComponent = merged.get(tagName);
        const events = Array.isArray(component.events) && component.events.length
            ? component.events
            : fallbackComponent?.events;
        merged.set(tagName, events
            ? { ...fallbackComponent, ...component, events }
            : component);
    });
    return merged;
}

class MetadataStore {
    readonly vscode: VscodeApi;
    readonly context: vscodeTypes.ExtensionContext;
    readonly fileSystem: FileSystemLike;
    readonly analyzeDocument: (document: VscodeTextDocumentLike) => TemplateDocumentAnalysis;
    readonly analysisDependencies: Array<{ clear?(): void }>;
    onDidReload?: () => void;
    readonly useOakComponentMetadata: boolean;
    readonly byWorkspace = new Map<string, Map<string, ComponentMetadata>>();
    readonly byFile = new Map<string, Map<string, ComponentMetadata>>();
    readonly fileMetadataPaths = new Map<string, string>();
    readonly metadataDocuments = new Map<string, NormalizedMetadataDocument>();
    readonly configuredComponentsByFile = new Map<string, {
        configFilePath: string;
        dependencyMtimes: Map<string, number | undefined>;
        mtimeMs?: number;
        components: Map<string, ComponentMetadata>;
    }>();
    watchers: vscodeTypes.FileSystemWatcher[] = [];
    readonly analysisByFile = new Map<string, {
        version?: number;
        analysis: TemplateDocumentAnalysis;
    }>();
    readonly output: vscodeTypes.OutputChannel;

    constructor({
        vscode,
        context,
        analyzeDocument,
        analysisDependencies = [],
        onDidReload = undefined,
        useOakComponentMetadata = false,
        fileSystem = fs,
    }: MetadataStoreOptions) {
        this.vscode = vscode;
        this.context = context;
        this.fileSystem = fileSystem;
        this.analyzeDocument = analyzeDocument;
        this.analysisDependencies = analysisDependencies;
        this.onDidReload = onDidReload;
        this.useOakComponentMetadata = useOakComponentMetadata;
        this.output = vscode.window.createOutputChannel(OUTPUT_CHANNEL_NAME);
        this.context.subscriptions.push(this.output);
    }

    dispose(): void {
        this.watchers.forEach((watcher) => watcher.dispose());
        this.watchers = [];
    }

    reload(): void {
        const finish = startPerformance('metadata.reload');
        try {
            this.dispose();
            this.byWorkspace.clear();
            this.byFile.clear();
            this.fileMetadataPaths.clear();
            this.metadataDocuments.clear();
            this.configuredComponentsByFile.clear();
            this.invalidateAnalysis();

            (this.vscode.workspace.workspaceFolders || []).forEach((folder) => {
                const metadataPaths = getConfiguredMetadataPaths(this.vscode, folder);
                const components = metadataPaths.flatMap((filePath) => (
                    this.getMetadataDocument(filePath).components
                ));
                this.byWorkspace.set(
                    folder.uri.toString(),
                    normalizeMetadataComponents(components)
                );
                this.output.appendLine(
                    `[${t('log.metadata')}] ${t('log.metadataWorkspace', {
                        count: components.length,
                        files: metadataPaths.join('; '),
                        workspace: folder.uri.fsPath,
                    })}`
                );
                this.watchMetadataFiles(folder);
            });
            this.onDidReload?.();
        } finally {
            finish();
        }
    }

    invalidateAnalysis(): void {
        this.analysisByFile.clear();
        this.analysisDependencies.forEach((dependency) => {
            dependency?.clear?.();
        });
    }

    watchMetadataFiles(folder: vscodeTypes.WorkspaceFolder): void {
        getConfiguredMetadataPaths(this.vscode, folder).forEach((filePath) => {
            const watcher = this.vscode.workspace.createFileSystemWatcher(
                new this.vscode.RelativePattern(
                    folder,
                    normalizePath(path.relative(folder.uri.fsPath, filePath))
                )
            );
            watcher.onDidCreate(() => this.reload());
            watcher.onDidChange(() => this.reload());
            watcher.onDidDelete(() => this.reload());
            this.context.subscriptions.push(watcher);
            this.watchers.push(watcher);
        });
    }

    getComponent(
        document: VscodeTextDocumentLike,
        tagName: string
    ): ComponentMetadata | undefined {
        return this.getComponentsByTag(document).get(tagName);
    }

    getComponentTagNames(document: VscodeTextDocumentLike): string[] {
        const template = this.getTemplateSymbols(document);
        if (Array.isArray(template?.usingComponents)) {
            const folder = getWorkspaceFolder(this.vscode, document);
            const configured = this.getConfiguredComponentsByTag(document, folder);
            return Array.from(new Set([
                ...template.usingComponents.filter(Boolean),
                ...Array.from(configured.values()).map((component) => (
                    component.originalTagName || component.tagName
                )),
            ].filter(Boolean)));
        }
        return Array.from(new Set<ComponentMetadata>(
            this.getUnscopedComponentsByTag(document).values()
        )).map((component) => component.originalTagName || component.tagName);
    }

    getComponents(document: VscodeTextDocumentLike): ComponentMetadata[] {
        return Array.from(this.getComponentsByTag(document).values());
    }

    getComponentsByTag(
        document: VscodeTextDocumentLike
    ): Map<string, ComponentMetadata> {
        const components = this.getUnscopedComponentsByTag(document);
        const template = this.getTemplateSymbols(document);
        if (!Array.isArray(template?.usingComponents)) {
            return components;
        }
        const folder = getWorkspaceFolder(this.vscode, document);
        const configured = this.getConfiguredComponentsByTag(document, folder);
        const scopedTagNames = new Set([
            ...template.usingComponents,
            ...Array.from(configured.values()).map((component) => (
                component.originalTagName || component.tagName
            )),
        ]);
        const scoped = new Map<string, ComponentMetadata>();
        scopedTagNames.forEach((tagName) => {
            const component = components.get(tagName);
            if (component) {
                scoped.set(tagName, component);
            }
        });
        return scoped;
    }

    getUnscopedComponentsByTag(
        document: VscodeTextDocumentLike
    ): Map<string, ComponentMetadata> {
        const folder = getWorkspaceFolder(this.vscode, document);
        const configuredComponents = this.getConfiguredComponentsByTag(
            document,
            folder
        );
        const documentMetadata = this.getNearestDocumentMetadata(document, folder);
        if (documentMetadata) {
            return mergeComponentMaps(documentMetadata, configuredComponents);
        }

        if (!folder) {
            return configuredComponents;
        }

        return mergeComponentMaps(
            this.byWorkspace.get(folder.uri.toString()) || new Map(),
            configuredComponents
        );
    }

    getConfiguredComponentsByTag(
        document: VscodeTextDocumentLike,
        folder: vscodeTypes.WorkspaceFolder | undefined
    ): Map<string, ComponentMetadata> {
        if (!document?.uri?.fsPath) {
            return new Map();
        }
        const configFilePath = findSiblingComponentConfigPath(
            document.uri.fsPath,
            this.fileSystem
        );
        if (!configFilePath) {
            return new Map();
        }
        const cacheKey = normalizePath(document.uri.fsPath);
        const mtimeMs = getFileMtime(this.fileSystem, configFilePath);
        const cached = this.configuredComponentsByFile.get(cacheKey);
        if (
            cached?.configFilePath === configFilePath &&
            cached.mtimeMs === mtimeMs &&
            Array.from(cached.dependencyMtimes).every(([filePath, dependencyMtime]) => (
                getFileMtime(this.fileSystem, filePath) === dependencyMtime
            ))
        ) {
            return cached.components;
        }
        const components = normalizeMetadataComponents(
            loadConfiguredComponents(document.uri.fsPath, {
                fileSystem: this.fileSystem,
                workspaceRootPath: folder?.uri?.fsPath,
            })
        );
        this.configuredComponentsByFile.set(cacheKey, {
            components,
            configFilePath,
            dependencyMtimes: new Map(
                Array.from(components.values())
                    .flatMap((component) => component.watchFiles || [])
                    .map((filePath) => [
                        filePath,
                        getFileMtime(this.fileSystem, filePath),
                    ])
            ),
            mtimeMs,
        });
        return components;
    }

    getNearestDocumentMetadata(
        document: VscodeTextDocumentLike,
        folder: vscodeTypes.WorkspaceFolder | undefined
    ): Map<string, ComponentMetadata> | undefined {
        if (!document?.uri?.fsPath) {
            return undefined;
        }

        const cacheKey = normalizePath(document.uri.fsPath);
        if (this.byFile.has(cacheKey)) {
            return this.byFile.get(cacheKey);
        }

        const metadataPath = findNearestDefaultMetadataPath(
            document.uri.fsPath,
            folder,
            this.fileSystem
        );
        if (!metadataPath) {
            return undefined;
        }

        const components = this.getMetadataDocument(metadataPath).components;
        const normalizedComponents = normalizeMetadataComponents(components);
        this.byFile.set(cacheKey, normalizedComponents);
        this.fileMetadataPaths.set(cacheKey, metadataPath);
        this.output.appendLine(
            `[${t('log.metadata')}] ${t('log.metadataDocument', {
                count: components.length,
                document: document.uri.fsPath,
                file: metadataPath,
            })}`
        );
        return normalizedComponents;
    }

    getMetadataDocument(metadataPath: string): NormalizedMetadataDocument {
        const key = normalizePath(metadataPath);
        const cached = this.metadataDocuments.get(key);
        if (cached) {
            return cached;
        }
        const raw = loadMetadataDocument(metadataPath, this.fileSystem);
        const metadata = {
            ...raw,
            templatesByPath: normalizeTemplateMetadata(this.vscode, raw.templates),
        };
        this.metadataDocuments.set(key, metadata);
        return metadata;
    }

    getTemplateSymbols(document: VscodeTextDocumentLike): TemplateSymbols | undefined {
        if (!document?.uri?.fsPath) {
            return undefined;
        }
        const folder = getWorkspaceFolder(this.vscode, document);
        const metadataPath = findNearestDefaultMetadataPath(
            document.uri.fsPath,
            folder,
            this.fileSystem
        ) || (folder
            ? getConfiguredMetadataPaths(this.vscode, folder)
                .find((filePath) => this.fileSystem.existsSync(filePath))
            : undefined);
        if (!metadataPath) {
            return undefined;
        }
        this.fileMetadataPaths.set(normalizePath(document.uri.fsPath), metadataPath);
        return this.getMetadataDocument(metadataPath)
            .templatesByPath
            .get(normalizePathKey(document.uri.fsPath));
    }

    getStatus(document?: VscodeTextDocumentLike): string {
        const folder = document
            ? getWorkspaceFolder(this.vscode, document)
            : this.vscode.workspace.workspaceFolders?.[0];
        const components = document
            ? this.getComponents(document)
            : Array.from(this.byWorkspace.values())
                .flatMap((componentsByTag) => Array.from(componentsByTag.values()));
        const uniqueComponentCount = new Set(
            components.map((component) => component.sourcePath || component.componentPath || component.originalTagName || component.tagName)
        ).size;
        const cacheKey = document?.uri?.fsPath ? normalizePath(document.uri.fsPath) : undefined;
        const metadataPaths = new Set<string>([
            cacheKey ? this.fileMetadataPaths.get(cacheKey) : undefined,
            ...(folder ? getConfiguredMetadataPaths(this.vscode, folder) : []),
        ].filter(isString));

        return [
            t('status.components', { count: uniqueComponentCount }),
            ...Array.from(metadataPaths).map((filePath) => (
                `${filePath} (${t(this.fileSystem.existsSync(filePath)
                    ? 'common.exists'
                    : 'common.missing')})`
            )),
        ].join('\n');
    }

    getAnalysis(document: VscodeTextDocumentLike): TemplateDocumentAnalysis {
        if (!document?.uri?.fsPath) {
            return {
                diagnostics: [],
                semanticTokens: [],
                wxmlAnalysis: {
                    diagnostics: [],
                    bindings: [],
                    localReferences: [],
                    classReferences: [],
                    eventHandlers: [],
                    imports: [],
                    includes: [],
                    wxsModules: [],
                    templateDefinitions: [],
                    templateUsages: [],
                    semanticTokens: [],
                },
                referenceAnalysis: { diagnostics: [] },
                resourceAnalysis: { diagnostics: [], references: [] },
                componentAnalysis: {
                    propertyNames: [],
                    dataFieldNames: [],
                    methodNames: [],
                    formDataKeys: [],
                    propertyEntries: [],
                    dataEntries: [],
                    methodEntries: [],
                    formDataEntries: [],
                },
                linking: {
                    boundDataExpressions: [],
                    eventHandlers: [],
                    undeclaredData: [],
                    unresolved: [],
                },
            };
        }

        const cacheKey = normalizePath(document.uri.fsPath);
        const documentVersion = typeof document.version === 'number' ? document.version : undefined;
        const cached = this.analysisByFile.get(cacheKey);
        if (cached && cached.version === documentVersion) {
            recordPerformance('metadata.analysis.cache-hit', 0);
            return cached.analysis;
        }

        const analysis = measurePerformance(
            'metadata.analysis.cache-miss',
            () => this.analyzeDocument(document)
        );
        this.analysisByFile.set(cacheKey, {
            version: documentVersion,
            analysis,
        });
        return analysis;
    }
}

export {
    MetadataStore,
    createBuiltinAttributeProp,
    createComponentAliases,
    createPropAliases,
    createPropCompletionNames,
    getComponentEventBindingNames,
    getComponentEventNames,
    findNearestDefaultMetadataPath,
    getBuiltinTag,
    getComponentPropsForEditor,
    getComponentPropsWithBuiltins,
    getConfiguredMetadataPaths,
    getWorkspaceFolder,
    loadMetadataFile,
    loadMetadataDocument,
    normalizeMetadataComponents,
    normalizeTemplateMetadata,
};

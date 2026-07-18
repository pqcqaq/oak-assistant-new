'use strict';

const fs = require('fs');
const path = require('path');
const {
    BUILTIN_TAGS,
    OAK_RUNTIME_PROPS,
    OUTPUT_CHANNEL_NAME,
    TEMPLATE_AND_IMPORT_ATTRIBUTES,
    WXML_COMMON_ATTRIBUTES,
    WXML_DIRECTIVE_ATTRIBUTES,
    WXML_EVENT_BINDINGS,
} = require('../support/constants');
const {
    normalizePath,
    normalizePathKey,
} = require('../support/paths');
const {
    findNearestDefaultMetadataPath,
    getConfiguredMetadataPaths,
    getWorkspaceFolder,
} = require('../support/workspace');
const { t } = require('../i18n');

const BUILTIN_TAGS_BY_NAME = new Map<string, any>(
    BUILTIN_TAGS.map((tag) => [tag.name, tag])
);

const TEMPLATE_AND_IMPORT_ATTRIBUTES_BY_TAG = new Map<string, any[]>();
TEMPLATE_AND_IMPORT_ATTRIBUTES.forEach((attribute) => {
    (attribute.tags || []).forEach((tagName) => {
        if (!TEMPLATE_AND_IMPORT_ATTRIBUTES_BY_TAG.has(tagName)) {
            TEMPLATE_AND_IMPORT_ATTRIBUTES_BY_TAG.set(tagName, []);
        }
        TEMPLATE_AND_IMPORT_ATTRIBUTES_BY_TAG.get(tagName).push(attribute);
    });
});

function loadMetadataFile(filePath, fileSystem = fs) {
    return loadMetadataDocument(filePath, fileSystem).components;
}

function loadMetadataDocument(filePath, fileSystem = fs) {
    if (!filePath || !fileSystem.existsSync(filePath)) {
        return {
            components: [],
            templates: [],
        };
    }

    try {
        const json = JSON.parse(fileSystem.readFileSync(filePath, 'utf8'));
        return {
            components: Array.isArray(json?.components) ? json.components : [],
            templates: Array.isArray(json?.templates) ? json.templates : [],
            version: json?.version,
        };
    } catch (err) {
        console.warn(`[oak-wechat-mp-xml] ${t('log.metadataReadFailed', {
            error: err.message,
            file: filePath,
        })}`);
        return {
            components: [],
            templates: [],
        };
    }
}

function createMetadataRange(vscode, rawRange) {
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

function normalizeTemplateSymbolEntries(vscode, entries) {
    return (Array.from(entries || []) as any[])
        .filter((entry) => entry?.name)
        .map((entry) => ({
            name: entry.name,
            type: entry.type || 'unknown',
            range: createMetadataRange(vscode, entry.range),
        }));
}

function normalizeTemplateMetadata(vscode, templates) {
    const byTemplatePath = new Map();
    (Array.from(templates || []) as any[]).forEach((template) => {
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

function createComponentAliases(component) {
    return Array.from(
        new Set([
            component.tagName,
            String(component.tagName || '').toLowerCase(),
        ].filter(Boolean))
    );
}

function createPropAliases(prop) {
    return Array.from(
        new Set([
            prop.name,
            prop.kebabName,
        ].filter(Boolean))
    );
}

function createPropCompletionNames(prop) {
    return Array.from(
        new Set([
            prop.name,
        ].filter(Boolean))
    );
}

function createBuiltinAttributeProp(attribute) {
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

function getBuiltinTag(tagName) {
    return BUILTIN_TAGS_BY_NAME.get(tagName);
}

function getBuiltinAttributesForTag(tagName) {
    const attributes = [
        ...WXML_COMMON_ATTRIBUTES,
        ...WXML_DIRECTIVE_ATTRIBUTES,
        ...WXML_EVENT_BINDINGS,
    ];
    const builtinTag = getBuiltinTag(tagName);
    if (builtinTag?.attributes?.length) {
        attributes.push(...builtinTag.attributes);
    }
    const tagSpecific = TEMPLATE_AND_IMPORT_ATTRIBUTES_BY_TAG.get(tagName);
    if (tagSpecific?.length) {
        attributes.push(...tagSpecific);
    }
    return attributes.map(createBuiltinAttributeProp);
}

function getComponentPropsForEditor(component) {
    const props = [];
    const seen = new Set();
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

function getComponentPropsWithBuiltins(component, tagName) {
    const props = component ? getComponentPropsForEditor(component) : [];
    const seen = new Set(props.map((prop) => prop.name));

    getBuiltinAttributesForTag(tagName).forEach((prop) => {
        if (!seen.has(prop.name)) {
            props.push(prop);
            seen.add(prop.name);
        }
    });

    return props;
}

function normalizeMetadataComponents(components) {
    const byTagName = new Map();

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

class MetadataStore {
    [key: string]: any;

    constructor({
        vscode,
        context,
        analyzeDocument,
        analysisDependencies = [],
        onDidReload,
        useOakComponentMetadata = false,
        fileSystem = fs,
    }) {
        this.vscode = vscode;
        this.context = context;
        this.fileSystem = fileSystem;
        this.analyzeDocument = analyzeDocument;
        this.analysisDependencies = analysisDependencies;
        this.onDidReload = onDidReload;
        this.useOakComponentMetadata = useOakComponentMetadata;
        this.byWorkspace = new Map();
        this.byFile = new Map();
        this.fileMetadataPaths = new Map();
        this.metadataDocuments = new Map();
        this.watchers = [];
        this.analysisByFile = new Map();
        this.output = vscode.window.createOutputChannel(OUTPUT_CHANNEL_NAME);
        this.context.subscriptions.push(this.output);
    }

    dispose() {
        this.watchers.forEach((watcher) => watcher.dispose());
        this.watchers = [];
    }

    reload() {
        this.dispose();
        this.byWorkspace.clear();
        this.byFile.clear();
        this.fileMetadataPaths.clear();
        this.metadataDocuments.clear();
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
    }

    invalidateAnalysis() {
        this.analysisByFile.clear();
        this.analysisDependencies.forEach((dependency) => {
            dependency?.clear?.();
        });
    }

    watchMetadataFiles(folder) {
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

    getComponent(document, tagName) {
        return this.getComponentsByTag(document).get(tagName);
    }

    getComponentTagNames(document) {
        const template = this.getTemplateSymbols(document);
        if (Array.isArray(template?.usingComponents)) {
            return Array.from(new Set(template.usingComponents.filter(Boolean)));
        }
        return Array.from(new Set<any>(
            this.getUnscopedComponentsByTag(document).values()
        )).map((component) => component.originalTagName || component.tagName);
    }

    getComponents(document) {
        return Array.from(this.getComponentsByTag(document).values());
    }

    getComponentsByTag(document) {
        const components = this.getUnscopedComponentsByTag(document);
        const template = this.getTemplateSymbols(document);
        if (!Array.isArray(template?.usingComponents)) {
            return components;
        }
        const scoped = new Map();
        template.usingComponents.forEach((tagName) => {
            const component = components.get(tagName);
            if (component) {
                scoped.set(tagName, component);
            }
        });
        return scoped;
    }

    getUnscopedComponentsByTag(document) {
        const folder = getWorkspaceFolder(this.vscode, document);
        const documentMetadata = this.getNearestDocumentMetadata(document, folder);
        if (documentMetadata) {
            return documentMetadata;
        }

        if (!folder) {
            return new Map();
        }

        return this.byWorkspace.get(folder.uri.toString()) || new Map();
    }

    getNearestDocumentMetadata(document, folder) {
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

    getMetadataDocument(metadataPath) {
        const key = normalizePath(metadataPath);
        if (this.metadataDocuments.has(key)) {
            return this.metadataDocuments.get(key);
        }
        const raw = loadMetadataDocument(metadataPath, this.fileSystem);
        const metadata = {
            ...raw,
            templatesByPath: normalizeTemplateMetadata(this.vscode, raw.templates),
        };
        this.metadataDocuments.set(key, metadata);
        return metadata;
    }

    getTemplateSymbols(document) {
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

    getStatus(document) {
        const folder = document
            ? getWorkspaceFolder(this.vscode, document)
            : this.vscode.workspace.workspaceFolders?.[0];
        const components = document
            ? this.getComponents(document)
            : (Array.from(this.byWorkspace.values()) as any[])
                .flatMap((componentsByTag) => Array.from(componentsByTag.values()) as any[]);
        const uniqueComponentCount = new Set(
            components.map((component) => component.sourcePath || component.componentPath || component.originalTagName || component.tagName)
        ).size;
        const cacheKey = document?.uri?.fsPath ? normalizePath(document.uri.fsPath) : undefined;
        const metadataPaths = new Set([
            cacheKey ? this.fileMetadataPaths.get(cacheKey) : undefined,
            ...(folder ? getConfiguredMetadataPaths(this.vscode, folder) : []),
        ].filter(Boolean));

        return [
            t('status.components', { count: uniqueComponentCount }),
            ...Array.from(metadataPaths).map((filePath) => (
                `${filePath} (${t(this.fileSystem.existsSync(filePath)
                    ? 'common.exists'
                    : 'common.missing')})`
            )),
        ].join('\n');
    }

    getAnalysis(document) {
        if (!document?.uri?.fsPath) {
            return {
                diagnostics: [],
                semanticTokens: [],
            };
        }

        const cacheKey = normalizePath(document.uri.fsPath);
        const documentVersion = typeof document.version === 'number' ? document.version : undefined;
        const cached = this.analysisByFile.get(cacheKey);
        if (cached && cached.version === documentVersion) {
            return cached.analysis;
        }

        const analysis = this.analyzeDocument(document);
        this.analysisByFile.set(cacheKey, {
            version: documentVersion,
            analysis,
        });
        return analysis;
    }
}

module.exports = {
    MetadataStore,
    createBuiltinAttributeProp,
    createComponentAliases,
    createPropAliases,
    createPropCompletionNames,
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

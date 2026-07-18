'use strict';

const fs = require('fs');
const path = require('path');
const vscode = require('vscode');
const {
    isMpTemplateDocument,
    resolveSiblingOakComponentPath,
} = require('../support/paths');
const {
    TYPESCRIPT_EXTENSION_ID,
} = require('../support/typescript-compatibility');
const { writeDebugArtifacts } = require('../support/debug-artifacts');
const { getOpenTagRangeAt } = require('./template-context');

function loadOakTypeScriptRuntime() {
    const candidates = [
        path.resolve(
            __dirname,
            '..',
            '..',
            'oak-cli-lib',
            'vscode',
            'wechatMpTypeScript'
        ),
        path.resolve(
            __dirname,
            '..',
            '..',
            '..',
            '..',
            '..',
            'lib',
            'vscode',
            'wechatMpTypeScript'
        ),
    ];
    let lastError;
    for (const candidate of candidates) {
        try {
            return require(candidate);
        } catch (error) {
            const missingCandidate = error?.code === 'MODULE_NOT_FOUND'
                && String(error.message || '').includes(`'${candidate}'`);
            if (!missingCandidate) {
                throw error;
            }
            lastError = error;
        }
    }
    throw new Error(
        `Cannot load Oak WXML TypeScript runtime from: ${candidates.join(', ')}`,
        { cause: lastError }
    );
}

function normalizeFileName(fileName) {
    const normalized = String(fileName || '').replace(/\\/gu, '/');
    return /^[A-Za-z]:\//u.test(normalized)
        ? normalized.toLowerCase()
        : normalized;
}

function getScriptFileName(metadataStore, document) {
    const metadata = metadataStore.getTemplateSymbols(document);
    if (metadata?.scriptPath && fs.existsSync(metadata.scriptPath)) {
        return metadata.scriptPath;
    }
    return resolveSiblingOakComponentPath(document.uri.fsPath)
        .find((candidate) => fs.existsSync(candidate));
}

function getComponentDescriptors(metadataStore, document) {
    const byTag = new Map();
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

function getMappedKind(virtual, sourceOffset) {
    return virtual.sourceMap.mappings.find((mapping) => {
        const sourceEnd = mapping.sourceStart + mapping.sourceLength;
        return sourceOffset >= mapping.sourceStart && sourceOffset <= sourceEnd;
    })?.kind;
}

function completionKind(kind) {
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

function displayPartsToString(parts) {
    return Array.from(parts || []).map((part) => part.text || '').join('');
}

function responseBody(response) {
    return response && Object.prototype.hasOwnProperty.call(response, 'body')
        ? response.body
        : undefined;
}

function refineAssignmentRange(document, range) {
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

function isInsideMustache(source, offset) {
    const open = source.lastIndexOf('{{', offset);
    if (open < 0) {
        return false;
    }
    return source.lastIndexOf('}}', offset) < open;
}

class OakTypeScriptTemplateService {
    constructor({
        metadataStore,
        diagnosticsCollection,
        enabled = true,
        onDebugArtifacts,
        onDebugError,
        onError,
    }) {
        this.metadataStore = metadataStore;
        this.diagnosticsCollection = diagnosticsCollection;
        this.enabled = enabled;
        this.onDebugArtifacts = onDebugArtifacts;
        this.onDebugError = onDebugError;
        this.onError = onError;
        this.runtime = loadOakTypeScriptRuntime();
        this.virtualByDocument = new Map();
        this.diagnosticTimers = new Map();
        this.activationPromise = undefined;
        this.disposed = false;
    }

    dispose() {
        this.disposed = true;
        this.diagnosticTimers.forEach((timer) => clearTimeout(timer));
        this.diagnosticTimers.clear();
        this.virtualByDocument.clear();
        this.diagnosticsCollection.dispose();
    }

    clear() {
        this.virtualByDocument.clear();
    }

    isEnabled() {
        return this.enabled;
    }

    async ensureTypeScript() {
        if (!this.enabled) {
            return false;
        }
        if (!this.activationPromise) {
            this.activationPromise = (async () => {
                const extension = vscode.extensions.getExtension(TYPESCRIPT_EXTENSION_ID);
                if (!extension) {
                    return false;
                }
                await extension.activate();
                return true;
            })();
        }
        return this.activationPromise;
    }

    getVirtual(document) {
        const key = normalizeFileName(document.uri.fsPath);
        const cached = this.virtualByDocument.get(key);
        if (cached?.version === document.version) {
            return cached.virtual;
        }
        const scriptFileName = getScriptFileName(this.metadataStore, document);
        if (!scriptFileName) {
            return undefined;
        }
        const virtual = this.runtime.createOakVirtualTsx({
            components: getComponentDescriptors(this.metadataStore, document),
            projectRootPath: vscode.workspace.getWorkspaceFolder(document.uri)?.uri.fsPath,
            scriptFileName,
            source: document.getText(),
            templateFileName: document.uri.fsPath,
            templateSymbols: this.metadataStore.getTemplateSymbols(document),
        });
        const value = {
            debugWritten: false,
            scriptFileName,
            version: document.version,
            virtual,
        };
        this.virtualByDocument.set(key, value);
        return virtual;
    }

    isDebugEnabled(document) {
        return vscode.workspace.getConfiguration(
            'oak.wechatMpXml',
            document.uri
        ).get('debug.enabled', false) === true;
    }

    writeDebugArtifacts(document, virtual, virtualCode) {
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
            const workspaceRootPath = vscode.workspace
                .getWorkspaceFolder(document.uri)
                ?.uri.fsPath;
            const artifacts = writeDebugArtifacts({
                source: document.getText(),
                templateFileName: document.uri.fsPath,
                virtual: {
                    ...virtual,
                    code: virtualCode,
                },
                workspaceRootPath,
            });
            cached.debugWritten = true;
            this.onDebugArtifacts?.(artifacts, document);
        } catch (error) {
            this.onDebugError?.(error, document);
        }
    }

    async request(document, kind, position) {
        if (!this.enabled || !isMpTemplateDocument(document)) {
            return undefined;
        }
        const virtual = this.getVirtual(document);
        if (!virtual) {
            return undefined;
        }
        const sourceOffset = position === undefined
            ? undefined
            : document.offsetAt(position);
        const insideMustache = sourceOffset !== undefined &&
            isInsideMustache(document.getText(), sourceOffset);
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
        const mappedTemplatePosition = [
            'attribute',
            'attributeAnchor',
            'expression',
            'loop',
        ].includes(mappedKind) || (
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
            for (let offset = sourceOffset - 1; offset >= Math.max(0, sourceOffset - 64); offset -= 1) {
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
            const folder = vscode.workspace.getWorkspaceFolder(document.uri);
            const response = await vscode.commands.executeCommand(
                'typescript.tsserverRequest',
                this.runtime.OAK_WECHAT_MP_TS_REQUEST,
                {
                    fallbackContextTypeName: virtual.fallbackContextTypeName,
                    includeVirtualCode: kind === 'diagnostics' &&
                        this.isDebugEnabled(document),
                    kind,
                    position: generatedOffset,
                    projectRootPath: folder?.uri.fsPath,
                    scriptFileName: getScriptFileName(this.metadataStore, document),
                    sourceContextTypeName: virtual.sourceContextTypeName,
                    virtualCode: virtual.code,
                    virtualFileName: virtual.fileName,
                },
                {
                    isAsync: true,
                    lowPriority: kind === 'diagnostics',
                }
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
            this.onError?.(error, document);
            return undefined;
        }
    }

    async provideCompletionItems(document, position) {
        const result = await this.request(document, 'completion', position);
        if (!result?.body?.entries?.length) {
            return undefined;
        }
        const items = result.body.entries.map((entry) => {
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
            return item;
        });
        return new vscode.CompletionList(items, false);
    }

    async provideHover(document, position) {
        const result = await this.request(document, 'hover', position);
        if (!result?.body) {
            return undefined;
        }
        const sourceRange = result.virtual.sourceMap.toSourceRange(
            result.body.textSpan.start,
            result.body.textSpan.length
        );
        if (!sourceRange) {
            return undefined;
        }
        const markdown = new vscode.MarkdownString();
        const display = displayPartsToString(result.body.displayParts);
        if (display) {
            markdown.appendCodeblock(display, 'typescript');
        }
        const documentation = displayPartsToString(result.body.documentation);
        if (documentation) {
            markdown.appendMarkdown(`\n${documentation}`);
        }
        Array.from(result.body.tags || []).forEach((tag) => {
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

    async provideDefinition(document, position) {
        const result = await this.request(document, 'definition', position);
        if (!result?.body?.definitions?.length) {
            return undefined;
        }
        const locations = [];
        for (const definition of result.body.definitions) {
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

    scheduleDiagnostics(document, delay = 220) {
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

    deleteDiagnostics(document) {
        const key = normalizeFileName(document.uri.fsPath);
        const timer = this.diagnosticTimers.get(key);
        if (timer) {
            clearTimeout(timer);
            this.diagnosticTimers.delete(key);
        }
        this.virtualByDocument.delete(key);
        this.diagnosticsCollection.delete(document.uri);
    }

    async updateDiagnostics(document) {
        const version = document.version;
        const result = await this.request(document, 'diagnostics');
        if (!result || document.version !== version || this.disposed) {
            return;
        }
        const diagnostics = Array.from(result.body || []).flatMap((diagnostic) => {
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
            value.source = 'oak-wechat-mp-xml';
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

module.exports = {
    OakTypeScriptTemplateService,
    displayPartsToString,
    getComponentDescriptors,
    getMappedKind,
    getScriptFileName,
    isInsideMustache,
    loadOakTypeScriptRuntime,
    normalizeFileName,
    refineAssignmentRange,
};

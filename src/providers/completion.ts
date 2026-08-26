import * as vscode from 'vscode';
import {
    createPropCompletionNames,
    getBuiltinTag,
    getComponentPropsWithBuiltins,
} from '../metadata/store';
import {
    getDocumentText,
    offsetAt,
    positionAt,
} from '../support/document';
import {
    isMpTemplateDocument,
    normalizePath,
} from '../support/paths';
import {
    getCurrentAttributeNameInfo,
    getOpenTagRangeAt,
    getTagNameCompletionContext,
    isInsideQuotedValue,
} from './template-context';
import {
    BUILTIN_TAGS,
    BUILTIN_TAGS_BY_PROVIDER,
    WXML_EVENT_BINDINGS,
    ALIPAY_EVENT_BINDINGS,
} from '../support/constants';
import {
    getMiniProgramTemplateProvider,
    isMiniProgramEventAttribute,
} from '../support/mini-program-provider';
import { t } from '../i18n';
import type {
    ComponentAnalysis,
    ComponentEntry,
    ComponentMetadata,
    ComponentProp,
    VscodeTextDocumentLike,
} from '../types';
import type { MetadataStore } from '../metadata/store';
import type {
    AttributeNameInfo,
    OpenTagContext,
} from './template-context';

interface AttributeValueCompletionContext {
    attributeName: string;
    value: string;
    valueStartOffset: number;
}

interface LinkedCompletionEntry extends ComponentEntry {
    kind: 'data' | 'property' | 'method';
}

interface CompletionDebugInfo {
    supported: boolean;
    reason?: string;
    tagName?: string;
    componentFound?: boolean;
    propNames?: string[];
}

interface PropCompletionContext {
    reason?: string;
    tag?: OpenTagContext;
    component?: ComponentMetadata;
    currentAttribute?: AttributeNameInfo;
    propNames?: string[];
}

const KNOWN_EVENT_BINDINGS = new Set(WXML_EVENT_BINDINGS.map((entry) => entry.name));
const CUSTOM_EVENT_ATTRIBUTE = /^(?:bind|catch|mut-bind|capture-bind|capture-catch):[A-Za-z_$][\w$-]*$/u;
const IDENTIFIER_PREFIX = /[A-Za-z_$][\w$]*$/u;
const EVENT_PROP_TYPES = new Set(['event', 'eventhandle', 'eventhandler']);

function isEventBindingAttribute(
    metadataStore: MetadataStore,
    document: VscodeTextDocumentLike,
    position: vscode.Position,
    name: string
): boolean {
    const provider = getMiniProgramTemplateProvider(document);
    if (
        (provider === 'alipay'
            ? ALIPAY_EVENT_BINDINGS.some((entry) => entry.name === name)
            : KNOWN_EVENT_BINDINGS.has(name)) ||
        CUSTOM_EVENT_ATTRIBUTE.test(name) ||
        isMiniProgramEventAttribute(name, provider)
    ) {
        return true;
    }

    const tag = getOpenTagRangeAt(document, position);
    if (!tag) {
        return false;
    }
    const component = typeof metadataStore.getComponent === 'function'
        ? metadataStore.getComponent(document, tag.tagName)
        : undefined;
    const eventPropName = name.startsWith('catch')
        ? `bind${name.slice('catch'.length)}`
        : name;
    const prop = getComponentPropsWithBuiltins(
        component,
        tag.tagName,
        getMiniProgramTemplateProvider(document)
    )
        .find((entry) => entry.name === name || entry.name === eventPropName);
    return Boolean(prop && EVENT_PROP_TYPES.has(String(prop.type || '').toLowerCase()));
}

function shouldUseMetadataProps(
    component: ComponentMetadata | undefined,
    metadataStore: MetadataStore
): boolean {
    // Native components keep the legacy metadata path. OakComponent props are
    // supplied by the imported component type in the virtual TSX document.
    return !component ||
        component.componentKind === 'native' ||
        metadataStore?.useOakComponentMetadata === true;
}

function provideTagCompletionItems(
    metadataStore: MetadataStore,
    document: VscodeTextDocumentLike,
    tag: OpenTagContext
): vscode.CompletionList {
    const items: vscode.CompletionItem[] = [];
    const seen = new Set<string>();

    (BUILTIN_TAGS_BY_PROVIDER[getMiniProgramTemplateProvider(document)] || []).forEach((builtinTag) => {
        if (seen.has(builtinTag.name)) {
            return;
        }
        const item = new vscode.CompletionItem(
            builtinTag.name,
            vscode.CompletionItemKind.Class
        );
        item.detail = builtinTag.detail;
        item.documentation = new vscode.MarkdownString(builtinTag.documentation);
        applyTagCompletionInsertion(item, document, tag, builtinTag.name);
        item.sortText = `0_${builtinTag.name}`;
        items.push(item);
        seen.add(builtinTag.name);
    });

    const componentNames = typeof metadataStore.getComponentTagNames === 'function'
        ? metadataStore.getComponentTagNames(document)
        : metadataStore.getComponents(document).map((component) => component.tagName);
    componentNames.forEach((tagName) => {
        if (!tagName || seen.has(tagName)) {
            return;
        }
        const component = metadataStore.getComponent(document, tagName);
        const item = new vscode.CompletionItem(
            tagName,
            vscode.CompletionItemKind.Class
        );
        item.detail = component
            ? normalizePath(component.sourcePath || component.componentPath)
            : t('completion.usingComponent');
        if (component) {
            const componentKind = component.componentKind === 'native'
                ? t(getMiniProgramTemplateProvider(document) === 'alipay'
                    ? 'source.alipayComponent'
                    : 'source.wechatComponent')
                : t('source.oakComponent');
            item.documentation = new vscode.MarkdownString(
                t('completion.componentFrom', {
                    kind: componentKind,
                    path: normalizePath(component.sourcePath || component.componentPath),
                })
            );
        } else {
            item.documentation = new vscode.MarkdownString(
                t('completion.usingComponentDocumentation', { tag: tagName })
            );
        }
        applyTagCompletionInsertion(item, document, tag, tagName);
        item.sortText = `1_${tagName}`;
        items.push(item);
        seen.add(tagName);
    });

    return new vscode.CompletionList(items, false);
}

function applyTagCompletionInsertion(
    item: vscode.CompletionItem,
    document: VscodeTextDocumentLike,
    tag: OpenTagContext,
    tagName: string
): void {
    const source = getDocumentText(document);
    const suffix = source.slice(tag.tagNameEnd);
    item.filterText = tagName;
    if (suffix.startsWith('/>')) {
        item.insertText = tagName;
        item.range = tag.tagNameRange;
        return;
    }
    const rangeEnd = tag.tagNameEnd + (suffix.startsWith('>') ? 1 : 0);
    item.insertText = new vscode.SnippetString(
        `${tagName}>$0</${tagName}>`
    );
    item.range = createRangeFromOffsets(
        document,
        tag.tagNameStart,
        rangeEnd
    );
}

function getAttributeValueCompletionContext(
    document: VscodeTextDocumentLike,
    position: vscode.Position
): AttributeValueCompletionContext | undefined {
    const text = getDocumentText(document);
    const offset = offsetAt(document, position);
    const tagStart = text.lastIndexOf('<', offset);
    const previousTagEnd = text.lastIndexOf('>', offset);
    if (tagStart < 0 || tagStart < previousTagEnd || text[tagStart + 1] === '/') {
        return undefined;
    }

    const source = text.slice(tagStart, offset);
    const match = /([A-Za-z0-9_:@.-]+)\s*=\s*(["'])([^"']*)$/u.exec(source);
    if (!match) {
        return undefined;
    }

    const attributeName = match[1];
    const value = match[3];
    const valueStartOffset = offset - value.length;

    return {
        attributeName,
        value,
        valueStartOffset,
    };
}

function provideAttributeValueCompletionItems(
    metadataStore: MetadataStore,
    document: VscodeTextDocumentLike,
    position: vscode.Position,
    tag: OpenTagContext,
    component: ComponentMetadata | undefined
): vscode.CompletionList | undefined {
    if (!shouldUseMetadataProps(component, metadataStore)) {
        return undefined;
    }
    const context = getAttributeValueCompletionContext(document, position);
    if (!context || context.value.includes('{{')) {
        return undefined;
    }
    const prop = getComponentPropsWithBuiltins(
        component,
        tag.tagName,
        getMiniProgramTemplateProvider(document)
    )
        .find((entry) => entry.name === context.attributeName);
    const declaredValues = prop?.values || [];
    const values: Array<{
        name: string;
        documentation?: string;
        insertText?: string;
    }> = declaredValues.length
        ? declaredValues.map((value) => (
            typeof value === 'string'
                ? { name: value }
                : {
                    documentation: value.documentation,
                    insertText: typeof value.insertText === 'string'
                        ? value.insertText
                        : undefined,
                    name: value.name,
                }
        ))
        : prop?.type === 'boolean'
            ? [
                { name: 'true', insertText: '{{true}}' },
                { name: 'false', insertText: '{{false}}' },
            ]
            : [];
    if (!values.length) {
        return undefined;
    }
    const range = createRangeFromOffsets(
        document,
        context.valueStartOffset,
        offsetAt(document, position)
    );
    const items = values.map((rawValue) => {
        const value = typeof rawValue === 'string'
            ? { name: rawValue }
            : rawValue;
        const item = new vscode.CompletionItem(
            value.name,
            vscode.CompletionItemKind.EnumMember || vscode.CompletionItemKind.Value
        );
        item.detail = `${tag.tagName}.${context.attributeName}`;
        item.documentation = new vscode.MarkdownString(
            value.documentation || t('completion.allowedValue', {
                attribute: context.attributeName,
            })
        );
        item.insertText = typeof value.insertText === 'string'
            ? value.insertText
            : value.name;
        item.range = range;
        item.sortText = `0_${value.name}`;
        return item;
    });
    return new vscode.CompletionList(items, false);
}

function getMustacheCompletionContext(
    document: VscodeTextDocumentLike,
    position: vscode.Position
): { prefix: string; range: vscode.Range } | undefined {
    const text = getDocumentText(document);
    const offset = offsetAt(document, position);
    const open = text.lastIndexOf('{{', offset);
    const close = text.lastIndexOf('}}', Math.max(0, offset - 1));
    if (open < 0 || close > open) {
        return undefined;
    }

    const end = text.indexOf('}}', offset);
    if (end < 0) {
        return undefined;
    }

    const expressionPrefix = text.slice(open + 2, offset);
    const prefix = IDENTIFIER_PREFIX.exec(expressionPrefix)?.[0] || '';
    const prefixStartOffset = offset - prefix.length;
    return {
        prefix,
        range: createRangeFromOffsets(document, prefixStartOffset, offset),
    };
}

function createRangeFromOffsets(
    document: VscodeTextDocumentLike,
    startOffset: number,
    endOffset: number
): vscode.Range {
    const start = positionAt(document, startOffset, vscode);
    const end = positionAt(document, endOffset, vscode);
    return new vscode.Range(
        start.line,
        start.character,
        end.line,
        end.character
    );
}

function createLinkedCompletionItem(
    entry: LinkedCompletionEntry,
    range: vscode.Range
): vscode.CompletionItem {
    const { name, kind, type } = entry;
    const completionKind = kind === 'method'
        ? vscode.CompletionItemKind.Method
        : vscode.CompletionItemKind.Field;
    const item = new vscode.CompletionItem(name, completionKind);
    item.detail = t('completion.linkedDetail', {
        kind: t(`symbolKind.${kind}`),
        type: type ? `: ${type}` : '',
    });
    item.documentation = new vscode.MarkdownString(
        t('completion.linkedDocumentation', {
            kind: t(`symbolKind.${kind}`),
        })
    );
    item.filterText = name;
    item.insertText = name;
    item.range = range;
    item.sortText = `${kind === 'method' ? '1' : '0'}_${name}`;
    return item;
}

function getUniqueEntries(entries: LinkedCompletionEntry[]): LinkedCompletionEntry[] {
    const unique: LinkedCompletionEntry[] = [];
    const seen = new Set<string>();
    entries.forEach((entry) => {
        if (!entry?.name || seen.has(entry.name)) {
            return;
        }
        unique.push(entry);
        seen.add(entry.name);
    });
    return unique;
}

function getComponentDataCompletionEntries(
    componentAnalysis: ComponentAnalysis
): LinkedCompletionEntry[] {
    return getUniqueEntries([
        ...(componentAnalysis.dataEntries || []).map((entry) => ({ ...entry, kind: 'data' as const })),
        ...(componentAnalysis.propertyEntries || []).map((entry) => ({ ...entry, kind: 'property' as const })),
        ...(componentAnalysis.methodEntries || []).map((entry) => ({ ...entry, kind: 'method' as const })),
    ]);
}

function getComponentMethodCompletionEntries(
    componentAnalysis: ComponentAnalysis
): LinkedCompletionEntry[] {
    return getUniqueEntries([
        ...(componentAnalysis?.methodEntries || [])
            .map((entry) => ({ ...entry, kind: 'method' as const })),
        ...(componentAnalysis?.dataEntries || [])
            .filter((entry) => entry.type === 'function')
            .map((entry) => ({ ...entry, kind: 'data' as const })),
    ]);
}

function provideLinkedCompletionItems(
    metadataStore: MetadataStore,
    document: VscodeTextDocumentLike,
    position: vscode.Position
): vscode.CompletionList | undefined {
    if (typeof metadataStore.getAnalysis !== 'function') {
        return undefined;
    }

    const analysis = metadataStore.getAnalysis(document);
    const componentAnalysis = analysis?.componentAnalysis;
    if (!componentAnalysis) {
        return undefined;
    }

    const attributeContext = getAttributeValueCompletionContext(document, position);
    if (
        attributeContext &&
        isEventBindingAttribute(
            metadataStore,
            document,
            position,
            attributeContext.attributeName
        )
    ) {
        const prefix = IDENTIFIER_PREFIX.exec(attributeContext.value)?.[0] || attributeContext.value;
        const range = createRangeFromOffsets(
            document,
            attributeContext.valueStartOffset + attributeContext.value.length - prefix.length,
            attributeContext.valueStartOffset + attributeContext.value.length
        );
        const items = getComponentMethodCompletionEntries(componentAnalysis)
            .map((entry) => createLinkedCompletionItem(entry, range));
        return items.length ? new vscode.CompletionList(items, false) : undefined;
    }

    const mustacheContext = getMustacheCompletionContext(document, position);
    if (!mustacheContext) {
        return undefined;
    }

    const items = getComponentDataCompletionEntries(componentAnalysis)
        .map((entry) => createLinkedCompletionItem(entry, mustacheContext.range));
    return items.length ? new vscode.CompletionList(items, false) : undefined;
}

function getCompletionItemLabel(item: vscode.CompletionItem): string {
    const label = item.label;
    return typeof label === 'string' ? label : label.label;
}

/**
 * Combines metadata completions with TypeScript completions while keeping the
 * metadata item when both providers describe the same attribute. Native
 * component metadata contains the user-facing type/documentation details,
 * whereas the TypeScript provider supplies the richer Oak component surface.
 */
function mergeCompletionLists(
    ...lists: Array<vscode.CompletionList | undefined>
): vscode.CompletionList | undefined {
    const available = lists.filter(
        (list): list is vscode.CompletionList => Boolean(list?.items?.length)
    );
    if (!available.length) {
        return undefined;
    }
    if (available.length === 1) {
        return available[0];
    }

    const items: vscode.CompletionItem[] = [];
    const seen = new Set<string>();
    available.forEach((list) => {
        list.items.forEach((item) => {
            const key = getCompletionItemLabel(item);
            if (!key || seen.has(key)) {
                return;
            }
            seen.add(key);
            items.push(item);
        });
    });
    return new vscode.CompletionList(
        items,
        available.some((list) => list.isIncomplete)
    );
}

function getCompletionDebugInfo(
    metadataStore: MetadataStore,
    document: VscodeTextDocumentLike,
    position: vscode.Position
): CompletionDebugInfo {
    if (!isMpTemplateDocument(document)) {
        return {
            supported: false,
            reason: t('completionDebug.unsupportedDocument', {
                language: document?.languageId || '',
                path: document?.uri?.fsPath || '',
            }),
        };
    }

    const tag = getOpenTagRangeAt(document, position);
    if (!tag) {
        return {
            supported: true,
            reason: t('completionDebug.cursorOutsideTag'),
        };
    }

    const component = metadataStore.getComponent(document, tag.tagName);
    return {
        supported: true,
        tagName: tag.tagName,
        componentFound: Boolean(component) || Boolean(getBuiltinTag(
            tag.tagName,
            getMiniProgramTemplateProvider(document)
        )),
        propNames: shouldUseMetadataProps(component, metadataStore)
            ? getComponentPropsWithBuiltins(
                component,
                tag.tagName,
                getMiniProgramTemplateProvider(document)
            ).flatMap(createPropCompletionNames)
            : [],
    };
}

function getPropCompletionContext(
    metadataStore: MetadataStore,
    document: VscodeTextDocumentLike,
    position: vscode.Position
): PropCompletionContext {
    if (!isMpTemplateDocument(document)) {
        return {
            reason: t('completionDebug.unsupportedDocument', {
                language: document?.languageId || '',
                path: document?.uri?.fsPath || '',
            }),
        };
    }

    const tag = getOpenTagRangeAt(document, position);
    if (!tag) {
        return {
            reason: t('completionDebug.cursorOutsideTag'),
        };
    }

    if (tag.offset <= tag.tagNameEnd) {
        return {
            reason: t('completionDebug.cursorInsideTagName'),
        };
    }

    if (isInsideQuotedValue(tag.openTagText)) {
        return {
            reason: t('completionDebug.cursorInsideValue'),
        };
    }

    const component = metadataStore.getComponent(document, tag.tagName);
    const builtinTag = getBuiltinTag(tag.tagName, getMiniProgramTemplateProvider(document));
    if (!component && !builtinTag) {
        return {
            reason: t('completionDebug.componentNotFound', { tag: tag.tagName }),
            tag,
        };
    }

    if (component && !shouldUseMetadataProps(component, metadataStore)) {
        return {
            tag,
            component,
            currentAttribute: getCurrentAttributeNameInfo(document, tag),
            propNames: [],
        };
    }

    return {
        tag,
        component,
        currentAttribute: getCurrentAttributeNameInfo(document, tag),
        propNames: getComponentPropsWithBuiltins(
            component,
            tag.tagName,
            getMiniProgramTemplateProvider(document)
        ).flatMap(createPropCompletionNames),
    };
}

function formatCompletionDebugInfo(info: CompletionDebugInfo): string {
    if (!info.supported) {
        return t('completionDebug.summary', { reason: info.reason });
    }

    if (info.reason) {
        return t('completionDebug.summary', { reason: info.reason });
    }

    const propNames = info.propNames || [];
    return [
        t('completionDebug.tag', { tag: info.tagName }),
        t('completionDebug.component', {
            state: t(info.componentFound
                ? 'completionDebug.found'
                : 'completionDebug.missing'),
        }),
        t('completionDebug.props', {
            props: propNames.length
                ? propNames.join(', ')
                : t('common.none'),
        }),
    ].join('\n');
}

function getActiveCompletionDebugInfo(metadataStore: MetadataStore): CompletionDebugInfo {
    const editor = vscode.window.activeTextEditor;
    const document = editor?.document;
    if (!document || !editor?.selection?.active) {
        return {
            supported: false,
            reason: t('completionDebug.noActiveEditor'),
        };
    }

    return getCompletionDebugInfo(metadataStore, document, editor.selection.active);
}

function provideCompletionItems(
    metadataStore: MetadataStore,
    document: VscodeTextDocumentLike,
    position: vscode.Position
): vscode.CompletionList | undefined {
    if (!isMpTemplateDocument(document)) {
        return undefined;
    }

    const linkedCompletions = provideLinkedCompletionItems(metadataStore, document, position);
    if (linkedCompletions) {
        return linkedCompletions;
    }

    const tag = getOpenTagRangeAt(document, position) || getTagNameCompletionContext(document, position);
    if (!tag) {
        return undefined;
    }

    if (tag.offset <= tag.tagNameEnd) {
        return provideTagCompletionItems(metadataStore, document, tag);
    }

    const component = metadataStore.getComponent(document, tag.tagName);
    const builtinTag = getBuiltinTag(tag.tagName, getMiniProgramTemplateProvider(document));
    if (!component && !builtinTag) {
        return undefined;
    }

    if (component && !shouldUseMetadataProps(component, metadataStore)) {
        return undefined;
    }

    if (isInsideQuotedValue(tag.openTagText)) {
        return provideAttributeValueCompletionItems(
            metadataStore,
            document,
            position,
            tag,
            component
        );
    }

    const currentAttribute = getCurrentAttributeNameInfo(document, tag);
    const items: vscode.CompletionItem[] = [];
    const props = getComponentPropsWithBuiltins(
        component,
        tag.tagName,
        getMiniProgramTemplateProvider(document)
    );

    props.forEach((prop) => {
        createPropCompletionNames(prop).forEach((name) => {
            const item = new vscode.CompletionItem(
                name,
                vscode.CompletionItemKind.Field
            );
            item.detail = `${component?.originalTagName || component?.tagName || tag.tagName}: ${prop.type || t('common.unknown')}`;
            const componentKind = component?.componentKind === 'native'
                ? t(getMiniProgramTemplateProvider(document) === 'alipay'
                    ? 'source.alipayComponent'
                    : 'source.wechatComponent')
                : t('source.oakComponent');
            item.documentation = new vscode.MarkdownString(
                prop.documentation ||
                (component
                    ? t('completion.propFrom', {
                        kind: componentKind,
                        path: normalizePath(component.sourcePath || component.componentPath),
                    })
                    : t('completion.builtinAttribute', { tag: tag.tagName }))
            );
            item.insertText = prop.snippet
                ? new vscode.SnippetString(prop.snippet)
                : name;
            item.filterText = name;
            item.sortText = `${prop.builtin ? '1' : '0'}_${name}`;
            item.range = currentAttribute.range;
            items.push(item);
        });
    });

    metadataStore.output?.appendLine(
        `[${t('log.completion')}] ${t('log.completionContext', {
            component: component?.originalTagName || component?.tagName || tag.tagName,
            count: items.length,
            file: document.uri.fsPath,
            language: document.languageId,
            tag: tag.tagName,
        })}`
    );
    return new vscode.CompletionList(items, false);
}

function isMetadataOnlyCompletionContext(
    metadataStore: MetadataStore,
    document: VscodeTextDocumentLike,
    position: vscode.Position
): boolean {
    if (!isMpTemplateDocument(document)) {
        return false;
    }
    const tag = getOpenTagRangeAt(document, position) ||
        getTagNameCompletionContext(document, position);
    if (!tag) {
        return false;
    }
    if (tag.offset <= tag.tagNameEnd) {
        return true;
    }
    const component = metadataStore.getComponent(document, tag.tagName);
    const builtinTag = getBuiltinTag(tag.tagName, getMiniProgramTemplateProvider(document));
    if (!component && !builtinTag) {
        return false;
    }
    if (component && !shouldUseMetadataProps(component, metadataStore)) {
        return false;
    }
    if (!isInsideQuotedValue(tag.openTagText)) {
        return true;
    }
    const context = getAttributeValueCompletionContext(document, position);
    if (!context || context.value.includes('{{')) {
        return false;
    }
    const prop = getComponentPropsWithBuiltins(
        component,
        tag.tagName,
        getMiniProgramTemplateProvider(document)
    )
        .find((entry) => entry.name === context.attributeName);
    return Boolean(prop && (
        prop.type === 'boolean' || Boolean(prop.values?.length)
    ));
}

async function pickCurrentProp(metadataStore: MetadataStore): Promise<void> {
    metadataStore.output.appendLine(
        `[${t('log.pickProp')}] ${t('log.commandInvoked')}`
    );
    const editor = vscode.window.activeTextEditor;
    const document = editor?.document;
    const position = editor?.selection?.active;

    if (!editor || !document || !position) {
        vscode.window.showWarningMessage(t('completion.noActiveEditor'));
        return;
    }

    const context = getPropCompletionContext(metadataStore, document, position);
    if (context.reason) {
        metadataStore.output.appendLine(`[${t('log.pickProp')}] ${context.reason}`);
        await vscode.commands.executeCommand('editor.action.triggerSuggest');
        return;
    }

    if (!context.tag || !context.currentAttribute) {
        await vscode.commands.executeCommand('editor.action.triggerSuggest');
        return;
    }

    const currentAttribute = context.currentAttribute;
    const propNames = Array.from(new Set(context.propNames || []));
    if (!propNames.length) {
        vscode.window.showInformationMessage(t('completion.noDeclaredProps', {
            tag: context.tag.tagName,
        }));
        return;
    }

    const picked = await vscode.window.showQuickPick(propNames, {
        matchOnDetail: true,
        placeHolder: t('completion.placeholderProps', {
            tag: context.tag.tagName,
        }),
    });
    if (!picked) {
        return;
    }

    await editor.edit((editBuilder) => {
        editBuilder.replace(currentAttribute.range, picked);
    });
}

export {
    applyTagCompletionInsertion,
    formatCompletionDebugInfo,
    getActiveCompletionDebugInfo,
    getCompletionDebugInfo,
    getPropCompletionContext,
    isMetadataOnlyCompletionContext,
    pickCurrentProp,
    provideCompletionItems,
    provideAttributeValueCompletionItems,
    provideLinkedCompletionItems,
    provideTagCompletionItems,
    mergeCompletionLists,
    shouldUseMetadataProps,
};

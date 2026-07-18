import { DOMParser } from '@xmldom/xmldom';
import { t } from '../i18n';
import { collectClassReferences } from './class-references';
import { collectExpressionIdentifiers } from './expression-identifiers';
import { maskRawExpressionLessThan } from './wxml-source';
import {
    BUILTIN_TAGS,
    TEMPLATE_AND_IMPORT_ATTRIBUTES,
    WXML_EVENT_BINDINGS,
} from '../support/constants';
import {
    getDocumentText,
    offsetAt,
    positionAt,
} from '../support/document';
import { requireWechatMpShared } from '../support/shared';
import type * as vscodeTypes from 'vscode';
import type { Element as XmlElement, Node as XmlNode } from '@xmldom/xmldom';
import type {
    AttributeMetadata,
    AttributeRecord,
    ClassReference,
    EventHandler,
    LocalReference,
    ScopeState,
    SemanticTokenEntry,
    VscodeApi,
    VscodeTextDocumentLike,
    WxmlAnalysis,
    WxmlBinding,
} from '../types';

const {
    scanWxmlTags,
} = requireWechatMpShared('wxml-tags');

interface ScannedAttribute {
    name: string;
    value: string;
    hasValue: boolean;
    nameStartOffset: number;
    valueStartOffset?: number;
    valueEndOffset?: number;
}

interface OpenTag {
    startOffset: number;
    endOffset: number;
    source: string;
}

interface DuplicateAttribute {
    name: string;
    duplicateStartOffset: number;
    duplicateNameEndOffset: number;
    duplicateMaskEndOffset: number;
    firstStartOffset: number;
}

const BUILTIN_TAG_SET = new Set(BUILTIN_TAGS.map((tag) => tag.name));
const EVENT_BINDING_SET = new Set(WXML_EVENT_BINDINGS.map((attribute) => attribute.name));
const NATIVE_EVENT_BINDINGS_BY_TAG = new Map(
    BUILTIN_TAGS.map((tag) => [
        tag.name,
        new Set(
            (tag.attributes || [])
                .filter((attribute) => (
                    attribute.type === 'eventhandle' ||
                    attribute.type === 'eventhandler'
                ))
                .map((attribute) => attribute.name)
        ),
    ])
);
const TEMPLATE_AND_IMPORT_ATTRIBUTES_BY_TAG = new Map<string, Set<string>>();
const WXML_SCOPE_IDENTIFIER = /^[A-Za-z_$][\w$]*$/u;
const WXML_KEY_PROPERTY_NAME = /^[A-Za-z_$][\w$]*$/u;
const CUSTOM_EVENT_ATTRIBUTE = /^(?:(?:bind|catch|mut-bind|capture-bind|capture-catch):[A-Za-z_$][\w$-]*)$/u;
const WXML_BLOCK_CONTROL_ATTRIBUTES = new Set([
    'wx:if',
    'wx:elif',
    'wx:else',
    'wx:for',
    'wx:for-item',
    'wx:for-index',
    'wx:key',
]);
const SYNTHETIC_ROOT_ATTRIBUTES = [
    'xmlns:wx="https://developers.weixin.qq.com/miniprogram/dev/framework/view/wxml"',
    'xmlns:bind="https://developers.weixin.qq.com/miniprogram/dev/framework/view/wxml/events/bind"',
    'xmlns:catch="https://developers.weixin.qq.com/miniprogram/dev/framework/view/wxml/events/catch"',
    'xmlns:mut-bind="https://developers.weixin.qq.com/miniprogram/dev/framework/view/wxml/events/mut-bind"',
    'xmlns:capture-bind="https://developers.weixin.qq.com/miniprogram/dev/framework/view/wxml/events/capture-bind"',
    'xmlns:capture-catch="https://developers.weixin.qq.com/miniprogram/dev/framework/view/wxml/events/capture-catch"',
].join(' ');

TEMPLATE_AND_IMPORT_ATTRIBUTES.forEach((attribute) => {
    (attribute.tags || []).forEach((tagName) => {
        if (!TEMPLATE_AND_IMPORT_ATTRIBUTES_BY_TAG.has(tagName)) {
            TEMPLATE_AND_IMPORT_ATTRIBUTES_BY_TAG.set(tagName, new Set());
        }
        TEMPLATE_AND_IMPORT_ATTRIBUTES_BY_TAG.get(tagName)?.add(attribute.name);
    });
});

function createDomParser(): DOMParser {
    return new DOMParser({
        locator: true,
        onError() {},
    });
}

function createRangeFromOffset(
    vscode: VscodeApi,
    document: VscodeTextDocumentLike,
    startOffset: number,
    length = 1
): vscodeTypes.Range {
    const start = positionAt(document, startOffset, vscode);
    const end = positionAt(document, startOffset + Math.max(length, 1), vscode);
    return new vscode.Range(
        start.line,
        start.character,
        end.line,
        end.character
    );
}

function createDiagnostic(
    vscode: VscodeApi,
    range: vscodeTypes.Range,
    message: string,
    severity: vscodeTypes.DiagnosticSeverity
): vscodeTypes.Diagnostic {
    const diagnostic = new vscode.Diagnostic(range, message, severity);
    diagnostic.source = 'oak-wechat-mp-xml';
    return diagnostic;
}

function unwrapMustache(expression: string | undefined): string {
    const trimmed = String(expression || '').trim();
    const match = /^\{\{([\s\S]*)\}\}$/.exec(trimmed);
    if (match) {
        return match[1].trim();
    }
    return trimmed;
}

function getUnwrappedMustacheValueLocation(value: string | undefined): {
    value: string;
    relativeStart: number;
} {
    const source = String(value || '');
    const leading = source.length - source.trimStart().length;
    const trimmed = source.trim();
    const match = /^\{\{([\s\S]*)\}\}$/.exec(trimmed);
    if (!match) {
        return {
            value: trimmed,
            relativeStart: leading,
        };
    }

    const inner = match[1];
    const innerLeading = inner.length - inner.trimStart().length;
    return {
        value: inner.trim(),
        relativeStart: leading + 2 + innerLeading,
    };
}

function getRangeLocation(range: vscodeTypes.Range): {
    lineNumber: number;
    columnNumber: number;
} {
    return {
        lineNumber: range.start.line + 1,
        columnNumber: range.start.character + 1,
    };
}

function collectMustacheBindings(
    value: string | undefined,
    valueStartOffset: number,
    document: VscodeTextDocumentLike,
    vscode: VscodeApi
): WxmlBinding[] {
    const source = String(value || '');
    const bindings: WxmlBinding[] = [];
    const pattern = /\{\{([\s\S]*?)\}\}/g;
    let match;
    while ((match = pattern.exec(source))) {
        const rawExpression = match[1];
        const expression = rawExpression.trim();
        if (!expression) {
            continue;
        }

        const leadingWhitespace = rawExpression.length - rawExpression.trimStart().length;
        const expressionStart = valueStartOffset + match.index + 2 + leadingWhitespace;
        const range = createRangeFromOffset(
            vscode,
            document,
            expressionStart,
            expression.length
        );
        const identifiers = collectExpressionIdentifiers(expression).map((identifier) => {
            const identifierRange = createRangeFromOffset(
                vscode,
                document,
                expressionStart + identifier.relativeStart,
                identifier.length
            );
            return {
                ...identifier,
                range: identifierRange,
                ...getRangeLocation(identifierRange),
            };
        });
        bindings.push({
            expression,
            range,
            expressionStartOffset: expressionStart,
            identifiers,
            ...getRangeLocation(range),
        });
    }
    return bindings;
}

function getElementChildren(node: XmlNode | undefined): XmlElement[] {
    const children: XmlElement[] = [];
    if (!node) {
        return children;
    }
    const childNodes = node.childNodes;
    for (let index = 0; index < childNodes.length; index += 1) {
        const child = childNodes.item(index);
        if (child?.nodeType === 1) {
            children.push(child as XmlElement);
        }
    }
    return children;
}

function getPreviousElementSibling(node: XmlNode | undefined): XmlElement | undefined {
    let current = node?.previousSibling;
    while (current) {
        if (current.nodeType === 1) {
            return current as XmlElement;
        }
        current = current.previousSibling;
    }
    return undefined;
}

function createScopeState(
    names: Set<string> = new Set<string>(),
    declarations: Map<string, AttributeMetadata | undefined> = new Map()
): ScopeState {
    return {
        names,
        declarations,
    };
}

function walkElementTree(
    node: XmlNode | undefined,
    visit: (element: XmlElement, scope: ScopeState) => ScopeState | undefined,
    scope: ScopeState = createScopeState()
): void {
    if (!node || node.nodeType !== 1) {
        return;
    }
    const element = node as XmlElement;
    const childScope = visit(element, scope) || scope;
    getElementChildren(element).forEach((child) => walkElementTree(child, visit, childScope));
}

function createSyntheticRoot(
    document: VscodeTextDocumentLike,
    sourceText = getDocumentText(document)
): {
    restoreMaskedSource(value: string): string;
    root: XmlElement;
} {
    const parser = createDomParser();
    const masked = maskRawExpressionLessThan(sourceText);
    const wrapped = `<root ${SYNTHETIC_ROOT_ATTRIBUTES}>\n${masked.source}\n</root>`;
    const parsed = parser.parseFromString(wrapped, 'text/xml');
    if (!parsed.documentElement) {
        throw new Error('Failed to create the synthetic WXML root.');
    }
    return {
        restoreMaskedSource: masked.restore,
        root: parsed.documentElement,
    };
}

function collectDuplicateAttributes(source: string): DuplicateAttribute[] {
    const duplicates: DuplicateAttribute[] = [];
    scanWxmlTags(source).tags
        .filter((tag) => !tag.closing)
        .forEach((tag) => {
            const firstByName = new Map<string, number>();
            tag.attributes.forEach((attribute) => {
                const start = typeof attribute.nameStartOffset === 'number'
                    ? attribute.nameStartOffset
                    : undefined;
                const nameEnd = typeof attribute.nameEndOffset === 'number'
                    ? attribute.nameEndOffset
                    : undefined;
                if (start === undefined || nameEnd === undefined) {
                    return;
                }
                const maskEnd = typeof attribute.valueEndOffset === 'number'
                    ? attribute.valueEndOffset + (attribute.quote ? 1 : 0)
                    : nameEnd;
                const firstStartOffset = firstByName.get(attribute.name);
                if (firstStartOffset !== undefined) {
                    duplicates.push({
                        duplicateMaskEndOffset: maskEnd,
                        duplicateNameEndOffset: nameEnd,
                        duplicateStartOffset: start,
                        firstStartOffset,
                        name: attribute.name,
                    });
                    return;
                }
                firstByName.set(attribute.name, start);
            });
        });
    return duplicates;
}

function maskDuplicateAttributes(
    source: string,
    duplicates: DuplicateAttribute[]
): string {
    if (!duplicates.length) {
        return source;
    }
    const characters = source.split('');
    duplicates.forEach(({ duplicateStartOffset, duplicateMaskEndOffset }) => {
        for (
            let offset = duplicateStartOffset;
            offset < duplicateMaskEndOffset && offset < characters.length;
            offset += 1
        ) {
            if (characters[offset] !== '\n' && characters[offset] !== '\r') {
                characters[offset] = ' ';
            }
        }
    });
    return characters.join('');
}

function createDuplicateAttributeDiagnostics(
    document: VscodeTextDocumentLike,
    options: { vscode: VscodeApi },
    duplicates: DuplicateAttribute[]
): vscodeTypes.Diagnostic[] {
    const { vscode } = options;
    return duplicates.map((duplicate) => {
        const start = positionAt(document, duplicate.duplicateStartOffset, vscode);
        const end = positionAt(document, duplicate.duplicateNameEndOffset, vscode);
        const first = positionAt(document, duplicate.firstStartOffset, vscode);
        const diagnostic = new vscode.Diagnostic(
            new vscode.Range(start.line, start.character, end.line, end.character),
            t('diagnostic.duplicateAttribute', {
                attribute: duplicate.name,
                column: first.character + 1,
                line: first.line + 1,
            }),
            vscode.DiagnosticSeverity.Error
        );
        diagnostic.code = 'oak-wxml-duplicate-attribute';
        diagnostic.source = 'oak-wechat-mp-xml';
        return diagnostic;
    });
}

function findOpenTagEnd(text: string, startOffset: number): number {
    let quote = '';

    for (let index = startOffset; index < text.length; index += 1) {
        const char = text[index];
        if (quote) {
            if (char === quote) {
                quote = '';
            }
            continue;
        }

        if (char === '"' || char === "'") {
            quote = char;
            continue;
        }

        if (char === '>') {
            return index + 1;
        }
    }

    return text.length;
}

function getDomNodeOffset(
    vscode: VscodeApi,
    document: VscodeTextDocumentLike,
    node: XmlNode
): number {
    const line = Math.max((node?.lineNumber || 2) - 2, 0);
    const character = Math.max((node?.columnNumber || 1) - 1, 0);
    return offsetAt(document, new vscode.Position(line, character));
}

function getElementOpenTag(
    vscode: VscodeApi,
    document: VscodeTextDocumentLike,
    element: XmlElement,
    text: string
): OpenTag {
    const startOffset = getDomNodeOffset(vscode, document, element);
    const endOffset = findOpenTagEnd(text, startOffset);
    return {
        startOffset,
        endOffset,
        source: text.slice(startOffset, endOffset),
    };
}

// `xmldom` owns the WXML/XML tree. This scanner only maps already-parsed
// attributes back to precise VS Code ranges because xmldom does not expose
// attribute offsets.
function scanOpenTagAttributes(openTag: OpenTag): ScannedAttribute[] {
    const attributes: ScannedAttribute[] = [];
    const tagNameMatch = /^<\s*\/?\s*[A-Za-z0-9_:@.-]+/.exec(openTag.source);
    let index = tagNameMatch ? tagNameMatch[0].length : 0;

    while (index < openTag.source.length) {
        while (index < openTag.source.length && /\s/.test(openTag.source[index])) {
            index += 1;
        }

        if (
            index >= openTag.source.length ||
            openTag.source[index] === '/' ||
            openTag.source[index] === '>'
        ) {
            break;
        }

        const nameStart = index;
        while (index < openTag.source.length && /[A-Za-z0-9_:@.-]/.test(openTag.source[index])) {
            index += 1;
        }

        const name = openTag.source.slice(nameStart, index);
        if (!name) {
            index += 1;
            continue;
        }

        while (index < openTag.source.length && /\s/.test(openTag.source[index])) {
            index += 1;
        }

        let value = '';
        let valueStart: number | undefined;
        let valueEnd: number | undefined;
        let hasValue = false;

        if (openTag.source[index] === '=') {
            hasValue = true;
            index += 1;
            while (index < openTag.source.length && /\s/.test(openTag.source[index])) {
                index += 1;
            }

            const quote = openTag.source[index];
            if (quote === '"' || quote === "'") {
                index += 1;
                valueStart = index;
                while (index < openTag.source.length && openTag.source[index] !== quote) {
                    index += 1;
                }
                valueEnd = index;
                value = openTag.source.slice(valueStart, valueEnd);
                if (openTag.source[index] === quote) {
                    index += 1;
                }
            } else {
                valueStart = index;
                while (index < openTag.source.length && !/[\s/>]/.test(openTag.source[index])) {
                    index += 1;
                }
                valueEnd = index;
                value = openTag.source.slice(valueStart, valueEnd);
            }
        }

        attributes.push({
            name,
            hasValue,
            value,
            nameStartOffset: openTag.startOffset + nameStart,
            valueStartOffset: valueStart === undefined
                ? undefined
                : openTag.startOffset + valueStart,
            valueEndOffset: valueEnd === undefined
                ? undefined
                : openTag.startOffset + valueEnd,
        });
    }

    return attributes;
}

function getAttributeSymbolRange(
    vscode: VscodeApi,
    document: VscodeTextDocumentLike,
    attribute: AttributeRecord,
    symbol: string
): vscodeTypes.Range {
    const value = String(attribute.value || '');
    const text = String(symbol || '');
    const index = value.indexOf(text);
    if (attribute.valueStartOffset === undefined || index < 0) {
        return createRangeFromOffset(
            vscode,
            document,
            attribute.nameStartOffset,
            attribute.name.length
        );
    }
    return createRangeFromOffset(
        vscode,
        document,
        attribute.valueStartOffset + index,
        text.length
    );
}

function getAttributeUnwrappedValueRange(
    vscode: VscodeApi,
    document: VscodeTextDocumentLike,
    attribute: AttributeRecord
): { value: string; range: vscodeTypes.Range } {
    const location = getUnwrappedMustacheValueLocation(attribute.value);
    if (attribute.valueStartOffset === undefined || !location.value) {
        return {
            value: location.value,
            range: createRangeFromOffset(
                vscode,
                document,
                attribute.nameStartOffset,
                attribute.name.length
            ),
        };
    }

    return {
        value: location.value,
        range: createRangeFromOffset(
            vscode,
            document,
            attribute.valueStartOffset + location.relativeStart,
            location.value.length
        ),
    };
}

function collectAttributeRecords(
    vscode: VscodeApi,
    document: VscodeTextDocumentLike,
    element: XmlElement,
    text: string
): AttributeRecord[] {
    const openTag = getElementOpenTag(vscode, document, element, text);
    const scannedAttributes = scanOpenTagAttributes(openTag);
    const scannedByName = new Map<string, ScannedAttribute[]>();
    scannedAttributes.forEach((attribute) => {
        const values = scannedByName.get(attribute.name) || [];
        values.push(attribute);
        scannedByName.set(attribute.name, values);
    });

    const attributes: AttributeRecord[] = [];
    for (let index = 0; index < (element.attributes?.length || 0); index += 1) {
        const attribute = element.attributes.item(index);
        if (!attribute) {
            continue;
        }
        const scanned = scannedByName.get(attribute.name)?.shift();
        const nameStartOffset = scanned?.nameStartOffset ?? getDomNodeOffset(
            vscode,
            document,
            element
        );
        const nameRange = createRangeFromOffset(
            vscode,
            document,
            nameStartOffset,
            attribute.name.length
        );
        attributes.push({
            name: attribute.name,
            value: scanned?.value ?? attribute.value,
            hasValue: scanned?.hasValue ?? attribute.value !== '',
            nameStartOffset,
            valueStartOffset: scanned?.valueStartOffset,
            valueEndOffset: scanned?.valueEndOffset,
            nameRange,
            ...getRangeLocation(nameRange),
        });
    }
    return attributes;
}

function collectTextBindings(
    vscode: VscodeApi,
    document: VscodeTextDocumentLike,
    element: XmlElement,
    scope: ScopeState,
    restoreMaskedSource: (value: string) => string
): WxmlBinding[] {
    const bindings: WxmlBinding[] = [];
    const childNodes = element.childNodes;

    for (let index = 0; index < childNodes.length; index += 1) {
        const child = childNodes.item(index);
        const textNode = child as XmlNode & { data?: string };
        if (textNode.nodeType !== 3 || !textNode.data) {
            continue;
        }

        const textStartOffset = getDomNodeOffset(vscode, document, textNode);
        const source = restoreMaskedSource(textNode.data);
        collectMustacheBindings(source, textStartOffset, document, vscode).forEach((binding) => {
            bindings.push({
                ...binding,
                scopeNames: Array.from(scope?.names || []),
                scopeDeclarations: Array.from(
                    scope?.declarations || [],
                    ([name, target]) => ({ name, target })
                ),
            });
        });
    }

    return bindings;
}

function getAttributeValue(
    attributeMap: Map<string, AttributeRecord>,
    name: string
): string {
    return String(attributeMap.get(name)?.value || '').trim();
}

function getWxmlScopeIdentifier(
    value: string | undefined,
    fallback?: string
): string | undefined {
    const name = String(value || '').trim() || fallback || '';
    return WXML_SCOPE_IDENTIFIER.test(name) ? name : undefined;
}

function isDynamicValue(value: string | undefined): boolean {
    return /\{\{[\s\S]*?\}\}/u.test(String(value || ''));
}

function getAttributeValueRange(
    vscode: VscodeApi,
    document: VscodeTextDocumentLike,
    attribute: AttributeRecord
): vscodeTypes.Range {
    if (attribute.valueStartOffset === undefined || attribute.valueEndOffset === undefined) {
        return attribute.nameRange;
    }
    return createRangeFromOffset(
        vscode,
        document,
        attribute.valueStartOffset,
        attribute.valueEndOffset - attribute.valueStartOffset
    );
}

function createAttributeMetadata(
    attribute: AttributeRecord,
    extra: Partial<AttributeMetadata> = {}
): AttributeMetadata {
    const { range, ...rest } = extra;
    return {
        ...rest,
        range: range || attribute.nameRange,
        valueRange: attribute.valueStartOffset === undefined
            ? undefined
            : {
                lineNumber: attribute.lineNumber,
                columnNumber: attribute.columnNumber,
            },
        lineNumber: attribute.lineNumber,
        columnNumber: attribute.columnNumber,
    };
}

function isValidWxKey(value: string | undefined): boolean {
    const key = String(value || '').trim();
    return key === '*this' || WXML_KEY_PROPERTY_NAME.test(key);
}

function isWxmlEventAttributeName(name: string, tagName?: string): boolean {
    if (EVENT_BINDING_SET.has(name) || CUSTOM_EVENT_ATTRIBUTE.test(name)) {
        return true;
    }
    const nativeEventNames = NATIVE_EVENT_BINDINGS_BY_TAG.get(tagName || '');
    if (!nativeEventNames) {
        return false;
    }
    const eventName = name.startsWith('catch')
        ? `bind${name.slice('catch'.length)}`
        : name;
    return nativeEventNames.has(name) || nativeEventNames.has(eventName);
}

function createLoopScopeDeclaration(
    vscode: VscodeApi,
    document: VscodeTextDocumentLike,
    attribute: AttributeRecord | undefined,
    loopAttribute: AttributeRecord | undefined,
    name: string,
    kind: 'item' | 'index'
): AttributeMetadata | undefined {
    const explicitAttribute = attribute && getWxmlScopeIdentifier(attribute.value)
        ? attribute
        : undefined;
    const explicitName = getWxmlScopeIdentifier(explicitAttribute?.value);
    const declarationAttribute = explicitAttribute || loopAttribute;
    if (!declarationAttribute) {
        return undefined;
    }
    return createAttributeMetadata(declarationAttribute, {
        attributeName: declarationAttribute.name,
        kind,
        name,
        implicit: !explicitName,
        range: explicitName && explicitAttribute
            ? getAttributeSymbolRange(vscode, document, explicitAttribute, name)
            : declarationAttribute.nameRange,
    });
}

function createElementScope(
    scope: ScopeState,
    attributeMap: Map<string, AttributeRecord>,
    vscode: VscodeApi,
    document: VscodeTextDocumentLike
): ScopeState {
    if (!attributeMap.has('wx:for')) {
        return scope;
    }

    const nextScope = createScopeState(
        new Set(scope.names),
        new Map(scope.declarations)
    );
    const itemName = getWxmlScopeIdentifier(
        getAttributeValue(attributeMap, 'wx:for-item'),
        'item'
    );
    const indexName = getWxmlScopeIdentifier(
        getAttributeValue(attributeMap, 'wx:for-index'),
        'index'
    );

    if (itemName) {
        nextScope.names.add(itemName);
        nextScope.declarations.set(
            itemName,
            createLoopScopeDeclaration(
                vscode,
                document,
                attributeMap.get('wx:for-item'),
                attributeMap.get('wx:for'),
                itemName,
                'item'
            )
        );
    }
    if (indexName) {
        nextScope.names.add(indexName);
        nextScope.declarations.set(
            indexName,
            createLoopScopeDeclaration(
                vscode,
                document,
                attributeMap.get('wx:for-index'),
                attributeMap.get('wx:for'),
                indexName,
                'index'
            )
        );
    }

    return nextScope;
}

function collectLocalReferences(bindings: WxmlBinding[]): LocalReference[] {
    const references: LocalReference[] = [];
    bindings.forEach((binding) => {
        const declarations = new Map<string, AttributeMetadata | undefined>(
            (binding.scopeDeclarations || []).map((entry) => [
                entry.name,
                entry.target,
            ])
        );
        (binding.identifiers || []).forEach((identifier) => {
            if (!declarations.has(identifier.name)) {
                return;
            }
            const target = declarations.get(identifier.name);
            if (!target?.range) {
                return;
            }
            references.push({
                name: identifier.name,
                range: identifier.range || binding.range,
                target,
            });
        });
    });
    return references;
}

function collectWxsModuleNames(
    root: XmlElement,
    vscode: VscodeApi,
    document: VscodeTextDocumentLike,
    text: string
): Set<string> {
    const names = new Set<string>();

    walkElementTree(root, (element) => {
        if (element.tagName !== 'wxs') {
            return undefined;
        }
        const attributes = collectAttributeRecords(vscode, document, element, text);
        const attributeMap = new Map(attributes.map((attribute) => [attribute.name, attribute]));
        const moduleName = getWxmlScopeIdentifier(getAttributeValue(attributeMap, 'module'));
        if (moduleName) {
            names.add(moduleName);
        }
        return undefined;
    });

    return names;
}

function analyzeWxmlDocument(
    document: VscodeTextDocumentLike,
    options: { vscode: VscodeApi }
): WxmlAnalysis {
    const { vscode } = options;
    const text = getDocumentText(document);
    const diagnostics: vscodeTypes.Diagnostic[] = [];
    const bindings: WxmlBinding[] = [];
    const classReferences: ClassReference[] = [];
    const eventHandlers: EventHandler[] = [];
    const semanticTokens: SemanticTokenEntry[] = [];
    const imports: AttributeMetadata[] = [];
    const includes: AttributeMetadata[] = [];
    const wxsModules: AttributeMetadata[] = [];
    const templateDefinitions: AttributeMetadata[] = [];
    const templateUsages: AttributeMetadata[] = [];
    const templateNames = new Map<string, AttributeMetadata>();
    const wxsModuleNames = new Map<string, AttributeMetadata>();
    const duplicateAttributes = collectDuplicateAttributes(text);
    const {
        restoreMaskedSource,
        root,
    } = createSyntheticRoot(document, maskDuplicateAttributes(text, duplicateAttributes));
    diagnostics.push(...createDuplicateAttributeDiagnostics(
        document,
        { vscode },
        duplicateAttributes
    ));
    const globalScopeNames = collectWxsModuleNames(root, vscode, document, text);

    const globalScope = createScopeState(
        globalScopeNames,
        new Map(Array.from(
            globalScopeNames,
            (name): [string, undefined] => [name, undefined]
        ))
    );

    walkElementTree(root, (element, scope) => {
        if (element.tagName === 'root') {
            return scope;
        }

        if (BUILTIN_TAG_SET.has(element.tagName)) {
            const openTag = getElementOpenTag(vscode, document, element, text);
            semanticTokens.push({
                range: createRangeFromOffset(
                    vscode,
                    document,
                    openTag.startOffset + 1,
                    element.tagName.length
                ),
                tokenType: 'type',
            });
        }

        const attributes = collectAttributeRecords(vscode, document, element, text);
        const attributeMap = new Map(attributes.map((attribute) => [attribute.name, attribute]));
        const elementScope = createElementScope(
            scope,
            attributeMap,
            vscode,
            document
        );

        const classAttribute = attributeMap.get('class');
        if (element.tagName !== 'block' && classAttribute) {
            classReferences.push(...collectClassReferences(
                classAttribute,
                document,
                vscode
            ));
        }

        if (element.tagName === 'block') {
            attributes.forEach((attribute) => {
                if (!WXML_BLOCK_CONTROL_ATTRIBUTES.has(attribute.name)) {
                    diagnostics.push(
                        createDiagnostic(
                            vscode,
                            attribute.nameRange,
                            t('diagnostic.blockControlOnly'),
                            vscode.DiagnosticSeverity.Warning
                        )
                    );
                }
            });
        }

        attributes.forEach((attribute) => {
            if (attribute.name.startsWith('wx:')) {
                semanticTokens.push({
                    range: attribute.nameRange,
                    tokenType: 'keyword',
                });
            } else if (isWxmlEventAttributeName(attribute.name, element.tagName)) {
                semanticTokens.push({
                    range: attribute.nameRange,
                    tokenType: 'function',
                });
            }

            if (isWxmlEventAttributeName(attribute.name, element.tagName)) {
                const { value: name, range } = getAttributeUnwrappedValueRange(vscode, document, attribute);
                eventHandlers.push({
                    name,
                    attributeName: attribute.name,
                    range,
                    ...getRangeLocation(range),
                    tagName: element.tagName,
                });
                if (getWxmlScopeIdentifier(name)) {
                    semanticTokens.push({
                        range,
                        tokenType: 'function',
                    });
                }
            }

            collectMustacheBindings(
                attribute.value,
                attribute.valueStartOffset ?? attribute.nameStartOffset,
                document,
                vscode
            ).forEach((binding) => {
                const bindingScopeNames = attribute.name === 'wx:for'
                    ? scope
                    : elementScope;
                bindings.push({
                    expression: binding.expression,
                    attributeName: attribute.name,
                    range: binding.range,
                    identifiers: binding.identifiers,
                    expressionStartOffset: binding.expressionStartOffset,
                    scopeNames: Array.from(bindingScopeNames?.names || []),
                    scopeDeclarations: Array.from(
                        bindingScopeNames?.declarations || [],
                        ([name, target]) => ({ name, target })
                    ),
                    lineNumber: binding.lineNumber,
                    columnNumber: binding.columnNumber,
                    tagName: element.tagName,
                });
            });
        });

        collectTextBindings(
            vscode,
            document,
            element,
            elementScope,
            restoreMaskedSource
        ).forEach((binding) => {
            bindings.push({
                expression: binding.expression,
                source: 'text',
                range: binding.range,
                identifiers: binding.identifiers,
                expressionStartOffset: binding.expressionStartOffset,
                scopeNames: binding.scopeNames,
                scopeDeclarations: binding.scopeDeclarations,
                lineNumber: binding.lineNumber,
                columnNumber: binding.columnNumber,
                tagName: element.tagName,
            });
        });

        const wxElifAttribute = attributeMap.get('wx:elif');
        if (wxElifAttribute) {
            const previousSibling = getPreviousElementSibling(element);
            const previousAttributes = previousSibling
                ? new Map(collectAttributeRecords(vscode, document, previousSibling, text)
                    .map((attribute) => [attribute.name, attribute]))
                : undefined;
            if (!previousAttributes?.has('wx:if') && !previousAttributes?.has('wx:elif')) {
                diagnostics.push(
                    createDiagnostic(
                        vscode,
                        wxElifAttribute.nameRange,
                        t('diagnostic.wxElifPrevious'),
                        vscode.DiagnosticSeverity.Warning
                    )
                );
            }
        }

        const wxElseAttribute = attributeMap.get('wx:else');
        if (wxElseAttribute) {
            const previousSibling = getPreviousElementSibling(element);
            const previousAttributes = previousSibling
                ? new Map(collectAttributeRecords(vscode, document, previousSibling, text)
                    .map((item) => [item.name, item]))
                : undefined;

            if (!previousAttributes?.has('wx:if') && !previousAttributes?.has('wx:elif')) {
                diagnostics.push(
                    createDiagnostic(
                        vscode,
                        wxElseAttribute.nameRange,
                        t('diagnostic.wxElsePrevious'),
                        vscode.DiagnosticSeverity.Warning
                    )
                );
            }

            if (wxElseAttribute.hasValue) {
                diagnostics.push(
                    createDiagnostic(
                        vscode,
                        wxElseAttribute.nameRange,
                        t('diagnostic.wxElseNoValue'),
                        vscode.DiagnosticSeverity.Information
                    )
                );
            }
        }

        const wxForAttribute = attributeMap.get('wx:for');
        if (wxForAttribute && !attributeMap.has('wx:key')) {
            diagnostics.push(
                createDiagnostic(
                    vscode,
                    wxForAttribute.nameRange,
                    t('diagnostic.wxForMissingKey'),
                    vscode.DiagnosticSeverity.Information
                )
            );
        }

        ['wx:for-item', 'wx:for-index'].forEach((attributeName) => {
            const attribute = attributeMap.get(attributeName);
            if (
                attributeMap.has('wx:for') &&
                attribute &&
                !getWxmlScopeIdentifier(attribute.value)
            ) {
                diagnostics.push(
                    createDiagnostic(
                        vscode,
                        getAttributeValueRange(vscode, document, attribute),
                        t('diagnostic.validIdentifier', { attribute: attributeName }),
                        vscode.DiagnosticSeverity.Warning
                    )
                );
            }
        });

        const wxKeyAttribute = attributeMap.get('wx:key');
        if (wxForAttribute && wxKeyAttribute) {
            if (!isValidWxKey(wxKeyAttribute.value)) {
                diagnostics.push(
                    createDiagnostic(
                        vscode,
                        getAttributeValueRange(vscode, document, wxKeyAttribute),
                        t('diagnostic.wxKeyFormat'),
                        vscode.DiagnosticSeverity.Warning
                    )
                );
            }
        }

        ['wx:for-item', 'wx:for-index', 'wx:key'].forEach((attributeName) => {
            const attribute = attributeMap.get(attributeName);
            if (attribute && !wxForAttribute) {
                diagnostics.push(
                    createDiagnostic(
                        vscode,
                        attribute.nameRange,
                        t('diagnostic.onlyWithWxFor', { attribute: attributeName }),
                        vscode.DiagnosticSeverity.Warning
                    )
                );
            }
        });

        if (element.tagName === 'template' && !attributeMap.has('name') && !attributeMap.has('is')) {
            const openTag = getElementOpenTag(vscode, document, element, text);
            diagnostics.push(
                createDiagnostic(
                    vscode,
                    createRangeFromOffset(vscode, document, openTag.startOffset + 1, element.tagName.length),
                    t('diagnostic.templateNameOrIs'),
                    vscode.DiagnosticSeverity.Warning
                )
            );
        }

        const templateNameAttribute = attributeMap.get('name');
        if (element.tagName === 'template' && templateNameAttribute) {
            const attribute = templateNameAttribute;
            const name = String(attribute.value || '').trim();
            if (name) {
                const entry = createAttributeMetadata(attribute, {
                    name,
                    range: getAttributeSymbolRange(vscode, document, attribute, name),
                });
                templateDefinitions.push(entry);
                if (templateNames.has(name)) {
                    diagnostics.push(
                        createDiagnostic(
                            vscode,
                            attribute.nameRange,
                            t('diagnostic.duplicateTemplate', { name }),
                            vscode.DiagnosticSeverity.Warning
                        )
                    );
                } else {
                    templateNames.set(name, entry);
                }
            }
        }

        const templateIsAttribute = attributeMap.get('is');
        if (element.tagName === 'template' && templateIsAttribute) {
            const attribute = templateIsAttribute;
            const name = unwrapMustache(attribute.value);
            const dynamic = isDynamicValue(attribute.value);
            if (name) {
                templateUsages.push(createAttributeMetadata(attribute, {
                    name,
                    dynamic,
                    range: getAttributeSymbolRange(vscode, document, attribute, name),
                }));
            }
        }

        if ((element.tagName === 'import' || element.tagName === 'include') && !attributeMap.has('src')) {
            const openTag = getElementOpenTag(vscode, document, element, text);
            diagnostics.push(
                createDiagnostic(
                    vscode,
                    createRangeFromOffset(vscode, document, openTag.startOffset + 1, element.tagName.length),
                    t('diagnostic.tagRequiresSrc', { tag: element.tagName }),
                    vscode.DiagnosticSeverity.Warning
                )
            );
        }

        const sourceAttribute = attributeMap.get('src');
        if ((element.tagName === 'import' || element.tagName === 'include') && sourceAttribute) {
            const attribute = sourceAttribute;
            const src = String(attribute.value || '').trim();
            if (src) {
                const collection = element.tagName === 'import'
                    ? imports
                    : includes;
                collection.push(createAttributeMetadata(attribute, {
                    src,
                    tagName: element.tagName,
                }));
            }
        }

        if (element.tagName === 'wxs' && !attributeMap.has('module')) {
            const openTag = getElementOpenTag(vscode, document, element, text);
            diagnostics.push(
                createDiagnostic(
                    vscode,
                    createRangeFromOffset(vscode, document, openTag.startOffset + 1, element.tagName.length),
                    t('diagnostic.wxsRequiresModule'),
                    vscode.DiagnosticSeverity.Warning
                )
            );
        }

        const wxsModuleAttribute = attributeMap.get('module');
        if (element.tagName === 'wxs' && wxsModuleAttribute) {
            const attribute = wxsModuleAttribute;
            const name = String(attribute.value || '').trim();
            if (name && !getWxmlScopeIdentifier(name)) {
                diagnostics.push(
                    createDiagnostic(
                        vscode,
                        getAttributeValueRange(vscode, document, attribute),
                        t('diagnostic.wxsModuleIdentifier'),
                        vscode.DiagnosticSeverity.Warning
                    )
                );
            }
            if (name && getWxmlScopeIdentifier(name)) {
                const entry = createAttributeMetadata(attribute, { name });
                wxsModules.push(entry);
                if (wxsModuleNames.has(name)) {
                    diagnostics.push(
                        createDiagnostic(
                            vscode,
                            attribute.nameRange,
                            t('diagnostic.duplicateWxsModule', { name }),
                            vscode.DiagnosticSeverity.Warning
                        )
                    );
                } else {
                    wxsModuleNames.set(name, entry);
                }
            }
        }

        const tagSpecificAttributes = TEMPLATE_AND_IMPORT_ATTRIBUTES_BY_TAG.get(element.tagName);
        if (tagSpecificAttributes) {
            attributes.forEach((attribute) => {
                if (tagSpecificAttributes.has(attribute.name)) {
                    semanticTokens.push({
                        range: attribute.nameRange,
                        tokenType: 'keyword',
                    });
                }
            });
        }

        return elementScope;
    }, globalScope);

    return {
        diagnostics,
        bindings,
        localReferences: collectLocalReferences(bindings),
        classReferences,
        eventHandlers,
        imports,
        includes,
        wxsModules,
        templateDefinitions,
        templateUsages,
        semanticTokens,
    };
}

export {
    analyzeWxmlDocument,
    collectLocalReferences,
};

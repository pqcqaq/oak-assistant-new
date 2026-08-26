import { t } from '../i18n';
import { collectClassReferences } from './class-references';
import { collectExpressionIdentifiers } from './expression-identifiers';
import {
    BUILTIN_TAGS,
    TEMPLATE_AND_IMPORT_ATTRIBUTES,
    WXML_EVENT_BINDINGS,
    ALIPAY_TEMPLATE_AND_IMPORT_ATTRIBUTES,
    BUILTIN_TAGS_BY_PROVIDER,
} from '../support/constants';
import {
    getMiniProgramTemplateProvider,
    getMiniProgramTemplateSyntax,
    isMiniProgramEventAttribute,
} from '../support/mini-program-provider';
import {
    getDocumentText,
    positionAt,
} from '../support/document';
import { requireMiniProgramShared } from '../support/shared';
import type * as vscodeTypes from 'vscode';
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
    WxmlParserDocument,
    WxmlParserElement,
    WxmlParserModule,
    WxmlParserNode,
    WxmlParserRoot,
} from '../types';

const {
    getElementChildren: getParserElementChildren,
    getPreviousElementSibling: getParserPreviousElementSibling,
    parseWxml,
} = requireMiniProgramShared('xml-parser');

interface OpenTag {
    startOffset: number;
    endOffset: number;
    source: string;
}

const BUILTIN_TAG_SET_BY_PROVIDER = {
    wechat: new Set(BUILTIN_TAGS_BY_PROVIDER.wechat.map((tag) => tag.name)),
    alipay: new Set(BUILTIN_TAGS_BY_PROVIDER.alipay.map((tag) => tag.name)),
};
const EVENT_BINDING_SET = new Set([
    ...WXML_EVENT_BINDINGS,
].map((attribute) => attribute.name));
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
const CUSTOM_EVENT_ATTRIBUTE = /^(?:bind|catch|mut-bind|capture-bind|capture-catch):[A-Za-z_$][\w$-]*$/u;
[...TEMPLATE_AND_IMPORT_ATTRIBUTES, ...ALIPAY_TEMPLATE_AND_IMPORT_ATTRIBUTES]
    .forEach((attribute) => {
    (attribute.tags || []).forEach((tagName) => {
        if (!TEMPLATE_AND_IMPORT_ATTRIBUTES_BY_TAG.has(tagName)) {
            TEMPLATE_AND_IMPORT_ATTRIBUTES_BY_TAG.set(tagName, new Set());
        }
        TEMPLATE_AND_IMPORT_ATTRIBUTES_BY_TAG.get(tagName)?.add(attribute.name);
    });
    });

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
    diagnostic.source = 'oak-assistant';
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
    node: WxmlParserNode | undefined,
    visit: (element: WxmlParserElement, scope: ScopeState) => ScopeState | undefined,
    scope: ScopeState = createScopeState()
): void {
    if (!node) {
        return;
    }
    if (node.nodeType === 'element') {
        const element = node as WxmlParserElement;
        const childScope = visit(element, scope) || scope;
        getParserElementChildren(element).forEach((child) => (
            walkElementTree(child, visit, childScope)
        ));
        return;
    }
    if (node.children) {
        node.children.forEach((child) => walkElementTree(child, visit, scope));
    }
}

function createSyntheticRoot(
    document: VscodeTextDocumentLike,
    sourceText = getDocumentText(document)
): {
    parsed: WxmlParserDocument;
    restoreMaskedSource(value: string): string;
    root: WxmlParserRoot;
} {
    const parsed = parseWxml(sourceText);
    return {
        parsed,
        restoreMaskedSource: (value) => value,
        root: parsed.root,
    };
}

function getElementOpenTag(
    _vscode: VscodeApi,
    _document: VscodeTextDocumentLike,
    element: WxmlParserElement,
    text: string
): OpenTag {
    const startOffset = element.startOffset;
    const endOffset = element.openTagEndOffset ?? element.endOffset;
    return {
        startOffset,
        endOffset,
        source: text.slice(startOffset, endOffset),
    };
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
    element: WxmlParserElement,
    _text: string
): AttributeRecord[] {
    return element.attributes.map((attribute) => {
        const nameStartOffset = attribute.nameStartOffset ?? element.startOffset + 1;
        const nameRange = createRangeFromOffset(
            vscode,
            document,
            nameStartOffset,
            attribute.name.length
        );
        return {
            name: attribute.name,
            value: attribute.value || '',
            hasValue: attribute.hasValue,
            nameStartOffset,
            valueStartOffset: attribute.valueStartOffset,
            valueEndOffset: attribute.valueEndOffset,
            nameRange,
            ...getRangeLocation(nameRange),
        };
    });
}

function collectTextBindings(
    vscode: VscodeApi,
    document: VscodeTextDocumentLike,
    element: WxmlParserElement,
    scope: ScopeState,
    restoreMaskedSource: (value: string) => string
): WxmlBinding[] {
    const bindings: WxmlBinding[] = [];
    for (const child of element.children) {
        if (child.nodeType !== 'text' || !child.value) {
            continue;
        }
        const textStartOffset = child.startOffset;
        const source = restoreMaskedSource(child.value);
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

function isWxmlEventAttributeName(
    name: string,
    tagName?: string,
    provider: 'wechat' | 'alipay' = 'wechat'
): boolean {
    if (provider === 'alipay') {
        return isMiniProgramEventAttribute(name, provider);
    }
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
    const syntax = getMiniProgramTemplateSyntax(document);
    if (!attributeMap.has(syntax.directives.for)) {
        return scope;
    }

    const nextScope = createScopeState(
        new Set(scope.names),
        new Map(scope.declarations)
    );
    const itemName = getWxmlScopeIdentifier(
        getAttributeValue(attributeMap, syntax.directives.forItem),
        'item'
    );
    const indexName = getWxmlScopeIdentifier(
        getAttributeValue(attributeMap, syntax.directives.forIndex),
        'index'
    );

    if (itemName) {
        nextScope.names.add(itemName);
        nextScope.declarations.set(
            itemName,
            createLoopScopeDeclaration(
                vscode,
                document,
                attributeMap.get(syntax.directives.forItem),
                attributeMap.get(syntax.directives.for),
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
                attributeMap.get(syntax.directives.forIndex),
                attributeMap.get(syntax.directives.for),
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
    root: WxmlParserRoot,
    vscode: VscodeApi,
    document: VscodeTextDocumentLike,
    text: string
): Set<string> {
    const provider = getMiniProgramTemplateProvider(document);
    const syntax = getMiniProgramTemplateSyntax(provider);
    const names = new Set<string>();

    walkElementTree(root, (element) => {
        if (element.tagName !== syntax.moduleTag) {
            return undefined;
        }
        const attributes = collectAttributeRecords(vscode, document, element, text);
        const attributeMap = new Map(attributes.map((attribute) => [attribute.name, attribute]));
        const moduleName = getWxmlScopeIdentifier(
            getAttributeValue(attributeMap, syntax.moduleNameAttribute)
        );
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
    const provider = getMiniProgramTemplateProvider(document);
    const syntax = getMiniProgramTemplateSyntax(provider);
    const blockControlAttributes = new Set(Object.values(syntax.directives));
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
    const {
        restoreMaskedSource,
        root,
    } = createSyntheticRoot(document, text);
    const globalScopeNames = collectWxsModuleNames(root, vscode, document, text);

    const globalScope = createScopeState(
        globalScopeNames,
        new Map(Array.from(
            globalScopeNames,
            (name): [string, undefined] => [name, undefined]
        ))
    );

    walkElementTree(root, (element, scope) => {
        if (BUILTIN_TAG_SET_BY_PROVIDER[provider].has(element.tagName)) {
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
                if (!blockControlAttributes.has(attribute.name)) {
                    diagnostics.push(
                        createDiagnostic(
                            vscode,
                            attribute.nameRange,
                            t(provider === 'alipay'
                                ? 'diagnostic.blockControlOnlyAlipay'
                                : 'diagnostic.blockControlOnly'),
                            vscode.DiagnosticSeverity.Warning
                        )
                    );
                }
            });
        }

        attributes.forEach((attribute) => {
            if (attribute.name.startsWith(provider === 'alipay' ? 'a:' : 'wx:')) {
                semanticTokens.push({
                    range: attribute.nameRange,
                    tokenType: 'keyword',
                });
            } else if (isWxmlEventAttributeName(attribute.name, element.tagName, provider)) {
                semanticTokens.push({
                    range: attribute.nameRange,
                    tokenType: 'function',
                });
            }

            if (isWxmlEventAttributeName(attribute.name, element.tagName, provider)) {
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
                const bindingScopeNames = attribute.name === syntax.directives.for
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

        const wxElifAttribute = attributeMap.get(syntax.directives.elif);
        if (wxElifAttribute) {
            const previousSibling = getParserPreviousElementSibling(element);
            const previousAttributes = previousSibling
                ? new Map(collectAttributeRecords(vscode, document, previousSibling, text)
                    .map((attribute) => [attribute.name, attribute]))
                : undefined;
            if (!previousAttributes?.has(syntax.directives.if) &&
                !previousAttributes?.has(syntax.directives.elif)) {
                diagnostics.push(
                    createDiagnostic(
                        vscode,
                        wxElifAttribute.nameRange,
                        t('diagnostic.wxElifPrevious').replaceAll('wx:', `${provider === 'alipay' ? 'a:' : 'wx:'}`),
                        vscode.DiagnosticSeverity.Warning
                    )
                );
            }
        }

        const wxElseAttribute = attributeMap.get(syntax.directives.else);
        if (wxElseAttribute) {
            const previousSibling = getParserPreviousElementSibling(element);
            const previousAttributes = previousSibling
                ? new Map(collectAttributeRecords(vscode, document, previousSibling, text)
                    .map((item) => [item.name, item]))
                : undefined;

            if (!previousAttributes?.has(syntax.directives.if) &&
                !previousAttributes?.has(syntax.directives.elif)) {
                diagnostics.push(
                    createDiagnostic(
                        vscode,
                        wxElseAttribute.nameRange,
                    t('diagnostic.wxElsePrevious').replaceAll('wx:', `${provider === 'alipay' ? 'a:' : 'wx:'}`),
                        vscode.DiagnosticSeverity.Warning
                    )
                );
            }

            if (wxElseAttribute.hasValue) {
                diagnostics.push(
                    createDiagnostic(
                        vscode,
                        wxElseAttribute.nameRange,
                        t('diagnostic.wxElseNoValue').replaceAll('wx:', `${provider === 'alipay' ? 'a:' : 'wx:'}`),
                        vscode.DiagnosticSeverity.Information
                    )
                );
            }
        }

        const wxForAttribute = attributeMap.get(syntax.directives.for);
        if (wxForAttribute && !attributeMap.has(syntax.directives.key)) {
            diagnostics.push(
                createDiagnostic(
                    vscode,
                    wxForAttribute.nameRange,
                    t('diagnostic.wxForMissingKey').replaceAll('wx:', `${provider === 'alipay' ? 'a:' : 'wx:'}`),
                    vscode.DiagnosticSeverity.Information
                )
            );
        }

        [syntax.directives.forItem, syntax.directives.forIndex].forEach((attributeName) => {
            const attribute = attributeMap.get(attributeName);
            if (
                attributeMap.has(syntax.directives.for) &&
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

        const wxKeyAttribute = attributeMap.get(syntax.directives.key);
        if (wxForAttribute && wxKeyAttribute) {
            if (!isValidWxKey(wxKeyAttribute.value)) {
                diagnostics.push(
                    createDiagnostic(
                        vscode,
                        getAttributeValueRange(vscode, document, wxKeyAttribute),
                        t(provider === 'alipay'
                            ? 'diagnostic.wxKeyFormatAlipay'
                            : 'diagnostic.wxKeyFormat'),
                        vscode.DiagnosticSeverity.Warning
                    )
                );
            }
        }

        [syntax.directives.forItem, syntax.directives.forIndex, syntax.directives.key].forEach((attributeName) => {
            const attribute = attributeMap.get(attributeName);
            if (attribute && !wxForAttribute) {
                diagnostics.push(
                    createDiagnostic(
                        vscode,
                        attribute.nameRange,
                        t('diagnostic.onlyWithWxFor', { attribute: attributeName })
                            .replaceAll('wx:', `${provider === 'alipay' ? 'a:' : 'wx:'}`),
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

        if (element.tagName === syntax.moduleTag && !attributeMap.has(syntax.moduleNameAttribute)) {
            const openTag = getElementOpenTag(vscode, document, element, text);
            diagnostics.push(
                createDiagnostic(
                    vscode,
                    createRangeFromOffset(vscode, document, openTag.startOffset + 1, element.tagName.length),
                    t('diagnostic.wxsRequiresModule')
                        .replaceAll('<wxs>', provider === 'alipay' ? '<import-sjs>' : '<wxs>')
                        .replaceAll('module', provider === 'alipay' ? 'name' : 'module'),
                    vscode.DiagnosticSeverity.Warning
                )
            );
        }

        const wxsModuleAttribute = attributeMap.get(syntax.moduleNameAttribute);
        if (element.tagName === syntax.moduleTag && wxsModuleAttribute) {
            const attribute = wxsModuleAttribute;
            const sourceAttribute = attributeMap.get(syntax.moduleSourceAttribute);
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
                const entry = createAttributeMetadata(attribute, {
                    name,
                    src: sourceAttribute?.value?.trim() || undefined,
                    sourceAttributeName: syntax.moduleSourceAttribute,
                    sourceRange: sourceAttribute
                        ? getAttributeValueRange(vscode, document, sourceAttribute)
                        : undefined,
                    tagName: element.tagName,
                });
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
        } else if (element.tagName === syntax.moduleTag) {
            const sourceAttribute = attributeMap.get(syntax.moduleSourceAttribute);
            if (sourceAttribute?.value?.trim()) {
                wxsModules.push(createAttributeMetadata(sourceAttribute, {
                    src: sourceAttribute.value.trim(),
                    sourceAttributeName: syntax.moduleSourceAttribute,
                    sourceRange: getAttributeValueRange(vscode, document, sourceAttribute),
                    tagName: element.tagName,
                }));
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

'use strict';

const { DOMParser } = require('@xmldom/xmldom');
const { collectExpressionIdentifiers } = require('./expression-identifiers');
const { collectClassReferences } = require('./class-references');
const { t } = require('../i18n');
const { maskRawExpressionLessThan } = require('./wxml-source');
const {
    BUILTIN_TAGS,
    TEMPLATE_AND_IMPORT_ATTRIBUTES,
    WXML_EVENT_BINDINGS,
} = require('../support/constants');
const {
    getDocumentText,
    offsetAt,
    positionAt,
} = require('../support/document');

const BUILTIN_TAG_SET = new Set(BUILTIN_TAGS.map((tag) => tag.name));
const EVENT_BINDING_SET = new Set(WXML_EVENT_BINDINGS.map((attribute) => attribute.name));
const TEMPLATE_AND_IMPORT_ATTRIBUTES_BY_TAG = new Map();
const WXML_SCOPE_IDENTIFIER = /^[A-Za-z_$][\w$]*$/u;
const WXML_KEY_PROPERTY_NAME = /^[A-Za-z_$][\w$]*$/u;
const CUSTOM_EVENT_ATTRIBUTE = /^(?:bind|catch|mut-bind|capture-bind|capture-catch):[A-Za-z_$][\w$-]*$/u;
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
        TEMPLATE_AND_IMPORT_ATTRIBUTES_BY_TAG.get(tagName).add(attribute.name);
    });
});

function createDomParser() {
    return new DOMParser({
        locator: true,
        onError() {},
    });
}

function createRangeFromOffset(vscode, document, startOffset, length = 1) {
    const start = positionAt(document, startOffset, vscode);
    const end = positionAt(document, startOffset + Math.max(length, 1), vscode);
    return new vscode.Range(
        start.line,
        start.character,
        end.line,
        end.character
    );
}

function createDiagnostic(vscode, range, message, severity) {
    const diagnostic = new vscode.Diagnostic(range, message, severity);
    diagnostic.source = 'oak-wechat-mp-xml';
    return diagnostic;
}

function unwrapMustache(expression) {
    const trimmed = String(expression || '').trim();
    const match = /^\{\{([\s\S]*)\}\}$/.exec(trimmed);
    if (match) {
        return match[1].trim();
    }
    return trimmed;
}

function getUnwrappedMustacheValueLocation(value) {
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

function getRangeLocation(range) {
    return {
        lineNumber: range.start.line + 1,
        columnNumber: range.start.character + 1,
    };
}

function collectMustacheBindings(value, valueStartOffset, document, vscode) {
    const source = String(value || '');
    const bindings = [];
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

function getElementChildren(node) {
    const children = [];
    const childNodes = node?.childNodes || [];
    for (let index = 0; index < childNodes.length; index += 1) {
        const child = childNodes.item(index);
        if (child?.nodeType === 1) {
            children.push(child);
        }
    }
    return children;
}

function getPreviousElementSibling(node) {
    let current = node?.previousSibling;
    while (current) {
        if (current.nodeType === 1) {
            return current;
        }
        current = current.previousSibling;
    }
    return undefined;
}

function createScopeState(names = new Set(), declarations = new Map()) {
    return {
        names,
        declarations,
    };
}

function walkElementTree(node, visit, scope = createScopeState()) {
    if (!node || node.nodeType !== 1) {
        return;
    }
    const childScope = visit(node, scope) || scope;
    getElementChildren(node).forEach((child) => walkElementTree(child, visit, childScope));
}

function createSyntheticRoot(document) {
    const parser = createDomParser();
    const masked = maskRawExpressionLessThan(getDocumentText(document));
    const wrapped = `<root ${SYNTHETIC_ROOT_ATTRIBUTES}>\n${masked.source}\n</root>`;
    const parsed = parser.parseFromString(wrapped, 'text/xml');
    return {
        restoreMaskedSource: masked.restore,
        root: parsed.documentElement,
    };
}

function findOpenTagEnd(text, startOffset) {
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

function getDomNodeOffset(vscode, document, node) {
    const line = Math.max((node?.lineNumber || 2) - 2, 0);
    const character = Math.max((node?.columnNumber || 1) - 1, 0);
    return offsetAt(document, new vscode.Position(line, character));
}

function getElementOpenTag(vscode, document, element, text) {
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
function scanOpenTagAttributes(openTag) {
    const attributes = [];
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
        let valueStart;
        let valueEnd;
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

function getAttributeSymbolRange(vscode, document, attribute, symbol) {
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

function getAttributeUnwrappedValueRange(vscode, document, attribute) {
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

function collectAttributeRecords(vscode, document, element, text) {
    const openTag = getElementOpenTag(vscode, document, element, text);
    const scannedAttributes = scanOpenTagAttributes(openTag);
    const scannedByName = new Map(scannedAttributes.map((attribute) => [attribute.name, attribute]));

    return Array.from({ length: element.attributes?.length || 0 }, (_, index) => {
        const attribute = element.attributes.item(index);
        const scanned = scannedByName.get(attribute.name) || {};
        const nameStartOffset = scanned.nameStartOffset ?? getDomNodeOffset(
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
        return {
            name: attribute.name,
            value: scanned.value ?? attribute.value,
            hasValue: scanned.hasValue ?? attribute.value !== '',
            nameStartOffset,
            valueStartOffset: scanned.valueStartOffset,
            valueEndOffset: scanned.valueEndOffset,
            nameRange,
            ...getRangeLocation(nameRange),
        };
    });
}

function collectTextBindings(
    vscode,
    document,
    element,
    scope,
    restoreMaskedSource
) {
    const bindings = [];
    const childNodes = element?.childNodes || [];

    for (let index = 0; index < childNodes.length; index += 1) {
        const child = childNodes.item(index);
        if (child?.nodeType !== 3 || !child.data) {
            continue;
        }

        const textStartOffset = getDomNodeOffset(vscode, document, child);
        const source = restoreMaskedSource(child.data);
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

function getAttributeValue(attributeMap, name) {
    return String(attributeMap.get(name)?.value || '').trim();
}

function getWxmlScopeIdentifier(value, fallback?: string) {
    const name = String(value || '').trim() || fallback;
    return WXML_SCOPE_IDENTIFIER.test(name) ? name : undefined;
}

function isDynamicValue(value) {
    return /\{\{[\s\S]*?\}\}/u.test(String(value || ''));
}

function getAttributeValueRange(vscode, document, attribute) {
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

function createAttributeMetadata(attribute, extra: any = {}) {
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

function isValidWxKey(value) {
    const key = String(value || '').trim();
    return key === '*this' || WXML_KEY_PROPERTY_NAME.test(key);
}

function isWxmlEventAttributeName(name) {
    return EVENT_BINDING_SET.has(name) || CUSTOM_EVENT_ATTRIBUTE.test(name);
}

function createLoopScopeDeclaration(
    vscode,
    document,
    attribute,
    loopAttribute,
    name,
    kind
) {
    const explicitName = getWxmlScopeIdentifier(attribute?.value);
    const declarationAttribute = explicitName ? attribute : loopAttribute;
    if (!declarationAttribute) {
        return undefined;
    }
    return createAttributeMetadata(declarationAttribute, {
        attributeName: declarationAttribute.name,
        kind,
        name,
        implicit: !explicitName,
        range: explicitName
            ? getAttributeSymbolRange(vscode, document, attribute, name)
            : declarationAttribute.nameRange,
    });
}

function createElementScope(scope, attributeMap, vscode, document) {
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

function collectLocalReferences(bindings) {
    const references = [];
    bindings.forEach((binding) => {
        const declarations = new Map<string, any>(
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

function collectWxsModuleNames(root, vscode, document, text) {
    const names = new Set();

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

function analyzeWxmlDocument(document, options: any) {
    const { vscode } = options;
    const text = getDocumentText(document);
    const diagnostics = [];
    const bindings = [];
    const classReferences = [];
    const eventHandlers = [];
    const semanticTokens = [];
    const imports = [];
    const includes = [];
    const wxsModules = [];
    const templateDefinitions = [];
    const templateUsages = [];
    const templateNames = new Map();
    const wxsModuleNames = new Map();
    const {
        restoreMaskedSource,
        root,
    } = createSyntheticRoot(document);
    const globalScopeNames = collectWxsModuleNames(root, vscode, document, text);

    const globalScope = createScopeState(
        globalScopeNames,
        new Map(Array.from(globalScopeNames, (name) => [name, undefined]))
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

        if (element.tagName !== 'block' && attributeMap.has('class')) {
            classReferences.push(...collectClassReferences(
                attributeMap.get('class'),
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
            } else if (isWxmlEventAttributeName(attribute.name)) {
                semanticTokens.push({
                    range: attribute.nameRange,
                    tokenType: 'function',
                });
            }

            if (isWxmlEventAttributeName(attribute.name)) {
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

        if (attributeMap.has('wx:elif')) {
            const previousSibling = getPreviousElementSibling(element);
            const previousAttributes = previousSibling
                ? new Map(collectAttributeRecords(vscode, document, previousSibling, text)
                    .map((attribute) => [attribute.name, attribute]))
                : undefined;
            if (!previousAttributes?.has('wx:if') && !previousAttributes?.has('wx:elif')) {
                const attribute = attributeMap.get('wx:elif');
                diagnostics.push(
                    createDiagnostic(
                        vscode,
                        attribute.nameRange,
                        t('diagnostic.wxElifPrevious'),
                        vscode.DiagnosticSeverity.Warning
                    )
                );
            }
        }

        if (attributeMap.has('wx:else')) {
            const attribute = attributeMap.get('wx:else');
            const previousSibling = getPreviousElementSibling(element);
            const previousAttributes = previousSibling
                ? new Map(collectAttributeRecords(vscode, document, previousSibling, text)
                    .map((item) => [item.name, item]))
                : undefined;

            if (!previousAttributes?.has('wx:if') && !previousAttributes?.has('wx:elif')) {
                diagnostics.push(
                    createDiagnostic(
                        vscode,
                        attribute.nameRange,
                        t('diagnostic.wxElsePrevious'),
                        vscode.DiagnosticSeverity.Warning
                    )
                );
            }

            if (attribute.hasValue) {
                diagnostics.push(
                    createDiagnostic(
                        vscode,
                        attribute.nameRange,
                        t('diagnostic.wxElseNoValue'),
                        vscode.DiagnosticSeverity.Information
                    )
                );
            }
        }

        if (attributeMap.has('wx:for') && !attributeMap.has('wx:key')) {
            const attribute = attributeMap.get('wx:for');
            diagnostics.push(
                createDiagnostic(
                    vscode,
                    attribute.nameRange,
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

        if (attributeMap.has('wx:for') && attributeMap.has('wx:key')) {
            const attribute = attributeMap.get('wx:key');
            if (!isValidWxKey(attribute.value)) {
                diagnostics.push(
                    createDiagnostic(
                        vscode,
                        getAttributeValueRange(vscode, document, attribute),
                        t('diagnostic.wxKeyFormat'),
                        vscode.DiagnosticSeverity.Warning
                    )
                );
            }
        }

        ['wx:for-item', 'wx:for-index', 'wx:key'].forEach((attributeName) => {
            if (attributeMap.has(attributeName) && !attributeMap.has('wx:for')) {
                const attribute = attributeMap.get(attributeName);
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

        if (element.tagName === 'template' && attributeMap.has('name')) {
            const attribute = attributeMap.get('name');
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

        if (element.tagName === 'template' && attributeMap.has('is')) {
            const attribute = attributeMap.get('is');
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

        if ((element.tagName === 'import' || element.tagName === 'include') && attributeMap.has('src')) {
            const attribute = attributeMap.get('src');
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

        if (element.tagName === 'wxs' && attributeMap.has('module')) {
            const attribute = attributeMap.get('module');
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

module.exports = {
    analyzeWxmlDocument,
    collectLocalReferences,
};

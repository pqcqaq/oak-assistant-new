import {
    collectExpressionIdentifiers,
    collectExpressionNames,
} from './expression-identifiers';
import {
    OAK_RUNTIME_PROPS,
    OAK_TEMPLATE_GLOBALS,
    OAK_TEMPLATE_METHODS,
} from '../support/constants';
import type {
    ComponentAnalysis,
    ComponentEntry,
    LinkingEntry,
    RangeLocation,
    TemplateLinking,
    WxmlBinding,
    WxmlAnalysis,
} from '../types';

const OAK_INJECTED_NAME_SET = new Set([
    ...OAK_RUNTIME_PROPS.map((prop) => prop.name),
    ...OAK_TEMPLATE_GLOBALS,
]);
const OAK_INJECTED_METHOD_SET = new Set(OAK_TEMPLATE_METHODS);

function classifyName(
    name: string,
    componentAnalysis: ComponentAnalysis
): 'data' | 'formData' | 'property' | 'method' | undefined {
    if (componentAnalysis.dataFieldNames.includes(name)) {
        return 'data';
    }
    if (componentAnalysis.formDataKeys.includes(name)) {
        return 'formData';
    }
    if (componentAnalysis.propertyNames.includes(name)) {
        return 'property';
    }
    if (componentAnalysis.methodNames.includes(name)) {
        return 'method';
    }
    return undefined;
}

function findEntryByName(
    componentAnalysis: ComponentAnalysis,
    kind: 'data' | 'formData' | 'property' | 'method',
    name: string
): ComponentEntry | undefined {
    const map = {
        data: componentAnalysis.dataEntries || [],
        formData: componentAnalysis.formDataEntries || [],
        property: componentAnalysis.propertyEntries || [],
        method: componentAnalysis.methodEntries || [],
    };
    return map[kind].find((entry) => entry.name === name);
}

function isLocallyScoped(name: string, entry: WxmlBinding): boolean {
    return (entry.scopeNames || []).includes(name);
}

function isOakInjectedName(name: string): boolean {
    return OAK_INJECTED_NAME_SET.has(name);
}

function classifyEventHandler(
    name: string,
    componentAnalysis: ComponentAnalysis
): 'method' | 'data' | 'injectedMethod' | undefined {
    if (componentAnalysis.methodNames.includes(name)) {
        return 'method';
    }
    const dataEntry = (componentAnalysis.dataEntries || [])
        .find((entry) => entry.name === name);
    if (dataEntry?.type === 'function') {
        return 'data';
    }
    return OAK_INJECTED_METHOD_SET.has(name)
        ? 'injectedMethod'
        : undefined;
}

function getRangeLocation(
    range: { start?: { line: number; character: number } } | undefined,
    fallback: RangeLocation
): RangeLocation {
    if (!range?.start) {
        return {
            lineNumber: fallback?.lineNumber,
            columnNumber: fallback?.columnNumber,
        };
    }

    return {
        lineNumber: range.start.line + 1,
        columnNumber: range.start.character + 1,
    };
}

function getIdentifierEntries(binding: WxmlBinding): WxmlBinding['identifiers'] {
    return Array.isArray(binding.identifiers) && binding.identifiers.length > 0
        ? binding.identifiers
        : collectExpressionIdentifiers(binding.expression);
}

function isOakPathLiteral(binding: WxmlBinding): boolean {
    return (
        binding.attributeName === 'oakPath' &&
        /^\$\$[A-Za-z0-9_-]+$/u.test(String(binding.expression || '').trim())
    );
}

function buildOakTemplateLinking({
    wxmlAnalysis,
    componentAnalysis,
}: {
    wxmlAnalysis: WxmlAnalysis;
    componentAnalysis: ComponentAnalysis;
}): TemplateLinking {
    const boundDataExpressions: LinkingEntry[] = [];
    const eventHandlers: LinkingEntry[] = [];
    const undeclaredData: LinkingEntry[] = [];
    const unresolved: LinkingEntry[] = [];

    const seenBound = new Set();
    const seenEvents = new Set();
    const seenUnresolved = new Set();

    wxmlAnalysis.bindings.forEach((binding) => {
        if (isOakPathLiteral(binding)) {
            return;
        }
        getIdentifierEntries(binding).forEach((identifier) => {
            const name = identifier.name;
            if (isLocallyScoped(name, binding) || isOakInjectedName(name)) {
                return;
            }
            const kind = classifyName(name, componentAnalysis);
            const range = identifier.range || binding.range;
            const location = getRangeLocation(range, binding);
            const key = `${kind || 'missing'}:${name}:${binding.attributeName || binding.source || ''}:${location.lineNumber}:${location.columnNumber}`;
            if (kind) {
                if (!seenBound.has(key)) {
                    const linkedEntry = {
                        name,
                        expression: name,
                        originalExpression: binding.expression,
                        kind,
                        target: findEntryByName(componentAnalysis, kind, name),
                        range,
                        location,
                        attributeName: binding.attributeName,
                    };
                    boundDataExpressions.push(linkedEntry);
                    if (kind === 'formData') {
                        undeclaredData.push({
                            ...linkedEntry,
                            name,
                            context: 'formData',
                        });
                    }
                    seenBound.add(key);
                }
            } else if (!seenUnresolved.has(key)) {
                    unresolved.push({
                        name,
                        originalExpression: binding.expression,
                        context: 'binding',
                        range,
                        attributeName: binding.attributeName,
                        tagName: binding.tagName,
                        location,
                });
                seenUnresolved.add(key);
            }
        });
    });

    wxmlAnalysis.eventHandlers.forEach((handler) => {
        const kind = classifyEventHandler(handler.name, componentAnalysis);
        const key = `${kind || 'missing'}:${handler.name}:${handler.attributeName}:${handler.lineNumber}:${handler.columnNumber}`;
        if (kind) {
            if (!seenEvents.has(key)) {
                eventHandlers.push({
                    name: handler.name,
                    kind,
                    target: kind === 'injectedMethod'
                        ? undefined
                        : findEntryByName(componentAnalysis, kind, handler.name),
                    attributeName: handler.attributeName,
                    range: handler.range,
                    location: {
                        lineNumber: handler.lineNumber,
                        columnNumber: handler.columnNumber,
                    },
                });
                seenEvents.add(key);
            }
        } else if (!seenUnresolved.has(key)) {
            unresolved.push({
                name: handler.name,
                context: 'event',
                range: handler.range,
                attributeName: handler.attributeName,
                tagName: handler.tagName,
                location: {
                    lineNumber: handler.lineNumber,
                    columnNumber: handler.columnNumber,
                },
            });
            seenUnresolved.add(key);
        }
    });

    return {
        boundDataExpressions,
        eventHandlers,
        undeclaredData,
        unresolved,
    };
}

export {
    buildOakTemplateLinking,
    collectExpressionIdentifiers,
    collectExpressionNames,
};

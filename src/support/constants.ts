import {
    localizeExternalText,
    t,
} from '../i18n';
import { requireWechatMpShared } from './shared';
import type { ComponentProp, NativeAttributeDefinition } from '../types';

const {
    COMMON_ATTRIBUTES: WECHAT_COMMON_ATTRIBUTES,
    COMPONENTS: WECHAT_NATIVE_COMPONENTS,
} = requireWechatMpShared('native-components');

const DEFAULT_METADATA_PATH =
    'node_modules/.cache/oak-cli-wechat-mp-props/wechat-mp-component-props.json';
const OUTPUT_CHANNEL_NAME = 'oak-assistant';
const TEMPLATE_LANGUAGES = ['xml', 'html', 'wxml'];
const TEMPLATE_FILE_PATTERNS = [
    '**/src/pages/**/index.xml',
    '**/src/pages/**/index.wxml',
    '**/src/components/**/index.xml',
    '**/src/components/**/index.wxml',
    '**/src/**/*.wxml',
];

const OAK_RUNTIME_PROPS = [
    { name: 'oakId', type: 'string', source: 'Oak runtime' },
    { name: 'oakPath', type: 'string', source: 'Oak runtime' },
    { name: 'oakFullpath', type: 'string', source: 'Oak runtime' },
    { name: 'oakParent', type: 'string', source: 'Oak runtime' },
    { name: 'oakParentEntity', type: 'string', source: 'Oak runtime' },
    { name: 'oakFrom', type: 'string', source: 'Oak runtime' },
    { name: 'oakActions', type: 'array', source: 'Oak runtime' },
    { name: 'oakCascadeActions', type: 'object', source: 'Oak runtime' },
    { name: 'oakFilters', type: 'array', source: 'Oak runtime' },
    { name: 'oakZombie', type: 'boolean', source: 'Oak runtime' },
    { name: 'oakStale', type: 'boolean', source: 'Oak runtime' },
    {
        name: 'oakAutoUnmount',
        type: 'boolean',
        source: 'Oak runtime',
        deprecated: true,
    },
    {
        name: 'oakDisablePulldownRefresh',
        type: 'boolean',
        source: 'Oak runtime',
    },
].map((prop) => ({
    ...prop,
    get source() {
        return t('source.oakRuntime');
    },
}));

const OAK_TEMPLATE_GLOBALS = [
    't',
    'oakExecuting',
    'oakFocused',
    'oakModified',
    'oakDirty',
    'oakLoading',
    'oakLoadingMore',
    'oakPullDownRefreshLoading',
    'oakEntity',
    'oakLegalActions',
    'oakLocales',
    'oakLocalesVersion',
    'oakLng',
    'oakDefaultLng',
    'oakPagination',
    'width',
];

const OAK_TEMPLATE_METHODS = [
    'loadMore',
    'refresh',
    'execute',
    'navigateBack',
    'navigateTo',
    'redirectTo',
    'switchTab',
    'reRender',
    'clean',
];

function appendDocumentationUrl(
    documentation: string | undefined,
    documentationUrl: string | undefined
): string {
    return [
        documentation,
        documentationUrl
            ? `[${t('common.wechatDocumentation')}](${documentationUrl})`
            : '',
    ].filter(Boolean).join('\n\n');
}

function createNativeAttribute(
    attribute: NativeAttributeDefinition,
    tagName: string,
    getDetail: () => string = () => t('native.attributeDetail', { tag: tagName })
): ComponentProp {
    return {
        name: attribute.name,
        type: attribute.type,
        get detail() {
            return getDetail();
        },
        get documentation() {
            return appendDocumentationUrl(
                localizeExternalText(
                    attribute.documentation,
                    'native.attributeDocumentation',
                    { attribute: attribute.name, tag: tagName }
                ),
                attribute.documentationUrl
            );
        },
        get values() {
            return (attribute.values || []).map((value) => ({
                ...value,
                documentation: localizeExternalText(
                    value.documentation,
                    'native.valueDocumentation',
                    {
                        attribute: attribute.name,
                        value: value.name,
                    }
                ),
            }));
        },
        snippet: attribute.type === 'boolean'
            ? `${attribute.name}="{{\${1:true}}}"`
            : `${attribute.name}="\${1}"`,
    };
}

const BUILTIN_TAGS = WECHAT_NATIVE_COMPONENTS.map((component) => ({
    name: component.name,
    get detail() {
        return t('native.componentDetail');
    },
    get documentation() {
        return appendDocumentationUrl(
            localizeExternalText(
                component.documentation,
                'native.componentDocumentation',
                { tag: component.name }
            ),
            component.documentationUrl
        );
    },
    documentationUrl: component.documentationUrl,
    attributes: component.attributes.map((attribute) => (
        createNativeAttribute(attribute, component.name)
    )),
}));

const WXML_COMMON_ATTRIBUTES = WECHAT_COMMON_ATTRIBUTES.map((attribute) => (
    createNativeAttribute(
        attribute,
        'common',
        () => t('source.wxmlBuiltin')
    )
));

const WXML_DIRECTIVE_ATTRIBUTES = [
    {
        name: 'wx:if',
        get detail() { return t('directive.conditionalDetail'); },
        get documentation() { return t('directive.ifDocumentation'); },
        snippet: 'wx:if="{{${1:condition}}}"',
    },
    {
        name: 'wx:elif',
        get detail() { return t('directive.conditionalDetail'); },
        get documentation() { return t('directive.elifDocumentation'); },
        snippet: 'wx:elif="{{${1:condition}}}"',
    },
    {
        name: 'wx:else',
        get detail() { return t('directive.conditionalDetail'); },
        get documentation() { return t('directive.elseDocumentation'); },
        snippet: 'wx:else',
    },
    {
        name: 'hidden',
        get detail() { return t('directive.visibilityDetail'); },
        get documentation() { return t('directive.hiddenDocumentation'); },
        snippet: 'hidden="{{${1:condition}}}"',
    },
    {
        name: 'wx:for',
        get detail() { return t('directive.listDetail'); },
        get documentation() { return t('directive.forDocumentation'); },
        snippet: 'wx:for="{{${1:list}}}"',
    },
    {
        name: 'wx:for-item',
        get detail() { return t('directive.itemDetail'); },
        get documentation() { return t('directive.itemDocumentation'); },
        snippet: 'wx:for-item="${1:item}"',
    },
    {
        name: 'wx:for-index',
        get detail() { return t('directive.indexDetail'); },
        get documentation() { return t('directive.indexDocumentation'); },
        snippet: 'wx:for-index="${1:index}"',
    },
    {
        name: 'wx:key',
        get detail() { return t('directive.keyDetail'); },
        get documentation() { return t('directive.keyDocumentation'); },
        snippet: 'wx:key="${1:id}"',
    },
];

const TEMPLATE_AND_IMPORT_ATTRIBUTES = [
    {
        name: 'name',
        get detail() { return t('template.declarationDetail'); },
        get documentation() { return t('template.declarationDocumentation'); },
        snippet: 'name="${1:templateName}"',
        tags: ['template'],
    },
    {
        name: 'is',
        get detail() { return t('template.usageDetail'); },
        get documentation() { return t('template.usageDocumentation'); },
        snippet: 'is="${1:templateName}"',
        tags: ['template'],
    },
    {
        name: 'data',
        get detail() { return t('template.dataDetail'); },
        get documentation() { return t('template.dataDocumentation'); },
        snippet: 'data="{{${1:...item}}}"',
        tags: ['template'],
    },
    {
        name: 'src',
        get detail() { return t('template.sourceDetail'); },
        get documentation() { return t('template.sourceDocumentation'); },
        snippet: 'src="${1:path/to/file.wxml}"',
        tags: ['import', 'include', 'wxs'],
    },
    {
        name: 'module',
        get detail() { return t('template.moduleDetail'); },
        get documentation() { return t('template.moduleDocumentation'); },
        snippet: 'module="${1:utils}"',
        tags: ['wxs'],
    },
];

const WXML_TOUCH_EVENTS = [
    'touchstart',
    'touchmove',
    'touchcancel',
    'touchend',
];

const WXML_BUBBLING_EVENTS = [
    'touchstart',
    'touchmove',
    'touchcancel',
    'touchend',
    'tap',
    'longpress',
    'longtap',
    'transitionend',
    'animationstart',
    'animationiteration',
    'animationend',
    'touchforcechange',
    'input',
    'change',
    'confirm',
    'blur',
    'focus',
    'scroll',
    'scrolltoupper',
    'scrolltolower',
];

const WXML_EVENT_PREFIXES = [
    {
        prefix: 'bind',
        separator: '',
        get detail() { return t('event.bubbleDetail'); },
        get documentation() { return t('event.bubbleDocumentation'); },
        events: WXML_BUBBLING_EVENTS,
    },
    {
        prefix: 'bind',
        separator: ':',
        get detail() { return t('event.bubbleDetail'); },
        get documentation() { return t('event.bubbleColonDocumentation'); },
        events: WXML_BUBBLING_EVENTS,
    },
    {
        prefix: 'catch',
        separator: '',
        get detail() { return t('event.catchDetail'); },
        get documentation() { return t('event.catchDocumentation'); },
        events: WXML_BUBBLING_EVENTS,
    },
    {
        prefix: 'catch',
        separator: ':',
        get detail() { return t('event.catchDetail'); },
        get documentation() { return t('event.catchColonDocumentation'); },
        events: WXML_BUBBLING_EVENTS,
    },
    {
        prefix: 'mut-bind',
        separator: ':',
        get detail() { return t('event.mutDetail'); },
        get documentation() { return t('event.mutDocumentation'); },
        events: WXML_BUBBLING_EVENTS,
    },
    {
        prefix: 'capture-bind',
        separator: ':',
        get detail() { return t('event.captureDetail'); },
        get documentation() { return t('event.captureDocumentation'); },
        events: WXML_TOUCH_EVENTS,
    },
    {
        prefix: 'capture-catch',
        separator: ':',
        get detail() { return t('event.captureCatchDetail'); },
        get documentation() { return t('event.captureCatchDocumentation'); },
        events: WXML_TOUCH_EVENTS,
    },
];

const WXML_EVENT_BINDINGS = WXML_EVENT_PREFIXES.flatMap((definition) => (
    definition.events.map((eventName) => ({
        name: `${definition.prefix}${definition.separator}${eventName}`,
        get detail() { return `${definition.detail}: ${eventName}`; },
        get documentation() { return definition.documentation; },
        snippet: `${definition.prefix}${definition.separator}${eventName}="\${1:handlerName}"`,
    }))
));

const WXML_SEMANTIC_TOKEN_TYPES = ['keyword', 'function', 'type'];

export {
    BUILTIN_TAGS,
    DEFAULT_METADATA_PATH,
    OAK_RUNTIME_PROPS,
    OAK_TEMPLATE_GLOBALS,
    OAK_TEMPLATE_METHODS,
    OUTPUT_CHANNEL_NAME,
    TEMPLATE_AND_IMPORT_ATTRIBUTES,
    TEMPLATE_FILE_PATTERNS,
    TEMPLATE_LANGUAGES,
    WXML_COMMON_ATTRIBUTES,
    WXML_BUBBLING_EVENTS,
    WXML_DIRECTIVE_ATTRIBUTES,
    WXML_EVENT_BINDINGS,
    WXML_EVENT_PREFIXES,
    WXML_SEMANTIC_TOKEN_TYPES,
    WXML_TOUCH_EVENTS,
};

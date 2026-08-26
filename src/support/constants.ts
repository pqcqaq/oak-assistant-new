import {
    localizeExternalText,
    t,
} from '../i18n';
import { requireMiniProgramShared } from './shared';
import {
    getMiniProgramDocumentationTranslationKey,
} from './mini-program-provider';
import type { ComponentProp, NativeAttributeDefinition } from '../types';

const {
    COMMON_ATTRIBUTES: WECHAT_COMMON_ATTRIBUTES,
    COMPONENTS: WECHAT_NATIVE_COMPONENTS,
    ALIPAY_COMPONENTS: ALIPAY_NATIVE_COMPONENT_DEFINITIONS,
} = requireMiniProgramShared('native-components');


const DEFAULT_METADATA_PATH =
    'node_modules/.cache/oak-cli-wechat-mp-props/wechat-mp-component-props.json';
const ALIPAY_METADATA_PATH =
    'node_modules/.cache/oak-cli-alipay-mp-props/alipay-mp-component-props.json';
const OUTPUT_CHANNEL_NAME = 'oak-assistant';
const TEMPLATE_LANGUAGES = ['xml', 'html', 'wxml', 'axml'];
const TEMPLATE_FILE_PATTERNS = [
    '**/src/pages/**/index.xml',
    '**/src/pages/**/index.wechat.xml',
    '**/src/pages/**/index.wxml',
    '**/src/components/**/index.xml',
    '**/src/components/**/index.wechat.xml',
    '**/src/components/**/index.wxml',
    '**/src/pages/**/index.axml',
    '**/src/components/**/index.axml',
    '**/src/pages/**/index.ali.xml',
    '**/src/components/**/index.ali.xml',
    '**/src/**/*.wxml',
    '**/src/**/*.axml',
    '**/src/**/*.ali.xml',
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
    documentationUrl: string | undefined,
    provider: 'wechat' | 'alipay' = 'wechat'
): string {
    return [
        documentation,
        documentationUrl
            ? `[${t(getMiniProgramDocumentationTranslationKey(provider))}](${documentationUrl})`
            : '',
    ].filter(Boolean).join('\n\n');
}

function createNativeAttribute(
    attribute: NativeAttributeDefinition,
    tagName: string,
    getDetail: () => string = () => t('native.attributeDetail', { tag: tagName }),
    provider: 'wechat' | 'alipay' = 'wechat'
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
                attribute.documentationUrl,
                provider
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

function mapNativeComponents(components: Array<{
    name: string;
    documentation?: string;
    documentationUrl?: string;
    attributes: NativeAttributeDefinition[];
}>, provider: 'wechat' | 'alipay' = 'wechat') {
    return components.map((component) => ({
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
            component.documentationUrl,
            provider
        );
    },
    documentationUrl: component.documentationUrl,
        attributes: component.attributes.map((attribute) => (
            createNativeAttribute(
                attribute,
                component.name,
                undefined,
                provider
            )
    )),
    }));
}

const BUILTIN_TAGS = mapNativeComponents(WECHAT_NATIVE_COMPONENTS);
const ALIPAY_BUILTIN_TAGS = mapNativeComponents(
    (ALIPAY_NATIVE_COMPONENT_DEFINITIONS || []) as Array<{
        name: string;
        documentation?: string;
        documentationUrl?: string;
        attributes: NativeAttributeDefinition[];
    }>,
    'alipay'
);

const BUILTIN_TAGS_BY_PROVIDER = {
    wechat: BUILTIN_TAGS,
    alipay: ALIPAY_BUILTIN_TAGS,
};

const WXML_COMMON_ATTRIBUTES = WECHAT_COMMON_ATTRIBUTES.map((attribute) => (
    createNativeAttribute(
        attribute,
        'common',
        () => t('source.wxmlBuiltin')
    )
));
const ALIPAY_COMMON_ATTRIBUTES = WECHAT_COMMON_ATTRIBUTES.map((attribute) => (
    createNativeAttribute(
        attribute,
        'common',
        () => t('source.alipayBuiltin'),
        'alipay'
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

const ALIPAY_DIRECTIVE_ATTRIBUTES = [
    ['a:if', 'if'], ['a:elif', 'elif'], ['a:else', 'else'],
    ['a:for', 'for'], ['a:for-item', 'forItem'],
    ['a:for-index', 'forIndex'], ['a:key', 'key'],
].map(([name, kind]) => ({
    name,
    get detail() { return t('directive.conditionalDetail'); },
    get documentation() { return t(`directive.${kind}Documentation`); },
    snippet: kind === 'else' ? name : `${name}="{{\${1:value}}}"`,
}));

const ALIPAY_EVENT_BINDINGS = [
    'tap', 'longTap', 'touchStart', 'touchMove', 'touchEnd', 'change',
    'input', 'confirm', 'focus', 'blur', 'scroll', 'submit', 'load', 'error',
].flatMap((eventName) => [
    {
        name: `on${eventName.charAt(0).toUpperCase()}${eventName.slice(1)}`,
        get detail() { return t('event.bubbleDetail'); },
        get documentation() { return t('event.bubbleDocumentation'); },
        snippet: `on${eventName.charAt(0).toUpperCase()}${eventName.slice(1)}="\${1:handlerName}"`,
    },
    {
        name: `catch${eventName.charAt(0).toUpperCase()}${eventName.slice(1)}`,
        get detail() { return t('event.catchDetail'); },
        get documentation() { return t('event.catchDocumentation'); },
        snippet: `catch${eventName.charAt(0).toUpperCase()}${eventName.slice(1)}="\${1:handlerName}"`,
    },
]);

const ALIPAY_TEMPLATE_AND_IMPORT_ATTRIBUTES = [
    {
        name: 'name',
        get detail() { return t('template.declarationDetail'); },
        get documentation() { return t('template.declarationDocumentation'); },
        snippet: 'name="${1:templateName}"',
        tags: ['template', 'import-sjs'],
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
        name: 'from',
        get detail() { return t('template.sourceDetail'); },
        get documentation() { return t('template.sourceDocumentation'); },
        snippet: 'from="${1:path/to/file.sjs}"',
        tags: ['import-sjs'],
    },
];

const WXML_SEMANTIC_TOKEN_TYPES = ['keyword', 'function', 'type'];

export {
    BUILTIN_TAGS,
    BUILTIN_TAGS_BY_PROVIDER,
    ALIPAY_BUILTIN_TAGS,
    DEFAULT_METADATA_PATH,
    ALIPAY_METADATA_PATH,
    OAK_RUNTIME_PROPS,
    OAK_TEMPLATE_GLOBALS,
    OAK_TEMPLATE_METHODS,
    OUTPUT_CHANNEL_NAME,
    TEMPLATE_AND_IMPORT_ATTRIBUTES,
    TEMPLATE_FILE_PATTERNS,
    TEMPLATE_LANGUAGES,
    WXML_COMMON_ATTRIBUTES,
    ALIPAY_COMMON_ATTRIBUTES,
    WXML_BUBBLING_EVENTS,
    WXML_DIRECTIVE_ATTRIBUTES,
    WXML_EVENT_BINDINGS,
    WXML_EVENT_PREFIXES,
    WXML_SEMANTIC_TOKEN_TYPES,
    WXML_TOUCH_EVENTS,
    ALIPAY_DIRECTIVE_ATTRIBUTES,
    ALIPAY_EVENT_BINDINGS,
    ALIPAY_TEMPLATE_AND_IMPORT_ATTRIBUTES,
};

import type { VscodeTextDocumentLike } from '../types';

export type MiniProgramTemplateProvider = 'wechat' | 'alipay';

export interface MiniProgramTemplateSyntax {
    provider: MiniProgramTemplateProvider;
    directives: {
        if: string;
        elif: string;
        else: string;
        for: string;
        forItem: string;
        forIndex: string;
        key: string;
    };
    moduleTag: 'wxs' | 'import-sjs';
    moduleNameAttribute: 'module' | 'name';
    moduleSourceAttribute: 'src' | 'from';
}

const SYNTAX: Record<MiniProgramTemplateProvider, MiniProgramTemplateSyntax> = {
    wechat: {
        provider: 'wechat',
        directives: {
            if: 'wx:if',
            elif: 'wx:elif',
            else: 'wx:else',
            for: 'wx:for',
            forItem: 'wx:for-item',
            forIndex: 'wx:for-index',
            key: 'wx:key',
        },
        moduleTag: 'wxs',
        moduleNameAttribute: 'module',
        moduleSourceAttribute: 'src',
    },
    alipay: {
        provider: 'alipay',
        directives: {
            if: 'a:if',
            elif: 'a:elif',
            else: 'a:else',
            for: 'a:for',
            forItem: 'a:for-item',
            forIndex: 'a:for-index',
            key: 'a:key',
        },
        moduleTag: 'import-sjs',
        moduleNameAttribute: 'name',
        moduleSourceAttribute: 'from',
    },
};

export function getMiniProgramTemplateProvider(
    documentOrPath: VscodeTextDocumentLike | string | undefined
): MiniProgramTemplateProvider {
    const filePath = typeof documentOrPath === 'string'
        ? documentOrPath
        : documentOrPath?.uri?.fsPath;
    const normalized = String(filePath || '').replace(/\\/gu, '/').toLowerCase();
    return normalized.includes('/alipaymp/') ||
        normalized.endsWith('.ali.xml') ||
        normalized.endsWith('.axml')
        ? 'alipay'
        : 'wechat';
}

export function getMiniProgramTemplateSyntax(
    documentOrProvider?: VscodeTextDocumentLike | MiniProgramTemplateProvider | string
): MiniProgramTemplateSyntax {
    const provider = documentOrProvider === 'wechat' || documentOrProvider === 'alipay'
        ? documentOrProvider
        : getMiniProgramTemplateProvider(documentOrProvider);
    return SYNTAX[provider];
}

export function isMiniProgramEventAttribute(
    attributeName: string,
    provider: MiniProgramTemplateProvider
): boolean {
    return provider === 'alipay'
        ? /^(?:on|catch)[A-Z][A-Za-z0-9_$-]*$/u.test(attributeName)
        : /^(?:bind|catch|mut-bind|capture-bind|capture-catch):[A-Za-z_$][\w$-]*$/u
            .test(attributeName);
}

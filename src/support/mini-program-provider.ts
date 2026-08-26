import type { VscodeTextDocumentLike } from '../types';
import { requireOakCliExport } from '../../oak-cli-resolver';

export type MiniProgramTemplateProvider = 'wechat' | 'alipay';

export interface MiniProgramTemplateSyntax {
    provider: MiniProgramTemplateProvider;
    displayName: string;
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
        events: {
            prefixes: readonly string[];
            attributeNames: readonly string[];
            customPattern: RegExp;
            bindPrefix: string;
            catchPrefix: string;
            capitalizeName: boolean;
            bindingPrefixes: readonly string[];
        };
    documentationLabel: string;
}

type MiniProgramProviderRuntime = {
    getMiniProgramTemplateSyntax(provider: MiniProgramTemplateProvider): {
        provider: MiniProgramTemplateProvider;
        displayName: string;
        directives: MiniProgramTemplateSyntax['directives'];
        events: {
            prefixes: readonly string[];
            attributeNames: readonly string[];
            customPattern: RegExp;
            bindPrefix: string;
            catchPrefix: string;
            capitalizeName: boolean;
            bindingPrefixes: readonly string[];
        };
        moduleTags: readonly string[];
        moduleNameAttributes: readonly string[];
        moduleSourceAttributes: readonly string[];
        documentationLabel: string;
    };
    inferMiniProgramTemplateProvider(filePath?: string): MiniProgramTemplateProvider;
    isMiniProgramEventAttribute?(
        name: string,
        provider?: MiniProgramTemplateProvider
    ): boolean;
    getMiniProgramSourceFileNames(
        provider: MiniProgramTemplateProvider,
        kind: 'config' | 'style' | 'script' | 'template' | 'package-template',
        baseName?: string
    ): string[];
    isMiniProgramTemplateFileName?(filePath: string): boolean;
    getMiniProgramTemplateFileProviders?(
        filePath: string,
        scope?: 'project' | 'package'
    ): MiniProgramTemplateProvider[];
    getMiniProgramEditorMetadata?(provider?: MiniProgramTemplateProvider): {
        cacheDirectory: string;
        metadataFile: string;
        htmlCustomDataFile: string;
        schemaFile: string;
        vscodeHtmlCustomDataFile: string;
        vscodeSchemaFile: string;
    };
};

const providerRuntime = requireOakCliExport<MiniProgramProviderRuntime>(
    'mini-program/shared/provider'
);

export function getMiniProgramTemplateProvider(
    documentOrPath: VscodeTextDocumentLike | string | undefined
): MiniProgramTemplateProvider {
    const filePath = typeof documentOrPath === 'string'
        ? documentOrPath
        : documentOrPath?.uri?.fsPath;
    const normalized = String(filePath || '').replace(/\\/gu, '/').toLowerCase();
    return providerRuntime.inferMiniProgramTemplateProvider(normalized);
}

export function getMiniProgramTemplateSyntax(
    documentOrProvider?: VscodeTextDocumentLike | MiniProgramTemplateProvider | string
): MiniProgramTemplateSyntax {
    const provider = documentOrProvider === 'wechat' || documentOrProvider === 'alipay'
        ? documentOrProvider
        : getMiniProgramTemplateProvider(documentOrProvider);
    const syntax = providerRuntime.getMiniProgramTemplateSyntax(provider);
    return {
        provider: syntax.provider,
        displayName: syntax.displayName,
        directives: syntax.directives,
        moduleTag: syntax.moduleTags[0] as 'wxs' | 'import-sjs',
        moduleNameAttribute: syntax.moduleNameAttributes[0] as 'module' | 'name',
        moduleSourceAttribute: syntax.moduleSourceAttributes[0] as 'src' | 'from',
        events: syntax.events,
        documentationLabel: syntax.documentationLabel,
    };
}

export function isMiniProgramEventAttribute(
    attributeName: string,
    provider: MiniProgramTemplateProvider
): boolean {
    if (providerRuntime.isMiniProgramEventAttribute) {
        return providerRuntime.isMiniProgramEventAttribute(attributeName, provider);
    }
    // Compatibility with bundled CLI snapshots that exposed provider syntax
    // before the event helper became public.
    return providerRuntime.getMiniProgramTemplateSyntax(provider)
        .events.customPattern.test(attributeName);
}

export function getMiniProgramSourceFileNames(
    provider: MiniProgramTemplateProvider,
    kind: 'config' | 'style' | 'script' | 'template' | 'package-template',
    baseName = 'index'
): string[] {
    return providerRuntime.getMiniProgramSourceFileNames(provider, kind, baseName);
}

export function isMiniProgramTemplateFileName(filePath: string): boolean {
    if (providerRuntime.isMiniProgramTemplateFileName) {
        return providerRuntime.isMiniProgramTemplateFileName(filePath);
    }
    return getMiniProgramTemplateFileProviders(filePath, 'package').length > 0;
}

export function getMiniProgramTemplateFileProviders(
    filePath: string,
    scope: 'project' | 'package' = 'project'
): MiniProgramTemplateProvider[] {
    if (providerRuntime.getMiniProgramTemplateFileProviders) {
        return providerRuntime.getMiniProgramTemplateFileProviders(filePath, scope);
    }
    if (!isMiniProgramTemplateFileName(filePath)) {
        return [];
    }
    return [getMiniProgramTemplateProvider(filePath)];
}

export function getMiniProgramEditorMetadata(
    provider: MiniProgramTemplateProvider = 'wechat'
) {
    if (!providerRuntime.getMiniProgramEditorMetadata) {
        throw new Error('Oak CLI provider contract is missing editor metadata support');
    }
    return providerRuntime.getMiniProgramEditorMetadata(provider);
}

export function getMiniProgramComponentSourceTranslationKey(
    provider: MiniProgramTemplateProvider
): 'source.wechatComponent' | 'source.alipayComponent' {
    return provider === 'alipay'
        ? 'source.alipayComponent'
        : 'source.wechatComponent';
}

export function getMiniProgramDocumentationTranslationKey(
    provider: MiniProgramTemplateProvider
): 'common.wechatDocumentation' | 'common.alipayDocumentation' {
    return provider === 'alipay'
        ? 'common.alipayDocumentation'
        : 'common.wechatDocumentation';
}

export function getMiniProgramComponentEventBindingNames(
    eventName: string,
    provider: MiniProgramTemplateProvider
): string[] {
    const { events } = getMiniProgramTemplateSyntax(provider);
    if (events.capitalizeName) {
        const normalized = eventName.charAt(0).toUpperCase() + eventName.slice(1);
        return [`${events.bindPrefix}${normalized}`, `${events.catchPrefix}${normalized}`];
    }
    return events.bindingPrefixes.map((prefix) => `${prefix}${eventName}`);
}

export function getMiniProgramDirectivePrefix(
    provider: MiniProgramTemplateProvider
): string {
    return getMiniProgramTemplateSyntax(provider).directives.if.split(':', 1)[0];
}

export function getMiniProgramDiagnosticTranslationKey(
    provider: MiniProgramTemplateProvider,
    kind: 'blockControl' | 'keyFormat'
): string {
    const keys = {
        wechat: {
            blockControl: 'diagnostic.blockControlOnly',
            keyFormat: 'diagnostic.wxKeyFormat',
        },
        alipay: {
            blockControl: 'diagnostic.blockControlOnlyAlipay',
            keyFormat: 'diagnostic.wxKeyFormatAlipay',
        },
    } as const;
    return keys[provider][kind];
}

export function getMiniProgramMissingSourceTranslationKey(
    provider: MiniProgramTemplateProvider
): 'diagnostic.missingWxmlSource' | 'diagnostic.missingMiniProgramSource' {
    return provider === 'alipay'
        ? 'diagnostic.missingMiniProgramSource'
        : 'diagnostic.missingWxmlSource';
}

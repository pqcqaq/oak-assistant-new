import type * as vscode from 'vscode';
import {
    getComponentEventBindingNames,
    getComponentEventNames,
    getBuiltinTag,
    getComponentPropsForEditor,
    getComponentPropsWithBuiltins,
} from '../metadata/store';
import {
    isMpTemplateDocument,
    normalizePath,
} from '../support/paths';
import { getMiniProgramTemplateProvider } from '../support/mini-program-provider';
import {
    getMiniProgramComponentSourceTranslationKey,
} from '../support/mini-program-provider';
import { createTemplateContext } from './template-context';
import { provideResourceHover } from '../providers/resource-navigation';
import { provideStyleHover } from '../providers/style-navigation';
import { t } from '../i18n';
import type {
    ComponentMetadata,
    ComponentProp,
    NativeTagMetadata,
    VscodeApi,
    VscodeTextDocumentLike,
} from '../types';
import type { MetadataStore } from '../metadata/store';

export function createTemplateHover(vscode: VscodeApi) {
const { getAttributeAtPosition, getOpenTagRangeAt } = createTemplateContext(vscode);

function formatComponentHover(
    component: ComponentMetadata,
    options: { useOakComponentMetadata?: boolean; provider?: 'wechat' | 'alipay' } = {}
): vscode.MarkdownString {
    const markdown = new vscode.MarkdownString();
    markdown.appendMarkdown(`**${component.originalTagName || component.tagName}**\n\n`);
    const componentKind = component.componentKind === 'native'
        ? t(getMiniProgramComponentSourceTranslationKey(options.provider || 'wechat'))
        : t('source.oakComponent');
    markdown.appendMarkdown(`${t('hover.kind')}: \`${componentKind}\`\n\n`);
    const sourcePath = normalizePath(component.sourcePath || component.componentPath);
    if (sourcePath) {
        markdown.appendMarkdown(`${t('hover.source')}: \`${sourcePath}\`\n\n`);
    }

    // Native Component definitions retain the metadata table. OakComponent
    // attribute hover is provided by the imported TypeScript component type.
    const props = component.componentKind === 'native' ||
        options.useOakComponentMetadata === true
        ? getComponentPropsForEditor(component, options.provider || 'wechat')
        : [];
    const events = component.componentKind === 'native'
        ? getComponentEventNames(component)
        : [];
    if (!props.length && !events.length) {
        markdown.appendMarkdown(t('hover.noDeclaredProps'));
        return markdown;
    }

    if (props.length) {
        markdown.appendMarkdown(`| ${t('hover.prop')} | ${t('hover.type')} |\n`);
        markdown.appendMarkdown('| --- | --- |\n');
        props.forEach((prop) => {
            const suffix = prop.deprecated ? ` ${t('common.deprecated')}` : '';
            markdown.appendMarkdown(`| \`${prop.name}\` | \`${prop.type || t('common.unknown')}\`${suffix} |\n`);
        });
    }
    if (events.length) {
        if (props.length) {
            markdown.appendMarkdown('\n');
        }
        markdown.appendMarkdown(`| ${t('hover.event')} | ${t('hover.listeners')} |\n`);
        markdown.appendMarkdown('| --- | --- |\n');
        events.forEach((event) => {
            markdown.appendMarkdown(
                `| \`${event}\` | ${getComponentEventBindingNames(event, options.provider || 'wechat')
                    .map((binding) => `\`${binding}\``).join(' / ')} |\n`
            );
        });
    }
    return markdown;
}

function formatBuiltinTagHover(tag: NativeTagMetadata): vscode.MarkdownString {
    const markdown = new vscode.MarkdownString();
    markdown.appendMarkdown(`**${tag.name}**\n\n`);
    markdown.appendMarkdown(`${tag.documentation}\n`);
    if (tag.attributes?.length) {
        markdown.appendMarkdown(`\n| ${t('hover.attribute')} | ${t('hover.type')} |\n`);
        markdown.appendMarkdown('| --- | --- |\n');
        tag.attributes.forEach((attribute) => {
            markdown.appendMarkdown(
                `| \`${attribute.name}\` | \`${attribute.type || t('common.unknown')}\` |\n`
            );
        });
    }
    return markdown;
}

function formatPropHover(
    component: ComponentMetadata,
    prop: ComponentProp
): vscode.MarkdownString {
    const markdown = new vscode.MarkdownString();
    markdown.appendMarkdown(`**${component.originalTagName || component.tagName}.${prop.name}**\n\n`);
    markdown.appendMarkdown(`| ${t('hover.field')} | ${t('hover.value')} |\n`);
    markdown.appendMarkdown('| --- | --- |\n');
    markdown.appendMarkdown(`| ${t('hover.type')} | \`${prop.type || t('common.unknown')}\` |\n`);
    if (prop.source) {
        markdown.appendMarkdown(`| ${t('hover.source')} | ${prop.source} |\n`);
    }
    if (prop.deprecated) {
        markdown.appendMarkdown(`| ${t('hover.status')} | ${t('common.deprecated')} |\n`);
    }
    const sourcePath = normalizePath(component.sourcePath || component.componentPath);
    if (!prop.source && sourcePath) {
        markdown.appendMarkdown(`| ${t('hover.source')} | \`${sourcePath}\` |\n`);
    }
    if (prop.documentation) {
        markdown.appendMarkdown(`\n${prop.documentation}\n`);
    }
    if (prop.values?.length) {
        markdown.appendMarkdown(`\n${t('hover.allowedValues')}\n\n`);
        prop.values.forEach((rawValue) => {
            const value = typeof rawValue === 'string'
                ? { name: rawValue }
                : rawValue;
            const description = value.documentation
                ? ` - ${value.documentation}`
                : '';
            markdown.appendMarkdown(`- \`${value.name}\`${description}\n`);
        });
    }
    return markdown;
}

function findComponentProp(
    component: ComponentMetadata,
    attributeName: string,
    provider: 'wechat' | 'alipay' = 'wechat'
): ComponentProp | undefined {
    return getComponentPropsForEditor(component, provider).find((prop) => (
        prop.name === attributeName ||
        prop.kebabName === attributeName
    ));
}

function findKnownProp(
    component: ComponentMetadata | undefined,
    tagName: string,
    attributeName: string,
    document: VscodeTextDocumentLike
): ComponentProp | undefined {
    return getComponentPropsWithBuiltins(
        component,
        tagName,
        getMiniProgramTemplateProvider(document)
    ).find((prop) => (
        prop.name === attributeName ||
        prop.kebabName === attributeName
    ));
}

function isComponentTagHoverEnabled(document: VscodeTextDocumentLike): boolean {
    const config = vscode.workspace?.getConfiguration?.(
        'oak-assistant',
        document?.uri as vscode.Uri
    );
    return config?.get?.<boolean>('hoverComponentTags', true) !== false;
}

function provideHover(
    metadataStore: MetadataStore,
    document: VscodeTextDocumentLike,
    position: vscode.Position
): vscode.Hover | undefined {
    if (!isMpTemplateDocument(document)) {
        return undefined;
    }

    if (typeof metadataStore.getAnalysis === 'function') {
        const analysis = metadataStore.getAnalysis(document);
        const styleHover = provideStyleHover(
            vscode,
            analysis,
            position
        );
        if (styleHover) {
            return styleHover;
        }
        const resourceHover = provideResourceHover(
            vscode,
            analysis,
            position
        );
        if (resourceHover) {
            return resourceHover;
        }
    }

    const tag = getOpenTagRangeAt(document, position, {
        allowClosingTag: true,
    });
    if (!tag) {
        return undefined;
    }

    const component = metadataStore.getComponent(document, tag.tagName);
    const builtinTag = getBuiltinTag(
        tag.tagName,
        getMiniProgramTemplateProvider(document)
    );
    if (!component && !builtinTag) {
        return undefined;
    }

    if (tag.tagNameRange.contains(position)) {
        const contents = component
            ? formatComponentHover(component, {
                useOakComponentMetadata: metadataStore.useOakComponentMetadata,
                provider: getMiniProgramTemplateProvider(document),
            })
            : builtinTag
                ? formatBuiltinTagHover(builtinTag)
                : [];
        return isComponentTagHoverEnabled(document)
            ? new vscode.Hover(contents, tag.tagNameRange)
            : undefined;
    }

    const attribute = getAttributeAtPosition(document, tag, position);
    if (!attribute) {
        const contents = component
            ? formatComponentHover(component, {
                useOakComponentMetadata: metadataStore.useOakComponentMetadata,
                provider: getMiniProgramTemplateProvider(document),
            })
            : builtinTag
                ? formatBuiltinTagHover(builtinTag)
                : [];
        return new vscode.Hover(
            contents,
            tag.openTagRange
        );
    }

    const prop = findKnownProp(component, tag.tagName, attribute.name, document) ||
        (component
            ? findComponentProp(component, attribute.name, getMiniProgramTemplateProvider(document))
            : undefined);
    if (!prop) {
        return undefined;
    }

    return new vscode.Hover(
        formatPropHover(component || {
            originalTagName: tag.tagName,
            tagName: tag.tagName,
        }, prop),
        attribute.range
    );
}

async function toggleComponentTagHover(): Promise<void> {
    const editor = vscode.window.activeTextEditor;
    const config = vscode.workspace.getConfiguration('oak-assistant', editor?.document?.uri);
    const current = config.get<boolean>('hoverComponentTags', true) !== false;
    await config.update(
        'hoverComponentTags',
        !current,
        vscode.ConfigurationTarget.Workspace
    );
    vscode.window.showInformationMessage(
        t('command.componentHoverToggled', {
            state: t(!current ? 'common.enabled' : 'common.disabled'),
        })
    );
}

return {
    findComponentProp,
    findKnownProp,
    formatBuiltinTagHover,
    formatComponentHover,
    formatPropHover,
    isComponentTagHoverEnabled,
    provideHover,
    toggleComponentTagHover,
};
}

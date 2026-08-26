import * as path from 'node:path';
import { t } from '../i18n';
import {
    findOakCliRoot,
    requireOakCliExport,
} from '../../oak-cli-resolver';
import type { FindOakCliRootOptions } from '../../oak-cli-resolver';
import type {
    ComponentPropertiesModule,
    LessClassesModule,
    NativeComponentsModule,
    TemplateChecksModule,
    WxmlParserModule,
    WxmlTagsModule,
} from '../types';

function hasErrorCode(error: unknown, codes: readonly string[]): boolean {
    return error instanceof Error &&
        'code' in error &&
        typeof error.code === 'string' &&
        codes.includes(error.code);
}

function findSharedWechatMpRoot(options: FindOakCliRootOptions = {}): string | undefined {
    const root = findOakCliRoot(options);
    return root
        ? path.join(root, 'lib', 'vscode', 'wechatMpShared')
        : undefined;
}

function requireWechatMpShared(
    moduleName: 'component-properties',
    options?: FindOakCliRootOptions
): ComponentPropertiesModule;
function requireWechatMpShared(
    moduleName: 'less-classes',
    options?: FindOakCliRootOptions
): LessClassesModule;
function requireWechatMpShared(
    moduleName: 'native-components',
    options?: FindOakCliRootOptions
): NativeComponentsModule;
function requireWechatMpShared(
    moduleName: 'template-checks',
    options?: FindOakCliRootOptions
): TemplateChecksModule;
function requireWechatMpShared(
    moduleName: 'wxml-tags',
    options?: FindOakCliRootOptions
): WxmlTagsModule;
function requireWechatMpShared(
    moduleName: 'wxml-parser',
    options?: FindOakCliRootOptions
): WxmlParserModule;
function requireWechatMpShared(
    moduleName: string,
    options: FindOakCliRootOptions = {}
): unknown {
    try {
        return requireOakCliExport(`wechat-mp/shared/${moduleName}`, options);
    } catch (error) {
        if (hasErrorCode(error, ['MODULE_NOT_FOUND', 'ERR_PACKAGE_PATH_NOT_EXPORTED'])) {
            throw new Error(t('error.sharedModulesMissing'), { cause: error });
        }
        throw error;
    }
}

function requireMiniProgramShared(
    moduleName: 'component-properties',
    options?: FindOakCliRootOptions
): ComponentPropertiesModule;
function requireMiniProgramShared(
    moduleName: 'less-classes',
    options?: FindOakCliRootOptions
): LessClassesModule;
function requireMiniProgramShared(
    moduleName: 'native-components',
    options?: FindOakCliRootOptions
): NativeComponentsModule;
function requireMiniProgramShared(
    moduleName: 'template-checks',
    options?: FindOakCliRootOptions
): TemplateChecksModule;
function requireMiniProgramShared(
    moduleName: 'wxml-tags',
    options?: FindOakCliRootOptions
): WxmlTagsModule;
function requireMiniProgramShared(
    moduleName: 'wxml-parser',
    options?: FindOakCliRootOptions
): WxmlParserModule;
function requireMiniProgramShared(
    moduleName: 'xml-tags',
    options?: FindOakCliRootOptions
): WxmlTagsModule;
function requireMiniProgramShared(
    moduleName: 'xml-parser',
    options?: FindOakCliRootOptions
): WxmlParserModule;
function requireMiniProgramShared(moduleName: string, options: FindOakCliRootOptions = {}): unknown {
    try {
        return requireOakCliExport(`mini-program/shared/${moduleName}`, options);
    } catch (error) {
        if (hasErrorCode(error, ['MODULE_NOT_FOUND', 'ERR_PACKAGE_PATH_NOT_EXPORTED'])) {
            const legacyModuleName = moduleName === 'xml-tags'
                ? 'wxml-tags'
                : moduleName === 'xml-parser'
                    ? 'wxml-parser'
                    : moduleName;
            return requireWechatMpShared(legacyModuleName as 'template-checks', options);
        }
        throw error;
    }
}

function requireMiniProgramSharedRoot(options: FindOakCliRootOptions = {}): string | undefined {
    const root = findOakCliRoot(options);
    return root ? path.join(root, 'lib', 'vscode', 'wechatMpShared') : undefined;
}

export {
    findSharedWechatMpRoot,
    requireWechatMpShared,
    requireMiniProgramShared,
    requireMiniProgramSharedRoot,
};

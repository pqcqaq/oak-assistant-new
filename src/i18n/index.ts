import { createRequire } from 'node:module';
import * as path from 'node:path';
import type { JsonValue, LocaleMessages, MessageParams } from '../types';

const runtimeRequire = createRequire(__filename);

function loadLocale(fileName: string): LocaleMessages {
    const candidates = [
        path.resolve(__dirname, '..', '..', 'locales', fileName),
        path.resolve(__dirname, '..', '..', '..', 'locales', fileName),
    ];
    let lastError;
    for (const candidate of candidates) {
        try {
            return runtimeRequire(candidate);
        } catch (error) {
            lastError = error;
        }
    }
    throw lastError;
}

const enUS = loadLocale('en_US.json');
const zhCN = loadLocale('zh_CN.json');

const LOCALES = Object.freeze({
    en_US: enUS,
    zh_CN: zhCN,
});

let currentLocale: 'en_US' | 'zh_CN' = 'en_US';

function resolveLocale(language: string | undefined): 'en_US' | 'zh_CN' {
    return /^zh(?:[-_]|$)/iu.test(String(language || ''))
        ? 'zh_CN'
        : 'en_US';
}

function initializeI18n(language: string | undefined): 'en_US' | 'zh_CN' {
    currentLocale = resolveLocale(language);
    return currentLocale;
}

function getLocale(): 'en_US' | 'zh_CN' {
    return currentLocale;
}

function getMessage(messages: LocaleMessages, key: string | undefined): string | undefined {
    let value: LocaleMessages | Record<string, string> | string = messages;
    for (const part of String(key || '').split('.')) {
        if (!value || typeof value !== 'object') {
            return undefined;
        }
        value = value[part] as Record<string, string>;
    }
    return typeof value === 'string' ? value : undefined;
}

function interpolate(message: JsonValue, params: MessageParams = {}): string {
    return String(message).replace(/\{([A-Za-z0-9_]+)\}/gu, (match, name) => (
        Object.prototype.hasOwnProperty.call(params, name)
            ? String(params[name])
            : match
    ));
}

function t(key: string, params?: MessageParams): string {
    const message = getMessage(LOCALES[currentLocale], key) ??
        getMessage(LOCALES.en_US, key);
    return interpolate(message ?? key, params);
}

function localizeExternalText(
    value: string | undefined,
    fallbackKey: string,
    params?: MessageParams
): string {
    const text = String(value || '').trim();
    if (!text) {
        return t(fallbackKey, params);
    }
    const containsChinese = /[\u3400-\u9fff]/u.test(text);
    if (
        (currentLocale === 'zh_CN' && containsChinese) ||
        (currentLocale === 'en_US' && !containsChinese)
    ) {
        return text;
    }
    return t(fallbackKey, params);
}

export {
    LOCALES,
    getLocale,
    initializeI18n,
    interpolate,
    localizeExternalText,
    resolveLocale,
    t,
};

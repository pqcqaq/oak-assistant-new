'use strict';

const path = require('node:path');

function loadLocale(fileName: string) {
    const candidates = [
        path.resolve(__dirname, '..', '..', 'locales', fileName),
        path.resolve(__dirname, '..', '..', '..', 'locales', fileName),
    ];
    let lastError;
    for (const candidate of candidates) {
        try {
            return require(candidate);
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

let currentLocale = 'en_US';

function resolveLocale(language) {
    return /^zh(?:[-_]|$)/iu.test(String(language || ''))
        ? 'zh_CN'
        : 'en_US';
}

function initializeI18n(language) {
    currentLocale = resolveLocale(language);
    return currentLocale;
}

function getLocale() {
    return currentLocale;
}

function getMessage(messages, key) {
    return String(key || '')
        .split('.')
        .reduce((value, part) => value?.[part], messages);
}

function interpolate(message, params = {}) {
    return String(message).replace(/\{([A-Za-z0-9_]+)\}/gu, (match, name) => (
        Object.prototype.hasOwnProperty.call(params, name)
            ? String(params[name])
            : match
    ));
}

function t(key, params) {
    const message = getMessage(LOCALES[currentLocale], key) ??
        getMessage(LOCALES.en_US, key);
    return interpolate(message ?? key, params);
}

function localizeExternalText(value, fallbackKey, params) {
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

module.exports = {
    LOCALES,
    getLocale,
    initializeI18n,
    interpolate,
    localizeExternalText,
    resolveLocale,
    t,
};

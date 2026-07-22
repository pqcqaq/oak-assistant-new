import { createRequire } from 'node:module';
import * as path from 'node:path';

type Locale = 'en_US' | 'zh_CN';
type Messages = Record<string, unknown>;
type Params = Record<string, string | number | boolean | undefined>;

const runtimeRequire = createRequire(__filename);
const localeRoot = path.resolve(__dirname, '..', '..', 'locales');
const messages: Record<Locale, Messages> = {
    en_US: runtimeRequire(path.join(localeRoot, 'en_US.json')) as Messages,
    zh_CN: runtimeRequire(path.join(localeRoot, 'zh_CN.json')) as Messages,
};
let currentLocale: Locale = 'en_US';
let revision = 0;

function resolveLocale(value: unknown): Locale {
    return /^zh(?:[-_]|$)/iu.test(String(value || '')) ? 'zh_CN' : 'en_US';
}

function readMessage(source: Messages, key: string): string | undefined {
    let current: unknown = source;
    for (const part of key.split('.')) {
        if (!current || typeof current !== 'object') {
            return undefined;
        }
        current = (current as Record<string, unknown>)[part];
    }
    return typeof current === 'string' ? current : undefined;
}

function initializeI18n(value: unknown): void {
    const nextLocale = resolveLocale(value);
    if (nextLocale !== currentLocale) {
        currentLocale = nextLocale;
        revision += 1;
    }
}

function getI18nRevision(): number {
    return revision;
}

function localize(english: string, chinese: string): string {
    return currentLocale === 'zh_CN' ? chinese : english;
}

function t(key: string, params: Params = {}): string {
    const template = readMessage(messages[currentLocale], key)
        || readMessage(messages.en_US, key)
        || key;
    return template.replace(/\{([A-Za-z0-9_]+)\}/gu, (match, name: string) => (
        Object.prototype.hasOwnProperty.call(params, name) && params[name] !== undefined
            ? String(params[name])
            : match
    ));
}

export { getI18nRevision, initializeI18n, localize, t };

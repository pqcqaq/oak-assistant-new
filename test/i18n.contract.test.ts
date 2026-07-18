import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import { createRequire } from 'node:module';
import * as path from 'node:path';
import test from 'node:test';
import {
    LOCALES,
    getLocale,
    initializeI18n,
    resolveLocale,
    t,
} from '../src/i18n';

const extensionRoot = path.resolve(__dirname, '..', '..');
const runtimeRequire = createRequire(__filename);

test.afterEach(() => {
    initializeI18n('en-US');
});

function getLeafKeys(value, prefix = '') {
    return Object.entries(value).flatMap(([key, child]) => {
        const fullKey = prefix ? `${prefix}.${key}` : key;
        return child && typeof child === 'object' && !Array.isArray(child)
            ? getLeafKeys(child, fullKey)
            : [fullKey];
    });
}

test('maps every Chinese VS Code language variant to zh_CN', () => {
    ['zh', 'zh-CN', 'zh_CN', 'zh-TW', 'ZH-hant'].forEach((language) => {
        assert.equal(resolveLocale(language), 'zh_CN');
    });
});

test('maps English and unsupported VS Code languages to en_US', () => {
    ['en', 'en-US', 'ja', 'de-DE', '', undefined].forEach((language) => {
        assert.equal(resolveLocale(language), 'en_US');
    });
});

test('selects localized diagnostics and interpolates parameters', () => {
    initializeI18n('zh-CN');
    assert.equal(getLocale(), 'zh_CN');
    assert.equal(
        t('diagnostic.classNotFound', { className: 'panel' }),
        'Class `panel` 未在 `index.less` 或其导入文件中声明。'
    );

    initializeI18n('en-US');
    assert.equal(getLocale(), 'en_US');
    assert.equal(
        t('diagnostic.classNotFound', { className: 'panel' }),
        'Class `panel` is not declared in `index.less` or its imports.'
    );
});

test('falls back to English when the selected locale omits a key', () => {
    const original = LOCALES.zh_CN.error.sharedModulesMissing;
    delete LOCALES.zh_CN.error.sharedModulesMissing;
    try {
        initializeI18n('zh-CN');
        assert.equal(
            t('error.sharedModulesMissing'),
            LOCALES.en_US.error.sharedModulesMissing
        );
    } finally {
        LOCALES.zh_CN.error.sharedModulesMissing = original;
    }
});

test('preserves missing interpolation parameters and unknown keys', () => {
    initializeI18n('zh-CN');
    assert.equal(t('diagnostic.classNotFound'), 'Class `{className}` 未在 `index.less` 或其导入文件中声明。');
    assert.equal(t('missing.locale.key'), 'missing.locale.key');
});

test('localizes module-load-time completion metadata after initialization', () => {
    const constantsPath = runtimeRequire.resolve('../src/support/constants');
    initializeI18n('zh-TW');
    delete runtimeRequire.cache[constantsPath];
    const { BUILTIN_TAGS } = runtimeRequire(constantsPath);
    const image = BUILTIN_TAGS.find((entry) => entry.name === 'image');
    assert.match(image.documentation, /图片/u);
    assert.match(image.documentation, /微信官方文档/u);
    delete runtimeRequire.cache[constantsPath];
});

test('runtime locale JSON files have identical leaf keys', () => {
    const locales = ['en_US', 'zh_CN'].map((locale) => JSON.parse(
        fs.readFileSync(path.join(extensionRoot, 'locales', `${locale}.json`), 'utf8')
    ));
    assert.deepEqual(
        getLeafKeys(locales[0]).sort(),
        getLeafKeys(locales[1]).sort()
    );
});

test('every static runtime translation key exists in the fallback locale', () => {
    const sourceFiles = [];
    const collectSourceFiles = (directory) => {
        fs.readdirSync(directory, { withFileTypes: true }).forEach((entry) => {
            const filePath = path.join(directory, entry.name);
            if (entry.isDirectory()) {
                collectSourceFiles(filePath);
            } else if (entry.name.endsWith('.ts')) {
                sourceFiles.push(filePath);
            }
        });
    };
    collectSourceFiles(path.join(extensionRoot, 'src'));
    sourceFiles.push(path.join(extensionRoot, 'extension.ts'));

    const referencedKeys = new Set();
    sourceFiles.forEach((filePath) => {
        const source = fs.readFileSync(filePath, 'utf8');
        Array.from(source.matchAll(/\bt\(\s*['"]([^'"]+)['"]/gu))
            .forEach((match) => referencedKeys.add(match[1]));
    });
    const fallbackKeys = new Set(getLeafKeys(LOCALES.en_US));
    assert.deepEqual(
        Array.from(referencedKeys).filter((key) => !fallbackKeys.has(key)),
        []
    );
});

test('VS Code package localization files have identical keys', () => {
    const locales = [
        'package.nls.json',
        'package.nls.zh-cn.json',
        'package.nls.zh-tw.json',
    ].map((fileName) => JSON.parse(
        fs.readFileSync(path.join(extensionRoot, fileName), 'utf8')
    ));
    locales.slice(1).forEach((locale) => {
        assert.deepEqual(Object.keys(locales[0]).sort(), Object.keys(locale).sort());
    });
});

test('every package manifest localization placeholder exists', () => {
    const manifest = fs.readFileSync(path.join(extensionRoot, 'package.json'), 'utf8');
    const fallback = JSON.parse(
        fs.readFileSync(path.join(extensionRoot, 'package.nls.json'), 'utf8')
    );
    const placeholders = Array.from(
        manifest.matchAll(/%([^%]+)%/gu),
        (match) => match[1]
    );
    assert.ok(placeholders.length > 0);
    placeholders.forEach((key) => assert.equal(typeof fallback[key], 'string'));
});

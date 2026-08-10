import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import { createRequire } from 'node:module';
import * as path from 'node:path';
import test from 'node:test';
import ts from 'typescript';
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
    delete runtimeRequire.cache[constantsPath];
    initializeI18n('en-US');
    const {
        BUILTIN_TAGS,
        OAK_RUNTIME_PROPS,
        WXML_COMMON_ATTRIBUTES,
        WXML_DIRECTIVE_ATTRIBUTES,
        WXML_EVENT_BINDINGS,
    } = runtimeRequire(constantsPath);
    const image = BUILTIN_TAGS.find((entry) => entry.name === 'image');
    const wxIf = WXML_DIRECTIVE_ATTRIBUTES.find((entry) => entry.name === 'wx:if');
    const bindTap = WXML_EVENT_BINDINGS.find((entry) => entry.name === 'bindtap');
    assert.match(image.documentation, /WeChat native component/u);
    assert.equal(OAK_RUNTIME_PROPS[0].source, 'Oak runtime');
    assert.equal(WXML_COMMON_ATTRIBUTES[0].detail, 'WXML built-in');
    assert.equal(wxIf.detail, 'Conditional rendering');
    assert.match(bindTap.documentation, /bubbling event handler/u);
    initializeI18n('zh-TW');
    assert.match(image.documentation, /图片/u);
    assert.match(image.documentation, /微信官方文档/u);
    assert.doesNotMatch(image.documentation, /WeChat native component/u);
    assert.equal(OAK_RUNTIME_PROPS[0].source, 'Oak 运行时');
    assert.equal(WXML_COMMON_ATTRIBUTES[0].detail, 'WXML 内置');
    assert.equal(wxIf.detail, '条件渲染');
    assert.match(bindTap.documentation, /冒泡事件处理器/u);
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
        const sourceFile = ts.createSourceFile(
            filePath,
            source,
            ts.ScriptTarget.Latest,
            true,
            ts.ScriptKind.TS
        );
        const visit = (node) => {
            if (
                ts.isCallExpression(node)
                && ts.isIdentifier(node.expression)
                && node.expression.text === 't'
                && node.arguments.length > 0
                && ts.isStringLiteralLike(node.arguments[0])
            ) {
                referencedKeys.add(node.arguments[0].text);
            }
            ts.forEachChild(node, visit);
        };
        visit(sourceFile);
    });
    const fallbackKeys = new Set(getLeafKeys(LOCALES.en_US));
    assert.deepEqual(
        Array.from(referencedKeys).filter((key) => !fallbackKeys.has(key)),
        []
    );
});

test('user-facing VS Code messages are not hardcoded at call sites', () => {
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

    sourceFiles.forEach((filePath) => {
        const source = fs.readFileSync(filePath, 'utf8');
        const sourceFile = ts.createSourceFile(
            filePath,
            source,
            ts.ScriptTarget.Latest,
            true,
            ts.ScriptKind.TS
        );
        const visit = (node) => {
            if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
                const method = node.expression.name.text;
                if (
                    ['showInformationMessage', 'showWarningMessage', 'showErrorMessage']
                        .includes(method) &&
                    node.arguments[0] &&
                    ts.isStringLiteralLike(node.arguments[0])
                ) {
                    assert.fail(`${path.relative(extensionRoot, filePath)} hardcodes ${method} text.`);
                }
            }
            if (ts.isNewExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
                const typeName = node.expression.name.text;
                if (
                    ['Diagnostic', 'MarkdownString'].includes(typeName) &&
                    node.arguments?.[typeName === 'Diagnostic' ? 1 : 0] &&
                    ts.isStringLiteralLike(node.arguments[typeName === 'Diagnostic' ? 1 : 0])
                ) {
                    assert.fail(`${path.relative(extensionRoot, filePath)} hardcodes ${typeName} text.`);
                }
            }
            ts.forEachChild(node, visit);
        };
        visit(sourceFile);
    });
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

test('every package NLS key is used by the package manifest', () => {
    const manifest = fs.readFileSync(path.join(extensionRoot, 'package.json'), 'utf8');
    const fallback = JSON.parse(
        fs.readFileSync(path.join(extensionRoot, 'package.nls.json'), 'utf8')
    );
    const placeholders = new Set(
        Array.from(manifest.matchAll(/%([^%]+)%/gu), (match) => match[1])
    );
    assert.deepEqual(
        Object.keys(fallback).sort(),
        Array.from(placeholders).sort()
    );
});

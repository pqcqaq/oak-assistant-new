import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import test from 'node:test';
import { analyzeTemplateDocument } from '../src/analysis/document-analysis';
import { createDocument, createVscodeStub } from './harness';

test('document analyzer module exists', () => {
    assert.equal(typeof analyzeTemplateDocument, 'function');
});

test('document analyzer links WXML bindings to sibling Oak component source', () => {
    const vscode = createVscodeStub();
    const templatePath = path.join('D:/repo/src/components/demo', 'index.xml');
    const scriptPath = path.join('D:/repo/src/components/demo', 'index.ts');
    const document = createDocument('<view bindtap="onTap">{{summary}}</view>', {
        fsPath: templatePath,
    });
    const files = new Map([
        [
            scriptPath,
            `
export default OakComponent({
    formData() {
        return {
            summary: 'ok',
        };
    },
    methods: {
        onTap() {},
    },
});
`,
        ],
    ]);
    const fileSystem = {
        existsSync(filePath) {
            return files.has(filePath);
        },
        readFileSync(filePath) {
            return files.get(filePath);
        },
    };

    const analysis = analyzeTemplateDocument(document, {
        vscode,
        fileSystem,
    });

    assert.equal(analysis.scriptFilePath, scriptPath);
    assert.ok(analysis.linking.eventHandlers.some((entry) => entry.name === 'onTap'));
    assert.ok(analysis.linking.boundDataExpressions.some((entry) => entry.expression === 'summary'));
    assert.ok(analysis.linking.eventHandlers.every((entry) => entry.target?.range));
    assert.ok(analysis.linking.boundDataExpressions.every((entry) => entry.target?.range));
});

test('document analyzer diagnoses unresolved sibling Oak component symbols', () => {
    const vscode = createVscodeStub();
    const templatePath = path.join('D:/repo/src/components/demo', 'index.xml');
    const scriptPath = path.join('D:/repo/src/components/demo', 'index.ts');
    const document = createDocument([
        '<view wx:for="{{items}}" wx:key="id">',
        '  <text>{{item.name}}</text>',
        '  <button bindtap="missingTap">{{missingField}}</button>',
        '</view>',
    ].join('\n'), {
        fsPath: templatePath,
    });
    const files = new Map([
        [
            scriptPath,
            `
export default OakComponent({
    data: {
        items: [],
    },
    methods: {},
});
`,
        ],
    ]);
    const fileSystem = {
        existsSync(filePath) {
            return files.has(filePath);
        },
        readFileSync(filePath) {
            return files.get(filePath);
        },
    };

    const analysis = analyzeTemplateDocument(document, {
        vscode,
        fileSystem,
    });

    assert.ok(
        analysis.diagnostics.some((diagnostic) => diagnostic.message.includes('`missingTap` is not declared'))
    );
    assert.ok(
        analysis.diagnostics.some((diagnostic) => diagnostic.message.includes('`missingField` is not declared'))
    );
    assert.ok(
        !analysis.diagnostics.some((diagnostic) => diagnostic.message.includes('`item` is not declared'))
    );
});

test('document analyzer leaves reused component symbols to the TypeScript source context', () => {
    const vscode = createVscodeStub();
    const templatePath = path.join('D:/repo/src/components/reused', 'index.xml');
    const scriptPath = path.join('D:/repo/src/components/reused', 'index.ts');
    const document = createDocument(
        '<view>{{reusedCount}} {{missingReused}}</view>',
        { fsPath: templatePath }
    );
    const files = new Map([
        [
            scriptPath,
            [
                "import OakComponent from '@fixture/general/components/reused';",
                'export default OakComponent;',
            ].join('\n'),
        ],
    ]);
    const analysis = analyzeTemplateDocument(document, {
        vscode,
        fileSystem: {
            existsSync(filePath) {
                return files.has(filePath);
            },
            readFileSync(filePath) {
                return files.get(filePath);
            },
        },
    });

    assert.equal(analysis.componentAnalysis.source, 'component-reuse');
    assert.equal(
        analysis.diagnostics.some((diagnostic) => (
            diagnostic.code === 'oak-wxml-undeclared-data'
        )),
        false
    );
    assert.ok(
        analysis.linking.unresolved.some((entry) => entry.name === 'reusedCount')
    );
});

test('document analyzer accepts compiler injected i18n translation calls', () => {
    const vscode = createVscodeStub();
    const templatePath = path.join('D:/repo/src/components/demo', 'index.xml');
    const scriptPath = path.join('D:/repo/src/components/demo', 'index.ts');
    const document = createDocument(
        '<view>{{t(\'common::confirm\')}} {{missingField}}</view>',
        { fsPath: templatePath }
    );
    const files = new Map([
        [scriptPath, 'export default OakComponent({});'],
    ]);
    const analysis = analyzeTemplateDocument(document, {
        vscode,
        fileSystem: {
            existsSync(filePath) {
                return files.has(filePath);
            },
            readFileSync(filePath) {
                return files.get(filePath);
            },
        },
    });

    assert.equal(
        analysis.diagnostics.some((diagnostic) => diagnostic.message.includes('`t` is not declared')),
        false
    );
    assert.equal(
        analysis.diagnostics.some((diagnostic) => diagnostic.message.includes('`missingField` is not declared')),
        true
    );
});

test('document analyzer diagnoses classes missing from sibling LESS and imports', () => {
    const vscode = createVscodeStub();
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oak-mp-xml-style-diagnostic-'));
    const pagePath = path.join(root, 'src', 'pages', 'demo');
    const templatePath = path.join(pagePath, 'index.xml');
    fs.mkdirSync(pagePath, { recursive: true });
    fs.writeFileSync(
        path.join(pagePath, 'index.less'),
        '.knownClass { color: green; }\n',
        'utf8'
    );
    fs.writeFileSync(
        path.join(pagePath, 'index.ts'),
        'export default OakComponent({});\n',
        'utf8'
    );
    const source = '<view class="knownClass missingClass"></view>';
    const document = createDocument(source, { fsPath: templatePath });

    try {
        const analysis = analyzeTemplateDocument(document, { vscode });
        const styleDiagnostics = analysis.diagnostics.filter((diagnostic) => (
            diagnostic.code === 'oak-wxml-class-not-found'
        ));

        assert.equal(styleDiagnostics.length, 1);
        assert.match(styleDiagnostics[0].message, /missingClass/u);
        assert.equal(styleDiagnostics[0].severity, vscode.DiagnosticSeverity.Warning);
        const start = document.offsetAt(styleDiagnostics[0].range.start);
        const end = document.offsetAt(styleDiagnostics[0].range.end);
        assert.equal(source.slice(start, end), 'missingClass');
        assert.equal(
            (analysis as any).styleAnalysis.lessAnalysis.classNames.has('knownClass'),
            true
        );
    } finally {
        fs.rmSync(root, { force: true, recursive: true });
    }
});

test('document analyzer distinguishes missing and invalid sibling LESS', () => {
    const vscode = createVscodeStub();
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oak-mp-xml-style-errors-'));
    const missingPath = path.join(root, 'src', 'pages', 'missing', 'index.xml');
    const invalidPath = path.join(root, 'src', 'pages', 'invalid', 'index.xml');
    fs.mkdirSync(path.dirname(missingPath), { recursive: true });
    fs.mkdirSync(path.dirname(invalidPath), { recursive: true });
    fs.writeFileSync(
        path.join(path.dirname(invalidPath), 'index.less'),
        '.broken { color: red;',
        'utf8'
    );

    try {
        const missing = analyzeTemplateDocument(
            createDocument('<view class="missing"></view>', { fsPath: missingPath }),
            { vscode }
        );
        const invalid = analyzeTemplateDocument(
            createDocument('<view class="broken"></view>', { fsPath: invalidPath }),
            { vscode }
        );

        assert.ok(missing.diagnostics.some((diagnostic) => (
            diagnostic.code === 'oak-wxml-less-missing' &&
            diagnostic.severity === vscode.DiagnosticSeverity.Warning
        )));
        assert.ok(invalid.diagnostics.some((diagnostic) => (
            diagnostic.code === 'oak-wxml-less-parse' &&
            diagnostic.severity === vscode.DiagnosticSeverity.Error
        )));
    } finally {
        fs.rmSync(root, { force: true, recursive: true });
    }
});

test('document analyzer uses the Alipay provider style candidate for AXML', () => {
    const vscode = createVscodeStub();
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oak-alipay-xml-style-'));
    const pagePath = path.join(root, 'alipayMp', 'src', 'pages', 'demo');
    const templatePath = path.join(pagePath, 'index.ali.xml');
    fs.mkdirSync(pagePath, { recursive: true });
    fs.writeFileSync(
        path.join(pagePath, 'index.ali.less'),
        '.knownClass { color: green; }\n',
        'utf8'
    );
    fs.writeFileSync(
        path.join(pagePath, 'index.ali.ts'),
        'export default OakComponent({});\n',
        'utf8'
    );

    try {
        const document = createDocument(
            '<view class="knownClass missingClass"></view>',
            { fsPath: templatePath, languageId: 'xml' }
        );
        const analysis = analyzeTemplateDocument(document, { vscode });
        const styleDiagnostics = analysis.diagnostics.filter((diagnostic) => (
            diagnostic.code === 'oak-wxml-class-not-found'
        ));
        assert.equal(styleDiagnostics.length, 1);
        assert.match(styleDiagnostics[0].message, /missingClass/u);
        assert.equal(
            (analysis as any).styleAnalysis.lessAnalysis.classNames.has('knownClass'),
            true
        );
        assert.equal(
            (analysis as any).styleAnalysis.lessAnalysis.filePath.endsWith('index.ali.less'),
            true
        );
    } finally {
        fs.rmSync(root, { force: true, recursive: true });
    }
});

test('document analyzer still returns WXML analysis when sibling script is missing', () => {
    const vscode = createVscodeStub();
    const document = createDocument('<view wx:else>fallback</view>');
    const fileSystem = {
        existsSync() {
            return false;
        },
    };

    const analysis = analyzeTemplateDocument(document, {
        vscode,
        fileSystem,
    });

    assert.equal(analysis.scriptFilePath, undefined);
    assert.ok(
        analysis.diagnostics.some((diagnostic) => diagnostic.message.includes('`wx:else` must directly follow'))
    );
    assert.deepEqual(analysis.linking.eventHandlers, []);
});

test('document analyzer converts malformed WXML into an exact tag diagnostic', () => {
    const vscode = createVscodeStub();
    const document = createDocument('<view><block></view>');
    const fileSystem = {
        existsSync() {
            return false;
        },
    };

    const analysis = analyzeTemplateDocument(document, {
        vscode,
        fileSystem,
    });

    assert.equal(analysis.diagnostics.length, 1);
    assert.equal(analysis.diagnostics[0].severity, vscode.DiagnosticSeverity.Error);
    assert.equal(analysis.diagnostics[0].code, 'wxml-tag-unclosed');
    assert.match(analysis.diagnostics[0].message, /<block>/);
    assert.match(analysis.diagnostics[0].message, /before `<\/view>`/);
    assert.equal(analysis.diagnostics[0].range.start.character, '<view>'.length);
    assert.deepEqual(analysis.semanticTokens, []);
    assert.deepEqual(analysis.linking.unresolved, []);
});

test('document analyzer resolves imported template names without following imports recursively', () => {
    const vscode = createVscodeStub();
    const templatePath = path.join('D:/repo/src/pages/demo', 'index.wxml');
    const sharedPath = path.join('D:/repo/src/pages/demo', 'shared.wxml');
    const nestedPath = path.join('D:/repo/src/pages/demo', 'nested.wxml');
    const document = createDocument([
        '<import src="./shared.wxml" />',
        '<template is="directTpl" data="{{row}}" />',
        '<template is="nestedTpl" />',
        '<template is="{{dynamicTpl}}" />',
    ].join('\n'), {
        fsPath: templatePath,
    });
    const files = new Map([
        [
            sharedPath,
            [
                '<import src="./nested.wxml" />',
                '<template name="directTpl"><view /></template>',
            ].join('\n'),
        ],
        [
            nestedPath,
            '<template name="nestedTpl"><view /></template>',
        ],
    ]);
    const fileSystem = {
        existsSync(filePath) {
            return files.has(filePath);
        },
        readFileSync(filePath) {
            return files.get(filePath);
        },
    };

    const analysis = analyzeTemplateDocument(document, {
        vscode,
        fileSystem,
    });

    assert.equal(
        analysis.diagnostics.some((diagnostic) => diagnostic.message.includes('`directTpl` is not declared')),
        false
    );
    assert.ok(
        analysis.diagnostics.some((diagnostic) => diagnostic.message.includes('`nestedTpl` is not declared'))
    );
    assert.equal(
        analysis.diagnostics.some((diagnostic) => diagnostic.message.includes('`dynamicTpl` is not declared')),
        false
    );
});

test('document analyzer diagnoses missing WXML import/include sources', () => {
    const vscode = createVscodeStub();
    const templatePath = path.join('D:/repo/src/pages/demo', 'index.wxml');
    const document = createDocument([
        '<import src="./missing.wxml" />',
        '<include src="../partials/header.wxml" />',
    ].join('\n'), {
        fsPath: templatePath,
    });
    const fileSystem = {
        existsSync() {
            return false;
        },
    };

    const analysis = analyzeTemplateDocument(document, {
        vscode,
        fileSystem,
    });

    assert.ok(
        analysis.diagnostics.some((diagnostic) => diagnostic.message.includes('Cannot resolve WXML import `./missing.wxml`'))
    );
    assert.ok(
        analysis.diagnostics.some((diagnostic) => diagnostic.message.includes('Cannot resolve WXML include `../partials/header.wxml`'))
    );
});

test('document analyzer localizes duplicate wx:for scope declarations', () => {
    const vscode = createVscodeStub();
    const source = '<view wx:for="{{rows}}" wx:for-item="row" wx:for-index="row" wx:key="id" />';
    const document = createDocument(source, {
        fsPath: 'D:/repo/src/pages/demo/index.wxml',
    });
    const analysis = analyzeTemplateDocument(document, {
        vscode,
        fileSystem: {
            existsSync() {
                return false;
            },
        },
    });
    const diagnostic = analysis.diagnostics.find((entry) => (
        entry.code === 'oak-mp-xml-duplicate-loop-scope-name'
    ));

    assert.ok(diagnostic);
    assert.match(diagnostic.message, /both `wx:for-item` and `wx:for-index`/u);
    assert.equal(
        source.slice(
            document.offsetAt(diagnostic.range.start),
            document.offsetAt(diagnostic.range.end)
        ),
        'row'
    );
});

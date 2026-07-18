import assert from 'node:assert/strict';
import test from 'node:test';
import { analyzeTemplateDocument } from '../src/analysis/document-analysis';
import { normalizeTemplateMetadata } from '../src/metadata/store';
import { normalizePathKey } from '../src/support/paths';
import { createDocument, createVscodeStub } from './harness';

function createRawTemplateMetadata(overrides = {}) {
    return {
        templatePath: 'D:/repo/src/pages/demo/index.xml',
        scriptPath: 'D:/repo/src/pages/demo/index.ts',
        scriptMtimeMs: 200,
        complete: true,
        data: [{
            name: 'visible',
            type: 'boolean',
            range: {
                start: { line: 3, character: 8 },
                end: { line: 3, character: 15 },
            },
        }],
        properties: [{
            name: 'title',
            type: 'string',
            range: {
                start: { line: 1, character: 8 },
                end: { line: 1, character: 13 },
            },
        }],
        methods: [{
            name: 'onConfirm',
            type: 'function',
            range: {
                start: { line: 9, character: 8 },
                end: { line: 9, character: 17 },
            },
        }],
        formData: [{
            name: 'summary',
            type: 'string',
            range: {
                start: { line: 6, character: 12 },
                end: { line: 6, character: 19 },
            },
        }],
        ...overrides,
    };
}

test('document analysis links cached template symbols without reading index.ts', () => {
    const vscode = createVscodeStub();
    const templateSymbols = normalizeTemplateMetadata(
        vscode,
        [createRawTemplateMetadata()]
    ).get(normalizePathKey('D:/repo/src/pages/demo/index.xml'));
    const document = createDocument(
        '<view bindtap="onConfirm">{{visible}} {{title}} {{summary}}</view>',
        { fsPath: templateSymbols.templatePath }
    );
    let scriptRead = false;
    const fileSystem = {
        existsSync(filePath) {
            return filePath.replace(/\\/g, '/') === templateSymbols.scriptPath;
        },
        statSync() {
            return { mtimeMs: 200 };
        },
        readFileSync() {
            scriptRead = true;
            throw new Error('cached metadata should avoid script reads');
        },
    };

    const analysis = analyzeTemplateDocument(document, {
        fileSystem,
        templateSymbols,
        vscode,
    });

    assert.equal(scriptRead, false);
    assert.equal(
        (analysis.componentAnalysis as { source?: string }).source,
        'metadata'
    );
    assert.ok(analysis.linking.boundDataExpressions.some((entry) => (
        entry.expression === 'visible' && entry.kind === 'data'
    )));
    assert.ok(analysis.linking.eventHandlers.some((entry) => (
        entry.name === 'onConfirm' && entry.kind === 'method'
    )));
    assert.ok(analysis.diagnostics.some((diagnostic) => (
        diagnostic.code === 'oak-wxml-formdata-not-declared-in-data' &&
        document.getText().slice(
            document.offsetAt(diagnostic.range.start),
            document.offsetAt(diagnostic.range.end)
        ) === 'summary'
    )));
});

test('document analysis falls back to source when template metadata is stale', () => {
    const vscode = createVscodeStub();
    const templateSymbols = normalizeTemplateMetadata(
        vscode,
        [createRawTemplateMetadata({ scriptMtimeMs: 100 })]
    ).get(normalizePathKey('D:/repo/src/pages/demo/index.xml'));
    const document = createDocument('<view>{{freshValue}}</view>', {
        fsPath: templateSymbols.templatePath,
    });
    let scriptRead = false;
    const fileSystem = {
        existsSync(filePath) {
            return filePath.replace(/\\/g, '/') === templateSymbols.scriptPath;
        },
        statSync() {
            return { mtimeMs: 200 };
        },
        readFileSync() {
            scriptRead = true;
            return 'export default OakComponent({ data: { freshValue: 1 } });';
        },
    };

    const analysis = analyzeTemplateDocument(document, {
        fileSystem,
        templateSymbols,
        vscode,
    });

    assert.equal(scriptRead, true);
    assert.ok(analysis.componentAnalysis.dataFieldNames.includes('freshValue'));
    assert.equal(
        (analysis.componentAnalysis as { source?: string }).source,
        undefined
    );
});

test('template metadata keys ignore Windows drive path casing', () => {
    const vscode = createVscodeStub();
    const templates = normalizeTemplateMetadata(
        vscode,
        [createRawTemplateMetadata()]
    );

    assert.equal(
        templates.get(normalizePathKey('d:\\repo\\src\\pages\\demo\\index.xml'))
            ?.templatePath,
        'D:/repo/src/pages/demo/index.xml'
    );
});

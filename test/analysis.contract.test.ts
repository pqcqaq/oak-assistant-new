import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import test from 'node:test';
import {
    isMpTemplateDocument,
    resolveSiblingOakComponentPath,
} from '../src/support/paths';
import { createDocument, createVscodeStub } from './harness';

const extensionManifest = JSON.parse(fs.readFileSync(
    path.resolve(__dirname, '..', '..', 'package.json'),
    'utf8'
));

test('recognizes Oak mini-program template documents', () => {
    const document = createDocument('<view />', {
        fsPath: 'D:/repo/src/components/foo/index.xml',
    });

    assert.equal(isMpTemplateDocument(document), true);
});

test('rejects non-template documents outside pages/components', () => {
    const document = createDocument('<view />', {
        fsPath: 'D:/repo/src/random/foo.xml',
    });

    assert.equal(isMpTemplateDocument(document), false);
});

test('resolves sibling Oak component script candidates from template path', () => {
    const candidates = resolveSiblingOakComponentPath(
        'D:/repo/src/components/tripDemand/upsert/index.xml'
    );

    assert.deepEqual(candidates, [
        'D:\\repo\\src\\components\\tripDemand\\upsert\\index.ts',
        'D:\\repo\\src\\components\\tripDemand\\upsert\\index.tsx',
        'D:\\repo\\src\\components\\tripDemand\\upsert\\index.js',
        'D:\\repo\\src\\components\\tripDemand\\upsert\\index.jsx',
    ]);
});

test('vscode harness provides semantic token builder compatible with planned providers', () => {
    const vscode = createVscodeStub();
    const builder = new vscode.SemanticTokensBuilder();
    builder.push(new vscode.Range(0, 0, 0, 4), 'keyword');

    assert.deepEqual(builder.build(), [
        {
            range: new vscode.Range(0, 0, 0, 4),
            tokenType: 'keyword',
        },
    ]);
});

test('extension manifest contributes WXML language and TextMate grammar', () => {
    const language = extensionManifest.contributes.languages.find((entry) => entry.id === 'wxml');
    const grammar = extensionManifest.contributes.grammars.find((entry) => entry.language === 'wxml');

    assert.ok(language);
    assert.ok(language.extensions.includes('.wxml'));
    assert.equal(path.basename(language.configuration), 'language-configuration.json');
    assert.ok(grammar);
    assert.equal(grammar.scopeName, 'text.xml.wxml');
    assert.equal(path.basename(grammar.path), 'wxml.tmLanguage.json');
    const injection = extensionManifest.contributes.grammars.find((entry) => (
        entry.scopeName === 'text.xml.wxml.injection'
    ));
    assert.ok(injection);
    assert.ok(injection.injectTo.includes('text.xml'));
    assert.equal(path.basename(injection.path), 'wxml-injection.tmLanguage.json');
});

test('WXML mustache braces use neutral grammar scopes', () => {
    const grammar = JSON.parse(fs.readFileSync(
        path.join(__dirname, '..', '..', 'syntaxes', 'wxml.tmLanguage.json'),
        'utf8'
    ));
    const injection = JSON.parse(fs.readFileSync(
        path.join(__dirname, '..', '..', 'syntaxes', 'wxml-injection.tmLanguage.json'),
        'utf8'
    ));
    for (const value of [grammar, injection]) {
        assert.equal(
            value.repository.mustache.beginCaptures['0'].name,
            'meta.brace.curly.wxml'
        );
        assert.equal(
            value.repository.mustache.endCaptures['0'].name,
            'meta.brace.curly.wxml'
        );
    }
});

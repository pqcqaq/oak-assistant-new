'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createDocument, createVscodeStub } = require('./harness');

let analyzeWxmlDocument;
let analyzeOakComponentSource;
let buildOakTemplateLinking;
let collectExpressionIdentifiers;
let collectExpressionNames;

try {
    ({ analyzeWxmlDocument } = require('../src/analysis/wxml-document'));
    ({ analyzeOakComponentSource } = require('../src/oak/component-source'));
    ({ buildOakTemplateLinking, collectExpressionIdentifiers, collectExpressionNames } = require('../src/analysis/oak-linking'));
} catch (_err) {
    analyzeWxmlDocument = undefined;
    analyzeOakComponentSource = undefined;
    buildOakTemplateLinking = undefined;
    collectExpressionIdentifiers = undefined;
    collectExpressionNames = undefined;
}

test('oak template linking module exists', () => {
    assert.equal(typeof buildOakTemplateLinking, 'function');
});

test('oak template linking extracts WXML expression roots through TypeScript AST', () => {
    assert.deepEqual(
        collectExpressionNames('visible ? summary : "empty"'),
        ['visible', 'summary']
    );
    assert.deepEqual(
        collectExpressionNames('Math.max(count, 1)'),
        ['count']
    );
    assert.deepEqual(
        collectExpressionNames('...item'),
        ['item']
    );
    assert.deepEqual(
        collectExpressionNames("text: text, extra: format.name(item.name)"),
        ['text', 'format', 'item']
    );
    assert.deepEqual(
        collectExpressionNames('...obj1, ...obj2, e: 5'),
        ['obj1', 'obj2']
    );
    assert.deepEqual(
        collectExpressionNames('foo, bar'),
        ['foo', 'bar']
    );
    assert.deepEqual(
        collectExpressionNames('...obj1, ...obj2, a, c: 6'),
        ['obj1', 'obj2', 'a']
    );
    assert.deepEqual(
        collectExpressionIdentifiers('visible ? summary : fallback')
            .map((entry) => [entry.name, entry.relativeStart]),
        [
            ['visible', 0],
            ['summary', 'visible ? '.length],
            ['fallback', 'visible ? summary : '.length],
        ]
    );
});

test('oak template linking matches event handlers and state bindings to index.ts symbols', () => {
    const vscode = createVscodeStub();
    const document = createDocument([
        '<view wx:if="{{creatingTripDemand}}" bindtap="onConfirmMp">',
        '  <view>{{summary}}</view>',
        '</view>',
        '<tripQuery-upsert handleCommit="{{handleCommitMp}}" tripDemandId="{{tripDemandId}}" />',
    ].join('\n'));
    const wxml = analyzeWxmlDocument(document, { vscode });
    const component = analyzeOakComponentSource(`
export default OakComponent({
    formData() {
        return {
            summary: 'done',
        };
    },
    properties: {
        tripDemandId: '',
    },
    data: {
        creatingTripDemand: false,
        handleCommitMp(draft) {},
    },
    methods: {
        onConfirmMp() {},
    },
});
`, {
        filePath: 'D:/repo/src/components/tripDemand/upsert/index.ts',
        vscode,
    });

    const linking = buildOakTemplateLinking({
        wxmlAnalysis: wxml,
        componentAnalysis: component,
    });

    assert.ok(linking.boundDataExpressions.some((entry) => entry.expression === 'creatingTripDemand' && entry.kind === 'data'));
    assert.ok(linking.boundDataExpressions.some((entry) => entry.expression === 'summary' && entry.kind === 'formData'));
    assert.ok(linking.boundDataExpressions.some((entry) => entry.expression === 'tripDemandId' && entry.kind === 'property'));
    assert.ok(linking.boundDataExpressions.some((entry) => entry.expression === 'handleCommitMp' && entry.kind === 'data'));
    assert.ok(linking.eventHandlers.some((entry) => entry.name === 'onConfirmMp' && entry.kind === 'method'));
    assert.ok(linking.boundDataExpressions.every((entry) => entry.target?.range));
    assert.ok(linking.eventHandlers.every((entry) => entry.target?.range));
});

test('oak template linking reports unresolved symbols for diagnostics and quick navigation', () => {
    const vscode = createVscodeStub();
    const document = createDocument('<view bindtap="missingHandler">{{missingField}}</view>');
    const wxml = analyzeWxmlDocument(document, { vscode });
    const component = analyzeOakComponentSource('export default OakComponent({ methods: {} });', {
        filePath: 'D:/repo/src/components/demo/index.ts',
        vscode,
    });

    const linking = buildOakTemplateLinking({
        wxmlAnalysis: wxml,
        componentAnalysis: component,
    });

    assert.ok(linking.unresolved.some((entry) => entry.name === 'missingHandler'));
    assert.ok(linking.unresolved.some((entry) => entry.name === 'missingField'));
});

test('oak template linking treats Oak runtime and compiler injected names as declared', () => {
    const vscode = createVscodeStub();
    const document = createDocument([
        '<view oakPath="{{oakFullpath + \'.child\'}}">',
        '  {{oakId}} {{t(\'common::confirm\')}} {{missingField}}',
        '</view>',
    ].join('\n'));
    const wxml = analyzeWxmlDocument(document, { vscode });
    const component = analyzeOakComponentSource('export default OakComponent({});', {
        filePath: 'D:/repo/src/components/demo/index.ts',
        vscode,
    });

    const linking = buildOakTemplateLinking({
        wxmlAnalysis: wxml,
        componentAnalysis: component,
    });

    assert.equal(linking.unresolved.some((entry) => entry.name === 'oakFullpath'), false);
    assert.equal(linking.unresolved.some((entry) => entry.name === 'oakId'), false);
    assert.equal(linking.unresolved.some((entry) => entry.name === 't'), false);
    assert.equal(linking.unresolved.some((entry) => entry.name === 'missingField'), true);
});

test('oak template linking respects WXML local scope names', () => {
    const vscode = createVscodeStub();
    const document = createDocument([
        '<wxs module="format" src="./format.wxs" />',
        '<view wx:for="{{items}}" wx:key="id">',
        '  <text>{{format.name(item.name, index)}}</text>',
        '</view>',
    ].join('\n'));
    const wxml = analyzeWxmlDocument(document, { vscode });
    const component = analyzeOakComponentSource(`
export default OakComponent({
    data: {
        items: [],
    },
});
`, {
        filePath: 'D:/repo/src/components/demo/index.ts',
        vscode,
    });

    const linking = buildOakTemplateLinking({
        wxmlAnalysis: wxml,
        componentAnalysis: component,
    });

    assert.ok(linking.boundDataExpressions.some((entry) => entry.expression === 'items'));
    assert.ok(!linking.unresolved.some((entry) => ['format', 'item', 'index'].includes(entry.name)));
});

test('oak template linking handles colon-style custom event bindings', () => {
    const vscode = createVscodeStub();
    const document = createDocument('<custom-panel bind:confirm="onConfirm" binding="notEvent" />');
    const wxml = analyzeWxmlDocument(document, { vscode });
    const component = analyzeOakComponentSource(`
export default OakComponent({
    methods: {
        onConfirm() {},
    },
});
`, {
        filePath: 'D:/repo/src/components/demo/index.ts',
        vscode,
    });

    const linking = buildOakTemplateLinking({
        wxmlAnalysis: wxml,
        componentAnalysis: component,
    });

    assert.ok(wxml.eventHandlers.some((entry) => entry.attributeName === 'bind:confirm'));
    assert.equal(wxml.eventHandlers.some((entry) => entry.attributeName === 'binding'), false);
    assert.ok(linking.eventHandlers.some((entry) => entry.name === 'onConfirm'));
    assert.equal(linking.unresolved.some((entry) => entry.name === 'notEvent'), false);
});

test('oak template linking accepts data functions and injected list methods as events', () => {
    const vscode = createVscodeStub();
    const document = createDocument([
        '<view bindtap="onDataTap" />',
        '<scroll-view bindscrolltolower="loadMore" />',
    ].join('\n'));
    const wxml = analyzeWxmlDocument(document, { vscode });
    const component = analyzeOakComponentSource(`
export default OakComponent({
    data: {
        onDataTap() {},
    },
});
`, {
        filePath: 'D:/repo/src/components/demo/index.ts',
        vscode,
    });

    const linking = buildOakTemplateLinking({
        wxmlAnalysis: wxml,
        componentAnalysis: component,
    });

    assert.ok(linking.eventHandlers.some((entry) => (
        entry.name === 'onDataTap' && entry.kind === 'data'
    )));
    assert.ok(linking.eventHandlers.some((entry) => (
        entry.name === 'loadMore' && entry.kind === 'injectedMethod'
    )));
    assert.equal(linking.unresolved.length, 0);
});

test('oak template linking records exact ranges for compound WXML expression identifiers', () => {
    const vscode = createVscodeStub();
    const source = '<view>{{visible ? summary : fallback}}</view>';
    const document = createDocument(source);
    const wxml = analyzeWxmlDocument(document, { vscode });
    const component = analyzeOakComponentSource(`
export default OakComponent({
    formData() {
        return {
            summary: '',
        };
    },
    data: {
        visible: false,
        fallback: '',
    },
});
`, {
        filePath: 'D:/repo/src/components/demo/index.ts',
        vscode,
    });

    const linking = buildOakTemplateLinking({
        wxmlAnalysis: wxml,
        componentAnalysis: component,
    });
    const byName = new Map<string, any>(
        linking.boundDataExpressions.map((entry) => [entry.expression, entry])
    );

    assert.equal(byName.get('visible').range.start.character, source.indexOf('visible'));
    assert.equal(byName.get('summary').range.start.character, source.indexOf('summary'));
    assert.equal(byName.get('fallback').range.start.character, source.indexOf('fallback'));
    assert.equal(byName.get('summary').kind, 'formData');
    assert.equal(byName.get('fallback').kind, 'data');
});

test('oak template linking records exact ranges for WXML template data object fragments', () => {
    const vscode = createVscodeStub();
    const source = '<template is="rowTpl" data="{{text: summary, extra: fallback}}" />';
    const document = createDocument(source);
    const wxml = analyzeWxmlDocument(document, { vscode });
    const component = analyzeOakComponentSource(`
export default OakComponent({
    formData() {
        return {
            summary: '',
        };
    },
    data: {
        fallback: '',
    },
});
`, {
        filePath: 'D:/repo/src/components/demo/index.ts',
        vscode,
    });

    const linking = buildOakTemplateLinking({
        wxmlAnalysis: wxml,
        componentAnalysis: component,
    });

    assert.equal(linking.unresolved.some((entry) => entry.name === 'text'), false);
    assert.equal(linking.unresolved.some((entry) => entry.name === 'extra'), false);
    assert.equal(
        linking.boundDataExpressions.find((entry) => entry.expression === 'summary').range.start.character,
        source.indexOf('summary')
    );
    assert.equal(
        linking.boundDataExpressions.find((entry) => entry.expression === 'fallback').range.start.character,
        source.indexOf('fallback')
    );
});

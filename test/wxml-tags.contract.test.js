'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createDocument, createVscodeStub } = require('./harness');
const {
    analyzeWxmlTagPairs,
    collectTagIssues,
} = require('../src/analysis/wxml-tags');

test('tag analyzer accepts nested self-closing tags and ignored tag-like text', () => {
    const source = [
        '<!-- <fake></fake> -->',
        '<view data-label="1 > 0">',
        '  <image src="{{url}}" />',
        '  <text>{{index < maximum ? label : fallback}}</text>',
        '</view>',
    ].join('\n');

    assert.deepEqual(collectTagIssues(source), []);
});

test('tag analyzer ignores comparison operators inside inline WXS code', () => {
    const source = [
        '<wxs module="compare">',
        '  function lessThan(a, b) { return a<b; }',
        '  module.exports = { lessThan: lessThan };',
        '</wxs>',
        '<view>{{compare.lessThan(index, maximum)}}</view>',
    ].join('\n');

    assert.deepEqual(collectTagIssues(source), []);
});

test('tag analyzer reports an extra closing tag at its exact range', () => {
    const vscode = createVscodeStub();
    const source = '<view></view></view>';
    const document = createDocument(source);
    const diagnostics = analyzeWxmlTagPairs(document, { vscode });

    assert.equal(diagnostics.length, 1);
    assert.equal(diagnostics[0].code, 'wxml-tag-unexpected-close');
    assert.match(diagnostics[0].message, /no matching opening/u);
    assert.equal(
        source.slice(
            document.offsetAt(diagnostics[0].range.start),
            document.offsetAt(diagnostics[0].range.end)
        ),
        '</view'
    );
});

test('tag analyzer reports nested opening tags missing before a parent closes', () => {
    const issues = collectTagIssues('<view><block><text /></view>');

    assert.equal(issues.length, 1);
    assert.equal(issues[0].code, 'wxml-tag-unclosed');
    assert.match(issues[0].message, /<block>/u);
    assert.match(issues[0].message, /before `<\/view>`/u);
});

test('tag analyzer reports an unexpected mismatched closing tag', () => {
    const issues = collectTagIssues('<view></block></view>');

    assert.equal(issues.length, 1);
    assert.equal(issues[0].code, 'wxml-tag-unexpected-close');
    assert.match(issues[0].message, /expected `<\/view>`/u);
});

test('tag analyzer reports every opening tag left unclosed at end of file', () => {
    const issues = collectTagIssues('<view><block>');

    assert.equal(issues.length, 2);
    assert.ok(issues.some((issue) => issue.message.includes('</view>')));
    assert.ok(issues.some((issue) => issue.message.includes('</block>')));
});

test('tag analyzer reports incomplete opening and closing tags', () => {
    const openingIssues = collectTagIssues('<view');
    const closingIssues = collectTagIssues('<view></view');

    assert.equal(openingIssues.length, 1);
    assert.equal(openingIssues[0].code, 'wxml-tag-incomplete');
    assert.match(openingIssues[0].message, /Opening tag/u);
    assert.equal(closingIssues.length, 1);
    assert.equal(closingIssues[0].code, 'wxml-tag-incomplete');
});

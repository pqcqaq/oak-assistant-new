import assert from 'node:assert/strict';
import test from 'node:test';
import { analyzeWxmlDocument } from '../src/analysis/wxml-document';
import { createDocument, createVscodeStub } from './harness';

test('wxml analyzer module exists', () => {
    assert.equal(typeof analyzeWxmlDocument, 'function');
});

test('wxml analyzer reports invalid wx:else placement and missing wx:key', () => {
    const vscode = createVscodeStub();
    const document = createDocument([
        '<view wx:else>fallback</view>',
        '<view wx:for="{{list}}">{{item}}</view>',
    ].join('\n'));

    const analysis = analyzeWxmlDocument(document, { vscode });

    assert.ok(
        analysis.diagnostics.some((diagnostic) => diagnostic.message.includes('`wx:else` must directly follow'))
    );
    assert.ok(
        analysis.diagnostics.some((diagnostic) => diagnostic.message.includes('`wx:for` is missing `wx:key`'))
    );
});

test('wxml analyzer accepts valid conditional sibling chains', () => {
    const vscode = createVscodeStub();
    const document = createDocument([
        '<view wx:if="{{a}}">A</view>',
        '<view wx:elif="{{b}}">B</view>',
        '<view wx:else>C</view>',
    ].join('\n'));

    const analysis = analyzeWxmlDocument(document, { vscode });

    assert.equal(
        analysis.diagnostics.some((diagnostic) => diagnostic.message.includes('must directly follow')),
        false
    );
    assert.equal(
        analysis.diagnostics.some((diagnostic) => diagnostic.message.includes('should not have a value')),
        false
    );
});

test('wxml analyzer reports explicit wx:else values only when the source has a value', () => {
    const vscode = createVscodeStub();
    const document = createDocument([
        '<view wx:if="{{a}}">A</view>',
        '<view wx:else="true">C</view>',
    ].join('\n'));

    const analysis = analyzeWxmlDocument(document, { vscode });

    assert.ok(
        analysis.diagnostics.some((diagnostic) => diagnostic.message.includes('`wx:else` should not have a value'))
    );
});

test('wxml analyzer extracts bindings and event handlers with locations', () => {
    const vscode = createVscodeStub();
    const source = [
        '<view wx:if="{{ok}}" bindtap="onTap">',
        '  <text>{{title}}</text>',
        '</view>',
    ].join('\n');
    const document = createDocument(source);

    const analysis = analyzeWxmlDocument(document, { vscode });

    assert.ok(analysis.bindings.some((binding) => binding.expression === 'ok'));
    assert.ok(analysis.bindings.some((binding) => binding.expression === 'title'));
    assert.ok(analysis.eventHandlers.some((handler) => handler.name === 'onTap'));
    assert.ok(analysis.semanticTokens.some((token) => token.tokenType === 'keyword'));
    assert.ok(analysis.semanticTokens.some((token) => token.tokenType === 'function'));
    const functionTokenTexts = analysis.semanticTokens
        .filter((token) => token.tokenType === 'function')
        .map((token) => source.slice(
            document.offsetAt(token.range.start),
            document.offsetAt(token.range.end)
        ));
    assert.ok(functionTokenTexts.includes('bindtap'));
    assert.ok(functionTokenTexts.includes('onTap'));
});

test('wxml analyzer extracts statically knowable class references with exact ranges', () => {
    const vscode = createVscodeStub();
    const source = [
        '<view class="plain first {{ok ? \'active selected\' : \'inactive\'}} status-{{status}}" />',
        '<view class="{{mode === \'x\' ? \'onlyLiteral\' : dynamicClass}}" />',
    ].join('\n');
    const document = createDocument(source);

    const analysis = analyzeWxmlDocument(document, { vscode });
    const classNames = analysis.classReferences.map((reference) => reference.name);

    assert.deepEqual(classNames, [
        'plain',
        'first',
        'active',
        'selected',
        'inactive',
        'onlyLiteral',
    ]);
    analysis.classReferences.forEach((reference) => {
        const start = document.offsetAt(reference.range.start);
        const end = document.offsetAt(reference.range.end);
        assert.equal(source.slice(start, end), reference.name);
    });
    assert.equal(classNames.includes('status-'), false);
    assert.equal(classNames.includes('status'), false);
    assert.equal(classNames.includes('x'), false);
    assert.equal(classNames.includes('dynamicClass'), false);
});

test('wxml analyzer handles multiple top-level nodes', () => {
    const vscode = createVscodeStub();
    const document = createDocument([
        '<view>{{title}}</view>',
        '<number-selector handleConfirm="{{numUpdateConfirmMp}}" />',
    ].join('\n'));

    const analysis = analyzeWxmlDocument(document, { vscode });

    assert.ok(analysis.bindings.some((binding) => binding.expression === 'title'));
    assert.ok(analysis.bindings.some((binding) => binding.expression === 'numUpdateConfirmMp'));
});

test('wxml analyzer preserves raw comparison operators in Mustache expressions', () => {
    const vscode = createVscodeStub();
    const source = [
        '<view wx:if="{{index < items.length}}">',
        '  {{count <= maximum ? title : fallback}}',
        '</view>',
    ].join('\n');
    const document = createDocument(source);

    const analysis = analyzeWxmlDocument(document, { vscode });

    assert.ok(
        analysis.bindings.some((binding) =>
            binding.expression === 'index < items.length'
        )
    );
    assert.ok(
        analysis.bindings.some((binding) =>
            binding.expression === 'count <= maximum ? title : fallback'
        )
    );
    const indexBinding = analysis.bindings.find((binding) =>
        binding.expression === 'index < items.length'
    );
    assert.equal(indexBinding.range.start.line, 0);
    assert.equal(indexBinding.range.start.character, '<view wx:if="{{'.length);
});

test('wxml analyzer validates wx:for aliases and wx:key values', () => {
    const vscode = createVscodeStub();
    const document = createDocument([
        '<view wx:for="{{items}}" wx:key="{{item.id}}" wx:for-item="bad-name">',
        '  {{item.name}}',
        '</view>',
        '<view wx:for="{{letters}}" wx:key="*this" wx:for-index="letterIndex">',
        '  {{letterIndex}}',
        '</view>',
    ].join('\n'));

    const analysis = analyzeWxmlDocument(document, { vscode });

    assert.ok(
        analysis.diagnostics.some((diagnostic) => diagnostic.message.includes('`wx:for-item` must be a valid JavaScript identifier'))
    );
    assert.ok(
        analysis.diagnostics.some((diagnostic) => diagnostic.message.includes('`wx:key` should be a property name or `*this`'))
    );
    assert.equal(
        analysis.diagnostics.some((diagnostic) => diagnostic.message.includes('letterIndex')),
        false
    );
});

test('wxml analyzer records WXML template import include and wxs metadata', () => {
    const vscode = createVscodeStub();
    const document = createDocument([
        '<import src="./shared.wxml" />',
        '<include src="../partials/header.wxml" />',
        '<wxs module="format" src="./format.wxs" />',
        '<template name="rowTpl"><view>{{name}}</view></template>',
        '<template is="sharedTpl" data="{{...item}}" />',
        '<template is="{{dynamicTpl}}" />',
    ].join('\n'));

    const analysis = analyzeWxmlDocument(document, { vscode });

    assert.ok(analysis.imports.some((entry) => entry.src === './shared.wxml'));
    assert.ok(analysis.includes.some((entry) => entry.src === '../partials/header.wxml'));
    assert.ok(analysis.wxsModules.some((entry) => entry.name === 'format'));
    assert.ok(analysis.templateDefinitions.some((entry) => entry.name === 'rowTpl'));
    assert.ok(analysis.templateUsages.some((entry) => entry.name === 'sharedTpl' && !entry.dynamic));
    assert.ok(analysis.templateUsages.some((entry) => entry.dynamic));
});

test('wxml analyzer diagnoses block attributes and duplicate names', () => {
    const vscode = createVscodeStub();
    const document = createDocument([
        '<block class="ghost" bindtap="noop" wx:if="{{ok}}">',
        '  <view />',
        '</block>',
        '<wxs module="format" />',
        '<wxs module="format" />',
        '<template name="rowTpl" />',
        '<template name="rowTpl" />',
    ].join('\n'));

    const analysis = analyzeWxmlDocument(document, { vscode });

    assert.ok(
        analysis.diagnostics.some((diagnostic) => diagnostic.message.includes('`<block>` only accepts WXML control attributes'))
    );
    assert.ok(
        analysis.diagnostics.some((diagnostic) => diagnostic.message.includes('Duplicate WXS module `format`'))
    );
    assert.ok(
        analysis.diagnostics.some((diagnostic) => diagnostic.message.includes('Duplicate template name `rowTpl`'))
    );
});

test('wxml analyzer ranges event handler names inside mustache values', () => {
    const vscode = createVscodeStub();
    const document = createDocument('<button bind:tap="{{ onTap }}"></button>');

    const analysis = analyzeWxmlDocument(document, { vscode });
    const handler = analysis.eventHandlers.find((entry) => entry.name === 'onTap');

    assert.equal(handler.lineNumber, 1);
    assert.equal(handler.columnNumber, '<button bind:tap="{{ '.length + 1);
});

test('wxml analyzer collects colon event bindings without prefix false positives', () => {
    const vscode = createVscodeStub();
    const document = createDocument('<custom-panel bind:confirm="onConfirm" binding="notEvent" catchword="nope" />');

    const analysis = analyzeWxmlDocument(document, { vscode });

    assert.ok(analysis.eventHandlers.some((entry) => (
        entry.attributeName === 'bind:confirm' &&
        entry.name === 'onConfirm'
    )));
    assert.equal(analysis.eventHandlers.some((entry) => entry.attributeName === 'binding'), false);
    assert.equal(analysis.eventHandlers.some((entry) => entry.attributeName === 'catchword'), false);
    assert.ok(analysis.semanticTokens.some((entry) => entry.tokenType === 'function'));
});

test('wxml analyzer recognizes native component eventhandle attributes', () => {
    const vscode = createVscodeStub();
    const document = createDocument(
        '<button bindgetphonenumber="onPhone" />',
        'D:/repo/src/pages/demo/index.wxml'
    );
    const analysis = analyzeWxmlDocument(document, { vscode });
    assert.ok(analysis.eventHandlers.some((handler) => (
        handler.attributeName === 'bindgetphonenumber' &&
        handler.name === 'onPhone'
    )));
    assert.ok(analysis.semanticTokens.some((token) => (
        token.tokenType === 'function' &&
        document.getText().slice(
            document.offsetAt(token.range.start),
            document.offsetAt(token.range.end)
        ) === 'bindgetphonenumber'
    )));
});

test('wxml analyzer records lexical wx:for declarations for exact local references', () => {
    const vscode = createVscodeStub();
    const source = [
        '<view wx:for="{{groups}}" wx:for-item="group" wx:for-index="groupIndex">',
        '  <view data-group-index="{{groupIndex}}" wx:for="{{group.rooms}}" wx:for-item="room" wx:for-index="roomIndex">',
        '    <image wx:if="{{room.imageUrl}}" data-room-index="{{roomIndex}}" />',
        '  </view>',
        '  <text>{{group.name}} {{groupIndex}}</text>',
        '</view>',
    ].join('\n');
    const analysis = analyzeWxmlDocument(createDocument(source), { vscode });
    const targetOffsets = new Map([
        ['group', source.indexOf('wx:for-item="group"') + 'wx:for-item="'.length],
        ['groupIndex', source.indexOf('wx:for-index="groupIndex"') + 'wx:for-index="'.length],
        ['room', source.indexOf('wx:for-item="room"') + 'wx:for-item="'.length],
        ['roomIndex', source.indexOf('wx:for-index="roomIndex"') + 'wx:for-index="'.length],
    ]);

    ['group', 'groupIndex', 'room', 'roomIndex'].forEach((name) => {
        const references = analysis.localReferences.filter((entry) => entry.name === name);
        assert.ok(references.length > 0, name);
        references.forEach((reference) => {
            assert.equal(
                reference.target.range.start.character +
                    source.split('\n').slice(0, reference.target.range.start.line)
                        .reduce((length, line) => length + line.length + 1, 0),
                targetOffsets.get(name)
            );
        });
    });

    const innerForGroup = analysis.localReferences.find((entry) => (
        entry.name === 'group' &&
        entry.range.start.line === 1 &&
        entry.range.start.character === source.split('\n')[1].indexOf('group.rooms')
    ));
    assert.equal(innerForGroup.target.kind, 'item');
});

test('wxml analyzer records default item and index declarations on wx:for', () => {
    const vscode = createVscodeStub();
    const source = [
        '<view wx:for="{{rows}}">',
        '  <text>{{item.name}} {{index}}</text>',
        '</view>',
    ].join('\n');
    const analysis = analyzeWxmlDocument(createDocument(source), { vscode });
    const loopTargetOffset = source.indexOf('wx:for');

    ['item', 'index'].forEach((name) => {
        const reference = analysis.localReferences.find((entry) => entry.name === name);
        assert.ok(reference, name);
        assert.equal(reference.target.implicit, true);
        assert.equal(reference.target.attributeName, 'wx:for');
        assert.equal(reference.target.range.start.character, loopTargetOffset);
        assert.equal(reference.target.range.end.character, loopTargetOffset + 'wx:for'.length);
    });
});

test('axml analyzer uses Alipay directives, events, SJS modules, and loop scopes', () => {
    const vscode = createVscodeStub();
    const source = [
        '<view a:if="{{visible}}" onTap="open">',
        '  <view a:for="{{items}}" a:for-item="row" a:for-index="rowIndex" a:key="id">{{row.name}}</view>',
        '</view>',
        '<import-sjs from="./format.sjs" name="format" />',
    ].join('\n');
    const analysis = analyzeWxmlDocument(createDocument(source, {
        fsPath: 'D:/repo/alipayMp/src/pages/demo/index.axml',
        languageId: 'axml',
    }), { vscode });
    assert.equal(analysis.diagnostics.length, 0);
    assert.ok(analysis.bindings.some((binding) => binding.expression === 'visible'));
    assert.ok(analysis.eventHandlers.some((handler) => handler.attributeName === 'onTap' && handler.name === 'open'));
    assert.ok(analysis.wxsModules.some((entry) => entry.name === 'format'));
    assert.ok(analysis.localReferences.some((entry) => entry.name === 'row'));
});

test('axml analyzer treats inline import-sjs as script instead of nested XML', () => {
    const vscode = createVscodeStub();
    const source = '<import-sjs name="math">function less(a, b) { return a < b; }</import-sjs>';
    const analysis = analyzeWxmlDocument(createDocument(source, {
        fsPath: 'D:/repo/alipayMp/src/pages/demo/index.axml',
        languageId: 'axml',
    }), { vscode });
    assert.equal(analysis.diagnostics.length, 0);
    assert.ok(analysis.wxsModules.some((entry) => entry.name === 'math'));
});

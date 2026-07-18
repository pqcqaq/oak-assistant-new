import assert from 'node:assert/strict';
import Module, { createRequire } from 'node:module';
import test from 'node:test';
import { analyzeWxmlDocument } from '../src/analysis/wxml-document';
import { createDocument, createVscodeStub, Position } from './harness';

const vscodeStub = createVscodeStub();
const runtimeRequire = createRequire(__filename);
const moduleLoader = Module as typeof Module & {
    _load: (...args: any[]) => any;
};
const originalLoad = moduleLoader._load;

moduleLoader._load = function load(request, parent, isMain) {
    if (request === 'vscode') {
        return vscodeStub;
    }
    return originalLoad.call(this, request, parent, isMain);
};

let provideLinkedDefinition;
let provideLinkedCompletionItems;
try {
    ({ provideLinkedDefinition } = runtimeRequire('../src/providers/linked-definition'));
    ({ provideLinkedCompletionItems } = runtimeRequire('../src/providers/completion'));
} catch (_err) {
    provideLinkedDefinition = undefined;
    provideLinkedCompletionItems = undefined;
}

moduleLoader._load = originalLoad;

test('linked definition provider module exists', () => {
    assert.equal(typeof provideLinkedDefinition, 'function');
});

test('linked completion provider module exists', () => {
    assert.equal(typeof provideLinkedCompletionItems, 'function');
});

test('linked completion suggests sibling OakComponent methods in WXML event values', () => {
    const document = createDocument('<view bind:confirm="on"></view>', {
        fsPath: 'D:/repo/src/components/demo/index.xml',
    });
    const metadataStore = {
        getAnalysis() {
            return {
                componentAnalysis: {
                    methodEntries: [
                        { name: 'onConfirm' },
                        { name: 'onCancel' },
                    ],
                    dataEntries: [
                        { name: 'onDataConfirm', type: 'function' },
                        { name: 'visible', type: 'boolean' },
                    ],
                },
            };
        },
    };

    const completions = provideLinkedCompletionItems(
        metadataStore,
        document,
        new Position(0, '<view bind:confirm="on'.length)
    );

    assert.deepEqual(
        completions.items.map((item) => item.label),
        ['onConfirm', 'onCancel', 'onDataConfirm']
    );
    assert.equal(completions.items[0].kind, vscodeStub.CompletionItemKind.Method);
    assert.equal(completions.items[0].range.start.character, '<view bind:confirm="'.length);
});

test('linked completion accepts standard bindtap and catchtap event attributes', () => {
    const metadataStore = {
        getAnalysis() {
            return {
                componentAnalysis: {
                    dataEntries: [],
                    propertyEntries: [],
                    methodEntries: [{ name: 'onTap', type: 'function' }],
                },
            };
        },
    };
    for (const attributeName of ['bindtap', 'catchtap']) {
        const source = `<view ${attributeName}="on" />`;
        const document = createDocument(source);
        const completions = provideLinkedCompletionItems(
            metadataStore,
            document,
            document.positionAt(source.indexOf('on"'))
        );
        assert.ok(completions);
        assert.deepEqual(completions.items.map((item) => item.label), ['onTap']);
    }
});

test('linked completion accepts native component eventhandle attributes', () => {
    const source = '<button bindgetphonenumber="on" />';
    const document = createDocument(source);
    const metadataStore = {
        getAnalysis() {
            return {
                componentAnalysis: {
                    dataEntries: [],
                    propertyEntries: [],
                    methodEntries: [{ name: 'onPhone', type: 'function' }],
                },
            };
        },
        getComponent() {
            return undefined;
        },
    };
    const completions = provideLinkedCompletionItems(
        metadataStore,
        document,
        document.positionAt(source.indexOf('on"'))
    );
    assert.ok(completions);
    assert.deepEqual(completions.items.map((item) => item.label), ['onPhone']);
});

test('linked completion does not treat ordinary binding attributes as events', () => {
    const metadataStore = {
        getAnalysis() {
            return {
                componentAnalysis: {
                    dataEntries: [],
                    propertyEntries: [],
                    methodEntries: [{ name: 'onTap', type: 'function' }],
                },
            };
        },
    };
    const source = '<view binding="on" />';
    const document = createDocument(source);
    assert.equal(
        provideLinkedCompletionItems(
            metadataStore,
            document,
            document.positionAt(source.indexOf('on"'))
        ),
        undefined
    );
});

test('linked completion suggests declared OakComponent data and properties in WXML text expressions', () => {
    const document = createDocument('<view>{{su}}</view>', {
        fsPath: 'D:/repo/src/components/demo/index.xml',
    });
    const metadataStore = {
        getAnalysis() {
            return {
                componentAnalysis: {
                    formDataEntries: [{ name: 'summary' }],
                    dataEntries: [{ name: 'visible' }],
                    propertyEntries: [{ name: 'title' }],
                    methodEntries: [{ name: 'formatTitle' }],
                },
            };
        },
    };

    const completions = provideLinkedCompletionItems(
        metadataStore,
        document,
        new Position(0, '<view>{{su'.length)
    );

    assert.deepEqual(
        completions.items.map((item) => item.label),
        ['visible', 'title', 'formatTitle']
    );
    assert.equal(completions.items[0].range.start.character, '<view>{{'.length);
});

test('linked completion omits formData-only values in WXML attribute expressions', () => {
    const document = createDocument('<view title="{{tri}}"></view>', {
        fsPath: 'D:/repo/src/components/demo/index.xml',
    });
    const metadataStore = {
        getAnalysis() {
            return {
                componentAnalysis: {
                    formDataEntries: [{ name: 'tripName' }],
                    dataEntries: [{ name: 'tripVisible' }],
                    propertyEntries: [{ name: 'tripTitle' }],
                },
            };
        },
    };

    const completions = provideLinkedCompletionItems(
        metadataStore,
        document,
        new Position(0, '<view title="{{tri'.length)
    );

    assert.deepEqual(
        completions.items.map((item) => item.label),
        ['tripVisible', 'tripTitle']
    );
    assert.equal(completions.items[0].range.start.character, '<view title="{{'.length);
});

test('linked definition jumps from WXML event binding to matching method in index.ts', () => {
    const vscode = createVscodeStub();
    const document = createDocument('<view bindtap="onConfirmMp">{{summary}}</view>', {
        fsPath: 'D:/repo/src/components/demo/index.xml',
    });

    const linking = {
        eventHandlers: [
            {
                name: 'onConfirmMp',
                kind: 'method',
                location: {
                    lineNumber: 1,
                    columnNumber: 21,
                },
                target: {
                    range: new vscode.Range(5, 8, 5, 19),
                },
            },
        ],
        boundDataExpressions: [
            {
                expression: 'summary',
                kind: 'formData',
                location: {
                    lineNumber: 1,
                    columnNumber: 35,
                },
                target: {
                    range: new vscode.Range(2, 12, 2, 19),
                },
            },
        ],
    };

    const definition = provideLinkedDefinition({
        vscode,
        document,
        position: new Position(0, 24),
        linking,
        scriptFilePath: 'D:/repo/src/components/demo/index.ts',
    });

    assert.equal(definition.uri.fsPath, 'D:/repo/src/components/demo/index.ts');
    assert.equal(definition.range.start.line, 5);
});

test('linked definition jumps from WXML text binding to formData key in index.ts', () => {
    const vscode = createVscodeStub();
    const document = createDocument('<view>{{summary}}</view>', {
        fsPath: 'D:/repo/src/components/demo/index.xml',
    });

    const linking = {
        eventHandlers: [],
        boundDataExpressions: [
            {
                expression: 'summary',
                kind: 'formData',
                location: {
                    lineNumber: 1,
                    columnNumber: 7,
                },
                target: {
                    range: new vscode.Range(2, 12, 2, 19),
                },
            },
        ],
    };

    const definition = provideLinkedDefinition({
        vscode,
        document,
        position: new Position(0, 10),
        linking,
        scriptFilePath: 'D:/repo/src/components/demo/index.ts',
    });

    assert.equal(definition.uri.fsPath, 'D:/repo/src/components/demo/index.ts');
    assert.equal(definition.range.start.line, 2);
});

test('linked definition uses exact identifier ranges inside compound WXML expressions', () => {
    const vscode = createVscodeStub();
    const source = '<view>{{visible ? summary : fallback}}</view>';
    const document = createDocument(source, {
        fsPath: 'D:/repo/src/components/demo/index.xml',
    });

    const linking = {
        eventHandlers: [],
        boundDataExpressions: [
            {
                expression: 'visible',
                kind: 'data',
                range: new vscode.Range(0, source.indexOf('visible'), 0, source.indexOf('visible') + 'visible'.length),
                location: {
                    lineNumber: 1,
                    columnNumber: source.indexOf('visible') + 1,
                },
                target: {
                    range: new vscode.Range(2, 8, 2, 15),
                },
            },
            {
                expression: 'summary',
                kind: 'formData',
                range: new vscode.Range(0, source.indexOf('summary'), 0, source.indexOf('summary') + 'summary'.length),
                location: {
                    lineNumber: 1,
                    columnNumber: source.indexOf('summary') + 1,
                },
                target: {
                    range: new vscode.Range(5, 12, 5, 19),
                },
            },
        ],
    };

    const definition = provideLinkedDefinition({
        vscode,
        document,
        position: new Position(0, source.indexOf('summary') + 1),
        linking,
        scriptFilePath: 'D:/repo/src/components/demo/index.ts',
    });

    assert.equal(definition.uri.fsPath, 'D:/repo/src/components/demo/index.ts');
    assert.equal(definition.range.start.line, 5);
});

test('linked definition jumps from template usage to local template declaration', () => {
    const vscode = createVscodeStub();
    const document = createDocument([
        '<template name="rowTpl"><view /></template>',
        '<template is="rowTpl" />',
    ].join('\n'), {
        fsPath: 'D:/repo/src/pages/demo/index.wxml',
    });
    const wxmlAnalysis = analyzeWxmlDocument(document, { vscode });

    const definition = provideLinkedDefinition({
        vscode,
        document,
        position: new Position(1, '<template is="row'.length),
        linking: {
            eventHandlers: [],
            boundDataExpressions: [],
        },
        wxmlAnalysis,
        referenceAnalysis: {
            importedTemplates: new Map(),
        },
    });

    assert.equal(definition.uri.fsPath, 'D:/repo/src/pages/demo/index.wxml');
    assert.equal(definition.range.start.line, 0);
});

test('linked definition jumps from template usage to direct imported template declaration', () => {
    const vscode = createVscodeStub();
    const document = createDocument('<template is="sharedTpl" />', {
        fsPath: 'D:/repo/src/pages/demo/index.wxml',
    });
    const wxmlAnalysis = analyzeWxmlDocument(document, { vscode });

    const definition = provideLinkedDefinition({
        vscode,
        document,
        position: new Position(0, '<template is="shared'.length),
        linking: {
            eventHandlers: [],
            boundDataExpressions: [],
        },
        wxmlAnalysis,
        referenceAnalysis: {
            importedTemplates: new Map([
                [
                    'sharedTpl',
                    {
                        name: 'sharedTpl',
                        filePath: 'D:/repo/src/pages/demo/shared.wxml',
                        range: new vscode.Range(2, 16, 2, 25),
                    },
                ],
            ]),
        },
    });

    assert.equal(definition.uri.fsPath, 'D:/repo/src/pages/demo/shared.wxml');
    assert.equal(definition.range.start.line, 2);
});

test('linked definition resolves wx:for locals with lexical shadowing', () => {
    const vscode = createVscodeStub();
    const source = [
        '<view wx:for="{{groups}}" wx:for-item="room" wx:for-index="index">',
        '  <view wx:for="{{room.children}}" wx:for-item="room" wx:for-index="roomIndex">',
        '    <image wx:if="{{room.imageUrl}}" data-index="{{roomIndex}}" />',
        '  </view>',
        '  <text>{{room.name}} {{index}}</text>',
        '</view>',
    ].join('\n');
    const document = createDocument(source, {
        fsPath: 'D:/repo/src/pages/demo/index.wxml',
    });
    const wxmlAnalysis = analyzeWxmlDocument(document, { vscode });
    const linking = {
        eventHandlers: [],
        boundDataExpressions: [],
    };
    const provideAt = (offset) => provideLinkedDefinition({
        vscode,
        document,
        position: document.positionAt(offset),
        linking,
        wxmlAnalysis,
    });
    const outerRoomTarget = source.indexOf('wx:for-item="room"') +
        'wx:for-item="'.length;
    const innerRoomTarget = source.indexOf(
        'wx:for-item="room"',
        outerRoomTarget + 1
    ) + 'wx:for-item="'.length;
    const outerRoomUse = source.indexOf('room.children');
    const innerRoomUse = source.indexOf('room.imageUrl');
    const innerIndexUse = source.indexOf('roomIndex}}');
    const outerIndexUse = source.indexOf('{{index}}') + 2;

    assert.equal(
        document.offsetAt(provideAt(outerRoomUse + 1).range.start),
        outerRoomTarget
    );
    assert.equal(
        document.offsetAt(provideAt(innerRoomUse + 1).range.start),
        innerRoomTarget
    );
    assert.equal(
        document.getText().slice(
            document.offsetAt(provideAt(innerIndexUse + 1).range.start),
            document.offsetAt(provideAt(innerIndexUse + 1).range.end)
        ),
        'roomIndex'
    );
    assert.equal(
        document.getText().slice(
            document.offsetAt(provideAt(outerIndexUse + 1).range.start),
            document.offsetAt(provideAt(outerIndexUse + 1).range.end)
        ),
        'index'
    );
});

test('linked definition resolves default wx:for item and index to wx:for', () => {
    const vscode = createVscodeStub();
    const source = '<view wx:for="{{rows}}">{{item.name}} {{index}}</view>';
    const document = createDocument(source, {
        fsPath: 'D:/repo/src/pages/demo/index.wxml',
    });
    const wxmlAnalysis = analyzeWxmlDocument(document, { vscode });
    const linking = {
        eventHandlers: [],
        boundDataExpressions: [],
    };

    ['item.name', 'index}}'].forEach((usage) => {
        const definition = provideLinkedDefinition({
            vscode,
            document,
            position: document.positionAt(source.indexOf(usage) + 1),
            linking,
            wxmlAnalysis,
        });
        assert.equal(source.slice(
            document.offsetAt(definition.range.start),
            document.offsetAt(definition.range.end)
        ), 'wx:for');
    });
});

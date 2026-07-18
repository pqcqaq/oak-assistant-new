import assert from 'node:assert/strict';
import Module, { createRequire } from 'node:module';
import test from 'node:test';
import {
    Position,
    createDocument,
    createVscodeStub,
} from './harness';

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

let getTagNameCompletionContext;
let mergeCompletionLists;
let provideCompletionItems;
try {
    ({ getTagNameCompletionContext } = runtimeRequire('../src/providers/template-context'));
    ({
        mergeCompletionLists,
        provideCompletionItems,
    } = runtimeRequire('../src/providers/completion'));
} finally {
    moduleLoader._load = originalLoad;
}

function getContext(source, offset = source.length) {
    const document = createDocument(source, {
        fsPath: 'D:/repo/src/pages/demo/index.wxml',
        languageId: 'wxml',
    });
    return getTagNameCompletionContext(document, document.positionAt(offset));
}

test('tag-name context accepts empty, native, and kebab-case prefixes', () => {
    assert.equal(getContext('<').tagName, '');
    assert.equal(getContext('<sw').tagName, 'sw');
    assert.equal(getContext('<custom-card').tagName, 'custom-card');
});

test('tag-name context rejects closing tags, attributes, comments, and inline WXS', () => {
    assert.equal(getContext('</vi'), undefined);
    assert.equal(getContext('<view class="<sw'), undefined);
    assert.equal(getContext('<!-- <sw'), undefined);
    assert.equal(getContext('<wxs>const tag = "<sw'), undefined);
});

test('tag completion combines native tags with current template usingComponents', () => {
    const document = createDocument('<sw', {
        fsPath: 'D:/repo/src/pages/demo/index.wxml',
        languageId: 'wxml',
    });
    const scopedComponents = [
        {
            tagName: 'oak-card',
            componentKind: 'oak',
            sourcePath: 'D:/repo/src/components/oakCard/index.ts',
        },
        {
            tagName: 'native-popup',
            componentKind: 'native',
            sourcePath: 'D:/repo/miniprogram_npm/native-popup/index.js',
        },
    ];
    const metadataStore = {
        getAnalysis() {
            return {};
        },
        getComponent(_document, tagName) {
            return scopedComponents.find((component) => component.tagName === tagName);
        },
        getComponentTagNames() {
            return ['oak-card', 'native-popup', 'view'];
        },
        getComponents() {
            return [
                ...scopedComponents,
                { tagName: 'unrelated-component', componentKind: 'oak' },
            ];
        },
    };

    const completions = provideCompletionItems(
        metadataStore,
        document,
        new Position(0, '<sw'.length)
    );
    const labels = completions.items.map((item) => item.label);

    assert.ok(labels.includes('view'));
    assert.ok(labels.includes('swiper'));
    assert.ok(labels.includes('oak-card'));
    assert.ok(labels.includes('native-popup'));
    assert.equal(labels.includes('unrelated-component'), false);
    assert.equal(labels.filter((label) => label === 'view').length, 1);
    const swiper = completions.items.find((item) => item.label === 'swiper');
    assert.equal(swiper.range.start.character, 1);
    assert.equal(swiper.insertText.value, 'swiper>$0</swiper>');
});

test('tag completion consumes an auto-inserted angle bracket and preserves explicit self-closing tags', () => {
    const metadataStore = {
        getAnalysis() {
            return {};
        },
        getComponentTagNames() {
            return [];
        },
        getComponent() {
            return undefined;
        },
    };
    const pairedDocument = createDocument('<vi>', {
        fsPath: 'D:/repo/src/pages/demo/index.wxml',
        languageId: 'wxml',
    });
    const paired = provideCompletionItems(
        metadataStore,
        pairedDocument,
        new Position(0, '<vi'.length)
    ).items.find((item) => item.label === 'view');
    assert.equal(paired.range.end.character, '<vi>'.length);
    assert.equal(paired.insertText.value, 'view>$0</view>');

    const selfClosingDocument = createDocument('<im/>', {
        fsPath: 'D:/repo/src/pages/demo/index.wxml',
        languageId: 'wxml',
    });
    const selfClosing = provideCompletionItems(
        metadataStore,
        selfClosingDocument,
        new Position(0, '<im'.length)
    ).items.find((item) => item.label === 'image');
    assert.equal(selfClosing.insertText, 'image');
    assert.equal(selfClosing.range.end.character, '<im'.length);
});

test('native component attribute completion includes names, types, and snippets', () => {
    const source = '<button ty';
    const document = createDocument(source, {
        fsPath: 'D:/repo/src/pages/demo/index.wxml',
        languageId: 'wxml',
    });
    const metadataStore = {
        getAnalysis() {
            return {};
        },
        getComponent() {
            return undefined;
        },
    };
    const completions = provideCompletionItems(
        metadataStore,
        document,
        document.positionAt(source.length)
    );
    const type = completions.items.find((item) => item.label === 'type');
    assert.ok(type);
    assert.match(type.detail, /button: string/u);
    assert.equal(type.insertText.value, 'type="${1}"');
    assert.equal(type.range.start.character, '<button '.length);
});

test('native enum and boolean values complete before the closing quote exists', () => {
    const metadataStore = {
        getAnalysis() {
            return {};
        },
        getComponent() {
            return undefined;
        },
    };
    const enumSource = '<button type="';
    const enumDocument = createDocument(enumSource, {
        fsPath: 'D:/repo/src/pages/demo/index.wxml',
        languageId: 'wxml',
    });
    const enumCompletions = provideCompletionItems(
        metadataStore,
        enumDocument,
        enumDocument.positionAt(enumSource.length)
    );
    assert.deepEqual(
        enumCompletions.items.map((item) => item.label),
        ['primary', 'default', 'warn']
    );

    const booleanSource = '<button disabled="';
    const booleanDocument = createDocument(booleanSource, {
        fsPath: 'D:/repo/src/pages/demo/index.wxml',
        languageId: 'wxml',
    });
    const booleanCompletions = provideCompletionItems(
        metadataStore,
        booleanDocument,
        booleanDocument.positionAt(booleanSource.length)
    );
    assert.deepEqual(
        booleanCompletions.items.map((item) => [item.label, item.insertText]),
        [
            ['true', '{{true}}'],
            ['false', '{{false}}'],
        ]
    );
});

test('metadata completion details win when TypeScript returns the same attribute', () => {
    const metadataItem = new vscodeStub.CompletionItem(
        'loading',
        vscodeStub.CompletionItemKind.Field
    );
    metadataItem.detail = 'l-button: boolean';
    const typeScriptItem = new vscodeStub.CompletionItem(
        'loading',
        vscodeStub.CompletionItemKind.Property
    );
    const extraTypeScriptItem = new vscodeStub.CompletionItem(
        'oakPath',
        vscodeStub.CompletionItemKind.Property
    );
    const merged = mergeCompletionLists(
        new vscodeStub.CompletionList([metadataItem], false),
        new vscodeStub.CompletionList([typeScriptItem, extraTypeScriptItem], false)
    );
    assert.deepEqual(
        merged.items.map((item) => item.label),
        ['loading', 'oakPath']
    );
    assert.equal(merged.items[0].detail, 'l-button: boolean');
});

import assert from 'node:assert/strict';
import test from 'node:test';
import {
    RAINBOW_TAG_PALETTE,
    RainbowTagsController,
    collectRainbowTagEntries,
    createRainbowTagRanges,
    isRainbowTagDocument,
} from '../src/providers/rainbow-tags';
import { createVscodeStub } from './harness';

function createDocument(source, fsPath = 'D:/repo/config/example.xml') {
    const lines = source.split('\n');
    return {
        uri: {
            fsPath,
            scheme: 'file',
        },
        getText() {
            return source;
        },
        positionAt(offset) {
            let remaining = offset;
            for (let line = 0; line < lines.length; line += 1) {
                if (remaining <= lines[line].length) {
                    return {
                        line,
                        character: remaining,
                    };
                }
                remaining -= lines[line].length + 1;
            }
            return {
                line: lines.length - 1,
                character: lines[lines.length - 1].length,
            };
        },
    };
}

test('rainbow tags assigns one muted color index per XML nesting depth', () => {
    const source = [
        '<page>',
        '  <header><icon /></header>',
        '  <content>',
        '    <item></item>',
        '  </content>',
        '</page>',
    ].join('\n');
    const entries = collectRainbowTagEntries(source);
    const depthsByTag = entries.map((entry) => (
        `${entry.closing ? '/' : ''}${entry.name}:${entry.depth}`
    ));

    assert.deepEqual(depthsByTag, [
        'page:0',
        'header:1',
        'icon:2',
        '/header:1',
        'content:1',
        'item:2',
        '/item:2',
        '/content:1',
        '/page:0',
    ]);
    assert.equal(RAINBOW_TAG_PALETTE.length, 8);
    RAINBOW_TAG_PALETTE.forEach((color) => {
        assert.match(color.dark, /^#[0-9A-F]{6}$/u);
        assert.match(color.light, /^#[0-9A-F]{6}$/u);
    });
});

test('rainbow tags counts an unfinished tag once at its original depth', () => {
    assert.deepEqual(collectRainbowTagEntries('<view><view class="').map(tag => tag.depth), [0, 1]);
    assert.deepEqual(collectRainbowTagEntries('<view><view></view').map(tag => tag.depth), [0, 1, 1]);
});

test('rainbow tags decorates tag syntax while leaving attributes untouched', () => {
    const vscode = createVscodeStub();
    const source = '<view class="card"><image src="x" /></view>';
    const document = createDocument(source);
    const rangesByColor = createRainbowTagRanges(
        document,
        vscode,
        RAINBOW_TAG_PALETTE.length
    );
    const decoratedText = rangesByColor.flat().map((range) => {
        const start = range.start.character;
        const end = range.end.character;
        return source.slice(start, end);
    });

    assert.deepEqual(decoratedText, [
        '<view',
        '>',
        '</view',
        '>',
        '<image',
        '/>',
    ]);
    assert.equal(decoratedText.some((text) => text.includes('class')), false);
    assert.equal(decoratedText.some((text) => text.includes('src')), false);
});

test('rainbow tags applies to every XML and WXML file path', () => {
    assert.equal(isRainbowTagDocument(createDocument('', 'D:/repo/config/app.xml')), true);
    assert.equal(isRainbowTagDocument(createDocument('', 'D:/repo/shared/template.wxml')), true);
    assert.equal(isRainbowTagDocument(createDocument('', 'D:/repo/src/page.html')), false);
});

test('rainbow tags skips comments declarations Mustache and inline WXS code', () => {
    const source = [
        '<?xml version="1.0"?>',
        '<!-- <ignored> -->',
        '<root>{{value < other}}</root>',
        '<wxs module="demo">const text = "<fake>";</wxs>',
    ].join('\n');
    const names = collectRainbowTagEntries(source).map((entry) => entry.name);

    assert.deepEqual(names, ['root', 'root', 'wxs', 'wxs']);
});

test('rainbow tags controller applies all depth decorations to visible editors', async () => {
    const vscode = createVscodeStub();
    const document = createDocument('<root><child /></root>');
    const applied = [];
    const editor = {
        document,
        setDecorations(decorationType, ranges) {
            applied.push({
                decorationType,
                ranges,
            });
        },
    };
    const decorationTypes = [];
    const createDisposable = () => ({ dispose() {} });
    vscode.window = {
        visibleTextEditors: [editor],
        createTextEditorDecorationType(options) {
            const decorationType = {
                options,
                dispose() {},
            };
            decorationTypes.push(decorationType);
            return decorationType;
        },
        onDidChangeVisibleTextEditors: createDisposable,
        onDidChangeActiveTextEditor: createDisposable,
    };
    vscode.workspace.onDidChangeTextDocument = createDisposable;
    vscode.workspace.onDidChangeConfiguration = createDisposable;

    const controller = new RainbowTagsController(vscode);
    try {
        await new Promise((resolve) => setTimeout(resolve, 10));
        assert.equal(decorationTypes.length, RAINBOW_TAG_PALETTE.length);
        assert.equal(applied.length, RAINBOW_TAG_PALETTE.length);
        assert.ok(applied[0].ranges.length > 0);
        assert.ok(applied[1].ranges.length > 0);
        assert.equal(decorationTypes[0].options.dark.color, RAINBOW_TAG_PALETTE[0].dark);
        assert.equal(decorationTypes[0].options.light.color, RAINBOW_TAG_PALETTE[0].light);
    } finally {
        controller.dispose();
    }
});

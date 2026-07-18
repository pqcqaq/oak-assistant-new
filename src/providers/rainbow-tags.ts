'use strict';

const { scanWxmlTags } = require('../analysis/wxml-tags');
const { getDocumentText, positionAt } = require('../support/document');

const RAINBOW_TAG_PALETTE = [
    { dark: '#8FA6C1', light: '#526D8C', highContrast: '#9CB5D4' },
    { dark: '#AF9EBD', light: '#705D82', highContrast: '#C0AED0' },
    { dark: '#91AD99', light: '#55745E', highContrast: '#A5C3AE' },
    { dark: '#BBA27E', light: '#7E6644', highContrast: '#CEB58E' },
    { dark: '#83AAA9', light: '#4D7475', highContrast: '#96C0BF' },
    { dark: '#B58F94', light: '#7D565E', highContrast: '#CAA2A7' },
    { dark: '#9C9FBE', light: '#5F6385', highContrast: '#B1B4D2' },
    { dark: '#AAA18F', light: '#6E6658', highContrast: '#BFB5A1' },
];

function isRainbowTagDocument(document) {
    if (!document || document.uri?.scheme !== 'file') {
        return false;
    }
    return /\.(?:xml|wxml)$/iu.test(document.uri.fsPath || '');
}

function findOpeningTagIndex(stack, name) {
    for (let index = stack.length - 1; index >= 0; index -= 1) {
        if (stack[index].name === name) {
            return index;
        }
    }
    return -1;
}

function getTagSuffixStartOffset(source, tag) {
    if (!tag.selfClosing) {
        return tag.tagEndOffset;
    }
    let offset = tag.tagEndOffset - 1;
    while (offset > tag.nameEndOffset && /\s/u.test(source[offset])) {
        offset -= 1;
    }
    return source[offset] === '/' ? offset : tag.tagEndOffset;
}

function createRainbowTagEntry(source, tag, depth) {
    const segments = [{
        startOffset: tag.startOffset,
        endOffset: tag.nameEndOffset,
    }];
    if (typeof tag.tagEndOffset === 'number') {
        segments.push({
            startOffset: getTagSuffixStartOffset(source, tag),
            endOffset: tag.tagEndOffset + 1,
        });
    }
    return {
        closing: tag.closing,
        depth,
        name: tag.name,
        segments,
        selfClosing: tag.selfClosing,
    };
}

function collectRainbowTagEntries(source) {
    const { incompleteTags, tags } = scanWxmlTags(source);
    const entries = [];
    const stack = [];

    tags.forEach((tag) => {
        if (!tag.closing) {
            const depth = stack.length;
            entries.push(createRainbowTagEntry(source, tag, depth));
            if (!tag.selfClosing) {
                stack.push({
                    depth,
                    name: tag.name,
                });
            }
            return;
        }

        const matchingIndex = findOpeningTagIndex(stack, tag.name);
        const depth = matchingIndex >= 0
            ? stack[matchingIndex].depth
            : Math.max(stack.length - 1, 0);
        entries.push(createRainbowTagEntry(source, tag, depth));
        if (matchingIndex >= 0) {
            stack.length = matchingIndex;
        }
    });

    incompleteTags.forEach((tag) => {
        const matchingIndex = tag.closing
            ? findOpeningTagIndex(stack, tag.name)
            : -1;
        const depth = matchingIndex >= 0
            ? stack[matchingIndex].depth
            : Math.max(stack.length - (tag.closing ? 1 : 0), 0);
        entries.push(createRainbowTagEntry(source, tag, depth));
    });

    return entries;
}

function createRainbowTagRanges(document, vscode, colorCount) {
    const rangesByColor = Array.from({ length: colorCount }, () => []);
    collectRainbowTagEntries(getDocumentText(document)).forEach((entry) => {
        const ranges = rangesByColor[entry.depth % colorCount];
        entry.segments.forEach((segment) => {
            const start = positionAt(document, segment.startOffset, vscode);
            const end = positionAt(document, segment.endOffset, vscode);
            ranges.push(new vscode.Range(
                start.line,
                start.character,
                end.line,
                end.character
            ));
        });
    });
    return rangesByColor;
}

class RainbowTagsController {
    [key: string]: any;

    constructor(vscode) {
        this.vscode = vscode;
        this.refreshTimers = new Map();
        this.decorationTypes = RAINBOW_TAG_PALETTE.map((color) => (
            vscode.window.createTextEditorDecorationType({
                color: color.highContrast,
                dark: { color: color.dark },
                light: { color: color.light },
                rangeBehavior: vscode.DecorationRangeBehavior?.ClosedClosed,
            })
        ));
        this.disposables = [
            vscode.window.onDidChangeVisibleTextEditors((editors) => {
                editors.forEach((editor) => this.schedule(editor, 0));
            }),
            vscode.window.onDidChangeActiveTextEditor((editor) => {
                if (editor) {
                    this.schedule(editor, 0);
                }
            }),
            vscode.workspace.onDidChangeTextDocument((event) => {
                vscode.window.visibleTextEditors
                    .filter((editor) => editor.document === event.document)
                    .forEach((editor) => this.schedule(editor));
            }),
            vscode.workspace.onDidChangeConfiguration((event) => {
                if (event.affectsConfiguration('oak.wechatMpXml.rainbowTags.enabled')) {
                    this.refreshVisibleEditors();
                }
            }),
        ];
        this.refreshVisibleEditors();
    }

    isEnabled(document) {
        return this.vscode.workspace
            .getConfiguration('oak.wechatMpXml', document.uri)
            .get('rainbowTags.enabled', true) !== false;
    }

    clear(editor) {
        this.decorationTypes.forEach((decorationType) => {
            editor.setDecorations(decorationType, []);
        });
    }

    update(editor) {
        if (!isRainbowTagDocument(editor.document) || !this.isEnabled(editor.document)) {
            this.clear(editor);
            return;
        }
        const rangesByColor = createRainbowTagRanges(
            editor.document,
            this.vscode,
            this.decorationTypes.length
        );
        this.decorationTypes.forEach((decorationType, index) => {
            editor.setDecorations(decorationType, rangesByColor[index]);
        });
    }

    schedule(editor, delay = 50) {
        const previous = this.refreshTimers.get(editor);
        if (previous) {
            clearTimeout(previous);
        }
        const timer = setTimeout(() => {
            this.refreshTimers.delete(editor);
            if (this.vscode.window.visibleTextEditors.includes(editor)) {
                this.update(editor);
            }
        }, delay);
        this.refreshTimers.set(editor, timer);
    }

    refreshVisibleEditors() {
        this.vscode.window.visibleTextEditors.forEach((editor) => {
            this.schedule(editor, 0);
        });
    }

    dispose() {
        this.refreshTimers.forEach((timer) => clearTimeout(timer));
        this.refreshTimers.clear();
        this.disposables.forEach((disposable) => disposable.dispose());
        this.decorationTypes.forEach((decorationType) => decorationType.dispose());
    }
}

module.exports = {
    RAINBOW_TAG_PALETTE,
    RainbowTagsController,
    collectRainbowTagEntries,
    createRainbowTagRanges,
    isRainbowTagDocument,
};

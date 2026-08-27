import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import Module, { createRequire } from 'node:module';
import * as os from 'node:os';
import * as path from 'node:path';
import test from 'node:test';

const runtimeRequire = createRequire(__filename);
const moduleLoader = Module as typeof Module & {
    _load: (...args: any[]) => any;
};
const originalLoad = moduleLoader._load;

class Position {
    line: number;
    character: number;

    constructor(line, character) {
        this.line = line;
        this.character = character;
    }
}

class Range {
    start: Position;
    end: Position;

    constructor(startLine, startCharacter, endLine, endCharacter) {
        this.start = new Position(startLine, startCharacter);
        this.end = new Position(endLine, endCharacter);
    }

    contains(position) {
        return position.line === this.start.line &&
            position.character >= this.start.character &&
            position.character <= this.end.character;
    }
}

class Diagnostic {
    range: Range;
    message: string;
    severity: number;

    constructor(range, message, severity) {
        this.range = range;
        this.message = message;
        this.severity = severity;
    }
}

const vscodeStub = {
    CompletionItem: class CompletionItem {
        label: unknown;
        kind: unknown;

        constructor(label, kind) {
            this.label = label;
            this.kind = kind;
        }
    },
    CompletionList: class CompletionList {
        items: unknown[];
        isIncomplete: boolean;

        constructor(items, isIncomplete) {
            this.items = items;
            this.isIncomplete = isIncomplete;
        }
    },
    CompletionItemKind: {
        Class: 1,
        Property: 2,
        Field: 3,
        Method: 4,
    },
    Hover: class Hover {
        contents: unknown;
        range: Range;

        constructor(contents, range) {
            this.contents = contents;
            this.range = range;
        }
    },
    MarkdownString: class MarkdownString {
        value: string;

        constructor(value) {
            this.value = value || '';
        }

        appendMarkdown(value) {
            this.value += value;
        }

        appendCodeblock(value, language) {
            this.value += `\n\n\`\`\`${language || ''}\n${value}\n\`\`\`\n`;
        }
    },
    SnippetString: class SnippetString {
        value: string;

        constructor(value) {
            this.value = value;
        }
    },
    Diagnostic,
    DiagnosticSeverity: {
        Error: 0,
        Warning: 1,
        Information: 2,
        Hint: 3,
    },
    SemanticTokensBuilder: class SemanticTokensBuilder {
        data: Array<{ range: Range; tokenType: number }>;

        constructor() {
            this.data = [];
        }

        push(range, tokenType) {
            this.data.push({
                range,
                tokenType,
            });
        }

        build() {
            return this.data;
        }
    },
    Location: class Location {
        uri: unknown;
        range: Range;

        constructor(uri, range) {
            this.uri = uri;
            this.range = range;
        }
    },
    Uri: {
        file(fsPath) {
            return {
                fsPath,
                scheme: 'file',
            };
        },
    },
    Position,
    Range,
    workspace: {
        getConfiguration() {
            return {
                get(_name, defaultValue) {
                    return defaultValue;
                },
            };
        },
    },
};

moduleLoader._load = function load(request, parent, isMain) {
    if (request === 'vscode') {
        return vscodeStub;
    }
    return originalLoad.call(this, request, parent, isMain);
};

const {
    __test,
} = runtimeRequire('./extension');

moduleLoader._load = originalLoad;

function createDocument(lineText, options: any = {}) {
    const lines = lineText.split('\n');
    return {
        languageId: options.languageId || 'xml',
        uri: {
            fsPath: options.fsPath || path.join(process.cwd(), 'src', 'pages', 'example', 'index.xml'),
            scheme: 'file',
        },
        lineCount: lines.length,
        getText(range) {
            if (range?.start && range?.end) {
                const toOffset = (position) => {
                    let offset = 0;
                    for (let lineIndex = 0; lineIndex < position.line; lineIndex += 1) {
                        offset += lines[lineIndex].length + 1;
                    }
                    return offset + position.character;
                };
                return lineText.slice(toOffset(range.start), toOffset(range.end));
            }
            return lineText;
        },
        lineAt(lineIndex) {
            return {
                text: lines[lineIndex],
            };
        },
        offsetAt(position) {
            let offset = 0;
            for (let lineIndex = 0; lineIndex < position.line; lineIndex += 1) {
                offset += lines[lineIndex].length + 1;
            }
            return offset + position.character;
        },
        positionAt(offset) {
            let remaining = offset;
            for (let lineIndex = 0; lineIndex < lines.length; lineIndex += 1) {
                if (remaining <= lines[lineIndex].length) {
                    return new Position(lineIndex, remaining);
                }
                remaining -= lines[lineIndex].length + 1;
            }
            return new Position(lines.length - 1, lines[lines.length - 1].length);
        },
    };
}

function createMetadataStore(components, options: any = {}) {
    const normalized = __test.normalizeMetadataComponents(components);
    return {
        useOakComponentMetadata: options.useOakComponentMetadata === true,
        output: {
            appendLine() {},
        },
        getComponent(_document, tagName) {
            return normalized.get(tagName);
        },
        getComponents() {
            return Array.from(normalized.values());
        },
    };
}

function createLinkedMetadataStore(components = []) {
    const store = createMetadataStore(components);
    return {
        ...store,
        getAnalysis(document) {
            return __test.analyzeDocument(document);
        },
    };
}

test('normalizes component tag aliases and prop aliases', () => {
    const components = __test.normalizeMetadataComponents([
        {
            tagName: 'tripDemand-upsert',
            sourcePath: 'src/components/tripDemand/upsert/index.ts',
            props: [
                {
                    name: 'goDemandConfirm',
                    kebabName: 'go-demand-confirm',
                    type: 'function',
                },
            ],
        },
    ]);

    assert.ok(components.has('tripDemand-upsert'));
    assert.ok(components.has('tripdemand-upsert'));
    assert.deepEqual(
        __test.createPropAliases(components.get('tripDemand-upsert').props[0]),
        ['goDemandConfirm', 'go-demand-confirm']
    );
});

test('explicit usingComponents metadata overrides cached dependency identity', () => {
    const configured = __test.normalizeMetadataComponents([{
        tagName: 'user-info',
        componentKind: 'oak',
        componentPath: '@project/components/user/info/index',
        sourcePath: 'D:/workspace/TripSlayer/src/components/user/info/index.ts',
        props: [],
    }]);
    const cached = __test.normalizeMetadataComponents([{
        tagName: 'user-info',
        componentKind: 'oak',
        sourcePath: 'D:/workspace/TripSlayer/node_modules/oak-general-business/src/components/user/info/index.ts',
        props: [{ name: 'dependencyOnly', type: 'string' }],
        events: [{ name: 'loaded' }],
    }]);

    const merged = __test.mergeComponentMaps(configured, cached);
    const userInfo = merged.get('user-info');
    assert.equal(
        userInfo.sourcePath,
        'D:/workspace/TripSlayer/src/components/user/info/index.ts'
    );
    assert.equal(userInfo.componentPath, '@project/components/user/info/index');
    assert.deepEqual(userInfo.props, []);
    assert.deepEqual(userInfo.events, [{ name: 'loaded' }]);
});

test('finds open component tag at attribute completion position', () => {
    const document = createDocument('  <number-selector room-cnt="{{roomCnt}}" >');
    const position = new Position(0, '  <number-selector room'.length);
    const tag = __test.getOpenTagRangeAt(document, position);

    assert.equal(tag.tagName, 'number-selector');
    assert.equal(tag.tagNameRange.start.character, 3);
    assert.equal(tag.tagNameRange.end.character, 18);
});

test('collects existing attribute names from an open tag', () => {
    assert.deepEqual(
        Array.from(__test.getAttributeNames('<number-selector room-cnt="{{roomCnt}}" bind:tap="noop"')).sort(),
        ['bind:tap', 'room-cnt']
    );
});

test('finds the current attribute name prefix and replacement range', () => {
    const document = createDocument('<general-userInfo cha');
    const position = new Position(0, '<general-userInfo cha'.length);
    const tag = __test.getOpenTagRangeAt(document, position);
    const current = __test.getCurrentAttributeNameInfo(document, tag);

    assert.equal(current.name, 'cha');
    assert.equal(current.range.start.character, '<general-userInfo '.length);
    assert.equal(current.range.end.character, '<general-userInfo cha'.length);
});

test('uses a zero-width attribute completion range after whitespace', () => {
    const document = createDocument('<general-userInfo ');
    const position = new Position(0, '<general-userInfo '.length);
    const tag = __test.getOpenTagRangeAt(document, position);
    const current = __test.getCurrentAttributeNameInfo(document, tag);

    assert.equal(current.name, '');
    assert.equal(current.range.start.character, position.character);
    assert.equal(current.range.end.character, position.character);
});

test('provides prop completions for partial attribute names', () => {
    const document = createDocument('<general-userInfo cha');
    const position = new Position(0, '<general-userInfo cha'.length);
    const completions = __test.provideCompletionItems(
        createMetadataStore([
            {
                tagName: 'general-userInfo',
                componentKind: 'native',
                componentPath: 'src/components/user/info/index',
                props: [
                    {
                        name: 'changeMobileUrl',
                        kebabName: 'change-mobile-url',
                        type: 'string',
                    },
                    {
                        name: 'authenticateUrl',
                        kebabName: 'authenticate-url',
                        type: 'string',
                    },
                ],
            },
        ]),
        document,
        position
    );
    const items = completions.items;

    assert.ok(items.some((item) => item.label === 'changeMobileUrl'));
    assert.equal(items.some((item) => item.label === 'change-mobile-url'), false);
    const changeMobileUrl = items.find((item) => item.label === 'changeMobileUrl');
    assert.equal(changeMobileUrl.range.start.character, '<general-userInfo '.length);
    assert.equal(changeMobileUrl.range.end.character, '<general-userInfo cha'.length);
    assert.equal(changeMobileUrl.insertText, 'changeMobileUrl');
});

test('does not expose OakComponent props through the legacy metadata provider', () => {
    const document = createDocument('<general-userInfo cha');
    const position = new Position(0, '<general-userInfo cha'.length);
    const context = __test.getPropCompletionContext(
        createMetadataStore([
            {
                tagName: 'general-userInfo',
                componentKind: 'oak',
                componentPath: 'src/components/user/info/index',
                props: [
                    {
                        name: 'changeMobileUrl',
                        kebabName: 'change-mobile-url',
                        type: 'string',
                    },
                ],
            },
        ]),
        document,
        position
    );

    assert.equal(context.reason, undefined);
    assert.equal(context.tag.tagName, 'general-userInfo');
    assert.equal(context.currentAttribute.name, 'cha');
    assert.deepEqual(context.propNames, []);
});

test('does not add Oak runtime props to native WeChat components', () => {
    const document = createDocument('<l-popup sho');
    const position = new Position(0, '<l-popup sho'.length);
    const store = createMetadataStore([
        {
            tagName: 'l-popup',
            componentKind: 'native',
            sourcePath: 'miniprogram_npm/lin-ui/popup/index.js',
            props: [
                {
                    name: 'show',
                    type: 'boolean',
                },
            ],
        },
    ]);
    const context = __test.getPropCompletionContext(store, document, position);
    const completions = __test.provideCompletionItems(
        store,
        document,
        position
    );

    assert.ok(context.propNames.includes('show'));
    assert.equal(context.propNames.includes('oakPath'), false);
    assert.equal(context.propNames.includes('oakId'), false);
    assert.ok(completions.items.some((item) => item.label === 'show'));
    assert.equal(
        completions.items.some((item) => item.label === 'oakPath'),
        false
    );
});

test('does not expose legacy Oak metadata props without a component kind', () => {
    const document = createDocument('<legacy-card ');
    const position = new Position(0, '<legacy-card '.length);
    const context = __test.getPropCompletionContext(
        createMetadataStore([
            {
                tagName: 'legacy-card',
                props: [],
            },
        ]),
        document,
        position
    );

    assert.deepEqual(context.propNames, []);
});

test('keeps Oak component tag hover but omits the legacy metadata prop table', () => {
    const document = createDocument('<general-userInfo changeMobileUrl="/user/mobile" />');
    const position = new Position(0, '<general-user'.length);
    const hover = __test.provideHover(
        createMetadataStore([
            {
                tagName: 'general-userInfo',
                componentKind: 'oak',
                sourcePath: 'src/components/user/info/index.ts',
                props: [
                    {
                        name: 'changeMobileUrl',
                        kebabName: 'change-mobile-url',
                        type: 'string',
                    },
                ],
            },
        ]),
        document,
        position
    );

    assert.match(hover.contents.value, /general-userInfo/);
    assert.match(hover.contents.value, /Kind: `OakComponent`/);
    assert.match(hover.contents.value, /No declared props/);
    assert.doesNotMatch(hover.contents.value, /changeMobileUrl/);
    assert.doesNotMatch(hover.contents.value, /\| Prop \| Type \|/);
    assert.equal(hover.range.start.character, 1);
});

test('restores Oak component metadata completions in TypeScript fallback mode', () => {
    const document = createDocument('<general-userInfo ');
    const position = new Position(0, '<general-userInfo '.length);
    const metadataStore = createMetadataStore([
        {
            tagName: 'general-userInfo',
            componentKind: 'oak',
            sourcePath: 'src/components/user/info/index.ts',
            props: [
                {
                    name: 'changeMobileUrl',
                    type: 'string',
                },
            ],
        },
    ], {
        useOakComponentMetadata: true,
    });
    const completions = __test.provideCompletionItems(
        metadataStore,
        document,
        position
    );

    assert.ok(completions.items.some((item) => item.label === 'changeMobileUrl'));
    assert.ok(completions.items.some((item) => item.label === 'oakPath'));
});

test('restores Oak component metadata tag hover in TypeScript fallback mode', () => {
    const document = createDocument('<general-userInfo changeMobileUrl="/user/mobile" />');
    const position = new Position(0, '<general-user'.length);
    const hover = __test.provideHover(
        createMetadataStore([
            {
                tagName: 'general-userInfo',
                componentKind: 'oak',
                sourcePath: 'src/components/user/info/index.ts',
                props: [
                    {
                        name: 'changeMobileUrl',
                        type: 'string',
                    },
                ],
            },
        ], {
            useOakComponentMetadata: true,
        }),
        document,
        position
    );

    assert.match(hover.contents.value, /changeMobileUrl/u);
    assert.match(hover.contents.value, /oakPath/u);
    assert.match(hover.contents.value, /\| Prop \| Type \|/u);
    assert.doesNotMatch(hover.contents.value, /No declared props/u);
});

test('labels native component hover without Oak runtime props', () => {
    const document = createDocument('<l-popup show="{{visible}}" />');
    const position = new Position(0, '<l-pop'.length);
    const hover = __test.provideHover(
        createMetadataStore([
            {
                tagName: 'l-popup',
                componentKind: 'native',
                sourcePath: 'miniprogram_npm/lin-ui/popup/index.js',
                props: [
                    {
                        name: 'show',
                        type: 'boolean',
                    },
                ],
            },
        ]),
        document,
        position
    );

    assert.match(hover.contents.value, /Kind: `WeChat Component`/);
    assert.match(hover.contents.value, /`show`/);
    assert.doesNotMatch(hover.contents.value, /oakPath/);
    assert.doesNotMatch(hover.contents.value, /oakId/);
});

test('can disable component props hover on the component tag name', () => {
    const originalGetConfiguration = vscodeStub.workspace.getConfiguration;
    vscodeStub.workspace.getConfiguration = () => ({
        get(name, defaultValue) {
            return name === 'hoverComponentTags' ? false : defaultValue;
        },
    });

    try {
        const document = createDocument('<general-userInfo changeMobileUrl="/user/mobile" />');
        const position = new Position(0, '<general-user'.length);
        const hover = __test.provideHover(
            createMetadataStore([
                {
                    tagName: 'general-userInfo',
                    sourcePath: 'src/components/user/info/index.ts',
                    props: [
                        {
                            name: 'changeMobileUrl',
                            kebabName: 'change-mobile-url',
                            type: 'string',
                        },
                    ],
                },
            ]),
            document,
            position
        );

        assert.equal(hover, undefined);
    } finally {
        vscodeStub.workspace.getConfiguration = originalGetConfiguration;
    }
});

test('provides prop hover on component attributes', () => {
    const document = createDocument('<general-userInfo changeMobileUrl="/user/mobile" />');
    const position = new Position(0, '<general-userInfo changeMobile'.length);
    const hover = __test.provideHover(
        createMetadataStore([
            {
                tagName: 'general-userInfo',
                componentKind: 'native',
                sourcePath: 'src/components/user/info/index.ts',
                props: [
                    {
                        name: 'changeMobileUrl',
                        kebabName: 'change-mobile-url',
                        type: 'string',
                    },
                ],
            },
        ]),
        document,
        position
    );

    assert.match(hover.contents.value, /general-userInfo\.changeMobileUrl/);
    assert.match(hover.contents.value, /\| Type \| `string` \|/);
    assert.equal(hover.range.start.character, '<general-userInfo '.length);
});

test('provides prop completions when xml files are opened as html', () => {
    const document = createDocument('<general-userInfo ', {
        languageId: 'html',
    });
    const position = new Position(0, '<general-userInfo '.length);
    const completions = __test.provideCompletionItems(
        createMetadataStore([
            {
                tagName: 'general-userInfo',
                componentKind: 'native',
                componentPath: 'src/components/user/info/index',
                props: [
                    {
                        name: 'changeMobileUrl',
                        kebabName: 'change-mobile-url',
                        type: 'string',
                    },
                ],
            },
        ]),
        document,
        position
    );

    const labels = completions.items.map((item) => item.label);
    assert.ok(labels.includes('changeMobileUrl'));
    assert.equal(labels.includes('oakPath'), false);
    assert.equal(labels.includes('oakId'), false);
});

test('retains Oak runtime prop hover as a non-metadata builtin fallback', () => {
    const document = createDocument('<general-userInfo oakPath="{{oakFullpath}}" />');
    const position = new Position(0, '<general-userInfo oakPa'.length);
    const hover = __test.provideHover(
        createMetadataStore([
            {
                tagName: 'general-userInfo',
                componentKind: 'oak',
                sourcePath: 'src/components/user/info/index.ts',
                props: [],
            },
        ]),
        document,
        position
    );

    assert.match(hover.contents.value, /general-userInfo\.oakPath/);
    assert.match(hover.contents.value, /Oak runtime/);
});

test('provides class definition and hover from effective imported LESS', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oak-mp-xml-style-nav-'));
    const componentDir = path.join(root, 'src', 'components', 'demo');
    const xmlPath = path.join(componentDir, 'index.xml');
    const lessPath = path.join(componentDir, 'index.less');
    const importedPath = path.join(componentDir, 'shared.less');
    fs.mkdirSync(componentDir, { recursive: true });
    fs.writeFileSync(lessPath, '@import "./shared.less";\n', 'utf8');
    fs.writeFileSync(importedPath, [
        '.importedClass { color: green; }',
        '.importedClass { color: purple; }',
        '',
    ].join('\n'), 'utf8');

    try {
        const source = '<view class="importedClass" />';
        const document = createDocument(source, {
            fsPath: xmlPath,
        });
        const position = new Position(0, source.indexOf('importedClass') + 2);
        const store = createLinkedMetadataStore();
        const definition = __test.provideDefinition(store, document, position);
        const hover = __test.provideHover(store, document, position);

        assert.equal(Array.isArray(definition), true);
        assert.equal(definition.length, 2);
        assert.equal(definition[0].uri.fsPath, importedPath.replace(/\\/gu, '/'));
        assert.equal(definition[0].range.line, 0);
        assert.equal(definition[1].range.line, 1);
        assert.match(hover.contents.value, /\.importedClass/u);
        assert.match(hover.contents.value, /color: green;/u);
        assert.doesNotMatch(hover.contents.value, /color: purple;/u);
        assert.doesNotMatch(hover.contents.value, /shared\.less:1/u);
        assert.equal(hover.range.start.character, source.indexOf('importedClass'));
    } finally {
        fs.rmSync(root, { force: true, recursive: true });
    }
});

test('keeps declared prop completions even when the prop already exists in the tag', () => {
    const document = createDocument('<general-userInfo changeMobileUrl="/user/mobile" ');
    const position = new Position(0, '<general-userInfo changeMobileUrl="/user/mobile" '.length);
    const completions = __test.provideCompletionItems(
        createMetadataStore([
            {
                tagName: 'general-userInfo',
                componentKind: 'native',
                componentPath: 'src/components/user/info/index',
                props: [
                    {
                        name: 'changeMobileUrl',
                        kebabName: 'change-mobile-url',
                        type: 'string',
                    },
                ],
            },
        ]),
        document,
        position
    );

    const labels = completions.items.map((item) => item.label);
    assert.ok(labels.includes('changeMobileUrl'));
    assert.equal(labels.includes('oakPath'), false);
});

test('finds multi-line open component tag at attribute completion position', () => {
    const document = createDocument([
        '<view>',
        '  <number-selector',
        '    room-cnt="{{roomCnt}}"',
        '    ',
    ].join('\n'));
    const tag = __test.getOpenTagRangeAt(document, new Position(3, 4));

    assert.equal(tag.tagName, 'number-selector');
    assert.equal(tag.openTagText.includes('room-cnt="{{roomCnt}}"'), true);
});

test('finds closing component tag for definition lookup', () => {
    const document = createDocument('<number-selector></number-selector>');
    const position = new Position(0, '<number-selector></number'.length);
    const tag = __test.getOpenTagRangeAt(document, position, {
        allowClosingTag: true,
    });

    assert.equal(tag.tagName, 'number-selector');
    assert.equal(tag.tagNameRange.start.character, 19);
    assert.equal(tag.tagNameRange.end.character, 34);
});

test('provides definition from WXML event binding to sibling index.ts method', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oak-mp-xml-def-'));
    const componentDir = path.join(root, 'src', 'components', 'demo');
    const xmlPath = path.join(componentDir, 'index.xml');
    const scriptPath = path.join(componentDir, 'index.ts');
    fs.mkdirSync(componentDir, {
        recursive: true,
    });
    fs.writeFileSync(scriptPath, `
export default OakComponent({
    methods: {
        onTap() {},
    },
});
`, 'utf8');

    try {
        const document = createDocument('<view bindtap="onTap">tap</view>', {
            fsPath: xmlPath,
        });
        const definition = __test.provideDefinition(
            createMetadataStore([]),
            document,
            new Position(0, '<view bindtap="on'.length)
        );

        assert.equal(definition.uri.fsPath, scriptPath);
        assert.equal(definition.range.start.line, 3);
    } finally {
        fs.rmSync(root, {
            force: true,
            recursive: true,
        });
    }
});

test('provides method completions inside WXML event attribute values from sibling index.ts', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oak-mp-xml-event-completion-'));
    const componentDir = path.join(root, 'src', 'components', 'demo');
    const xmlPath = path.join(componentDir, 'index.xml');
    const scriptPath = path.join(componentDir, 'index.ts');
    fs.mkdirSync(componentDir, {
        recursive: true,
    });
    fs.writeFileSync(scriptPath, `
export default OakComponent({
    formData() {
        return {
            summary: 'done',
        };
    },
    methods: {
        onConfirm() {},
        onCancel() {},
    },
});
`, 'utf8');

    try {
        const document = createDocument('<view bindtap="on">tap</view>', {
            fsPath: xmlPath,
        });
        const completions = __test.provideCompletionItems(
            createLinkedMetadataStore(),
            document,
            new Position(0, '<view bindtap="on'.length)
        );
        const labels = completions.items.map((item) => item.label);

        assert.ok(labels.includes('onConfirm'));
        assert.ok(labels.includes('onCancel'));
        assert.equal(labels.includes('summary'), false);
        const onConfirm = completions.items.find((item) => item.label === 'onConfirm');
        assert.equal(onConfirm.range.start.character, '<view bindtap="'.length);
        assert.equal(onConfirm.range.end.character, '<view bindtap="on'.length);
    } finally {
        fs.rmSync(root, {
            force: true,
            recursive: true,
        });
    }
});

test('provides declared OakComponent data completions inside WXML text mustache expressions', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oak-mp-xml-text-completion-'));
    const componentDir = path.join(root, 'src', 'components', 'demo');
    const xmlPath = path.join(componentDir, 'index.xml');
    const scriptPath = path.join(componentDir, 'index.ts');
    fs.mkdirSync(componentDir, {
        recursive: true,
    });
    fs.writeFileSync(scriptPath, `
export default OakComponent({
    properties: {
        tripDemandId: '',
    },
    data: {
        visible: true,
    },
    formData() {
        return {
            summary: 'done',
        };
    },
    methods: {
        onConfirm() {},
    },
});
`, 'utf8');

    try {
        const source = '<view>{{sum}}</view>';
        const document = createDocument(source, {
            fsPath: xmlPath,
        });
        const completions = __test.provideCompletionItems(
            createLinkedMetadataStore(),
            document,
            new Position(0, source.indexOf('sum') + 'sum'.length)
        );
        const labels = completions.items.map((item) => item.label);

        assert.equal(labels.includes('summary'), false);
        assert.ok(labels.includes('visible'));
        assert.ok(labels.includes('tripDemandId'));
        assert.ok(labels.includes('onConfirm'));
        assert.equal(
            completions.items.find((item) => item.label === 'onConfirm').kind,
            vscodeStub.CompletionItemKind.Method
        );
        const visible = completions.items.find((item) => item.label === 'visible');
        assert.equal(visible.range.start.character, source.indexOf('sum'));
        assert.equal(visible.range.end.character, source.indexOf('sum') + 'sum'.length);
    } finally {
        fs.rmSync(root, {
            force: true,
            recursive: true,
        });
    }
});

test('provides OakComponent data completions inside attribute mustache expressions', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oak-mp-xml-attr-completion-'));
    const componentDir = path.join(root, 'src', 'components', 'demo');
    const xmlPath = path.join(componentDir, 'index.xml');
    const scriptPath = path.join(componentDir, 'index.ts');
    fs.mkdirSync(componentDir, {
        recursive: true,
    });
    fs.writeFileSync(scriptPath, `
export default OakComponent({
    properties: {
        tripDemandId: '',
    },
    data: {
        visible: true,
    },
});
`, 'utf8');

    try {
        const source = '<custom-panel title="{{tri}}" />';
        const document = createDocument(source, {
            fsPath: xmlPath,
        });
        const completions = __test.provideCompletionItems(
            createLinkedMetadataStore(),
            document,
            new Position(0, source.indexOf('tri') + 'tri'.length)
        );
        const labels = completions.items.map((item) => item.label);

        assert.ok(labels.includes('tripDemandId'));
        assert.ok(labels.includes('visible'));
        const tripDemandId = completions.items.find((item) => item.label === 'tripDemandId');
        assert.equal(tripDemandId.range.start.character, source.indexOf('tri'));
        assert.equal(tripDemandId.range.end.character, source.indexOf('tri') + 'tri'.length);
    } finally {
        fs.rmSync(root, {
            force: true,
            recursive: true,
        });
    }
});

test('finds nearest project metadata from a parent workspace', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oak-mp-xml-'));
    const projectRoot = path.join(root, 'TripSlayer');
    const xmlPath = path.join(projectRoot, 'src', 'pages', 'home', 'index.xml');
    const metadataPath = path.join(
        projectRoot,
        'node_modules',
        '.cache',
        'oak-cli-wechat-mp-props',
        'wechat-mp-component-props.json'
    );

    fs.mkdirSync(path.dirname(xmlPath), {
        recursive: true,
    });
    fs.mkdirSync(path.dirname(metadataPath), {
        recursive: true,
    });
    fs.writeFileSync(metadataPath, '{"components":[]}', 'utf8');

    try {
        assert.equal(
            __test.findNearestDefaultMetadataPath(xmlPath, {
                uri: {
                    fsPath: root,
                },
            }),
            metadataPath
        );
    } finally {
        fs.rmSync(root, {
            force: true,
            recursive: true,
        });
    }
});

test('uses the nearest package as the XML TypeScript project root', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oak-template-project-root-'));
    const projectRoot = path.join(root, 'TripSlayer');
    const templatePath = path.join(
        projectRoot,
        'src',
        'pages',
        'frontend',
        'user',
        'info',
        'index.xml'
    );
    try {
        fs.mkdirSync(path.dirname(templatePath), { recursive: true });
        fs.writeFileSync(path.join(projectRoot, 'package.json'), '{}\n', 'utf8');
        fs.writeFileSync(templatePath, '<view />\n', 'utf8');
        assert.equal(
            __test.resolveTemplateProjectRootPath(templatePath, root),
            projectRoot
        );
    } finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
});

test('keeps metadata resolution independent for multiple Oak projects in one workspace', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oak-mp-multi-project-'));
    const projectPaths = ['TripSlayer', 'AnotherOakApp'].map((projectName) => {
        const projectRoot = path.join(root, projectName);
        const xmlPath = path.join(projectRoot, 'src', 'pages', 'home', 'index.xml');
        const metadataPath = path.join(
            projectRoot,
            'node_modules',
            '.cache',
            'oak-cli-wechat-mp-props',
            'wechat-mp-component-props.json'
        );
        fs.mkdirSync(path.dirname(xmlPath), { recursive: true });
        fs.mkdirSync(path.dirname(metadataPath), { recursive: true });
        fs.writeFileSync(metadataPath, JSON.stringify({
            components: [{
                tagName: projectName === 'TripSlayer' ? 'trip-card' : 'another-card',
            }],
        }), 'utf8');
        return { metadataPath, xmlPath };
    });

    try {
        projectPaths.forEach(({ metadataPath, xmlPath }) => {
            assert.equal(
                __test.findNearestDefaultMetadataPath(xmlPath, {
                    uri: { fsPath: root },
                }),
                metadataPath
            );
        });
    } finally {
        fs.rmSync(root, {
            force: true,
            recursive: true,
        });
    }
});

test('provides builtin WXML directive completions on builtin tags', () => {
    const document = createDocument('<block wx:el');
    const position = new Position(0, '<block wx:el'.length);
    const completions = __test.provideCompletionItems(
        createMetadataStore([]),
        document,
        position
    );

    const labels = completions.items.map((item) => item.label);
    assert.ok(labels.includes('wx:else'));
    assert.ok(labels.includes('wx:elif'));
    assert.ok(labels.includes('wx:for'));
});

test('provides builtin tag completions', () => {
    const document = createDocument('<te');
    const position = new Position(0, '<te'.length);
    const completions = __test.provideCompletionItems(
        createMetadataStore([]),
        document,
        position
    );

    const labels = completions.items.map((item) => item.label);
    assert.ok(labels.includes('template'));
    assert.ok(labels.includes('block'));
});

test('diagnoses wx:else without a previous sibling conditional', () => {
    const document = createDocument('<view wx:else>fallback</view>');
    const analysis = __test.analyzeDocument(document);

    assert.ok(
        analysis.diagnostics.some((diagnostic) => diagnostic.message.includes('`wx:else` must directly follow'))
    );
});

test('diagnostics failures publish a visible fallback without escaping activation flow', () => {
    const document = createDocument('<view />');
    const messages = [];
    const published = [];
    const metadataStore = {
        output: {
            appendLine(message) {
                messages.push(message);
            },
        },
        getAnalysis() {
            throw new Error('diagnostic boom');
        },
    };
    const diagnosticsCollection = {
        set(uri, diagnostics) {
            published.push({
                uri,
                diagnostics,
            });
        },
        delete() {
            assert.fail('existing diagnostics should not be deleted when analysis throws');
        },
    };

    assert.doesNotThrow(() => {
        __test.safeUpdateDiagnostics(metadataStore, diagnosticsCollection, document);
    });
    assert.equal(published[0].uri, document.uri);
    assert.equal(published[0].diagnostics.length, 1);
    assert.equal(published[0].diagnostics[0].severity, vscodeStub.DiagnosticSeverity.Error);
    assert.equal(published[0].diagnostics[0].code, 'oak-wxml-analysis-failed');
    assert.equal(published[0].diagnostics[0].source, 'oak-assistant');
    assert.match(
        published[0].diagnostics[0].message,
        /Oak WXML analysis failed: diagnostic boom/u
    );
    assert.ok(messages.some((message) => (
        message.includes('[error] update diagnostics') &&
        message.includes('diagnostic boom')
    )));
});

test('diagnoses wx:elif without a previous sibling conditional', () => {
    const document = createDocument('<view wx:elif="{{ok}}">value</view>');
    const analysis = __test.analyzeDocument(document);

    assert.ok(
        analysis.diagnostics.some((diagnostic) => diagnostic.message.includes('`wx:elif` must directly follow'))
    );
});

test('diagnoses wx:for helpers without wx:for', () => {
    const document = createDocument('<view wx:key="id"></view>');
    const analysis = __test.analyzeDocument(document);

    assert.ok(
        analysis.diagnostics.some((diagnostic) => diagnostic.message.includes('`wx:key` should only be used together with `wx:for`'))
    );
});

test('suggests wx:key when wx:for is present', () => {
    const document = createDocument('<view wx:for="{{list}}"></view>');
    const analysis = __test.analyzeDocument(document);

    assert.ok(
        analysis.diagnostics.some((diagnostic) => diagnostic.message.includes('`wx:for` is missing `wx:key`'))
    );
});

test('diagnoses import without src', () => {
    const document = createDocument('<import />');
    const analysis = __test.analyzeDocument(document);

    assert.ok(
        analysis.diagnostics.some((diagnostic) => diagnostic.message.includes('`<import>` requires a `src` attribute'))
    );
});

test('produces semantic tokens for wx directives and event bindings', () => {
    const document = createDocument('<view wx:if="{{ok}}" bindtap="handleTap"></view>');
    const analysis = __test.analyzeDocument(document);

    assert.ok(
        analysis.semanticTokens.some((token) => token.tokenType === 'keyword')
    );
    assert.ok(
        analysis.semanticTokens.some((token) => token.tokenType === 'function')
    );
});

test('provides the complete native component catalog and image attributes', () => {
    const tagDocument = createDocument('<chan');
    const tagCompletions = __test.provideCompletionItems(
        createMetadataStore([]),
        tagDocument,
        new Position(0, '<chan'.length)
    );
    const tagNames = tagCompletions.items.map((item) => item.label);
    assert.ok(tagNames.includes('channel-live'));
    assert.ok(tagNames.includes('channel-video'));
    assert.ok(tagNames.includes('keyboard-accessory'));
    assert.ok(tagNames.includes('live-player'));

    const attributeDocument = createDocument('<image sr />');
    const attributeCompletions = __test.provideCompletionItems(
        createMetadataStore([]),
        attributeDocument,
        new Position(0, '<image sr'.length)
    );
    const attributeNames = attributeCompletions.items.map((item) => item.label);
    assert.ok(attributeNames.includes('src'));
    assert.ok(attributeNames.includes('mode'));
    assert.ok(attributeNames.includes('bindload'));
    assert.equal(attributeNames.includes('oakPath'), false);
});

test('provides native component and attribute hover with official documentation', () => {
    const source = '<image src="./photo.png" />';
    const document = createDocument(source);
    const store = createMetadataStore([]);
    const tagHover = __test.provideHover(store, document, new Position(0, 2));
    const propHover = __test.provideHover(
        store,
        document,
        new Position(0, source.indexOf('src') + 1)
    );

    assert.match(tagHover.contents.value, /WeChat native component/u);
    assert.match(tagHover.contents.value, /WeChat documentation/u);
    assert.match(tagHover.contents.value, /`src`/u);
    assert.match(propHover.contents.value, /image\.src/u);
    assert.match(propHover.contents.value, /Attribute `src`/u);
});

test('diagnoses attributes unsupported by native WeChat components', () => {
    const document = createDocument('<image not-a-real-attribute="x" />');
    const analysis = __test.analyzeDocument(document);

    assert.ok(analysis.diagnostics.some((diagnostic) => (
        diagnostic.code === 'oak-mp-xml-unknown-native-attribute' &&
        diagnostic.message.includes('not-a-real-attribute')
    )));
});

test('completes documented native attribute enum values', () => {
    const source = '<button type="pr" />';
    const document = createDocument(source);
    const completions = __test.provideCompletionItems(
        createMetadataStore([]),
        document,
        new Position(0, source.indexOf('pr') + 2)
    );

    assert.ok(completions.items.some((item) => item.label === 'primary'));
    assert.ok(completions.items.some((item) => item.label === 'default'));
    assert.ok(completions.items.some((item) => item.label === 'warn'));
});

test('jumps to existing relative attribute files and diagnoses missing targets', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oak-mp-xml-resource-'));
    const pageDir = path.join(root, 'src', 'pages', 'demo');
    const xmlPath = path.join(pageDir, 'index.xml');
    const imagePath = path.join(pageDir, 'assets', 'photo.png');
    fs.mkdirSync(path.dirname(imagePath), { recursive: true });
    fs.writeFileSync(imagePath, 'png');

    try {
        const existingSource = '<image src="./assets/photo.png?size=2#preview" />';
        const existingDocument = createDocument(existingSource, { fsPath: xmlPath });
        const store = createLinkedMetadataStore();
        const position = new Position(
            0,
            existingSource.indexOf('./assets/photo.png') + 3
        );
        const definition = __test.provideDefinition(store, existingDocument, position);
        const hover = __test.provideHover(store, existingDocument, position);

        assert.equal(
            definition.uri.fsPath.replace(/\\/gu, '/'),
            imagePath.replace(/\\/gu, '/')
        );
        assert.match(hover.contents.value, /Relative resource/u);
        assert.match(hover.contents.value, /photo\.png/u);

        const missingDocument = createDocument(
            '<image src="../missing.png" />',
            { fsPath: xmlPath }
        );
        const missingAnalysis = __test.analyzeDocument(missingDocument);
        assert.ok(missingAnalysis.diagnostics.some((diagnostic) => (
            diagnostic.code === 'oak-mp-xml-resource-not-found'
        )));
    } finally {
        fs.rmSync(root, { force: true, recursive: true });
    }
});

test('creates solid-link decoration ranges only for declared LESS classes', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oak-mp-xml-style-link-'));
    const pageDir = path.join(root, 'src', 'pages', 'demo');
    const xmlPath = path.join(pageDir, 'index.xml');
    fs.mkdirSync(pageDir, { recursive: true });
    fs.writeFileSync(
        path.join(pageDir, 'index.less'),
        '.declaredClass { color: green; }\n',
        'utf8'
    );

    try {
        const source = '<view class="declaredClass missingClass" />';
        const document = createDocument(source, { fsPath: xmlPath });
        const ranges = __test.createStyleLinkRanges(
            createLinkedMetadataStore(),
            document
        );
        assert.equal(ranges.length, 1);
        assert.equal(
            ranges[0].start.character,
            source.indexOf('declaredClass')
        );
    } finally {
        fs.rmSync(root, { force: true, recursive: true });
    }
});

test('keeps the theme syntax color for declared LESS class links', () => {
    const options = __test.createStyleLinkDecorationOptions({
        DecorationRangeBehavior: {
            ClosedClosed: 1,
        },
    });

    assert.equal(options.textDecoration, 'underline solid');
    assert.equal(Object.hasOwn(options, 'color'), false);
});

test('collects standalone i18n calls for the shared link decoration path', () => {
    const source = "{{t('title')}} {{helper.t('ignored')}} t('other')";
    const document = createDocument(source);
    const ranges = __test.collectI18nCallRanges(vscodeStub, document);

    assert.equal(ranges.length, 2);
    assert.equal(ranges[0].start.character, source.indexOf('title'));
    assert.equal(
        ranges[1].start.character,
        source.indexOf('other')
    );
    assert.equal(
        __test.createStyleLinkDecorationOptions(vscodeStub).textDecoration,
        'underline solid'
    );
});

test('collects only this.t calls from OakComponent index files', () => {
    const source = [
        'export default OakComponent({',
        '    methods: {',
        "        run() { this.t('title'); helper.t('ignored'); },",
        '    },',
        '});',
    ].join('\n');
    const document = createDocument(source, {
        fsPath: path.join(process.cwd(), 'src', 'components', 'probe', 'index.ts'),
        languageId: 'typescript',
    });
    const ranges = __test.collectI18nCallRanges(vscodeStub, document);

    assert.equal(ranges.length, 1);
    assert.equal(
        source.slice(
            document.offsetAt(ranges[0].start),
            document.offsetAt(ranges[0].end)
        ),
        'title'
    );
    assert.equal(document.offsetAt(ranges[0].start), source.indexOf('title'));
});

test('resolves one i18n definition request per unique key', async () => {
    const source = "{{t('title')}} {{t('title')}} {{t('other')}}";
    const document = createDocument(source);
    const requestedOffsets = [];
    const api = {
        ...vscodeStub,
        commands: {
            executeCommand(_command, _uri, position) {
                requestedOffsets.push(document.offsetAt(position));
                return Promise.resolve([{
                    range: new Range(0, 0, 0, 5),
                    uri: {
                        fsPath: path.join(process.cwd(), 'locales', 'en_US.json'),
                        scheme: 'file',
                    },
                }]);
            },
        },
    };

    const ranges = await __test.createI18nLinkRanges(api, document);

    assert.equal(ranges.length, 3);
    assert.equal(requestedOffsets.length, 2);
    assert.deepEqual(
        ranges.map((range) => document.getText(range)),
        ['title', 'title', 'other']
    );
});

test('skips TypeScript completion only when metadata fully owns the context', () => {
    const metadataStore = createMetadataStore([{
        tagName: 'oak-card',
        componentKind: 'oak',
        props: [{ name: 'currentStep', type: "'choose' | 'order'" }],
    }]);
    const tagDocument = createDocument('<oa');
    const nativeValueDocument = createDocument('<image mode="asp" />');
    const oakPropDocument = createDocument('<oak-card currentStep="o" />');

    assert.equal(__test.isMetadataOnlyCompletionContext(
        metadataStore,
        tagDocument,
        tagDocument.positionAt('<oa'.length)
    ), true);
    assert.equal(__test.isMetadataOnlyCompletionContext(
        metadataStore,
        nativeValueDocument,
        nativeValueDocument.positionAt('<image mode="asp'.length)
    ), true);
    assert.equal(__test.isMetadataOnlyCompletionContext(
        metadataStore,
        oakPropDocument,
        oakPropDocument.positionAt('<oak-card currentStep="o'.length)
    ), false);
});

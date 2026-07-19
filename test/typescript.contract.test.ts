import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import test from 'node:test';
import * as ts from 'typescript';
import runtime from './oak-cli-runtime';

function createVirtual(source, options: any = {}) {
    const templateFileName = path.join(
        process.cwd(),
        'src',
        'pages',
        'example',
        'index.xml'
    );
    return runtime.createOakVirtualTsx({
        components: options.components,
        projectRootPath: process.cwd(),
        scriptFileName: templateFileName.replace(/\.xml$/u, '.ts'),
        source,
        templateFileName,
        templateSymbols: options.templateSymbols,
    });
}

test('source map converts equal and transformed ranges in both directions', () => {
    const sourceMap = new runtime.OakSourceMap([
        {
            generatedLength: 5,
            generatedStart: 10,
            sourceLength: 5,
            sourceStart: 20,
        },
        {
            generatedLength: 8,
            generatedStart: 30,
            sourceLength: 4,
            sourceStart: 50,
        },
    ]);
    assert.equal(sourceMap.toGeneratedOffset(22), 12);
    assert.equal(sourceMap.toSourceOffset(12), 22);
    assert.deepEqual(sourceMap.toSourceRange(31, 4), {
        start: 51,
        end: 53,
    });
});

test('virtual TSX preserves nested and default wx:for lexical scopes', () => {
    const source = [
        '<view wx:for="{{hotels}}">',
        '  <view wx:for="{{item.rooms}}" wx:for-item="room" wx:for-index="roomIndex" wx:key="name">',
        '    {{room.imageUrl}} {{roomIndex}} {{index}}',
        '  </view>',
        '</view>',
    ].join('\n');
    const virtual = createVirtual(source);
    assert.match(virtual.code, /__oakFor\(ctx\.hotels, \(item, index\) => \{/u);
    assert.match(virtual.code, /__oakFor\(item\.rooms, \(room, roomIndex\) => \{/u);
    assert.match(virtual.code, /void \(room\.imageUrl\);/u);
    assert.match(virtual.code, /void \(room\.name\);/u);
    assert.match(virtual.code, /void \(roomIndex\);/u);
    assert.match(virtual.code, /void \(index\);/u);
});

test('virtual TSX prefixes component context roots and preserves WXS and globals', () => {
    const source = [
        '<wxs module="money" src="./money.wxs" />',
        '<view>{{title}} {{t(\'name\')}} {{Math.max(count, money.round(total))}}</view>',
    ].join('\n');
    const virtual = createVirtual(source);
    assert.match(virtual.code, /void \(ctx\.title\);/u);
    assert.match(virtual.code, /void \(ctx\.t\('name'\)\);/u);
    assert.match(
        virtual.code,
        /void \(Math\.max\(ctx\.count, money\.round\(ctx\.total\)\)\);/u
    );
    assert.doesNotMatch(virtual.code, /ctx\.(?:Math|money)(?:\W|$)/u);
});

test('virtual TSX emits valid string expressions for multiple Mustaches in one attribute', () => {
    const source = '<l-list right-desc="{{currencySymbol}} {{priceStr}}" />';
    const virtual = createVirtual(source, {
        components: [{
            componentKind: 'oak',
            sourcePath: path.join(process.cwd(), 'src', 'components', 'list', 'index.ts'),
            tagName: 'l-list',
        }],
    });
    assert.match(
        virtual.code,
        /rightDesc=\{String\(ctx\.currencySymbol\) \+ " " \+ String\(ctx\.priceStr\)\}/u
    );
    const sourceFile = ts.createSourceFile(
        virtual.fileName,
        virtual.code,
        ts.ScriptTarget.Latest,
        true,
        ts.ScriptKind.TSX
    );
    assert.deepEqual(
        (sourceFile as ts.SourceFile & {
            parseDiagnostics?: readonly ts.Diagnostic[];
        }).parseDiagnostics || [],
        []
    );
    for (const name of ['currencySymbol', 'priceStr']) {
        const sourceOffset = source.indexOf(name);
        const generatedOffset = virtual.sourceMap.toGeneratedOffset(sourceOffset);
        assert.equal(
            virtual.code.slice(generatedOffset, generatedOffset + name.length),
            name
        );
    }
});

test('virtual TSX delegates Oak context typing to the TypeScript integration', () => {
    const virtual = createVirtual([
        '<view wx:if="{{oakLoading || oakExecuting}}" bindtap="refresh">',
        '  {{oakPagination.currentPage}}',
        '</view>',
    ].join('\n'));
    assert.equal(virtual.contextTypeName, 'OakTemplateContext');
    assert.equal(virtual.sourceContextTypeName, 'OakTemplateSourceContext');
    assert.match(virtual.code, /type OakTemplateContext = OakTemplateSourceContext;/u);
    assert.doesNotMatch(virtual.code, /OakTemplateRuntimeContext/u);
    assert.doesNotMatch(virtual.code, /__OakContext|__OakPluginContext/u);
    assert.match(virtual.code, /if \(ctx\.oakLoading \|\| ctx\.oakExecuting\) \{/u);
    assert.match(virtual.code, /void \(ctx\.refresh\);/u);
    assert.match(virtual.code, /void \(ctx\.oakPagination\.currentPage\);/u);
});

test('virtual TSX emits used Oak and native component prop surfaces only', () => {
    const source = [
        '<order-pay account-id="{{accountId}}" autoStartPay="true" />',
        '<l-popup show="{{visible}}" />',
    ].join('\n');
    const virtual = createVirtual(source, {
        components: [
            {
                tagName: 'order-pay',
                componentKind: 'oak',
                sourcePath: path.join(process.cwd(), 'src', 'components', 'orderPay', 'index.ts'),
                props: [
                    { name: 'accountId', kebabName: 'account-id', type: 'string' },
                    { name: 'autoStartPay', type: 'boolean' },
                ],
            },
            {
                tagName: 'l-popup',
                componentKind: 'native',
                sourcePath: path.join(process.cwd(), 'miniprogram_npm', 'popup', 'index.js'),
                props: [{ name: 'show', type: 'boolean' }],
            },
            {
                tagName: 'unused-component',
                componentKind: 'oak',
                sourcePath: path.join(process.cwd(), 'src', 'components', 'unused', 'index.ts'),
            },
        ],
    });
    assert.match(virtual.code, /declare const OrderPay:/u);
    assert.match(virtual.code, /declare const LPopup:/u);
    assert.match(virtual.code, /typeof import\("\.\.\/\.\.\/components\/orderPay\/index"\)\.default/u);
    assert.match(virtual.code, /props: \{ show\?: boolean \}/u);
    assert.match(virtual.code, /accountId=\{ctx\.accountId\}/u);
    assert.match(
        virtual.code,
        /autoStartPay=\{OakTemplateStaticValue\(OrderPay, "autoStartPay", "true"\)\}/u
    );
    const staticValueSourceOffset = source.indexOf('true');
    const staticValueGeneratedOffset = virtual.sourceMap.toGeneratedOffset(
        staticValueSourceOffset
    );
    assert.notEqual(staticValueGeneratedOffset, undefined);
    assert.equal(
        virtual.code.slice(staticValueGeneratedOffset, staticValueGeneratedOffset + 5),
        'true"'
    );
    assert.equal(
        virtual.sourceMap.toGeneratedOffset(staticValueSourceOffset + 4),
        staticValueGeneratedOffset + 4
    );
    assert.doesNotMatch(virtual.code, /components\/unused/u);
    assert.doesNotMatch(virtual.code, /OakTemplateComponent\d+/u);
});

test('virtual TSX normalizes component tag keys into readable unique identifiers', () => {
    const source = [
        '<option-baseRoom-detail />',
        '<foo-bar />',
        '<foo_bar />',
    ].join('\n');
    const virtual = createVirtual(source, {
        components: [
            { tagName: 'option-baseRoom-detail', componentKind: 'native' },
            { tagName: 'foo-bar', componentKind: 'native' },
            { tagName: 'foo_bar', componentKind: 'native' },
        ],
    });
    assert.match(virtual.code, /declare const OptionBaseRoomDetail:/u);
    assert.match(virtual.code, /declare const FooBar:/u);
    assert.match(virtual.code, /declare const FooBar2:/u);
    assert.match(virtual.code, /<OptionBaseRoomDetail/u);
    assert.match(virtual.code, /<FooBar \/>/u);
    assert.match(virtual.code, /<FooBar2 \/>/u);
});

test('virtual TSX maps expression identifiers back to exact WXML offsets', () => {
    const source = '<view>{{hotel.name}}</view>';
    const virtual = createVirtual(source);
    const sourceOffset = source.indexOf('name');
    const generatedOffset = virtual.sourceMap.toGeneratedOffset(sourceOffset);
    assert.notEqual(generatedOffset, undefined);
    assert.equal(virtual.code.slice(generatedOffset, generatedOffset + 4), 'name');
    assert.equal(virtual.sourceMap.toSourceOffset(generatedOffset), sourceOffset);
});

test('virtual TSX ignores Mustache text inside comments', () => {
    const virtual = createVirtual('<view><!-- {{missing}} --></view>');
    assert.doesNotMatch(virtual.code, /ctx\.missing/u);
});

test('tsserver context infers nested OakComponent data without changing its return type', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oak-wxml-ts-context-'));
    try {
        const scriptFileName = path.join(root, 'index.ts');
        const typesFileName = path.join(root, 'types.ts');
        const globalsFileName = path.join(root, 'globals.d.ts');
        fs.writeFileSync(typesFileName, [
            'export interface Room { id: string; imageUrl: string; name: string }',
            'export interface Hotel { id: string; rooms: Room[] }',
            '',
        ].join('\n'));
        fs.writeFileSync(globalsFileName, [
            'declare function OakComponent<',
            '    D extends Record<string, unknown>,',
            '    P extends Record<string, unknown> = {},',
            '    M extends Record<string, unknown> = {},',
            '    F extends (...args: unknown[]) => Record<string, unknown> = (...args: unknown[]) => {},',
            '>(options: { data: D; properties?: P; methods?: M; formData?: F }):',
            '    (props: P) => unknown;',
            '',
        ].join('\n'));
        const scriptSource = [
            "import type { Hotel } from './types';",
            'export default OakComponent({',
            '    data: { hotelGroups: [] as Hotel[], visible: true },',
            '    formData() { return { summary: this.state?.visible ? "yes" : "no" }; },',
            '    methods: { openRoom() {} },',
            '});',
            '',
        ].join('\n');
        fs.writeFileSync(scriptFileName, scriptSource);
        const compilerOptions = {
            module: ts.ModuleKind.ESNext,
            moduleResolution: ts.ModuleResolutionKind.Bundler,
            strict: true,
            target: ts.ScriptTarget.ESNext,
        };
        const program = ts.createProgram(
            [scriptFileName, typesFileName, globalsFileName],
            compilerOptions
        );
        const templateSource = [
            '<view wx:for="{{hotelGroups}}">',
            '  <view wx:for="{{item.rooms}}" wx:for-item="room" wx:key="">',
            '    {{room.imageUrl}}',
            '  </view>',
            '</view>',
        ].join('\n');
        const virtual = runtime.createOakVirtualTsx({
            projectRootPath: root,
            scriptFileName,
            source: templateSource,
            templateFileName: path.join(root, 'index.xml'),
        });
        const context = runtime.createOakComponentContext(
            ts,
            program,
            scriptFileName,
            {
                fallbackTypeName: virtual.fallbackContextTypeName,
                typeName: virtual.sourceContextTypeName,
            }
        );
        assert.match(context.code, /hotelGroups: Hotel\[\];/u);
        assert.match(context.code, /openRoom: \(\) => void;/u);
        assert.doesNotMatch(context.code, /OakComponentTemplateContextOf/u);
        const hotelMapping = context.mappings.find((mapping) => (
            context.code.slice(
                mapping.generatedStart,
                mapping.generatedStart + mapping.generatedLength
            ) === 'hotelGroups'
        ));
        assert.ok(hotelMapping);
        assert.equal(
            scriptSource.slice(
                hotelMapping.scriptStart,
                hotelMapping.scriptStart + hotelMapping.scriptLength
            ),
            'hotelGroups'
        );
        const virtualCode = `${virtual.code}${context.code}`;
        const files = new Map([
            [scriptFileName, scriptSource],
            [typesFileName, fs.readFileSync(typesFileName, 'utf8')],
            [globalsFileName, fs.readFileSync(globalsFileName, 'utf8')],
            [virtual.fileName, virtualCode],
        ]);
        const service = ts.createLanguageService({
            fileExists: ts.sys.fileExists,
            getCompilationSettings: () => compilerOptions,
            getCurrentDirectory: () => root,
            getDefaultLibFileName: (options) => ts.getDefaultLibFilePath(options),
            getScriptFileNames: () => Array.from(files.keys()),
            getScriptSnapshot(fileName) {
                const source = files.get(fileName) || ts.sys.readFile(fileName);
                return source === undefined
                    ? undefined
                    : ts.ScriptSnapshot.fromString(source);
            },
            getScriptVersion: () => '0',
            readFile: ts.sys.readFile,
            readDirectory: ts.sys.readDirectory,
        });
        const completionOffset = virtualCode.indexOf('room.imageUrl') + 'room.'.length;
        const completions = service.getCompletionsAtPosition(
            virtual.fileName,
            completionOffset,
            {}
        );
        assert.ok(completions?.entries.some((entry) => entry.name === 'imageUrl'));
        assert.ok(completions?.entries.some((entry) => entry.name === 'name'));
        assert.match(virtual.code, /void \(room\.valueOf\);/u);
        const keySourceOffset = templateSource.indexOf('wx:key="') + 'wx:key="'.length;
        const keyGeneratedOffset = virtual.sourceMap.toGeneratedOffset(keySourceOffset);
        assert.notEqual(keyGeneratedOffset, undefined);
        const keyCompletions = service.getCompletionsAtPosition(
            virtual.fileName,
            keyGeneratedOffset,
            {}
        );
        assert.ok(keyCompletions?.entries.some((entry) => entry.name === 'id'));
        assert.ok(keyCompletions?.entries.some((entry) => entry.name === 'name'));
    } finally {
        fs.rmSync(root, {
            force: true,
            recursive: true,
        });
    }
});

test('build diagnostics map imported component and context errors back to WXML', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oak-wxml-build-types-'));
    try {
        const pageRoot = path.join(
            root,
            'src',
            'pages',
            'frontend',
            'order',
            'detail'
        );
        const componentRoot = path.join(root, 'src', 'components', 'orderCard');
        const templateFileName = path.join(pageRoot, 'index.xml');
        const scriptFileName = path.join(pageRoot, 'index.ts');
        const componentFileName = path.join(componentRoot, 'index.ts');
        const globalsFileName = path.join(root, 'globals.d.ts');
        fs.mkdirSync(pageRoot, { recursive: true });
        fs.mkdirSync(componentRoot, { recursive: true });
        fs.writeFileSync(globalsFileName, [
            'declare namespace JSX {',
            '    interface Element {}',
            '    interface IntrinsicElements { [name: string]: unknown }',
            '}',
            'declare function OakComponent<',
            '    D extends Record<string, unknown>,',
            '    P extends Record<string, unknown> = {},',
            '>(options: { data: D; properties?: P }):',
            '    (props: Partial<P> & { oakPath?: string }) => JSX.Element;',
            '',
        ].join('\n'));
        fs.writeFileSync(scriptFileName, [
            'export default OakComponent({',
            '    data: { count: 0, title: "", hotels: [] as Array<{ id: string; name: string }>, maybeRoom: null as { name: string } | null },',
            '});',
            '',
        ].join('\n'));
        fs.writeFileSync(componentFileName, [
            'export default OakComponent({',
            '    data: {},',
            '    properties: { title: "", enabled: false, cardCount: 0 },',
            '});',
            '',
        ].join('\n'));
        const source = [
            '<view wx:for="{{hotels}}" wx:key="missingHotelKey">{{item.id}}</view>',
            '<order-card title="{{count}}" enabled="yes" cardCount="many" oakPath="{{$$user-info}}" />',
            '<view>{{missingValue}}</view>',
            '<view wx:if="{{maybeRoom}}">{{maybeRoom.name}}</view>',
            '<view>{{maybeRoom.name}}</view>',
            '',
        ].join('\n');
        fs.writeFileSync(templateFileName, source);
        const compilerOptions = {
            jsx: ts.JsxEmit.Preserve,
            module: ts.ModuleKind.ESNext,
            moduleResolution: ts.ModuleResolutionKind.Bundler,
            strict: true,
            target: ts.ScriptTarget.ESNext,
        };
        const rootNames = [scriptFileName, componentFileName, globalsFileName];
        const contextProgram = ts.createProgram({
            options: compilerOptions,
            rootNames,
        });
        const result = runtime.createOakTemplateTypeScriptDiagnostics(ts, {
            compilerOptions,
            contextProgram,
            projectRootPath: root,
            rootNames,
            templates: [{
                components: [{
                    componentKind: 'oak',
                    sourcePath: componentFileName,
                    tagName: 'order-card',
                }],
                projectRootPath: root,
                scriptFileName,
                source,
                templateFileName,
            }, {
                projectRootPath: root,
                scriptFileName: path.join(root, 'not-in-project', 'index.ts'),
                source: '<view>{{shouldBeSkipped}}</view>',
                templateFileName: path.join(root, 'not-in-project', 'index.xml'),
            }],
        });
        const diagnostics: any[] = result.diagnostics;
        const byRangeText = new Map<string, any>(diagnostics.map((diagnostic) => [
            source.slice(
                diagnostic.start,
                diagnostic.start + diagnostic.length
            ),
            diagnostic,
        ]));
        ['count', 'yes', 'many'].forEach((value) => {
            assert.equal(byRangeText.get(value)?.code, 2322, value);
        });
        assert.equal(byRangeText.get('missingValue')?.code, 2339);
        assert.equal(byRangeText.get('missingHotelKey')?.code, 2339);
        const nullableDiagnostics = diagnostics.filter((diagnostic) => (
            diagnostic.code === 18047 &&
            source.slice(
                diagnostic.start,
                diagnostic.start + diagnostic.length
            ) === 'maybeRoom'
        ));
        assert.equal(nullableDiagnostics.length, 1);
        assert.equal(
            nullableDiagnostics[0].start,
            source.lastIndexOf('maybeRoom.name')
        );
        assert.ok(diagnostics.every((diagnostic) => (
            !ts.flattenDiagnosticMessageText(
                diagnostic.messageText,
                '\n'
            ).includes('$$user-info')
        )));
        assert.match(
            ts.flattenDiagnosticMessageText(
                byRangeText.get('missingValue').messageText,
                '\n'
            ),
            /OakTemplateSourceContext(?:Custom)?/u
        );
        assert.ok(diagnostics.every((diagnostic) => (
            path.normalize(diagnostic.file.fileName) === path.normalize(templateFileName)
        )));
    } finally {
        fs.rmSync(root, { force: true, recursive: true });
    }
});

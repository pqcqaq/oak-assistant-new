import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { runTests } from '@vscode/test-electron';

function createPerformanceComponentSet(projectRoot: string, count: number) {
    const rowFields = Array.from(
        { length: 40 },
        (_, index) => `field${index}: string;`
    ).join(' ');
    for (let index = 0; index < count; index += 1) {
        const componentPath = path.join(
            projectRoot,
            'src',
            'components',
            `performance${index}`
        );
        fs.mkdirSync(componentPath, { recursive: true });
        fs.writeFileSync(
            path.join(componentPath, 'index.ts'),
            [
                "import { OakComponent } from '../renderProbe/renderFramework';",
                `type Row = { id: string; ${rowFields} };`,
                `type EntityDict = { performance${index}: { Schema: Row } };`,
                'type FormedData = { summary: string; options: Array<{ label: string; value: number }>; selected?: Row };',
                'type ComponentData = { loading: boolean; count: number; title: string; rows: Row[] };',
                "type ComponentProperties = { disabled: boolean; size: number; mode: 'default' | 'compact' };",
                'type ComponentMethods = { setCount(value: number): void; submit(value: Row): Promise<void>; reset(): void };',
                `export default OakComponent<false, EntityDict, 'performance${index}', {}, {}, {}, {}, FormedData, ComponentData, ComponentProperties, ComponentMethods>({`,
                `    entity: 'performance${index}' as const,`,
                '    isList: false as const,',
                '    data: { loading: false, count: 0, title: "", rows: [] as Row[] },',
                "    properties: { disabled: false, size: 280, mode: 'default' as 'default' | 'compact' },",
                '    formData() {',
                '        return { summary: "ready", options: [] as Array<{ label: string; value: number }>, selected: undefined as Row | undefined };',
                '    },',
                '    methods: {',
                '        setCount(value: number) { void value; },',
                '        async submit(value: Row) { void value; },',
                '        reset() {},',
                '    },',
                '});',
                '',
            ].join('\n'),
            'utf8'
        );
        const renderSource = [
            'export default function Render(props) {',
            '    props.data.count.toFixed();',
            '    props.data.summary.toUpperCase();',
            '    props.data.options.map((item) => item.label);',
            '    props.data.rows[0]?.field20.toUpperCase();',
            '    props.data.mode === "compact";',
            '    props.methods.setCount(props.data.count);',
            '    props.methods.reset();',
            '    return null;',
            '}',
            '',
        ].join('\n');
        fs.writeFileSync(path.join(componentPath, 'web.tsx'), renderSource, 'utf8');
        fs.writeFileSync(path.join(componentPath, 'web.pc.tsx'), renderSource, 'utf8');
    }
}

function createTestWorkspace(options: any = {}) {
    const workspacePath = fs.mkdtempSync(
        path.join(os.tmpdir(), 'oak-mp-xml-vscode-test-')
    );
    const pagePath = path.join(
        workspacePath,
        'src',
        'pages',
        'diagnostics'
    );
    fs.mkdirSync(pagePath, { recursive: true });
    const templatePath = path.join(pagePath, 'index.xml');
    const wxmlTemplatePath = path.join(pagePath, 'index.wxml');
    const scriptPath = path.join(pagePath, 'index.ts');
    fs.writeFileSync(
        templatePath,
        [
            '<view class="declaredClass importedClass missingClass" wx:if="{{index < missingLimit || oakLoading || oakExecuting}}" bindtap="onConfirm">{{t(\'title\')}} {{t(\'missingXmlKey\')}} {{count <= maximum}} {{visible}} {{summary}}</view>',
            '<button bindtap="refresh">refresh</button>',
            '<oak-card oakValue="value" cardCount="3" enabled="true" currentStep="negotiate" />',
            '<native-popup show="{{visible}}" />',
            '<generic-picker genericValue="{{visible}}" />',
            '<swiper circular="{{hotelGroups.length > 1}}" bindchange="onHotelChange" />',
            '<image src="./assets/photo.png" mode="aspectFit" />',
            '<view wx:for="{{hotelGroups}}" wx:for-item="item" wx:for-index="index" wx:key="id"><view wx:for="{{item.rooms}}" wx:for-item="room" wx:for-index="roomIndex" wx:key="id"><image wx:if="{{room.imageUrl}}" src="{{room.imageUrl}}" data-hotel-index="{{index}}" data-room-index="{{roomIndex}}" /></view></view>',
            '<view wx:for="{{defaultRows}}" wx:key="id"><text>{{item.defaultName}} {{index + defaultOffset}}</text></view>',
            '',
        ].join('\n'),
        'utf8'
    );
    fs.writeFileSync(
        wxmlTemplatePath,
        options.performance
            ? [
                "<view>{{t('wxmlTitle')}} {{t('missingWxmlKey')}}</view>",
                '<oak-card oakValue="value" currentStep="n" />',
                '<view wx:for="{{hotelGroups}}" wx:key="id">{{item.id}}</view>',
                '',
            ].join('\n')
            : "<view>{{t('wxmlTitle')}} {{t('missingWxmlKey')}}</view>\n",
        'utf8'
    );
    fs.writeFileSync(
        path.join(pagePath, 'index.config.ts'),
        [
            "import { CreateComponentConfig } from '@oak-frontend-base/config';",
            'export default CreateComponentConfig({',
            '    mp: {',
            '        componentGenerics: {',
            "            'generic-picker': { default: '../../components/genericPicker/index' },",
            '        },',
            '    },',
            '});',
            '',
        ].join('\n'),
        'utf8'
    );
    const genericPickerPath = path.join(
        workspacePath,
        'src',
        'components',
        'genericPicker'
    );
    fs.mkdirSync(genericPickerPath, { recursive: true });
    fs.writeFileSync(
        path.join(genericPickerPath, 'index.ts'),
        [
            "import { OakComponent } from 'oak-frontend-base';",
            'export default OakComponent({',
            '    data: {},',
            '    properties: {',
            '        genericValue: false,',
            '    },',
            '});',
            '',
        ].join('\n'),
        'utf8'
    );
    const renderProbeHugeFields = Array.from(
        { length: 5000 },
        (_, index) => `field${index}: string;`
    ).join(' ');
    const renderProbePath = path.join(
        workspacePath,
        'src',
        'components',
        'renderProbe'
    );
    fs.mkdirSync(renderProbePath, { recursive: true });
    fs.writeFileSync(
        path.join(renderProbePath, 'renderFramework.ts'),
        [
            'type EntitySchema<ED, T> = T extends keyof ED ? ED[T] extends { Schema: infer Schema } ? Schema : never : never;',
            'export type OakComponentOption<IsList extends boolean, ED, T, Cxt, FrontCxt, AD, FD, FormedData, TData, TProperty, TMethod, EMethod = {}> = {',
            '    entity?: T;',
            '    isList?: IsList;',
            '    data?: TData;',
            '    properties?: TProperty;',
            '    formData?: (input: { data: IsList extends true ? Array<EntitySchema<ED, T>> : EntitySchema<ED, T> }) => FormedData;',
            '    methods?: TMethod;',
            '} & ThisType<TMethod>;',
            'export declare function OakComponent<IsList extends boolean, ED, T, Cxt, FrontCxt, AD, FD, FormedData, TData, TProperty, TMethod, EMethod = {}>(options: OakComponentOption<IsList, ED, T, Cxt, FrontCxt, AD, FD, FormedData, TData, TProperty, TMethod, EMethod>): unknown;',
            '',
        ].join('\n'),
        'utf8'
    );
    fs.writeFileSync(
        path.join(renderProbePath, 'index.ts'),
        [
            "import { OakComponent } from './renderFramework';",
            `type HugeRow = { id: string; name: string; ${renderProbeHugeFields} };`,
            'type EntityDict = { probe: { Schema: HugeRow } };',
            'type BrandOption = { id: string; name?: string };',
            'type AreaOption = { id: string; level?: string };',
            'type HotelFormValues = { name: string };',
            'type ProbeData = { count: number; shared: string; streaming: boolean };',
            'type ProbeProperties = {',
            '    label?: string;',
            '    disableDownload: boolean;',
            '    size: number;',
            '    disabled: boolean;',
            '    color: string;',
            '    bgColor: string;',
            '    maskColor: string;',
            '    maskText: string;',
            '    maskTextColor: string;',
            "    mode: 'default' | 'simple';",
            '};',
            'type ProbeMethods = {',
            '    setCount(value: number): void;',
            '    submitHotel(values: HotelFormValues): Promise<void>;',
            '    formatLabel(): string;',
            '    stopStreaming(): void;',
            '};',
            'export default OakComponent<true, EntityDict, "probe", {}, {}, {}, {}, {}, ProbeData, ProbeProperties, ProbeMethods>({',
            "    entity: 'probe' as const,",
            '    isList: true as const,',
            '    data: { count: 0, shared: "", streaming: false } as ProbeData,',
            '    properties: {',
            "        label: '',",
            '        disableDownload: false,',
            '        size: 280,',
            '        disabled: false,',
            "        color: '#000000',",
            "        bgColor: '#ffffff',",
            "        maskColor: 'rgba(255,255,255,0.96)',",
            "        maskText: '',",
            "        maskTextColor: 'rgba(0,0,0,0.88)',",
            "        mode: 'default' as 'default' | 'simple',",
            '    } as ProbeProperties,',
            '    formData(this: any, { data }) {',
            '        const hugeRows = data.map((item) => ({ ...item, derivedId: item.id }));',
            '        const formattedLabel = this.formatLabel();',
            '        if (Math.random() > 0.5) {',
            '            return { summary: "", streamEvents: [] as string[], brandOptions: [] as BrandOption[], hugeRows, formattedLabel };',
            '        }',
            '        return { summary: "", streamEvents: [] as string[], areaOptions: [] as AreaOption[], hugeRows, formattedLabel };',
            '    },',
            '    methods: {',
            '        setCount(value: number) {},',
            '        async submitHotel(values: HotelFormValues) { void values; },',
            '        formatLabel() { return "ready"; },',
            '        stopStreaming() {},',
            '    },',
            '});',
            '',
        ].join('\n'),
        'utf8'
    );
    fs.writeFileSync(
        path.join(renderProbePath, 'web.tsx'),
        [
            'export default function Render(props) {',
            '    const { data, methods } = props;',
            '    const { streaming, streamEvents } = props.data;',
            '    const { stopStreaming } = props.methods;',
            '    streaming.valueOf();',
            '    streamEvents.length;',
            '    stopStreaming();',
            '    data.count.toFixed();',
            '    data.count;',
            '    data.shared.toUpperCase();',
            '    data.summary.toUpperCase();',
            '    data.brandOptions?.length;',
            '    data.areaOptions?.length;',
            '    data.hugeRows[0].derivedId.toUpperCase();',
            '    data.formattedLabel.toUpperCase();',
            '    data.disableDownload.valueOf();',
            '    data.size.toFixed();',
            "    data.mode === 'simple';",
            '    methods.setCount(data.count);',
            '    methods.submitHotel({ name: data.shared });',
            '    data.missing;',
            '    return null;',
            '}',
            '',
        ].join('\n'),
        'utf8'
    );
    fs.writeFileSync(
        path.join(pagePath, 'index.less'),
        '@import "./shared.less";\n.declaredClass { color: green; }\n',
        'utf8'
    );
    fs.writeFileSync(
        path.join(pagePath, 'shared.less'),
        [
            '.importedClass {',
            '    position: absolute;',
            '    z-index: 4;',
            '    display: flex;',
            '    align-items: center;',
            '}',
            '.importedClass { color: purple; }',
            '',
        ].join('\n'),
        'utf8'
    );
    fs.mkdirSync(path.join(pagePath, 'assets'), { recursive: true });
    fs.writeFileSync(
        path.join(pagePath, 'assets', 'photo.png'),
        'png',
        'utf8'
    );
    const oakCardPath = path.join(
        workspacePath,
        'src',
        'components',
        'oakCard'
    );
    fs.mkdirSync(oakCardPath, { recursive: true });
    fs.writeFileSync(
        path.join(oakCardPath, 'index.ts'),
        [
            "import { OakComponent } from 'oak-frontend-base';",
            'export default OakComponent({',
            '    data: {},',
            '    properties: {',
            "        oakValue: '',",
            '        cardCount: 0,',
            '        enabled: false,',
            "        currentStep: 'choose' as 'choose' | 'negotiate' | 'order',",
            '    },',
            '});',
            '',
        ].join('\n'),
        'utf8'
    );
    const refreshedOakCardPath = path.join(
        workspacePath,
        'src',
        'components',
        'refreshedOakCard'
    );
    fs.mkdirSync(refreshedOakCardPath, { recursive: true });
    fs.writeFileSync(
        path.join(refreshedOakCardPath, 'index.ts'),
        [
            "import { OakComponent } from 'oak-frontend-base';",
            'export default OakComponent({',
            '    data: {},',
            '    properties: {',
            "        refreshedValue: '',",
            '    },',
            '});',
            '',
        ].join('\n'),
        'utf8'
    );
    fs.writeFileSync(
        scriptPath,
        [
            'type Room = { id: string; imageUrl: string; name: string };',
            'type Hotel = { id: string; rooms: Room[] };',
            "import { OakComponent } from 'oak-frontend-base';",
            'export default OakComponent({',
            '    data: {',
            '        index: 0,',
            '        count: 0,',
            '        maximum: 1,',
            '        visible: true,',
            '        hotelGroups: [] as Hotel[],',
            '        defaultRows: [] as Array<{ defaultName: string }>,',
            '        defaultOffset: 0,',
            "        emptyTitle: '',",
            '    },',
            '    formData() {',
            "        return { summary: 'done' };",
            '    },',
            '    methods: {',
            '        onConfirm() {},',
            '        onHotelChange() {},',
            '    },',
            '});',
            '',
        ].join('\n'),
        'utf8'
    );
    const localePath = path.join(pagePath, 'locales');
    fs.mkdirSync(localePath, { recursive: true });
    fs.writeFileSync(
        path.join(localePath, 'zh_CN.json'),
        JSON.stringify({ title: '标题', wxmlTitle: 'WXML 标题' }, null, 2),
        'utf8'
    );
    fs.writeFileSync(
        path.join(localePath, 'en_US.json'),
        JSON.stringify({ title: 'Title', wxmlTitle: 'WXML Title' }, null, 2),
        'utf8'
    );
    const metadataPath = path.join(
        workspacePath,
        'node_modules',
        '.cache',
        'oak-cli-wechat-mp-props',
        'wechat-mp-component-props.json'
    );
    fs.mkdirSync(path.dirname(metadataPath), { recursive: true });
    fs.writeFileSync(
        metadataPath,
        JSON.stringify({
            version: 2,
            generatedAt: new Date().toISOString(),
            components: [
                {
                    tagName: 'oak-card',
                    componentKind: 'oak',
                    sourcePath: path.join(workspacePath, 'src', 'components', 'oakCard', 'index.ts'),
                    props: [{ name: 'legacyOnly', type: 'number' }],
                },
                {
                    tagName: 'native-popup',
                    componentKind: 'native',
                    sourcePath: path.join(workspacePath, 'miniprogram_npm', 'native-popup', 'index.js'),
                    props: [{ name: 'show', type: 'boolean' }],
                },
                {
                    tagName: 'unrelated-component',
                    componentKind: 'oak',
                    sourcePath: path.join(workspacePath, 'src', 'components', 'unrelated', 'index.ts'),
                    props: [],
                },
            ],
            templates: [{
                templatePath,
                scriptPath,
                scriptMtimeMs: fs.statSync(scriptPath).mtimeMs,
                complete: true,
                usingComponents: ['native-popup', 'oak-card'],
                data: [
                    { name: 'index', type: 'number' },
                    { name: 'count', type: 'number' },
                    { name: 'maximum', type: 'number' },
                    { name: 'visible', type: 'boolean' },
                    { name: 'hotelGroups', type: 'array' },
                    { name: 'defaultRows', type: 'array' },
                    { name: 'defaultOffset', type: 'number' },
                    { name: 'emptyTitle', type: 'string' },
                ],
                properties: [],
                methods: [
                    { name: 'onConfirm', type: 'function' },
                    { name: 'onHotelChange', type: 'function' },
                ],
                formData: [{ name: 'summary', type: 'string' }],
            }],
        }, null, 2),
        'utf8'
    );
    fs.writeFileSync(
        path.join(workspacePath, 'tsconfig.json'),
        JSON.stringify({
            compilerOptions: {
                allowJs: true,
                jsx: 'preserve',
                module: 'esnext',
                moduleResolution: 'bundler',
                skipLibCheck: true,
                strict: true,
                target: 'esnext',
            },
            include: options.rootProjectOnly
                ? [
                    'src/**/*.ts',
                    'src/**/*.tsx',
                    'projects/**/*.ts',
                    'projects/**/*.tsx',
                ]
                : ['src/**/*.ts', 'src/**/*.tsx'],
        }, null, 2),
        'utf8'
    );
    if (options.typeScriptFallback) {
        const vscodePath = path.join(workspacePath, '.vscode');
        fs.mkdirSync(vscodePath, { recursive: true });
        fs.writeFileSync(
            path.join(vscodePath, 'settings.json'),
            JSON.stringify({
                'oak-assistant.debug.enabled': true,
                'js/ts.experimental.useTsgo': true,
            }, null, 2),
            'utf8'
        );
    }
    if (options.multipleProjects) {
        ['alpha', 'beta'].forEach((projectName) => {
            const projectRoot = path.join(workspacePath, 'projects', projectName);
            fs.mkdirSync(projectRoot, { recursive: true });
            fs.writeFileSync(
                path.join(projectRoot, 'package.json'),
                JSON.stringify({ name: projectName, version: '0.0.0-test' }, null, 2),
                'utf8'
            );
            if (!options.rootProjectOnly) {
                fs.writeFileSync(
                    path.join(projectRoot, 'tsconfig.json'),
                    JSON.stringify({
                    compilerOptions: {
                        jsx: 'preserve',
                        module: 'esnext',
                        moduleResolution: 'bundler',
                        skipLibCheck: true,
                        strict: true,
                        target: 'esnext',
                    },
                    include: ['src/**/*.ts', 'src/**/*.tsx'],
                    }, null, 2),
                    'utf8'
                );
            }
            if (options.rootProjectOnly && options.oakCliRoot) {
                const projectOakCliLink = path.join(
                    projectRoot,
                    'node_modules',
                    '@xuchangzju',
                    'oak-cli'
                );
                fs.mkdirSync(path.dirname(projectOakCliLink), { recursive: true });
                fs.symlinkSync(options.oakCliRoot, projectOakCliLink, 'junction');
            }
            const projectPagePath = path.join(
                projectRoot,
                'src',
                'pages',
                'home'
            );
            const projectTemplatePath = path.join(projectPagePath, 'index.xml');
            const projectMetadataPath = path.join(
                projectRoot,
                'node_modules',
                '.cache',
                'oak-cli-wechat-mp-props',
                'wechat-mp-component-props.json'
            );
            fs.mkdirSync(projectPagePath, { recursive: true });
            fs.writeFileSync(
                projectTemplatePath,
                `<${projectName}-card /><${projectName}-child />\n`,
                'utf8'
            );
            fs.writeFileSync(
                path.join(projectPagePath, 'index.config.ts'),
                [
                    'export default CreateComponentConfig({',
                    '    mp: {',
                    '        usingComponents: {',
                    `            '${projectName}-child': '../../components/child/index',`,
                    '        },',
                    '    },',
                    '});',
                ].join('\n'),
                'utf8'
            );
            fs.writeFileSync(
                path.join(projectPagePath, 'index.ts'),
                [
                    "import { OakComponent } from 'oak-frontend-base';",
                    'export default OakComponent({',
                    '    data: {},',
                    '});',
                ].join('\n'),
                'utf8'
            );
            fs.mkdirSync(
                path.join(projectRoot, 'src', 'components', 'child'),
                { recursive: true }
            );
            fs.writeFileSync(
                path.join(projectRoot, 'src', 'components', 'child', 'index.ts'),
                [
                    "import { OakComponent } from 'oak-frontend-base';",
                    'export default OakComponent({',
                    '    data: {},',
                    '    properties: {',
                    "        title: '',",
                    '    },',
                    '});',
                ].join('\n'),
                'utf8'
            );
            const nestedRenderProbePath = path.join(
                projectRoot,
                'src',
                'components',
                'renderProbe'
            );
            fs.mkdirSync(nestedRenderProbePath, { recursive: true });
            fs.copyFileSync(
                path.join(renderProbePath, 'renderFramework.ts'),
                path.join(nestedRenderProbePath, 'renderFramework.ts')
            );
            fs.writeFileSync(
                path.join(nestedRenderProbePath, 'index.ts'),
                [
                    "import { OakComponent } from './renderFramework';",
                    "type EntityDict = { nested: { Schema: { id: string } } };",
                    "export default OakComponent<false, EntityDict, 'nested', {}, {}, {}, {}, {}, { nestedValue: number }, {}, {}>({",
                    "    entity: 'nested' as const,",
                    '    isList: false as const,',
                    '    data: { nestedValue: 1 },',
                    '});',
                    '',
                ].join('\n'),
                'utf8'
            );
            fs.writeFileSync(
                path.join(nestedRenderProbePath, 'web.tsx'),
                [
                    'declare function t(key: string, params?: Record<string, string>): string;',
                    'export default function Render(props) {',
                    '    props.data.nestedValue.toFixed();',
                    "    t('shared');",
                    `    t('${projectName}Only');`,
                    `    t('${projectName === 'alpha' ? 'betaOnly' : 'alphaOnly'}');`,
                    "    t('missingKey');",
                    '    return null;',
                    '}',
                    '',
                ].join('\n'),
                'utf8'
            );
            const renderLocalePath = path.join(
                nestedRenderProbePath,
                'locales',
                'zh_CN.json'
            );
            fs.mkdirSync(path.dirname(renderLocalePath), { recursive: true });
            fs.writeFileSync(
                renderLocalePath,
                JSON.stringify({
                    shared: `${projectName} shared`,
                    [`${projectName}Only`]: `${projectName} only`,
                }, null, 2),
                'utf8'
            );
            fs.writeFileSync(
                path.join(path.dirname(renderLocalePath), 'en_US.json'),
                JSON.stringify({
                    shared: `${projectName} shared en`,
                    [`${projectName}Only`]: `${projectName} only en`,
                }, null, 2),
                'utf8'
            );
            fs.mkdirSync(path.dirname(projectMetadataPath), { recursive: true });
            fs.writeFileSync(
                projectMetadataPath,
                JSON.stringify({
                    version: 2,
                    components: [{
                        tagName: `${projectName}-card`,
                        componentKind: 'native',
                        props: [],
                    }],
                    templates: [],
                }, null, 2),
                'utf8'
            );
        });
    }
    if (options.performance) {
        createPerformanceComponentSet(workspacePath, 32);
        if (options.multipleProjects) {
            createPerformanceComponentSet(
                path.join(workspacePath, 'projects', 'alpha'),
                20
            );
            createPerformanceComponentSet(
                path.join(workspacePath, 'projects', 'beta'),
                20
            );
        }
    }
    const frontendBasePath = path.join(
        workspacePath,
        'node_modules',
        'oak-frontend-base'
    );
    fs.mkdirSync(frontendBasePath, { recursive: true });
    fs.writeFileSync(
        path.join(frontendBasePath, 'package.json'),
        JSON.stringify({
            name: 'oak-frontend-base',
            types: 'index.d.ts',
            version: '0.0.0-test',
        }, null, 2),
        'utf8'
    );
    fs.writeFileSync(
        path.join(frontendBasePath, 'index.d.ts'),
        [
            'export type ComponentProps<ED, T, TProperty> = TProperty & { width?: string; oakPath?: string; oakId?: string };',
            'export type RowWithActions<ED, T extends keyof ED> = ED[T] extends { Schema: infer Schema } ? Schema & { "#oakLegalActions": unknown[]; "#oakLegalCascadeActions": {} } : never;',
            'export type WebComponentProps<ED, T, IsList extends boolean, TData, TMethod> = {',
            '    data: TData;',
            '    methods: TMethod;',
            '};',
            'export declare function OakComponent<',
            '    D extends Record<string, unknown>,',
            '    P extends Record<string, unknown> = {},',
            '    M extends Record<string, unknown> = {},',
            '    F = undefined,',
            '>(options: { data: D; properties?: P; methods?: M; formData?: F }):',
            '    (props: P & { oakPath?: string; oakId?: string }) => unknown;',
            '',
        ].join('\n'),
        'utf8'
    );
    if (options.oakCliRoot && !options.rootProjectOnly) {
        const oakCliLink = path.join(
            workspacePath,
            'node_modules',
            '@xuchangzju',
            'oak-cli'
        );
        fs.mkdirSync(path.dirname(oakCliLink), { recursive: true });
        fs.symlinkSync(options.oakCliRoot, oakCliLink, 'junction');
    }
    return workspacePath;
}

async function main() {
    const projectRoot = path.resolve(__dirname, '..', '..');
    const bundledRuntime = process.env.OAK_MP_XML_TEST_BUNDLED_RUNTIME === '1';
    const oakCliRoot = path.resolve(
        process.env.OAK_CLI_ROOT || path.join(projectRoot, '..', 'oak-cli')
    );
    const extensionDevelopmentPath = path.resolve(
        process.env.OAK_MP_XML_EXTENSION_PATH || projectRoot
    );
    const extensionTestsPath = path.resolve(__dirname, 'vscode-host');
    const testVersion = process.env.OAK_VSCODE_TEST_VERSION || 'stable';
    const siblingVsCodeExecutable = process.platform === 'win32'
        ? path.resolve(
            projectRoot,
            '..',
            'oak-cli',
            '.vscode-test',
            `vscode-win32-x64-archive-${testVersion}`,
            'Code.exe'
        )
        : undefined;
    const vscodeExecutablePath = process.env.OAK_VSCODE_EXECUTABLE || (
        siblingVsCodeExecutable && fs.existsSync(siblingVsCodeExecutable)
            ? siblingVsCodeExecutable
            : undefined
    );
    const pluginInstallPath = path.join(
        extensionDevelopmentPath,
        'node_modules',
        'oak-wechat-mp-typescript-plugin'
    );
    let removePluginLink = false;
    if (!fs.existsSync(pluginInstallPath)) {
        fs.mkdirSync(path.dirname(pluginInstallPath), { recursive: true });
        fs.symlinkSync(
            path.join(extensionDevelopmentPath, 'typescript-plugin'),
            pluginInstallPath,
            'junction'
        );
        removePluginLink = true;
    }
    const existingWorkspace = process.env.OAK_MP_XML_TEST_EXISTING_WORKSPACE;
    const performance = process.env.OAK_MP_XML_TEST_PERFORMANCE === '1';
    const workspaces = existingWorkspace
        ? [{ path: existingWorkspace, typeScriptFallback: false, multipleProjects: false }]
        : performance
            ? [{
                path: createTestWorkspace({
                    oakCliRoot: bundledRuntime ? undefined : oakCliRoot,
                    rootProjectOnly: true,
                    multipleProjects: true,
                    performance: true,
                }),
                typeScriptFallback: false,
                multipleProjects: true,
            }]
            : [
            {
                path: createTestWorkspace({
                    oakCliRoot: bundledRuntime ? undefined : oakCliRoot,
                    rootProjectOnly: true,
                    multipleProjects: true,
                }),
                typeScriptFallback: false,
                multipleProjects: true,
            },
            {
                path: createTestWorkspace({
                    oakCliRoot: bundledRuntime ? undefined : oakCliRoot,
                    typeScriptFallback: true,
                    multipleProjects: false,
                }),
                typeScriptFallback: true,
            },
        ];

    try {
        for (const workspace of workspaces) {
            const runOptions: any = {
                version: testVersion,
                extensionDevelopmentPath,
                extensionTestsPath,
                extensionTestsEnv: {
                    ...(process.env.OAK_CLI_ROOT && !bundledRuntime
                        ? { OAK_CLI_ROOT: process.env.OAK_CLI_ROOT }
                        : {}),
                    OAK_MP_XML_TEST_WORKSPACE: workspace.path,
                    OAK_MP_XML_TEST_MULTI_PROJECT: workspace.multipleProjects ? '1' : '',
                    OAK_MP_XML_TEST_DOCUMENT: process.env.OAK_MP_XML_TEST_DOCUMENT,
                    OAK_MP_XML_TEST_TYPESCRIPT_FALLBACK:
                        workspace.typeScriptFallback ? '1' : '',
                    OAK_MP_XML_TEST_PERFORMANCE: performance ? '1' : '',
                },
                launchArgs: [
                    workspace.path,
                    '--disable-extensions',
                    '--skip-release-notes',
                    '--skip-welcome',
                ],
            };
            if (vscodeExecutablePath) {
                runOptions.vscodeExecutablePath = vscodeExecutablePath;
            }
            await runTests(runOptions);
        }
    } finally {
        if (removePluginLink) {
            fs.rmSync(pluginInstallPath, {
                force: true,
                recursive: true,
            });
        }
        if (!existingWorkspace) {
            workspaces.forEach((workspace) => {
                fs.rmSync(workspace.path, {
                    force: true,
                    recursive: true,
                });
            });
        }
    }
}

main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
});

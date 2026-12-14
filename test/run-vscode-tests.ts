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

function createEntityDiagnosticsFixture(projectRoot: string, variant: 'root' | 'valid' | 'invalid') {
    const srcPath = path.join(projectRoot, 'src');
    const entitiesPath = path.join(srcPath, 'entities');
    fs.mkdirSync(entitiesPath, { recursive: true });
    if (variant !== 'root') {
        fs.writeFileSync(
            path.join(srcPath, 'entity-runtime.ts'),
            [
                'export interface EntityShape { id: String<36>; }',
                'export type String<L extends number> = string;',
                'export type EntityDesc<S> = unknown;',
                '',
            ].join('\n'),
            'utf8'
        );
        fs.writeFileSync(
            path.join(entitiesPath, 'ProjectEntity.ts'),
            variant === 'valid'
                ? [
                    "import type { EntityDesc, EntityShape, String } from '../entity-runtime';",
                    'export interface Schema extends EntityShape {',
                    '    title: String<32>;',
                    '}',
                    'export const entityDesc: EntityDesc<Schema> = {',
                    '    locales: {',
                    "        zh_CN: { name: '项目实体', attr: { title: '标题' } },",
                    "        en_US: { name: 'Project entity', attr: { title: 'Title' } },",
                    '    },',
                    '};',
                    '',
                ].join('\n')
                : [
                    "import type { EntityDesc, EntityShape, String } from '../entity-runtime';",
                    'export interface Schema extends EntityShape {',
                    '    x: String<64>;',
                    '}',
                    'export const entityDesc: EntityDesc<Schema> = {',
                    '    locales: {',
                    "        zh_CN: { name: '错误项目实体', attr: {} },",
                    '    },',
                    '};',
                    '',
                ].join('\n'),
            'utf8'
        );
        return;
    }

    fs.writeFileSync(
        path.join(srcPath, 'entity-runtime.ts'),
        [
            'export interface EntityShape { id: String<36>; }',
            'export type String<L extends number> = string;',
            'export type Int<L extends number> = number;',
            'export type EntityDesc<S> = unknown;',
            'export type ActionDef<A, S> = { actions: readonly A[]; states: readonly S[] };',
            '',
        ].join('\n'),
        'utf8'
    );
    const writeEntity = (name: string, lines: string[]) => {
        fs.writeFileSync(path.join(entitiesPath, `${name}.ts`), `${lines.join('\n')}\n`, 'utf8');
    };
    writeEntity('Base', [
        "import type { EntityDesc, EntityShape, String } from '../entity-runtime';",
        'export interface Schema extends EntityShape {',
        '    code: String<16>;',
        "    kind: 'alpha' | 'beta';",
        '}',
        'export const entityDesc: EntityDesc<Schema> = {',
        '    locales: {',
        "        zh_CN: { name: '基础实体', attr: { code: '编码', kind: '类型' }, v: { kind: { alpha: '甲', beta: '乙' } } },",
        "        en_US: { name: 'Base', attr: { code: 'Code', kind: 'Kind' }, v: { kind: { alpha: 'Alpha', beta: 'Beta' } } },",
        '    },',
        '};',
    ]);
    writeEntity('Valid', [
        "import type { EntityDesc, String } from '../entity-runtime';",
        "import type { Schema as BaseSchema } from './Base';",
        'export interface Schema extends BaseSchema {',
        '    title: String<32>;',
        '}',
        'export const entityDesc: EntityDesc<Schema> = {',
        '    locales: {',
        "        zh_CN: { name: '合法实体', attr: { title: '标题' } },",
        "        en_US: { name: 'Valid entity', attr: { title: 'Title' } },",
        '    },',
        '};',
    ]);
    writeEntity('Invalid', [
        "import type { ActionDef, EntityDesc, EntityShape, String } from '../entity-runtime';",
        'export interface Schema extends EntityShape {',
        '    x: String<32>;',
        '    entity: String<64>;',
        '    entityId: String<80>;',
        "    brokenEnum: 'ok' | '' | 'bad$' | 'thisLiteralNameIsFarTooLong';",
        '}',
        "export type PaymentAction = 'createPayment' | 'createPayment' | 'BadAction' | 'x' | 'thisActionNameIsFarTooLong';",
        "export type PaymentState = 'pending' | 'done';",
        'export const WrongActionDef: ActionDef<PaymentAction, PaymentState> = {',
        "    actions: ['createPayment'],",
        "    states: ['pending'],",
        '};',
        'export type Action = PaymentAction;',
        "export type Relation = 'owner' | 1;",
        'export const entityDesc: EntityDesc<Schema> = {',
        '    locales: {',
        "        zh_CN: { name: '错误实体', attr: { x: '错误名称' } },",
        '    },',
        '    indexes: [',
        "        { name: 'duplicate', attributes: [{ name: 'missingAttr' }] },",
        "        { name: 'duplicate', attributes: [{ name: 'x' }] },",
        '    ],',
        '};',
    ]);
    writeEntity('MissingSchema', [
        "export const note = 'missing Schema';",
    ]);
    writeEntity('CycleA', [
        "import type { EntityDesc, String } from '../entity-runtime';",
        "import type { Schema as CycleBSchema } from './CycleB';",
        'export interface Schema extends CycleBSchema { attrA: String<8>; }',
        "export const entityDesc: EntityDesc<Schema> = { locales: { zh_CN: { attr: { attrA: '甲' } }, en_US: { attr: { attrA: 'A' } } } };",
    ]);
    writeEntity('CycleB', [
        "import type { EntityDesc, String } from '../entity-runtime';",
        "import type { Schema as CycleASchema } from './CycleA';",
        'export interface Schema extends CycleASchema { attrB: String<8>; }',
        "export const entityDesc: EntityDesc<Schema> = { locales: { zh_CN: { attr: { attrB: '乙' } }, en_US: { attr: { attrB: 'B' } } } };",
    ]);
    for (const side of ['Left', 'Right']) {
        writeEntity(side, [
            "import type { EntityDesc, EntityShape, String } from '../entity-runtime';",
            `export interface Schema extends EntityShape { shared: String<${side === 'Left' ? 16 : 32}>; }`,
            `export const entityDesc: EntityDesc<Schema> = { locales: { zh_CN: { attr: { shared: '${side}' } }, en_US: { attr: { shared: '${side}' } } } };`,
        ]);
    }
    writeEntity('Conflict', [
        "import type { EntityDesc, String } from '../entity-runtime';",
        "import type { Schema as LeftSchema } from './Left';",
        "import type { Schema as RightSchema } from './Right';",
        'export interface Schema extends LeftSchema, RightSchema { local: String<8>; }',
        "export const entityDesc: EntityDesc<Schema> = { locales: { zh_CN: { attr: { local: '本地' } }, en_US: { attr: { local: 'Local' } } } };",
    ]);
    writeEntity('BrokenPointer', [
        "import type { EntityDesc, EntityShape, String } from '../entity-runtime';",
        'export interface Schema extends EntityShape { value: String<16>; }',
        "export const entityDesc: EntityDesc<Schema> = { locales: { zh_CN: { attr: { value: '值' } }, en_US: { attr: { value: 'Value' } } } };",
    ]);
    writeEntity('ReferenceOwner', [
        "import type { EntityDesc, EntityShape, String } from '../entity-runtime';",
        "import type { Schema as BrokenPointerSchema } from './BrokenPointer';",
        'export interface Schema extends EntityShape {',
        '    name: String<16>;',
        '    children: Array<BrokenPointerSchema>;',
        '}',
        "export const entityDesc: EntityDesc<Schema> = { locales: { zh_CN: { attr: { name: '名称', children: '子项' } }, en_US: { attr: { name: 'Name', children: 'Children' } } } };",
    ]);
}

function toFixtureTypeName(value: string): string {
    return value
        .split(/[^A-Za-z0-9]+/u)
        .filter(Boolean)
        .map((part) => `${part[0].toUpperCase()}${part.slice(1)}`)
        .join('');
}

function createComponentCreationDependencyFixture(
    projectRoot: string,
    projectName: string
): void {
    const packageFilePath = path.join(projectRoot, 'package.json');
    const currentPackage = fs.existsSync(packageFilePath)
        ? JSON.parse(fs.readFileSync(packageFilePath, 'utf8'))
        : {};
    const dependencyA = `@fixture/${projectName}-business-a`;
    const dependencyB = `@fixture/${projectName}-business-b`;
    fs.writeFileSync(packageFilePath, JSON.stringify({
        ...currentPackage,
        name: currentPackage.name || `fixture-${projectName}`,
        version: currentPackage.version || '0.0.0-test',
        dependencies: {
            ...currentPackage.dependencies,
            [dependencyA]: '1.0.0',
        },
    }, null, 2), 'utf8');
    fs.writeFileSync(path.join(projectRoot, 'oak.config.json'), '{}\n', 'utf8');
    fs.mkdirSync(path.join(projectRoot, 'src', 'components'), { recursive: true });
    fs.mkdirSync(path.join(projectRoot, 'src', 'pages'), { recursive: true });

    const dependencyARoot = path.join(
        projectRoot,
        'node_modules',
        '@fixture',
        `${projectName}-business-a`
    );
    const dependencyBRoot = path.join(
        dependencyARoot,
        'node_modules',
        '@fixture',
        `${projectName}-business-b`
    );
    const writeDependency = (
        dependencyRoot: string,
        packageName: string,
        nestedDependencies: Record<string, string>,
        entityName: string
    ) => {
        fs.mkdirSync(path.join(dependencyRoot, 'src', 'entities'), { recursive: true });
        fs.writeFileSync(path.join(dependencyRoot, 'package.json'), JSON.stringify({
            name: packageName,
            version: '1.0.0',
            dependencies: nestedDependencies,
            oak: {
                package: true,
                business: {
                    module: true,
                },
            },
        }, null, 2), 'utf8');
        fs.writeFileSync(
            path.join(dependencyRoot, 'src', 'entities', `${entityName}.ts`),
            'export interface Schema { id: string; }\n',
            'utf8'
        );
    };
    const typePrefix = toFixtureTypeName(projectName);
    writeDependency(
        dependencyARoot,
        dependencyA,
        { [dependencyB]: '1.0.0' },
        `${typePrefix}DependencyA`
    );
    writeDependency(
        dependencyBRoot,
        dependencyB,
        {},
        `${typePrefix}DependencyB`
    );
}

export function createTestWorkspace(options: any = {}) {
    const workspacePath = fs.mkdtempSync(
        path.join(os.tmpdir(), 'oak-mp-xml-vscode-test-')
    );
    const fakeOakCliRoot = path.join(
        workspacePath,
        'node_modules',
        '@xuchangzju',
        'oak-cli'
    );
    fs.mkdirSync(
        path.join(fakeOakCliRoot, 'lib', 'vscode', 'wechatMpTypeScript'),
        { recursive: true }
    );
    fs.mkdirSync(
        path.join(fakeOakCliRoot, 'lib', 'vscode', 'wechatMpShared'),
        { recursive: true }
    );
    fs.writeFileSync(
        path.join(fakeOakCliRoot, 'package.json'),
        JSON.stringify({
            name: '@xuchangzju/oak-cli',
            version: '0.0.0-incompatible-workspace-fixture',
            exports: {
                './package.json': './package.json',
                './wechat-mp/runtime': './lib/vscode/wechatMpTypeScript/index.js',
            },
        }, null, 2),
        'utf8'
    );
    fs.writeFileSync(
        path.join(fakeOakCliRoot, 'lib', 'vscode', 'wechatMpTypeScript', 'index.js'),
        'throw new Error("workspace Oak CLI runtime must not be loaded");\n',
        'utf8'
    );
    const pagePath = path.join(
        workspacePath,
        'src',
        'pages',
        'diagnostics'
    );
    fs.mkdirSync(pagePath, { recursive: true });
    createEntityDiagnosticsFixture(workspacePath, 'root');
    createComponentCreationDependencyFixture(workspacePath, 'root');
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
            '<t-cell title="Home" arrow />',
            '<generic-picker genericValue="{{visible}}" />',
            '<swiper circular="{{hotelGroups.length > 1}}" bindchange="onHotelChange" />',
            '<image src="./assets/photo.png" mode="aspectFit" />',
            ...(options.performance ? [
                '<view><oak-card /></view>',
                '<import src="./templates/performance-card.wxml" />',
                '<template is="performance-card" data="{{title: summary}}" />',
            ] : []),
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
            '        usingComponents: {',
            "            't-cell': 'tdesign-miniprogram/cell/cell',",
            '        },',
            '        componentGenerics: {',
            "            'generic-picker': { default: '../../components/genericPicker/index' },",
            '        },',
            '    },',
            '});',
            '',
        ].join('\n'),
        'utf8'
    );
    const tDesignRoot = path.join(
        workspacePath,
        'node_modules',
        'tdesign-miniprogram'
    );
    fs.mkdirSync(
        path.join(tDesignRoot, 'miniprogram_dist', 'cell'),
        { recursive: true }
    );
    fs.writeFileSync(
        path.join(tDesignRoot, 'package.json'),
        JSON.stringify({
            name: 'tdesign-miniprogram',
            version: '1.15.3-host-fixture',
            miniprogram: 'miniprogram_dist',
        }, null, 2),
        'utf8'
    );
    fs.writeFileSync(
        path.join(tDesignRoot, 'miniprogram_dist', 'cell', 'cell.js'),
        [
            "import props from './props';",
            'export default class Cell {',
            '    constructor() {',
            '        this.properties = props;',
            '    }',
            '    onClick(detail) {',
            "        this.triggerEvent('click', detail);",
            '    }',
            '}',
            '',
        ].join('\n'),
        'utf8'
    );
    fs.writeFileSync(
        path.join(tDesignRoot, 'miniprogram_dist', 'cell', 'props.js'),
        [
            'const props = {',
            "    align: { type: String, value: 'middle' },",
            '    arrow: { type: null, value: false },',
            '    description: { type: String },',
            '    title: { type: String },',
            '};',
            'export default props;',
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
            'declare global { namespace React { interface ReactElement { type: string } type ReactNode = string | number | bigint | boolean | ReactElement | Iterable<ReactNode> | Promise<ReactNode> | null | undefined; } namespace JSX { interface IntrinsicElements { div: any; span: any; button: any } } }',
            'type EntitySchema<ED, T> = T extends keyof ED ? ED[T] extends { Schema: infer Schema } ? Schema : never : never;',
            'export type OakComponentOption<IsList extends boolean, ED, T, Cxt, FrontCxt, AD, FD, FormedData, TData, TProperty, TMethod, EMethod = {}> = {',
            '    entity?: T;',
            '    isList?: IsList;',
            '    data?: TData;',
            '    properties?: TProperty;',
            '    formData?: (input: { data: IsList extends true ? Array<EntitySchema<ED, T>> : EntitySchema<ED, T> }) => FormedData;',
            '    methods?: TMethod;',
            '} & ThisType<TMethod & { t(key: string, params?: Record<string, string>): string }>;',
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
            '    menuEmpty?: React.ReactNode;',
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
            '        menuEmpty: undefined as React.ReactNode | undefined,',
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
            "        formatLabel() { return this.t('componentTitle'); },",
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
            "import Styles from './web.module.less';",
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
            '    data.menuEmpty;',
            '    methods.setCount(data.count);',
            '    methods.submitHotel({ name: data.shared });',
            "    const translated = t('renderTitle');",
            '    const rootStyle = Styles.container;',
            '    const nestedRootStyle = Styles.container2;',
            '    const invalidRootStyle = Styles.list;',
            '    Styles.missing;',
            '    data.missing;',
            '    void translated;',
            '    return (',
            '        <div className={Styles.container2}>',
            '            <div className={Styles.list}>',
            '                <span className={Styles.name} />',
            '                <div className={Styles.avatar}>',
            '                    <span className={Styles.noData} />',
            '                </div>',
            '            </div>',
            '            <button className={Styles.btns} />',
            '            <span className={Styles.name} />',
            '        </div>',
            '        <div className={Styles.sharedRoot}>',
            '            <span className={Styles.sharedChild} />',
            '        </div>',
            '        <div className={Styles.aliasedRoot}>',
            '            <span className={Styles.aliasedChild} />',
            '        </div>',
            '    );',
            '}',
            '',
        ].join('\n'),
        'utf8'
    );
    fs.writeFileSync(
        path.join(renderProbePath, 'web.module.less'),
        [
            '@import "./shared.module.less";',
            '.container {',
            '    display: flex;',
            '    align-items: center;',
            '}',
            '.container { color: red; }',
            '.container2 {',
            '    height: 100%;',
            '    .list {',
            '        flex: 1;',
            '        .name { color: var(--oak-color-primary); }',
            '        .avatar { font-size: 24px; }',
            '    }',
            '    .btns { display: flex; }',
            '}',
            '.noData { margin-bottom: 10px; }',
            '',
        ].join('\n'),
        'utf8'
    );
    const reusablePackageRoot = `${workspacePath}-general-source`;
    const linkedReusablePackageRoot = path.join(
        workspacePath,
        'node_modules',
        '@fixture',
        'general'
    );
    fs.mkdirSync(path.dirname(linkedReusablePackageRoot), { recursive: true });
    fs.mkdirSync(reusablePackageRoot, { recursive: true });
    fs.symlinkSync(
        reusablePackageRoot,
        linkedReusablePackageRoot,
        'junction'
    );
    const reusablePackagePath = path.join(
        reusablePackageRoot,
        'components',
        'reusable'
    );
    fs.mkdirSync(reusablePackagePath, { recursive: true });
    fs.writeFileSync(
        path.join(reusablePackageRoot, 'package.json'),
        JSON.stringify({
            module: 'es/index',
            name: '@fixture/general',
            version: '1.0.0',
        }, null, 2),
        'utf8'
    );
    fs.writeFileSync(
        path.join(reusablePackagePath, 'index.d.ts'),
        [
            'export type ReusedExternalProps = { title?: string };',
            'declare const OakComponent: (props: ReusedExternalProps) => unknown;',
            'export default OakComponent;',
            '',
        ].join('\n'),
        'utf8'
    );
    fs.writeFileSync(
        path.join(reusablePackagePath, 'web.d.ts'),
        [
            "import type { WebComponentProps } from 'oak-frontend-base';",
            'export type ReusedEntityDict = { declarationOnly: { Schema: { id: string } } };',
            'export default function Render(props: WebComponentProps<',
            '    ReusedEntityDict,',
            "    'declarationOnly',",
            '    false,',
            '    { declarationOnly: true },',
            '    {}',
            '>): unknown;',
            '',
        ].join('\n'),
        'utf8'
    );
    const reusableSourcePath = path.join(
        reusablePackageRoot,
        'src',
        'components',
        'reusable'
    );
    fs.mkdirSync(reusableSourcePath, { recursive: true });
    fs.mkdirSync(
        path.join(reusablePackageRoot, 'es'),
        { recursive: true }
    );
    fs.writeFileSync(
        path.join(reusablePackageRoot, 'es', 'framework.d.ts'),
        [
            'export type OakComponentOption<IsList extends boolean, ED, T, Cxt, FrontCxt, AD, FD, FormedData, TData, TProperty, TMethod, EMethod = {}> = {',
            '    entity?: T; isList?: IsList; data?: TData; properties?: TProperty;',
            '    formData?: () => FormedData; methods?: TMethod;',
            '};',
            'export declare function OakComponent<IsList extends boolean, ED, T, Cxt, FrontCxt, AD, FD, FormedData, TData, TProperty, TMethod, EMethod = {}>(options: OakComponentOption<IsList, ED, T, Cxt, FrontCxt, AD, FD, FormedData, TData, TProperty, TMethod, EMethod>): unknown;',
            '',
        ].join('\n'),
        'utf8'
    );
    fs.writeFileSync(
        path.join(reusableSourcePath, 'index.ts'),
        [
            "import { OakComponent } from '../../framework';",
            'type ReusedEntityDict = { reused: { Schema: { id: string; name: string } } };',
            'type ReusedData = { reusedCount: number };',
            'type ReusedProperties = { reusedEnabled?: boolean };',
            'type ReusedMethods = { submitReused(value: string): Promise<number>; resetReused(): void };',
            'export default OakComponent<false, ReusedEntityDict, "reused", {}, {}, {}, {}, { reusedSummary: string }, ReusedData, ReusedProperties, ReusedMethods>({',
            "    entity: 'reused',",
            '    isList: false,',
            '    data: { reusedCount: 1 },',
            '    properties: { reusedEnabled: false },',
            "    formData: () => ({ reusedSummary: 'ready' }),",
            '    methods: {',
            '        async submitReused(value: string) { return value.length; },',
            '        resetReused() {},',
            '    },',
            '});',
            '',
        ].join('\n'),
        'utf8'
    );
    const reusedRenderPath = path.join(
        workspacePath,
        'src',
        'components',
        'reusedRender'
    );
    fs.mkdirSync(reusedRenderPath, { recursive: true });
    fs.writeFileSync(
        path.join(reusedRenderPath, 'index.ts'),
        [
            "import OakComponent from '@fixture/general/components/reusable';",
            'export default OakComponent;',
            '',
        ].join('\n'),
        'utf8'
    );
    fs.writeFileSync(
        path.join(reusedRenderPath, 'web.tsx'),
        [
            'export default function Render(props) {',
            '    props.data.reusedCount.toFixed();',
            '    props.data.reusedSummary.toUpperCase();',
            '    props.data.reusedEnabled?.valueOf();',
            '    props.methods.submitReused(props.data.reusedSummary);',
            '    props.methods.resetReused();',
            '    props.data.missingReused;',
            '    return null;',
            '}',
            '',
        ].join('\n'),
        'utf8'
    );
    fs.writeFileSync(
        path.join(reusedRenderPath, 'tsconfig.json'),
        JSON.stringify({
            compilerOptions: {
                declaration: true,
                jsx: 'preserve',
                module: 'esnext',
                moduleResolution: 'bundler',
                outDir: './out',
                rootDir: '.',
                skipLibCheck: true,
                strict: true,
                target: 'esnext',
            },
            include: ['index.ts', 'web.tsx'],
        }, null, 2),
        'utf8'
    );
    fs.writeFileSync(
        path.join(reusedRenderPath, 'index.xml'),
        '<view>{{reusedCount}} {{reusedSummary}} {{missingReusedXml}}</view>\n',
        'utf8'
    );
    fs.writeFileSync(
        path.join(workspacePath, 'src', 'native-styles.d.ts'),
        [
            "declare module 'react-native' {",
            '    export interface ViewStyle { display?: \'flex\' | \'none\'; gap?: number; }',
            '    export interface TextStyle { color?: string; }',
            '    export interface ImageStyle { resizeMode?: \'cover\'; }',
            '    export type StyleProp<T> = T | null | false | ReadonlyArray<StyleProp<T>>;',
            '    export interface ViewProps { style?: StyleProp<ViewStyle>; }',
            '    export interface TextProps { style?: StyleProp<TextStyle>; }',
            '    export interface ImageProps { style?: StyleProp<ImageStyle>; }',
            '    export function View(props: ViewProps): any;',
            '    export function Text(props: TextProps): any;',
            '    export function Image(props: ImageProps): any;',
            '}',
            "declare module '*.scss' {",
            '    const styles: Readonly<Record<string, string>>;',
            '    export default styles;',
            '}',
            '',
        ].join('\n'),
        'utf8'
    );
    fs.writeFileSync(
        path.join(renderProbePath, 'render.native.tsx'),
        [
            "import { Image, Text, View } from 'react-native';",
            "import Styles from './render.native.scss';",
            'export default function Render(props) {',
            '    props.data.count.toFixed();',
            '    Styles.missing;',
            '    return (',
            '        <View style={Styles.form}>',
            '            <Text style={Styles.label}>Native</Text>',
            '            <Image style={Styles.icon} />',
            '            <View style={Styles.shared} />',
            '        </View>',
            '    );',
            '}',
            '',
        ].join('\n'),
        'utf8'
    );
    fs.writeFileSync(
        path.join(renderProbePath, '_native-shared.scss'),
        [
            '$shared-color: #334455;',
            '.shared { display: flex; }',
            '',
        ].join('\n'),
        'utf8'
    );
    fs.writeFileSync(
        path.join(renderProbePath, 'render.native.scss'),
        [
            "@use './native-shared';",
            '$spacing: 18px;',
            '.form { display: flex; gap: $spacing; }',
            '.label { color: native-shared.$shared-color; }',
            '.icon { resize-mode: cover; }',
            '.hyphen-class { display: flex; }',
            '.container {',
            '    .nested { color: red; }',
            '}',
            '',
        ].join('\n'),
        'utf8'
    );
    fs.writeFileSync(
        path.join(renderProbePath, 'shared.module.less'),
        [
            '@import "@fixture-theme/palette.less";',
            '.sharedClass { justify-content: center; }',
            '.sharedRoot {',
            '    .sharedChild { justify-content: center; }',
            '}',
            '',
        ].join('\n'),
        'utf8'
    );
    fs.mkdirSync(path.join(renderProbePath, 'locales'), { recursive: true });
    fs.writeFileSync(
        path.join(renderProbePath, 'locales', 'zh_CN.json'),
        JSON.stringify({ componentTitle: '组件标题', renderTitle: '渲染标题' }, null, 2),
        'utf8'
    );
    fs.writeFileSync(
        path.join(renderProbePath, 'locales', 'en_US.json'),
        JSON.stringify({ componentTitle: 'Component title', renderTitle: 'Render title' }, null, 2),
        'utf8'
    );
    const fixtureThemePath = path.join(workspacePath, 'src', 'fixture-theme');
    fs.mkdirSync(fixtureThemePath, { recursive: true });
    fs.writeFileSync(
        path.join(fixtureThemePath, 'palette.less'),
        '.aliasedRoot { .aliasedChild { color: purple; } }\n',
        'utf8'
    );
    const selectorProbePath = path.join(
        workspacePath,
        'src',
        'components',
        'selectorProbe'
    );
    fs.mkdirSync(selectorProbePath, { recursive: true });
    fs.writeFileSync(
        path.join(selectorProbePath, 'index.ts'),
        [
            "import { OakComponent } from '../renderProbe/renderFramework';",
            "type EntityDict = { selectorProbe: { Schema: { id: string } } };",
            'type SelectorData = { condition: boolean };',
            "export default OakComponent<false, EntityDict, 'selectorProbe', {}, {}, {}, {}, {}, SelectorData, {}, {}>({",
            "    entity: 'selectorProbe' as const,",
            '    isList: false as const,',
            '    data: { condition: true },',
            '});',
            '',
        ].join('\n'),
        'utf8'
    );
    fs.writeFileSync(
        path.join(selectorProbePath, 'web.tsx'),
        [
            "import Styles from './web.module.less';",
            'export default function Render(props) {',
            '    const { condition } = props.data;',
            '    return <>',
            '        <div data-case="compound-parent-valid" className={`${Styles.compoundRoot} ${Styles.compoundActive}`}>',
            '            <span data-case="compound-valid" className={Styles.compoundChild} />',
            '        </div>',
            '        <div data-case="compound-parent-invalid" className={Styles.compoundRoot}>',
            '            <span data-case="compound-invalid" className={Styles.compoundChild} />',
            '        </div>',
            '        <div data-case="direct-parent" className={Styles.directRoot}>',
            '            <span data-case="direct-valid" className={Styles.directChild} />',
            '            <div><span data-case="direct-invalid" className={Styles.directChild} /></div>',
            '        </div>',
            '        <div data-case="adjacent-parent-valid">',
            '            <span className={Styles.left} />',
            '            <span data-case="adjacent-valid" className={Styles.right} />',
            '        </div>',
            '        <div data-case="adjacent-parent-invalid">',
            '            <span className={Styles.left} />',
            '            <span />',
            '            <span data-case="adjacent-invalid" className={Styles.right} />',
            '        </div>',
            '        <div data-case="sibling-parent">',
            '            <span className={Styles.lead} />',
            '            <span />',
            '            <span data-case="sibling-valid" className={Styles.follower} />',
            '        </div>',
            '        <div data-case="branch-parent" className={condition ? Styles.branchA : Styles.branchB}>',
            '            <span data-case="branch-common-valid" className={Styles.commonChild} />',
            '            <span data-case="branch-a-invalid" className={Styles.aOnly} />',
            '        </div>',
            '        <div data-case="global-parent" className={Styles.card}>',
            '            <span data-case="global-child" className={Styles.noData} />',
            '        </div>',
            '        <div className={Styles.articleRoot}>',
            "            <span data-case=\"element-access-valid\" className={`${Styles.article} ${Styles['article-selected']}`} />",
            '        </div>',
            '        <span data-case="camel-valid" className={Styles.hyphenClass} />',
            '    </>;',
            '}',
            '',
        ].join('\n'),
        'utf8'
    );
    fs.writeFileSync(
        path.join(selectorProbePath, 'web.module.less'),
        [
            '.compoundRoot.compoundActive { .compoundChild { color: red; } }',
            '.directRoot { > .directChild { color: blue; } }',
            '.left + .right { color: green; }',
            '.lead ~ .follower { color: purple; }',
            '.branchA { .commonChild { display: block; } .aOnly { display: block; } }',
            '.branchB { .commonChild { display: block; } .bOnly { display: block; } }',
            '.card :global(.ant-card-head) { min-height: 40px; }',
            '.articleRoot {',
            '    .article {',
            '        display: block;',
            '        &-selected { color: red; }',
            '    }',
            '}',
            '.hyphen-class { display: inline-flex; }',
            '.noData { margin-bottom: 10px; }',
            '',
        ].join('\n'),
        'utf8'
    );
    const helperScopeProbePath = path.join(
        workspacePath,
        'src',
        'components',
        'helperScopeProbe'
    );
    fs.mkdirSync(helperScopeProbePath, { recursive: true });
    fs.writeFileSync(
        path.join(helperScopeProbePath, 'index.ts'),
        [
            "import { OakComponent } from '../renderProbe/renderFramework';",
            "type EntityDict = { helperScopeProbe: { Schema: { id: string } } };",
            "export default OakComponent<false, EntityDict, 'helperScopeProbe', {}, {}, {}, {}, {}, {}, {}, {}>({",
            "    entity: 'helperScopeProbe' as const,",
            '    isList: false as const,',
            '});',
            '',
        ].join('\n'),
        'utf8'
    );
    fs.writeFileSync(
        path.join(helperScopeProbePath, 'web.tsx'),
        [
            "import Styles from './web.module.less';",
            'function Leaf() {',
            '    return <span data-case="nested-valid" className={Styles.nestedChild} />;',
            '}',
            'function Middle() {',
            '    return <Leaf />;',
            '}',
            'function DirectHelper() {',
            '    return <span data-case="direct-helper-valid" className={Styles.directChild} />;',
            '}',
            'const ArrowHelper = () => (',
            '    <span data-case="arrow-valid" className={Styles.child} />',
            ');',
            'function MixedHelper() {',
            '    return <span data-case="mixed-invalid" className={Styles.mixedChild} />;',
            '}',
            'function makeItem() {',
            '    return <span data-case="call-valid" className={Styles.callChild} />;',
            '}',
            'export default function Render(props) {',
            '    void props;',
            '    const BtnPart2 = [] as any[];',
            '    BtnPart2.push(<span data-case="array-item-valid" className={Styles.btnItem} />);',
            '    BtnPart2.push(<span data-case="array-wechat-valid" className={Styles.btnWechatPay} />);',
            '    const MixedParts = [] as any[];',
            '    MixedParts.push(<span data-case="array-mixed-invalid" className={Styles.mixedArrayChild} />);',
            '    return <>',
            '        <div className={Styles.root}>',
            '            <Middle />',
            '            <ArrowHelper />',
            '            {makeItem()}',
            '            <MixedHelper />',
            '        </div>',
            '        <div className={Styles.directRoot}>',
            '            <DirectHelper />',
            '        </div>',
            '        <div className={Styles.btn}>{BtnPart2}</div>',
            '        <div className={Styles.btn}>{MixedParts}</div>',
            '        <div>{MixedParts}</div>',
            '        <MixedHelper />',
            '    </>;',
            '}',
            '',
        ].join('\n'),
        'utf8'
    );
    fs.writeFileSync(
        path.join(helperScopeProbePath, 'web.module.less'),
        [
            '.root {',
            '    .nestedChild { color: red; }',
            '    .child { color: blue; }',
            '    .callChild { color: green; }',
            '    .mixedChild { color: orange; }',
            '}',
            '.directRoot > .directChild { display: block; }',
            '.btn {',
            '    .btnItem { display: flex; }',
            '    .btnWechatPay { color: white; }',
            '    .mixedArrayChild { display: block; }',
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
    fs.mkdirSync(path.join(pagePath, 'templates'), { recursive: true });
    fs.writeFileSync(
        path.join(pagePath, 'templates', 'performance-card.wxml'),
        '<template name="performance-card"><view>{{title}}</view></template>\n',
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
                baseUrl: '.',
                jsx: 'preserve',
                module: 'esnext',
                moduleResolution: 'bundler',
                skipLibCheck: true,
                strict: true,
                target: 'esnext',
                paths: {
                    '@fixture-theme/*': ['src/fixture-theme/*'],
                },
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
            createEntityDiagnosticsFixture(
                projectRoot,
                projectName === 'alpha' ? 'valid' : 'invalid'
            );
            createComponentCreationDependencyFixture(projectRoot, projectName);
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
                    `            '${projectName}-child': '@project/components/child/index',`,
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
            const dependencyChildPath = path.join(
                projectRoot,
                'node_modules',
                'oak-general-business',
                'src',
                'components',
                'child'
            );
            fs.mkdirSync(dependencyChildPath, { recursive: true });
            fs.writeFileSync(
                path.join(dependencyChildPath, 'index.ts'),
                [
                    "import { OakComponent } from 'oak-frontend-base';",
                    'export default OakComponent({',
                    '    data: {},',
                    '    properties: {',
                    "        dependencyOnly: '',",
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
                    "type NestedMethods = { translateProbe(): string };",
                    "export default OakComponent<false, EntityDict, 'nested', {}, {}, {}, {}, {}, { nestedValue: number }, {}, NestedMethods>({",
                    "    entity: 'nested' as const,",
                    '    isList: false as const,',
                    '    data: { nestedValue: 1 },',
                    '    methods: {',
                    "        translateProbe() { return this.t('shared'); },",
                    '    },',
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
                    components: [
                        {
                            tagName: `${projectName}-card`,
                            componentKind: 'native',
                            props: [],
                        },
                        {
                            tagName: `${projectName}-child`,
                            componentKind: 'oak',
                            sourcePath: path.join(dependencyChildPath, 'index.ts'),
                            props: [{ name: 'dependencyOnly', type: 'string' }],
                        },
                    ],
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
            'export type Pagination = Record<string, unknown>;',
            'export type OakComponentData<ED, T> = { oakFullpath: string; oakLoading: boolean; oakExecuting: boolean };',
            'export type OakCommonComponentMethods<ED, T> = Record<string, (...args: unknown[]) => unknown>;',
            'export type OakListComponentMethods<ED, T> = Record<string, (...args: unknown[]) => unknown>;',
            'export type OakSingleComponentMethods<ED, T> = Record<string, (...args: unknown[]) => unknown>;',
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
    return workspacePath;
}

async function main() {
    const projectRoot = path.resolve(__dirname, '..', '..');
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
    const performanceReportPath = process.env.OAK_MP_XML_TEST_PERFORMANCE_REPORT || path.join(
        projectRoot,
        'node_modules',
        '.cache',
        'oak-assistant-performance',
        'latest.json'
    );
    const locale = process.env.OAK_MP_XML_TEST_LOCALE;
    const workspaces = existingWorkspace
        ? [{ path: existingWorkspace, typeScriptFallback: false, multipleProjects: false }]
        : performance
            ? [{
                path: createTestWorkspace({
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
                    rootProjectOnly: true,
                    multipleProjects: true,
                }),
                typeScriptFallback: false,
                multipleProjects: true,
            },
            {
                path: createTestWorkspace({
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
                    OAK_MP_XML_TEST_WORKSPACE: workspace.path,
                    OAK_MP_XML_TEST_MULTI_PROJECT: workspace.multipleProjects ? '1' : '',
                    OAK_MP_XML_TEST_DOCUMENT: process.env.OAK_MP_XML_TEST_DOCUMENT,
                    OAK_MP_XML_TEST_TYPESCRIPT_FALLBACK:
                        workspace.typeScriptFallback ? '1' : '',
                    OAK_MP_XML_TEST_PERFORMANCE: performance ? '1' : '',
                    OAK_MP_XML_TEST_PERFORMANCE_REPORT: performance
                        ? performanceReportPath
                        : '',
                    OAK_MP_XML_TEST_LOCALE: locale || '',
                    OAK_MP_XML_TEST_REAL_ENTITIES:
                        process.env.OAK_MP_XML_TEST_REAL_ENTITIES || '',
                    OAK_RUNTIME_CONTEXT_HOST_TEST:
                        process.env.OAK_RUNTIME_CONTEXT_HOST_TEST || '',
                    OAK_RUNTIME_CONTEXT_HOST_EXPECT_2416:
                        process.env.OAK_RUNTIME_CONTEXT_HOST_EXPECT_2416 || '',
                },
                launchArgs: [
                    workspace.path,
                    '--disable-extensions',
                    '--skip-release-notes',
                    '--skip-welcome',
                    ...(locale ? [`--locale=${locale}`] : []),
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
                fs.rmSync(`${workspace.path}-general-source`, {
                    force: true,
                    recursive: true,
                });
            });
        }
    }
}

if (require.main === module || (!require.main && process.env.OAK_VSCODE_TEST_VERSION)) {
    main().catch((error) => {
        console.error(error);
        process.exitCode = 1;
    });
}

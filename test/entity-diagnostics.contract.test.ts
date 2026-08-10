import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { performance } from 'node:perf_hooks';
import test from 'node:test';
import * as ts from 'typescript';
import {
    ENTITY_DIAGNOSTIC_CODES,
    analyzeEntityProject,
    collectEntityExternalFiles,
    createEntityDiagnosticsLanguageService,
    getEntityProjectRoot,
} from '../typescript-plugin/entityDiagnostics';
import { initializeI18n } from '../typescript-plugin/i18n';

type FileMap = Record<string, string>;

function createProject(files: FileMap) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oak-entity-diagnostics-'));
    const runtimePath = path.join(root, 'src', 'entity-runtime.ts');
    const entitiesPath = path.join(root, 'src', 'entities');
    fs.mkdirSync(entitiesPath, { recursive: true });
    fs.writeFileSync(runtimePath, [
        'export interface EntityShape { id: String<36>; }',
        'export type String<L extends number> = string;',
        'export type Text = string;',
        'export type Object = Record<string, unknown>;',
        'export type EntityDesc<S> = unknown;',
        'export type ActionDef<A, S> = { actions: readonly A[]; states: readonly S[] };',
        '',
    ].join('\n'), 'utf8');
    const entityFiles = Object.entries(files).map(([name, source]) => {
        const filePath = path.join(entitiesPath, `${name}.ts`);
        fs.writeFileSync(filePath, `${source.trim()}\n`, 'utf8');
        return filePath;
    });
    const program = ts.createProgram(
        [runtimePath, ...entityFiles],
        {
            module: ts.ModuleKind.CommonJS,
            moduleResolution: ts.ModuleResolutionKind.Node10,
            noEmit: true,
            strict: true,
            target: ts.ScriptTarget.ES2022,
        }
    );
    const analysis = analyzeEntityProject(ts, program, root);
    return {
        analysis,
        dispose: () => fs.rmSync(root, { force: true, recursive: true }),
        entityFiles,
        program,
        root,
    };
}

function diagnosticsFor(
    project: ReturnType<typeof createProject>,
    entity: string
) {
    const fileName = project.entityFiles.find((candidate) => (
        path.basename(candidate) === `${entity}.ts`
    ));
    assert.ok(fileName, `Missing fixture entity ${entity}`);
    const key = process.platform === 'win32'
        ? path.normalize(fileName).toLowerCase()
        : path.normalize(fileName);
    return project.analysis.diagnosticsByFile.get(key) || [];
}

function codes(diagnostics: readonly ts.Diagnostic[]) {
    return new Set(diagnostics.map((diagnostic) => diagnostic.code));
}

const imports = "import type { ActionDef, EntityDesc, EntityShape, String, Text, Object } from '../entity-runtime';";

test('recognizes only direct src/entities TypeScript files', () => {
    assert.equal(
        getEntityProjectRoot(path.join('D:', 'work', 'app', 'src', 'entities', 'User.ts')),
        path.join('D:', 'work', 'app')
    );
    assert.equal(getEntityProjectRoot(path.join('D:', 'work', 'app', 'src', 'entities', 'nested', 'User.ts')), undefined);
    assert.equal(getEntityProjectRoot(path.join('D:', 'work', 'app', 'src', 'components', 'User.ts')), undefined);
    assert.equal(getEntityProjectRoot(path.join('D:', 'work', 'app', 'src', 'entities', 'User.d.ts')), undefined);
});

test('adds direct src/entities files only to inferred tsserver projects', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oak-entity-external-files-'));
    const entitiesPath = path.join(root, 'src', 'entities');
    fs.mkdirSync(path.join(entitiesPath, 'nested'), { recursive: true });
    fs.writeFileSync(path.join(entitiesPath, 'One.ts'), 'export interface Schema {}\n', 'utf8');
    fs.writeFileSync(path.join(entitiesPath, 'Two.tsx'), 'export interface Schema {}\n', 'utf8');
    fs.writeFileSync(path.join(entitiesPath, 'Types.d.ts'), 'export interface Schema {}\n', 'utf8');
    fs.writeFileSync(path.join(entitiesPath, 'nested', 'Ignored.ts'), 'export interface Schema {}\n', 'utf8');
    try {
        const project = {
            projectKind: ts.server.ProjectKind.Inferred,
            getCurrentDirectory: () => root,
            getFileNames: () => [],
        } as unknown as ts.server.Project;
        const files = collectEntityExternalFiles(ts, project).map((fileName) => path.basename(fileName)).sort();
        assert.deepEqual(files, ['One.ts', 'Two.tsx']);
        const configuredProject = {
            projectKind: ts.server.ProjectKind.Configured,
            getCurrentDirectory: () => root,
            getFileNames: () => [path.join(entitiesPath, 'One.ts')],
        } as unknown as ts.server.Project;
        assert.deepEqual(
            collectEntityExternalFiles(ts, configuredProject).map((fileName) => path.basename(fileName)).sort(),
            []
        );
    } finally {
        fs.rmSync(root, { force: true, recursive: true });
    }
});

test('accepts valid inherited entities and inherited locale labels', () => {
    const project = createProject({
        Base: `
            ${imports}
            export interface Schema extends EntityShape { code: String<16>; kind: 'a' | 'b'; }
            export const entityDesc: EntityDesc<Schema> = { locales: {
                zh_CN: { attr: { code: '编码', kind: '类型' }, v: { kind: { a: '甲', b: '乙' } } },
                en_US: { attr: { code: 'Code', kind: 'Kind' }, v: { kind: { a: 'A', b: 'B' } } },
            } };
        `,
        Child: `
            ${imports}
            import type { Schema as BaseSchema } from './Base';
            export interface Schema extends BaseSchema { title: String<32>; }
            export const entityDesc: EntityDesc<Schema> = { locales: {
                zh_CN: { attr: { title: '标题' } },
                en_US: { attr: { title: 'Title' } },
            } };
        `,
    });
    try {
        assert.deepEqual(diagnosticsFor(project, 'Base'), []);
        assert.deepEqual(diagnosticsFor(project, 'Child'), []);
    } finally {
        project.dispose();
    }
});

test('returns multiple independent Schema Action locale and index diagnostics together', () => {
    const project = createProject({
        Invalid: `
            ${imports}
            export interface Schema extends EntityShape {
                x: String<32>;
                entity: String<64>;
                entityId: String<80>;
                broken: 'ok' | '' | 'bad$' | 'thisLiteralNameIsFarTooLong';
            }
            export type PayAction = 'submit' | 'submit' | 'Bad' | 'thisActionNameIsFarTooLong';
            export type PayState = 'pending' | 'done';
            export const WrongActionDef: ActionDef<PayAction, PayState> = { actions: ['submit'], states: ['pending'] };
            export type Action = PayAction;
            export type Relation = 'owner' | 1;
            export const entityDesc: EntityDesc<Schema> = {
                locales: { zh_CN: { attr: { x: '错误' } } },
                indexes: [
                    { name: 'dup', attributes: [{ name: 'missing' }] },
                    { name: 'dup', attributes: [{ name: 'x' }] },
                ],
            };
        `,
    });
    try {
        const diagnostics = diagnosticsFor(project, 'Invalid');
        const actual = codes(diagnostics);
        for (const code of [
            ENTITY_DIAGNOSTIC_CODES.ATTRIBUTE_NAME,
            ENTITY_DIAGNOSTIC_CODES.ATTRIBUTE_TYPE,
            ENTITY_DIAGNOSTIC_CODES.REVERSE_POINTER,
            ENTITY_DIAGNOSTIC_CODES.ACTION_DEF,
            ENTITY_DIAGNOSTIC_CODES.ACTION_NAME,
            ENTITY_DIAGNOSTIC_CODES.RELATION,
            ENTITY_DIAGNOSTIC_CODES.LOCALE,
            ENTITY_DIAGNOSTIC_CODES.INDEX_ATTRIBUTE,
            ENTITY_DIAGNOSTIC_CODES.INDEX_CONFLICT,
        ]) {
            assert.ok(actual.has(code), `Expected diagnostic ${code}`);
        }
        assert.ok(diagnostics.length >= 10);
        assert.ok(diagnostics.every((diagnostic) => (diagnostic.length || 0) > 0));
    } finally {
        project.dispose();
    }
});

test('detects missing Schema and empty Schema independently', () => {
    const project = createProject({
        Missing: `export const note = 'missing';`,
        Empty: `
            ${imports}
            export interface Schema extends EntityShape {}
            export const entityDesc: EntityDesc<Schema> = { locales: { zh_CN: {}, en_US: {} } };
        `,
    });
    try {
        assert.ok(codes(diagnosticsFor(project, 'Missing')).has(ENTITY_DIAGNOSTIC_CODES.MISSING_SCHEMA));
        assert.ok(codes(diagnosticsFor(project, 'Empty')).has(ENTITY_DIAGNOSTIC_CODES.EMPTY_ENTITY));
    } finally {
        project.dispose();
    }
});

test('detects inheritance cycles but deduplicates a shared diamond ancestor', () => {
    const project = createProject({
        Root: `
            ${imports}
            export interface Schema extends EntityShape { root: String<8>; }
            export const entityDesc: EntityDesc<Schema> = { locales: { zh_CN: { attr: { root: '根' } }, en_US: { attr: { root: 'Root' } } } };
        `,
        Left: `
            ${imports}
            import type { Schema as RootSchema } from './Root';
            export interface Schema extends RootSchema { left: String<8>; }
            export const entityDesc: EntityDesc<Schema> = { locales: { zh_CN: { attr: { left: '左' } }, en_US: { attr: { left: 'Left' } } } };
        `,
        Right: `
            ${imports}
            import type { Schema as RootSchema } from './Root';
            export interface Schema extends RootSchema { right: String<8>; }
            export const entityDesc: EntityDesc<Schema> = { locales: { zh_CN: { attr: { right: '右' } }, en_US: { attr: { right: 'Right' } } } };
        `,
        Diamond: `
            ${imports}
            import type { Schema as LeftSchema } from './Left';
            import type { Schema as RightSchema } from './Right';
            export interface Schema extends LeftSchema, RightSchema { local: String<8>; }
            export const entityDesc: EntityDesc<Schema> = { locales: { zh_CN: { attr: { local: '本地' } }, en_US: { attr: { local: 'Local' } } } };
        `,
        CycleA: `
            ${imports}
            import type { Schema as CycleBSchema } from './CycleB';
            export interface Schema extends CycleBSchema { attrA: String<8>; }
            export const entityDesc: EntityDesc<Schema> = { locales: { zh_CN: { attr: { attrA: '甲' } }, en_US: { attr: { attrA: 'A' } } } };
        `,
        CycleB: `
            ${imports}
            import type { Schema as CycleASchema } from './CycleA';
            export interface Schema extends CycleASchema { attrB: String<8>; }
            export const entityDesc: EntityDesc<Schema> = { locales: { zh_CN: { attr: { attrB: '乙' } }, en_US: { attr: { attrB: 'B' } } } };
        `,
    });
    try {
        assert.equal(codes(diagnosticsFor(project, 'Diamond')).has(ENTITY_DIAGNOSTIC_CODES.ATTRIBUTE_CONFLICT), false);
        assert.ok(codes(diagnosticsFor(project, 'CycleA')).has(ENTITY_DIAGNOSTIC_CODES.INHERITANCE_CYCLE));
    } finally {
        project.dispose();
    }
});

test('detects conflicting multi-inheritance attributes and local redeclarations', () => {
    const project = createProject({
        Left: `
            ${imports}
            export interface Schema extends EntityShape { shared: String<8>; }
            export const entityDesc: EntityDesc<Schema> = { locales: { zh_CN: { attr: { shared: '左' } }, en_US: { attr: { shared: 'Left' } } } };
        `,
        Right: `
            ${imports}
            export interface Schema extends EntityShape { shared: String<16>; }
            export const entityDesc: EntityDesc<Schema> = { locales: { zh_CN: { attr: { shared: '右' } }, en_US: { attr: { shared: 'Right' } } } };
        `,
        Conflict: `
            ${imports}
            import type { Schema as LeftSchema } from './Left';
            import type { Schema as RightSchema } from './Right';
            export interface Schema extends LeftSchema, RightSchema { shared: String<32>; }
            export const entityDesc: EntityDesc<Schema> = { locales: { zh_CN: { attr: { shared: '本地' } }, en_US: { attr: { shared: 'Local' } } } };
        `,
    });
    try {
        assert.ok(codes(diagnosticsFor(project, 'Conflict')).has(ENTITY_DIAGNOSTIC_CODES.ATTRIBUTE_CONFLICT));
    } finally {
        project.dispose();
    }
});

test('accepts reverse arrays without requiring dynamic entity/entityId pointers', () => {
    const project = createProject({
        GoodPointer: `
            ${imports}
            export interface Schema extends EntityShape { entity: String<32>; entityId: String<64>; value: String<8>; }
            export const entityDesc: EntityDesc<Schema> = { locales: { zh_CN: { attr: { entity: '对象', entityId: '对象ID', value: '值' } }, en_US: { attr: { entity: 'Entity', entityId: 'Entity ID', value: 'Value' } } } };
        `,
        BadPointer: `
            ${imports}
            export interface Schema extends EntityShape { value: String<8>; }
            export const entityDesc: EntityDesc<Schema> = { locales: { zh_CN: { attr: { value: '值' } }, en_US: { attr: { value: 'Value' } } } };
        `,
        Owner: `
            ${imports}
            import type { Schema as GoodSchema } from './GoodPointer';
            import type { Schema as BadSchema } from './BadPointer';
            export interface Schema extends EntityShape { good: Array<GoodSchema>; bad: Array<BadSchema>; }
            export const entityDesc: EntityDesc<Schema> = { locales: { zh_CN: { attr: { good: '好', bad: '坏' } }, en_US: { attr: { good: 'Good', bad: 'Bad' } } } };
        `,
    });
    try {
        const diagnostics = diagnosticsFor(project, 'Owner');
        assert.equal(diagnostics.some((diagnostic) => (
            diagnostic.code === ENTITY_DIAGNOSTIC_CODES.REVERSE_TARGET
            || diagnostic.code === ENTITY_DIAGNOSTIC_CODES.REVERSE_ARRAY
        )), false);
    } finally {
        project.dispose();
    }
});

test('treats bracket arrays of primitives and local value types as stored attributes', () => {
    const project = createProject({
        ArrayValues: `
            ${imports}
            type Preference = { name: string };
            export interface Schema extends EntityShape {
                names: string[];
                preferences?: Preference[];
            }
            export const entityDesc: EntityDesc<Schema> = { locales: {
                zh_CN: { attr: { names: '名称', preferences: '偏好' } },
                en_US: { attr: { names: 'Names', preferences: 'Preferences' } },
            } };
        `,
    });
    try {
        const diagnostics = diagnosticsFor(project, 'ArrayValues');
        assert.equal(diagnostics.some((diagnostic) => (
            diagnostic.code === ENTITY_DIAGNOSTIC_CODES.REVERSE_ARRAY
            || diagnostic.code === ENTITY_DIAGNOSTIC_CODES.REVERSE_TARGET
        )), false);
    } finally {
        project.dispose();
    }
});

test('validates index structure indexable types and fulltext types', () => {
    const project = createProject({
        Indexed: `
            ${imports}
            export interface Schema extends EntityShape { title: String<32>; body: Text; config: Object; }
            export const entityDesc: EntityDesc<Schema> = {
                locales: { zh_CN: { attr: { title: '标题', body: '正文', config: '配置' } }, en_US: { attr: { title: 'Title', body: 'Body', config: 'Config' } } },
                indexes: [
                    { name: 'bodyNormal', attributes: [{ name: 'body' }] },
                    { name: 'configFulltext', attributes: [{ name: 'config' }], config: { type: 'fulltext' } },
                    { name: 'missing', attributes: [{ name: 'unknown' }] },
                ],
            };
        `,
    });
    try {
        const diagnostics = diagnosticsFor(project, 'Indexed').filter((diagnostic) => (
            diagnostic.code === ENTITY_DIAGNOSTIC_CODES.INDEX_ATTRIBUTE
        ));
        assert.equal(diagnostics.length, 3);
    } finally {
        project.dispose();
    }
});

test('adds ActionDef state attributes before empty-schema conflict and index checks', () => {
    const project = createProject({
        StateOnly: `
            ${imports}
            export interface Schema extends EntityShape {}
            export type IAction = 'start' | 'finish';
            export type IState = 'pending' | 'done';
            export const IActionDef: ActionDef<IAction, IState> = { actions: ['start'], states: ['pending'] };
            export type Action = IAction;
            export const entityDesc: EntityDesc<Schema> = {
                locales: {
                    zh_CN: { attr: {}, action: { start: '开始', finish: '结束' }, v: { iState: { pending: '等待', done: '完成' } } },
                    en_US: { attr: {}, action: { start: 'Start', finish: 'Finish' }, v: { iState: { pending: 'Pending', done: 'Done' } } },
                },
                indexes: [{ name: 'state', attributes: [{ name: 'iState' }] }],
            };
        `,
        StateConflict: `
            ${imports}
            export interface Schema extends EntityShape { iState: String<8>; }
            export type IAction = 'start' | 'finish';
            export type IState = 'pending' | 'done';
            export const IActionDef: ActionDef<IAction, IState> = { actions: ['start'], states: ['pending'] };
            export type Action = IAction;
            export const entityDesc: EntityDesc<Schema> = { locales: {
                zh_CN: { attr: { iState: '状态' }, action: { start: '开始', finish: '结束' }, v: { iState: { pending: '等待', done: '完成' } } },
                en_US: { attr: { iState: 'State' }, action: { start: 'Start', finish: 'Finish' }, v: { iState: { pending: 'Pending', done: 'Done' } } },
            } };
        `,
    });
    try {
        const stateOnlyCodes = codes(diagnosticsFor(project, 'StateOnly'));
        assert.equal(stateOnlyCodes.has(ENTITY_DIAGNOSTIC_CODES.EMPTY_ENTITY), false);
        assert.equal(stateOnlyCodes.has(ENTITY_DIAGNOSTIC_CODES.INDEX_ATTRIBUTE), false);
        assert.ok(codes(diagnosticsFor(project, 'StateConflict')).has(ENTITY_DIAGNOSTIC_CODES.ATTRIBUTE_CONFLICT));
    } finally {
        project.dispose();
    }
});

test('deduplicates compatible ActionDef state attributes across inheritance', () => {
    const project = createProject({
        GeneralSystem: `
            ${imports}
            export interface Schema extends EntityShape { name: String<16>; }
            export type TranslateAction = 'translate';
            export type TranslateState = 'idle' | 'running';
            export const TranslateActionDef: ActionDef<TranslateAction, TranslateState> = { actions: ['translate'], states: ['idle'] };
            export type Action = TranslateAction;
            export const entityDesc: EntityDesc<Schema> = { locales: {
                zh_CN: { attr: { name: '名称' }, action: { translate: '翻译' }, v: { translateState: { idle: '空闲', running: '运行' } } },
                en_US: { attr: { name: 'Name' }, action: { translate: 'Translate' }, v: { translateState: { idle: 'Idle', running: 'Running' } } },
            } };
        `,
        PaySystem: `
            ${imports}
            import type { Schema as GeneralSchema, TranslateAction as GeneralAction, TranslateState as GeneralState } from './GeneralSystem';
            export interface Schema extends GeneralSchema { payConfig: String<16>; }
            export type TranslateAction = GeneralAction;
            export type TranslateState = GeneralState;
            export const TranslateActionDef: ActionDef<TranslateAction, TranslateState> = { actions: ['translate'], states: ['idle'] };
            export type Action = TranslateAction;
            export const entityDesc: EntityDesc<Schema> = { locales: {
                zh_CN: { attr: { payConfig: '支付设置' }, action: { translate: '翻译' }, v: { translateState: { idle: '空闲', running: '运行' } } },
                en_US: { attr: { payConfig: 'Pay config' }, action: { translate: 'Translate' }, v: { translateState: { idle: 'Idle', running: 'Running' } } },
            } };
        `,
        System: `
            ${imports}
            import type { Schema as PaySchema } from './PaySystem';
            export interface Schema extends PaySchema { local: String<8>; }
            export const entityDesc: EntityDesc<Schema> = { locales: {
                zh_CN: { attr: { local: '本地' } },
                en_US: { attr: { local: 'Local' } },
            } };
        `,
    });
    try {
        for (const entity of ['PaySystem', 'System']) {
            assert.equal(
                codes(diagnosticsFor(project, entity)).has(ENTITY_DIAGNOSTIC_CODES.ATTRIBUTE_CONFLICT),
                false,
                entity
            );
        }
    } finally {
        project.dispose();
    }
});

test('collects ActionDef state attributes from inherited schemas outside the entity root', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oak-entity-external-base-'));
    const runtimePath = path.join(root, 'src', 'entity-runtime.ts');
    const basePath = path.join(root, 'shared', 'Base.ts');
    const childPath = path.join(root, 'src', 'entities', 'Child.ts');
    fs.mkdirSync(path.dirname(runtimePath), { recursive: true });
    fs.mkdirSync(path.dirname(basePath), { recursive: true });
    fs.mkdirSync(path.dirname(childPath), { recursive: true });
    fs.writeFileSync(runtimePath, [
        'export interface EntityShape { id: String<36>; }',
        'export type String<L extends number> = string;',
        'export type EntityDesc<S> = unknown;',
        'export type ActionDef<A, S> = { actions: readonly A[]; states: readonly S[] };',
        '',
    ].join('\n'), 'utf8');
    fs.writeFileSync(basePath, [
        "import type { ActionDef, EntityDesc, EntityShape, String } from '../src/entity-runtime';",
        'export interface Schema extends EntityShape { code: String<16>; }',
        "export type LifecycleAction = 'activate' | 'deactivate';",
        "export type LifecycleState = 'active' | 'inactive';",
        'export const LifecycleActionDef: ActionDef<LifecycleAction, LifecycleState> = {',
        "    actions: ['activate'],",
        "    states: ['active'],",
        '};',
        'export type Action = LifecycleAction;',
        "export const entityDesc: EntityDesc<Schema> = { locales: { zh_CN: { attr: { code: '编码' } }, en_US: { attr: { code: 'Code' } } } };",
        '',
    ].join('\n'), 'utf8');
    fs.writeFileSync(childPath, [
        "import type { EntityDesc, String } from '../entity-runtime';",
        "import type { Schema as BaseSchema } from '../../shared/Base';",
        'export interface Schema extends BaseSchema { title: String<32>; }',
        'export const entityDesc: EntityDesc<Schema> = {',
        "    locales: { zh_CN: { attr: { title: '标题' } }, en_US: { attr: { title: 'Title' } } },",
        "    indexes: [{ name: 'lifecycle', attributes: [{ name: 'lifecycleState' }] }],",
        '};',
        '',
    ].join('\n'), 'utf8');
    try {
        const program = ts.createProgram(
            [runtimePath, basePath, childPath],
            {
                module: ts.ModuleKind.CommonJS,
                moduleResolution: ts.ModuleResolutionKind.Node10,
                noEmit: true,
                strict: true,
                target: ts.ScriptTarget.ES2022,
            }
        );
        const analysis = analyzeEntityProject(ts, program, root);
        const childKey = process.platform === 'win32'
            ? path.normalize(childPath).toLowerCase()
            : path.normalize(childPath);
        const diagnostics = analysis.diagnosticsByFile.get(childKey) || [];
        assert.equal(
            diagnostics.some((diagnostic) => (
                diagnostic.code === ENTITY_DIAGNOSTIC_CODES.INDEX_ATTRIBUTE
            )),
            false
        );
    } finally {
        fs.rmSync(root, { force: true, recursive: true });
    }
});

test('validates static metadata and ActionDef actionType compatibility', () => {
    const project = createProject({
        Metadata: `
            ${imports}
            export interface Schema extends EntityShape { state: 'on' | 'off'; }
            export type AbleAction = 'enable' | 'disable';
            export type AbleState = 'on' | 'off';
            export const AbleActionDef: ActionDef<AbleAction, AbleState> = { actions: ['enable'], states: ['on'] };
            export type Action = AbleAction;
            export const entityDesc: EntityDesc<Schema> = {
                locales: { zh_CN: { attr: { state: '状态' } }, en_US: { attr: { state: 'State' } } },
                recursiveDepth: 'deep',
                localizedContent: true,
                style: 'bad',
                configuration: { actionType: 'readOnly' },
            };
        `,
    });
    try {
        const actual = codes(diagnosticsFor(project, 'Metadata'));
        assert.ok(actual.has(ENTITY_DIAGNOSTIC_CODES.METADATA));
        assert.ok(actual.has(ENTITY_DIAGNOSTIC_CODES.LOCALE_ENUM));
        assert.ok(actual.has(ENTITY_DIAGNOSTIC_CODES.LOCALE));
    } finally {
        project.dispose();
    }
});

test('matches schemaBuilder locale coverage severity across entities', () => {
    const project = createProject({
        Complete: `
            ${imports}
            export interface Schema extends EntityShape { name: String<8>; }
            export const entityDesc: EntityDesc<Schema> = { locales: { zh_CN: { attr: { name: '名称' } }, en_US: { attr: { name: 'Name' } } } };
        `,
        ChineseOnly: `
            ${imports}
            export interface Schema extends EntityShape { name: String<8>; }
            export const entityDesc: EntityDesc<Schema> = { locales: { zh_CN: { attr: { name: '名称' } } } };
        `,
        EnglishOnly: `
            ${imports}
            export interface Schema extends EntityShape { name: String<8>; }
            export const entityDesc: EntityDesc<Schema> = { locales: { en_US: { attr: { name: 'Name' } } } };
        `,
    });
    try {
        const chineseOnly = diagnosticsFor(project, 'ChineseOnly').find((diagnostic) => diagnostic.code === ENTITY_DIAGNOSTIC_CODES.LOCALE_COVERAGE);
        const englishOnly = diagnosticsFor(project, 'EnglishOnly').find((diagnostic) => diagnostic.code === ENTITY_DIAGNOSTIC_CODES.LOCALE_COVERAGE);
        assert.equal(chineseOnly?.category, ts.DiagnosticCategory.Warning);
        assert.equal(englishOnly?.category, ts.DiagnosticCategory.Error);
    } finally {
        project.dispose();
    }
});

test('reports only conflicting inherited metadata and permits local style overrides', () => {
    const project = createProject({
        Left: `
            ${imports}
            export interface Schema extends EntityShape { left: String<8>; }
            export const entityDesc: EntityDesc<Schema> = {
                locales: { zh_CN: { attr: { left: '左' } }, en_US: { attr: { left: 'Left' } } },
                recursiveDepth: 2,
                localizedContent: { attributes: ['left'] },
                style: { icon: { create: 'left' }, color: 'blue' },
            };
        `,
        Right: `
            ${imports}
            export interface Schema extends EntityShape { right: String<8>; }
            export const entityDesc: EntityDesc<Schema> = {
                locales: { zh_CN: { attr: { right: '右' } }, en_US: { attr: { right: 'Right' } } },
                recursiveDepth: 3,
                localizedContent: { attributes: ['right'] },
                style: { icon: { create: 'right' }, color: 'blue' },
            };
        `,
        Conflict: `
            ${imports}
            import type { Schema as LeftSchema } from './Left';
            import type { Schema as RightSchema } from './Right';
            export interface Schema extends LeftSchema, RightSchema { local: String<8>; }
            export const entityDesc: EntityDesc<Schema> = {
                locales: { zh_CN: { attr: { local: '本地' } }, en_US: { attr: { local: 'Local' } } },
                style: { icon: { create: 'local' } },
            };
        `,
    });
    try {
        const metadataConflicts = diagnosticsFor(project, 'Conflict').filter((diagnostic) => (
            diagnostic.code === ENTITY_DIAGNOSTIC_CODES.METADATA_CONFLICT
        ));
        assert.equal(metadataConflicts.length, 3);
        assert.ok(metadataConflicts.every((diagnostic) => diagnostic.messageText));
    } finally {
        project.dispose();
    }
});

test('matches schemaBuilder inherited index duplicate warnings and conflicts', () => {
    const base = (name: string, index: string) => `
        ${imports}
        export interface Schema extends EntityShape { code${name}: String<8>; }
        export const entityDesc: EntityDesc<Schema> = {
            locales: { zh_CN: { attr: { code${name}: '编码' } }, en_US: { attr: { code${name}: 'Code' } } },
            indexes: [${index}],
        };
    `;
    const project = createProject({
        Left: base('Left', `{ name: 'shared', attributes: [{ name: 'id' }] }`),
        Same: base('Same', `{ name: 'shared', attributes: [{ name: 'id' }] }`),
        Conflict: base('Conflict', `{ name: 'shared', attributes: [{ name: '$$createAt$$' }] }`),
        DuplicateChild: `
            ${imports}
            import type { Schema as LeftSchema } from './Left';
            import type { Schema as SameSchema } from './Same';
            export interface Schema extends LeftSchema, SameSchema { local: String<8>; }
            export const entityDesc: EntityDesc<Schema> = { locales: { zh_CN: { attr: { local: '本地' } }, en_US: { attr: { local: 'Local' } } } };
        `,
        ConflictChild: `
            ${imports}
            import type { Schema as LeftSchema } from './Left';
            import type { Schema as ConflictSchema } from './Conflict';
            export interface Schema extends LeftSchema, ConflictSchema { local: String<8>; }
            export const entityDesc: EntityDesc<Schema> = { locales: { zh_CN: { attr: { local: '本地' } }, en_US: { attr: { local: 'Local' } } } };
        `,
    });
    try {
        const duplicate = diagnosticsFor(project, 'DuplicateChild').find((diagnostic) => diagnostic.code === ENTITY_DIAGNOSTIC_CODES.INDEX_CONFLICT);
        const conflict = diagnosticsFor(project, 'ConflictChild').find((diagnostic) => diagnostic.code === ENTITY_DIAGNOSTIC_CODES.INDEX_CONFLICT);
        assert.equal(duplicate?.category, ts.DiagnosticCategory.Warning);
        assert.equal(conflict?.category, ts.DiagnosticCategory.Error);
    } finally {
        project.dispose();
    }
});

test('localizes entity diagnostic messages in Chinese and English', () => {
    const project = createProject({ Missing: `export const note = 'missing';` });
    try {
        initializeI18n('zh-cn');
        const zhAnalysis = analyzeEntityProject(
            ts,
            ts.createProgram(project.entityFiles, { noEmit: true, target: ts.ScriptTarget.ES2022 }),
            project.root
        );
        const key = process.platform === 'win32'
            ? path.normalize(project.entityFiles[0]).toLowerCase()
            : path.normalize(project.entityFiles[0]);
        assert.match(String(zhAnalysis.diagnosticsByFile.get(key)?.[0].messageText), /缺少 Schema/u);
        initializeI18n('en');
        const enAnalysis = analyzeEntityProject(
            ts,
            ts.createProgram(project.entityFiles, { noEmit: true, target: ts.ScriptTarget.ES2022 }),
            project.root
        );
        assert.match(String(enAnalysis.diagnosticsByFile.get(key)?.[0].messageText), /missing a Schema/u);
    } finally {
        initializeI18n('en');
        project.dispose();
    }
});

test('invalidates cached tsserver diagnostics when the editor locale changes', () => {
    const project = createProject({ Missing: `export const note = 'missing';` });
    try {
        const fileName = project.entityFiles[0];
        const languageService = {
            getProgram: () => project.program,
            getSemanticDiagnostics: () => [],
        } as unknown as ts.LanguageService;
        const info = {
            project: {
                getProjectVersion: () => 'stable-version',
            },
        } as unknown as ts.server.PluginCreateInfo;
        const proxy = createEntityDiagnosticsLanguageService(ts, info, languageService);
        initializeI18n('en');
        assert.match(String(proxy.getSemanticDiagnostics(fileName)[0].messageText), /missing a Schema/u);
        initializeI18n('zh-cn');
        assert.match(String(proxy.getSemanticDiagnostics(fileName)[0].messageText), /缺少 Schema/u);
    } finally {
        initializeI18n('en');
        project.dispose();
    }
});

test('keeps document highlights stable while tsserver is replacing its Program', () => {
    const project = createProject({ Valid: `
        ${imports}
        export interface Schema extends EntityShape { title: String<32>; }
        export const entityDesc: EntityDesc<Schema> = { locales: {
            zh_CN: { attr: { title: '标题' } },
            en_US: { attr: { title: 'Title' } },
        } };
    ` });
    try {
        const includedFile = project.entityFiles[0];
        const pendingFile = path.join(project.root, 'src', 'entities', 'Pending.ts');
        let highlightCalls = 0;
        const languageService = {
            getProgram: () => project.program,
            getSemanticDiagnostics: () => [],
            getDocumentHighlights: () => {
                highlightCalls += 1;
                return [];
            },
        } as unknown as ts.LanguageService;
        const info = {
            project: {
                getProjectVersion: () => 'stable-version',
            },
        } as unknown as ts.server.PluginCreateInfo;
        const proxy = createEntityDiagnosticsLanguageService(ts, info, languageService);
        assert.equal(proxy.getDocumentHighlights(pendingFile, 0, [pendingFile]), undefined);
        assert.equal(highlightCalls, 0);
        assert.deepEqual(proxy.getDocumentHighlights(includedFile, 0, [includedFile]), []);
        assert.equal(highlightCalls, 1);
    } finally {
        project.dispose();
    }
});

test('matches the compiler-accepted TripSlayer entity directory when available', (context) => {
    const root = path.resolve(process.cwd(), '..', 'TripSlayer');
    const configPath = path.join(root, 'tsconfig.lib.json');
    if (!fs.existsSync(configPath)) {
        context.skip(`TripSlayer is not available at ${root}.`);
        return;
    }
    const config = ts.readConfigFile(configPath, ts.sys.readFile);
    assert.equal(config.error, undefined, config.error
        ? ts.flattenDiagnosticMessageText(config.error.messageText, '\n')
        : undefined);
    const parsed = ts.parseJsonConfigFileContent(
        config.config,
        ts.sys,
        root,
        {},
        configPath
    );
    const program = ts.createProgram(parsed.fileNames, parsed.options);
    const analysis = analyzeEntityProject(ts, program, root);
    const diagnostics = Array.from(analysis.diagnosticsByFile.entries())
        .flatMap(([fileName, entries]) => entries.map((diagnostic) => ({
            code: diagnostic.code,
            file: path.basename(fileName),
            message: String(diagnostic.messageText),
        })));
    const entityFileCount = fs.readdirSync(
        path.join(root, 'src', 'entities'),
        { withFileTypes: true }
    ).filter((entry) => entry.isFile() && entry.name.endsWith('.ts')).length;
    assert.equal(analysis.diagnosticsByFile.size, entityFileCount);
    assert.deepEqual(diagnostics, []);
});

test('analyzes a warm 120-entity project without editor-scale latency', () => {
    const files: FileMap = {};
    for (let index = 0; index < 120; index += 1) {
        files[`Model${index}`] = `
            ${imports}
            export interface Schema extends EntityShape { field${index}: String<32>; }
            export const entityDesc: EntityDesc<Schema> = { locales: {
                zh_CN: { attr: { field${index}: '字段' } },
                en_US: { attr: { field${index}: 'Field' } },
            } };
        `;
    }
    const project = createProject(files);
    try {
        project.program.getTypeChecker();
        const startedAt = performance.now();
        const analysis = analyzeEntityProject(ts, project.program, project.root);
        const duration = performance.now() - startedAt;
        assert.equal(
            Array.from(analysis.diagnosticsByFile.values()).flat().length,
            0
        );
        assert.ok(
            duration < 750,
            `Warm 120-entity analysis took ${duration.toFixed(2)}ms`
        );
    } finally {
        project.dispose();
    }
});

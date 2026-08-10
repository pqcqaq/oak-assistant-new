import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import { createRequire } from 'node:module';
import * as os from 'node:os';
import * as path from 'node:path';
import test from 'node:test';
import {
    OakComponentCreationError,
    createOakComponent,
    createOakComponentPlan,
    discoverOakEntityCandidates,
    normalizeOakComponentName,
    resolveOakComponentCreationTarget,
} from '../src/oak/component-creation';
import type {
    OakComponentCreationContext,
    OakComponentCreationRequest,
} from '../src/oak/component-creation';

const runtimeRequire = createRequire(__filename);
const mutableFs = runtimeRequire('node:fs') as typeof fs;

function createTemporaryDirectory(): string {
    return fs.mkdtempSync(path.join(os.tmpdir(), 'oak-component-creation-'));
}

function writeJson(filePath: string, value: unknown): void {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
}

function writeEntity(
    packageRoot: string,
    entityName: string,
    layout: 'src' | 'es' | 'lib' = 'src',
    extension = '.ts'
): string {
    const filePath = path.join(
        packageRoot,
        layout,
        'entities',
        `${entityName}${extension}`
    );
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, 'export interface Schema { id: string; }\n', 'utf8');
    return filePath;
}

function createOakProject(root: string, packageValue: Record<string, unknown> = {}): void {
    writeJson(path.join(root, 'package.json'), {
        name: 'fixture-project',
        version: '1.0.0',
        oak: { package: true },
        ...packageValue,
    });
    fs.mkdirSync(path.join(root, 'src', 'components'), { recursive: true });
    fs.mkdirSync(path.join(root, 'src', 'pages'), { recursive: true });
    fs.mkdirSync(path.join(root, 'src', 'entities'), { recursive: true });
}

function getContext(root: string, sourceKind: 'components' | 'pages' = 'components') {
    const context = resolveOakComponentCreationTarget(
        path.join(root, 'src', sourceKind)
    );
    assert.ok(context);
    return context;
}

function assertCreationError(
    callback: () => unknown,
    code: OakComponentCreationError['code']
): void {
    assert.throws(callback, (error) => {
        assert.ok(error instanceof OakComponentCreationError);
        assert.equal(error.code, code);
        return true;
    });
}

test('resolves only exact Oak src/components and src/pages trees using the nearest project', () => {
    const root = createTemporaryDirectory();
    createOakProject(root);
    const nestedProject = path.join(root, 'packages', 'nested');
    createOakProject(nestedProject, { name: 'nested-project' });
    const nestedSelection = path.join(
        nestedProject,
        'src',
        'components',
        'mobile'
    );
    fs.mkdirSync(nestedSelection, { recursive: true });

    const nested = resolveOakComponentCreationTarget(nestedSelection);
    assert.ok(nested);
    assert.equal(nested.projectRoot, nestedProject);
    assert.equal(nested.sourceKind, 'components');
    assert.equal(nested.selectedDirectory, nestedSelection);

    const pages = resolveOakComponentCreationTarget(path.join(root, 'src', 'pages'));
    assert.ok(pages);
    assert.equal(pages.sourceKind, 'pages');

    for (const invalidPath of [
        path.join(root, 'src'),
        path.join(root, 'src', 'entities'),
        path.join(root, 'src', 'components-old'),
        path.join(root, 'src', 'pages-old'),
        path.join(root, 'missing'),
    ]) {
        fs.mkdirSync(invalidPath, { recursive: true });
        assert.equal(resolveOakComponentCreationTarget(invalidPath), undefined);
    }

    const nonOakRoot = path.join(root, 'packages', 'plain');
    writeJson(path.join(nonOakRoot, 'package.json'), {
        name: 'plain',
        version: '1.0.0',
    });
    fs.mkdirSync(path.join(nonOakRoot, 'src', 'components'), { recursive: true });
    assert.equal(
        resolveOakComponentCreationTarget(path.join(nonOakRoot, 'src', 'components')),
        undefined
    );

    const configOnlyRoot = path.join(root, 'packages', 'config-only');
    writeJson(path.join(configOnlyRoot, 'package.json'), {
        name: 'config-only',
        version: '1.0.0',
    });
    fs.writeFileSync(path.join(configOnlyRoot, 'oak.config.json'), '{}\n', 'utf8');
    fs.mkdirSync(path.join(configOnlyRoot, 'src', 'components'), { recursive: true });
    assert.ok(resolveOakComponentCreationTarget(
        path.join(configOnlyRoot, 'src', 'components')
    ));

    const dependencyOnlyRoot = path.join(root, 'packages', 'dependency-only');
    writeJson(path.join(dependencyOnlyRoot, 'package.json'), {
        name: 'dependency-only',
        version: '1.0.0',
        dependencies: { 'oak-domain': '1.0.0' },
    });
    fs.mkdirSync(path.join(dependencyOnlyRoot, 'src', 'components'), { recursive: true });
    assert.ok(resolveOakComponentCreationTarget(
        path.join(dependencyOnlyRoot, 'src', 'components')
    ));

    const selectedFile = path.join(root, 'src', 'components', 'file.ts');
    fs.writeFileSync(selectedFile, '', 'utf8');
    assert.equal(resolveOakComponentCreationTarget(selectedFile), undefined);
});

test('normalizes nested component names and rejects unsafe or ambiguous paths', () => {
    assert.equal(normalizeOakComponentName('mobile/upsert'), 'MobileUpsert');
    assert.equal(normalizeOakComponentName('oauth/user-profile'), 'OauthUserProfile');
    assert.equal(normalizeOakComponentName('room_selector/list_item'), 'RoomSelectorListItem');
    for (const invalidPath of [
        '',
        '.',
        '..',
        '../outside',
        '/absolute',
        'C:/absolute',
        'mobile//upsert',
        'mobile/a b',
        'mobile/.hidden',
    ]) {
        assertCreationError(
            () => normalizeOakComponentName(invalidPath),
            'invalid-component-path'
        );
    }
});

test('discovers local and recursively nested Oak dependency entities with stable precedence', () => {
    const root = createTemporaryDirectory();
    const dependencyAName = '@fixture/business-a';
    const dependencyBName = '@fixture/business-b';
    const dependencyCName = '@fixture/business-c';
    createOakProject(root, {
        dependencies: {
            [dependencyAName]: '1.0.0',
            'plain-package': '1.0.0',
        },
    });
    const localUserPath = writeEntity(root, 'User');
    writeEntity(root, 'LocalOnly');
    writeEntity(root, '_baseSchema');
    writeEntity(root, 'EntityDict');
    writeEntity(root, 'index');

    const dependencyARoot = path.join(root, 'node_modules', '@fixture', 'business-a');
    writeJson(path.join(dependencyARoot, 'package.json'), {
        name: dependencyAName,
        version: '1.0.0',
        oak: {
            package: true,
            business: {
                module: true,
                dependencies: {
                    [dependencyCName]: {},
                },
            },
        },
        dependencies: {
            [dependencyBName]: '1.0.0',
        },
    });
    writeEntity(dependencyARoot, 'User');
    writeEntity(dependencyARoot, 'DependencyA');

    const dependencyBRoot = path.join(
        dependencyARoot,
        'node_modules',
        '@fixture',
        'business-b'
    );
    writeJson(path.join(dependencyBRoot, 'package.json'), {
        name: dependencyBName,
        version: '1.0.0',
        oak: {
            package: true,
            business: {
                module: true,
                dependencies: [dependencyAName, 'missing-oak-package'],
            },
        },
    });
    writeEntity(dependencyBRoot, 'DependencyB', 'es', '.d.ts');

    const dependencyCRoot = path.join(root, 'node_modules', '@fixture', 'business-c');
    writeJson(path.join(dependencyCRoot, 'package.json'), {
        name: dependencyCName,
        version: '1.0.0',
        oak: { package: true, business: { module: true } },
    });
    writeEntity(dependencyCRoot, 'DependencyC', 'lib', '.js');

    const plainRoot = path.join(root, 'node_modules', 'plain-package');
    writeJson(path.join(plainRoot, 'package.json'), {
        name: 'plain-package',
        version: '1.0.0',
        dependencies: { 'deep-plain': '1.0.0' },
    });
    const deepPlainRoot = path.join(plainRoot, 'node_modules', 'deep-plain');
    writeJson(path.join(deepPlainRoot, 'package.json'), {
        name: 'deep-plain',
        version: '1.0.0',
    });
    writeEntity(deepPlainRoot, 'MustNotLeak');

    const candidates = discoverOakEntityCandidates(getContext(root));
    assert.equal(candidates[0].virtual, true);
    assert.equal(candidates[0].entityName, undefined);
    const names = candidates.slice(1).map((candidate) => candidate.entityName);
    assert.deepEqual(names, [
        'dependencyA',
        'dependencyB',
        'dependencyC',
        'localOnly',
        'user',
    ]);
    const user = candidates.find((candidate) => candidate.entityName === 'user');
    assert.equal(user?.sourcePath, localUserPath);
    assert.equal(user?.packageName, 'fixture-project');
    assert.equal(names.includes('mustNotLeak'), false);
});

test('keeps dependency discovery usable when package realpath lookup fails', (context) => {
    const root = createTemporaryDirectory();
    createOakProject(root, {
        dependencies: { 'oak-fixture': '1.0.0' },
    });
    const dependencyRoot = path.join(root, 'node_modules', 'oak-fixture');
    writeJson(path.join(dependencyRoot, 'package.json'), {
        name: 'oak-fixture',
        version: '1.0.0',
        oak: { package: true },
    });
    writeEntity(dependencyRoot, 'FallbackEntity');
    context.mock.method(mutableFs, 'realpathSync', () => {
        throw new Error('realpath unavailable');
    });
    const names = discoverOakEntityCandidates(getContext(root))
        .map((candidate) => candidate.entityName);
    assert.ok(names.includes('fallbackEntity'));
});

test('plans current Oak platform files and page/component config without duplicates', () => {
    const root = createTemporaryDirectory();
    createOakProject(root);
    const context = getContext(root);
    const request: OakComponentCreationRequest = {
        componentPath: 'mobile/upsert',
        entityName: 'mobile',
        isList: false,
        platforms: ['desktop', 'webPc', 'miniProgram', 'native', 'webPc'],
    };
    const plan = createOakComponentPlan(context, request);
    assert.equal(plan.componentName, 'MobileUpsert');
    assert.equal(plan.componentPath, path.join(root, 'src', 'components', 'mobile', 'upsert'));
    assert.deepEqual(plan.files.map((file) => file.fileName), [
        'index.ts',
        'index.config.ts',
        'locales/zh_CN.json',
        'locales/en_US.json',
        'web.pc.tsx',
        'web.pc.module.less',
        'index.xml',
        'index.less',
        'render.native.tsx',
        'render.native.scss',
        'render.desktop.tsx',
        'render.desktop.module.less',
    ]);
    assert.match(plan.files[0].content, /entity: 'mobile'[\s\S]*isList: false/u);
    assert.match(
        plan.files.find((file) => file.fileName === 'index.config.ts')?.content || '',
        /CreateComponentConfig[\s\S]*mp: \{\}/u
    );
    for (const fileName of ['web.pc.tsx', 'render.native.tsx', 'render.desktop.tsx']) {
        const content = plan.files.find((file) => file.fileName === fileName)?.content || '';
        assert.match(
            content,
            /export default function MobileUpsert\(props\)/u
        );
        assert.match(content, /const \{ t \} = props\.methods;/u);
        assert.match(content, /t\('title'\)/u);
    }
    assert.match(
        plan.files.find((file) => file.fileName === 'index.xml')?.content || '',
        /\{\{t\('title'\)\}\}/u
    );
    for (const locale of ['zh_CN', 'en_US']) {
        assert.deepEqual(
            JSON.parse(
                plan.files.find((file) => file.fileName === `locales/${locale}.json`)
                    ?.content || '{}'
            ),
            { title: 'MobileUpsert' }
        );
    }

    const pagePlan = createOakComponentPlan(getContext(root, 'pages'), {
        componentPath: 'virtual/detail',
        platforms: ['webPc'],
    });
    assert.equal(pagePlan.files[0].content, 'export default OakComponent({});\n');
    assert.doesNotMatch(pagePlan.files[0].content, /isList:/u);
    assert.doesNotMatch(pagePlan.files[0].content, /entity:/u);
    assert.match(pagePlan.files[1].content, /CreatePageConfig/u);
    assert.doesNotMatch(pagePlan.files[1].content, /mp:/u);
    assert.deepEqual(
        pagePlan.files.slice(2, 4).map((file) => file.fileName),
        ['locales/zh_CN.json', 'locales/en_US.json']
    );
});

test('rejects invalid plans, writes all files, and never overwrites an existing target', () => {
    const root = createTemporaryDirectory();
    createOakProject(root);
    const context = getContext(root);
    const request: OakComponentCreationRequest = {
        componentPath: 'order/detail',
        entityName: 'order',
        isList: false,
        platforms: ['webPc'],
    };
    assertCreationError(
        () => createOakComponentPlan(context, { ...request, componentPath: '../outside' }),
        'invalid-component-path'
    );
    assertCreationError(
        () => createOakComponentPlan(context, { ...request, entityName: 'bad-name' }),
        'invalid-entity'
    );
    assertCreationError(
        () => createOakComponentPlan(context, { ...request, platforms: [] }),
        'missing-platform'
    );
    const forgedContext: OakComponentCreationContext = {
        ...context,
        projectRoot: path.join(root, 'other'),
    };
    assertCreationError(
        () => createOakComponentPlan(forgedContext, request),
        'invalid-target'
    );
    assertCreationError(
        () => createOakComponentPlan({
            ...context,
            sourceRoot: path.join(context.sourceRoot, 'nested-only'),
        }, request),
        'invalid-component-path'
    );

    const result = createOakComponent(context, request);
    assert.deepEqual(
        result.createdFiles.map((filePath) => (
            path.relative(result.componentPath, filePath).replace(/\\/gu, '/')
        )),
        [
            'index.ts',
            'index.config.ts',
            'locales/zh_CN.json',
            'locales/en_US.json',
            'web.pc.tsx',
            'web.pc.module.less',
        ]
    );
    assert.deepEqual(
        JSON.parse(fs.readFileSync(
            path.join(result.componentPath, 'locales', 'zh_CN.json'),
            'utf8'
        )),
        { title: 'OrderDetail' }
    );
    const webFile = path.join(result.componentPath, 'web.pc.tsx');
    const originalWebSource = fs.readFileSync(webFile, 'utf8');
    assertCreationError(() => createOakComponent(context, request), 'target-exists');
    assert.equal(fs.readFileSync(webFile, 'utf8'), originalWebSource);
});

test('rolls back newly created files and directories after a write failure', (context) => {
    const root = createTemporaryDirectory();
    createOakProject(root);
    const creationContext = getContext(root);
    const targetPath = path.join(root, 'src', 'components', 'rollback', 'probe');
    const originalWrite = mutableFs.writeFileSync as (...args: unknown[]) => unknown;
    context.mock.method(
        mutableFs,
        'writeFileSync',
        (...args: unknown[]) => {
            if (String(args[0]).endsWith(path.join('locales', 'en_US.json'))) {
                throw new Error('simulated write failure');
            }
            return originalWrite(...args);
        }
    );
    assert.throws(() => createOakComponent(creationContext, {
        componentPath: 'rollback/probe',
        platforms: ['webPc'],
    }), /simulated write failure/u);
    assert.equal(fs.existsSync(targetPath), false);
    assert.equal(fs.existsSync(path.dirname(targetPath)), false);
});

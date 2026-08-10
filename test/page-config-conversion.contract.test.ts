import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import { createRequire } from 'node:module';
import * as os from 'node:os';
import * as path from 'node:path';
import test from 'node:test';
import * as ts from 'typescript';
import {
    LegacyPageConfigConversionError,
    convertLegacyPageConfig,
    convertLegacyPageConfigFile,
    createLegacyPageConfigSource,
    resolveLegacyPageConfigTarget,
} from '../src/oak/page-config-conversion';

const runtimeRequire = createRequire(__filename);

function createOakProject(root: string): void {
    fs.mkdirSync(path.join(root, 'src', 'pages'), { recursive: true });
    fs.mkdirSync(path.join(root, 'src', 'components'), { recursive: true });
    fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({
        name: 'page-config-fixture',
        version: '1.0.0',
        oak: { package: true },
    }), 'utf8');
}

function createTemporaryProject(): string {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oak-page-config-conversion-'));
    createOakProject(root);
    return root;
}

function writePageJson(
    root: string,
    relativePagePath: string,
    value: unknown
): string {
    const pageDirectory = path.join(root, 'src', 'pages', relativePagePath);
    fs.mkdirSync(pageDirectory, { recursive: true });
    fs.writeFileSync(path.join(pageDirectory, 'index.ts'), 'export default OakComponent({});\n');
    const sourcePath = path.join(pageDirectory, 'index.json');
    fs.writeFileSync(sourcePath, `${JSON.stringify(value, null, 4)}\n`, 'utf8');
    return sourcePath;
}

function assertConversionError(
    callback: () => unknown,
    code: LegacyPageConfigConversionError['code']
): void {
    assert.throws(callback, (error) => {
        assert.ok(error instanceof LegacyPageConfigConversionError);
        assert.equal(error.code, code);
        return true;
    });
}

test('maps legacy page route fields and preserves all mini-program JSON fields', () => {
    const legacy = {
        path: '/member/:id',
        enablePullDownRefresh: false,
        navigationBarTitleText: 'Member',
        usingComponents: {
            'member-card': '@project/components/member/card/index',
        },
        componentGenerics: {
            slot: {
                default: '@project/components/member/card/index',
            },
        },
        customOptions: {
            threshold: -2,
            values: [true, null, 'ready'],
        },
    };
    assert.deepEqual(convertLegacyPageConfig(legacy), {
        enablePullDownRefresh: false,
        route: {
            path: '/member/:id',
        },
        mp: {
            navigationBarTitleText: 'Member',
            usingComponents: {
                'member-card': '@project/components/member/card/index',
            },
            componentGenerics: {
                slot: {
                    default: '@project/components/member/card/index',
                },
            },
            customOptions: {
                threshold: -2,
                values: [true, null, 'ready'],
            },
        },
    });

    const source = createLegacyPageConfigSource(legacy);
    assert.match(source, /import \{ CreatePageConfig \} from 'oak-frontend-base\/config';/u);
    assert.match(source, /enablePullDownRefresh: false/u);
    assert.match(source, /route: \{[\s\S]*path: '\/member\/:id'/u);
    assert.match(source, /mp: \{[\s\S]*usingComponents/u);
    assert.doesNotMatch(source, /mp: \{[\s\S]*path:/u);
    const transpiled = ts.transpileModule(source, {
        compilerOptions: {
            module: ts.ModuleKind.CommonJS,
            target: ts.ScriptTarget.ES2020,
        },
        reportDiagnostics: true,
    });
    assert.deepEqual(transpiled.diagnostics || [], []);
});

test('resolves only nested Oak page index.json files and keeps project roots isolated', () => {
    const root = createTemporaryProject();
    const sourcePath = writePageJson(root, path.join('frontend', 'user', 'info'), {});
    const target = resolveLegacyPageConfigTarget(sourcePath);
    assert.ok(target);
    assert.equal(target.projectRoot, root);
    assert.equal(target.targetPath, path.join(path.dirname(sourcePath), 'index.config.ts'));

    const namespaceJson = path.join(root, 'src', 'pages', 'frontend', 'index.json');
    fs.mkdirSync(path.dirname(namespaceJson), { recursive: true });
    fs.writeFileSync(namespaceJson, '{}\n', 'utf8');
    assert.equal(resolveLegacyPageConfigTarget(namespaceJson), undefined);

    const componentJson = path.join(root, 'src', 'components', 'card', 'index.json');
    fs.mkdirSync(path.dirname(componentJson), { recursive: true });
    fs.writeFileSync(componentJson, '{}\n', 'utf8');
    assert.equal(resolveLegacyPageConfigTarget(componentJson), undefined);
    assert.equal(
        resolveLegacyPageConfigTarget(path.join(path.dirname(sourcePath), 'other.json')),
        undefined
    );

    const nestedRoot = path.join(root, 'packages', 'nested');
    createOakProject(nestedRoot);
    const nestedSource = writePageJson(
        nestedRoot,
        path.join('console', 'report', 'detail'),
        {}
    );
    assert.equal(resolveLegacyPageConfigTarget(nestedSource)?.projectRoot, nestedRoot);
});

test('creates index.config.ts without changing index.json and never overwrites a target', () => {
    const root = createTemporaryProject();
    const sourcePath = writePageJson(root, path.join('frontend', 'user', 'info'), {
        usingComponents: {
            'user-info': '@oak-general-business/components/user/info/index',
        },
    });
    const originalSource = fs.readFileSync(sourcePath, 'utf8');
    fs.writeFileSync(sourcePath, `\uFEFF${originalSource}`, 'utf8');
    const sourceWithBom = fs.readFileSync(sourcePath, 'utf8');
    const result = convertLegacyPageConfigFile(sourcePath);
    assert.equal(fs.readFileSync(sourcePath, 'utf8'), sourceWithBom);
    assert.equal(fs.readFileSync(result.targetPath, 'utf8'), result.content);
    assert.match(result.content, /CreatePageConfig/u);
    assert.match(result.content, /"user-info"/u);
    assertConversionError(
        () => convertLegacyPageConfigFile(sourcePath),
        'target-exists'
    );
    assert.equal(fs.readFileSync(result.targetPath, 'utf8'), result.content);
});

test('generated config loads through the current Oak CLI page config compiler', () => {
    const root = createTemporaryProject();
    const frontendBaseRoot = path.join(root, 'node_modules', 'oak-frontend-base');
    fs.mkdirSync(frontendBaseRoot, { recursive: true });
    fs.writeFileSync(path.join(frontendBaseRoot, 'package.json'), JSON.stringify({
        name: 'oak-frontend-base',
        version: '0.0.0-fixture',
        exports: {
            './config': './config.js',
        },
    }), 'utf8');
    fs.writeFileSync(
        path.join(frontendBaseRoot, 'config.js'),
        'exports.CreatePageConfig = (raw) => raw;\n',
        'utf8'
    );
    const sourcePath = writePageJson(root, path.join('frontend', 'member', 'detail'), {
        path: '/member/:id',
        enablePullDownRefresh: false,
        navigationBarTitleText: 'Member detail',
        usingComponents: {
            'member-card': '@project/components/member/card/index',
        },
    });
    const result = convertLegacyPageConfigFile(sourcePath);
    const oakCliRoot = path.dirname(
        runtimeRequire.resolve('@xuchangzju/oak-cli/package.json')
    );
    const { loadPageConfigState } = runtimeRequire(
        path.join(oakCliRoot, 'tooling', 'config', 'page-config.js')
    ) as {
        loadPageConfigState: (
            appRootPath: string,
            pageDirectoryPath: string
        ) => { config?: Record<string, unknown>; configPath?: string };
    };
    const state = loadPageConfigState(root, result.pageDirectory);
    assert.equal(state.configPath, result.targetPath);
    assert.deepEqual(state.config, {
        route: {
            path: '/member/:id',
        },
        enablePullDownRefresh: false,
        mp: {
            navigationBarTitleText: 'Member detail',
            usingComponents: {
                'member-card': '@project/components/member/card/index',
            },
        },
    });
});

test('reports malformed and non-object JSON without creating index.config.ts', () => {
    const root = createTemporaryProject();
    const malformedPath = writePageJson(root, path.join('frontend', 'broken'), {});
    fs.writeFileSync(malformedPath, '{ "usingComponents": ', 'utf8');
    assertConversionError(
        () => convertLegacyPageConfigFile(malformedPath),
        'invalid-json'
    );
    assert.equal(fs.existsSync(path.join(path.dirname(malformedPath), 'index.config.ts')), false);

    const arrayPath = writePageJson(root, path.join('frontend', 'array'), []);
    assertConversionError(
        () => convertLegacyPageConfigFile(arrayPath),
        'invalid-json'
    );
    assert.equal(fs.existsSync(path.join(path.dirname(arrayPath), 'index.config.ts')), false);
});

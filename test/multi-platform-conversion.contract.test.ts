import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import test from 'node:test';
import {
    MultiPlatformConversionError,
    applyMultiPlatformConversion,
    createMultiPlatformBarrelSource,
    createMultiPlatformConversionPlan,
    resolveMultiPlatformConversionTarget,
    revertMultiPlatformConversion,
} from '../src/oak/multi-platform-conversion';
import type {
    MultiPlatformConversionErrorCode,
    MultiPlatformConversionOptions,
} from '../src/oak/multi-platform-conversion';

function createTemporaryProject(): string {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oak-multi-platform-'));
    fs.mkdirSync(path.join(root, 'src', 'utils'), { recursive: true });
    return root;
}

function writeSource(
    root: string,
    relativePath: string,
    content: string
): string {
    const sourcePath = path.join(root, relativePath);
    fs.mkdirSync(path.dirname(sourcePath), { recursive: true });
    fs.writeFileSync(sourcePath, content, 'utf8');
    return sourcePath;
}

function readFile(filePath: string): string {
    return fs.readFileSync(filePath, 'utf8');
}

function assertConversionError(
    callback: () => unknown,
    code: MultiPlatformConversionErrorCode
): void {
    assert.throws(callback, (error) => {
        assert.ok(error instanceof MultiPlatformConversionError);
        assert.equal(error.code, code);
        return true;
    });
}

function planFor(
    sourcePath: string,
    options: MultiPlatformConversionOptions
) {
    return createMultiPlatformConversionPlan(sourcePath, options);
}

function createdFileNames(
    plan: ReturnType<typeof planFor>
): string[] {
    return plan.operations
        .filter((operation) => operation.kind === 'create')
        .map((operation) => path.basename(operation.path))
        .sort();
}

test('builds a barrel that matches every module export shape', () => {
    assert.equal(
        createMultiPlatformBarrelSource('./index.backend', "console.log('ok');\n", 'demo.ts'),
        "import './index.backend';\n"
    );
    assert.equal(
        createMultiPlatformBarrelSource('./index.backend', 'export const value = 1;\n', 'demo.ts'),
        "export * from './index.backend';\n"
    );
    assert.equal(
        createMultiPlatformBarrelSource('./index.backend', 'export default 1;\n', 'demo.ts'),
        "export { default } from './index.backend';\n"
    );
    assert.equal(
        createMultiPlatformBarrelSource('./index.backend', 'export default 1;\nexport const value = 1;\n', 'demo.ts'),
        "export { default } from './index.backend';\nexport * from './index.backend';\n"
    );
    assert.equal(
        createMultiPlatformBarrelSource('./index.backend', "export * from './other';\n", 'demo.ts'),
        "export * from './index.backend';\n"
    );
    assert.equal(
        createMultiPlatformBarrelSource('./index.backend', "export { default } from './other';\n", 'demo.ts'),
        "export { default } from './index.backend';\n"
    );
    assert.equal(
        createMultiPlatformBarrelSource('./index.backend', "export { value as default } from './other';\n", 'demo.ts'),
        "export { default } from './index.backend';\n"
    );
    assert.equal(
        createMultiPlatformBarrelSource('./index.backend', 'export default function Card() { return <div />; }\n', 'demo.tsx'),
        "export { default } from './index.backend';\n"
    );
});

test('converts to a directory layout with a backend barrel and reverts it', () => {
    const root = createTemporaryProject();
    const sourceContent =
        "export default function run() {\n    return 'run';\n}\n\nexport const NAME = 'demo';\n";
    const sourcePath = writeSource(root, 'src/utils/demo.ts', sourceContent);

    const plan = planFor(sourcePath, {
        layout: 'directory',
        platforms: ['backend', 'mp', 'web'],
    });

    assert.equal(plan.targetDirectory, path.join(root, 'src', 'utils', 'demo'));
    assert.deepEqual(plan.platforms, ['web', 'mp', 'backend']);
    assert.deepEqual(createdFileNames(plan), [
        'index.backend.ts',
        'index.mp.ts',
        'index.ts',
        'index.web.ts',
    ]);
    const deleted = plan.operations.filter((operation) => operation.kind === 'delete');
    assert.deepEqual(deleted.map((operation) => operation.path), [sourcePath]);
    const barrel = plan.operations.find(
        (operation) => operation.kind === 'create' && operation.path.endsWith('index.ts')
    );
    assert.equal(
        barrel?.content,
        "export { default } from './index.backend';\nexport * from './index.backend';\n"
    );

    const result = applyMultiPlatformConversion(plan);
    assert.equal(result.createdPaths.length, 4);
    assert.equal(result.deletedPaths.length, 1);
    assert.equal(readFile(path.join(plan.targetDirectory, 'index.web.ts')), sourceContent);
    assert.equal(readFile(path.join(plan.targetDirectory, 'index.mp.ts')), sourceContent);
    assert.equal(readFile(path.join(plan.targetDirectory, 'index.backend.ts')), sourceContent);
    assert.equal(
        readFile(path.join(plan.targetDirectory, 'index.ts')),
        "export { default } from './index.backend';\nexport * from './index.backend';\n"
    );
    assert.equal(fs.existsSync(sourcePath), false);

    revertMultiPlatformConversion(result.undo);
    assert.equal(readFile(sourcePath), sourceContent);
    assert.equal(fs.existsSync(plan.targetDirectory), false);
});

test('rewrites relative imports when a directory layout moves the source file', () => {
    const root = createTemporaryProject();
    const sourceContent = [
        "import { helper } from './helper';",
        "import type { Shared } from '../shared/types';",
        "import * as nodePath from 'node:path';",
        '',
        "export { helper } from './helper';",
        '',
        'export default function run(): Shared {',
        "    const lazy = () => import('./lazy');",
        '    return helper(nodePath.sep);',
        '}',
        '',
    ].join('\n');
    const sourcePath = writeSource(root, 'src/utils/demo.ts', sourceContent);

    const plan = planFor(sourcePath, {
        layout: 'directory',
        platforms: ['web', 'backend'],
    });
    const webOperation = plan.operations.find(
        (operation) => operation.kind === 'create' && operation.path.endsWith('index.web.ts')
    );
    const backendOperation = plan.operations.find(
        (operation) => operation.kind === 'create' && operation.path.endsWith('index.backend.ts')
    );
    assert.ok(webOperation?.content);
    assert.equal(backendOperation?.content, webOperation.content);
    assert.match(webOperation.content, /from '\.\.\/helper'/);
    assert.match(webOperation.content, /from '\.\.\/\.\.\/shared\/types'/);
    assert.match(webOperation.content, /from 'node:path'/);
    assert.match(webOperation.content, /export \{ helper \} from '\.\.\/helper'/);
    assert.match(webOperation.content, /import\('\.\.\/lazy'\)/);

    applyMultiPlatformConversion(plan);
    assert.equal(
        readFile(path.join(plan.targetDirectory, 'index.web.ts')),
        webOperation.content
    );
    assert.equal(
        readFile(path.join(plan.targetDirectory, 'index.ts')),
        "export { default } from './index.backend';\nexport * from './index.backend';\n"
    );
});

test('rewrites TypeScript import-equals relative module references when moved', () => {
    const root = createTemporaryProject();
    const sourceContent = [
        "import helper = require('./helper');",
        "import nested = require('../shared/nested');",
        'export { helper, nested };',
        '',
    ].join('\n');
    const sourcePath = writeSource(root, 'src/utils/demo.ts', sourceContent);
    const plan = planFor(sourcePath, {
        layout: 'directory',
        platforms: ['web'],
    });
    const moved = plan.operations.find((operation) => operation.kind === 'create');
    assert.equal(moved?.content, [
        "import helper = require('../helper');",
        "import nested = require('../../shared/nested');",
        'export { helper, nested };',
        '',
    ].join('\n'));
});

test('keeps relative imports untouched for flat layouts and in-place index sources', () => {
    const root = createTemporaryProject();
    const sourceContent = "import { helper } from './helper';\nexport default helper;\n";
    const flatPath = writeSource(root, 'src/utils/flat.ts', sourceContent);
    const flatPlan = planFor(flatPath, { layout: 'flat', platforms: ['web'] });
    const flatOperation = flatPlan.operations.find(
        (operation) => operation.kind === 'create'
    );
    assert.equal(flatOperation?.content, sourceContent);

    const indexPath = writeSource(root, 'src/utils/widget/index.ts', sourceContent);
    const directoryPlan = planFor(indexPath, {
        layout: 'directory',
        platforms: ['web'],
    });
    const inPlaceOperation = directoryPlan.operations.find(
        (operation) => operation.kind === 'create'
    );
    assert.equal(inPlaceOperation?.content, sourceContent);
});

test('re-exports the first selected render platform when backend is not selected', () => {
    const root = createTemporaryProject();
    const sourceContent = 'export function value() {\n    return 1;\n}\n';
    const sourcePath = writeSource(root, 'src/utils/demo.ts', sourceContent);

    const plan = planFor(sourcePath, {
        layout: 'directory',
        platforms: ['mp', 'web'],
    });

    assert.deepEqual(plan.platforms, ['web', 'mp']);
    assert.deepEqual(createdFileNames(plan), [
        'index.mp.ts',
        'index.ts',
        'index.web.ts',
    ]);
    const barrel = plan.operations.find(
        (operation) => operation.kind === 'create' && operation.path.endsWith('index.ts')
    );
    assert.equal(barrel?.content, "export * from './index.web';\n");

    applyMultiPlatformConversion(plan);
    assert.equal(fs.existsSync(sourcePath), false);
    assert.equal(readFile(path.join(plan.targetDirectory, 'index.ts')), "export * from './index.web';\n");
});

test('converts an index.ts source in place without nesting an index directory', () => {
    const root = createTemporaryProject();
    const sourceContent = 'export default function widget() {\n    return null;\n}\n';
    const sourcePath = writeSource(root, 'src/utils/widget/index.ts', sourceContent);

    const plan = planFor(sourcePath, {
        layout: 'directory',
        platforms: ['web', 'backend'],
    });

    assert.equal(plan.targetDirectory, path.dirname(sourcePath));
    assert.equal(plan.barrelPath, sourcePath);
    assert.deepEqual(createdFileNames(plan), [
        'index.backend.ts',
        'index.web.ts',
    ]);
    assert.equal(
        plan.operations.some((operation) => operation.kind === 'delete'),
        false
    );
    const replacement = plan.operations.find(
        (operation) => operation.kind === 'replace'
    );
    assert.equal(replacement?.path, sourcePath);
    assert.equal(
        replacement?.content,
        "export { default } from './index.backend';\n"
    );

    const result = applyMultiPlatformConversion(plan);
    assert.equal(readFile(sourcePath), "export { default } from './index.backend';\n");
    assert.equal(readFile(path.join(plan.targetDirectory, 'index.web.ts')), sourceContent);
    assert.equal(readFile(path.join(plan.targetDirectory, 'index.backend.ts')), sourceContent);

    revertMultiPlatformConversion(result.undo);
    assert.equal(readFile(sourcePath), sourceContent);
    assert.equal(fs.existsSync(path.join(plan.targetDirectory, 'index.web.ts')), false);
    assert.equal(fs.existsSync(path.join(plan.targetDirectory, 'index.backend.ts')), false);
});

test('converts to flat files while keeping the original source as a backend barrel', () => {
    const root = createTemporaryProject();
    const sourceContent = 'export default function format() {\n    return 1;\n}\n';
    const sourcePath = writeSource(root, 'src/utils/format.ts', sourceContent);

    const plan = planFor(sourcePath, {
        layout: 'flat',
        platforms: ['web', 'mp', 'backend'],
    });

    assert.deepEqual(createdFileNames(plan), [
        'format.backend.ts',
        'format.mp.ts',
        'format.web.ts',
    ]);
    const replacement = plan.operations.find(
        (operation) => operation.kind === 'replace'
    );
    assert.equal(replacement?.path, sourcePath);
    assert.equal(
        replacement?.content,
        "export { default } from './format.backend';\n"
    );
    assert.equal(
        plan.operations.some((operation) => operation.kind === 'delete'),
        false
    );

    const result = applyMultiPlatformConversion(plan);
    assert.equal(readFile(path.join(root, 'src/utils/format.ts')), "export { default } from './format.backend';\n");
    assert.equal(readFile(path.join(root, 'src/utils/format.backend.ts')), sourceContent);
    assert.equal(readFile(path.join(root, 'src/utils/format.web.ts')), sourceContent);
    assert.equal(readFile(path.join(root, 'src/utils/format.mp.ts')), sourceContent);

    revertMultiPlatformConversion(result.undo);
    assert.equal(readFile(sourcePath), sourceContent);
    assert.equal(fs.existsSync(path.join(root, 'src/utils/format.web.ts')), false);
});

test('keeps the original source untouched for flat files without backend', () => {
    const root = createTemporaryProject();
    const sourceContent = 'export const value = 2;\n';
    const sourcePath = writeSource(root, 'src/utils/demo.ts', sourceContent);

    const plan = planFor(sourcePath, {
        layout: 'flat',
        platforms: ['native'],
    });

    assert.deepEqual(createdFileNames(plan), ['demo.native.ts']);
    assert.equal(
        plan.operations.some((operation) => operation.kind !== 'create'),
        false
    );

    applyMultiPlatformConversion(plan);
    assert.equal(readFile(sourcePath), sourceContent);
    assert.equal(readFile(path.join(root, 'src/utils/demo.native.ts')), sourceContent);
});

test('supports tsx sources in both layouts', () => {
    const root = createTemporaryProject();
    const sourceContent = 'export default function Card() {\n    return <div />;\n}\n';
    const sourcePath = writeSource(root, 'src/components/card.tsx', sourceContent);

    const flatPlan = planFor(sourcePath, {
        layout: 'flat',
        platforms: ['web', 'native', 'backend'],
    });
    assert.deepEqual(createdFileNames(flatPlan), [
        'card.backend.tsx',
        'card.native.tsx',
        'card.web.tsx',
    ]);
    const flatReplacement = flatPlan.operations.find(
        (operation) => operation.kind === 'replace'
    );
    assert.equal(
        flatReplacement?.content,
        "export { default } from './card.backend';\n"
    );

    const directoryPlan = planFor(sourcePath, {
        layout: 'directory',
        platforms: ['web'],
    });
    assert.equal(directoryPlan.targetDirectory, path.join(root, 'src/components/card'));
    assert.deepEqual(createdFileNames(directoryPlan), [
        'index.tsx',
        'index.web.tsx',
    ]);
    assert.equal(
        directoryPlan.operations.find((operation) => operation.kind === 'create' && operation.path.endsWith('index.tsx'))?.content,
        "export { default } from './index.web';\n"
    );

    applyMultiPlatformConversion(flatPlan);
    assert.equal(readFile(sourcePath), "export { default } from './card.backend';\n");
    assert.equal(readFile(path.join(root, 'src/components/card.web.tsx')), sourceContent);
});

test('bails out when the target directory already exists', () => {
    const root = createTemporaryProject();
    const sourcePath = writeSource(root, 'src/utils/demo.ts', 'export const value = 1;\n');
    fs.mkdirSync(path.join(root, 'src/utils/demo'));

    assertConversionError(
        () => planFor(sourcePath, { layout: 'directory', platforms: ['web'] }),
        'target-exists'
    );
    assert.equal(fs.existsSync(path.join(root, 'src/utils/demo', 'index.web.ts')), false);
});

test('bails out when any generated flat file already exists', () => {
    const root = createTemporaryProject();
    const sourcePath = writeSource(root, 'src/utils/demo.ts', 'export const value = 1;\n');
    fs.writeFileSync(path.join(root, 'src/utils/demo.web.ts'), 'stale\n', 'utf8');

    assertConversionError(
        () => planFor(sourcePath, { layout: 'flat', platforms: ['web'] }),
        'target-exists'
    );
    assert.equal(readFile(sourcePath), 'export const value = 1;\n');
});

test('rejects files outside src, declaration files, and platform-suffixed files', () => {
    const root = createTemporaryProject();
    const outside = writeSource(root, 'demo.ts', 'export const value = 1;\n');
    const declaration = writeSource(root, 'src/utils/types.d.ts', 'export type Value = number;\n');
    const platformFile = writeSource(root, 'src/utils/demo.web.ts', 'export const value = 1;\n');
    const notTypeScript = writeSource(root, 'src/utils/demo.json', '{}\n');

    for (const candidate of [outside, declaration, platformFile, notTypeScript]) {
        assert.equal(resolveMultiPlatformConversionTarget(candidate), undefined);
    }
    assertConversionError(
        () => planFor(outside, { layout: 'flat', platforms: ['web'] }),
        'invalid-target'
    );
});

test('rejects module forms that cannot be re-exported', () => {
    const root = createTemporaryProject();
    const sourcePath = writeSource(root, 'src/utils/legacy.ts', 'const value = 1;\nexport = value;\n');

    assertConversionError(
        () => planFor(sourcePath, { layout: 'directory', platforms: ['web'] }),
        'unsupported-module'
    );
});

test('requires at least one platform', () => {
    const root = createTemporaryProject();
    const sourcePath = writeSource(root, 'src/utils/demo.ts', 'export const value = 1;\n');

    assertConversionError(
        () => planFor(sourcePath, { layout: 'flat', platforms: [] }),
        'missing-platform'
    );
});

test('converts a backend-only module into a directory layout', () => {
    const root = createTemporaryProject();
    const sourceContent = 'export default function backend() {\n    return 1;\n}\n';
    const sourcePath = writeSource(root, 'src/utils/demo.ts', sourceContent);

    const plan = planFor(sourcePath, {
        layout: 'directory',
        platforms: ['backend'],
    });
    assert.deepEqual(createdFileNames(plan), ['index.backend.ts', 'index.ts']);
    const barrel = plan.operations.find(
        (operation) => operation.kind === 'create' && operation.path.endsWith('index.ts')
    );
    assert.equal(barrel?.content, "export { default } from './index.backend';\n");

    applyMultiPlatformConversion(plan);
    assert.equal(readFile(path.join(plan.targetDirectory, 'index.backend.ts')), sourceContent);
});

test('copies platform files byte for byte, including BOMs and CRLF newlines', () => {
    const root = createTemporaryProject();
    const sourceContent = '\uFEFFexport const value = 1;\r\nexport default value;\r\n';
    const sourcePath = writeSource(root, 'src/utils/demo.ts', sourceContent);

    const plan = planFor(sourcePath, {
        layout: 'flat',
        platforms: ['web'],
    });
    applyMultiPlatformConversion(plan);
    assert.equal(readFile(path.join(root, 'src/utils/demo.web.ts')), sourceContent);
    assert.equal(readFile(sourcePath), sourceContent);
});

test('does not convert a source that changed after the plan was prepared', () => {
    const root = createTemporaryProject();
    const sourcePath = writeSource(root, 'src/utils/demo.ts', 'export const value = 1;\n');
    const plan = planFor(sourcePath, { layout: 'flat', platforms: ['web'] });
    fs.writeFileSync(sourcePath, 'export const value = 2;\n', 'utf8');

    assertConversionError(() => applyMultiPlatformConversion(plan), 'source-changed');
    assert.equal(readFile(sourcePath), 'export const value = 2;\n');
    assert.equal(fs.existsSync(path.join(root, 'src/utils/demo.web.ts')), false);
});

test('undo refuses to overwrite platform files modified after conversion', () => {
    const root = createTemporaryProject();
    const sourceContent = 'export const value = 1;\n';
    const sourcePath = writeSource(root, 'src/utils/demo.ts', sourceContent);
    const plan = planFor(sourcePath, { layout: 'flat', platforms: ['web'] });
    const result = applyMultiPlatformConversion(plan);
    const generatedPath = path.join(root, 'src/utils/demo.web.ts');
    fs.writeFileSync(generatedPath, 'export const value = 2;\n', 'utf8');

    assertConversionError(() => revertMultiPlatformConversion(result.undo), 'undo-conflict');
    assert.equal(readFile(generatedPath), 'export const value = 2;\n');
    assert.equal(readFile(sourcePath), sourceContent);
});

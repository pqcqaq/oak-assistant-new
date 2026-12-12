import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import test from 'node:test';
import { createZedAuthoringTasks, runZedAuthoring } from '../src/adapters/zed/authoring';

function project(): string {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oak-zed-authoring-'));
    fs.mkdirSync(path.join(root, 'src', 'components'), { recursive: true });
    fs.mkdirSync(path.join(root, 'src', 'pages'), { recursive: true });
    fs.mkdirSync(path.join(root, 'src', 'entities'), { recursive: true });
    fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ name: 'oak-zed-fixture', oak: { package: true } }));
    return root;
}

test('Zed authoring lists Oak entities and virtual component choice', () => {
    const root = project();
    fs.writeFileSync(path.join(root, 'src', 'entities', 'Task.ts'), 'export {};');
    const result = runZedAuthoring({ command: 'create-component', projectRoot: root, listEntities: true });
    assert.equal(result.planOnly, true);
    assert.ok((result.result as Array<{ virtual: boolean }>).some(item => item.virtual));
    assert.ok((result.result as Array<{ entityName?: string }>).some(item => item.entityName === 'task'));
});

test('Zed authoring previews and creates component from shared Oak plan', () => {
    const root = project();
    const request = { command: 'create-component' as const, projectRoot: root, componentPath: 'mobile/upsert', platforms: ['webPc'], planOnly: true };
    const plan = runZedAuthoring(request).result as { files: Array<{ fileName: string }> };
    assert.ok(plan.files.some(file => file.fileName.endsWith('web.pc.tsx')));
    const created = runZedAuthoring({ ...request, planOnly: false }).result as { createdFiles: string[] };
    assert.ok(created.createdFiles.length > 0);
    assert.ok(fs.existsSync(path.join(root, 'src', 'components', 'mobile', 'upsert', 'web.pc.tsx')));
});

test('Zed authoring converts legacy config without modifying its source', () => {
    const root = project();
    const directory = path.join(root, 'src', 'pages', 'frontend', 'home');
    fs.mkdirSync(directory, { recursive: true });
    const sourcePath = path.join(directory, 'index.json');
    const original = '{"usingComponents":{}}';
    fs.writeFileSync(sourcePath, original);
    runZedAuthoring({ command: 'convert-config', projectRoot: root, sourcePath });
    assert.equal(fs.readFileSync(sourcePath, 'utf8'), original);
    assert.ok(fs.existsSync(path.join(directory, 'index.config.ts')));
});

test('Zed authoring previews and applies multi-platform conversion', () => {
    const root = project();
    const sourcePath = path.join(root, 'src', 'utils', 'date.ts');
    fs.mkdirSync(path.dirname(sourcePath), { recursive: true });
    fs.writeFileSync(sourcePath, 'export const today = true;');
    const preview = runZedAuthoring({ command: 'convert-platforms', projectRoot: root, sourcePath, platforms: ['web'], planOnly: true });
    assert.ok((preview.result as { operations: unknown[] }).operations.length > 0);
    runZedAuthoring({ command: 'convert-platforms', projectRoot: root, sourcePath, platforms: ['web'] });
    assert.equal(fs.existsSync(sourcePath), false);
});

test('Zed authoring requires explicit source and platform inputs', () => {
    assert.throws(() => runZedAuthoring({ command: 'convert-platforms', projectRoot: 'x' }));
    assert.throws(() => runZedAuthoring({ command: 'convert-config', projectRoot: 'x' }));
});

test('authoring tasks use documented Zed task fields and editor variables', () => {
    const tasks = createZedAuthoringTasks('D:/oak extension/dist/authoring.js');
    assert.equal(tasks.length, 4);
    assert.ok(tasks.every(task => task.command === 'node' && task.args[0] === path.resolve('D:/oak extension/dist/authoring.js')));
    assert.ok(tasks.some(task => task.args.includes('$ZED_FILE')));
    assert.ok(tasks.some(task => task.args.includes('$ZED_WORKTREE_ROOT')));
});

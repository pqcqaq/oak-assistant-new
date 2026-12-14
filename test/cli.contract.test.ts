import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createTestWorkspace } from './run-vscode-tests';
import { createZedOfflineFixture } from './zed-offline-fixture';

const cli = path.resolve(__dirname, '../src/cli/oa.js');
function run(cwd: string, args: string[], env = process.env) {
    return new Promise<{ code: number; stdout: string; stderr: string }>((resolve, reject) => {
        execFile(process.execPath, [cli, ...args], { cwd, env, windowsHide: true, timeout: 20000 }, (error, stdout, stderr) => {
            if (error && typeof error.code !== 'number') return reject(error);
            resolve({ code: Number(error?.code ?? 0), stdout, stderr });
        });
    });
}

test('oa describes command options and rejects invalid input before connecting', async () => {
    const help = await run(process.cwd(), ['transfer', '--help']);
    assert.equal(help.code, 0, help.stderr);
    assert.match(help.stdout, /--layout <layout>.*directory.*flat/);
    for (const [args, expected] of [
        [['diagnose'], /missing required argument 'file'/],
        [['diagnose', 'file.ts', '--unknown'], /unknown option '--unknown'/],
        [['logs', '--tail', '-1'], /nonnegative integer/],
        [['transfer', 'file.ts', '--layout', 'other'], /Allowed choices are directory, flat/],
        [['create', 'src/components/demo', '--list'], /--list requires --entity/],
    ] as const) {
        const result = await run(process.cwd(), [...args]);
        assert.equal(result.code, 2);
        assert.match(result.stderr, expected);
    }
});

test('oa requires an explicit start and protects authoring operations', { timeout: 45000 }, async t => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oa cli '));
    const offline = createZedOfflineFixture();
    const oa = (...args: string[]) => run(root, args, offline.env);
    t.after(async () => {
        await oa('stop');
        offline.dispose();
        fs.rmSync(root, { recursive: true, force: true });
    });
    assert.match((await oa('start', '.')).stderr, /oak.config.ts/);
    fs.writeFileSync(path.join(root, 'oak.config.ts'), 'export default {};');
    assert.match((await oa('start', '.')).stderr, /npm i/);
    fs.mkdirSync(path.join(root, 'node_modules'));
    const component = 'src/components/login';
    for (const command of ['create', 'transfer', 'diagnose', 'alive', 'logs', 'stop']) {
        const result = await oa(command, ['create', 'transfer', 'diagnose'].includes(command) ? component : '.');
        assert.equal(result.code, 2);
        assert.match(result.stderr, /oa start/);
    }
    const starts = await Promise.all([oa('start'), oa('start', '.')]);
    const pidFile = path.join(root, 'node_modules/.cache/oak-assistant-cli/pid');
    const pid = fs.readFileSync(pidFile, 'utf8');
    for (const result of starts) {
        assert.equal(result.code, 0, result.stderr);
        assert.ok(result.stdout.includes(`pid ${pid}, TS 7.`));
    }
    assert.match((await oa('start')).stdout, /already running/);
    const create = ['create', component, '--platforms', 'webPc,miniProgram', '--entity', 'user', '--list'];
    assert.match((await oa(...create, '--dry-run')).stdout, /web.pc.tsx/);
    assert.ok(!fs.existsSync(path.join(root, 'src')));
    assert.equal((await oa(...create)).code, 0);
    assert.match(fs.readFileSync(path.join(root, component, 'index.ts'), 'utf8'), /user/);
    assert.equal((await oa(...create)).code, 2);
    const file = path.join(root, 'src/demo.tsx');
    fs.writeFileSync(file, `export { value } from './foo';`);
    const transfer = ['transfer', 'src/demo.tsx', '--layout', 'directory', '--platforms', 'web,mp'];
    assert.match((await oa(...transfer, '--dry-run')).stdout, /index.web.tsx/);
    assert.ok(fs.existsSync(file));
    assert.equal((await oa(...transfer)).code, 0);
    assert.ok(!fs.existsSync(file));
    assert.match(fs.readFileSync(path.join(root, 'src/demo/index.mp.tsx'), 'utf8'), /\.\.\/foo/);
    assert.match((await oa('logs', '.', '--err', '--tail', '1')).stdout, /already exists/);
    const follow = spawn(process.execPath, [cli, 'logs', '.', '-f', '--tail', '1'], { cwd: root, env: offline.env, windowsHide: true });
    t.after(() => { follow.kill(); });
    const finished = once(follow, 'exit');
    await once(follow.stdout, 'data');
    assert.equal((await oa('stop', '.')).code, 0);
    assert.equal((await finished)[0], 0);
    assert.ok(!fs.existsSync(pidFile));
    fs.writeFileSync(pidFile, '99999999');
    assert.equal((await oa('start')).code, 0);
    assert.notEqual(fs.readFileSync(pidFile, 'utf8'), '99999999');
});

test('oa shares TS7 and returns fresh TypeScript, Render and template diagnostics', { timeout: 45000 }, async t => {
    const root = createTestWorkspace({ typeScriptFallback: true });
    const offline = createZedOfflineFixture();
    const oa = (...args: string[]) => run(root, args, offline.env);
    t.after(async () => {
        await oa('stop');
        fs.rmSync(root, { recursive: true, force: true });
        fs.rmSync(`${root}-general-source`, { recursive: true, force: true });
        offline.dispose();
    });
    fs.writeFileSync(path.join(root, 'oak.config.ts'), 'export default {};');
    const render = 'src/components/renderProbe/web.tsx';
    const template = 'src/components/renderProbe/index.wxml';
    fs.writeFileSync(path.join(root, template), '<view>{{missingForCli}}</view>');
    const file = 'src/ordinary.ts';
    const dependency = path.join(root, 'src/value.ts');
    fs.writeFileSync(dependency, 'export const value = 42;');
    fs.writeFileSync(path.join(root, file), `import { value } from './value'; export const x: string = value;`);
    assert.equal((await oa('start')).code, 0);
    const results = await Promise.all([file, render, template].map(name => oa('diagnose', name, '--json')));
    for (const result of results) assert.equal(result.code, 1, result.stderr + result.stdout);
    assert.equal(JSON.parse(results[0].stdout).diagnostics[0].code, 2322);
    assert.match(results[1].stdout, /__OakRenderData/);
    assert.match(results[2].stdout, /missingForCli.*OakTemplateContext/);
    fs.writeFileSync(dependency, `export const value = 'fixed';`);
    const fixed = await oa('diagnose', file, '--json');
    assert.deepEqual(JSON.parse(fixed.stdout).diagnostics, []);
    assert.equal(fixed.code, 0);
    fs.writeFileSync(path.join(root, file), 'export const x = badName;');
    assert.match((await oa('diagnose', file)).stdout, /badName/);
    fs.writeFileSync(path.join(root, template), '<view>{{streaming}}</view>');
    assert.equal((await oa('diagnose', template)).code, 0);
    for (const name of ['broken.json', 'broken.less', 'broken.scss']) {
        fs.writeFileSync(path.join(root, name), '{');
        const result = await oa('diagnose', name, '--json');
        assert.equal(result.code, 1, result.stderr);
        assert.equal(JSON.parse(result.stdout).diagnostics[0].severity, 1);
    }
    assert.equal((await oa('alive')).code, 0);
});

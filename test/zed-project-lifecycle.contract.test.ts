import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import test from 'node:test';
import type { API } from 'typescript-native-api/dist/api/async/api';
import { setTimeout as delay } from 'node:timers/promises';
import { createZedOfflineFixture } from './zed-offline-fixture';

const load = createRequire(__filename);
const { createMessageConnection } = load('vscode-jsonrpc/node') as typeof import('vscode-jsonrpc');
const compiler = load('typescript-native-api/async') as typeof import('typescript-native-api/dist/api/async/api');

test('Zed loads only open projects and releases them after their last buffer closes', { timeout: 25000 }, async t => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oak-zed-projects-'));
    const offline = createZedOfflineFixture();
    for (const name of ['first', 'second', 'unopened']) {
        const directory = path.join(root, name);
        fs.mkdirSync(directory);
        fs.writeFileSync(path.join(directory, 'package.json'), '{"private":true}');
        fs.writeFileSync(path.join(directory, 'tsconfig.json'), '{"compilerOptions":{"strict":true},"include":["*.ts"]}');
        fs.writeFileSync(path.join(directory, 'index.ts'), `export const value: string = ${JSON.stringify(name)};`);
    }
    const child = spawn(process.execPath, [path.resolve(__dirname, '../src/adapters/zed/server.js')], {
        cwd: root, env: offline.env, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true,
    });
    const finished = once(child, 'close');
    let stderr = '';
    child.stderr.on('data', chunk => { stderr += chunk; });
    const rpc = createMessageConnection(child.stdout, child.stdin);
    const registrations: unknown[] = [];
    let api: API<true> | undefined;
    t.after(async () => {
        await api?.close();
        rpc.dispose();
        child.kill();
        await finished;
        fs.rmSync(root, { recursive: true, force: true });
        offline.dispose();
    });
    rpc.onRequest('workspace/configuration', ({ items }) => items.map(() => ({})));
    rpc.onRequest('client/registerCapability', params => { registrations.push(params); return null; });
    rpc.onRequest('client/unregisterCapability', () => null);
    rpc.onRequest('workspace/diagnostic/refresh', () => null);
    rpc.listen();
    await rpc.sendRequest('initialize', {
        rootUri: pathToFileURL(root).href, workspaceFolders: [{ uri: pathToFileURL(root).href, name: 'umbrella' }],
        initializationOptions: { ts7: { path: offline.npmRoot, autoUpdate: false } },
        capabilities: { textDocument: { diagnostic: {} }, workspace: { configuration: true, didChangeWatchedFiles: { dynamicRegistration: true } } },
    });
    await rpc.sendNotification('initialized', {});
    const { pipe } = await rpc.sendRequest<{ pipe: string }>('custom/initializeAPISession', {});
    api = await compiler.API.fromLSPConnection({ pipe });
    async function projects() {
        const snapshot = await api!.getCurrentLanguageServerSnapshot();
        try { return snapshot.getProjects().flatMap(project => project.configFileName ? [path.basename(path.dirname(project.configFileName))] : []); }
        finally { await snapshot.dispose(); }
    }
    assert.deepEqual(await projects(), [], 'initialization must not load workspace projects');
    async function open(name: string) {
        const file = path.join(root, name, 'index.ts');
        const uri = pathToFileURL(file).href;
        await rpc.sendNotification('textDocument/didOpen', { textDocument: { uri, languageId: 'typescript', version: 1, text: fs.readFileSync(file, 'utf8') } });
        const diagnostic = await rpc.sendRequest<{ items: unknown[] }>('textDocument/diagnostic', { textDocument: { uri } });
        assert.deepEqual(diagnostic.items, [], stderr);
        return uri;
    }
    const first = await open('first');
    assert.deepEqual(await projects(), ['first']);
    const extra = pathToFileURL(path.join(root, 'first', 'extra.ts')).href;
    await rpc.sendNotification('textDocument/didOpen', { textDocument: { uri: extra, languageId: 'typescript', version: 1, text: 'export const extra = true;' } });
    await rpc.sendRequest('textDocument/diagnostic', { textDocument: { uri: extra } });
    await rpc.sendNotification('textDocument/didClose', { textDocument: { uri: extra } });
    assert.deepEqual(await projects(), ['first'], 'closing one buffer must retain a project with other open buffers');
    assert.ok(!JSON.stringify(registrations).replaceAll('\\\\', '/').includes(`${root.replaceAll('\\', '/')}/**/*`), 'must not register the umbrella directory as a recursive file watcher');
    if (process.platform === 'win32' || process.platform === 'darwin') {
        assert.ok(!JSON.stringify(registrations).includes('"watchers"'), 'native OS watching must not force Zed to scan dependency directories');
    }
    // An on-disk edit in a dependency must still invalidate TypeScript. Turning
    // off all watching would pass the startup test but leave stale diagnostics.
    const dependency = path.join(root, 'first', 'dependency.ts');
    fs.writeFileSync(dependency, 'export const dependency: string = "before";');
    await rpc.sendNotification('textDocument/didChange', { textDocument: { uri: first, version: 2 }, contentChanges: [{ text: 'import { dependency } from "./dependency"; export const checked: string = dependency;' }] });
    const check = () => rpc.sendRequest<{ items: { code: number }[] }>('textDocument/diagnostic', { textDocument: { uri: first } });
    assert.deepEqual((await check()).items, []);
    fs.writeFileSync(dependency, 'export const dependency: number = 123;');
    let changed = await check();
    for (let attempt = 0; !changed.items.some(issue => issue.code === 2322) && attempt < 40; attempt++) {
        await delay(50);
        changed = await check();
    }
    assert.ok(changed.items.some(issue => issue.code === 2322), 'dependency edits must be observed without opening the dependency');
    const second = await open('second');
    assert.deepEqual((await projects()).sort(), ['first', 'second']);
    await rpc.sendNotification('textDocument/didClose', { textDocument: { uri: first } });
    let remaining = await projects();
    for (let attempt = 0; remaining.includes('first') && attempt < 20; attempt++) {
        await delay(50);
        remaining = await projects();
    }
    assert.deepEqual(remaining, ['second'], 'closing the last first-project buffer must unload its type checker');
    await rpc.sendNotification('textDocument/didClose', { textDocument: { uri: second } });
    remaining = await projects();
    for (let attempt = 0; remaining.length && attempt < 20; attempt++) {
        await delay(50);
        remaining = await projects();
    }
    assert.deepEqual(remaining, []);
    await open('first');
    assert.deepEqual(await projects(), ['first']);
    await api.close();
    api = undefined;
    await rpc.sendRequest('shutdown');
    await rpc.sendNotification('exit');
    const [code] = await finished;
    assert.equal(code, 0, stderr);
});

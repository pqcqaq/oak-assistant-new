import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import test from 'node:test';
import { createTestWorkspace } from './run-vscode-tests';
import { createZedOfflineFixture } from './zed-offline-fixture';

const { createMessageConnection } = createRequire(__filename)('vscode-jsonrpc/node') as typeof import('vscode-jsonrpc');

test('Zed Render cold and warm requests retain injection across open files', { timeout: 180000 }, async t => {
    const real = process.env.OAK_ZED_PERF_PROJECT;
    const root = real || createTestWorkspace({ typeScriptFallback: true });
    const offline = createZedOfflineFixture();
    const relative = real ? 'src/components/login/render.native.tsx' : 'src/components/renderProbe/web.tsx';
    const file = path.join(root, relative);
    const runtime = process.env.OAK_ZED_PERF_RUNTIME || path.resolve(__dirname, '..');
    const server = path.join(runtime, 'src/adapters/zed/server.js');
    const shared = path.join(runtime, 'src/shared/native-render-analysis.js');
    // Instrument real runtime exports in the child, without changing production
    // behavior or exposing a profiling endpoint in the language server.
    const bootstrap = `
        const shared = require(${JSON.stringify(shared)});
        let prepared = 0;
        function wrap(object, key) {
            const original = object[key];
            object[key] = async function(...args) {
                const start = performance.now();
                try { return await original.apply(this, args); }
                finally { process.stderr.write(JSON.stringify({ stage: key, ms: performance.now() - start }) + '\\n'); }
            };
        }
        const original = shared.prepareNativeRender;
        shared.prepareNativeRender = async (...args) => {
            prepared++;
            const start = performance.now();
            try { return await original(...args); }
            finally { process.stderr.write(JSON.stringify({ stage: 'prepare', prepared, ms: performance.now() - start }) + '\\n'); }
        };
        const load = require('node:module').createRequire(${JSON.stringify(server)});
        const { requireOakCliExport } = require(${JSON.stringify(path.join(runtime, 'oak-cli-resolver.js'))});
        wrap(requireOakCliExport('render-types/runtime/nativeContract'), 'createOakNativeRenderContract');
        const compiler = load('typescript-native-api/async');
        wrap(compiler.API.prototype, 'getCurrentLanguageServerSnapshot');
        wrap(compiler.Snapshot.prototype, 'update');
        wrap(compiler.Program.prototype, 'getSemanticDiagnostics');
        require(${JSON.stringify(server)}).startOakZedServer();
    `;
    const child = spawn(process.execPath, ['-e', bootstrap], { cwd: root, env: offline.env, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
    const finished = once(child, 'close');
    let stderr = '';
    child.stderr.on('data', chunk => { stderr += chunk; });
    const rpc = createMessageConnection(child.stdout, child.stdin);
    t.after(async () => {
        rpc.dispose(); child.kill(); await finished;
        if (!real) {
            fs.rmSync(root, { recursive: true, force: true });
            fs.rmSync(`${root}-general-source`, { recursive: true, force: true });
        }
        offline.dispose();
        t.diagnostic(stderr.replaceAll('\\n', '\n'));
    });
    rpc.onRequest('workspace/configuration', ({ items }) => items.map(() => ({})));
    rpc.onRequest('client/registerCapability', () => null);
    rpc.onRequest('client/unregisterCapability', () => null);
    rpc.onRequest('workspace/diagnostic/refresh', () => null);
    rpc.listen();
    const rootUri = pathToFileURL(root).href;
    await rpc.sendRequest('initialize', { rootUri, initializationOptions: { ts7: { path: offline.npmRoot, autoUpdate: false } }, workspaceFolders: [{ uri: rootUri, name: 'perf' }], capabilities: { textDocument: { diagnostic: {} }, workspace: { configuration: true } } });
    await rpc.sendNotification('initialized', {});
    const text = fs.readFileSync(file, 'utf8');
    const uri = pathToFileURL(file).href;
    await rpc.sendNotification('textDocument/didOpen', { textDocument: { uri, text, version: 1, languageId: 'typescriptreact' } });
    const prefix = text.slice(0, text.indexOf('(props)') + 2).split('\n');
    const position = { line: prefix.length - 1, character: prefix.at(-1).length };
    const hover = async (label: string) => {
        const start = performance.now();
        const result = await rpc.sendRequest('textDocument/hover', { textDocument: { uri }, position });
        t.diagnostic(`${label} ${Math.round(performance.now() - start)}ms`);
        assert.match(JSON.stringify(result), /WebComponentProps/);
    };
    await hover('cold props hover');
    await rpc.sendRequest('textDocument/diagnostic', { textDocument: { uri } });
    await hover('warm props hover');
    const siblingFile = path.join(path.dirname(file), real ? 'web.pc.tsx' : 'index.ts');
    const siblingUri = pathToFileURL(siblingFile).href;
    await rpc.sendNotification('textDocument/didOpen', { textDocument: { uri: siblingUri, text: fs.readFileSync(siblingFile, 'utf8'), version: 1, languageId: 'typescriptreact' } });
    await rpc.sendRequest('textDocument/diagnostic', { textDocument: { uri: siblingUri } });
    await hover('props hover after sibling analysis');
    await hover('repeated props hover');
    await Promise.all(Array.from({ length: 8 }, () => rpc.sendRequest('textDocument/diagnostic', { textDocument: { uri } })));
    await hover('props hover after diagnostic burst');
    const preparations = stderr.replaceAll('\\n', '\n').split('\n').filter(line => line.includes('"stage":"prepare"')).length;
    assert.ok(preparations <= (real ? 2 : 1), `unmodified render must retain its injection after another file is analyzed, got ${preparations}`);
    const indexFile = path.join(path.dirname(file), 'index.ts');
    const indexUri = pathToFileURL(indexFile).href;
    const indexText = fs.readFileSync(indexFile, 'utf8');
    await rpc.sendNotification('textDocument/didOpen', { textDocument: { uri: indexUri, text: indexText, version: 2, languageId: 'typescript' } });
    await rpc.sendNotification('textDocument/didChange', { textDocument: { uri: indexUri, version: 3 }, contentChanges: [{ text: `${indexText}\n// unsaved editor revision\n` }] });
    await hover('props hover after index change');
    const afterEdit = stderr.replaceAll('\\n', '\n').split('\n').filter(line => line.includes('"stage":"prepare"')).length;
    assert.ok(afterEdit > preparations, 'index edits must invalidate the cached injected type');
    await rpc.sendRequest('shutdown');
    await rpc.sendNotification('exit');
    assert.equal((await finished)[0], 0, stderr);
});

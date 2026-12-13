import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { createTestWorkspace } from './run-vscode-tests';

test('Zed loads the Oak WASM extension and requests Render and WXML diagnostics', { timeout: 55000 }, async t => {
    const zed = process.env.OAK_ZED_EXECUTABLE;
    const grammar = process.env.OAK_ZED_XML_WASM;
    if (!zed && !grammar) {
        t.skip('Set OAK_ZED_EXECUTABLE to the existing Windows Zed app and OAK_ZED_XML_WASM to the compiled XML grammar.');
        return;
    }
    assert.ok(process.platform === 'win32' && zed && path.isAbsolute(zed) && fs.existsSync(zed), 'Specify the installed Windows Zed app executable.');
    assert.ok(grammar && fs.existsSync(grammar), 'Specify the compiled Tree-sitter XML grammar.');

    const repo = path.resolve(__dirname, '../..');
    const { version } = JSON.parse(fs.readFileSync(path.join(repo, 'package.json'), 'utf8')) as { version: string };
    const asset = `oak-language-server-${version}-${process.platform}-${process.arch}`;
    const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'oak-zed-host-'));
    const extension = path.join(profile, 'extensions/installed/oak-assistant');
    const server = path.join(profile, 'extensions/work/oak-assistant', asset);
    const real = process.env.OAK_ZED_PERF_PROJECT;
    const workspace = real || createTestWorkspace({ typeScriptFallback: true });
    const umbrella = fs.mkdtempSync(path.join(os.tmpdir(), 'oak-zed-umbrella-'));
    const active = path.join(umbrella, 'active');
    const unopened = path.join(umbrella, 'unopened');
    // Use a junction so fixture dependencies retain their original resolution.
    fs.symlinkSync(workspace, active, 'junction');
    fs.mkdirSync(unopened);
    fs.writeFileSync(path.join(unopened, 'package.json'), '{"private":true}');
    fs.writeFileSync(path.join(unopened, 'tsconfig.json'), '{}');
    fs.writeFileSync(path.join(unopened, 'index.ts'), 'const unopenedProjectSentinel: string = 123;');
    t.after(() => {
        fs.rmSync(umbrella, { recursive: true, force: true, maxRetries: 10, retryDelay: 150 });
        if (!real) {
            fs.rmSync(workspace, { recursive: true, force: true, maxRetries: 10, retryDelay: 150 });
            fs.rmSync(`${workspace}-general-source`, { recursive: true, force: true, maxRetries: 10, retryDelay: 150 });
        }
    });
    for (const directory of [path.join(profile, 'config'), path.join(extension, 'grammars'), server]) fs.mkdirSync(directory, { recursive: true });
    const source = path.join(repo, 'adapters/zed');
    for (const entry of ['extension.toml', 'languages']) {
        fs.cpSync(path.join(source, entry), path.join(extension, entry), { recursive: true });
    }
    fs.copyFileSync(grammar, path.join(extension, 'grammars/xml.wasm'));
    fs.copyFileSync(path.join(source, 'target/wasm32-wasip2/release/oak_assistant_zed.wasm'), path.join(extension, 'extension.wasm'));
    execFileSync('tar', ['-xzf', path.join(repo, 'artifacts', `${asset}.tar.gz`), '-C', server]);
    const language_servers = ['oak-assistant'];
    fs.writeFileSync(path.join(profile, 'config/settings.json'), JSON.stringify({
        auto_update: false, auto_install_extensions: { html: false }, auto_update_extensions: { 'oak-assistant': false }, suggest_extensions: false,
        telemetry: { diagnostics: false, metrics: false }, session: { trust_all_worktrees: true },
        node: { path: process.execPath, npm_path: path.join(path.dirname(process.execPath), 'node_modules/npm/bin/npm-cli.js') },
        prettier: { allowed: false }, file_scan_exclusions: ['**/node_modules'],
        file_types: { 'Oak WXML': ['**/src/components/**/index.xml'] },
        languages: { 'Oak WXML': { language_servers, semantic_tokens: 'combined' }, TSX: { language_servers } },
    }));

    const fixture = path.join(real ? workspace : active, real ? 'src/components/login' : 'src/components/renderProbe');
    const wxml = path.join(fixture, real ? 'index.xml' : 'index.wxml');
    if (!real) fs.writeFileSync(wxml, '<view class="container" wx:if="{{streaming}}">{{missingInZedTemplate}}</view>');
    const logFile = path.join(profile, 'logs/Zed.log');
    const paths = [real ? workspace : umbrella, path.join(fixture, 'web.tsx'), wxml, ...(real ? [path.join(fixture, 'render.native.tsx'), path.join(fixture, 'web.pc.tsx')] : [])].map(file => pathToFileURL(file).href);
    const launch = (urls: string[]) => spawn(zed, ['--user-data-dir', profile, '--foreground', ...urls], {
        env: { ...process.env, ZED_STATELESS: '1', ZED_LOG: 'info,lsp=trace,language=trace,project::lsp_store=trace' }, windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe'],
    });
    // Let Zed discover the staged extension before opening buffers. On a new
    // Windows profile Zed can reload the discovered WASM during its first scan.
    const setup = launch([]);
    const setupExit = once(setup, 'exit');
    setup.stdout.resume();
    setup.stderr.resume();
    try {
        const index = path.join(profile, 'extensions/index.json');
        const deadline = Date.now() + 10000;
        while (!fs.existsSync(index) && Date.now() < deadline && setup.exitCode === null) await delay(200);
        assert.ok(fs.existsSync(index), `Zed did not index the installed extension. Log: ${logFile}`);
        await delay(800);
    } finally {
        setup.kill();
        await setupExit;
    }
    const app = launch(paths);
    const exit = once(app, 'exit');
    let output = '';
    app.stdout.setEncoding('utf8').on('data', chunk => { output += chunk; });
    app.stderr.setEncoding('utf8').on('data', chunk => { output += chunk; });
    try {
        const deadline = Date.now() + 28000;
        while (Date.now() < deadline && app.exitCode === null) {
            const log = fs.existsSync(logFile) ? fs.readFileSync(logFile, 'utf8') : '';
            const responses = log.split('\n').filter(line => line.includes('incoming message:') && line.includes('"kind":"full","items":'));
            const requests = new Map<number, { uri: string; start: number }>();
            const timings = new Map<string, number>();
            let lastResponseUri: string | undefined;
            for (const line of log.split('\n')) {
                const elapsed = /Took ([\d.]+)(ms|s) to receive response to "textDocument\/diagnostic"/u.exec(line);
                if (elapsed && lastResponseUri) timings.set(lastResponseUri, Number(elapsed[1]) * (elapsed[2] === 's' ? 1000 : 1));
                const start = line.indexOf('{');
                if (start < 0 || !line.includes('message:')) continue;
                const message = JSON.parse(line.slice(start));
                const time = Date.parse(line.split(' ')[0]);
                if (message.method === 'textDocument/diagnostic') requests.set(message.id, { uri: message.params.textDocument.uri, start: time });
                const pending = requests.get(message.id);
                if (pending && message.result?.kind === 'full') {
                    lastResponseUri = pending.uri;
                    timings.set(pending.uri, time - pending.start);
                }
            }
            const timed = (name: string) => [...timings.keys()].some(uri => uri.endsWith(`/src/components/login/${name}`));
            const render = real ? timed('render.native.tsx') && timed('web.pc.tsx')
                : responses.some(line => line.includes('"code":2339') && line.includes('OakLessType') && line.includes('missing'));
            const template = real ? timed('index.xml')
                : responses.some(line => line.includes('"code":2339') && line.includes('missingInZedTemplate') && !line.includes('`streaming` is not declared'));
            if (log.includes('finish loading grammar "xml"') && log.includes('"languageId":"oak-wxml"') && log.includes('"languageId":"typescriptreact"') && render && template) {
                const incoming = log.split('\n').filter(line => line.includes('incoming message:')).join('\n');
                assert.ok(!incoming.includes('unopenedProjectSentinel'), 'unopened project must not produce diagnostics');
                assert.ok(!incoming.includes('"watchers"'), 'Oak must not register recursive Zed watchers on Windows');
                assert.ok(incoming.includes('"oakClass"') && incoming.includes('"oakAttribute"'), 'template lexical token types must reach the actual Zed client');
                assert.ok(!/failed to (?:load|parse).*semantic_token_rules|error.*highlights\.scm/iu.test(log), 'Zed must load the highlighting rules');
                if (real) assert.equal(log.split('\n').filter(line => line.includes('starting language server process.') && line.includes('adapters/zed/server.js')).length, 1, 'project buffers must share one Oak language server');
                t.diagnostic(`Zed Host log: ${logFile}`);
                for (const [uri, ms] of timings) t.diagnostic(`${uri} diagnostics ${ms}ms`);
                return;
            }
            await delay(200);
        }
        const log = fs.existsSync(logFile) ? fs.readFileSync(logFile, 'utf8') : '';
        assert.fail(`Zed did not open both files and complete diagnostics. Log: ${logFile}\n${log.slice(-14000)}\n${output.slice(-3000)}`);
    } finally {
        if (app.pid && app.exitCode === null) {
            // Node and tsgo inherit the fixture as their working directory on Windows.
            const stop = spawn(path.join(process.env.SystemRoot || 'C:/Windows', 'System32/taskkill.exe'),
                ['/PID', String(app.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
            try { await once(stop, 'exit'); } finally { app.kill(); }
        }
        await exit;
    }
});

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
    const workspace = createTestWorkspace({ typeScriptFallback: true });
    t.after(() => {
        fs.rmSync(workspace, { recursive: true, force: true, maxRetries: 10, retryDelay: 150 });
        fs.rmSync(`${workspace}-general-source`, { recursive: true, force: true, maxRetries: 10, retryDelay: 150 });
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
        languages: { 'Oak WXML': { language_servers, semantic_tokens: 'full' }, TSX: { language_servers } },
    }));

    const fixture = path.join(workspace, 'src/components/renderProbe');
    const wxml = path.join(fixture, 'index.wxml');
    fs.writeFileSync(wxml, '<view wx:if="{{streaming}}">{{missingInZedTemplate}}</view>');
    const logFile = path.join(profile, 'logs/Zed.log');
    const paths = [workspace, path.join(fixture, 'web.tsx'), wxml].map(file => pathToFileURL(file).href);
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
            const render = responses.some(line => line.includes('"code":2339') && line.includes('OakLessType') && line.includes('missing'));
            const template = responses.some(line => line.includes('"code":2339') && line.includes('missingInZedTemplate') && !line.includes('`streaming` is not declared'));
            if (log.includes('finish loading grammar "xml"') && log.includes('"languageId":"oak-wxml"') && log.includes('"languageId":"typescriptreact"') && render && template) {
                t.diagnostic(`Zed Host log: ${logFile}`);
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

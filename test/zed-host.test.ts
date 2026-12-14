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
import { createZedOfflineFixture } from './zed-offline-fixture';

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
    const offline = createZedOfflineFixture();
    const extension = path.join(profile, 'extensions/installed/oak-assistant');
    const server = path.join(profile, 'extensions/work/oak-assistant', asset);
    const real = process.env.OAK_ZED_PERF_PROJECT;
    const styles = process.env.OAK_ZED_STYLE_ARCHIVES;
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
        offline.dispose();
    });
    for (const directory of [path.join(profile, 'config'), path.join(extension, 'grammars'), server]) fs.mkdirSync(directory, { recursive: true });
    const source = path.join(repo, 'adapters/zed');
    for (const entry of ['extension.toml', 'languages']) {
        fs.cpSync(path.join(source, entry), path.join(extension, entry), { recursive: true });
    }
    fs.copyFileSync(grammar, path.join(extension, 'grammars/xml.wasm'));
    if (styles) {
        const { installStyles } = require('../../install/install.cjs');
        installStyles(profile, (url: string, dest: string) => {
            const [, id, version] = new URL(url).pathname.split('/').slice(1);
            fs.copyFileSync(path.join(styles, `oak-zed-${id}-${version}.tar.gz`), dest);
        });
    }
    fs.copyFileSync(path.join(source, 'target/wasm32-wasip2/release/oak_assistant_zed.wasm'), path.join(extension, 'extension.wasm'));
    execFileSync('tar', ['-xzf', path.join(repo, 'artifacts', `${asset}.tar.gz`), '-C', server]);
    const language_servers = ['oak-assistant'];
    fs.writeFileSync(path.join(profile, 'config/settings.json'), JSON.stringify({
        auto_update: false, auto_install_extensions: { html: false }, auto_update_extensions: { 'oak-assistant': false }, suggest_extensions: false,
        telemetry: { diagnostics: false, metrics: false }, session: { trust_all_worktrees: true },
        node: { path: process.execPath, npm_path: path.join(path.dirname(process.execPath), 'node_modules/npm/bin/npm-cli.js') },
        prettier: { allowed: false }, file_scan_exclusions: ['**/node_modules'],
        file_types: { 'Oak WXML': ['**/src/components/**/index.xml'] },
        languages: { 'Oak WXML': { language_servers, semantic_tokens: 'combined' }, TSX: { language_servers },
            TypeScript: { language_servers: ['!vtsls', '!typescript-language-server', '!eslint', '!tailwindcss-language-server', '...'] },
            LESS: { language_servers: [] }, SCSS: { language_servers: [] }, SASS: { language_servers: [] } },
    }));

    const fixture = path.join(real ? workspace : active, real ? 'src/components/login' : 'src/components/renderProbe');
    const wxml = path.join(fixture, real ? 'index.xml' : 'index.wxml');
    const markup = '<view class="container"><view wx:if="{{streaming}}"><image />{{missingInZedTemplate}}</view></view>';
    if (!real) fs.writeFileSync(wxml, markup);
    const logFile = path.join(profile, 'logs/Zed.log');
    const styleFiles: string[] = [];
    if (styles && !real) {
        fs.writeFileSync(path.join(fixture, 'index.less'), '@color: red;\n.container { color: @color; }');
        fs.writeFileSync(path.join(fixture, 'render.native.sass'), '$gap: 4px\n.form\n  margin: $gap\n');
        styleFiles.push('index.less', 'web.module.less', 'render.native.scss', 'render.native.sass');
    }
    const paths = [real ? workspace : umbrella, path.join(fixture, 'web.tsx'), wxml, ...(real ? [path.join(fixture, 'render.native.tsx'), path.join(fixture, 'web.pc.tsx')] : [])].map(file => pathToFileURL(file).href);
    const launch = (urls: string[]) => spawn(zed, ['--user-data-dir', profile, '--foreground', ...urls], {
        env: { ...offline.env, ZED_STATELESS: '1', ZED_LOG: 'info,lsp=trace,language=trace,project::lsp_store=trace' }, windowsHide: true,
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
    if (!real) {
        const child = path.join(umbrella, 'app');
        fs.mkdirSync(child);
        fs.writeFileSync(path.join(child, 'oak.config.json'), '{}');
        const file = path.join(child, 'index.ts');
        fs.writeFileSync(file, 'export const value = 1;');
        const probe = launch([pathToFileURL(umbrella).href, pathToFileURL(file).href]);
        const closed = once(probe, 'exit');
        probe.stdout.resume();
        probe.stderr.resume();
        try {
            const until = Date.now() + 11000;
            let prompt: string | undefined;
            while (!prompt && Date.now() < until && probe.exitCode === null) {
                await delay(150);
                prompt = fs.readFileSync(logFile, 'utf8').split('\n').find(line => line.includes('"window/showMessageRequest"') && line.includes('Oak Assistant'));
            }
            assert.ok(prompt, `Missing Oak setup prompt on first TypeScript open: ${logFile}`);
            const { params } = JSON.parse(prompt.slice(prompt.indexOf('{')));
            assert.equal(params.actions.length, 3);
            assert.ok(params.message.includes(path.basename(umbrella)), params.message);
            assert.equal(fs.existsSync(path.join(umbrella, '.zed/settings.json')), false);
            assert.ok(!fs.readFileSync(logFile, 'utf8').includes('adapters/zed/server.js'), 'No Oak compiler before opting in');
        } finally {
            probe.kill();
            await closed;
        }
    }
    const app = launch([...styleFiles.map(file => pathToFileURL(path.join(fixture, file)).href), ...paths]);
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
            let templateTokenRequest: number | undefined;
            let templateTokens: number[] | undefined;
            let lastResponseUri: string | undefined;
            for (const line of log.split('\n')) {
                const elapsed = /Took ([\d.]+)(ms|s) to receive response to "textDocument\/diagnostic"/u.exec(line);
                if (elapsed && lastResponseUri) timings.set(lastResponseUri, Number(elapsed[1]) * (elapsed[2] === 's' ? 1000 : 1));
                const start = line.indexOf('{');
                if (start < 0 || !line.includes('message:')) continue;
                const message = JSON.parse(line.slice(start));
                if (message.method === 'textDocument/semanticTokens/full' && message.params.textDocument.uri.endsWith('/index.wxml')) {
                    templateTokenRequest = message.id;
                }
                if (templateTokenRequest !== undefined && message.id === templateTokenRequest && message.result?.data) {
                    templateTokens = message.result.data;
                }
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
            const grammars = styleFiles.length ? ['xml', 'less', 'scss', 'sass'] : ['xml'];
            if (grammars.every(name => log.includes(`finish loading grammar "${name}"`)) && log.includes('"languageId":"oak-wxml"') && log.includes('"languageId":"typescriptreact"') && render && template && (real || templateTokens)) {
                if (!real) {
                    const colors = new Array<number>(markup.length);
                    let offset = 0;
                    for (let i = 0; i < templateTokens.length; i += 5) {
                        offset += templateTokens[i + 1];
                        colors.fill(templateTokens[i + 3], offset, offset + templateTokens[i + 2]);
                    }
                    const tags = [...markup.matchAll(/<\/?(view|image)/gu)].map(match => colors[match.index + match[0].length - 1]);
                    assert.deepEqual(tags, [tags[0], tags[1], tags[2], tags[1], tags[0]], 'Zed must receive matching opening and closing tag colors');
                    assert.equal(new Set(tags).size, 3, 'Zed must receive a distinct color for each nesting level');
                }
                const incoming = log.split('\n').filter(line => line.includes('incoming message:')).join('\n');
                assert.ok(!incoming.includes('unopenedProjectSentinel'), 'unopened project must not produce diagnostics');
                assert.ok(!incoming.includes('"watchers"'), 'Oak must not register recursive Zed watchers on Windows');
                assert.ok(incoming.includes('"oakClass"') && incoming.includes('"oakAttribute"'), 'template lexical token types must reach the actual Zed client');
                assert.ok(!/failed to (?:load|parse).*semantic_token_rules|error.*highlights\.scm/iu.test(log), 'Zed must load the highlighting rules');
                if (real) assert.equal(log.split('\n').filter(line => line.includes('starting language server process.') && line.includes('adapters/zed/server.js')).length, 1, 'project buffers must share one Oak language server');
                t.diagnostic(`Zed Host log: ${logFile}`);
                t.diagnostic(`Loaded grammars: ${grammars.join(', ')}`);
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

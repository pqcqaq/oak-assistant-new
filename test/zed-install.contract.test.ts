import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';

const { selectAsset, install, installStyles } = require('../../install/install.cjs');
const version = '5.2.3';
const prefix = `oak-assistant-zed-${version}-`;

test('style setup preserves installed extensions and rejects a corrupt grammar package', t => {
    const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'oak style setup '));
    t.after(() => fs.rmSync(profile, { recursive: true, force: true }));
    const extensions = path.join(profile, 'extensions');
    const less = path.join(extensions, 'installed/less');
    fs.mkdirSync(less, { recursive: true });
    fs.writeFileSync(path.join(less, 'extension.toml'), 'keep');
    fs.writeFileSync(path.join(extensions, 'index.json'), 'cached');
    const requests: string[] = [];
    assert.throws(() => installStyles(profile, (url: string, file: string) => {
        requests.push(new URL(url).pathname);
        fs.writeFileSync(file, 'bad download');
    }), /SHA-256 mismatch/);
    assert.deepEqual(requests, ['/extensions/scss/0.2.1/download']);
    assert.equal(fs.readFileSync(path.join(less, 'extension.toml'), 'utf8'), 'keep');
    assert.deepEqual(fs.readdirSync(path.join(extensions, 'installed')), ['less']);
    assert.equal(fs.readFileSync(path.join(extensions, 'index.json'), 'utf8'), 'cached');
});

test('installer selects only the release ZIP for the Node platform and architecture', () => {
    const assets = ['win32-x64', 'win32-arm64', 'darwin-x64', 'darwin-arm64', 'linux-x64', 'linux-arm64']
        .map(target => ({ name: `${prefix}${target}.zip`, digest: `sha256:${'1'.repeat(64)}` }));
    const release = { tag_name: `v${version}`, assets };
    for (const { name } of assets) {
        const [platform, arch] = name.slice(prefix.length, -4).split('-');
        const asset = selectAsset(release, platform, arch);
        assert.equal(asset.url, `https://github.com/pqcqaq/oak-assistant-new/releases/download/v${version}/${name}`);
    }
    assert.throws(() => selectAsset({ ...release, assets: assets.slice(0, 1) }, 'linux', 'arm64'), /No linux-arm64 ZIP.*win32-x64/);
    assert.throws(() => selectAsset({ ...release, assets: [{ name: assets[0].name }] }, 'win32', 'x64'), /Missing SHA-256/);
});

test('installer verifies a ZIP, upgrades only Oak and restores the runtime if replacing the extension fails', t => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oak installer '));
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));
    const profile = path.join(root, 'profile');
    const extensions = path.join(profile, 'extensions');
    const extension = 'installed/oak-assistant';
    const target = `${process.platform}-${process.arch}`;
    const runtime = `work/oak-assistant/oak-language-server-${version}-${target}`;
    const entry = `${runtime}/dist/src/adapters/zed/server.js`;
    const compiler = `${runtime}/node_modules/@typescript/typescript-${target}/lib/tsc${process.platform === 'win32' ? '.exe' : ''}`;
    const write = (file: string, text: string) => {
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(file, text);
    };
    for (const file of [`${extension}/extension.wasm`, `${extension}/grammars/xml.wasm`, entry, compiler]) {
        write(path.join(root, 'extensions', file), 'new');
    }
    write(path.join(root, 'extensions', extension, 'extension.toml'), `id = "oak-assistant"\nversion = "${version}"`);
    const zip = path.join(root, 'test.zip');
    if (process.platform === 'win32') {
        assert.ok(process.env.SystemRoot);
        execFileSync(path.join(process.env.SystemRoot, 'System32', 'tar.exe'), ['-a', '-cf', zip, '-C', root, 'extensions']);
    } else {
        execFileSync('zip', ['-qr', zip, 'extensions'], { cwd: root });
    }
    const digest = 'sha256:' + createHash('sha256').update(fs.readFileSync(zip)).digest('hex');
    const asset = { version, target, digest, name: 'test.zip' };
    const download = (_url: string, dest: string) => fs.copyFileSync(zip, dest);
    const server = path.join(extensions, entry);
    const dest = path.join(extensions, extension);
    const other = path.join(extensions, 'installed/other/extension.toml');
    const index = path.join(extensions, 'index.json');
    write(index, 'previous index');
    write(other, 'keep');
    write(server, 'old');
    write(dest, 'conflict');
    assert.throws(() => install(profile, asset, download), /Refusing to replace/);
    assert.equal(fs.readFileSync(server, 'utf8'), 'old');
    assert.equal(fs.readFileSync(dest, 'utf8'), 'conflict');
    fs.unlinkSync(dest);
    assert.throws(() => install(profile, { ...asset, digest: 'wrong' }, download), /SHA-256 mismatch/);
    assert.equal(fs.readFileSync(server, 'utf8'), 'old');
    assert.equal(fs.readFileSync(index, 'utf8'), 'previous index');
    install(profile, asset, download);
    assert.equal(fs.existsSync(index), false);
    write(index, 'cached index');
    install(profile, asset, download);
    assert.equal(fs.existsSync(index), false);
    assert.equal(fs.readFileSync(server, 'utf8'), 'new');
    assert.equal(fs.readFileSync(path.join(dest, 'extension.wasm'), 'utf8'), 'new');
    assert.equal(fs.readFileSync(other, 'utf8'), 'keep');
    assert.ok(!fs.readdirSync(extensions).some(name => name.startsWith('.oak-install-')));
    if (process.platform !== 'win32') fs.accessSync(path.join(extensions, compiler), fs.constants.X_OK);
});

test('Zed discovers Oak after reinstalling over a newer empty extension index', async t => {
    const zed = process.env.OAK_ZED_EXECUTABLE;
    if (!zed) return t.skip('Set OAK_ZED_EXECUTABLE and build the Zed release ZIP.');
    const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'oak-zed-reinstall-'));
    t.after(() => fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5 }));
    const index = path.join(profile, 'extensions/index.json');
    fs.mkdirSync(path.join(profile, 'config'));
    fs.writeFileSync(path.join(profile, 'config/settings.json'), JSON.stringify({
        auto_update: false, auto_install_extensions: { html: false }, auto_update_extensions: { 'oak-assistant': false },
        telemetry: { diagnostics: false, metrics: false },
    }));
    const { version } = require('../../package.json');
    const target = `${process.platform}-${process.arch}`;
    const name = `oak-assistant-zed-${version}-${target}.zip`;
    const zip = path.resolve(__dirname, '../../artifacts', name);
    const digest = 'sha256:' + createHash('sha256').update(fs.readFileSync(zip)).digest('hex');
    const reinstall = () => install(profile, { version, target, name, digest }, (_url: string, dest: string) => fs.copyFileSync(zip, dest));
    reinstall();
    fs.writeFileSync(index, JSON.stringify({ extensions: {}, languages: {}, themes: {}, icon_themes: {} }));
    const newer = new Date(Date.now() + 60000);
    fs.utimesSync(index, newer, newer);
    reinstall();

    const app = spawn(zed, ['--user-data-dir', profile, '--foreground'], {
        windowsHide: true, stdio: 'ignore', env: { ...process.env, ZED_STATELESS: '1' },
    });
    const exit = once(app, 'exit');
    try {
        const deadline = Date.now() + 10000;
        while (Date.now() < deadline && app.exitCode === null) {
            if (fs.existsSync(index) && fs.readFileSync(index, 'utf8').includes('Oak WXML')) break;
            await delay(200);
        }
        const rebuilt = JSON.parse(fs.readFileSync(index, 'utf8'));
        assert.ok(rebuilt.extensions['oak-assistant'], 'Zed did not discover Oak after reinstall');
        assert.equal(rebuilt.languages['Oak WXML'].extension, 'oak-assistant');
        assert.equal(rebuilt.languages['Oak AXML'].extension, 'oak-assistant');
    } finally {
        app.kill();
        await exit;
    }
});

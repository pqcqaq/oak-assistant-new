import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import test from 'node:test';

const load = createRequire(__filename);

test('first startup shares one installation and cached startup survives a registry failure', { timeout: 25000 }, async t => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'oak-runtime-lifecycle-'));
    const keys = ['LOCALAPPDATA', 'HOME', 'XDG_CONFIG_HOME', 'XDG_CACHE_HOME'];
    const previous = keys.map(key => process.env[key]);
    for (const key of keys) process.env[key] = home;
    t.after(() => {
        keys.forEach((key, i) => {
            if (previous[i] === undefined) delete process.env[key];
            else process.env[key] = previous[i];
        });
        fs.rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    });

    const config = load('../src/runtime/config') as typeof import('../src/runtime/config');
    const download = load('../src/runtime/download') as typeof import('../src/runtime/download');
    const runtime = load('../src/runtime/typescript') as typeof import('../src/runtime/typescript');
    const sdk = path.resolve(__dirname, '../../node_modules/typescript-native-api');
    const { version } = JSON.parse(fs.readFileSync(path.join(sdk, 'package.json'), 'utf8'));
    const platform = `typescript-${process.platform}-${process.arch}`;
    const binary = path.resolve(__dirname, '../../node_modules/@typescript', platform);
    const downloadMock = t.mock.method(download, 'downloadRuntime', async (_config, selected, root) => {
        assert.equal(selected, version);
        const scoped = path.join(root, 'node_modules/@typescript');
        fs.mkdirSync(scoped, { recursive: true });
        fs.symlinkSync(sdk, path.join(scoped, '../typescript'), 'junction');
        fs.symlinkSync(binary, path.join(scoped, platform), 'junction');
    });
    const versions = t.mock.method(download, 'latestVersion', async () => version);
    const resolved = await Promise.all([runtime.resolveRuntime({ autoUpdate: false }), runtime.resolveRuntime({ autoUpdate: false })]);
    assert.deepEqual(resolved.map(value => value.version), [version, version]);
    assert.equal(downloadMock.mock.callCount(), 1);
    assert.equal(versions.mock.callCount(), 1);
    assert.equal(runtime.currentVersion(), version);
    assert.deepEqual(runtime.listVersions(), [version]);
    assert.ok(!fs.readdirSync(config.runtimeDirectory).some(name => name.startsWith('.install-')));

    let failUpdate: (error: Error) => void;
    versions.mock.mockImplementation(() => new Promise((_, reject) => { failUpdate = reject; }));
    const warned = new Promise<string>(resolve => t.mock.method(console, 'warn', message => resolve(String(message))));
    const cached = await runtime.resolveRuntime();
    assert.equal(cached.version, version);
    failUpdate(new Error('offline fixture'));
    assert.match(await warned, /offline fixture/);
    assert.equal(runtime.currentVersion(), version);

    // The user cache can be cleared while the selected-version file survives.
    fs.renameSync(cached.root, path.join(home, 'removed-runtime'));
    versions.mock.mockImplementation(async () => version);
    const reinstalled = await runtime.resolveRuntime({ autoUpdate: false });
    assert.equal(reinstalled.version, version);
    assert.ok(fs.existsSync(reinstalled.executable));
    assert.equal(downloadMock.mock.callCount(), 2);
});

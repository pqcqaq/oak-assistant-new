import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createHash } from 'node:crypto';
import { create } from 'tar';
import { downloadRuntime, latestVersion, validVersion } from '../src/runtime/download';

const config = { autoUpdate: true, path: '', forceCdn: true, channel: 'rc' as const, cdnUrl: 'https://mirror.test/npm' };

test('TS7 tags select the configured release channel without crossing major versions', async t => {
    t.mock.method(globalThis, 'fetch', async () => Response.json({ latest: '7.1.0', rc: '7.2.0-rc', next: '7.3.0-dev.1', future: '8.0.0' }));
    assert.equal(await latestVersion(config), '7.2.0-rc');
    assert.equal(await latestVersion({ ...config, channel: 'stable' }), '7.1.0');
    assert.equal(await latestVersion({ ...config, channel: 'next' }), '7.3.0-dev.1');
    for (const v of ['7.0.2', '8.0.0', '../7.2.0', 'latest']) assert.equal(validVersion(v), false);
    assert.ok(validVersion('7.1.0-rc'));
});

test('registry fallback and forced mirror redirects stay within the selected source', async t => {
    const requests: string[] = [];
    let redirect = false;
    t.mock.method(globalThis, 'fetch', async (url: URL) => {
        requests.push(url.hostname);
        if (redirect) return Response.redirect('https://registry.npmjs.org/other');
        return url.hostname === 'mirror.test' ? Response.json({ rc: '7.1.1-rc' }) : new Response(null, { status: 503 });
    });
    assert.equal(await latestVersion({ ...config, forceCdn: false }), '7.1.1-rc');
    assert.deepEqual(requests, ['registry.npmjs.org', 'mirror.test']);
    redirect = true;
    await assert.rejects(latestVersion(config), /Unexpected registry redirect/);
    assert.deepEqual(requests.slice(2), ['mirror.test']);
});

test('both packages must pass integrity checks before extraction', async t => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oa-registry-'));
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));
    fs.mkdirSync(path.join(root, 'package/lib'), { recursive: true });
    fs.writeFileSync(path.join(root, 'package/lib/tsc'), 'fixture');
    const file = path.join(root, 'archive.tgz');
    await create({ cwd: root, gzip: true, file }, ['package']);
    const data = fs.readFileSync(file);
    const version = '7.1.1-rc';
    let integrity = 'sha512-invalid';
    t.mock.method(globalThis, 'fetch', async (url: URL) => {
        assert.equal(url.hostname, 'mirror.test');
        if (url.pathname.endsWith('.tgz')) return new Response(data);
        const name = decodeURIComponent(url.pathname.split('/')[2]);
        return Response.json({ name, version, dist: { integrity, tarball: 'https://registry.npmjs.org/files/test.tgz' } });
    });
    await assert.rejects(downloadRuntime(config, version, root), /Integrity/);
    assert.ok(!fs.existsSync(path.join(root, 'node_modules')));
    integrity = `sha512-${createHash('sha512').update(data).digest('base64')}`;
    await downloadRuntime(config, version, root);
    for (const name of ['typescript', `@typescript/typescript-${process.platform}-${process.arch}`]) {
        assert.equal(fs.readFileSync(path.join(root, 'node_modules', name, 'lib/tsc'), 'utf8'), 'fixture');
    }
});

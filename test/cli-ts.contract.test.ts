import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

const cli = path.resolve(__dirname, '../src/cli/oa.js');

function run(cwd: string, args: string[], env = process.env): Promise<{ code: number; stdout: string; stderr: string }> {
    return new Promise((resolve, reject) => {
        execFile(process.execPath, [cli, ...args], { cwd, env, windowsHide: true, timeout: 10000 }, (error, stdout, stderr) => {
            if (error && typeof error.code !== 'number') return reject(error);
            resolve({ code: Number(error?.code ?? 0), stdout, stderr });
        });
    });
}

test('oa ts help and invalid arguments do not load or contact the runtime', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oa-ts-cli-'));
    const home = path.join(root, 'local');
    const env = { ...process.env, LOCALAPPDATA: home, XDG_CACHE_HOME: home, XDG_CONFIG_HOME: home, HOME: home };
    try {
        const help = await run(root, ['ts', '--help'], env);
        assert.equal(help.code, 0, help.stderr);
        assert.match(help.stdout, /Usage: oa ts[\s\S]+version[\s\S]+list/);
        assert.equal(fs.existsSync(path.join(home, 'oak-assistant')), false);

        for (const args of [['ts', 'unknown'], ['ts', 'install'], ['ts', 'install', '  '], ['ts', 'use', '7.1.1', 'extra'], ['ts', 'open', 'extra']]) {
            const result = await run(root, args, env);
            assert.equal(result.code, 2, args.join(' '));
            assert.match(result.stderr, /error:.*(?:unknown command|missing required argument|invalid|too many arguments)/);
        }
        assert.equal(fs.existsSync(path.join(home, 'oak-assistant')), false);
    } finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
});

test('oa ts version and list read local runtime state without network access', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oa-ts-local-'));
    const home = path.join(root, 'local');
    const runtime = path.join(home, process.platform === 'darwin' ? 'Library/Caches/oak-assistant' : 'oak-assistant', 'runtimes', 'typescript', `${process.platform}-${process.arch}`);
    fs.mkdirSync(path.join(runtime, '7.1.1'), { recursive: true });
    fs.writeFileSync(path.join(runtime, 'current.json'), JSON.stringify({ current: '7.1.1' }));
    const env = { ...process.env, LOCALAPPDATA: home, XDG_CACHE_HOME: home, XDG_CONFIG_HOME: home, HOME: home, HTTP_PROXY: 'http://127.0.0.1:1', HTTPS_PROXY: 'http://127.0.0.1:1' };
    try {
        for (const command of ['version', 'list']) {
            const result = await run(root, ['ts', command], env);
            assert.equal(result.code, 0, result.stderr);
            assert.match(result.stdout, /Current version: 7\.1\.1/);
            assert.match(result.stdout, /Installed versions: 7\.1\.1/);
        }
    } finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
});

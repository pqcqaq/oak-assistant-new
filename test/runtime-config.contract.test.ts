import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import test from 'node:test';

function withEnvironment<T>(values: Record<string, string>, action: () => T): T {
    const previous = new Map<string, string | undefined>();
    for (const [key, value] of Object.entries({ HOME: values.LOCALAPPDATA, XDG_CONFIG_HOME: values.LOCALAPPDATA, ...values })) {
        previous.set(key, process.env[key]);
        process.env[key] = value;
    }
    delete require.cache[require.resolve('../src/runtime/config')];
    try {
        return action();
    } finally {
        for (const [key, value] of previous) {
            if (value === undefined) delete process.env[key];
            else process.env[key] = value;
        }
    }
}

test('runtime paths follow platform user config and cache directories', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oak-runtime-config-'));
    try {
        withEnvironment({
            LOCALAPPDATA: path.join(root, 'local'),
            HOME: path.join(root, 'home'),
            XDG_CONFIG_HOME: path.join(root, 'config'),
            XDG_CACHE_HOME: path.join(root, 'cache'),
        }, () => {
            const configPath = require('../src/runtime/config') as typeof import('../src/runtime/config');
            assert.ok(path.isAbsolute(configPath.configFile));
            assert.ok(path.isAbsolute(configPath.runtimeDirectory));
            assert.ok(configPath.runtimeDirectory.endsWith(path.join('runtimes', 'typescript', `${process.platform}-${process.arch}`)));
            if (process.platform === 'win32') assert.equal(configPath.configFile, path.join(root, 'local', 'oak-assistant', 'config.json'));
            if (process.platform === 'linux') {
                assert.equal(configPath.configFile, path.join(root, 'config', 'oak-assistant', 'config.json'));
                assert.ok(configPath.runtimeDirectory.startsWith(path.join(root, 'cache')));
            }
        });
    } finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
});

test('trusted user config is loaded and only safe Zed overrides are accepted', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oak-runtime-config-trust-'));
    const local = path.join(root, 'local');
    const configDir = path.join(local, process.platform === 'darwin' ? 'Library/Application Support/oak-assistant' : 'oak-assistant');
    fs.mkdirSync(configDir, { recursive: true });
    fs.writeFileSync(path.join(configDir, 'config.json'), JSON.stringify({ ts7: {
        path: path.join(root, 'trusted-sdk'), channel: 'stable', forceCdn: true,
        cdnUrl: 'https://trusted.example', autoUpdate: false,
    } }));
    try {
        withEnvironment({ LOCALAPPDATA: local }, () => {
            const { readConfig } = require('../src/runtime/config') as typeof import('../src/runtime/config');
            const warnings: string[] = [];
            const originalWarn = console.warn;
            console.warn = message => warnings.push(String(message));
            try {
                assert.deepEqual(readConfig({
                    path: 'untrusted-sdk', channel: 'next', forceCdn: false,
                    cdnUrl: 'https://untrusted.example', autoUpdate: true,
                }), {
                    path: path.join(root, 'trusted-sdk'), channel: 'next', forceCdn: true,
                    cdnUrl: 'https://trusted.example', autoUpdate: true,
                });
            } finally {
                console.warn = originalWarn;
            }
            assert.match(warnings.join('\n'), /path.*forceCdn.*cdnUrl/u);
            assert.equal(readConfig({ forceCdn: true }).forceCdn, true);
        });
    } finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
});

test('invalid trusted config is surfaced with field-specific errors', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oak-runtime-config-invalid-'));
    const configPath = path.join(root, process.platform === 'darwin' ? 'Library/Application Support/oak-assistant' : 'oak-assistant', 'config.json');
    fs.mkdirSync(path.dirname(configPath), { recursive: true });
    try {
        withEnvironment({ LOCALAPPDATA: root }, () => {
            const { readConfig } = require('../src/runtime/config') as typeof import('../src/runtime/config');
            for (const [source, expected] of [
                ['{', /Invalid JSON/u],
                ['[]', /must be a JSON object/u],
                ['{"unknown":true}', /Unknown runtime config field "unknown"/u],
                ['{"ts7":{"path":"relative"}}', /ts7\.path.*absolute/u],
                ['{"ts7":{"cdnUrl":"http:\/\/example.com"}}', /ts7\.cdnUrl.*HTTPS/u],
                ['{"ts7":{"autoUpdate":"yes"}}', /ts7\.autoUpdate.*boolean/u],
                ['{"ts7":{"extra":1}}', /Unknown runtime config field "ts7\.extra"/u],
            ] as const) {
                fs.writeFileSync(configPath, source);
                assert.throws(() => readConfig(), expected);
            }
        });
    } finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
});

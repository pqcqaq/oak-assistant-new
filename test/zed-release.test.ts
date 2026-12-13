import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import test from 'node:test';

const root = path.resolve(__dirname, '../..');
const { version } = require('../../package.json');
const artifacts = path.join(root, 'artifacts');
const checksums = fs.readFileSync(path.join(artifacts, `SHA256SUMS-${version}.txt`), 'utf8').trim().split('\n');
const adapter = path.join(root, 'adapters/zed');

test('registry metadata, setup guide and download version agree', () => {
    const manifest = fs.readFileSync(path.join(adapter, 'extension.toml'), 'utf8');
    assert.match(manifest, /^id = "oak-assistant"$/mu);
    assert.ok(manifest.includes(`version = "${version}"`));
    assert.match(manifest, /description = "Oak Framework/u);
    assert.ok(fs.readFileSync(path.join(adapter, 'src/lib.rs'), 'utf8').includes(`SERVER_VERSION: &str = "${version}"`));
    assert.match(fs.readFileSync(path.join(adapter, 'LICENSE'), 'utf8'), /Version 3, 29 June 2007/u);
    const guide = fs.readFileSync(path.join(adapter, 'README.md'), 'utf8');
    assert.ok(guide.includes('https://oak.51mars.com/'));
    const settings = JSON.parse(guide.split('```json')[1].split('```')[0]);
    for (const language of ['TypeScript', 'TSX']) assert.equal(settings.languages[language].language_servers[0], 'oak-assistant');
    for (const language of ['Oak WXML', 'Oak AXML']) assert.equal(settings.languages[language].semantic_tokens, 'combined');
    assert.equal(checksums.length, 12);
});

function verifyBinary(file: string, target: string) {
    const data = fs.readFileSync(file);
    const arm = target.endsWith('-arm64');
    if (target.startsWith('win32-')) {
        assert.equal(data.toString('ascii', 0, 2), 'MZ', file);
        const pe = data.readUInt32LE(60);
        assert.equal(data.readUInt32LE(pe), 0x4550, file);
        assert.equal(data.readUInt16LE(pe + 4), arm ? 0xaa64 : 0x8664, file);
    } else if (target.startsWith('linux-')) {
        assert.equal(data.readUInt32BE(0), 0x7f454c46, file);
        assert.equal(data.readUInt16LE(18), arm ? 183 : 62, file);
    } else {
        assert.equal(data.readUInt32LE(0), 0xfeedfacf, file);
        assert.equal(data.readUInt32LE(4), arm ? 0x0100000c : 0x01000007, file);
    }
}

for (const target of ['win32-x64', 'win32-arm64', 'darwin-x64', 'darwin-arm64', 'linux-x64', 'linux-arm64']) {
    test(`release archives contain only the intended ${target} runtime`, t => {
        const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'oak-release-check-'));
        t.after(() => fs.rmSync(temp, { recursive: true, force: true }));
        const server = `oak-language-server-${version}-${target}`;
        const archive = path.join(artifacts, `${server}.tar.gz`);
        const zip = path.join(artifacts, `oak-assistant-zed-${version}-${target}.zip`);
        for (const file of [archive, zip]) {
            const hash = createHash('sha256').update(fs.readFileSync(file)).digest('hex');
            assert.ok(checksums.includes(`${hash}  ${path.basename(file)}`));
        }
        execFileSync('tar', ['-xzf', archive, '-C', temp]);
        if (process.platform === 'win32') execFileSync('tar', ['-xf', zip, '-C', temp]);
        else execFileSync('unzip', ['-q', zip, '-d', temp]);
        const extension = path.join(temp, 'extensions/installed/oak-assistant');
        for (const file of ['extension.toml', 'NOTICE', 'LICENSE', 'languages/oak-wxml/semantic_token_rules.json', 'languages/oak-axml/semantic_token_rules.json']) {
            assert.deepEqual(fs.readFileSync(path.join(extension, file)), fs.readFileSync(path.join(adapter, file)));
        }
        for (const file of ['extension.wasm', 'grammars/xml.wasm']) assert.equal(fs.readFileSync(path.join(extension, file)).readUInt32BE(0), 0x0061736d);
        const work = path.join(temp, 'extensions/work/oak-assistant');
        assert.deepEqual(fs.readdirSync(work), [server]);
        const packages = path.join(temp, 'node_modules');
        assert.deepEqual(fs.readdirSync(path.join(packages, '@typescript')), [`typescript-${target}`]);
        const watcher = `watcher-${target}`;
        const bindings = target.startsWith('linux-') ? [`${watcher}-glibc`, `${watcher}-musl`] : [watcher];
        assert.deepEqual(fs.readdirSync(path.join(packages, '@parcel')).sort(), ['watcher', ...bindings]);
        const compiler = `node_modules/@typescript/typescript-${target}/lib/tsc${target.startsWith('win32-') ? '.exe' : ''}`;
        const binaries = [compiler, ...bindings.map(name => `node_modules/@parcel/${name}/watcher.node`)];
        for (const file of binaries) verifyBinary(path.join(temp, file), target);
        for (const file of [...binaries, 'dist/src/adapters/zed/server.js', 'dist/src/adapters/zed/workspace-setup.js', 'node_modules/jsonc-parser/lib/umd/main.js', 'package.json']) {
            assert.ok(fs.readFileSync(path.join(temp, file)).equals(fs.readFileSync(path.join(work, server, file))), file);
        }
        assert.equal(JSON.parse(fs.readFileSync(path.join(temp, 'package.json'), 'utf8')).version, version);
        if (target === `${process.platform}-${process.arch}`) {
            if (process.platform !== 'win32') fs.chmodSync(path.join(temp, compiler), 0o755);
            const report = execFileSync(process.execPath, ['--test', '--test-reporter=tap', path.join(__dirname, 'zed-language-server.contract.test.js')], {
                env: { ...process.env, NODE_TEST_CONTEXT: undefined, OAK_ZED_SERVER: path.join(temp, 'dist/src/adapters/zed/server.js') },
                encoding: 'utf8',
            });
            assert.match(report, /^# pass 1$/mu, report);
            t.diagnostic(`Packaged ${target} server passed the TS7 protocol test.`);
        }
    });
}

import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { stageOakCliRuntime, stageTypeScriptServerPlugin } from './package-vsix';

const root = path.resolve(__dirname, '../..');
const npm = process.env.npm_execpath;
if (!npm) throw new Error('Run this packager through npm run package:zed.');
const runtimeRequire = createRequire(path.join(root, 'package.json'));
const { version } = runtimeRequire('./package.json') as { version: string };
const release = process.argv.includes('--release');
const host = `${process.platform}-${process.arch}`;
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'oak-zed-package-'));
const staging = path.join(work, 'runtime');
const output = path.join(root, 'artifacts');
const adapter = path.join(root, 'adapters/zed');
const lock: { packages: Record<string, { resolved: string; integrity: string }> } = runtimeRequire('./package-lock.json');

function copy(relative: string) {
    const destination = path.join(staging, relative);
    fs.mkdirSync(path.dirname(destination), { recursive: true });
    fs.cpSync(path.join(root, relative), destination, { recursive: true, dereference: true });
}

function nativePackage(name: string, runtime: string) {
    const entry = lock.packages[`node_modules/${name}`];
    const url = new URL(entry.resolved);
    url.host = 'registry.npmjs.org';
    const archive = path.join(work, 'dependency.tgz');
    execFileSync('curl', ['-fsSL', '--max-time', '60', '--retry', '2', '-o', archive, url.href]);
    const data = fs.readFileSync(archive);
    if (`sha512-${createHash('sha512').update(data).digest('base64')}` !== entry.integrity) {
        throw new Error(`Invalid package integrity: ${name}`);
    }
    const destination = path.join(runtime, 'node_modules', name);
    fs.mkdirSync(destination, { recursive: true });
    execFileSync('tar', ['-xzf', archive, '--strip-components', '1', '-C', destination]);
}

function packageRelease() {
    const grammar = process.env.OAK_ZED_XML_WASM;
    if (!grammar) throw new Error('Set OAK_ZED_XML_WASM to the compiled XML grammar.');
    const checksums = path.join(output, `SHA256SUMS-${version}.txt`);
    fs.rmSync(checksums, { force: true });
    const extension = path.join(work, 'extensions/installed/oak-assistant');
    fs.mkdirSync(path.join(extension, 'grammars'), { recursive: true });
    for (const item of ['extension.toml', 'languages', 'LICENSE', 'NOTICE']) {
        fs.cpSync(path.join(adapter, item), path.join(extension, item), { recursive: true });
    }
    fs.copyFileSync(grammar, path.join(extension, 'grammars/xml.wasm'));
    fs.copyFileSync(path.join(adapter, 'target/wasm32-wasip2/release/oak_assistant_zed.wasm'), path.join(extension, 'extension.wasm'));
    const hashes: string[] = [];
    for (const target of ['win32-x64', 'win32-arm64', 'darwin-x64', 'darwin-arm64', 'linux-x64', 'linux-arm64']) {
        const server = `oak-language-server-${version}-${target}`;
        const runtime = path.join(work, 'extensions/work/oak-assistant', server);
        fs.cpSync(staging, runtime, { recursive: true });
        nativePackage(`@typescript/typescript-${target}`, runtime);
        for (const suffix of target.startsWith('linux-') ? ['-glibc', '-musl'] : ['']) {
            nativePackage(`@parcel/watcher-${target}${suffix}`, runtime);
        }
        const compiler = path.join(runtime, `node_modules/@typescript/typescript-${target}/lib/tsc${target.startsWith('win32-') ? '.exe' : ''}`);
        fs.chmodSync(compiler, 0o755);
        const tar = path.join(output, `${server}.tar.gz`);
        const zip = path.join(work, `oak-assistant-zed-${version}-${target}.zip`);
        execFileSync('tar', ['-czf', tar, '-C', runtime, '.']);
        if (process.platform === 'win32') execFileSync('tar', ['-acf', zip, '-C', work, 'extensions']);
        else execFileSync('zip', ['-qr', zip, 'extensions'], { cwd: work });
        fs.copyFileSync(zip, path.join(output, path.basename(zip)));
        for (const file of [tar, zip]) {
            hashes.push(`${createHash('sha256').update(fs.readFileSync(file)).digest('hex')}  ${path.basename(file)}`);
        }
        fs.rmSync(runtime, { recursive: true });
        console.log(`Created ${path.basename(tar)} and ${path.basename(zip)}`);
    }
    fs.writeFileSync(checksums, hashes.join('\n') + '\n');
}

try {
    const manifest = fs.readFileSync(path.join(root, 'adapters/zed/extension.toml'), 'utf8');
    const rust = fs.readFileSync(path.join(adapter, 'src/lib.rs'), 'utf8');
    if (manifest.match(/^version\s*=\s*"([^"]+)"/mu)?.[1] !== version || !rust.includes(`const SERVER_VERSION: &str = "${version}";`)) {
        throw new Error('Zed manifest, server and VS Code versions must match.');
    }
    for (const entry of ['dist/src', 'dist/typescript-plugin', 'dist/oak-cli-resolver.js', 'locales']) copy(entry);
    fs.copyFileSync(path.join(adapter, 'LICENSE'), path.join(staging, 'LICENSE'));
    const files = execFileSync(process.execPath, [npm, 'ls', '--all', '--omit=dev', '--parseable'], { cwd: root, encoding: 'utf8' });
    const dependencies = files.trim().split(/\r?\n/u).slice(1).map(file => path.relative(root, file));
    const plugin = path.join('node_modules', 'oak-wechat-mp-typescript-plugin');
    for (const dependency of dependencies) {
        if (release && dependency.startsWith(path.join('node_modules', '@parcel', 'watcher-'))) continue;
        if (dependency.startsWith(`node_modules${path.sep}`) && dependency !== plugin) {
            const destination = path.join(staging, dependency);
            const source = path.join(root, dependency);
            fs.mkdirSync(path.dirname(destination), { recursive: true });
            fs.cpSync(source, destination, {
                recursive: true, dereference: true,
                filter: file => file !== path.join(source, 'node_modules'),
            });
        }
    }
    copy('node_modules/typescript-native-api');
    stageTypeScriptServerPlugin(staging);
    const cli = stageOakCliRuntime(staging);
    fs.writeFileSync(path.join(staging, 'package.json'), JSON.stringify({ name: 'oak-language-server', version, private: true, oakCli: cli.version }));
    fs.mkdirSync(output, { recursive: true });
    if (release) packageRelease();
    else {
        copy(`node_modules/@typescript/typescript-${host}`);
        const out = path.join(output, `oak-language-server-${version}-${host}.tar.gz`);
        execFileSync('tar', ['-czf', out, '-C', staging, '.'], { stdio: 'inherit' });
        console.log(`Created ${out}`);
    }
} finally {
    fs.rmSync(work, { recursive: true, force: true });
}

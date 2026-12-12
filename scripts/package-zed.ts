import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { stageOakCliRuntime, stageTypeScriptServerPlugin } from './package-vsix';

const root = path.resolve(__dirname, '../..');
const npm = process.env.npm_execpath;
if (!npm) throw new Error('Run this packager through npm run package:zed.');
const runtimeRequire = createRequire(path.join(root, 'package.json'));
const { version } = runtimeRequire('./package.json') as { version: string };
const platformPackage = `@typescript/typescript-${process.platform}-${process.arch}`;
const staging = fs.mkdtempSync(path.join(os.tmpdir(), 'oak-zed-package-'));
const out = path.join(root, 'artifacts', `oak-language-server-${version}-${process.platform}-${process.arch}.tar.gz`);

function copy(relative: string) {
    const destination = path.join(staging, relative);
    fs.mkdirSync(path.dirname(destination), { recursive: true });
    fs.cpSync(path.join(root, relative), destination, { recursive: true, dereference: true });
}

try {
    const manifest = fs.readFileSync(path.join(root, 'adapters/zed/extension.toml'), 'utf8');
    if (!manifest.match(/^version\s*=\s*"([^"]+)"/mu)?.[1] || manifest.match(/^version\s*=\s*"([^"]+)"/mu)?.[1] !== version) {
        throw new Error('Zed and VS Code manifest versions must match.');
    }
    for (const entry of ['dist/src', 'dist/typescript-plugin', 'dist/oak-cli-resolver.js', 'locales', 'LICENSE']) copy(entry);
    const files = execFileSync(process.execPath, [npm, 'ls', '--all', '--omit=dev', '--parseable'], { cwd: root, encoding: 'utf8' });
    const dependencies = files.trim().split(/\r?\n/u).slice(1).map(file => path.relative(root, file));
    const plugin = path.join('node_modules', 'oak-wechat-mp-typescript-plugin');
    for (const dependency of dependencies) {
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
    copy(path.relative(root, path.dirname(runtimeRequire.resolve(`${platformPackage}/package.json`))));
    stageTypeScriptServerPlugin(staging);
    const cli = stageOakCliRuntime(staging);
    fs.writeFileSync(path.join(staging, 'package.json'), JSON.stringify({ name: 'oak-language-server', version, private: true, oakCli: cli.version }));
    fs.mkdirSync(path.dirname(out), { recursive: true });
    execFileSync('tar', ['-czf', out, '-C', staging, '.'], { stdio: 'inherit' });
    console.log(`Created ${out}`);
} finally {
    fs.rmSync(staging, { recursive: true, force: true });
}

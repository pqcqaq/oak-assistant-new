#!/usr/bin/env node
'use strict';

const { execFileSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const repo = 'pqcqaq/oak-assistant-new';

// Use Zed's existing language extensions rather than registering competing
// languages for the same suffixes. Pin the registry archives, not just versions.
const styleExtensions = [
    ['less', '0.1.0', 'b6ec4c792d4b8a7211416c0b7c7ca296407d2adca095665635d7a55c015e85bc'],
    ['scss', '0.2.1', '5b4fb516b34fb7cb250805728470cec5adf6c3831a5a4703b101fca821e254f1'],
];

function installStyles(directory, download) {
    const extensions = path.join(directory, 'extensions');
    const installed = path.join(extensions, 'installed');
    fs.mkdirSync(installed, { recursive: true });
    const staging = fs.mkdtempSync(path.join(extensions, '.oak-styles-'));
    try {
        const missing = styleExtensions.filter(([id]) => !fs.lstatSync(path.join(installed, id), { throwIfNoEntry: false }));
        for (const [id, version, digest] of missing) {
            const archive = path.join(staging, `${id}.tar.gz`);
            download(`https://api.zed.dev/extensions/${id}/${version}/download`, archive);
            if (createHash('sha256').update(fs.readFileSync(archive)).digest('hex') !== digest) {
                throw new Error(`SHA-256 mismatch for ${id} ${version}.`);
            }
            const target = path.join(staging, id);
            fs.mkdirSync(target);
            execFileSync('tar', ['-xzf', archive, '-C', target]);
        }
        if (missing.length) fs.rmSync(path.join(extensions, 'index.json'), { force: true });
        for (const [id] of missing) fs.renameSync(path.join(staging, id), path.join(installed, id));
    } finally {
        fs.rmSync(staging, { recursive: true, force: true });
    }
}

function dataDirectory(platform) {
    if (process.env.OAK_ZED_DATA_DIR) return path.resolve(process.env.OAK_ZED_DATA_DIR);
    switch (platform) {
        case 'win32': return path.join(process.env.LOCALAPPDATA, 'Zed');
        case 'darwin': return path.join(os.homedir(), 'Library/Application Support/Zed');
        case 'linux': return path.join(process.env.FLATPAK_XDG_DATA_HOME || process.env.XDG_DATA_HOME || path.join(os.homedir(), '.local/share'), 'zed');
        default: throw new Error(`Unsupported platform: ${platform}`);
    }
}

function selectAsset(release, platform, arch) {
    const version = /^v?(\d+\.\d+\.\d+)$/.exec(release.tag_name)?.[1];
    if (!version) throw new Error(`Unexpected release tag: ${release.tag_name}`);
    const target = `${platform}-${arch}`;
    const prefix = `oak-assistant-zed-${version}-`;
    const name = `${prefix}${target}.zip`;
    const asset = release.assets.find(item => item.name === name);
    if (!asset) {
        const available = release.assets.filter(item => item.name.startsWith(prefix) && item.name.endsWith('.zip'))
            .map(item => item.name.slice(prefix.length, -4));
        throw new Error(`No ${target} ZIP in ${release.tag_name}. Available: ${available.join(', ') || 'none'}.`);
    }
    if (!/^sha256:[a-f0-9]{64}$/.test(asset.digest)) throw new Error(`Missing SHA-256 for ${name}.`);
    return { version, target, name, digest: asset.digest, url: `https://github.com/${repo}/releases/download/${release.tag_name}/${name}` };
}

function install(directory, asset, download) {
    const extensions = path.join(directory, 'extensions');
    const extension = 'installed/oak-assistant';
    const runtime = `work/oak-assistant/oak-language-server-${asset.version}-${asset.target}`;
    fs.mkdirSync(extensions, { recursive: true });
    const staging = fs.mkdtempSync(path.join(extensions, '.oak-install-'));
    const zip = path.join(staging, 'oak.zip');
    const unpacked = path.join(staging, 'extensions');
    let keepBackup = false;
    try {
        download(asset.url, zip);
        const actual = createHash('sha256').update(fs.readFileSync(zip)).digest('hex');
        if (`sha256:${actual}` !== asset.digest) throw new Error(`SHA-256 mismatch for ${asset.name}.`);
        if (process.platform === 'win32') {
            execFileSync(path.join(process.env.SystemRoot, 'System32', 'tar.exe'), ['-xf', zip, '-C', staging]);
        } else {
            execFileSync('unzip', ['-q', zip, '-d', staging]);
        }
        const manifest = fs.readFileSync(path.join(unpacked, extension, 'extension.toml'), 'utf8');
        if (!/^id\s*=\s*"oak-assistant"\s*$/m.test(manifest) || /^version\s*=\s*"([^"]+)"/m.exec(manifest)?.[1] !== asset.version) {
            throw new Error('The extension manifest does not match the release.');
        }
        const compiler = `${runtime}/node_modules/@typescript/typescript-${asset.target}/lib/tsc${asset.target.startsWith('win32-') ? '.exe' : ''}`;
        for (const file of [`${extension}/extension.wasm`, `${extension}/grammars/xml.wasm`, `${runtime}/dist/src/adapters/zed/server.js`, compiler]) {
            if (!fs.statSync(path.join(unpacked, file)).isFile()) throw new Error(`Invalid package entry: ${file}`);
        }
        if (!asset.target.startsWith('win32-')) fs.chmodSync(path.join(unpacked, compiler), 0o755);

        // Swap only the versioned runtime and Oak extension. Keep backups until both moves succeed.
        const moves = [];
        try {
            for (const relative of [runtime, extension]) {
                const dest = path.join(extensions, relative);
                fs.mkdirSync(path.dirname(dest), { recursive: true });
                const backup = path.join(staging, path.basename(dest));
                const current = fs.lstatSync(dest, { throwIfNoEntry: false });
                if (current) {
                    if (!current.isDirectory() || current.isSymbolicLink()) throw new Error(`Refusing to replace a file or development link: ${dest}`);
                    fs.renameSync(dest, backup);
                    moves.push([backup, dest]);
                }
                const source = path.join(unpacked, relative);
                fs.renameSync(source, dest);
                moves.push([dest, source]);
            }
            // Zed can reuse a stale index when its timestamp is newer than installed/.
            fs.rmSync(path.join(extensions, 'index.json'), { force: true });
        } catch (error) {
            try {
                for (const [from, to] of moves.reverse()) fs.renameSync(from, to);
            } catch (rollback) {
                keepBackup = true;
                throw new Error(`${error.message}\nRestore failed: ${rollback.message}\nBackup: ${staging}`);
            }
            throw error;
        }
    } finally {
        if (!keepBackup) fs.rmSync(staging, { recursive: true, force: true, maxRetries: 3 });
    }
}

if (require.main === module) {
    try {
        const directory = dataDirectory(process.platform);
        const curl = process.platform === 'win32' ? 'curl.exe' : 'curl';
        const flags = ['-fsSL', '--proto', '=https', '--connect-timeout', '15', '--max-time', '180', '--retry', '2'];
        const download = (url, file) => execFileSync(curl, [...flags, '-o', file, url]);
        if (process.argv.includes('--styles')) {
            installStyles(directory, download);
            console.log(`LESS and SCSS & SASS are present in ${directory}. Restart Zed to load them.`);
        } else {
            const release = JSON.parse(execFileSync(curl, [...flags, `https://api.github.com/repos/${repo}/releases/latest`], { encoding: 'utf8' }));
            const asset = selectAsset(release, process.platform, process.arch);
            console.log(`Downloading ${asset.name} ...`);
            install(directory, asset, download);
            console.log(`Installed Oak Assistant (oak-team) ${asset.version} in ${directory}. Restart Zed to load it.`);
        }
    } catch (error) {
        console.error(`Oak Assistant installation failed: ${error.message}`);
        process.exitCode = 1;
    }
}

module.exports = { dataDirectory, selectAsset, install, installStyles };

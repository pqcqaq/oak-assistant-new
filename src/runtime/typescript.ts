import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { lock } from 'proper-lockfile';
import { gt, rcompare } from 'semver';
import { startTs7Backend } from '../adapters/zed/ts7-backend';
import { readConfig, runtimeDirectory, configFile, type RuntimeConfig } from './config';
import { downloadRuntime, latestVersion, validVersion } from './download';

const currentFile = path.join(runtimeDirectory, 'current.json');
const platformPackage = `@typescript/typescript-${process.platform}-${process.arch}`;

function versionDirectory(version: string) {
    if (!validVersion(version)) throw new Error(`Unsupported TypeScript version: ${version}`);
    return path.join(runtimeDirectory, version);
}

export function inspectRuntime(root: string) {
    const modules = path.join(root, 'node_modules');
    function packageVersion(name: string): string {
        const file = path.join(modules, name, 'package.json');
        const manifest: unknown = JSON.parse(fs.readFileSync(file, 'utf8'));
        if (!manifest || typeof manifest !== 'object' || !('name' in manifest) || manifest.name !== name ||
            !('version' in manifest) || typeof manifest.version !== 'string' || !validVersion(manifest.version)) {
            throw new Error(`Expected ${name} for TypeScript 7.1+ at ${file}`);
        }
        return manifest.version;
    }
    const version = packageVersion('typescript');
    if (packageVersion(platformPackage) !== version) throw new Error(`TypeScript SDK and compiler versions differ at ${root}`);
    const executable = path.join(modules, platformPackage, 'lib', process.platform === 'win32' ? 'tsc.exe' : 'tsc');
    fs.accessSync(executable, fs.constants.X_OK);
    const load = createRequire(path.join(root, 'package.json'));
    for (const entry of ['typescript/ast', 'typescript/async', 'typescript/fs']) load.resolve(entry);
    return { root, version, executable, load };
}

function installed(version: string) {
    const runtime = inspectRuntime(versionDirectory(version));
    if (runtime.version !== version) throw new Error(`Expected TypeScript ${version} in ${runtime.root}`);
    return runtime;
}

function selection(): { current?: string; previous?: string } {
    if (!fs.existsSync(currentFile)) return {};
    const state = JSON.parse(fs.readFileSync(currentFile, 'utf8'));
    if (typeof state?.current !== 'string' || !validVersion(state.current) ||
        (state.previous !== undefined && (typeof state.previous !== 'string' || !validVersion(state.previous)))) {
        throw new Error(`Invalid TS7 selection at ${currentFile}`);
    }
    return state;
}

export function currentVersion() { return selection().current; }

export function listVersions() {
    if (!fs.existsSync(runtimeDirectory)) return [];
    return fs.readdirSync(runtimeDirectory, { withFileTypes: true })
        .filter(entry => entry.isDirectory() && validVersion(entry.name)).map(entry => entry.name).sort(rcompare);
}

async function exclusive<T>(action: () => Promise<T>) {
    fs.mkdirSync(runtimeDirectory, { recursive: true });
    const release = await lock(runtimeDirectory, { stale: 30000, retries: { retries: 240, minTimeout: 200, maxTimeout: 1000 } });
    try {
        return await action();
    } finally { await release(); }
}

// Exercise both halves of the SDK before publishing a new installation.
async function probe(root: string, expected: string) {
    const { executable, version, load } = inspectRuntime(root);
    if (version !== expected) throw new Error(`Downloaded TypeScript ${version}, expected ${expected}`);
    const compiler: typeof import('typescript-native-api/dist/api/async/api') = load('typescript/async');
    const backend = startTs7Backend(root, executable);
    const { connection } = backend;
    const timeout = setTimeout(() => { void backend.stop(); }, 15000);
    try {
        const result = await connection.sendRequest<{ serverInfo: { version: string } }>('initialize', {
            processId: process.pid, rootUri: null, capabilities: {}, initializationOptions: { runExternalCode: false },
        });
        if (result.serverInfo.version !== version) throw new Error(`Unexpected TS7 compiler version: ${result.serverInfo.version}`);
        await connection.sendNotification('initialized', {});
        const { pipe } = await connection.sendRequest<{ pipe: string }>('custom/initializeAPISession', {});
        const api = await compiler.API.fromLSPConnection({ pipe });
        await api.close();
        await connection.sendRequest('shutdown');
    } finally {
        clearTimeout(timeout);
        await backend.stop();
    }
}

async function install(config: RuntimeConfig, version: string) {
    const destination = versionDirectory(version);
    if (fs.existsSync(destination)) return installed(version).version;
    const stage = fs.mkdtempSync(path.join(runtimeDirectory, '.install-'));
    try {
        await downloadRuntime(config, version, stage);
        await probe(stage, version);
        fs.renameSync(stage, destination);
        return version;
    } finally {
        fs.rmSync(stage, { recursive: true, force: true });
    }
}

function select(version: string) {
    installed(version);
    const current = currentVersion();
    if (current !== version) {
        const temp = `${currentFile}.${process.pid}.tmp`;
        fs.writeFileSync(temp, JSON.stringify({ current: version, previous: current }));
        fs.renameSync(temp, currentFile);
    }
    return version;
}

export function installVersion(version: string) {
    return exclusive(() => install(readConfig(), version));
}

export function useVersion(version: string) {
    return exclusive(async () => select(version));
}

export function rollback() {
    return exclusive(async () => {
        const { previous } = selection();
        if (!previous) throw new Error('No previous TS7 version available');
        return select(previous);
    });
}

export async function updateRuntime(config = readConfig()) {
    if (config.path) throw new Error(`Using a local runtime. Clear ts7.path in ${configFile} to enable updates.`);
    const version = await latestVersion(config);
    return exclusive(async () => {
        const current = currentVersion();
        if (current && !gt(version, current)) return current;
        return select(await install(config, version));
    });
}

export async function resolveRuntime(overrides?: unknown) {
    const config = readConfig(overrides);
    if (config.path) return inspectRuntime(config.path);
    const current = currentVersion();
    if (current && fs.existsSync(versionDirectory(current))) {
        const runtime = installed(current);
        if (config.autoUpdate) {
            void updateRuntime(config).catch(error => console.warn(`[oak] TS7 update failed: ${error.message}`));
        }
        return runtime;
    }
    const version = await exclusive(async () => {
        const existing = currentVersion();
        if (existing && fs.existsSync(versionDirectory(existing))) return existing;
        try {
            return select(await install(config, await latestVersion(config)));
        } catch (error) {
            throw new Error(`Cannot install TS7. Set ts7.path in ${configFile} for offline use. ${String(error)}`, { cause: error });
        }
    });
    return installed(version);
}

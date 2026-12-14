import * as os from 'node:os';
import * as path from 'node:path';
import * as fs from 'node:fs';

export interface RuntimeConfig {
    path: string;
    channel: 'rc' | 'stable' | 'next';
    forceCdn: boolean;
    cdnUrl: string;
    autoUpdate: boolean;
}

function userDirectory(): string {
    if (process.platform === 'win32') {
        return path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), 'oak-assistant');
    }
    if (process.platform === 'darwin') {
        return path.join(os.homedir(), 'Library', 'Application Support', 'oak-assistant');
    }
    return path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), 'oak-assistant');
}

export const configFile = path.join(userDirectory(), 'config.json');
export const runtimeDirectory = path.resolve(
    process.platform === 'darwin'
        ? path.join(os.homedir(), 'Library', 'Caches', 'oak-assistant', 'runtimes', 'typescript', `${process.platform}-${process.arch}`)
        : process.platform === 'linux'
            ? path.join(process.env.XDG_CACHE_HOME || path.join(os.homedir(), '.cache'), 'oak-assistant', 'runtimes', 'typescript', `${process.platform}-${process.arch}`)
            : path.join(userDirectory(), 'runtimes', 'typescript', `${process.platform}-${process.arch}`)
);

const defaults: RuntimeConfig = {
    path: '',
    channel: 'rc',
    forceCdn: false,
    cdnUrl: 'https://registry.npmmirror.com',
    autoUpdate: true,
};

export function readConfig(overrides?: unknown): RuntimeConfig {
    let source: string;
    try {
        source = fs.readFileSync(configFile, 'utf8');
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') source = '{}';
        else throw new Error(`[oak] Could not read runtime config at ${configFile}.`, { cause: error });
    }
    let userConfig: unknown;
    try {
        userConfig = JSON.parse(source);
    } catch (error) {
        throw new Error(`[oak] Invalid JSON in runtime config at ${configFile}.`, { cause: error });
    }
    if (!userConfig || typeof userConfig !== 'object' || Array.isArray(userConfig)) {
        throw new Error(`[oak] Runtime config at ${configFile} must be a JSON object.`);
    }
    const root = userConfig as Record<string, unknown>;
    for (const key of Object.keys(root)) {
        if (key !== 'ts7') throw new Error(`[oak] Unknown runtime config field "${key}" in ${configFile}.`);
    }
    const config = root.ts7;
    if (config !== undefined && (!config || typeof config !== 'object' || Array.isArray(config))) {
        throw new Error(`[oak] Runtime config field "ts7" in ${configFile} must be an object.`);
    }
    const trusted = config && typeof config === 'object' && !Array.isArray(config)
        ? config as Record<string, unknown>
        : {};
    for (const key of Object.keys(trusted)) {
        if (!['path', 'channel', 'forceCdn', 'cdnUrl', 'autoUpdate'].includes(key)) {
            throw new Error(`[oak] Unknown runtime config field "ts7.${key}" in ${configFile}.`);
        }
    }
    if (trusted.path !== undefined && trusted.path !== '' && (typeof trusted.path !== 'string' || !path.isAbsolute(trusted.path))) {
        throw new Error(`[oak] Runtime config field "ts7.path" in ${configFile} must be an absolute path.`);
    }
    if (trusted.channel !== undefined && trusted.channel !== 'rc' && trusted.channel !== 'stable' && trusted.channel !== 'next') {
        throw new Error(`[oak] Runtime config field "ts7.channel" in ${configFile} must be rc, stable, or next.`);
    }
    if (trusted.forceCdn !== undefined && typeof trusted.forceCdn !== 'boolean') {
        throw new Error(`[oak] Runtime config field "ts7.forceCdn" in ${configFile} must be a boolean.`);
    }
    if (trusted.cdnUrl !== undefined && (typeof trusted.cdnUrl !== 'string' || !URL.canParse(trusted.cdnUrl) || new URL(trusted.cdnUrl).protocol !== 'https:')) {
        throw new Error(`[oak] Runtime config field "ts7.cdnUrl" in ${configFile} must be an HTTPS URL.`);
    }
    if (trusted.autoUpdate !== undefined && typeof trusted.autoUpdate !== 'boolean') {
        throw new Error(`[oak] Runtime config field "ts7.autoUpdate" in ${configFile} must be a boolean.`);
    }
    const requested = overrides && typeof overrides === 'object' && !Array.isArray(overrides)
        ? overrides as Record<string, unknown>
        : {};

    const result: RuntimeConfig = { ...defaults };
    if (typeof trusted.path === 'string') result.path = trusted.path;
    if (trusted.channel === 'rc' || trusted.channel === 'stable' || trusted.channel === 'next') result.channel = trusted.channel;
    if (typeof trusted.forceCdn === 'boolean') result.forceCdn = trusted.forceCdn;
    if (typeof trusted.cdnUrl === 'string') result.cdnUrl = trusted.cdnUrl;
    if (typeof trusted.autoUpdate === 'boolean') result.autoUpdate = trusted.autoUpdate;

    const unsafe: string[] = [];
    for (const [key, value] of Object.entries(requested)) {
        if (key === 'autoUpdate' && typeof value === 'boolean') result.autoUpdate = value;
        else if (key === 'channel' && (value === 'rc' || value === 'stable' || value === 'next')) result.channel = value;
        else if (key === 'forceCdn' && typeof value === 'boolean' && (!result.forceCdn || value)) result.forceCdn = value;
        else unsafe.push(key);
    }
    if (unsafe.length) console.warn(`[oak] Ignored unsafe runtime config override(s): ${unsafe.join(', ')}.`);
    return result;
}

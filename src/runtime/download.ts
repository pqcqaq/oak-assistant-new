import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { extract } from 'tar';
import { parse, rsort } from 'semver';
import type { RuntimeConfig } from './config';

const official = 'https://registry.npmjs.org';

export function validVersion(version: string) {
    const parsed = parse(version);
    return parsed !== null && parsed.version === version && parsed.major === 7 && parsed.minor >= 1;
}

async function request(base: URL, url: URL) {
    const signal = AbortSignal.timeout(60_000);
    for (let redirects = 0; redirects <= 5; redirects++) {
        const mirror = base.origin === 'https://registry.npmmirror.com' && url.origin === 'https://cdn.npmmirror.com';
        if (url.origin !== base.origin && !mirror) throw new Error(`Unexpected registry redirect to ${url.origin}`);
        const response = await fetch(url, { signal, redirect: 'manual' });
        if (response.ok) return response;
        await response.body?.cancel();
        const location = response.headers.get('location');
        if (!location || response.status < 300 || response.status >= 400) throw new Error(`HTTP ${response.status} for ${url}`);
        url = new URL(location, url);
    }
    throw new Error(`Too many redirects from ${base}`);
}

async function fromRegistry<T>(config: RuntimeConfig, action: (base: URL) => Promise<T>) {
    const cdn = new URL(config.cdnUrl.replace(/\/*$/, '/'));
    if (config.forceCdn) return action(cdn);
    try { return await action(new URL(official)); }
    catch (primary) {
        try { return await action(cdn); }
        catch (secondary) { throw new Error(`${official}: ${primary}. ${cdn}: ${secondary}`, { cause: secondary }); }
    }
}

export function latestVersion(config: RuntimeConfig) {
    return fromRegistry(config, async base => {
        const response = await request(base, new URL('-/package/typescript/dist-tags', base));
        const tags: unknown = await response.json();
        if (!tags || typeof tags !== 'object') throw new Error(`Invalid dist-tags from ${base}`);
        const candidates = Object.values(tags).filter((value): value is string => {
            if (typeof value !== 'string' || !validVersion(value)) return false;
            const pre = parse(value)?.prerelease[0];
            return pre === undefined || (pre === 'rc' && config.channel !== 'stable') || (pre === 'dev' && config.channel === 'next');
        });
        const version = rsort(candidates)[0];
        if (!version) throw new Error(`No TypeScript 7.1+ release for channel ${config.channel} at ${base}`);
        return version;
    });
}

async function archive(base: URL, name: string, version: string) {
    const response = await request(base, new URL(`${name.replace('/', '%2f')}/${version}`, base));
    const manifest = await response.json();
    if (manifest?.name !== name || manifest.version !== version || typeof manifest.dist?.tarball !== 'string' ||
        typeof manifest.dist.integrity !== 'string') throw new Error(`Invalid metadata for ${name}@${version}`);
    let url = new URL(manifest.dist.tarball, base);
    if (base.origin !== official && url.origin === official) url = new URL(url.pathname.slice(1), base);
    const data = Buffer.from(await (await request(base, url)).arrayBuffer());
    const digest = createHash('sha512').update(data).digest('base64');
    if (!manifest.dist.integrity.split(/\s+/).includes(`sha512-${digest}`)) throw new Error(`Integrity check failed for ${name}@${version}`);
    return data;
}

export async function downloadRuntime(config: RuntimeConfig, version: string, directory: string) {
    if (!validVersion(version)) throw new Error(`Unsupported TypeScript version: ${version}`);
    const names = ['typescript', `@typescript/typescript-${process.platform}-${process.arch}`];
    const archives = await fromRegistry(config, base => Promise.all(names.map(name => archive(base, name, version))));
    for (const [index, data] of archives.entries()) {
        const cwd = path.join(directory, 'node_modules', names[index]);
        fs.mkdirSync(cwd, { recursive: true });
        const file = path.join(directory, 'package.tgz');
        await fs.promises.writeFile(file, data);
        await extract({ file, cwd, strict: true, strip: 1,
            filter: (file, entry) => file.startsWith('package/') && !file.split(/[\\/]/).includes('..') &&
                'type' in entry && (entry.type === 'File' || entry.type === 'Directory'),
        });
        await fs.promises.unlink(file);
    }
    if (process.platform !== 'win32') fs.chmodSync(path.join(directory, 'node_modules', names[1], 'lib/tsc'), 0o755);
}

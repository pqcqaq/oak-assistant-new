import fs from 'node:fs';
import { spawn } from 'node:child_process';
import { InvalidArgumentError, type Command } from 'commander';

export function registerTypeScriptCommands(program: Command) {
    const ts = program.command('ts')
        .description('Manage the shared TypeScript runtime');

    for (const [name, description] of [
        ['version', 'Show the configured and default TypeScript versions'],
        ['list', 'List installed versions'],
    ]) {
        ts.command(name).description(description).action(showVersions);
    }
    ts.command('check').description('Check which version is available').action(async () => {
        const { latestVersion } = await import('../runtime/download.js');
        const { readConfig } = await import('../runtime/config.js');
        console.log(`Latest version: ${await latestVersion(readConfig())}`);
    });
    ts.command('update').description('Install and select an available update').action(async () => {
        const { updateRuntime } = await import('../runtime/typescript.js');
        console.log(await updateRuntime());
    });
    ts.command('install').description('Install a specific version')
        .argument('<version>', 'TypeScript version', versionArgument)
        .action(async (version: string) => {
            const { installVersion } = await import('../runtime/typescript.js');
            console.log(await installVersion(version));
        });
    ts.command('use').description('Select an installed version')
        .argument('<version>', 'TypeScript version', versionArgument)
        .action(async (version: string) => {
            const { useVersion } = await import('../runtime/typescript.js');
            console.log(await useVersion(version));
        });
    ts.command('rollback').description('Select the previous version').action(async () => {
        const { rollback } = await import('../runtime/typescript.js');
        console.log(await rollback());
    });
    ts.command('open').description('Open the runtime cache directory').action(openRuntimeDirectory);
}

function versionArgument(value: string) {
    if (!value.trim()) throw new InvalidArgumentError('Expected a TypeScript version.');
    return value;
}

async function showVersions() {
    const { configFile, readConfig, runtimeDirectory } = await import('../runtime/config.js');
    const { currentVersion, inspectRuntime, listVersions } = await import('../runtime/typescript.js');
    const config = readConfig();
    const installed = listVersions();
    console.log(`Runtime directory: ${runtimeDirectory}`);
    console.log(`Config file: ${configFile}`);
    console.log(`Current version: ${currentVersion() ?? 'none'}`);
    console.log(`Installed versions: ${installed.length ? installed.join(', ') : 'none'}`);
    if (config.path) {
        const local = inspectRuntime(config.path);
        console.log(`Configured runtime: ${local.version} (${local.root})`);
    }
}

async function openRuntimeDirectory() {
    const { runtimeDirectory } = await import('../runtime/config.js');
    fs.mkdirSync(runtimeDirectory, { recursive: true });
    const executable = process.platform === 'win32' ? 'explorer' : process.platform === 'darwin' ? 'open' : 'xdg-open';
    await new Promise<void>((resolve, reject) => {
        const child = spawn(executable, [runtimeDirectory], { detached: true, stdio: 'ignore' });
        child.once('error', reject);
        child.once('spawn', () => {
            child.unref();
            resolve();
        });
    });
}

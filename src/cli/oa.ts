#!/usr/bin/env node
import { Command, CommanderError, InvalidArgumentError, Option } from 'commander';
import { requestDirectory, requestFile } from './client';
import { registerTypeScriptCommands } from './typescript';

const program = new Command('oa')
    .description('Oak Assistant project diagnostics and authoring tools')
    .allowExcessArguments(false)
    .showHelpAfterError('(add --help for usage)')
    .exitOverride();

for (const [name, description] of [
    ['start', 'Start the project service'],
    ['alive', 'Show the project service status'],
    ['stop', 'Stop the project service'],
] as const) {
    program.command(name)
        .description(description)
        .argument('[directory]', 'Oak project directory', '.')
        .action(async (directory: string) => { process.exitCode = await requestDirectory(name, directory); });
}

program.command('logs')
    .description('Read the project service log')
    .argument('[directory]', 'Oak project directory', '.')
    .option('--tail <lines>', 'Number of lines to show', value => {
        if (!/^\d+$/.test(value)) throw new InvalidArgumentError('Expected a nonnegative integer.');
        return value;
    }, '100')
    .option('-f, --f', 'Follow new log entries')
    .option('--err', 'Show only errors')
    .action(async (directory: string, options: { tail: string; f?: boolean; err?: boolean }) => {
        const args = ['--tail', options.tail];
        if (options.f) args.push('--f');
        if (options.err) args.push('--err');
        process.exitCode = await requestDirectory('logs', directory, args);
    });

program.command('diagnose')
    .description('Check a saved source file')
    .argument('<file>', 'File to diagnose')
    .option('--json', 'Print diagnostics as JSON')
    .action(async (file: string, options: { json?: boolean }) => {
        process.exitCode = await requestFile('diagnose', file, options.json ? ['--json'] : []);
    });

program.command('create')
    .description('Create an Oak component or page')
    .argument('<directory>', 'Destination under src/components or src/pages')
    .option('--entity <name>', 'Associated Oak entity')
    .option('--list', 'Create a List component for the specified entity')
    .option('--platforms <names>', 'Comma-separated platforms: webPc, miniProgram, native, desktop')
    .option('--dry-run', 'Print the planned changes')
    .action(async (directory: string, options: { entity?: string; list?: boolean; platforms?: string; dryRun?: boolean }) => {
        if (options.list && !options.entity) throw new Error('--list requires --entity');
        const args: string[] = [];
        if (options.entity !== undefined) args.push(`--entity=${options.entity}`);
        if (options.list) args.push('--list');
        if (options.platforms !== undefined) args.push(`--platforms=${options.platforms}`);
        if (options.dryRun) args.push('--dry-run');
        process.exitCode = await requestFile('create', directory, args);
    });

program.command('transfer')
    .description('Convert a TypeScript file to platform-specific files')
    .argument('<file>', 'Source .ts or .tsx file')
    .addOption(new Option('--layout <layout>', 'Output layout').choices(['directory', 'flat']))
    .option('--platforms <names>', 'Comma-separated platforms: web, mp, native, backend')
    .option('--dry-run', 'Print the planned changes')
    .action(async (file: string, options: { layout?: string; platforms?: string; dryRun?: boolean }) => {
        const args: string[] = [];
        if (options.layout !== undefined) args.push(`--layout=${options.layout}`);
        if (options.platforms !== undefined) args.push(`--platforms=${options.platforms}`);
        if (options.dryRun) args.push('--dry-run');
        process.exitCode = await requestFile('transfer', file, args);
    });

registerTypeScriptCommands(program);

const args = process.argv.slice(2);
if (args.length === 0 || (args.length === 1 && args[0] === 'ts')) args.push('--help');

program.parseAsync(args, { from: 'user' }).catch((error: unknown) => {
    if (error instanceof CommanderError) {
        process.exitCode = error.exitCode === 0 ? 0 : 2;
    } else {
        console.error(error instanceof Error ? error.message : String(error));
        process.exitCode = 2;
    }
});

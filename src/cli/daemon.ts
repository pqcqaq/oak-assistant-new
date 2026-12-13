import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { once } from 'node:events';
import { parseArgs } from 'node:util';
import { createInterface } from 'node:readline';
import { project, projectFile } from './project';
import { author } from './author';
import { startChecker } from './checker';

const paths = project(fs.realpathSync.native('.'));
const followers = new Map<net.Socket, boolean>();
let queue = Promise.resolve();
let stopping = false;

function log(message: string, error = false) {
    const output = `${new Date().toISOString()} ${error ? 'ERROR' : 'INFO'} ${message}`;
    fs.appendFileSync(paths.log, output + '\n');
    for (const [socket, errorsOnly] of followers) {
        if (error || !errorsOnly) socket.write(JSON.stringify({ output }) + '\n');
    }
}

function logs(socket: net.Socket, args: string[]) {
    const { values } = parseArgs({ args, options: {
        f: { type: 'boolean', short: 'f' }, err: { type: 'boolean' }, tail: { type: 'string', default: '100' },
    } });
    if (!/^\d+$/.test(values.tail)) throw new Error('--tail requires a nonnegative integer');
    const lines = fs.readFileSync(paths.log, 'utf8').trimEnd().split('\n');
    const selected = values.err ? lines.filter(line => line.includes(' ERROR ')) : lines;
    const output = selected.slice(Math.max(0, selected.length - Number(values.tail))).join('\n');
    if (values.f) {
        socket.write(JSON.stringify({ output }) + '\n');
        followers.set(socket, Boolean(values.err));
        socket.once('close', () => followers.delete(socket));
    } else socket.end(JSON.stringify({ output, code: 0 }) + '\n');
}

async function execute(checker: Awaited<ReturnType<typeof startChecker>>, args: string[]) {
    const [command, target, ...options] = args;
    const file = projectFile(paths.root, target);
    if (command === 'create' || command === 'transfer') {
        const operations = author(command, paths.root, file, options);
        log(`${command} ${args.slice(1).join(' ')}`);
        return { output: operations.join('\n'), code: 0 };
    }
    if (command !== 'diagnose') throw new Error('Unknown command');
    const { values } = parseArgs({ args: options, options: { json: { type: 'boolean' } } });
    const start = Date.now();
    const diagnostics = await checker.diagnose(file);
    const relative = path.relative(paths.root, file);
    const code = diagnostics.some(item => item.severity === 1) ? 1 : 0;
    log(`diagnose ${relative} ${diagnostics.length} diagnostics ${Date.now() - start}ms`, code === 1);
    const output = values.json ? JSON.stringify({ file, diagnostics }) : diagnostics.map(item => {
        const { line, character } = item.range.start;
        const level = ['info', 'error', 'warning', 'info', 'hint'][item.severity ?? 0];
        return `${relative}:${line + 1}:${character + 1} ${level} ${item.source ?? ''} ${item.code ?? ''} ${item.message}`;
    }).join('\n') || `${relative}: no diagnostics`;
    return { output, code };
}

const server = net.createServer(socket => {
    socket.on('error', error => log(error.message, true));
    const reader = createInterface({ input: socket });
    reader.on('error', () => socket.destroy());
    reader.once('line', line => {
        reader.close();
        socket.resume();
        void handle(socket, line).catch(error => {
            log(error.message, true);
            socket.end(JSON.stringify({ error: error.message }) + '\n');
        });
    });
});

async function handle(socket: net.Socket, line: string) {
    const args: unknown = JSON.parse(line);
    if (!Array.isArray(args) || !args.every(value => typeof value === 'string')) throw new Error('Invalid command');
    const checker = await ready;
    if (stopping) throw new Error('Oak Assistant is stopping');
    const [command, ...options] = args;
    if (command === 'logs') return logs(socket, options);
    if (command === 'start' || command === 'alive') {
        const output = `Oak Assistant ${command === 'start' ? 'already ' : ''}running (pid ${process.pid}, TS ${checker.version}) ${paths.root}`;
        socket.end(JSON.stringify({ output, code: 0 }) + '\n');
    } else if (command === 'stop') {
        await stop();
        socket.end(JSON.stringify({ output: 'Oak Assistant stopped', code: 0 }) + '\n');
    } else {
        // One mutable LSP document store. Keep open/diagnose/close atomic across clients.
        const result = queue.then(() => execute(checker, args));
        queue = result.then(() => undefined, () => undefined);
        socket.end(JSON.stringify(await result) + '\n');
    }
}

async function stop() {
    stopping = true;
    await queue;
    await (await ready).close();
    log('stopped');
    for (const socket of followers.keys()) socket.end('{"code":0}\n');
    fs.rmSync(paths.pid, { force: true });
    server.close();
    process.chdir(__dirname);
}

async function start() {
    server.listen(paths.socket);
    await once(server, 'listening');
    if (process.platform !== 'win32') fs.chmodSync(paths.socket, 0o600);
    const checker = await startChecker(paths.root, () => {
        log('TS7 exited unexpectedly', true);
        process.exit(1);
    });
    fs.writeFileSync(paths.pid, String(process.pid));
    log(`started pid ${process.pid} TS ${checker.version}`);
    process.once('SIGTERM', stop);
    process.once('SIGINT', stop);
    return checker;
}

const ready = start();
ready.then(() => {
    process.send?.('ready');
    process.disconnect?.();
}, error => {
    if (error.code !== 'EADDRINUSE') log(error.message, true);
    process.send?.(error.code === 'EADDRINUSE' ? 'busy' : error.message, () => process.exit(1));
});

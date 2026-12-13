#!/usr/bin/env node
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { project } from './project';

const help = `oa start|alive|stop [directory]
oa logs [directory] [--tail N] [--err] [--f|-f]
oa diagnose FILE [--json]
oa create src/components/NAME [--entity NAME [--list]] [--platforms webPc,miniProgram,native,desktop] [--dry-run]
oa transfer src/FILE.ts[x] [--platforms web,mp,native,backend] [--layout directory|flat] [--dry-run]`;

async function request(socketPath: string, args: string[]) {
    const socket = net.createConnection(socketPath);
    const lines = createInterface({ input: socket });
    socket.write(JSON.stringify(args) + '\n');
    try {
        for await (const line of lines) {
            const { output, code, error } = JSON.parse(line);
            if (error) throw new Error(error);
            if (output) console.log(output);
            if (code !== undefined) return code;
        }
        throw new Error('Oak Assistant disconnected');
    } finally { socket.destroy(); }
}

async function main() {
    const [command, ...args] = process.argv.slice(2);
    if (!command || ['--help', '-h'].includes(command) || args.includes('--help')) return console.log(help);
    const isFile = ['diagnose', 'create', 'transfer'].includes(command);
    if (!isFile && !['start', 'stop', 'logs', 'alive'].includes(command)) throw new Error(help);
    let root = process.cwd();
    if (isFile) {
        if (!args[0] || args[0].startsWith('-')) throw new Error(help);
        args[0] = path.resolve(args[0]);
        root = path.dirname(args[0]);
        while (path.dirname(root) !== root && !fs.existsSync(path.join(root, 'oak.config.ts'))) root = path.dirname(root);
    } else if (args.length && !args[0].startsWith('-')) {
        root = path.resolve(args[0]);
        args.shift();
    }
    if (!isFile && command !== 'logs' && args.length) throw new Error(help);
    const paths = project(fs.realpathSync.native(root));
    if (command === 'start') {
        if (!fs.statSync(path.join(root, 'oak.config.ts'), { throwIfNoEntry: false })?.isFile()) throw new Error('Missing oak.config.ts. Not an Oak project.');
        if (!fs.statSync(path.join(root, 'node_modules'), { throwIfNoEntry: false })?.isDirectory()) throw new Error('Missing node_modules. Run npm i first.');
    }
    try {
        process.exitCode = await request(paths.socket, [command, ...args]);
        return;
    } catch (error) {
        if (!(error instanceof Error && 'code' in error && (error.code === 'ENOENT' || error.code === 'ECONNREFUSED'))) throw error;
        if (command !== 'start') throw new Error('Oak Assistant is not running. Run oa start . first.');
        if (error.code === 'ECONNREFUSED' && process.platform !== 'win32') fs.unlinkSync(paths.socket);
    }
    fs.mkdirSync(paths.cache, { recursive: true });
    const fd = fs.openSync(paths.log, 'a');
    const child = spawn(process.execPath, [path.join(__dirname, 'daemon.js')], {
        cwd: paths.root, detached: true, windowsHide: true, stdio: ['ignore', fd, fd, 'ipc'],
    });
    fs.closeSync(fd);
    const status = await new Promise<string>((resolve, reject) => {
        child.once('message', resolve);
        child.once('error', reject);
        child.once('exit', () => reject(new Error(`Startup failed. See ${paths.log}`)));
    });
    child.unref();
    if (status !== 'ready' && status !== 'busy') throw new Error(status);
    process.exitCode = await request(paths.socket, [status === 'ready' ? 'alive' : 'start']);
}

main().catch(error => {
    console.error(error.message);
    process.exitCode = 2;
});

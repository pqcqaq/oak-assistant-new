import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { project } from './project';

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

type DirectoryCommand = 'start' | 'alive' | 'logs' | 'stop';
type FileCommand = 'diagnose' | 'create' | 'transfer';

export function requestDirectory(command: DirectoryCommand, directory: string, options: string[] = []) {
    return requestProject(path.resolve(directory), [command, ...options]);
}

export function requestFile(command: FileCommand, file: string, options: string[]) {
    const target = path.resolve(file);
    let root = path.dirname(target);
    while (!fs.existsSync(path.join(root, 'oak.config.ts'))) {
        const parent = path.dirname(root);
        if (parent === root) throw new Error('Oak Assistant is not running. Run oa start . first.');
        root = parent;
    }
    return requestProject(root, [command, target, ...options]);
}

async function requestProject(root: string, args: string[]) {
    const paths = project(fs.realpathSync.native(root));
    const starting = args[0] === 'start';
    if (starting) {
        if (!fs.statSync(path.join(root, 'oak.config.ts'), { throwIfNoEntry: false })?.isFile()) throw new Error('Missing oak.config.ts. Not an Oak project.');
        if (!fs.statSync(path.join(root, 'node_modules'), { throwIfNoEntry: false })?.isDirectory()) throw new Error('Missing node_modules. Run npm i first.');
    }
    try {
        return await request(paths.socket, args);
    } catch (error) {
        if (!(error instanceof Error && 'code' in error && (error.code === 'ENOENT' || error.code === 'ECONNREFUSED'))) throw error;
        if (!starting) throw new Error('Oak Assistant is not running. Run oa start . first.');
        if (error.code === 'ECONNREFUSED' && process.platform !== 'win32') fs.rmSync(paths.socket, { force: true });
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
    return request(paths.socket, [status === 'ready' ? 'alive' : 'start']);
}

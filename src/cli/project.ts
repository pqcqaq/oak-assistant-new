import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import os from 'node:os';

export function project(root: string) {
    const cache = path.join(root, 'node_modules/.cache/oak-assistant-cli');
    const key = createHash('sha256').update(root).digest('hex').slice(0, 32);
    const socket = process.platform === 'win32' ? `\\\\.\\pipe\\oak-assistant-${key}`
        : path.join(os.tmpdir(), `oa-${process.getuid?.()}-${key}.sock`);
    return { root, cache, socket, pid: path.join(cache, 'pid'), log: path.join(cache, 'service.log') };
}

export function projectFile(root: string, file: string) {
    const target = path.resolve(root, file);
    function check(name: string) {
        const relative = path.relative(root, name);
        if (relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
            throw new Error('Path outside the Oak project');
        }
    }
    check(target);
    let existing = target;
    while (existing !== root && !fs.existsSync(existing)) existing = path.dirname(existing);
    check(fs.realpathSync.native(existing));
    return target;
}

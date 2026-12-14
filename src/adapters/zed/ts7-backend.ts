import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import type * as rpc from 'vscode-jsonrpc';

const load = createRequire(__filename);
export const jsonrpc = load('vscode-jsonrpc/node') as typeof rpc;

export function startTs7Backend(root: string, executable: string) {
    const child = spawn(executable, ['--lsp', '--stdio'], { cwd: root, stdio: ['pipe', 'pipe', 'inherit'], windowsHide: true });
    const connection = jsonrpc.createMessageConnection(child.stdout, child.stdin);
    const stopped = new Promise<void>(resolve => {
        child.once('close', () => { connection.dispose(); resolve(); });
    });
    child.once('error', error => { process.stderr.write(`Unable to start TS7: ${error.message}\n`); });
    connection.listen();
    return {
        connection,
        async stop() {
            const limit = setTimeout(() => child.kill(), 1500);
            try {
                if (child.exitCode === null && child.signalCode === null) {
                    await connection.sendNotification('exit').catch(() => undefined);
                    await stopped;
                }
            } finally { clearTimeout(limit); }
        },
    };
}

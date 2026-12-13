import fs from 'node:fs';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import { pathToFileURL } from 'node:url';
import type { Diagnostic } from 'vscode-languageserver-types';
import { startOakZedServer } from '../adapters/zed/server';
import { jsonrpc } from '../adapters/zed/ts7-backend';
import { resourceDiagnostics } from './resources';

const languages: Record<string, string> = {
    '.ts': 'typescript', '.tsx': 'typescriptreact', '.js': 'javascript', '.jsx': 'javascriptreact',
    '.mts': 'typescript', '.cts': 'typescript', '.mjs': 'javascript', '.cjs': 'javascript',
    '.xml': 'oak-wxml', '.wxml': 'oak-wxml', '.axml': 'oak-axml',
};

export async function startChecker(root: string, onExit: () => void) {
    const input = new PassThrough();
    const output = new PassThrough();
    const server = startOakZedServer(jsonrpc.createMessageConnection(input, output), onExit);
    const client = jsonrpc.createMessageConnection(output, input);
    client.onRequest('workspace/configuration', ({ items }: { items: unknown[] }) => items.map(() => ({})));
    client.listen();
    const { serverInfo } = await client.sendRequest<{ serverInfo: { version: string } }>('initialize', {
        rootUri: pathToFileURL(root).href,
        capabilities: { textDocument: { diagnostic: {} }, workspace: { configuration: true } },
    });
    await server.initialized();
    const changed = new Set<string>();
    const sources = path.join(root, 'src');
    const watcher = fs.existsSync(sources) ? fs.watch(sources, { recursive: true }, (_, name) => {
        if (name) changed.add(path.join(sources, name));
    }) : undefined;
    // Keep one buffer warm without pinning every project the client has visited.
    let open: { uri: string; text: string } | undefined;
    let version = 0;
    return {
        version: serverInfo.version,
        close() {
            watcher?.close();
            return server.close();
        },
        async diagnose(file: string) {
            const extension = path.extname(file).toLowerCase();
            const languageId = languages[extension];
            const text = fs.readFileSync(file, 'utf8');
            if (!languageId) return resourceDiagnostics(file, extension, text);
            if (changed.size) {
                const changes = Array.from(changed, name => ({ uri: pathToFileURL(name).href, type: fs.existsSync(name) ? 2 : 3 }));
                changed.clear();
                await client.sendNotification('workspace/didChangeWatchedFiles', { changes });
            }
            const uri = pathToFileURL(file).href;
            if (open?.uri !== uri) {
                await client.sendNotification('textDocument/didOpen', { textDocument: { uri, languageId, text, version: ++version } });
                if (open) await client.sendNotification('textDocument/didClose', { textDocument: { uri: open.uri } });
            } else if (open.text !== text) {
                await client.sendNotification('textDocument/didChange', {
                    textDocument: { uri, version: ++version }, contentChanges: [{ text }],
                });
            }
            open = { uri, text };
            const report = await client.sendRequest<{ items: Diagnostic[] }>('textDocument/diagnostic', { textDocument: { uri } });
            return report.items;
        },
    };
}

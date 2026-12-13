import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { once } from 'node:events';
import { createRequire } from 'node:module';
import test from 'node:test';
import { TextDocument } from 'vscode-languageserver-textdocument';
import { createTestWorkspace } from './run-vscode-tests';

type Rpc = { sendRequest<T = any>(method: string, params?: unknown): Promise<T>; sendNotification(method: string, params?: unknown): Promise<void>; listen(): void; dispose(): void; onRequest(method: string, handler: (params: any) => unknown): void; onNotification(method: string, handler: (params: any) => void): void };
const { createMessageConnection } = createRequire(__filename)('vscode-jsonrpc/node') as { createMessageConnection(input: NodeJS.ReadableStream, output: NodeJS.WritableStream): Rpc };

test('Zed server uses real TS7 for ordinary files and Oak Render alongside WXML', { timeout: 40000 }, async t => {
    const root = createTestWorkspace({ typeScriptFallback: true });
    const fixture = path.join(root, 'src', 'components', 'renderProbe');
    const server = process.env.OAK_ZED_SERVER || path.resolve(__dirname, '../src/adapters/zed/server.js');
    const child = spawn(process.execPath, [server, '--stdio'], {
        cwd: root, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true,
    });
    const finished = once(child, 'close');
    let stderr = '';
    child.stderr.on('data', chunk => { stderr += chunk.toString(); });
    const rpc = createMessageConnection(child.stdout, child.stdin);
    t.after(async () => {
        rpc.dispose();
        child.kill();
        await finished;
        fs.rmSync(root, { recursive: true, force: true });
        fs.rmSync(`${root}-general-source`, { recursive: true, force: true });
    });
    rpc.onRequest('workspace/configuration', ({ items }) => items.map(() => ({})));
    rpc.onRequest('client/registerCapability', () => null);
    rpc.onRequest('client/unregisterCapability', () => null);
    rpc.onNotification('textDocument/publishDiagnostics', () => {});
    rpc.listen();
    const rootUri = pathToFileURL(root).href;
    try {
        const initialized = await rpc.sendRequest<{ capabilities: Record<string, unknown> }>('initialize', { processId: process.pid, rootUri,
            workspaceFolders: [{ uri: rootUri, name: 'Oak' }], capabilities: { general: { positionEncodings: ['utf-16'] },
                textDocument: { diagnostic: {}, completion: { completionItem: { snippetSupport: true } },
                    semanticTokens: { requests: { full: true }, tokenTypes: ['variable', 'function', 'type', 'keyword'], tokenModifiers: [], formats: ['relative'] } },
                workspace: { configuration: true } } });
        assert.ok(initialized.capabilities.hoverProvider);
        const semanticCapability = initialized.capabilities.semanticTokensProvider as { legend?: { tokenTypes?: string[] }; full?: unknown } | undefined;
        const tokenTypes = semanticCapability?.legend?.tokenTypes;
        assert.ok(tokenTypes?.includes('keyword'));
        await rpc.sendNotification('initialized', {});
        async function open(file, languageId, text = fs.readFileSync(file, 'utf8')) {
            const uri = pathToFileURL(file).href;
            await rpc.sendNotification('textDocument/didOpen', { textDocument: { uri, languageId, version: 1, text } });
            const document = TextDocument.create(uri, languageId, 1, text);
            return { textDocument: { uri }, text, positionAt: (offset: number) => document.positionAt(offset) };
        }
        const plainPath = path.join(root, 'src', 'ordinary.ts');
        fs.writeFileSync(plainPath, 'export const legacy = "disk";\n');
        const plain = await open(plainPath, 'typescript', 'const plain = "unsaved" as const;\r\nplain;');
        assert.match(JSON.stringify(await rpc.sendRequest('textDocument/hover', { textDocument: plain.textDocument, position: { line: 1, character: 1 } })), /unsaved/);
        const plainTokens = await rpc.sendRequest<{ data: number[] }>('textDocument/semanticTokens/full', { textDocument: plain.textDocument });
        assert.ok(plainTokens.data.some((value, index) => index % 5 === 3 && tokenTypes[value] === 'variable'));

        const render = await open(path.join(fixture, 'web.tsx'), 'typescriptreact');
        async function lookup<T = unknown>(method: string, doc: { text: string; textDocument: { uri: string }; positionAt(offset: number): { line: number; character: number } }, search: string, delta = 1): Promise<T> {
            const offset = doc.text.indexOf(search);
            assert.ok(offset >= 0, search);
            return rpc.sendRequest<T>(`textDocument/${method}`, { textDocument: doc.textDocument, position: doc.positionAt(offset + delta) });
        }
        const props = await lookup<{ [key: string]: unknown }>('hover', render, '(props)', 2);
        assert.match(JSON.stringify(props), /streamEvents: (?:string\[\]|Array<string>)/);
        const candidates = await lookup<{ items?: Array<{ label: string }> } & Array<{ label: string }>>('completion', render, 'data.count', 5);
        assert.ok((candidates.items || candidates).some(entry => entry.label === 'streamEvents'));
        const definitions = await lookup<Array<{ uri?: string; targetUri?: string }>>('definition', render, 'streaming,', 1);
        assert.ok((definitions || []).some(entry => path.basename(fileURLToPath(entry.uri || entry.targetUri)) === 'index.ts'));
        const style = await lookup<Array<{ uri?: string; targetUri?: string }>>('definition', render, './web.module.less', 2);
        assert.ok((style || []).some(entry => /web\.module\.less$/u.test(entry.uri || entry.targetUri)));
        const diagnostics = await rpc.sendRequest<{ items: Array<{ code: string | number; message: string }> }>('textDocument/diagnostic', { textDocument: render.textDocument });
        assert.ok(diagnostics.items.some(entry => Number(entry.code) === 2339 && /missing/u.test(entry.message)));
        assert.ok(!diagnostics.items.some(entry => Number(entry.code) === 7006 && /props/u.test(entry.message)));

        const xml = await open(path.join(fixture, 'index.wxml'), 'oak-wxml', '<view wx:if="{{streaming}}">{{missingInZedTemplate}}</view>');
        const xmlDiagnostics = await rpc.sendRequest<{ items: Array<{ code: string | number; message: string }> }>('textDocument/diagnostic', { textDocument: xml.textDocument });
        assert.ok(xmlDiagnostics.items.some(entry => Number(entry.code) === 2339 && /missingInZedTemplate/u.test(entry.message)));
        assert.ok(!xmlDiagnostics.items.some(entry => /streaming/u.test(entry.message)));
        const xmlTokens = await rpc.sendRequest<{ data: number[] }>('textDocument/semanticTokens/full', { textDocument: xml.textDocument });
        assert.ok(xmlTokens.data.some((value, index) => index % 5 === 3 && tokenTypes[value] === 'keyword'));
        const reused = await open(path.join(root, 'src/components/reusedRender/index.xml'), 'oak-wxml');
        const reusedDiagnostics = await rpc.sendRequest<{ items: Array<{ code: string | number; message: string }> }>('textDocument/diagnostic', { textDocument: reused.textDocument });
        assert.ok(reusedDiagnostics.items.some(entry => Number(entry.code) === 2339 && /missingReusedXml/u.test(entry.message)));
        assert.ok(!reusedDiagnostics.items.some(entry => Number(entry.code) === 2339 && /reusedCount|reusedSummary/u.test(entry.message)));
        // Closing all source buffers must release the snapshots created for
        // render and XML analysis too. Reopening XML alone must still work.
        for (const doc of [plain, render, xml, reused]) await rpc.sendNotification('textDocument/didClose', { textDocument: doc.textDocument });
        const reopenedXml = await open(path.join(fixture, 'index.wxml'), 'oak-wxml', '<view>{{streaming}}{{missingAfterReopen}}</view>');
        const reopenedDiagnostics = await rpc.sendRequest<{ items: Array<{ code: number; message: string }> }>('textDocument/diagnostic', { textDocument: reopenedXml.textDocument });
        assert.ok(reopenedDiagnostics.items.some(entry => Number(entry.code) === 2339 && /missingAfterReopen/u.test(entry.message)));
        assert.ok(!reopenedDiagnostics.items.some(entry => /streaming/u.test(entry.message)));
        await rpc.sendRequest('shutdown');
        await rpc.sendNotification('exit');
        const [code] = await finished;
        assert.equal(code, 0, stderr);
    } catch (error) {
        throw new Error(`Oak LSP test failed: ${error instanceof Error ? error.stack : String(error)}\nServer stderr:\n${stderr}`, { cause: error });
    }
});

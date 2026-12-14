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
import type { Location } from 'vscode-languageserver-types';
import { createTestWorkspace } from './run-vscode-tests';
import { createZedOfflineFixture } from './zed-offline-fixture';

type Rpc = { sendRequest<T = any>(method: string, params?: unknown): Promise<T>; sendNotification(method: string, params?: unknown): Promise<void>; listen(): void; dispose(): void; onRequest(method: string, handler: (params: any) => unknown): void; onNotification(method: string, handler: (params: any) => void): void };
const { createMessageConnection } = createRequire(__filename)('vscode-jsonrpc/node') as { createMessageConnection(input: NodeJS.ReadableStream, output: NodeJS.WritableStream): Rpc };

test('Zed server uses real TS7 for ordinary files and Oak Render alongside WXML', { timeout: 40000 }, async t => {
    const root = createTestWorkspace({ typeScriptFallback: true });
    const offline = createZedOfflineFixture();
    const fixture = path.join(root, 'src', 'components', 'renderProbe');
    // A linked frontend package can resolve React.RefAttributes to an error type.
    // Keep the alias in the project's tsconfig only, not in the inferred project.
    const probe = path.join(root, 'src/components/xmlProbe');
    fs.mkdirSync(probe);
    fs.writeFileSync(path.join(probe, 'tsconfig.json'), JSON.stringify({
        extends: '../../../tsconfig.json',
        compilerOptions: { baseUrl: '.', paths: { '@project/*': ['../../*'], 'oak-frontend-base': ['./frontend'] } },
        files: ['index.ts'], include: [],
    }));
    fs.writeFileSync(path.join(probe, 'frontend.d.ts'), [
        'export type ComponentProps<D, E, P> = P & import("missing-react").RefAttributes<HTMLElement>;',
        'export type OakComponentData<D, E> = { oakLoading: boolean; oakFullpath: string };',
    ].join('\n'));
    fs.writeFileSync(path.join(probe, 'row.ts'), 'export interface Row { selectedRoomCount: number }');
    fs.writeFileSync(path.join(probe, 'index.ts'), [
        'import { OakComponent } from "../renderProbe/renderFramework";',
        'import type { Row } from "@project/components/xmlProbe/row";',
        'export default OakComponent({ data: { hasItems: false, items: [] as Row[] }, properties: { guestText: "" } });',
    ].join('\n'));
    const server = process.env.OAK_ZED_SERVER || path.resolve(__dirname, '../src/adapters/zed/server.js');
    const child = spawn(process.execPath, [server, '--stdio'], {
        cwd: root, env: offline.env, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true,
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
        offline.dispose();
    });
    rpc.onRequest('workspace/configuration', ({ items }) => items.map(() => ({})));
    rpc.onRequest('client/registerCapability', () => null);
    rpc.onRequest('client/unregisterCapability', () => null);
    rpc.onNotification('textDocument/publishDiagnostics', () => {});
    rpc.listen();
    const trip = process.env.OAK_ZED_TRIPSLAYER;
    const rootUri = pathToFileURL(root).href;
    try {
        const initialized = await rpc.sendRequest<{ capabilities: Record<string, unknown> }>('initialize', { processId: process.pid, rootUri, initializationOptions: { ts7: { path: offline.npmRoot, autoUpdate: false } },
            workspaceFolders: [{ uri: rootUri, name: 'fixture' }, ...(trip ? [{ uri: pathToFileURL(path.dirname(trip)).href, name: 'Oak' }] : [])], capabilities: { general: { positionEncodings: ['utf-16'] },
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
        // A plain package can share an Oak worktree and use the same directory names.
        const plainRoot = path.join(root, 'plain');
        fs.mkdirSync(path.join(plainRoot, 'src/entities'), { recursive: true });
        fs.writeFileSync(path.join(plainRoot, 'package.json'), '{"private":true}');
        fs.writeFileSync(path.join(plainRoot, 'tsconfig.json'), '{"compilerOptions":{"strict":true}}');
        const model = path.join(plainRoot, 'src/model.ts');
        fs.writeFileSync(model, 'export const user = { name: "Alice", age: 42 };');
        const entity = await open(path.join(plainRoot, 'src/entities/User.ts'), 'typescript',
            'import { user } from "../model"; export const title: number = user.name;');
        const entityReport = await rpc.sendRequest<{ items: { code: number }[] }>('textDocument/diagnostic', { textDocument: entity.textDocument });
        assert.deepEqual(entityReport.items.map(item => item.code), [2322]);
        const member = entity.positionAt(entity.text.indexOf('user.name') + 'user.'.length);
        const request = { textDocument: entity.textDocument, position: member };
        assert.match(JSON.stringify(await rpc.sendRequest('textDocument/hover', request)), /name: string/);
        assert.match(JSON.stringify(await rpc.sendRequest('textDocument/definition', request)), /model\.ts/);
        assert.match(JSON.stringify(await rpc.sendRequest('textDocument/completion', request)), /"label":"age"/);
        await rpc.sendNotification('textDocument/didClose', { textDocument: entity.textDocument });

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
        async function checkHovers(doc: Awaited<ReturnType<typeof open>>, cases: Record<string, RegExp>) {
            const failures: string[] = [];
            for (const [key, expected] of Object.entries(cases)) {
                const hover = await lookup<{ contents: { value: string } }>('hover', doc, key, key.lastIndexOf('.') + 2);
                if (!hover || !expected.test(hover.contents.value)) failures.push(`${key}: ${JSON.stringify(hover)}`);
            }
            assert.deepEqual(failures, []);
        }
        const mismatches: string[] = [];
        async function checkDefinition(doc: Awaited<ReturnType<typeof open>>, marker: string, file: string, name?: string, delta = 1, count = 1) {
            const result = await lookup<Location[]>('definition', doc, marker, delta);
            const destinations = (result || []).map(({ uri, range }) => {
                const text = uri === doc.textDocument.uri ? doc.text : fs.readFileSync(fileURLToPath(uri), 'utf8');
                return { file: fileURLToPath(uri).replace(/\\/g, '/'), name: TextDocument.create(uri, '', 1, text).getText(range), line: range.start.line };
            });
            if (destinations.length !== count || destinations.some(d => !d.file.endsWith(file) || name && d.name !== name)) {
                mismatches.push(`${marker} expected ${file}:${name || ''} x${count} got ${JSON.stringify(destinations).slice(0, 380)}`);
            }
        }
        if (trip) {
            const real = await open(path.join(trip, 'src/components/tripOptionSubRoom/list/index.xml'), 'oak-wxml');
            await checkHovers(real, { hasItems: /boolean/, items: /\[\]|Array</, 'item.id': /string/, 'item.selectedRoomCount': /number/,
                'guestText}}': /string/, 'nightCnt}}': /number/, oakLoading: /boolean/, oakFullpath: /string/, selectRoomCountMp: /=>/ });
            await checkDefinition(real, 'trip-option-sub-room-item', '/item/index.ts');
            for (const name of ['guestText', 'nightCnt', 'selectedRoomCount', 'handleSelectRoomCount']) {
                await checkDefinition(real, `${name}=`, '/item/index.ts', name);
            }
            await checkDefinition(real, '{{guestText}}', '/list/index.ts', 'guestText', 4);
            await checkDefinition(real, 'selectRoomCountMp', '/list/index.ts', 'selectRoomCountMp');
            await checkDefinition(real, 'item.selectedRoomCount', '/list/index.ts', 'selectedRoomCount', 7);
            await checkDefinition(real, 'wx:key="id', '/list/index.ts', 'id', 9);
            await rpc.sendNotification('textDocument/didClose', { textDocument: real.textDocument });
        }
        const page = await open(path.join(root, 'src/pages/diagnostics/index.xml'), 'oak-wxml');
        await checkDefinition(page, 'oak-card', '/oakCard/index.ts');
        await checkDefinition(page, 'currentStep=', '/oakCard/index.ts', 'currentStep');
        await checkDefinition(page, 'enabled=', '/oakCard/index.ts', 'enabled');
        await checkDefinition(page, 'title="Home', '/cell/props.js', 'title');
        await checkDefinition(page, 'genericValue=', '/genericPicker/index.ts', 'genericValue');
        await checkDefinition(page, 'onConfirm', '/diagnostics/index.ts', 'onConfirm');
        await checkDefinition(page, 'count <=', '/diagnostics/index.ts', 'count');
        await checkDefinition(page, 'summary', '/diagnostics/index.ts', 'summary');
        await checkDefinition(page, 'room.imageUrl', '/diagnostics/index.xml', 'room');
        await checkDefinition(page, 'room.imageUrl', '/diagnostics/index.ts', 'imageUrl', 7);
        await checkDefinition(page, 'importedClass', '/shared.less', undefined, 1, 2);
        await checkDefinition(page, './assets/photo.png', '/photo.png', undefined, 3);
        await checkDefinition(page, 'title\')', '.json', undefined, 2, 2);
        await rpc.sendNotification('textDocument/didClose', { textDocument: page.textDocument });
        const bindings = '<oak-card wx:if="{{count > 0}}" oak-value="{{emptyTitle}}" enabled="{{visible}}" current-step="n" missingProp="{{count}}"></oak-card>';
        const custom = await open(path.join(root, 'src/pages/diagnostics/index.wxml'), 'oak-wxml', bindings);
        await checkDefinition(custom, 'oak-value', '/oakCard/index.ts', 'oakValue');
        await checkDefinition(custom, 'emptyTitle', '/diagnostics/index.ts', 'emptyTitle');
        await checkDefinition(custom, 'current-step', '/oakCard/index.ts', 'currentStep');
        await checkDefinition(custom, 'missingProp', '', undefined, 1, 0);
        await checkDefinition(custom, '</oak-card', '/oakCard/index.ts', undefined, 4);
        const choices = await lookup<{ items: { label: string }[] }>('completion', custom, 'current-step="n', 'current-step="n'.length);
        if (!choices.items.some(item => item.label === 'negotiate')) mismatches.push('missing current-step literal completion');
        const step = await lookup<{ contents: { value: string } }>('hover', custom, 'current-step');
        if (!step?.contents.value.includes('negotiate')) mismatches.push(`current-step hover: ${JSON.stringify(step)}`);
        const dirtyChild = await open(path.join(root, 'src/components/oakCard/index.ts'), 'typescript',
            'import { OakComponent } from "oak-frontend-base";\r\nexport default OakComponent({data: {oakValue: 1},\r\nproperties: { oakValue: "" }});');
        const dirtyTarget = await lookup<Location[]>('definition', custom, 'oak-value');
        assert.equal(dirtyTarget[0]?.range.start.line, 2);
        assert.equal(dirtyTarget[0]?.range.start.character, 14);
        await rpc.sendNotification('textDocument/didClose', { textDocument: dirtyChild.textDocument });
        await checkDefinition(custom, 'oak-value', '/oakCard/index.ts', 'oakValue');
        await rpc.sendNotification('textDocument/didClose', { textDocument: custom.textDocument });
        const bad = await open(path.join(root, 'src/pages/diagnostics/index.xml'), 'oak-wxml', '<oak-card oakValue="{{count}}" enabled="yes" cardCount="many" />');
        const badDocument = TextDocument.create(bad.textDocument.uri, 'oak-wxml', 1, bad.text);
        const report = await rpc.sendRequest<{ items: import('vscode-languageserver-types').Diagnostic[] }>('textDocument/diagnostic', { textDocument: bad.textDocument });
        const ranges = report.items.filter(entry => entry.code === 2322).map(entry => badDocument.getText(entry.range));
        if (ranges.join(',') !== 'count,yes,many') mismatches.push(`assignment ranges: ${ranges.join(',')}`);
        await rpc.sendNotification('textDocument/didClose', { textDocument: bad.textDocument });
        for (const project of ['alpha', 'beta']) {
            const owner = path.join(root, project, 'src/pages/list');
            const childDir = path.join(root, project, 'src/components/item');
            fs.mkdirSync(owner, { recursive: true });
            fs.mkdirSync(childDir, { recursive: true });
            fs.writeFileSync(path.join(root, project, 'package.json'), JSON.stringify({ name: project }));
            fs.writeFileSync(path.join(owner, 'index.config.ts'), `export default CreatePageConfig({mp:{usingComponents:{'shared-item':'@project/components/item/index'}}});`);
            fs.writeFileSync(path.join(childDir, 'index.ts'), 'export default OakComponent({properties:{ guestText: "" }});');
            const axml = await open(path.join(owner, 'index.axml'), 'oak-axml', '<shared-item guest-text="{{guestText}}"/>');
            await checkDefinition(axml, 'guest-text', `/${project}/src/components/item/index.ts`, 'guestText');
            await rpc.sendNotification('textDocument/didClose', { textDocument: axml.textDocument });
        }
        assert.deepEqual(mismatches, []);
        const isolated = await open(path.join(probe, 'index.xml'), 'oak-wxml', '<view wx:if="{{hasItems}}" wx:for="{{items}}">{{item.selectedRoomCount}} {{guestText}} {{oakLoading}} {{oakPath}} {{badName}}</view>');
        await checkHovers(isolated, { hasItems: /boolean/, 'item.selectedRoomCount': /number/, guestText: /string/, oakLoading: /boolean/, oakPath: /string/ });
        const errors = await rpc.sendRequest<{ items: Array<{ code: number; message: string }> }>('textDocument/diagnostic', { textDocument: isolated.textDocument });
        assert.deepEqual(errors.items.filter(item => item.code === 2339).map(item => item.message.includes('badName')), [true]);
        const target = await lookup<Array<{ uri: string }>>('definition', isolated, 'hasItems');
        assert.ok(target.some(location => location.uri === pathToFileURL(path.join(probe, 'index.ts')).href));
        await rpc.sendNotification('textDocument/didClose', { textDocument: isolated.textDocument });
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

        const native = await open(path.join(fixture, 'render.native.tsx'), 'typescriptreact');
        const sass = await lookup<Array<{ uri: string; range: { start: { line: number } } }>>('definition', native, 'Styles.label', 8);
        assert.ok(sass.some(entry => entry.uri.endsWith('/render.native.scss') && entry.range.start.line === 3));
        await rpc.sendNotification('textDocument/didClose', { textDocument: native.textDocument });

        fs.writeFileSync(path.join(fixture, 'index.less'), '@color: red;\n.container { color: @color; }');
        const xml = await open(path.join(fixture, 'index.wxml'), 'oak-wxml', '<view class="container" wx:if="{{streaming}}"><view wx:for="{{streamEvents}}">{{item.toUpperCase()}}</view>{{count}}{{missingInZedTemplate}}</view>');
        const less = await lookup<Array<{ uri: string; range: { start: { line: number } } }>>('definition', xml, 'container');
        assert.ok(less.some(entry => entry.uri.endsWith('/index.less') && entry.range.start.line === 1));
        await checkHovers(xml, { streaming: /boolean/, streamEvents: /string\[\]|Array<string>/, count: /number/, 'item.toUpperCase': /=> string/ });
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

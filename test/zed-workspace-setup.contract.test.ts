import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import { parse } from 'jsonc-parser';
import { mergeOakSettings } from '../src/adapters/zed/workspace-setup';
import { jsonrpc } from '../src/adapters/zed/ts7-backend';

test('Zed setup merges JSONC without losing comments, other servers, file types or full mode', () => {
    const source = `{
        // custom settings
        "tab_size": 4,
        "languages": {
            "TSX": { "language_servers": ["eslint", /* keep */ "vtsls", "..."] },
            "TypeScript": { "language_servers": ["oak-assistant"], "formatter": "prettier" },
            "Oak WXML": { "semantic_tokens": "full", "language_servers": ["!oak-assistant", "..."] },
            "Oak AXML": { "semantic_tokens": "off", "language_servers": [] },
        },
        "file_types": { "Oak WXML": ["custom.xml", "**/src/pages/**/index.xml"], "CSS": ["*.wxss"] },
    }`.replaceAll('\n', '\r\n');
    const updated = mergeOakSettings(source);
    assert.equal(mergeOakSettings(updated), updated);
    assert.match(updated, /\/\/ custom settings/u);
    assert.match(updated, /\/\* keep \*\//u);
    assert.doesNotMatch(updated, /(?<!\r)\n/u);
    const config = parse(updated);
    assert.equal(config.tab_size, 4);
    assert.deepEqual(config.languages.TSX.language_servers, ['oak-assistant', 'eslint', '!vtsls', '!oak-workspace-setup', '...', '!typescript-language-server']);
    assert.deepEqual(config.languages.TypeScript, { language_servers: ['oak-assistant'], formatter: 'prettier' });
    assert.equal(config.languages['Oak WXML'].semantic_tokens, 'full');
    assert.deepEqual(config.languages['Oak WXML'].language_servers, ['oak-assistant', '...']);
    assert.deepEqual(config.languages['Oak AXML'], { semantic_tokens: 'combined', language_servers: ['oak-assistant'] });
    assert.deepEqual(config.file_types['Oak WXML'], ['custom.xml', '**/src/pages/**/index.xml', '**/src/components/**/index.xml']);
    assert.deepEqual(config.file_types.CSS, ['*.wxss']);
    assert.equal(mergeOakSettings('\uFEFF// blank').startsWith('\uFEFF// blank'), true);
    for (const text of ['[1]', '{bad', '{"languages": {}, "languages": {}}', '{"languages":{"TSX":false}}', '{"file_types":{"Oak WXML":[3]}}']) {
        assert.throws(() => mergeOakSettings(text), /settings.json/u);
    }
});

test('Zed setup protocol: confirm, cancel, close and persistent workspace-only dismissal', { timeout: 15000 }, async t => {
    const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'oak-setup-'));
    t.after(() => fs.rmSync(temp, { recursive: true, force: true }));
    const entry = path.resolve(__dirname, '../src/adapters/zed/workspace-setup.js');
    async function open(name: string, choice: number | null, expected: number, change?: () => void) {
        const root = path.join(temp, name);
        const settings = path.join(root, '.zed/settings.json');
        fs.mkdirSync(path.join(root, 'app/src'), { recursive: true });
        if (name !== 'plain') fs.writeFileSync(path.join(root, 'app/package.json'), '{"dependencies":{"oak-frontend-base":"*"}}');
        const child = spawn(process.execPath, ['-e', 'require(process.argv[1]).startSetup(process.argv[2])', entry, root], { windowsHide: true });
        const closed = once(child, 'close');
        const rpc = jsonrpc.createMessageConnection(child.stdout, child.stdin);
        let prompts = 0;
        let edits = 0;
        const notices: string[] = [];
        rpc.onRequest('window/showMessageRequest', ({ actions, message }) => {
            prompts++;
            assert.ok(message.includes(root));
            assert.deepEqual(actions.map(action => action.title), ['立即启用', '取消', '此工作区不再提示']);
            assert.equal(edits, 0);
            change?.();
            return choice === null ? null : actions[choice];
        });
        rpc.onRequest('workspace/applyEdit', ({ edit }) => {
            edits++;
            const operations = edit.documentChanges;
            if (operations[0]?.kind === 'create' && operations[0].uri.endsWith('.oak-assistant-setup-dismissed')) {
                assert.deepEqual(operations.shift(), { kind: 'create', uri: pathToFileURL(path.join(root, '.oak-assistant-setup-dismissed')).href });
                fs.writeFileSync(path.join(root, '.oak-assistant-setup-dismissed'), '');
                return { applied: true };
            }
            if (!fs.existsSync(settings)) {
                assert.deepEqual(operations.shift(), { kind: 'create', uri: pathToFileURL(settings).href });
                fs.mkdirSync(path.dirname(settings));
            }

            assert.equal(operations.length, 1);
            assert.equal(operations[0].textDocument.uri, pathToFileURL(settings).href);
            fs.writeFileSync(settings, operations[0].edits[0].newText);
            return { applied: true };
        });
        rpc.onNotification('window/showMessage', ({ message }) => { notices.push(message); });
        rpc.listen();
        try {
            await rpc.sendRequest('initialize', { locale: 'zh-CN' });
            await rpc.sendNotification('initialized', {});
            for (const file of ['other/index.ts', 'app/src/index.ts', 'app/src/web.tsx']) {
                await rpc.sendNotification('textDocument/didOpen', { textDocument: { uri: pathToFileURL(path.join(root, file)).href } });
            }
            // The response to each round-trip follows prior notifications on the same pipe.
            for (let i = 0; i < 3; i++) await rpc.sendRequest('shutdown');
            await rpc.sendNotification('exit');
            assert.equal((await closed)[0], 0);
            assert.equal(prompts, expected);
            assert.equal(edits, choice === 0 || choice === 2 ? expected : 0, notices.join('\\n'));
            assert.equal(notices.length, choice === 0 ? expected : 0);
        } finally {
            rpc.dispose();
            if (child.exitCode === null) child.kill();
            await closed;
        }
        return settings;
    }
    await open('plain', 0, 0);
    for (const choice of [1, null]) assert.ok(!fs.existsSync(await open('skip', choice, 1)));
    const skipSettings = await open('skip-never', 2, 1);
    assert.ok(!fs.existsSync(skipSettings));
    assert.ok(fs.existsSync(path.join(path.dirname(path.dirname(skipSettings)), '.oak-assistant-setup-dismissed')));
    await open('skip-never', 0, 0);
    const settings = await open('another', 0, 1);
    assert.equal(mergeOakSettings(fs.readFileSync(settings, 'utf8')), fs.readFileSync(settings, 'utf8'));
    await open('another', 0, 0);
    fs.writeFileSync(settings, '{}');
    await open('another', 0, 1, () => fs.writeFileSync(settings, '{"tab_size":8}'));
    assert.equal(parse(fs.readFileSync(settings, 'utf8')).tab_size, 8);
});

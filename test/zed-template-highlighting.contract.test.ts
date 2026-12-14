import assert from 'node:assert/strict';
import test from 'node:test';
import * as path from 'node:path';
import * as os from 'node:os';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { TextDocument } from 'vscode-languageserver-textdocument';
import { createRequire } from 'node:module';
import { createTemplateService } from '../src/adapters/zed/template';

const ast = createRequire(__filename)('typescript-native-api/ast') as typeof import('typescript-native-api/dist/ast');

test('Zed colors complete XML syntax and mustache expressions without a compiler project', async () => {
    const text = '<view class="login-mp">\r\n  <view class="login-mp-title">{{businessDisplayName}}</view>\r\n  <view wx:if="{{count > 1 && ready}}" bindtap="submit" title="hello {{format(user.name)}}!">请在网页端登录控制台。</view>\r\n  <!-- {{ignored}} -->\r\n</view>';
    const root = path.join(os.tmpdir(), 'oak-highlight-fixture');
    const uri = pathToFileURL(path.join(root, 'src/components/login/index.xml')).href;
    const doc = { uri, text, version: 1, languageId: 'oak-wxml', projectRoot: root };
    const service = createTemplateService({ getDocuments: () => [doc], log: () => {}, ast });
    const legend = service.capabilities.semanticTokensProvider.legend.tokenTypes;
    const response = await service.request('textDocument/semanticTokens/full', doc, {}) as { data: number[] };
    const source = TextDocument.create(uri, 'oak-wxml', 1, text);
    let line = 0, character = 0, end = -1;
    const tokens: { text: string; type: string }[] = [];
    for (let index = 0; index < response.data.length; index += 5) {
        line += response.data[index];
        character = response.data[index] ? response.data[index + 1] : character + response.data[index + 1];
        const start = source.offsetAt({ line, character });
        assert.ok(start >= end, 'semantic tokens must not overlap');
        end = start + response.data[index + 2];
        tokens.push({ text: text.slice(start, end), type: legend[response.data[index + 3]] });
    }
    assert.ok(tokens.some(token => token.text === 'class'), 'ordinary attributes need highlighting in full mode');
    assert.ok(tokens.some(token => token.text.includes('login-mp-title') && token.type === 'oakClass'));
    assert.deepEqual(tokens.filter(token => token.text.includes('view')).map(token => token.type),
        ['oakTag0', 'oakTag1', 'oakTag1', 'oakTag1', 'oakTag1', 'oakTag0']);
    assert.ok(tokens.some(token => token.text === 'businessDisplayName' && token.type === 'variable'));
    assert.ok(tokens.some(token => token.text === 'format' && token.type === 'function'));
    assert.ok(tokens.some(token => token.text === 'name' && token.type === 'property'));
    assert.ok(tokens.some(token => token.text === '1' && token.type === 'number'));
    assert.ok(tokens.some(token => token.text === '&&' && token.type === 'operator'));
    assert.ok(tokens.some(token => token.text.includes('ignored') && token.type === 'comment'));
    assert.ok(!tokens.some(token => token.text.includes('请在网页端')), 'plain text must retain editor foreground');
});

test('Zed cycles eight theme styles across matching tags, brackets and self-closing components', async () => {
    const root = path.join(os.tmpdir(), 'oak-highlight-fixture');
    for (const language of ['oak-wxml', 'oak-axml']) {
        const rules = JSON.parse(readFileSync(path.resolve(__dirname, '../../adapters/zed/languages', language, 'semantic_token_rules.json'), 'utf8'));
        const styles = new Set(Array.from({ length: 8 }, (_, i) => rules.find(rule => rule.token_type === `oakTag${i}`).style[0]));
        assert.equal(styles.size, 8);
        const uri = pathToFileURL(path.join(root, `src/components/probe/index.${language.slice(4)}`)).href;
        const text = '<view>'.repeat(8) + '<trip-option-sub-room-item guestText="{{guestText}}" />' + '</view>'.repeat(8);
        const doc = { uri, text, version: 1, languageId: language, projectRoot: root };
        const service = createTemplateService({ getDocuments: () => [doc], log: () => {}, ast });
        const legend = service.capabilities.semanticTokensProvider.legend.tokenTypes;
        const { data } = await service.request('textDocument/semanticTokens/full', doc, {}) as { data: number[] };
        const colors = new Array<string>(text.length);
        let offset = 0;
        for (let i = 0; i < data.length; i += 5) {
            offset += data[i + 1];
            colors.fill(legend[data[i + 3]], offset, offset + data[i + 2]);
        }
        const depths = [0, 1, 2, 3, 4, 5, 6, 7, 0, 7, 6, 5, 4, 3, 2, 1, 0];
        for (const match of text.matchAll(/<\/?[\w-]+>?/gu)) {
            const depth = depths.shift();
            assert.deepEqual(colors.slice(match.index, match.index + match[0].length), Array(match[0].length).fill(`oakTag${depth}`));
        }
        assert.equal(colors[text.indexOf('guestText')], 'oakAttribute');
        assert.equal(colors[text.lastIndexOf('guestText')], 'variable');
        assert.deepEqual(colors.slice(text.indexOf('/>'), text.indexOf('/>') + 2), ['oakTag0', 'oakTag0']);
        assert.equal(depths.length, 0);
    }
});

test('Zed template colors tolerate incomplete markup and multiline expressions', async () => {
    const root = path.join(os.tmpdir(), 'oak-highlight-fixture');
    for (const [languageId, extension] of [['oak-wxml', 'wxml'], ['oak-axml', 'axml']]) {
        for (const text of [
            '<view><text></view><view></view',
            '<view class=>{{title}}</view>',
            '<view class="x" class="y">{{title}}</view></extra>',
            '<view title="{{\n  ready ? `hello ${user.name}` : \'no\'\n}}" />',
            '<view>{{format({ title: user?.name, count: 2 })}}</view>',
            '<view title="unfinished {{user.',
            '<!-- multiline\r\n{{ignored}}\r\n--><view>😀中文</view>',
        ]) {
            const uri = pathToFileURL(path.join(root, `src/components/probe/index.${extension}`)).href;
            const doc = { uri, text, version: 1, languageId, projectRoot: root };
            const service = createTemplateService({ getDocuments: () => [doc], log: () => {}, ast });
            const result = await service.request('textDocument/semanticTokens/full', doc, {}) as { data: number[] };
            const source = TextDocument.create(uri, languageId, 1, text);
            let line = 0, character = 0, end = -1;
            for (let index = 0; index < result.data.length; index += 5) {
                line += result.data[index];
                character = result.data[index] ? result.data[index + 1] : character + result.data[index + 1];
                const start = source.offsetAt({ line, character });
                assert.ok(start >= end, text);
                assert.ok(result.data[index + 2] > 0);
                const fragment = text.slice(start, start + result.data[index + 2]);
                if (fragment.includes('view')) {
                    assert.equal(service.capabilities.semanticTokensProvider.legend.tokenTypes[result.data[index + 3]], 'oakTag0');
                }
                assert.ok(!fragment.includes('\r') && !fragment.includes('\n'), 'multiline tokens must be split');
                assert.ok(result.data[index + 3] >= 0 && result.data[index + 3] < service.capabilities.semanticTokensProvider.legend.tokenTypes.length);
                end = start + result.data[index + 2];
            }
        }
    }
});

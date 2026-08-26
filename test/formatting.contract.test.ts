import assert from 'node:assert/strict';
import * as path from 'node:path';
import test from 'node:test';
import {
    formatXmlDocument,
    isXmlFormattingDocument,
} from '../src/providers/formatting';

test('formats nested WXML and wraps long attribute lists', () => {
    const source = '<view class="base"><view wx:for="{{item.rooms}}" wx:for-item="room" wx:for-index="roomIndex" wx:key="id" class="card"><image wx:if="{{room.imageUrl}}" src="{{room.imageUrl}}" /></view></view>';
    const formatted = formatXmlDocument(source, {
        insertSpaces: true,
        maxLineLength: 80,
        tabSize: 4,
    });

    assert.equal(formatted, [
        '<view class="base">',
        '    <view',
        '        wx:for="{{item.rooms}}"',
        '        wx:for-item="room"',
        '        wx:for-index="roomIndex"',
        '        wx:key="id"',
        '        class="card"',
        '    >',
        '        <image wx:if="{{room.imageUrl}}" src="{{room.imageUrl}}" />',
        '    </view>',
        '</view>',
    ].join('\n'));
    assert.equal(
        formatXmlDocument(formatted, {
            insertSpaces: true,
            maxLineLength: 80,
            tabSize: 4,
        }),
        formatted
    );
});

test('preserves Mustache comparisons and meaningful mixed XML text', () => {
    const source = '<view wx:if="{{index < items.length}}">Hello <text>{{name}}</text>!</view>\n<view><text> hello </text></view>\n';
    const formatted = formatXmlDocument(source, {
        insertSpaces: true,
        tabSize: 2,
    });

    assert.match(formatted, /wx:if="\{\{index < items\.length\}\}"/u);
    assert.match(
        formatted,
        /<view wx:if="\{\{index < items\.length\}\}">Hello <text>\{\{name\}\}<\/text>!<\/view>/u
    );
    assert.match(formatted, /  <text> hello <\/text>/u);
    assert.ok(formatted.endsWith('\n'));
});

test('preserves inline whitespace that can affect rendered text', () => {
    const source = '<view><text>first</text> <text>second</text></view>\n<text> </text>';

    assert.equal(
        formatXmlDocument(source, {
            insertSpaces: true,
            tabSize: 4,
        }),
        source
    );
});

test('keeps inline WXS and CDATA bodies verbatim', () => {
    const wxs = [
        '<wxs module="util">',
        'const value = `<view>${name}</view>`;',
        'module.exports = { value };',
        '</wxs>',
    ].join('\n');
    const cdata = '<![CDATA[<text>literal</text>]]>';
    const source = `<view>${wxs}${cdata}<text>{{util.value}}</text></view>`;
    const formatted = formatXmlDocument(source, {
        insertSpaces: true,
        tabSize: 4,
    });

    assert.ok(formatted.includes(wxs));
    assert.ok(formatted.includes(cdata));
    assert.ok(formatted.includes(`${wxs}${cdata}<text>{{util.value}}</text>`));
});

test('uses tabs and preserves CRLF document line endings', () => {
    const source = '<view>\r\n<view><text>value</text></view>\r\n</view>\r\n';
    const formatted = formatXmlDocument(source, {
        insertSpaces: false,
        tabSize: 4,
    });

    assert.equal(formatted, [
        '<view>',
        '\t<view>',
        '\t\t<text>value</text>',
        '\t</view>',
        '</view>',
        '',
    ].join('\r\n'));
    assert.equal(formatted.replace(/\r\n/gu, '').includes('\n'), false);
});

test('declines malformed tag pairs instead of rewriting source', () => {
    assert.equal(
        formatXmlDocument('<view><text></view>'),
        undefined
    );
    assert.equal(
        formatXmlDocument('<view>'),
        undefined
    );
});

test('formats every file-backed XML and WXML document', () => {
    for (const fileName of ['layout.xml', 'template.wxml', 'template.axml', 'template.ali.xml', 'INDEX.XML']) {
        assert.equal(isXmlFormattingDocument({
            uri: {
                fsPath: path.join('D:\\workspace', 'misc', fileName),
                scheme: 'file',
            },
        }), true);
    }
    assert.equal(isXmlFormattingDocument({
        uri: {
            fsPath: path.join('D:\\workspace', 'misc', 'index.html'),
            scheme: 'file',
        },
    }), false);
    assert.equal(isXmlFormattingDocument({
        uri: {
            fsPath: path.join('D:\\workspace', 'misc', 'index.wxml'),
            scheme: 'untitled',
        },
    }), false);
});

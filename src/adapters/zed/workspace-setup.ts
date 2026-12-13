import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { applyEdits, modify, parseTree, type Node, type ParseError } from 'jsonc-parser';
import { TextDocument } from 'vscode-languageserver-textdocument';
import { initializeI18n, t } from '../../i18n';
import { isOakProject } from '../../oak/component-creation';
import { jsonrpc } from './ts7-backend';

const oak = 'oak-assistant';
const settingsFile = '.zed/settings.json';

/** Only edit settings owned by the setup action. Zed settings allow comments and trailing commas. */
export function mergeOakSettings(source: string): string {
    const bom = source.startsWith('\uFEFF') ? '\uFEFF' : '';
    let text = source.slice(bom.length);
    const errors: ParseError[] = [];
    let root = parseTree(text, errors, { allowTrailingComma: true, allowEmptyContent: true });
    const invalid = () => new Error(t('zedSetup.invalid', { file: settingsFile }));
    if (errors.length || (root && root.type !== 'object')) throw invalid();
    if (!root) text += (text ? '\n' : '') + '{}\n';
    const indent = /^([ \t]+)"/mu.exec(text)?.[1] ?? '  ';
    const formattingOptions = { insertSpaces: !indent.includes('\t'), tabSize: indent.length, eol: text.includes('\r\n') ? '\r\n' : '\n' };
    function setting(keys: string[]): Node | undefined {
        let node = root;
        for (const key of keys) {
            if (!node) return undefined;
            if (node.type !== 'object') throw invalid();
            const properties = node.children?.filter(p => p.children?.[0].value === key) ?? [];
            if (properties.length > 1) throw invalid();
            node = properties[0]?.children?.[1];
        }
        return node;
    }
    function set(keys: (string | number)[], value: string | string[], isArrayInsertion = false) {
        text = applyEdits(text, modify(text, keys, value, { formattingOptions, isArrayInsertion }));
        root = parseTree(text, [], { allowTrailingComma: true, allowEmptyContent: true });
    }
    function list(keys: string[]) {
        const node = setting(keys);
        if (!node) return undefined;
        if (node.type !== 'array') throw invalid();
        return (node.children ?? []).map(item => {
            if (item.type !== 'string') throw invalid();
            return String(item.value);
        });
    }
    for (const language of ['TypeScript', 'TSX', 'Oak WXML', 'Oak AXML']) {
        const template = language.startsWith('Oak ');
        const servers = ['languages', language, 'language_servers'];
        const existing = list(servers);
        if (!existing) {
            if (!template) set(servers, [oak, '!oak-workspace-setup', '!vtsls', '!typescript-language-server', '...']);
        } else {
            const wildcard = existing.includes('...');
            // Edit individual entries so comments and other servers survive the merge.
            const alternatives = template ? [] : ['vtsls', 'typescript-language-server'];
            if (!template && wildcard && !existing.includes('!oak-workspace-setup') && !existing.includes('oak-workspace-setup')) {
                set([...servers, existing.indexOf('...')], '!oak-workspace-setup', true);
            }
            existing.forEach((name, i) => {
                if (name === `!${oak}`) set([...servers, i], oak);
                if (alternatives.includes(name)) set([...servers, i], `!${name}`);
            });
            for (const name of alternatives) {
                if (wildcard && !existing.includes(name) && !existing.includes(`!${name}`)) set([...servers, -1], `!${name}`);
            }
            if (!existing.includes(oak) && !existing.includes(`!${oak}`) && !(template && wildcard)) {
                set([...servers, 0], oak, true);
            }
        }
        if (!template) continue;
        const semantic = ['languages', language, 'semantic_tokens'];
        const mode = setting(semantic);
        if (mode && mode.type !== 'string') throw invalid();
        if (mode?.value !== 'combined' && mode?.value !== 'full') set(semantic, 'combined');
        const fileTypes = ['file_types', language];
        const patterns = list(fileTypes) ?? [];
        const suffix = language === 'Oak WXML' ? 'index.xml' : 'index.ali.xml';
        for (const directory of ['components', 'pages']) {
            const pattern = `**/src/${directory}/**/${suffix}`;
            if (!patterns.includes(pattern)) set([...fileTypes, -1], pattern);
        }
    }
    return bom + text;
}

function readSettings(root: string) {
    const file = path.join(root, settingsFile);
    const stat = fs.lstatSync(file, { throwIfNoEntry: false });
    if (fs.lstatSync(path.dirname(file), { throwIfNoEntry: false })?.isSymbolicLink() || stat?.isSymbolicLink()) {
        throw new Error(t('zedSetup.linked', { file }));
    }
    const source = stat ? fs.readFileSync(file, 'utf8') : '';
    const updated = mergeOakSettings(source);
    if (source === updated) return;
    const uri = pathToFileURL(file).href;
    const document = TextDocument.create(uri, 'jsonc', 0, source);
    return { documentChanges: [
        ...(!stat ? [{ kind: 'create', uri }] : []),
        { textDocument: { uri, version: null }, edits: [{
            range: { start: document.positionAt(0), end: document.positionAt(source.length) }, newText: updated,
        }] },
    ] };
}

// This server only observes opens. It never imports the analysis runtime or starts TS7.
export function startSetup(root: string) {
    const editor = jsonrpc.createMessageConnection(process.stdin, process.stdout);
    const dismissed = path.join(root, '.oak-assistant-setup-dismissed');
    const inspected = new Set<string>();
    let checked = fs.existsSync(dismissed);
    editor.onRequest('initialize', (params: { locale?: string }) => {
        initializeI18n(params.locale || Intl.DateTimeFormat().resolvedOptions().locale);
        return { capabilities: { textDocumentSync: { openClose: true, change: 0 } } };
    });
    async function suggest() {
        if (!readSettings(root)) return;
        const actions = ['enable', 'cancel', 'never'].map(key => ({ title: t(`zedSetup.${key}`) }));
        const choice = await editor.sendRequest<{ title: string } | null>('window/showMessageRequest', {
            type: 3, message: t('zedSetup.prompt', { root }), actions,
        });
        if (choice?.title === actions[2].title) {
            const uri = pathToFileURL(dismissed).href;
            const result = await editor.sendRequest<{ applied: boolean; failureReason?: string }>('workspace/applyEdit', {
                label: actions[2].title,
                edit: { documentChanges: [{ kind: 'create', uri }] },
            });
            if (!result.applied) throw new Error(result.failureReason || dismissed);
        } else if (choice?.title === actions[0].title) {
            // Configuration may have changed while the prompt was visible.
            const edit = readSettings(root);
            if (!edit) return;
            const result = await editor.sendRequest<{ applied: boolean; failureReason?: string }>('workspace/applyEdit', {
                label: actions[0].title, edit,
            });
            if (!result.applied) throw new Error(result.failureReason || settingsFile);
            await editor.sendNotification('window/showMessage', { type: 3, message: t('zedSetup.save') });
        }
    }
    editor.onNotification('textDocument/didOpen', ({ textDocument }: { textDocument: { uri: string } }) => {
        if (checked || !textDocument.uri.startsWith('file:')) return;
        const file = fileURLToPath(textDocument.uri);
        const relative = path.relative(root, file);
        if (!relative || path.isAbsolute(relative) || relative.split(path.sep).some(part => part === '..' || part === 'node_modules')) return;
        for (let dir = path.dirname(file); !inspected.has(dir); dir = path.dirname(dir)) {
            inspected.add(dir);
            if (isOakProject(dir)) {
                checked = true;
                void suggest().catch(error => editor.sendNotification('window/showMessage', {
                    type: 1, message: t('zedSetup.failed', { reason: error.message }),
                }));
                return;
            }
            if (!path.relative(root, dir)) return;
        }
    });
    editor.onRequest('shutdown', () => null);
    editor.onNotification('exit', () => { editor.dispose(); process.stdin.pause(); });
    editor.listen();
}

if (require.main === module) startSetup(path.resolve(process.argv[2]));

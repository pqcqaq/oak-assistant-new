import assert from 'node:assert/strict';
import * as path from 'node:path';
import * as vscode from 'vscode';
import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';

async function until<T>(action: () => Promise<T> | T, accepts: (result: T) => boolean, label: string): Promise<T> {
    const deadline = Date.now() + 20000;
    let result: T;
    do {
        result = await action();
        if (accepts(result)) return result;
        await new Promise(resolve => setTimeout(resolve, 150));
    } while (Date.now() < deadline);
    assert.fail(`${label}: ${JSON.stringify(result)}`);
}

function hoverText(hovers: vscode.Hover[] | undefined): string {
    return (hovers || []).flatMap(hover => hover.contents.map(content => typeof content === 'string' ? content : 'value' in content ? content.value : '')).join('\n');
}

async function replace(document: vscode.TextDocument, content: string): Promise<void> {
    const edit = new vscode.WorkspaceEdit();
    edit.replace(document.uri, new vscode.Range(document.positionAt(0), document.positionAt(document.getText().length)), content);
    assert.equal(await vscode.workspace.applyEdit(edit), true);
}

const diagnostics = (doc: vscode.TextDocument) => vscode.languages.getDiagnostics(doc.uri).filter(diagnostic => diagnostic.source === 'oak-assistant');

export async function run() {
    const root = process.env.OAK_TS7_TEST_WORKSPACE!;
    const native = vscode.extensions.getExtension('TypeScriptTeam.native-preview');
    assert.ok(native, 'A real native TypeScript extension must be loaded.');
    const api = await native.activate();
    if (process.env.OAK_TS7_EXPECT_MIDDLEWARE) assert.equal(typeof api.registerLspMiddleware, 'function');
    const sdk = await new Promise<{ version: string; isCurrent(): boolean } | undefined>((resolve, reject) => {
        const timeout = setTimeout(() => reject(new Error('Native TS7 failed to initialize')), 30000);
        api.onLanguageServerInitialized(value => { clearTimeout(timeout); resolve(value); });
    });
    const version = sdk?.version || execFileSync(path.join(native.extensionPath, 'lib/tsc.exe'), ['--version'], { encoding: 'utf8', windowsHide: true }).trim().replace(/^Version /, '');
    assert.match(version, /^7\./);
    assert.ok(Number(version.split('.')[1]) >= 1, `TS7.1 or newer is required; received ${version}`);
    if (sdk) assert.equal(sdk.isCurrent(), true);
    console.log(`Native SDK: ${version}; middleware: ${typeof api.registerLspMiddleware}; workspace TypeScript: ${require(path.join(root, 'node_modules/typescript/package.json')).version}`);
    const oak = vscode.extensions.getExtension('oak-team.oak-assistant-new');
    assert.ok(oak);
    await oak.activate();
    const firstXml = await vscode.workspace.openTextDocument(path.join(root, 'src/pages/diagnostics/index.xml'));
    await vscode.window.showTextDocument(firstXml);
    const firstXmlText = firstXml.getText();
    await replace(firstXml, '<view>{{hotelGroups.length}} {{oakFullpath}} {{missingXmlFirst}}</view>');
    await until(() => diagnostics(firstXml), entries => entries.some(entry => firstXml.getText(entry.range) === 'missingXmlFirst'), 'XML-only startup without an opened index.ts');
    assert.equal(diagnostics(firstXml).some(entry => /oakFullpath/.test(entry.message)), false);
    await replace(firstXml, firstXmlText);
    console.log('PASS XML-only initialization without opening a TypeScript document');
    const document = await vscode.workspace.openTextDocument(path.join(root, 'src/components/renderProbe/web.tsx'));
    await vscode.window.showTextDocument(document);
    const coldStart = performance.now();
    const hovers = await vscode.commands.executeCommand<vscode.Hover[]>(
        'vscode.executeHoverProvider', document.uri, document.positionAt(document.getText().indexOf('props') + 2)
    );
    const text = (hovers || []).flatMap(hover => hover.contents.map(content => typeof content === 'string' ? content : content.value)).join('\n');
    assert.match(text, /WebComponentProps/);
    assert.match(text, /streaming: boolean/);
    assert.match(text, /setCount/);
    console.log(`First props hover: ${(performance.now() - coldStart).toFixed(1)} ms`);
    console.log('PASS TS7 native editor injects props in a TS5 project');

    const completionPosition = document.positionAt(document.getText().indexOf('data.count') + 'data.'.length);
    const completions = await vscode.commands.executeCommand<vscode.CompletionList>('vscode.executeCompletionItemProvider', document.uri, completionPosition, undefined, 10);
    assert.ok(completions.items.some(item => item.label === 'streamEvents'));
    const streamCompletion = completions.items.find(item => item.label === 'streamEvents')!;
    assert.ok(streamCompletion.range, 'Native completions must replace the complete existing identifier');
    const defs = await vscode.commands.executeCommand<Array<vscode.Location | vscode.LocationLink>>('vscode.executeDefinitionProvider', document.uri, document.positionAt(document.getText().indexOf('streaming') + 2));
    assert.ok(defs.some(def => {
        const uri = 'uri' in def ? def.uri : def.targetUri;
        const range = 'range' in def ? def.range : def.targetSelectionRange;
        return /index\.ts$/.test(uri.fsPath) && range.start.line > 5;
    }));
    await until(() => diagnostics(document), entries => entries.some(entry => entry.code === 2339 && document.getText(entry.range) === 'missing'), 'Render diagnostics');
    const originalRender = document.getText();
    await replace(document, originalRender.replace('data.missing;', 'data.count;').replace('Styles.missing;', 'Styles.container;'));
    await until(() => diagnostics(document), entries => entries.length > 0 && !entries.some(entry => /missing/.test(entry.message)), 'Fixed Render diagnostics');
    if (api.registerLspMiddleware) {
        assert.equal(vscode.languages.getDiagnostics(document.uri).some(entry => entry.source === 'ts' && entry.code === 7006), false, 'Native implicit-any must not coexist with injected diagnostics');
    }
    const index = await vscode.workspace.openTextDocument(path.join(root, 'src/components/renderProbe/index.ts'));
    const originalIndex = index.getText();
    await replace(index, originalIndex.replace('count: number;', 'count: string;').replace('count: 0,', 'count: "",'));
    await until(async () => hoverText(await vscode.commands.executeCommand<vscode.Hover[]>('vscode.executeHoverProvider', document.uri, document.positionAt(document.getText().indexOf('props') + 2))), value => /count: string/.test(value), 'Unsaved index type update');
    await replace(index, originalIndex);
    console.log('PASS completion, definition, diagnostics and unsaved index updates');
    const samples: number[] = [];
    for (let iteration = 0; iteration < 10; iteration++) {
        const start = performance.now();
        await vscode.commands.executeCommand('vscode.executeHoverProvider', document.uri, document.positionAt(document.getText().indexOf('props') + 2));
        samples.push(performance.now() - start);
    }
    samples.sort((left, right) => left - right);
    console.log(`Warm props hover: median=${samples[5].toFixed(1)} ms, max=${samples[9].toFixed(1)} ms`);
    const signature = await vscode.commands.executeCommand<vscode.SignatureHelp>('vscode.executeSignatureHelpProvider', document.uri, document.positionAt(document.getText().indexOf('setCount(') + 'setCount('.length), '(');
    assert.ok(signature.signatures.some(item => /value: number/.test(item.label)));
    const ordinary = await vscode.workspace.openTextDocument(path.join(root, 'src/components/notOak/web.tsx'));
    await vscode.window.showTextDocument(ordinary);
    await until(() => vscode.languages.getDiagnostics(ordinary.uri), entries => entries.some(entry => entry.code === 2322), 'Non-Oak native diagnostics preserved');
    assert.equal(diagnostics(ordinary).length, 0);

    for (const project of ['alpha', 'beta']) {
        const nested = await vscode.workspace.openTextDocument(path.join(root, `projects/${project}/src/components/renderProbe/web.tsx`));
        await vscode.window.showTextDocument(nested);
        const errors = await until(() => diagnostics(nested), entries => entries.some(entry => entry.code === 9200), `${project} i18n diagnostics`);
        assert.ok(errors.some(entry => entry.code === 9200 && entry.range.start.line === 5));
        assert.equal(errors.some(entry => entry.code === 9200 && entry.range.start.line === 4), false);
        const nestedHover = hoverText(await vscode.commands.executeCommand<vscode.Hover[]>('vscode.executeHoverProvider', nested.uri, nested.positionAt(nested.getText().indexOf("'shared'") + 2)));
        assert.match(nestedHover, new RegExp(`${project} shared`));
        const localeDefs = await vscode.commands.executeCommand<Array<vscode.Location | vscode.LocationLink>>('vscode.executeDefinitionProvider', nested.uri, nested.positionAt(nested.getText().indexOf("'shared'") + 2));
        assert.ok(localeDefs.some(def => ('uri' in def ? def.uri : def.targetUri).fsPath.includes(`${path.sep}${project}${path.sep}`)));
        const candidates = await vscode.commands.executeCommand<vscode.CompletionList>('vscode.executeCompletionItemProvider', nested.uri, nested.positionAt(nested.getText().indexOf("'shared'") + 1));
        assert.ok(candidates.items.some(item => item.label === `${project}Only`));
    }
    console.log('PASS nested-project i18n diagnostics, hover and definitions');

    for (const extension of ['xml', 'wxml']) {
        const xml = await vscode.workspace.openTextDocument(path.join(root, `src/pages/diagnostics/index.${extension}`));
        await vscode.window.showTextDocument(xml);
        const source = xml.getText();
        await replace(xml, '<view>{{hotelGroups.length}} {{oakFullpath}} {{missingTs7Value}}</view>');
        await until(() => diagnostics(xml), entries => entries.some(entry => String(entry.code) === 'TS2339' && xml.getText(entry.range) === 'missingTs7Value'), `${extension} typed diagnostics`);
        const labels = await vscode.commands.executeCommand<vscode.CompletionList>('vscode.executeCompletionItemProvider', xml.uri, xml.positionAt(xml.getText().indexOf('hotelGroups.') + 'hotelGroups.'.length));
        assert.ok(labels.items.some(item => item.label === 'length'));
        await replace(xml, "<view>{{t('title')}} {{t('missingNativeKey')}}</view>");
        await until(() => diagnostics(xml), entries => entries.some(entry => String(entry.code) === 'TS9200'), `${extension} i18n diagnostics`);
        const translated = hoverText(await vscode.commands.executeCommand<vscode.Hover[]>('vscode.executeHoverProvider', xml.uri, xml.positionAt(xml.getText().indexOf("'title'") + 2)));
        assert.match(translated, /zh_CN:.*\n.*en_US:|en_US:.*\n.*zh_CN:/u);
        await replace(xml, '<oak-card currentStep="n" oak-value="{{emptyTitle}}" />');
        for (const [marker, file, name] of [['oak-value', 'components/oakCard/index.ts', 'oakValue'], ['emptyTitle', 'pages/diagnostics/index.ts', 'emptyTitle']]) {
            const definitions = await vscode.commands.executeCommand<vscode.Location[]>('vscode.executeDefinitionProvider', xml.uri, xml.positionAt(xml.getText().indexOf(marker) + 2));
            assert.equal(definitions.length, 1, marker);
            const target = await vscode.workspace.openTextDocument(definitions[0].uri);
            assert.equal(target.uri.fsPath, vscode.Uri.file(path.join(root, 'src', file)).fsPath);
            assert.equal(target.getText(definitions[0].range), name);
        }
        const values = await vscode.commands.executeCommand<vscode.CompletionList>('vscode.executeCompletionItemProvider', xml.uri, xml.positionAt(xml.getText().indexOf('="n') + 3));
        assert.ok(values.items.some(item => item.label === 'negotiate'), 'Static component attribute union completion');
        await replace(xml, source);
    }
    const entity = await vscode.workspace.openTextDocument(path.join(root, 'src/entities/Invalid.ts'));
    await vscode.window.showTextDocument(entity);
    await until(() => diagnostics(entity), entries => entries.some(entry => entry.code === 9305), 'Entity schema diagnostics');
    const styleDefinition = await vscode.commands.executeCommand<Array<vscode.Location | vscode.LocationLink>>('vscode.executeDefinitionProvider', document.uri, document.positionAt(document.getText().indexOf('web.module.less') + 3));
    assert.ok(styleDefinition.some(def => /web\.module\.less$/.test(('uri' in def ? def.uri : def.targetUri).fsPath)));
    console.log('PASS XML/WXML type checking/completion, entity diagnostics and LESS navigation');
    const nativeRender = await vscode.workspace.openTextDocument(path.join(root, 'src/components/renderProbe/render.native.tsx'));
    await vscode.window.showTextDocument(nativeRender);
    const nativeErrors = await until(() => diagnostics(nativeRender), entries => entries.some(entry => entry.code === 2339), 'Native SCSS diagnostics');
    assert.equal(nativeErrors.some(entry => entry.code === 2769), false);
    const nativeHover = hoverText(await vscode.commands.executeCommand<vscode.Hover[]>('vscode.executeHoverProvider', nativeRender.uri, nativeRender.positionAt(nativeRender.getText().indexOf('Styles.label') + 9)));
    assert.match(nativeHover, /OakNativeStyle|StyleProp|TextStyle|ViewStyle/);
    const selector = await vscode.workspace.openTextDocument(path.join(root, 'src/components/selectorProbe/web.tsx'));
    await vscode.window.showTextDocument(selector);
    const selectorErrors = await until(() => diagnostics(selector), entries => entries.some(entry => entry.code === 2339), 'LESS selector diagnostics');
    for (const marker of ['compound-valid', 'direct-valid', 'adjacent-valid', 'sibling-valid', 'branch-common-valid', 'element-access-valid', 'camel-valid']) {
        const line = selector.positionAt(selector.getText().indexOf(`data-case="${marker}"`)).line;
        assert.equal(selectorErrors.some(entry => entry.range.start.line === line), false, marker);
    }
    for (const marker of ['compound-invalid', 'direct-invalid', 'adjacent-invalid', 'branch-a-invalid']) {
        const line = selector.positionAt(selector.getText().indexOf(`data-case="${marker}"`)).line;
        assert.ok(selectorErrors.some(entry => entry.code === 2339 && entry.range.start.line === line), marker);
    }
    const helper = await vscode.workspace.openTextDocument(path.join(root, 'src/components/helperScopeProbe/web.tsx'));
    await vscode.window.showTextDocument(helper);
    const helperErrors = await until(() => diagnostics(helper), entries => entries.some(entry => entry.code === 2339), 'LESS helper diagnostics');
    for (const marker of ['nested-valid', 'direct-helper-valid', 'arrow-valid', 'call-valid']) {
        const line = helper.positionAt(helper.getText().indexOf(`data-case="${marker}"`)).line;
        assert.equal(helperErrors.some(entry => entry.range.start.line === line), false, marker);
    }
    const positiveEntity = await vscode.workspace.openTextDocument(path.join(root, 'src/entities/Valid.ts'));
    await vscode.window.showTextDocument(positiveEntity);
    await vscode.commands.executeCommand('vscode.executeHoverProvider', positiveEntity.uri, new vscode.Position(0, 0));
    assert.deepEqual(diagnostics(positiveEntity), []);
    console.log('PASS native SCSS, compound/direct/sibling/branch LESS scopes and local helper propagation');
    const reused = await vscode.workspace.openTextDocument(path.join(root, 'src/components/reusedRender/web.tsx'));
    await vscode.window.showTextDocument(reused);
    const reuseHover = hoverText(await vscode.commands.executeCommand<vscode.Hover[]>('vscode.executeHoverProvider', reused.uri, reused.positionAt(reused.getText().indexOf('props') + 1)));
    assert.match(reuseHover, /reusedCount: number/);
    assert.match(reuseHover, /submitReused.*Promise<number>/);
    const reuseErrors = await until(() => diagnostics(reused), entries => entries.some(entry => entry.code === 2339), 'Reused render diagnostics');
    assert.ok(reuseErrors.some(entry => reused.getText(entry.range) === 'missingReused'));
    const reusedDefinitions = await vscode.commands.executeCommand<Array<vscode.Location | vscode.LocationLink>>('vscode.executeDefinitionProvider', reused.uri, reused.positionAt(reused.getText().indexOf('reusedCount') + 1));
    assert.ok(reusedDefinitions.some(def => /src[\\/]components[\\/]reusable[\\/]index.ts$/u.test(('uri' in def ? def.uri : def.targetUri).fsPath)));
    console.log('PASS reused component props and original-source definitions');
    const declarationRender = await vscode.workspace.openTextDocument(path.join(root, 'src/components/declarationReuse/web.pc.tsx'));
    await vscode.window.showTextDocument(declarationRender);
    const declarationHover = hoverText(await vscode.commands.executeCommand<vscode.Hover[]>('vscode.executeHoverProvider',
        declarationRender.uri, declarationRender.positionAt(declarationRender.getText().indexOf('props') + 1)));
    assert.match(declarationHover, /declarationCount: number/);
    const declarationErrors = await until(() => diagnostics(declarationRender), entries => entries.some(entry => entry.code === 2339), 'Declaration-only reused Render');
    assert.ok(declarationErrors.some(entry => declarationRender.getText(entry.range) === 'missingDeclaration'));
    assert.equal(declarationErrors.some(entry => entry.code === 7006), false);
    console.log('PASS declaration-only reused component injection');
    const nestedIndex = await vscode.workspace.openTextDocument(path.join(root, 'projects/alpha/src/components/renderProbe/index.ts'));
    const nestedSource = nestedIndex.getText();
    const indexDefinitions = await vscode.commands.executeCommand<Array<vscode.Location | vscode.LocationLink>>('vscode.executeDefinitionProvider', nestedIndex.uri, nestedIndex.positionAt(nestedIndex.getText().indexOf("'shared'") + 2));
    assert.ok(indexDefinitions.some(def => /zh_CN\.json$/.test(('uri' in def ? def.uri : def.targetUri).fsPath)));
    await replace(nestedIndex, nestedSource.replace("this.t('shared')", "this.t('missingNativeKey')"));
    await until(() => diagnostics(nestedIndex), entries => entries.some(entry => entry.code === 9200), 'Component this.t diagnostics');
    await replace(nestedIndex, 'export default { t(key: string) { return key; }, run() { return this.t("missingNativeKey"); } };');
    await until(() => diagnostics(nestedIndex), entries => entries.length === 0, 'Ordinary index.ts must clear Oak i18n diagnostics');
    const ordinaryHover = hoverText(await vscode.commands.executeCommand<vscode.Hover[]>('vscode.executeHoverProvider', nestedIndex.uri, nestedIndex.positionAt(nestedIndex.getText().indexOf('missingNativeKey') + 1)));
    assert.doesNotMatch(ordinaryHover, /zh_CN:|en_US:/u);
    const removedRender = await vscode.workspace.openTextDocument(path.join(root, 'projects/alpha/src/components/renderProbe/web.tsx'));
    await until(() => diagnostics(removedRender), entries => entries.length === 0, 'Removing OakComponent must clear injected render diagnostics');
    await replace(nestedIndex, nestedSource);
    console.log('PASS component-only this.t and stale diagnostic cleanup');
    if (api.registerLspMiddleware) {
        await vscode.commands.executeCommand('typescript.native-preview.restart');
        await until(async () => hoverText(await vscode.commands.executeCommand<vscode.Hover[]>('vscode.executeHoverProvider', document.uri, document.positionAt(document.getText().indexOf('props') + 2))), value => /WebComponentProps/.test(value), 'Native restart retains Oak middleware');
    }
    await until(() => fs.existsSync(path.join(root, 'node_modules/.cache/oak-render-debug/src/components/renderProbe/web.__oak_render.tsx')), Boolean, 'Render debug output');
    console.log('PASS TS7 compatibility Host suite');
}

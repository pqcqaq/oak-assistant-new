import assert from 'node:assert/strict';
import * as path from 'node:path';
import * as vscode from 'vscode';
import { NativeTypeScriptSession } from '../../src/support/native-typescript-session';
import type { TypeScriptSDK } from 'typescript-native-api/dist/vscode/extensionApi';
import { requireOakCliExport } from '../../oak-cli-resolver';
import { OakNativeTypeScriptService } from '../../src/providers/typescript-native';
import { analyzeNativeEntityProject } from '../../typescript-plugin/nativeEntityDiagnostics';
import { analyzeEntityProject } from '../../typescript-plugin/entityDiagnostics';
import * as ts from 'typescript';
import * as fs from 'node:fs';

const { createOakNativeRenderContract } = requireOakCliExport<typeof import('@xuchangzju/oak-cli/lib/vscode/renderTypeScript/nativeContract')>(
    'render-types/runtime/nativeContract'
);

/** Native analysis uses the editor SDK; a separate TS5 fixture comparison verifies shared rule parity. */
export async function run() {
    const root = process.env.OAK_TS7_TEST_WORKSPACE!;
    const native = vscode.extensions.getExtension('TypeScriptTeam.native-preview');
    assert.ok(native);
    const extension = await native.activate();
    const sdk = await new Promise<TypeScriptSDK>((resolve, reject) => {
        const timeout = setTimeout(() => reject(new Error('Native SDK initialization timed out')), 30000);
        extension.onLanguageServerInitialized(value => { clearTimeout(timeout); resolve(value); });
    });
    assert.match(sdk.version, /^7\.1\./);
    const compiler = await sdk.importModule('typescript/async');
    const { API, SignatureKind, TypeFormatFlags } = compiler;
    const { createFileSystemLayer } = await sdk.importModule('typescript/fs');
    const ast = await sdk.importModule('typescript/ast');
    const { getTokenAtPosition, isObjectLiteralExpression } = ast;
    const api = await API.fromLSPConnection({ pipe: await sdk.initializeAPIConnection() });
    const fileName = path.join(root, 'src/components/renderProbe/web.tsx');
    const document = await vscode.workspace.openTextDocument(fileName);
    await vscode.window.showTextDocument(document);
    const canonical = await api.getCurrentLanguageServerSnapshot({ openFiles: [fileName] });
    let derived;
    try {
        const before = await canonical.getDefaultProjectForFile(fileName);
        const originalSource = await before.program.getSourceFile(fileName);
        assert.equal(originalSource.text, document.getText());
        const indexFile = path.join(path.dirname(fileName), 'index.ts');
        const index = await before.program.getSourceFile(indexFile);
        const formData = getTokenAtPosition(index, index.text.indexOf('formData(this:') + 2);
        const formDataType = await before.checker.getTypeAtLocation(formData);
        const signatures = await before.checker.getSignaturesOfType(formDataType, SignatureKind.Call);
        assert.equal(signatures.length, 1);
        const returns = await before.checker.getReturnTypeOfSignature(signatures[0]);
        const returnText = await before.checker.typeToString(returns, formData);
        assert.match(returnText, /streamEvents: string\[\]/);
        assert.match(returnText, /brandOptions/);
        console.log(`Native formData inference: ${returnText}`);
        let options = formData.parent;
        while (options && !isObjectLiteralExpression(options)) options = options.parent;
        assert.ok(options && isObjectLiteralExpression(options));
        const context = await before.checker.getContextualType(options);
        assert.equal((await context.getAliasSymbol()).name, 'OakComponentOption');
        const arguments_ = await context.getAliasTypeArguments();
        assert.ok(arguments_.length >= 11);
        assert.equal(await before.checker.typeToString(arguments_[0]), 'true');
        assert.equal(await before.checker.typeToString(arguments_[2]), '"probe"');
        const propertyMembers = await before.checker.getPropertiesOfType(arguments_[9]);
        assert.ok(propertyMembers.some(symbol => symbol.name === 'disableDownload'));
        const node = getTokenAtPosition(index, index.text.indexOf('React.ReactNode | undefined') + 10);
        const aliasType = await before.checker.getTypeAtLocation(node.parent.parent);
        assert.match(await before.checker.typeToString(aliasType, node, TypeFormatFlags.NoTruncation), /ReactNode/);
        const methods = getTokenAtPosition(index, index.text.indexOf('methods: {') + 2);
        const methodNames = await before.checker.getPropertiesOfType(await before.checker.getTypeAtLocation(methods));
        assert.deepEqual(methodNames.map(symbol => symbol.name).sort(), ['formatLabel', 'setCount', 'stopStreaming', 'submitHotel']);

        const contract = await createOakNativeRenderContract({ ast, compiler }, before, indexFile, fileName);
        assert.ok(contract);
        assert.match(contract.code, /streaming: boolean/);
        assert.match(contract.code, /streamEvents: string\[\]/);
        assert.match(contract.code, /brandOptions\?: BrandOption\[\]/);
        assert.match(contract.code, /areaOptions\?: AreaOption\[\]/);
        assert.match(contract.code, /menuEmpty\?: React\.ReactNode/);
        assert.match(contract.code, /formattedLabel: string/);
        assert.match(contract.code, /hugeRows: Array<__OakRenderEntityDict\[__OakRenderEntity\]\["Schema"\] & \{ "derivedId": string;/);
        assert.match(contract.code, /disableDownload: boolean/);
        assert.match(contract.code, /submitHotel:.*HotelFormValues.*Promise<void>/);
        const contractOffset = contract.code.indexOf('streaming:');
        const originalRange = contract.sourceMap.toSourceRange(contractOffset, 'streaming'.length);
        assert.ok(originalRange);
        assert.equal(index.text.slice(originalRange.start, originalRange.end), 'streaming');
        const contractSnapshot = await canonical.update({
            openFiles: [fileName], ensurePrograms: true,
            fileSystem: createFileSystemLayer([
                [contract.fileName, contract.code],
                [fileName, document.getText().replace('function Render(props)', 'function Render(props: import("./index.__oak_render_web_types").OakRenderProps)')],
            ]),
        });
        try {
            const contractProject = await contractSnapshot.getDefaultProjectForFile(fileName);
            const contractErrors = await contractProject.program.getSemanticDiagnostics(contract.fileName);
            assert.deepEqual(contractErrors, []);
            const errors = await contractProject.program.getSemanticDiagnostics(fileName);
            assert.ok(errors.some(error => error.code === 2339));
            assert.equal(errors.some(error => error.code === 7006), false);
        } finally { await contractSnapshot.dispose(); }
        console.log('PASS native Oak CLI contract: properties, data, formData branches, methods, alias and member source map');

        const injected = document.getText().replace('function Render(props)',
            'function Render(props: { data: { count: number; streaming: boolean; streamEvents: string[] }; methods: { setCount(value: number): void } })');
        const start = performance.now();
        derived = await canonical.update({ fileSystem: createFileSystemLayer([[fileName, injected]]), openFiles: [fileName] });
        const project = await derived.getDefaultProjectForFile(fileName);
        const source = await project.program.getSourceFile(fileName);
        console.log(`Derived snapshot: ${(performance.now() - start).toFixed(1)} ms; overlay=${source.text === injected}`);
        assert.equal(source.text, injected, 'Derived filesystem layer must replace the already-open TSX');
        assert.equal((await before.program.getSourceFile(fileName)).text, document.getText(), 'Canonical editor buffer must remain unchanged');
        const count = getTokenAtPosition(source, injected.indexOf('data.count.toFixed') + 6);
        assert.equal(await project.checker.typeToString(await project.checker.getTypeAtLocation(count)), 'number');
        const diagnostics = await project.program.getSemanticDiagnostics(fileName);
        assert.ok(diagnostics.some(item => item.code === 2339));
        assert.equal(diagnostics.some(item => item.code === 7006), false);
        const completions = await project.languageService.getCompletionsAtPosition(fileName, injected.indexOf('data.count') + 5, { includeSymbol: true });
        assert.ok(completions.entries.some(item => item.name === 'streamEvents'));
        assert.ok(completions.entries.find(item => item.name === 'streamEvents').symbol);
        const autoImportText = injected + '\nOakNativeImport';
        const importSnapshot = await derived.update({
            fileSystem: createFileSystemLayer([
                [fileName, autoImportText],
            ]),
            openFiles: [fileName], ensurePrograms: true, prepareAutoImports: fileName,
            userPreferences: { includeCompletionsForModuleExports: true },
        });
        try {
            const importProject = await importSnapshot.getDefaultProjectForFile(fileName);
            const candidates = await importProject.languageService.getCompletionsAtPosition(fileName, autoImportText.length, { includeSymbol: true });
            const candidate = candidates?.entries.find(entry => entry.name === 'OakNativeImportProbe');
            assert.ok(candidate, 'Prepared Native snapshot must return the exported candidate');
            // Characterize SDK capability separately from member completion parity.
            // The tested SDK returns the candidate but omits its import symbol.
            if (candidate.symbol) {
                assert.match(await candidate.symbol.getDocumentationComment(importProject.checker), /Native import documentation/);
                const edits = await importProject.languageService.getImportAdderEdits(fileName, [{ kind: 'importSymbol', symbol: candidate.symbol }]);
                assert.ok(edits.some(edit => /import.*OakNativeImportProbe.*importProbe/.test(edit.newText)));
                console.log('Native auto-import capability: candidate, symbol and import edits available');
            } else {
                console.log('LIMITATION Native auto-import: candidate available, symbol/import edits unavailable through completion API');
            }
        } finally { await importSnapshot.dispose(); }
        const symbol = await project.checker.getSymbolAtLocation(count);
        const declaration = await symbol.valueDeclaration.resolve();
        assert.equal(declaration.getText(), 'count: number;');
        const setCount = getTokenAtPosition(source, injected.indexOf('methods.setCount') + 10);
        const method = await project.checker.getTypeAtLocation(setCount);
        assert.match(await project.checker.typeToString(method), /value: number/);
        const warm: number[] = [];
        for (let i = 0; i < 10; i++) {
            const started = performance.now();
            await project.checker.typeToString(await project.checker.getTypeAtLocation(count));
            warm.push(performance.now() - started);
        }
        warm.sort((a, b) => a - b);
        console.log(`Native warm checker: median=${warm[5].toFixed(2)} ms; max=${warm[9].toFixed(2)} ms`);

        const increment = await derived.update({ fileSystem: createFileSystemLayer([[fileName, injected.replace('count: number;', 'count: string;')]]), ensurePrograms: true });
        try {
            const changedProject = await increment.getDefaultProjectForFile(fileName);
            const changedSource = await changedProject.program.getSourceFile(fileName);
            const changedNode = getTokenAtPosition(changedSource, changedSource.text.indexOf('data.count.toFixed') + 6);
            assert.equal(await changedProject.checker.typeToString(await changedProject.checker.getTypeAtLocation(changedNode)), 'string');
            assert.equal(await project.checker.typeToString(await project.checker.getTypeAtLocation(count)), 'number');
        } finally {
            await increment.dispose();
        }

        const nestedFiles = ['alpha', 'beta'].map(name => path.join(root, 'projects', name, 'src/components/renderProbe/web.tsx'));
        const projectsSnapshot = await canonical.update({ openFiles: nestedFiles });
        try {
            const alpha = await projectsSnapshot.getDefaultProjectForFile(nestedFiles[0]);
            const beta = await projectsSnapshot.getDefaultProjectForFile(nestedFiles[1]);
            assert.notEqual(alpha.id, beta.id);
            assert.ok(alpha.configFileName.includes('/alpha/'));
            assert.ok(beta.configFileName.includes('/beta/'));
        } finally {
            await projectsSnapshot.dispose();
        }
        assert.equal(vscode.extensions.getExtension('oak-team.oak-assistant-new')?.isActive, undefined);
        console.log('PASS native-only API: inference, TSX overlay, diagnostics, completion symbols, definition, signature, incremental isolation and project isolation');
        const session = await NativeTypeScriptSession.connect(sdk);
        const inspectCount = async (snapshot: import('typescript-native-api/dist/api/async/api').Snapshot) => {
            const project = await snapshot.getDefaultProjectForFile(fileName);
            assert.ok(project);
            const source = await project.program.getSourceFile(fileName);
            assert.ok(source);
            const token = getTokenAtPosition(source, source.text.indexOf('data.count.toFixed') + 6);
            return project.checker.typeToString(await project.checker.getTypeAtLocation(token));
        };
        try {
            assert.equal(await session.withSnapshot([fileName], [[fileName, injected]], inspectCount), 'number');
            assert.equal(await session.withSnapshot([fileName], [[fileName, injected]], inspectCount), 'number');
            const cancelled = new vscode.CancellationTokenSource();
            cancelled.cancel();
            assert.equal(await session.withSnapshot([fileName], [], async () => assert.fail('Cancelled analysis ran'), cancelled.token), undefined);
            let release!: () => void;
            const gate = new Promise<void>(resolve => { release = resolve; });
            const queuedCancellation = new vscode.CancellationTokenSource();
            const blocker = session.withSnapshot([fileName], [[fileName, injected]], async () => { await gate; return 'active'; });
            const queued = session.withSnapshot([fileName], [], async () => assert.fail('Queued cancelled analysis ran'), queuedCancellation.token);
            queuedCancellation.cancel();
            release();
            assert.equal(await blocker, 'active');
            assert.equal(await queued, undefined);
            cancelled.dispose();
            queuedCancellation.dispose();
            const changed = injected.replace('count: number;', 'count: string;');
            assert.equal(await session.withSnapshot([fileName], [[fileName, changed]], inspectCount), 'string');
            await assert.rejects(session.withSnapshot([fileName], [], async () => { throw new Error('probe failure'); }), /probe failure/);
            assert.equal(await session.withSnapshot([fileName], [[fileName, injected]], inspectCount), 'number');
            await session.close();
            await session.close();
            await assert.rejects(session.withSnapshot([fileName], [], inspectCount), /closed/);
            assert.ok(sdk.isCurrent(), 'Disposing the API must not stop the editor server');
        } finally {
            await session.close();
        }
        console.log('PASS native session lifecycle, request failure recovery and overlay refresh');
        const entitySnapshot = await canonical.update({ openFiles: [path.join(root, 'src/entities/Invalid.ts')], ensurePrograms: true });
        try {
            const entityProject = await entitySnapshot.getDefaultProjectForFile(path.join(root, 'src/entities/Invalid.ts'));
            const entities = await analyzeNativeEntityProject({ ast, compiler }, entityProject, root);
            const invalid = [...entities.diagnosticsByFile].find(([file]) => /[/\\]Invalid\.ts$/i.test(file))?.[1];
            assert.ok(invalid?.some(issue => issue.code === 9305));
            const positive = [...entities.diagnosticsByFile].find(([file]) => /[/\\]Base\.ts$/i.test(file))?.[1];
            assert.ok(positive, 'Base.ts must be analyzed, not silently omitted');
            assert.deepEqual(positive, []);
            const files = fs.readdirSync(path.join(root, 'src/entities')).filter(name => name.endsWith('.ts')).map(name => path.join(root, 'src/entities', name));
            const comparison = analyzeEntityProject(ts, ts.createProgram(files, { strict: true, moduleResolution: ts.ModuleResolutionKind.Node10 }), root);
            const summarize = (entries: ReadonlyMap<string, readonly { code: number; start: number; length: number; messageText: string | ts.DiagnosticMessageChain }[]>) => [...entries].map(([file, issues]) => [path.basename(file), issues.map(issue => [issue.code, issue.start, issue.length, ts.flattenDiagnosticMessageText(issue.messageText, '\n')])]).sort(([left], [right]) => String(left).localeCompare(String(right)));
            assert.deepEqual(summarize(entities.diagnosticsByFile), summarize(comparison.diagnosticsByFile), 'Native and legacy entity rule diagnostics must match for every fixture');
            console.log('PASS native shared entity rules: invalid attribute and positive schema');
        } finally { await entitySnapshot.dispose(); }
        const output = vscode.window.createOutputChannel('Oak native Host');
        // Simulate analysis invalidation after documentation was fetched: resolve must not mutate the item.
        for (const current of [false, true]) {
            const item = new vscode.CompletionItem('streamEvents');
            const requests = new WeakMap([[item, { document, position: new vscode.Position(0, 0), version: document.version, name: 'streamEvents' }]]);
            const resolver = Object.assign(Object.create(OakNativeTypeScriptService.prototype), {
                completionRequests: requests,
                analyze: async (_document, action) => {
                    const result = await action({
                        project: { checker: {}, languageService: { getCompletionsAtPosition: async () => ({ entries: [{
                            name: 'streamEvents', symbol: { getDocumentationComment: async () => 'Event documentation' },
                        }] }) } },
                        render: { fileName, sourceMap: { toGeneratedOffset: value => value } },
                    });
                    return current ? result : undefined;
                },
            }) as { resolveCompletion(item: vscode.CompletionItem, token: vscode.CancellationToken): Promise<vscode.CompletionItem> };
            const cancellation = new vscode.CancellationTokenSource();
            try { await resolver.resolveCompletion(item, cancellation.token); }
            finally { cancellation.dispose(); }
            assert.equal((item.documentation as vscode.MarkdownString | undefined)?.value, current ? 'Event documentation' : undefined);
        }
        console.log('PASS completion details discard stale analysis results');
        const service = new OakNativeTypeScriptService(extension, output);
        try {
            const hovers = await vscode.commands.executeCommand<vscode.Hover[]>('vscode.executeHoverProvider', document.uri,
                document.positionAt(document.getText().indexOf('props') + 2));
            const hoverText = hovers.flatMap(hover => hover.contents.map(content => typeof content === 'string' ? content : content.value)).join('\n');
            assert.match(hoverText, /WebComponentProps/);
            assert.match(hoverText, /streaming: boolean/);
            const completion = await vscode.commands.executeCommand<vscode.CompletionList>('vscode.executeCompletionItemProvider', document.uri,
                document.positionAt(document.getText().indexOf('data.count') + 5));
            assert.ok(completion.items.some(item => item.label === 'streamEvents'));
            const definitions = await vscode.commands.executeCommand<Array<vscode.Location | vscode.LocationLink>>('vscode.executeDefinitionProvider', document.uri,
                document.positionAt(document.getText().indexOf('streaming') + 2));
            assert.ok(definitions.some(definition => {
                const uri = 'uri' in definition ? definition.uri : definition.targetUri;
                const range = 'range' in definition ? definition.range : definition.targetSelectionRange;
                return /index\.ts$/.test(uri.fsPath) && range.start.line > 5;
            }));
            const signature = await vscode.commands.executeCommand<vscode.SignatureHelp>('vscode.executeSignatureHelpProvider', document.uri,
                document.positionAt(document.getText().indexOf('setCount(') + 9), '(');
            assert.ok(signature.signatures.some(item => /value: number/.test(item.label)));
            for (const name of ['alpha', 'beta']) {
                const nested = await vscode.workspace.openTextDocument(path.join(root, `projects/${name}/src/components/renderProbe/web.tsx`));
                await vscode.window.showTextDocument(nested);
                const at = nested.positionAt(nested.getText().indexOf("'shared'") + 2);
                const translations = await vscode.commands.executeCommand<vscode.Hover[]>('vscode.executeHoverProvider', nested.uri, at);
                const text = translations.flatMap(hover => hover.contents.map(content => typeof content === 'string' ? content : content.value)).join('\n');
                assert.match(text, new RegExp(`${name} shared`));
                const candidates = await vscode.commands.executeCommand<vscode.CompletionList>('vscode.executeCompletionItemProvider', nested.uri,
                    nested.positionAt(nested.getText().indexOf("'shared'") + 1));
                assert.ok(candidates.items.some(item => item.label === `${name}Only`));
            }
            console.log('PASS native Render VS Code providers: hover, completion, definition and signature');
        } finally { service.dispose(); output.dispose(); }
    } finally {
        await derived?.dispose();
        await canonical.dispose();
        await api.close();
    }
}

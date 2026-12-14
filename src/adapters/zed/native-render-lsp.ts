import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { TextDocument } from 'vscode-languageserver-textdocument';
import type { Diagnostic, Location, Position, Range } from 'vscode-languageserver-types';
import type { API, Snapshot } from 'typescript-native-api/dist/api/async/api';
import type { OakNativeTypeScriptModules } from '@xuchangzju/oak-cli/lib/vscode/renderTypeScript/nativeContract';
import { requireOakCliExport } from '../../../oak-cli-resolver';
import { prepareNativeRender, type NativePreparedRender, type NativeTemplateRuntime } from '../../shared/native-render-analysis';
import { isOakProject } from '../../oak/component-creation';
import { findNearestProjectRoot } from '../../support/debug-artifacts';
import { normalizePathKey } from '../../support/paths';
import { analyzeNativeEntityProject } from '../../../typescript-plugin/nativeEntityDiagnostics';
import { getEntityProjectRoot } from '../../../typescript-plugin/entityRules';
import type { ZedDocument, ZedDocumentStore } from './document-store';

const debug = requireOakCliExport<typeof import('@xuchangzju/oak-cli/lib/vscode/renderTypeScript/debugArtifacts')>('render-types/runtime/debugArtifacts');
const renderName = /^(?:web(?:\.(?:pc|mobile))?|render\.(?:native|ios|android|desktop|windows|macos|linux))\.tsx$/iu;
const renderRequests = new Set(['textDocument/diagnostic', 'textDocument/hover', 'textDocument/definition', 'textDocument/completion', 'textDocument/signatureHelp']);

interface Options {
    modules: OakNativeTypeScriptModules;
    runtime: NativeTemplateRuntime;
    documents: ZedDocumentStore;
    debugEnabled?(): boolean;
    withSnapshot<T>(files: readonly string[], entries: readonly (readonly [string, string])[], action: (snapshot: Snapshot, api: API<true>) => Promise<T>): Promise<T>;
}

export function createNativeRenderLsp({ modules, runtime, documents, withSnapshot, debugEnabled }: Options) {
    const { ast, compiler } = modules;
    let generation = 0;
    const prepared = new Map<string, NativePreparedRender>();

    function readFile(file: string): string | undefined {
        const open = documents.get(pathToFileURL(file).href);
        if (open) return open.text;
        try { return fs.readFileSync(file, 'utf8'); }
        catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
    }

    function locate(file: string, start: number, length = 0): Location | undefined {
        const uri = pathToFileURL(file).href;
        const text = readFile(file);
        if (text === undefined) return undefined;
        const document = TextDocument.create(uri, '', 0, text);
        return { uri, range: { start: document.positionAt(start), end: document.positionAt(start + length) } };
    }

    async function clear() {
        for (const value of prepared.values()) await value.snapshot.dispose();
        prepared.clear();
    }

    async function request(method: string, doc: ZedDocument, params: { position?: Position }, cancelled = () => false) {
        if (!renderRequests.has(method) || !doc.uri.startsWith('file:')) return undefined;
        const file = fileURLToPath(doc.uri);
        const entityRoot = getEntityProjectRoot(file);
        const component = /^index\.tsx?$/iu.test(path.basename(file));
        const index = renderName.test(path.basename(file)) && ['index.ts', 'index.tsx'].map(name => path.join(path.dirname(file), name))
            .find(candidate => documents.get(pathToFileURL(candidate).href) || fs.existsSync(candidate));
        if (!index && !component && !entityRoot) return undefined;

        const projectRoot = findNearestProjectRoot(file);
        if (!isOakProject(projectRoot)) return undefined;
        const original = TextDocument.create(doc.uri, doc.languageId, doc.version, doc.text);
        const positions = (start: number, end: number): Range => ({ start: original.positionAt(start), end: original.positionAt(end) });
        const version = doc.version;
        const revision = generation;
        const active = () => !cancelled() && generation === revision && documents.get(doc.uri)?.version === version;

        return withSnapshot([file], [], async (base, api) => {
            if (!active()) return undefined;
            const project = await base.getDefaultProjectForFile(file);
            if (!project) return undefined;
            let value = index ? prepared.get(file) : undefined;
            if (value && value.base !== base) {
                await value.snapshot.dispose();
                prepared.delete(file);
                value = undefined;
            }
            if (index && !value) {
                value = await prepareNativeRender(modules, runtime, base, project, api, { indexFileName: index, renderFileName: file, readFile });
                if (value) {
                    prepared.set(file, value);
                    if (debugEnabled?.()) debug.writeOakRenderDebugArtifacts({ render: value.render, virtualFileName: value.render.fileName.replace(/\.tsx$/iu, '.__oak_render.tsx') });
                }
            }
            if (!active()) return undefined;
            const result = value ? await renderRequest(value) : await sourceRequest(project, api);
            return active() ? result : undefined;
        });

        async function sourceRequest(project: NativePreparedRender['project'], api: API<true>) {
            if (entityRoot && method === 'textDocument/diagnostic') {
                const result = await analyzeNativeEntityProject(modules, project, entityRoot);
                const issues = [...result.diagnosticsByFile].find(([name]) => normalizePathKey(name) === normalizePathKey(file))?.[1] || [];
                return { kind: 'full', items: issues.map(issue => ({
                    range: positions(issue.start, issue.start + issue.length), severity: issue.category === 1 ? 1 : 2,
                    code: issue.code, message: issue.messageText, source: 'oak-assistant',
                })), supplement: true };
            }
            if (!component) return undefined;
            const source = await project.program.getSourceFile(file);
            if (!source) return undefined;
            const options = { source, checker: project.checker, projectRoot, receiver: 'component' as const };
            if (method === 'textDocument/diagnostic') {
                const entries = await runtime.i18n.getDiagnostics(options);
                return { kind: 'full', items: entries.map(entry => ({ range: positions(entry.start, entry.start + entry.length), severity: 2, code: entry.code, message: entry.message, source: 'oak-assistant' })), supplement: true };
            }
            if (!params.position) return undefined;
            const offset = original.offsetAt(params.position);
            if (method === 'textDocument/completion') {
                const info = runtime.i18n.getCompletions(options, offset);
                return info && { isIncomplete: false, items: info.keys.map(label => ({ label, textEdit: { range: positions(info.start, info.end), newText: label } })) };
            }
            if (method === 'textDocument/hover' || method === 'textDocument/definition') {
                const translation = await runtime.i18n.getHover(api, options, offset);
                if (translation?.definitions.length) return translationResult(translation.definitions, positions(translation.start, translation.end));
            }
            return undefined;
        }

        function translationResult(definitions: readonly { fileName: string; textSpan: { start: number; length: number }; locale: string; value: string }[], range?: Range) {
            const links = definitions.flatMap(entry => {
                const location = locate(entry.fileName, entry.textSpan.start, entry.textSpan.length);
                return location ? [{ entry, location }] : [];
            });
            if (method === 'textDocument/definition') return links.map(({ location }) => location);
            const value = links.map(({ entry, location }) => {
                const { line, character } = location.range.start;
                const label = `${entry.locale}: ${entry.value}`.replace(/[\\[\]]/gu, '\\$&');
                return `[${label}](${location.uri}#L${line + 1}C${character + 1})`;
            }).join('  \n');
            return { contents: { kind: 'markdown', value }, range };
        }

        async function renderRequest({ api, render, project, source }: NativePreparedRender) {
            const checker = project.checker;
            const i18n = { source, checker, projectRoot, receiver: 'render' as const };
            const sourceRange = (start: number, length: number) => {
                const mapped = render.sourceMap.toSourceRange(start, length);
                return mapped && positions(mapped.start, mapped.end);
            };
            if (method === 'textDocument/diagnostic') {
                const native = [...await project.program.getSyntacticDiagnostics(source.fileName), ...await project.program.getSemanticDiagnostics(source.fileName)];
                const items: Diagnostic[] = native.flatMap(entry => {
                    const range = sourceRange(entry.pos, entry.end - entry.pos);
                    return range ? [{ range, severity: entry.category === 1 ? 1 : 2, code: entry.code, message: entry.text, source: 'oak-assistant' }] : [];
                });
                for (const entry of await runtime.i18n.getDiagnostics(i18n)) {
                    const range = sourceRange(entry.start, entry.length);
                    if (range) items.push({ range, severity: 2, code: entry.code, message: entry.message, source: 'oak-assistant' });
                }
                return { kind: 'full', items };
            }
            if (!params.position) return null;
            const offset = original.offsetAt(params.position);
            const generated = render.sourceMap.toGeneratedOffset(offset);
            if (method === 'textDocument/completion') {
                const translation = runtime.i18n.getCompletions(i18n, generated);
                if (translation) {
                    const range = sourceRange(translation.start, translation.end - translation.start);
                    return { isIncomplete: false, items: translation.keys.map(label => ({ label, ...(range && { textEdit: { range, newText: label } }) })) };
                }
                const result = await project.languageService.getCompletionsAtPosition(source.fileName, generated, { includeSymbol: true });
                if (!result) return null;
                const start = offset - (doc.text.slice(0, offset).match(/[\p{ID_Continue}$]+$/u)?.[0].length || 0);
                const end = offset + (doc.text.slice(offset).match(/^[\p{ID_Continue}$]+/u)?.[0].length || 0);
                return { isIncomplete: result.isIncomplete, items: result.entries.map(entry => ({
                    label: entry.name, kind: entry.kind, labelDetails: entry.labelDetails, sortText: entry.sortText, filterText: entry.filterText, detail: entry.detail,
                    textEdit: { range: positions(start, end), newText: entry.insertText || entry.name },
                })) };
            }
            if (method === 'textDocument/hover' || method === 'textDocument/definition') {
                const translation = await runtime.i18n.getHover(api, i18n, generated);
                if (translation?.definitions.length) return translationResult(translation.definitions, sourceRange(translation.start, translation.end - translation.start));
            }
            const token = ast.getTokenAtPosition(source, generated);
            if (method === 'textDocument/hover') {
                const text = offset >= render.propsStart && offset <= render.propsEnd ? render.contract.hoverText
                    : await checker.typeToString(await checker.getTypeAtLocation(token), token, compiler.TypeFormatFlags.NoTruncation);
                return { contents: { kind: 'markdown', value: `\`\`\`typescript\n${text}\n\`\`\`` }, range: sourceRange(token.getStart(source), token.getWidth(source)) };
            }
            if (method === 'textDocument/signatureHelp') {
                let node: typeof token | undefined = ast.getTokenAtPosition(source, Math.max(0, generated - 1));
                while (node && !ast.isCallExpression(node)) node = node.parent;
                if (!node || !ast.isCallExpression(node)) return null;
                const signature = await checker.getResolvedSignature(node);
                const parameters = await Promise.all((await signature.getParameters()).map(async parameter => {
                    const declaration = await parameter.valueDeclaration?.resolve() || token;
                    return { label: `${parameter.name}: ${await checker.typeToString(await checker.getTypeOfSymbolAtLocation(parameter, declaration))}` };
                }));
                return { signatures: [{ label: `${node.expression.getText(source)}(${parameters.map(entry => entry.label).join(', ')})`, parameters }],
                    activeSignature: 0, activeParameter: node.arguments.filter(argument => argument.end < generated).length };
            }
            const styleImport = render.lessModules.find(module => offset >= module.importSourceStart && offset <= module.importSourceEnd);
            if (styleImport) return [locate(styleImport.sourceLessFileName, 0)].filter(Boolean);
            let symbol = await checker.getSymbolAtLocation(token);
            if (!symbol) return null;
            if (symbol.flags & compiler.SymbolFlags.Alias) symbol = await checker.getAliasedSymbol(symbol);
            const value = await symbol.valueDeclaration?.resolve();
            if (value && ast.isBindingElement(value) && ast.isObjectBindingPattern(value.parent)) {
                const variable = value.parent.parent;
                const name = value.propertyName || value.name;
                if (ast.isVariableDeclaration(variable) && variable.initializer && name && (ast.isIdentifier(name) || ast.isStringLiteral(name))) {
                    symbol = await checker.getPropertyOfType(await checker.getTypeAtLocation(variable.initializer), name.text) || symbol;
                }
            }
            const locations: Location[] = [];
            for (const handle of symbol.declarations) {
                const declaration = await handle.resolve();
                if (!declaration) continue;
                const name = ast.isPropertyDeclaration(declaration) || ast.isMethodDeclaration(declaration)
                    || ast.isPropertyAssignment(declaration) || ast.isShorthandPropertyAssignment(declaration)
                    || ast.isPropertySignatureDeclaration(declaration) || ast.isMethodSignatureDeclaration(declaration) ? declaration.name : declaration;
                const target = name.getSourceFile();
                const start = name.getStart(target);
                const length = name.end - start;
                const style = runtime.style.findOakLessModule(render.lessModules, target.fileName);
                if (style) {
                    const ranges = style.sourceMap.toSourceRanges(start, length);
                    for (const entry of ranges.length ? ranges : [{ fileName: style.sourceLessFileName, start: 0, length: 0 }]) {
                        const location = locate(entry.fileName, entry.start, entry.length);
                        if (location) locations.push(location);
                    }
                    continue;
                }
                const position = normalizePathKey(target.fileName) === normalizePathKey(render.contract.fileName)
                    ? render.contract.sourceMap.toSourceRange(start, length) : undefined;
                const location = position ? locate(render.contract.sourceIndexFileName, position.start, position.end - position.start)
                    : target.fileName === source.fileName ? (() => { const range = sourceRange(start, length); return range && { uri: doc.uri, range }; })()
                        : locate(target.fileName, start, length);
                if (location) locations.push(location);
            }
            return locations;
        }
    }

    return { request, invalidate() { generation++; }, dispose: clear };
}

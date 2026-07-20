import { requireOakCliExport } from '../../oak-cli-resolver';
import { isMpTemplateDocument } from '../support/paths';
import { createStyleLinkDecorationOptions } from './style-links';
import * as ts from 'typescript';
import * as path from 'node:path';
import type * as vscodeTypes from 'vscode';
import type { VscodeApi } from '../types';

interface OakRenderRuntime {
    isOakRenderFile(fileName: string): boolean;
}

const renderRuntime = requireOakCliExport<OakRenderRuntime>(
    'render-types/runtime'
);
const I18N_CALL_PATTERN = /(^|[^\w$.])t\s*\(/gmu;
const COMPONENT_I18N_CALL_PATTERN = /\bthis\.t\s*\(/gmu;

function isOakComponentDocument(document: vscodeTypes.TextDocument): boolean {
    return /^index\.tsx?$/iu.test(path.basename(document.uri.fsPath))
        && /\bOakComponent(?:\s*<|\s*\()/u.test(document.getText());
}

function isI18nRenderDocument(document: vscodeTypes.TextDocument): boolean {
    return document.uri.scheme === 'file' && (
        isMpTemplateDocument(document)
        || renderRuntime.isOakRenderFile(document.uri.fsPath)
        || isOakComponentDocument(document)
    );
}

function collectI18nCallRanges(
    vscode: VscodeApi,
    document: vscodeTypes.TextDocument
): vscodeTypes.Range[] {
    if (!isI18nRenderDocument(document)) {
        return [];
    }
    const ranges: vscodeTypes.Range[] = [];
    const source = document.getText();
    const pattern = isOakComponentDocument(document)
        ? COMPONENT_I18N_CALL_PATTERN
        : I18N_CALL_PATTERN;
    pattern.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = pattern.exec(source))) {
        const start = match.index + (
            isOakComponentDocument(document)
                ? match[0].lastIndexOf('t')
                : match[1]?.length || match[0].indexOf('t')
        );
        const startPosition = document.positionAt(start);
        const endPosition = document.positionAt(start + 1);
        ranges.push(new vscode.Range(
            startPosition.line,
            startPosition.character,
            endPosition.line,
            endPosition.character
        ));
    }
    return ranges;
}

function isJsonDefinition(
    definition: vscodeTypes.Location | vscodeTypes.LocationLink
): boolean {
    const uri = 'uri' in definition ? definition.uri : definition.targetUri;
    return uri.scheme === 'file' && uri.fsPath.toLowerCase().endsWith('.json');
}

function getDefinitionUri(
    definition: vscodeTypes.Location | vscodeTypes.LocationLink
): vscodeTypes.Uri {
    return 'uri' in definition ? definition.uri : definition.targetUri;
}

function getDefinitionRange(
    definition: vscodeTypes.Location | vscodeTypes.LocationLink
): vscodeTypes.Range {
    return 'uri' in definition
        ? definition.range
        : definition.targetSelectionRange || definition.targetRange;
}

function findJsonPropertyAtOffset(
    sourceFile: ts.JsonSourceFile,
    offset: number
): ts.PropertyAssignment | undefined {
    let result: ts.PropertyAssignment | undefined;
    const visit = (node: ts.Node) => {
        if (result) {
            return;
        }
        if (
            ts.isPropertyAssignment(node)
            && node.name.getStart(sourceFile) === offset
        ) {
            result = node;
            return;
        }
        ts.forEachChild(node, visit);
    };
    visit(sourceFile);
    return result;
}

async function getI18nHover(
    vscode: VscodeApi,
    document: vscodeTypes.TextDocument,
    position: vscodeTypes.Position
): Promise<vscodeTypes.Hover | undefined> {
    if (!isI18nRenderDocument(document)) {
        return undefined;
    }
    const source = document.getText();
    const offset = document.offsetAt(position);
    const call = /\b(?:this\.)?t\s*\(\s*(['"`])([^'"`]+)\1/gu;
    let match: RegExpExecArray | null;
    while ((match = call.exec(source))) {
        const start = match.index;
        const componentCall = match[0].startsWith('this.');
        if (isOakComponentDocument(document) !== componentCall) {
            continue;
        }
        const nameOffset = start + (
            componentCall
                ? match[0].lastIndexOf('t')
                : match[0].indexOf('t')
        );
        if (offset < nameOffset || offset > nameOffset + 1) {
            continue;
        }
        const startPosition = document.positionAt(nameOffset);
        const endPosition = document.positionAt(nameOffset + 1);
        const range = new vscode.Range(
            startPosition.line,
            startPosition.character,
            endPosition.line,
            endPosition.character
        );
        const definitions = await vscode.commands.executeCommand<
            Array<vscodeTypes.Location | vscodeTypes.LocationLink>
        >(
            'vscode.executeDefinitionProvider',
            document.uri,
            range.start
        );
        const jsonDefinitions = (definitions || []).filter(isJsonDefinition);
        if (jsonDefinitions.length === 0) {
            return undefined;
        }
        const markdown = new vscode.MarkdownString();
        for (const definition of jsonDefinitions) {
            const uri = getDefinitionUri(definition);
            const targetRange = getDefinitionRange(definition);
            const targetDocument = await vscode.workspace.openTextDocument(uri);
            const targetOffset = targetDocument.offsetAt(targetRange.start);
            const jsonSource = targetDocument.getText();
            const jsonFile = ts.parseJsonText(uri.fsPath, jsonSource);
            const property = findJsonPropertyAtOffset(jsonFile, targetOffset);
            const value = property && ts.isPropertyAssignment(property)
                && ts.isStringLiteral(property.initializer)
                ? property.initializer.text
                : targetDocument.getText(targetRange);
            const targetPosition = targetDocument.positionAt(targetOffset);
            const link = uri.with({
                fragment: `L${targetPosition.line + 1},${targetPosition.character + 1}`,
            });
            markdown.appendMarkdown(
                `[${path.basename(uri.fsPath, '.json')}: ${value.replace(
                    /[\\\[\]]/gu,
                    '\\$&'
                )}](${link.toString()})\n`
            );
        }
        return new vscode.Hover(markdown, range);
    }
    return undefined;
}

async function createI18nLinkRanges(
    vscode: VscodeApi,
    document: vscodeTypes.TextDocument
): Promise<vscodeTypes.Range[]> {
    const candidates = collectI18nCallRanges(vscode, document);
    const resolved = await Promise.all(candidates.map(async (range) => {
        try {
            const definitions = await vscode.commands.executeCommand<
                Array<vscodeTypes.Location | vscodeTypes.LocationLink>
            >(
                'vscode.executeDefinitionProvider',
                document.uri,
                range.start
            );
            return definitions?.some(isJsonDefinition) ? range : undefined;
        } catch (_error) {
            return undefined;
        }
    }));
    return resolved.filter((range): range is vscodeTypes.Range => Boolean(range));
}

class I18nLinksController {
    readonly decorationType: vscodeTypes.TextEditorDecorationType;
    readonly disposables: vscodeTypes.Disposable[];
    readonly refreshTimers = new Map<
        vscodeTypes.TextEditor,
        ReturnType<typeof setTimeout>
    >();

    constructor(readonly vscode: VscodeApi) {
        this.decorationType = vscode.window.createTextEditorDecorationType(
            createStyleLinkDecorationOptions(vscode)
        );
        const localeWatcher = vscode.workspace.createFileSystemWatcher(
            '**/locales/*.json'
        );
        const refreshLocales = () => this.refreshVisibleEditors();
        this.disposables = [
            localeWatcher,
            localeWatcher.onDidChange(refreshLocales),
            localeWatcher.onDidCreate(refreshLocales),
            localeWatcher.onDidDelete(refreshLocales),
            vscode.window.onDidChangeVisibleTextEditors((editors) => {
                editors.forEach((editor) => this.schedule(editor, 0));
            }),
            vscode.window.onDidChangeActiveTextEditor((editor) => {
                if (editor) {
                    this.schedule(editor, 0);
                }
            }),
            vscode.workspace.onDidChangeTextDocument((event) => {
                vscode.window.visibleTextEditors
                    .filter((editor) => editor.document === event.document)
                    .forEach((editor) => this.schedule(editor));
            }),
            vscode.languages.registerHoverProvider(
                { language: 'typescriptreact', scheme: 'file' },
                {
                    provideHover: (document, position) => (
                        getI18nHover(this.vscode, document, position)
                    ),
                }
            ),
            vscode.languages.registerHoverProvider(
                { language: 'typescript', scheme: 'file' },
                {
                    provideHover: (document, position) => (
                        getI18nHover(this.vscode, document, position)
                    ),
                }
            ),
        ];
        this.refreshVisibleEditors();
    }

    clear(editor: vscodeTypes.TextEditor): void {
        editor.setDecorations(this.decorationType, []);
    }

    async update(editor: vscodeTypes.TextEditor): Promise<void> {
        if (!isI18nRenderDocument(editor.document)) {
            this.clear(editor);
            return;
        }
        const version = editor.document.version;
        const ranges = await createI18nLinkRanges(
            this.vscode,
            editor.document
        );
        if (
            editor.document.version === version
            && this.vscode.window.visibleTextEditors.includes(editor)
        ) {
            editor.setDecorations(this.decorationType, ranges);
        }
    }

    schedule(editor: vscodeTypes.TextEditor, delay = 80): void {
        const previous = this.refreshTimers.get(editor);
        if (previous) {
            clearTimeout(previous);
        }
        const timer = setTimeout(() => {
            this.refreshTimers.delete(editor);
            void this.update(editor);
        }, delay);
        this.refreshTimers.set(editor, timer);
    }

    refreshVisibleEditors(): void {
        this.vscode.window.visibleTextEditors.forEach((editor) => {
            this.schedule(editor, 0);
        });
    }

    dispose(): void {
        this.refreshTimers.forEach((timer) => clearTimeout(timer));
        this.refreshTimers.clear();
        this.disposables.forEach((disposable) => disposable.dispose());
        this.decorationType.dispose();
    }
}

export {
    I18nLinksController,
    collectI18nCallRanges,
    createI18nLinkRanges,
    getI18nHover,
    isI18nRenderDocument,
};

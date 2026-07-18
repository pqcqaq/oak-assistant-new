import * as path from 'node:path';
import { t } from '../i18n';
import { analyzeWxmlDocument } from './wxml-document';
import type * as vscodeTypes from 'vscode';
import type {
    FileSystemLike,
    ReferenceAnalysis,
    VscodeApi,
    VscodeTextDocumentLike,
    WxmlAnalysis,
    AttributeMetadata,
} from '../types';

function createDiagnostic(
    vscode: VscodeApi,
    range: vscodeTypes.Range,
    message: string,
    severity: vscodeTypes.DiagnosticSeverity
): vscodeTypes.Diagnostic {
    const diagnostic = new vscode.Diagnostic(range, message, severity);
    diagnostic.source = 'oak-wechat-mp-xml';
    return diagnostic;
}

function createTextDocument(text: string, filePath: string): VscodeTextDocumentLike {
    const source = String(text || '');
    const lines = source.split('\n');
    return {
        languageId: filePath.endsWith('.wxml') ? 'wxml' : 'xml',
        uri: {
            fsPath: filePath,
            scheme: 'file',
        } as vscodeTypes.Uri,
        lineCount: lines.length,
        getText() {
            return source;
        },
        lineAt(lineIndex) {
            return {
                text: lines[lineIndex] || '',
            };
        },
        offsetAt(position) {
            let offset = 0;
            for (let lineIndex = 0; lineIndex < position.line; lineIndex += 1) {
                offset += (lines[lineIndex] || '').length + 1;
            }
            return offset + position.character;
        },
        positionAt(offset) {
            let remaining = offset;
            for (let lineIndex = 0; lineIndex < lines.length; lineIndex += 1) {
                const line = lines[lineIndex] || '';
                if (remaining <= line.length) {
                    return {
                        line: lineIndex,
                        character: remaining,
                    } as vscodeTypes.Position;
                }
                remaining -= line.length + 1;
            }
            return {
                line: Math.max(lines.length - 1, 0),
                character: (lines[lines.length - 1] || '').length,
            } as vscodeTypes.Position;
        },
    };
}

function resolveWxmlSourcePath(
    documentPath: string,
    src: string | undefined
): string | undefined {
    if (!src || /^(?:[a-z]+:)?\/\//iu.test(src)) {
        return undefined;
    }
    if (path.isAbsolute(src)) {
        return path.normalize(src);
    }
    return path.normalize(path.resolve(path.dirname(documentPath), src));
}

function readReferencedWxml(
    filePath: string | undefined,
    fileSystem: FileSystemLike
): string | undefined {
    if (!filePath || !fileSystem.existsSync(filePath)) {
        return undefined;
    }
    return String(fileSystem.readFileSync?.(filePath, 'utf8') || '');
}

function collectDirectImportedTemplates({
    wxmlAnalysis,
    documentPath,
    fileSystem,
    vscode,
}: {
    wxmlAnalysis: WxmlAnalysis;
    documentPath: string;
    fileSystem: FileSystemLike;
    vscode: VscodeApi;
}): {
    templates: Map<string, AttributeMetadata>;
    resolvedImports: Array<AttributeMetadata & {
        filePath: string;
        analysis: WxmlAnalysis;
    }>;
} {
    const templates = new Map<string, AttributeMetadata>();
    const resolvedImports: Array<AttributeMetadata & {
        filePath: string;
        analysis: WxmlAnalysis;
    }> = [];

    (wxmlAnalysis.imports || []).forEach((entry) => {
        const filePath = resolveWxmlSourcePath(documentPath, entry.src);
        if (!filePath) {
            return;
        }

        const sourceText = readReferencedWxml(filePath, fileSystem);
        if (sourceText === undefined) {
            return;
        }

        const importedDocument = createTextDocument(sourceText, filePath);
        const importedAnalysis = analyzeWxmlDocument(importedDocument, { vscode });
        resolvedImports.push({
            ...entry,
            filePath,
            analysis: importedAnalysis,
        });

        (importedAnalysis.templateDefinitions || []).forEach((template) => {
            if (template.name && !templates.has(template.name)) {
                templates.set(template.name, {
                    ...template,
                    filePath,
                });
            }
        });
    });

    return {
        templates,
        resolvedImports,
    };
}

function createMissingSourceDiagnostics({
    wxmlAnalysis,
    documentPath,
    fileSystem,
    vscode,
}: {
    wxmlAnalysis: WxmlAnalysis;
    documentPath: string;
    fileSystem: FileSystemLike;
    vscode: VscodeApi;
}): vscodeTypes.Diagnostic[] {
    const diagnostics: vscodeTypes.Diagnostic[] = [];
    [
        ...(wxmlAnalysis.imports || []).map((entry) => ({ ...entry, kind: 'import' })),
        ...(wxmlAnalysis.includes || []).map((entry) => ({ ...entry, kind: 'include' })),
    ].forEach((entry) => {
        const filePath = resolveWxmlSourcePath(documentPath, entry.src);
        if (!filePath || fileSystem.existsSync(filePath)) {
            return;
        }
        diagnostics.push(
            createDiagnostic(
                vscode,
                entry.range,
                t('diagnostic.missingWxmlSource', {
                    kind: t(`wxmlSourceKind.${entry.kind}`),
                    src: entry.src || '',
                }),
                vscode.DiagnosticSeverity.Warning
            )
        );
    });
    return diagnostics;
}

function createTemplateUsageDiagnostics({
    wxmlAnalysis,
    importedTemplates,
    vscode,
}: {
    wxmlAnalysis: WxmlAnalysis;
    importedTemplates: Map<string, AttributeMetadata>;
    vscode: VscodeApi;
}): vscodeTypes.Diagnostic[] {
    const localTemplates = new Set(
        (wxmlAnalysis.templateDefinitions || []).map((entry) => entry.name)
    );
    const diagnostics: vscodeTypes.Diagnostic[] = [];

    (wxmlAnalysis.templateUsages || []).forEach((entry) => {
        if (!entry.name) {
            return;
        }
        if (
            entry.dynamic ||
            localTemplates.has(entry.name) ||
            importedTemplates.has(entry.name)
        ) {
            return;
        }
        diagnostics.push(
            createDiagnostic(
                vscode,
                entry.range,
                t('diagnostic.templateNotDeclared', { name: entry.name }),
                vscode.DiagnosticSeverity.Warning
            )
        );
    });

    return diagnostics;
}

function analyzeWxmlReferences(
    document: VscodeTextDocumentLike,
    wxmlAnalysis: WxmlAnalysis,
    options: { vscode?: VscodeApi; fileSystem?: FileSystemLike } = {}
): ReferenceAnalysis {
    const vscode = options.vscode;
    const fileSystem = options.fileSystem;
    const documentPath = document?.uri?.fsPath;

    if (!vscode || !fileSystem || !documentPath) {
        return {
            diagnostics: [],
            importedTemplates: new Map(),
            resolvedImports: [],
        };
    }

    const { templates, resolvedImports } = collectDirectImportedTemplates({
        wxmlAnalysis,
        documentPath,
        fileSystem,
        vscode,
    });

    return {
        diagnostics: [
            ...createMissingSourceDiagnostics({
                wxmlAnalysis,
                documentPath,
                fileSystem,
                vscode,
            }),
            ...createTemplateUsageDiagnostics({
                wxmlAnalysis,
                importedTemplates: templates,
                vscode,
            }),
        ],
        importedTemplates: templates,
        resolvedImports,
    };
}

export {
    analyzeWxmlReferences,
    resolveWxmlSourcePath,
};

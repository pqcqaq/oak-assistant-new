'use strict';

const path = require('path');
const { analyzeWxmlDocument } = require('./wxml-document');
const { t } = require('../i18n');

function createDiagnostic(vscode, range, message, severity) {
    const diagnostic = new vscode.Diagnostic(range, message, severity);
    diagnostic.source = 'oak-wechat-mp-xml';
    return diagnostic;
}

function createTextDocument(text, filePath) {
    const source = String(text || '');
    const lines = source.split('\n');
    return {
        languageId: filePath.endsWith('.wxml') ? 'wxml' : 'xml',
        uri: {
            fsPath: filePath,
            scheme: 'file',
        },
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
                    };
                }
                remaining -= line.length + 1;
            }
            return {
                line: Math.max(lines.length - 1, 0),
                character: (lines[lines.length - 1] || '').length,
            };
        },
    };
}

function resolveWxmlSourcePath(documentPath, src) {
    if (!src || /^(?:[a-z]+:)?\/\//iu.test(src)) {
        return undefined;
    }
    if (path.isAbsolute(src)) {
        return path.normalize(src);
    }
    return path.normalize(path.resolve(path.dirname(documentPath), src));
}

function readReferencedWxml(filePath, fileSystem) {
    if (!filePath || !fileSystem.existsSync(filePath)) {
        return undefined;
    }
    return String(fileSystem.readFileSync(filePath, 'utf8') || '');
}

function collectDirectImportedTemplates({ wxmlAnalysis, documentPath, fileSystem, vscode }) {
    const templates = new Map();
    const resolvedImports = [];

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
            if (!templates.has(template.name)) {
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

function createMissingSourceDiagnostics({ wxmlAnalysis, documentPath, fileSystem, vscode }) {
    const diagnostics = [];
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
                    src: entry.src,
                }),
                vscode.DiagnosticSeverity.Warning
            )
        );
    });
    return diagnostics;
}

function createTemplateUsageDiagnostics({ wxmlAnalysis, importedTemplates, vscode }) {
    const localTemplates = new Set(
        (wxmlAnalysis.templateDefinitions || []).map((entry) => entry.name)
    );
    const diagnostics = [];

    (wxmlAnalysis.templateUsages || []).forEach((entry) => {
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

function analyzeWxmlReferences(document, wxmlAnalysis, options: any = {}) {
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

module.exports = {
    analyzeWxmlReferences,
    resolveWxmlSourcePath,
};

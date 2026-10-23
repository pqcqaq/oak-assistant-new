import * as path from 'node:path';
import type * as ts from 'typescript/lib/tsserverlibrary';
import { getI18nRevision, t } from './i18n';
import { analyzeEntitySources, ENTITY_DIAGNOSTIC_CODES, getEntityProjectRoot, normalizeFileName } from './entityRules';
import type { EntitySyntax } from './entitySyntax';

interface ProjectAnalysis { diagnosticsByFile: Map<string, ts.DiagnosticWithLocation[]>; }

function collectEntityExternalFiles(
    typescript: typeof ts,
    project: ts.server.Project
): string[] {
    // Configured projects own their complete file graph. Adding files while that
    // graph is still loading can leave tsserver requests pointing at a stale
    // SourceFile. Inferred projects need this scan so sibling entities that are
    // not imported by the open file still participate in schema diagnostics.
    if (project.projectKind !== typescript.server.ProjectKind.Inferred) {
        return [];
    }
    const roots = new Map<string, string>();
    const projectFileNames = project.getFileNames();
    const knownFiles = new Set(projectFileNames.map(normalizeFileName));
    const addRoot = (root: string | undefined) => {
        if (root) {
            roots.set(normalizeFileName(root), root);
        }
    };
    const currentDirectory = project.getCurrentDirectory();
    if (typescript.sys.directoryExists(path.join(currentDirectory, 'src', 'entities'))) {
        addRoot(currentDirectory);
    }
    projectFileNames.forEach((fileName) => addRoot(getEntityProjectRoot(fileName)));
    const result = new Map<string, string>();
    roots.forEach((root) => {
        const entitiesDirectory = path.join(root, 'src', 'entities');
        if (!typescript.sys.directoryExists(entitiesDirectory)) {
            return;
        }
        typescript.sys.readDirectory(
            entitiesDirectory,
            ['.ts', '.tsx'],
            undefined,
            ['*'],
            1
        ).forEach((fileName) => {
            if (getEntityProjectRoot(fileName)) {
                const normalizedFileName = normalizeFileName(fileName);
                if (!knownFiles.has(normalizedFileName)) {
                    result.set(normalizedFileName, fileName);
                }
            }
        });
    });
    return Array.from(result.values());
}

function analyzeEntityProject(typescript: typeof ts, program: ts.Program, root: string): ProjectAnalysis {
    const checker = program.getTypeChecker();
    const syntax: EntitySyntax = { ...typescript };
    const result = analyzeEntitySources(syntax, { declaration(node, followAlias) {
        let symbol = checker.getSymbolAtLocation(node as ts.Node);
        if (symbol && followAlias && symbol.flags & typescript.SymbolFlags.Alias) symbol = checker.getAliasedSymbol(symbol);
        return symbol?.declarations?.[0];
    } }, program.getSourceFiles(), root);
    return { diagnosticsByFile: new Map([...result.diagnosticsByFile].map(([file, issues]) => [file, issues.map(issue => ({ ...issue, file: issue.file as ts.SourceFile }))])) };
}

function createEntityDiagnosticsLanguageService(
    typescript: typeof ts,
    info: ts.server.PluginCreateInfo,
    languageService: ts.LanguageService
): ts.LanguageService {
    let cachedProgram: ts.Program | undefined;
    let cachedProjectVersion = '';
    let cachedLocaleRevision = -1;
    let analyses = new Map<string, ProjectAnalysis>();
    const getDiagnostics = (fileName: string): ts.DiagnosticWithLocation[] => {
        const root = getEntityProjectRoot(fileName);
        if (!root) {
            return [];
        }
        const program = languageService.getProgram();
        if (!program) {
            return [];
        }
        const projectVersion = info.project.getProjectVersion();
        const localeRevision = getI18nRevision();
        if (program !== cachedProgram
            || projectVersion !== cachedProjectVersion
            || localeRevision !== cachedLocaleRevision) {
            cachedProgram = program;
            cachedProjectVersion = projectVersion;
            cachedLocaleRevision = localeRevision;
            analyses = new Map();
        }
        const rootKey = normalizeFileName(root);
        let analysis = analyses.get(rootKey);
        if (!analysis) {
            try {
                analysis = analyzeEntityProject(typescript, program, root);
            } catch (error) {
                const sourceFile = program.getSourceFile(fileName);
                if (!sourceFile) {
                    return [];
                }
                return [{
                    category: typescript.DiagnosticCategory.Error,
                    code: ENTITY_DIAGNOSTIC_CODES.ANALYSIS_FAILED,
                    file: sourceFile,
                    start: 0,
                    length: Math.max(1, Math.min(sourceFile.text.length, 1)),
                    messageText: t('diagnostic.entityAnalysisFailed', {
                        error: error instanceof Error ? error.message : String(error),
                    }),
                    source: 'oak-assistant',
                }];
            }
            analyses.set(rootKey, analysis);
        }
        return analysis.diagnosticsByFile.get(normalizeFileName(fileName)) || [];
    };
    const proxy = Object.create(languageService) as ts.LanguageService;
    proxy.getSemanticDiagnostics = (fileName: string) => [
        ...languageService.getSemanticDiagnostics(fileName),
        ...getDiagnostics(fileName),
    ];
    proxy.getDocumentHighlights = (
        fileName: string,
        position: number,
        filesToSearch: string[]
    ) => {
        const program = languageService.getProgram();
        if (!program?.getSourceFile(fileName)) {
            return undefined;
        }
        return languageService.getDocumentHighlights(
            fileName,
            position,
            filesToSearch
        );
    };
    return proxy;
}

export {
    ENTITY_DIAGNOSTIC_CODES,
    analyzeEntityProject,
    collectEntityExternalFiles,
    createEntityDiagnosticsLanguageService,
    getEntityProjectRoot,
};

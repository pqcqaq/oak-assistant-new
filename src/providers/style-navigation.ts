import { t } from '../i18n';
import { normalizePath } from '../support/paths';
import type * as vscodeTypes from 'vscode';
import type {
    ClassReference,
    LessClassDefinition,
    TemplateDocumentAnalysis,
    VscodeApi,
} from '../types';

function findClassReferenceAtPosition(
    analysis: TemplateDocumentAnalysis,
    position: vscodeTypes.Position
): ClassReference | undefined {
    return (analysis?.wxmlAnalysis?.classReferences || []).find((reference) => (
        reference.range?.contains(position)
    ));
}

function getClassDefinitions(
    analysis: TemplateDocumentAnalysis,
    className: string
): LessClassDefinition[] {
    const lessAnalysis = analysis?.styleAnalysis?.lessAnalysis;
    if (!lessAnalysis?.classNames?.has(className)) {
        return [];
    }
    const definitions = lessAnalysis.classDefinitions?.get(className) || [];
    if (definitions.length) {
        return definitions;
    }
    return lessAnalysis.filePath
        ? [{
            filePath: lessAnalysis.filePath,
            line: 0,
            character: 0,
            approximate: true,
        }]
        : [];
}

function provideStyleDefinition(
    vscode: VscodeApi,
    analysis: TemplateDocumentAnalysis,
    position: vscodeTypes.Position
): vscodeTypes.Location | vscodeTypes.Location[] | undefined {
    const reference = findClassReferenceAtPosition(analysis, position);
    if (!reference) {
        return undefined;
    }
    const locations = getClassDefinitions(analysis, reference.name).map((definition) => (
        new vscode.Location(
            vscode.Uri.file(definition.filePath),
            new vscode.Position(definition.line, definition.character)
        )
    ));
    if (!locations.length) {
        return undefined;
    }
    return locations.length === 1 ? locations[0] : locations;
}

function formatStyleHover(
    vscode: VscodeApi,
    analysis: TemplateDocumentAnalysis,
    reference: ClassReference
): vscodeTypes.MarkdownString {
    const markdown = new vscode.MarkdownString();
    markdown.appendMarkdown(`**\`.${reference.name}\`**\n\n`);
    const lessAnalysis = analysis?.styleAnalysis?.lessAnalysis;
    const definitions = getClassDefinitions(analysis, reference.name);
    if (definitions.length) {
        markdown.appendMarkdown(`${t('hover.lessDefinitions')}\n\n`);
        definitions.forEach((definition) => {
            const suffix = definition.approximate
                ? ` (${t('hover.generatedSelector')})`
                : '';
            markdown.appendMarkdown(
                `- \`${normalizePath(definition.filePath)}:${definition.line + 1}\`${suffix}\n`
            );
        });
        return markdown;
    }
    if (lessAnalysis?.missing) {
        markdown.appendMarkdown(t('hover.lessMissing'));
    } else if (lessAnalysis?.error) {
        markdown.appendMarkdown(t('hover.lessParse', {
            error: lessAnalysis.errorMessage,
        }));
    } else {
        markdown.appendMarkdown(t('hover.classNotDeclared'));
    }
    return markdown;
}

function provideStyleHover(
    vscode: VscodeApi,
    analysis: TemplateDocumentAnalysis,
    position: vscodeTypes.Position
): vscodeTypes.Hover | undefined {
    const reference = findClassReferenceAtPosition(analysis, position);
    if (!reference) {
        return undefined;
    }
    return new vscode.Hover(
        formatStyleHover(vscode, analysis, reference),
        reference.range
    );
}

export {
    findClassReferenceAtPosition,
    formatStyleHover,
    getClassDefinitions,
    provideStyleDefinition,
    provideStyleHover,
};

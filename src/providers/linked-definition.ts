import type * as vscodeTypes from 'vscode';
import type {
    AttributeMetadata,
    ComponentEntry,
    LinkingEntry,
    RangeLocation,
    ReferenceAnalysis,
    VscodeApi,
    VscodeTextDocumentLike,
    WxmlAnalysis,
} from '../types';

function toLocation(
    vscode: VscodeApi,
    scriptFilePath: string | undefined,
    target: ComponentEntry | undefined
): vscodeTypes.Location | undefined {
    if (!scriptFilePath || !target?.range) {
        return undefined;
    }

    const range = target.range instanceof vscode.Range
        ? target.range
        : new vscode.Range(
            target.range.start.line,
            target.range.start.character,
            target.range.end.line,
            target.range.end.character
        );
    return new vscode.Location(
        vscode.Uri.file(scriptFilePath),
        range
    );
}

function toFileLocation(
    vscode: VscodeApi,
    filePath: string | undefined,
    target: AttributeMetadata | ComponentEntry | undefined
): vscodeTypes.Location | undefined {
    if (!filePath || !target?.range) {
        return undefined;
    }

    const range = target.range instanceof vscode.Range
        ? target.range
        : new vscode.Range(
            target.range.start.line,
            target.range.start.character,
            target.range.end.line,
            target.range.end.character
        );
    return new vscode.Location(
        vscode.Uri.file(filePath),
        range
    );
}

function getBindingTextRange(
    vscode: VscodeApi,
    location: RangeLocation | undefined,
    text: string | undefined
): vscodeTypes.Range {
    const line = Math.max((location?.lineNumber || 1) - 1, 0);
    const startCharacter = Math.max((location?.columnNumber || 1) - 1, 0);
    const length = Math.max(String(text || '').length, 1);
    return new vscode.Range(
        line,
        startCharacter,
        line,
        startCharacter + length
    );
}

function matchesPosition(
    range: vscodeTypes.Range | undefined,
    position: vscodeTypes.Position
): boolean {
    return range?.contains(position) === true;
}

function findLocalTemplateDefinition(
    wxmlAnalysis: WxmlAnalysis,
    name: string | undefined
): AttributeMetadata | undefined {
    return (wxmlAnalysis?.templateDefinitions || [])
        .find((entry) => entry.name === name);
}

function provideTemplateDefinition({
    vscode,
    document,
    position,
    wxmlAnalysis,
    referenceAnalysis,
}: {
    vscode: VscodeApi;
    document: VscodeTextDocumentLike;
    position: vscodeTypes.Position;
    wxmlAnalysis: WxmlAnalysis;
    referenceAnalysis: ReferenceAnalysis;
}): vscodeTypes.Location | undefined {
    for (const usage of wxmlAnalysis?.templateUsages || []) {
        if (usage.dynamic || !matchesPosition(usage.range, position)) {
            continue;
        }

        const localDefinition = findLocalTemplateDefinition(wxmlAnalysis, usage.name);
        if (localDefinition) {
            return toFileLocation(vscode, document?.uri?.fsPath, localDefinition);
        }

        const importedDefinition = usage.name
            ? referenceAnalysis?.importedTemplates?.get(usage.name)
            : undefined;
        if (importedDefinition) {
            return toFileLocation(vscode, importedDefinition.filePath, importedDefinition);
        }
    }

    return undefined;
}

function provideLocalDefinition({
    vscode,
    document,
    position,
    wxmlAnalysis,
}: {
    vscode: VscodeApi;
    document: VscodeTextDocumentLike;
    position: vscodeTypes.Position;
    wxmlAnalysis: WxmlAnalysis;
}): vscodeTypes.Location | undefined {
    for (const reference of wxmlAnalysis?.localReferences || []) {
        if (matchesPosition(reference.range, position)) {
            return toFileLocation(
                vscode,
                document?.uri?.fsPath,
                reference.target
            );
        }
    }
    return undefined;
}

function provideLinkedDefinition({
    vscode,
    document,
    position,
    linking,
    scriptFilePath,
    wxmlAnalysis,
    referenceAnalysis,
}: {
    vscode: VscodeApi;
    document: VscodeTextDocumentLike;
    position: vscodeTypes.Position;
    linking: {
        eventHandlers: LinkingEntry[];
        boundDataExpressions: LinkingEntry[];
    };
    scriptFilePath?: string;
    wxmlAnalysis: WxmlAnalysis;
    referenceAnalysis: ReferenceAnalysis;
}): vscodeTypes.Location | undefined {
    const localDefinition = provideLocalDefinition({
        vscode,
        document,
        position,
        wxmlAnalysis,
    });
    if (localDefinition) {
        return localDefinition;
    }

    const templateDefinition = provideTemplateDefinition({
        vscode,
        document,
        position,
        wxmlAnalysis,
        referenceAnalysis,
    });
    if (templateDefinition) {
        return templateDefinition;
    }

    for (const handler of linking.eventHandlers || []) {
        const range = handler.range || getBindingTextRange(vscode, handler.location, handler.name);
        if (matchesPosition(range, position)) {
            return toLocation(vscode, scriptFilePath, handler.target);
        }
    }

    for (const entry of linking.boundDataExpressions || []) {
        const range = entry.range || getBindingTextRange(vscode, entry.location, entry.expression);
        if (matchesPosition(range, position)) {
            return toLocation(vscode, scriptFilePath, entry.target);
        }
    }

    return undefined;
}

export {
    provideLocalDefinition,
    provideLinkedDefinition,
    provideTemplateDefinition,
};

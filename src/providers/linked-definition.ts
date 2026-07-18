'use strict';

function toLocation(vscode, scriptFilePath, target) {
    if (!scriptFilePath || !target?.range) {
        return undefined;
    }

    return new vscode.Location(
        vscode.Uri.file(scriptFilePath),
        target.range
    );
}

function toFileLocation(vscode, filePath, target) {
    if (!filePath || !target?.range) {
        return undefined;
    }

    return new vscode.Location(
        vscode.Uri.file(filePath),
        target.range
    );
}

function getBindingTextRange(vscode, location, text) {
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

function matchesPosition(range, position) {
    return range?.contains(position);
}

function findLocalTemplateDefinition(wxmlAnalysis, name) {
    return (wxmlAnalysis?.templateDefinitions || [])
        .find((entry) => entry.name === name);
}

function provideTemplateDefinition({ vscode, document, position, wxmlAnalysis, referenceAnalysis }) {
    for (const usage of wxmlAnalysis?.templateUsages || []) {
        if (usage.dynamic || !matchesPosition(usage.range, position)) {
            continue;
        }

        const localDefinition = findLocalTemplateDefinition(wxmlAnalysis, usage.name);
        if (localDefinition) {
            return toFileLocation(vscode, document?.uri?.fsPath, localDefinition);
        }

        const importedDefinition = referenceAnalysis?.importedTemplates?.get?.(usage.name);
        if (importedDefinition) {
            return toFileLocation(vscode, importedDefinition.filePath, importedDefinition);
        }
    }

    return undefined;
}

function provideLocalDefinition({ vscode, document, position, wxmlAnalysis }) {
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
}) {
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

module.exports = {
    provideLocalDefinition,
    provideLinkedDefinition,
    provideTemplateDefinition,
};

import * as fs from 'node:fs';
import * as vscode from 'vscode';
import { analyzeTemplateDocument } from '../analysis/document-analysis';
import { isMpTemplateDocument } from '../support/paths';
import { provideResourceDefinition } from './resource-navigation';
import { provideLinkedDefinition } from './linked-definition';
import { provideStyleDefinition } from './style-navigation';
import { getOpenTagRangeAt } from './template-context';
import type * as vscodeTypes from 'vscode';
import type { MetadataStore } from '../metadata/store';
import type {
    TemplateDocumentAnalysis,
    VscodeTextDocumentLike,
} from '../types';

function analyzeDocument(document: VscodeTextDocumentLike): TemplateDocumentAnalysis {
    return analyzeTemplateDocument(document, { vscode });
}

function provideDefinition(
    metadataStore: MetadataStore,
    document: VscodeTextDocumentLike,
    position: vscodeTypes.Position
): vscodeTypes.Location | vscodeTypes.Location[] | undefined {
    if (!isMpTemplateDocument(document)) {
        return undefined;
    }

    const analysis = typeof metadataStore.getAnalysis === 'function'
        ? metadataStore.getAnalysis(document)
        : analyzeDocument(document);
    const styleDefinition = provideStyleDefinition(
        vscode,
        analysis,
        position
    );
    if (styleDefinition) {
        return styleDefinition;
    }
    const resourceDefinition = provideResourceDefinition(
        vscode,
        analysis,
        position
    );
    if (resourceDefinition) {
        return resourceDefinition;
    }
    const linkedDefinition = provideLinkedDefinition({
        vscode,
        document,
        position,
        linking: analysis.linking,
        scriptFilePath: analysis.scriptFilePath,
        wxmlAnalysis: analysis.wxmlAnalysis,
        referenceAnalysis: analysis.referenceAnalysis,
    });
    if (linkedDefinition) {
        return linkedDefinition;
    }

    const tag = getOpenTagRangeAt(document, position, {
        allowClosingTag: true,
    });
    if (!tag || !tag.tagNameRange.contains(position)) {
        return undefined;
    }

    const component = metadataStore.getComponent(document, tag.tagName);
    const sourcePath = component?.sourcePath || component?.componentPath;
    if (!sourcePath || !fs.existsSync(sourcePath)) {
        return undefined;
    }

    return new vscode.Location(
        vscode.Uri.file(sourcePath),
        new vscode.Position(0, 0)
    );
}

export {
    analyzeDocument,
    provideDefinition,
};

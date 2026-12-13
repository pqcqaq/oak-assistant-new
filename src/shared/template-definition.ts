import * as fs from 'node:fs';
import { analyzeTemplateDocument } from '../analysis/document-analysis';
import { isMpTemplateDocument, normalizePathKey } from '../support/paths';
import { requireMiniProgramShared } from '../support/shared';
import { provideResourceDefinition } from '../providers/resource-navigation';
import { provideLinkedDefinition } from '../providers/linked-definition';
import { provideStyleDefinition } from '../providers/style-navigation';
import { createTemplateContext } from './template-context';
import type * as vscodeTypes from 'vscode';
import type { MetadataStore } from '../metadata/store';
import type {
    TemplateDocumentAnalysis,
    VscodeApi,
    VscodeTextDocumentLike,
} from '../types';

export function createTemplateDefinition(vscode: VscodeApi) {
const { getOpenTagRangeAt, getAttributeAtPosition } = createTemplateContext(vscode);
const { analyzeWechatMpComponentProperties } = requireMiniProgramShared('component-properties');

// The left side of a binding belongs to the child. JSX tooling may instead
// return the attribute assignment itself, especially when React props are any.
function provideComponentDefinition(
    metadataStore: MetadataStore,
    document: VscodeTextDocumentLike,
    position: vscodeTypes.Position
): vscodeTypes.Location | undefined {
    if (!isMpTemplateDocument(document)) return undefined;
    const tag = getOpenTagRangeAt(document, position, { allowClosingTag: true });
    if (!tag) return undefined;
    const isTag = tag.tagNameRange.contains(position);
    const attribute = isTag ? undefined : getAttributeAtPosition(document, tag, position);
    if (!isTag && !attribute) return undefined;
    const component = metadataStore.getComponent(document, tag.tagName);
    const file = component?.sourcePath || component?.componentPath;
    const fileSystem = metadataStore.fileSystem || fs;
    if (!file || !fileSystem.existsSync(file)) return undefined;
    if (!attribute) return new vscode.Location(vscode.Uri.file(file), new vscode.Position(0, 0));

    const { props } = analyzeWechatMpComponentProperties(file, {
        fileSystem, includeDefinitions: true,
        sourceProvider: name => vscode.workspace.textDocuments?.find(doc =>
            doc.isDirty && normalizePathKey(doc.uri.fsPath) === normalizePathKey(name))?.getText(),
    });
    const prop = props[attribute.name] || Object.values(props).find(entry => entry.kebabName === attribute.name);
    const target = prop?.definition;
    if (!target) return undefined;
    return new vscode.Location(vscode.Uri.file(target.fileName), new vscode.Range(
        target.start.line, target.start.character, target.end.line, target.end.character
    ));
}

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

    return provideComponentDefinition(metadataStore, document, position);
}

return {
    analyzeDocument,
    provideComponentDefinition,
    provideDefinition,
};
}

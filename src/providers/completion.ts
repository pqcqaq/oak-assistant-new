import * as vscode from 'vscode';
import { createTemplateCompletion } from '../shared/template-completion';

export const {
    applyTagCompletionInsertion,
    formatCompletionDebugInfo,
    getActiveCompletionDebugInfo,
    getCompletionDebugInfo,
    getPropCompletionContext,
    isMetadataOnlyCompletionContext,
    pickCurrentProp,
    provideCompletionItems,
    provideAttributeValueCompletionItems,
    provideLinkedCompletionItems,
    provideTagCompletionItems,
    mergeCompletionLists,
    shouldUseMetadataProps,
} = createTemplateCompletion(vscode);

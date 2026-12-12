import * as vscode from 'vscode';
import { createTemplateContext } from '../shared/template-context';

export type { AttributeNameInfo, OpenTagContext } from '../shared/template-context';
export const {
    getAttributeAtPosition,
    getAttributeNames,
    getCurrentAttributeNameInfo,
    getOpenTagRangeAt,
    getTagNameCompletionContext,
    isInsideQuotedValue,
} = createTemplateContext(vscode);

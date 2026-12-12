import * as vscode from 'vscode';
import { createTemplateHover } from '../shared/template-hover';

export const {
    findComponentProp,
    findKnownProp,
    formatBuiltinTagHover,
    formatComponentHover,
    formatPropHover,
    isComponentTagHoverEnabled,
    provideHover,
    toggleComponentTagHover,
} = createTemplateHover(vscode);

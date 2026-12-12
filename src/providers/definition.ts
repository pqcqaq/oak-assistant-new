import * as vscode from 'vscode';
import { createTemplateDefinition } from '../shared/template-definition';

export const { analyzeDocument, provideDefinition } = createTemplateDefinition(vscode);

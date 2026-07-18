import { createRequire } from 'node:module';
import * as path from 'node:path';
import { initializeI18n } from '../i18n';
import { configureOakCliSearchPaths } from '../../oak-cli-resolver';
import type { VscodeApi } from '../types';

const runtimeRequire = createRequire(__filename);

export function collectOakCliSearchPaths(vscode: VscodeApi): string[] {
    const searchPaths = new Set<string>();
    (vscode.workspace.workspaceFolders || []).forEach((folder) => {
        if (folder.uri.fsPath) {
            searchPaths.add(folder.uri.fsPath);
        }
    });
    vscode.workspace.textDocuments.forEach((document) => {
        if (document.uri.scheme === 'file' && document.uri.fsPath) {
            searchPaths.add(path.dirname(document.uri.fsPath));
        }
    });
    const activeDocument = vscode.window.activeTextEditor?.document;
    if (activeDocument?.uri.scheme === 'file' && activeDocument.uri.fsPath) {
        searchPaths.add(path.dirname(activeDocument.uri.fsPath));
    }
    return Array.from(searchPaths);
}

/**
 * Runs before the rest of the extension dependency graph is evaluated. The
 * shared Oak component catalog is loaded during module initialization, so its
 * resolver and locale must already know about the active VS Code workspace.
 */
export function bootstrapOakWechatMpXml(): void {
    try {
        const vscode = runtimeRequire('vscode') as VscodeApi;
        configureOakCliSearchPaths(collectOakCliSearchPaths(vscode));
        initializeI18n(vscode.env?.language);
    } catch (_error) {
        // Contract tests provide their own Oak CLI search path and locale.
    }
}

bootstrapOakWechatMpXml();

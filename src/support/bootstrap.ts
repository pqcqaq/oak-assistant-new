import { createRequire } from 'node:module';
import { initializeI18n } from '../i18n';
import { configureOakCliSearchPaths } from '../../oak-cli-resolver';
import type { VscodeApi } from '../types';

const runtimeRequire = createRequire(__filename);

/**
 * Runs before the rest of the extension dependency graph is evaluated. The
 * shared Oak component catalog is loaded during module initialization, so its
 * resolver and locale must already know about the active VS Code workspace.
 */
export function bootstrapOakWechatMpXml(): void {
    try {
        const vscode = runtimeRequire('vscode') as VscodeApi;
        configureOakCliSearchPaths(
            (vscode.workspace.workspaceFolders || []).map((folder) => (
                folder.uri.fsPath
            ))
        );
        initializeI18n(vscode.env?.language);
    } catch (_error) {
        // Contract tests provide their own Oak CLI search path and locale.
    }
}

bootstrapOakWechatMpXml();

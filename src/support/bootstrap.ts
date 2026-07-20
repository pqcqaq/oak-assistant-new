import { createRequire } from 'node:module';
import { initializeI18n } from '../i18n';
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
        initializeI18n(vscode.env?.language);
    } catch (_error) {
        // Contract tests run without the VS Code module.
    }
}

bootstrapOakWechatMpXml();

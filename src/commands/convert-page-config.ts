import * as vscode from 'vscode';
import { t } from '../i18n';
import {
    LegacyPageConfigConversionError,
    convertLegacyPageConfigFile,
} from '../oak/page-config-conversion';
import type { LegacyPageConfigConversionResult } from '../oak/page-config-conversion';

function getConversionErrorMessage(error: LegacyPageConfigConversionError): string {
    const keyByCode: Record<LegacyPageConfigConversionError['code'], string> = {
        'invalid-target': 'pageConfigConversion.error.invalidTarget',
        'invalid-json': 'pageConfigConversion.error.invalidJson',
        'target-exists': 'pageConfigConversion.error.targetExists',
    };
    return t(keyByCode[error.code], { message: error.message });
}

async function executeConvertLegacyPageConfig(
    uri: vscode.Uri | undefined
): Promise<LegacyPageConfigConversionResult | undefined> {
    if (!uri?.fsPath) {
        void vscode.window.showErrorMessage(
            t('pageConfigConversion.error.missingTarget')
        );
        return undefined;
    }
    try {
        const result = convertLegacyPageConfigFile(uri.fsPath);
        const document = await vscode.workspace.openTextDocument(result.targetPath);
        await vscode.window.showTextDocument(document);
        void vscode.window.showInformationMessage(t('pageConfigConversion.success', {
            source: result.sourcePath,
            target: result.targetPath,
        }));
        return result;
    } catch (error) {
        if (error instanceof LegacyPageConfigConversionError) {
            const message = getConversionErrorMessage(error);
            if (error.code === 'target-exists') {
                void vscode.window.showWarningMessage(message);
            } else {
                void vscode.window.showErrorMessage(message);
            }
            return undefined;
        }
        throw error;
    }
}

function registerConvertLegacyPageConfigCommand(
    context: vscode.ExtensionContext
): void {
    context.subscriptions.push(vscode.commands.registerCommand(
        'oak-assistant.convertLegacyPageConfig',
        executeConvertLegacyPageConfig
    ));
}

export {
    executeConvertLegacyPageConfig,
    registerConvertLegacyPageConfigCommand,
};

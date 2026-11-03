import * as path from 'node:path';
import * as vscode from 'vscode';
import { t } from '../i18n';
import {
    MULTI_PLATFORM_ORDER,
    MultiPlatformConversionError,
    applyMultiPlatformConversion,
    createMultiPlatformConversionPlan,
    resolveMultiPlatformConversionTarget,
    revertMultiPlatformConversion,
} from '../oak/multi-platform-conversion';
import type {
    MultiPlatformConversionErrorCode,
    MultiPlatformConversionOptions,
    MultiPlatformConversionPlan,
    MultiPlatformConversionResult,
    MultiPlatformLayout,
    MultiPlatformPlatform,
} from '../oak/multi-platform-conversion';

const CONVERT_TO_MULTI_PLATFORM_COMMAND =
    'oak-assistant.convertToMultiPlatform';

const PLATFORM_MESSAGE_KEYS: Record<MultiPlatformPlatform, string> = {
    web: 'multiPlatformConversion.platform.web',
    mp: 'multiPlatformConversion.platform.mp',
    native: 'multiPlatformConversion.platform.native',
    backend: 'multiPlatformConversion.platform.backend',
};

const PLATFORM_DESCRIPTION_KEYS: Record<MultiPlatformPlatform, string> = {
    web: 'multiPlatformConversion.platformDescription.web',
    mp: 'multiPlatformConversion.platformDescription.mp',
    native: 'multiPlatformConversion.platformDescription.native',
    backend: 'multiPlatformConversion.platformDescription.backend',
};

const LAYOUT_MESSAGE_KEYS: Record<MultiPlatformLayout, string> = {
    directory: 'multiPlatformConversion.layout.directory',
    flat: 'multiPlatformConversion.layout.flat',
};

const LAYOUT_DESCRIPTION_KEYS: Record<MultiPlatformLayout, string> = {
    directory: 'multiPlatformConversion.layoutDescription.directory',
    flat: 'multiPlatformConversion.layoutDescription.flat',
};

const ERROR_MESSAGE_KEYS: Record<MultiPlatformConversionErrorCode, string> = {
    'invalid-target': 'multiPlatformConversion.error.invalidTarget',
    'missing-platform': 'multiPlatformConversion.error.missingPlatform',
    'unsupported-module': 'multiPlatformConversion.error.unsupportedModule',
    'target-exists': 'multiPlatformConversion.error.targetExists',
    'source-changed': 'multiPlatformConversion.error.sourceChanged',
    'undo-conflict': 'multiPlatformConversion.error.undoConflict',
};

const DEFAULT_PLATFORMS: readonly MultiPlatformPlatform[] = [
    'web',
    'mp',
    'backend',
];

interface PlatformQuickPickItem extends vscode.QuickPickItem {
    platform: MultiPlatformPlatform;
}

interface LayoutQuickPickItem extends vscode.QuickPickItem {
    layout: MultiPlatformLayout;
}

function toDisplayPath(filePath: string): string {
    const workspaceRoot = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
    return workspaceRoot ? path.relative(workspaceRoot, filePath) : filePath;
}

async function collectConversionOptions(): Promise<
    MultiPlatformConversionOptions | undefined
> {
    const platformItems: PlatformQuickPickItem[] = MULTI_PLATFORM_ORDER.map(
        (platform) => ({
            label: t(PLATFORM_MESSAGE_KEYS[platform]),
            description: t(PLATFORM_DESCRIPTION_KEYS[platform]),
            picked: DEFAULT_PLATFORMS.includes(platform),
            platform,
        })
    );
    const selectedPlatforms = await vscode.window.showQuickPick(
        platformItems,
        {
            canPickMany: true,
            title: t('multiPlatformConversion.platformTitle'),
            placeHolder: t('multiPlatformConversion.platformPlaceholder'),
            ignoreFocusOut: true,
        }
    );
    if (!selectedPlatforms) {
        return undefined;
    }
    if (!selectedPlatforms.length) {
        void vscode.window.showWarningMessage(
            t('multiPlatformConversion.error.missingPlatform')
        );
        return undefined;
    }

    const layoutItems: LayoutQuickPickItem[] = (
        ['directory', 'flat'] as const
    ).map((layout) => ({
        label: t(LAYOUT_MESSAGE_KEYS[layout]),
        description: t(LAYOUT_DESCRIPTION_KEYS[layout]),
        layout,
    }));
    const selectedLayout = await vscode.window.showQuickPick(layoutItems, {
        title: t('multiPlatformConversion.layoutTitle'),
        placeHolder: t('multiPlatformConversion.layoutPlaceholder'),
        ignoreFocusOut: true,
    });
    if (!selectedLayout) {
        return undefined;
    }
    return {
        platforms: selectedPlatforms.map((item) => item.platform),
        layout: selectedLayout.layout,
    };
}

function applyConversion(
    plan: MultiPlatformConversionPlan
): MultiPlatformConversionResult | undefined {
    try {
        return applyMultiPlatformConversion(plan);
    } catch (error) {
        handleConversionError(error);
        return undefined;
    }
}

function handleConversionError(error: unknown): undefined {
    if (error instanceof MultiPlatformConversionError) {
        const message = t(ERROR_MESSAGE_KEYS[error.code], {
            message: error.message,
        });
        if (
            error.code === 'target-exists' ||
            error.code === 'source-changed' ||
            error.code === 'undo-conflict'
        ) {
            void vscode.window.showWarningMessage(message);
        } else {
            void vscode.window.showErrorMessage(message);
        }
        return undefined;
    }
    void vscode.window.showErrorMessage(
        t('multiPlatformConversion.error.unknown')
    );
    return undefined;
}

function createConfirmationMessage(plan: MultiPlatformConversionPlan): string {
    const generatedPaths = plan.operations
        .filter((operation) => (
            operation.kind === 'create' || operation.kind === 'replace'
        ))
        .map((operation) => `- ${toDisplayPath(operation.path)}`);
    const deletedPaths = plan.operations
        .filter((operation) => operation.kind === 'delete')
        .map((operation) => `- ${toDisplayPath(operation.path)}`);
    let message = t('multiPlatformConversion.confirm', {
        layout: t(LAYOUT_MESSAGE_KEYS[plan.layout]),
        count: String(generatedPaths.length),
        files: generatedPaths.join('\n'),
    });
    if (deletedPaths.length) {
        message += `\n${t('multiPlatformConversion.confirmDeleted', {
            files: deletedPaths.join('\n'),
        })}`;
    }
    return message;
}

async function executeConvertToMultiPlatform(
    uri?: vscode.Uri
): Promise<MultiPlatformConversionResult | undefined> {
    if (!uri?.fsPath) {
        void vscode.window.showErrorMessage(
            t('multiPlatformConversion.error.missingTarget')
        );
        return undefined;
    }
    const target = resolveMultiPlatformConversionTarget(uri.fsPath);
    if (!target) {
        void vscode.window.showWarningMessage(
            t('multiPlatformConversion.error.invalidTarget')
        );
        return undefined;
    }

    const options = await collectConversionOptions();
    if (!options) {
        return undefined;
    }

    let plan: MultiPlatformConversionPlan;
    try {
        plan = createMultiPlatformConversionPlan(target.sourcePath, options);
    } catch (error) {
        return handleConversionError(error);
    }

    const confirmButton = t('multiPlatformConversion.confirmButton');
    const confirmed = await vscode.window.showWarningMessage(
        createConfirmationMessage(plan),
        { modal: true },
        confirmButton
    );
    if (confirmed !== confirmButton) {
        return undefined;
    }

    const result = applyConversion(plan);
    if (!result) {
        return undefined;
    }

    if (result.barrelPath) {
        const document = await vscode.workspace.openTextDocument(
            result.barrelPath
        );
        await vscode.window.showTextDocument(document, { preview: false });
    }

    const undoButton = t('multiPlatformConversion.undoButton');
    const generatedFiles = [...result.createdPaths, ...result.replacedPaths]
        .map((filePath) => `- ${toDisplayPath(filePath)}`)
        .join('\n');
    const selection = await vscode.window.showInformationMessage(
        t('multiPlatformConversion.success', {
            count: String(result.createdPaths.length + result.replacedPaths.length),
            files: generatedFiles,
        }),
        undoButton
    );
    if (selection === undoButton) {
        try {
            revertMultiPlatformConversion(result.undo);
            void vscode.window.showInformationMessage(
                t('multiPlatformConversion.undone')
            );
        } catch (error) {
            handleConversionError(error);
        }
    }
    return result;
}

function registerConvertToMultiPlatformCommand(
    context: vscode.ExtensionContext
): void {
    context.subscriptions.push(
        vscode.commands.registerCommand(
            CONVERT_TO_MULTI_PLATFORM_COMMAND,
            executeConvertToMultiPlatform
        )
    );
}

export {
    CONVERT_TO_MULTI_PLATFORM_COMMAND,
    executeConvertToMultiPlatform,
    registerConvertToMultiPlatformCommand,
};

import * as vscode from 'vscode';
import { t } from '../i18n';
import {
    OakComponentCreationError,
    PLATFORM_ORDER,
    createOakComponent,
    discoverOakEntityCandidates,
    normalizeOakComponentName,
    resolveOakComponentCreationTarget,
} from '../oak/component-creation';
import type {
    OakComponentCreationContext,
    OakComponentCreationRequest,
    OakComponentCreationResult,
    OakComponentPlatform,
    OakEntityCandidate,
} from '../oak/component-creation';

interface EntityQuickPickItem extends vscode.QuickPickItem {
    candidate: OakEntityCandidate;
}

interface ComponentTypeQuickPickItem extends vscode.QuickPickItem {
    isList: boolean;
}

interface PlatformQuickPickItem extends vscode.QuickPickItem {
    platform: OakComponentPlatform;
}

const PLATFORM_MESSAGE_KEYS: Record<OakComponentPlatform, string> = {
    webPc: 'componentCreation.platform.webPc',
    miniProgram: 'componentCreation.platform.miniProgram',
    native: 'componentCreation.platform.native',
    desktop: 'componentCreation.platform.desktop',
};

function getCreationErrorMessage(error: OakComponentCreationError): string {
    const keyByCode: Record<OakComponentCreationError['code'], string> = {
        'invalid-target': 'componentCreation.error.invalidTarget',
        'invalid-component-path': 'componentCreation.error.invalidPath',
        'invalid-entity': 'componentCreation.error.invalidEntity',
        'missing-platform': 'componentCreation.error.missingPlatform',
        'target-exists': 'componentCreation.error.targetExists',
    };
    return t(keyByCode[error.code], { message: error.message });
}

function isCreationRequest(value: unknown): value is OakComponentCreationRequest {
    if (!value || typeof value !== 'object') {
        return false;
    }
    const request = value as Record<string, unknown>;
    const commonFieldsAreValid = (
        typeof request.componentPath === 'string'
        && Array.isArray(request.platforms)
        && request.platforms.every((platform) => (
            typeof platform === 'string'
            && PLATFORM_ORDER.includes(platform as OakComponentPlatform)
        ))
    );
    if (!commonFieldsAreValid) {
        return false;
    }
    if (request.entityName === undefined) {
        return !Object.prototype.hasOwnProperty.call(request, 'isList');
    }
    return typeof request.entityName === 'string' && typeof request.isList === 'boolean';
}

function isExplorerResourceSelection(value: unknown): value is vscode.Uri[] {
    return Array.isArray(value) && value.every((item) => (
        typeof item === 'object'
        && item !== null
        && typeof (item as vscode.Uri).fsPath === 'string'
        && typeof (item as vscode.Uri).scheme === 'string'
    ));
}

function createEntityQuickPickItems(
    candidates: OakEntityCandidate[]
): EntityQuickPickItem[] {
    return candidates.map((candidate) => ({
        label: candidate.virtual
            ? t('componentCreation.virtualEntity')
            : String(candidate.entityName),
        description: candidate.virtual
            ? t('componentCreation.virtualEntityDescription')
            : candidate.packageName,
        detail: candidate.sourcePath,
        candidate,
    }));
}

async function collectOakComponentCreationRequest(
    context: OakComponentCreationContext
): Promise<OakComponentCreationRequest | undefined> {
    const componentPath = await vscode.window.showInputBox({
        ignoreFocusOut: true,
        placeHolder: 'mobile/upsert',
        prompt: t('componentCreation.namePrompt'),
        title: t('componentCreation.nameTitle'),
        validateInput(value) {
            try {
                normalizeOakComponentName(value);
                return undefined;
            } catch (_error) {
                return t('componentCreation.error.invalidPath', { message: '' });
            }
        },
    });
    if (!componentPath) {
        return undefined;
    }

    const entity = await vscode.window.showQuickPick(
        createEntityQuickPickItems(discoverOakEntityCandidates(context)),
        {
            ignoreFocusOut: true,
            matchOnDescription: true,
            matchOnDetail: true,
            placeHolder: t('componentCreation.entityPrompt'),
            title: t('componentCreation.entityTitle'),
        }
    );
    if (!entity) {
        return undefined;
    }

    let isList: boolean | undefined;
    if (!entity.candidate.virtual) {
        const componentType = await vscode.window.showQuickPick<ComponentTypeQuickPickItem>([
            {
                label: t('componentCreation.single'),
                description: t('componentCreation.singleDescription'),
                isList: false,
            },
            {
                label: t('componentCreation.list'),
                description: t('componentCreation.listDescription'),
                isList: true,
            },
        ], {
            ignoreFocusOut: true,
            placeHolder: t('componentCreation.typePrompt'),
            title: t('componentCreation.typeTitle'),
        });
        if (!componentType) {
            return undefined;
        }
        isList = componentType.isList;
    }

    const platformItems = PLATFORM_ORDER.map<PlatformQuickPickItem>((platform) => ({
        label: t(PLATFORM_MESSAGE_KEYS[platform]),
        picked: platform === 'webPc',
        platform,
    }));
    const platforms = await vscode.window.showQuickPick(platformItems, {
        canPickMany: true,
        ignoreFocusOut: true,
        placeHolder: t('componentCreation.platformPrompt'),
        title: t('componentCreation.platformTitle'),
    });
    if (!platforms || !platforms.length) {
        if (platforms) {
            void vscode.window.showWarningMessage(
                t('componentCreation.error.missingPlatform', { message: '' })
            );
        }
        return undefined;
    }
    const selectedPlatforms = platforms.map((item) => item.platform);
    return entity.candidate.entityName === undefined
        ? { componentPath, platforms: selectedPlatforms }
        : {
            componentPath,
            entityName: entity.candidate.entityName,
            isList: isList === true,
            platforms: selectedPlatforms,
        };
}

function assertKnownEntity(
    context: OakComponentCreationContext,
    entityName: string | undefined
): void {
    if (entityName === undefined) {
        return;
    }
    const known = discoverOakEntityCandidates(context).some((candidate) => (
        candidate.entityName === entityName
    ));
    if (!known) {
        throw new OakComponentCreationError(
            'invalid-entity',
            `Unknown entity: ${entityName}`
        );
    }
}

async function executeCreateOakComponent(
    uri: vscode.Uri | undefined,
    providedRequest?: unknown
): Promise<OakComponentCreationResult | undefined> {
    if (!uri?.fsPath) {
        void vscode.window.showErrorMessage(t('componentCreation.error.missingTarget'));
        return undefined;
    }
    const context = resolveOakComponentCreationTarget(uri.fsPath);
    if (!context) {
        void vscode.window.showWarningMessage(
            t('componentCreation.error.invalidTarget', { message: '' })
        );
        return undefined;
    }
    try {
        const shouldCollectRequest = providedRequest === undefined
            || isExplorerResourceSelection(providedRequest);
        const request = shouldCollectRequest
            ? await collectOakComponentCreationRequest(context)
            : isCreationRequest(providedRequest)
                ? providedRequest
                : undefined;
        if (!request) {
            if (!shouldCollectRequest) {
                throw new OakComponentCreationError(
                    'invalid-component-path',
                    'The component creation request is invalid.'
                );
            }
            return undefined;
        }
        assertKnownEntity(context, request.entityName);
        const result = createOakComponent(context, request);
        void vscode.window.showInformationMessage(t('componentCreation.success', {
            name: result.componentName,
            path: result.componentPath,
        }));
        return result;
    } catch (error) {
        if (error instanceof OakComponentCreationError) {
            const message = getCreationErrorMessage(error);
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

function registerCreateOakComponentCommand(context: vscode.ExtensionContext): void {
    context.subscriptions.push(vscode.commands.registerCommand(
        'oak-assistant.createOakComponent',
        executeCreateOakComponent
    ));
}

export {
    collectOakComponentCreationRequest,
    createEntityQuickPickItems,
    executeCreateOakComponent,
    isExplorerResourceSelection,
    registerCreateOakComponentCommand,
};

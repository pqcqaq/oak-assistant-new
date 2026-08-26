import * as fs from 'node:fs';
import * as path from 'node:path';
import {
    ALIPAY_METADATA_PATH,
    DEFAULT_METADATA_PATH,
} from './constants';
import {
    getDefaultMetadataPathsFromDirectory,
} from './paths';
import { getMiniProgramTemplateProvider } from './mini-program-provider';
import type * as vscodeTypes from 'vscode';
import type {
    FileSystemLike,
    VscodeApi,
    VscodeTextDocumentLike,
} from '../types';

function getWorkspaceFolder(
    vscode: VscodeApi,
    document: VscodeTextDocumentLike
): vscodeTypes.WorkspaceFolder | undefined {
    return vscode.workspace.getWorkspaceFolder(document.uri as vscodeTypes.Uri) ||
        vscode.workspace.workspaceFolders?.[0];
}

function getConfiguredMetadataPaths(
    vscode: VscodeApi,
    folder: vscodeTypes.WorkspaceFolder | undefined
): string[] {
    if (!folder?.uri?.fsPath) {
        return [];
    }

    const config = vscode.workspace.getConfiguration('oak-assistant', folder?.uri);
    const value = config.get('metadataPath', DEFAULT_METADATA_PATH);
    const values = Array.isArray(value) ? value : [value];
    if (String(value) === DEFAULT_METADATA_PATH || values.includes(DEFAULT_METADATA_PATH)) {
        values.push(ALIPAY_METADATA_PATH);
    }
    return values
        .map((entry) => String(entry || '').trim())
        .filter(Boolean)
        .map((entry) => path.isAbsolute(entry)
            ? entry
            : path.join(folder.uri.fsPath, entry));
}

function findNearestDefaultMetadataPath(
    filePath: string,
    workspaceFolder: vscodeTypes.WorkspaceFolder | undefined,
    fileSystem: FileSystemLike = fs
): string | undefined {
    const workspaceRoot = workspaceFolder?.uri?.fsPath
        ? path.resolve(workspaceFolder.uri.fsPath)
        : undefined;
    let currentDirectory = path.dirname(path.resolve(filePath));

    while (true) {
        const metadataPath = getDefaultMetadataPathsFromDirectory(
            currentDirectory,
            getMiniProgramTemplateProvider(filePath)
        )
            .find((candidate) => fileSystem.existsSync(candidate));
        if (metadataPath) return metadataPath;

        if (workspaceRoot && currentDirectory === workspaceRoot) {
            break;
        }

        const parentDirectory = path.dirname(currentDirectory);
        if (parentDirectory === currentDirectory) {
            break;
        }

        currentDirectory = parentDirectory;
    }

    return undefined;
}

export {
    findNearestDefaultMetadataPath,
    getConfiguredMetadataPaths,
    getWorkspaceFolder,
};

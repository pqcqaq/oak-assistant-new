import * as fs from 'node:fs';
import * as path from 'node:path';
import {
    DEFAULT_METADATA_PATH,
} from './constants';
import {
    getDefaultMetadataPathFromDirectory,
} from './paths';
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

    const config = vscode.workspace.getConfiguration('oak.wechatMpXml', folder?.uri);
    const value = config.get('metadataPath', DEFAULT_METADATA_PATH);
    const values = Array.isArray(value) ? value : [value];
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
        const metadataPath = getDefaultMetadataPathFromDirectory(currentDirectory);
        if (fileSystem.existsSync(metadataPath)) {
            return metadataPath;
        }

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

'use strict';

const fs = require('fs');
const path = require('path');
const {
    DEFAULT_METADATA_PATH,
} = require('./constants');
const {
    getDefaultMetadataPathFromDirectory,
} = require('./paths');

function getWorkspaceFolder(vscode, document) {
    return vscode.workspace.getWorkspaceFolder(document.uri) ||
        vscode.workspace.workspaceFolders?.[0];
}

function getConfiguredMetadataPaths(vscode, folder) {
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

function findNearestDefaultMetadataPath(filePath, workspaceFolder, fileSystem = fs) {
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

module.exports = {
    findNearestDefaultMetadataPath,
    getConfiguredMetadataPaths,
    getWorkspaceFolder,
};

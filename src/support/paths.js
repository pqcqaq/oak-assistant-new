'use strict';

const path = require('path');
const {
    DEFAULT_METADATA_PATH,
    TEMPLATE_LANGUAGES,
} = require('./constants');

function normalizePath(filePath) {
    return String(filePath || '').replace(/\\/g, '/');
}

function normalizePathKey(filePath) {
    const normalizedPath = normalizePath(filePath);
    return /^[A-Za-z]:\//u.test(normalizedPath)
        ? normalizedPath.toLowerCase()
        : normalizedPath;
}

function isMpTemplateDocument(document) {
    if (
        !document ||
        document.uri?.scheme !== 'file' ||
        !TEMPLATE_LANGUAGES.includes(document.languageId)
    ) {
        return false;
    }

    const normalizedPath = normalizePath(document.uri.fsPath);
    return /\/src\/(?:pages|components)\/.+\/index\.(?:xml|wxml)$/.test(normalizedPath) ||
        /\/src\/.+\.wxml$/.test(normalizedPath);
}

function getDefaultMetadataPathFromDirectory(directoryPath) {
    return path.join(directoryPath, DEFAULT_METADATA_PATH);
}

function resolveSiblingOakComponentPath(templatePath) {
    const parsed = path.parse(templatePath);
    const directory = parsed.dir;
    const candidates = [
        path.join(directory, 'index.ts'),
        path.join(directory, 'index.tsx'),
        path.join(directory, 'index.js'),
        path.join(directory, 'index.jsx'),
    ];
    return candidates;
}

module.exports = {
    getDefaultMetadataPathFromDirectory,
    isMpTemplateDocument,
    normalizePath,
    normalizePathKey,
    resolveSiblingOakComponentPath,
};

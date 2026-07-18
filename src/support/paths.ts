import * as path from 'node:path';
import {
    DEFAULT_METADATA_PATH,
    TEMPLATE_LANGUAGES,
} from './constants';
import type { VscodeTextDocumentLike } from '../types';

function normalizePath(filePath: string | undefined): string {
    return String(filePath || '').replace(/\\/g, '/');
}

function normalizePathKey(filePath: string | undefined): string {
    const normalizedPath = normalizePath(filePath);
    return /^[A-Za-z]:\//u.test(normalizedPath)
        ? normalizedPath.toLowerCase()
        : normalizedPath;
}

function isMpTemplateDocument(document: VscodeTextDocumentLike | undefined): boolean {
    if (
        !document ||
        document.uri?.scheme !== 'file' ||
        !document.languageId ||
        !TEMPLATE_LANGUAGES.includes(document.languageId)
    ) {
        return false;
    }

    const normalizedPath = normalizePath(document.uri.fsPath);
    return /\/src\/(?:pages|components)\/.+\/index\.(?:xml|wxml)$/.test(normalizedPath) ||
        /\/src\/.+\.wxml$/.test(normalizedPath);
}

function getDefaultMetadataPathFromDirectory(directoryPath: string): string {
    return path.join(directoryPath, DEFAULT_METADATA_PATH);
}

function resolveSiblingOakComponentPath(templatePath: string): string[] {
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

export {
    getDefaultMetadataPathFromDirectory,
    isMpTemplateDocument,
    normalizePath,
    normalizePathKey,
    resolveSiblingOakComponentPath,
};

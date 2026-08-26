import * as path from 'node:path';
import {
    DEFAULT_METADATA_PATH,
    TEMPLATE_LANGUAGES,
} from './constants';
import type { VscodeTextDocumentLike } from '../types';
import {
    getMiniProgramEditorMetadata,
    getMiniProgramTemplateFileProviders,
    getMiniProgramTemplateProvider,
    getMiniProgramSourceFileNames,
    isMiniProgramTemplateFileName,
} from './mini-program-provider';
import type { MiniProgramTemplateProvider } from './mini-program-provider';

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
    if (!/\/src\//u.test(normalizedPath) || !isMiniProgramTemplateFileName(normalizedPath)) {
        return false;
    }
    const isConventionalEntry = /\/src\/(?:pages|components)\/.+\/index[^/]*$/u
        .test(normalizedPath);
    return isConventionalEntry ||
        getMiniProgramTemplateFileProviders(normalizedPath, 'package').length === 1;
}

function getDefaultMetadataPathFromDirectory(directoryPath: string): string {
    return path.join(directoryPath, DEFAULT_METADATA_PATH);
}

function getDefaultMetadataPathsFromDirectory(
    directoryPath: string,
    provider?: MiniProgramTemplateProvider
): string[] {
    const metadata = getMiniProgramEditorMetadata(provider || 'wechat');
    const preferred = path.join(
        directoryPath,
        'node_modules',
        '.cache',
        metadata.cacheDirectory,
        metadata.metadataFile
    );
    return [preferred];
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

function resolveSiblingOakComponentPathForProvider(
    templatePath: string,
    provider: MiniProgramTemplateProvider
): string[] {
    const parsed = path.parse(templatePath);
    const directory = parsed.dir;
    return getMiniProgramSourceFileNames(provider, 'script', 'index')
        .map((fileName) => path.join(directory, fileName));
}

export {
    getDefaultMetadataPathFromDirectory,
    getDefaultMetadataPathsFromDirectory,
    isMpTemplateDocument,
    normalizePath,
    normalizePathKey,
    resolveSiblingOakComponentPath,
    resolveSiblingOakComponentPathForProvider,
};

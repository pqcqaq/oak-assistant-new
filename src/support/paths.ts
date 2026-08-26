import * as path from 'node:path';
import {
    ALIPAY_METADATA_PATH,
    DEFAULT_METADATA_PATH,
    TEMPLATE_LANGUAGES,
} from './constants';
import type { VscodeTextDocumentLike } from '../types';
import {
    getMiniProgramTemplateProvider,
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
    return /\/src\/(?:pages|components)\/.+\/index(?:\.(?:wechat|ali))?\.(?:xml|wxml|axml)$/.test(normalizedPath) ||
        /\/src\/.+\.(?:wxml|axml|ali\.xml|wechat\.xml)$/.test(normalizedPath);
}

function getDefaultMetadataPathFromDirectory(directoryPath: string): string {
    return path.join(directoryPath, DEFAULT_METADATA_PATH);
}

function getDefaultMetadataPathsFromDirectory(
    directoryPath: string,
    provider?: MiniProgramTemplateProvider
): string[] {
    return provider === 'alipay'
        ? [
            path.join(directoryPath, ALIPAY_METADATA_PATH),
            path.join(directoryPath, DEFAULT_METADATA_PATH),
        ]
        : [
            path.join(directoryPath, DEFAULT_METADATA_PATH),
            path.join(directoryPath, ALIPAY_METADATA_PATH),
        ];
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
    const marker = provider === 'alipay' ? 'ali' : 'wechat';
    const scriptExtensions = [
        '.ts', '.tsx', '.js', '.jsx', '.mts', '.mjs', '.cts', '.cjs',
    ];
    return scriptExtensions.flatMap((extension) => [
        path.join(directory, `index.${marker}${extension}`),
        path.join(directory, `index.mp${extension}`),
        path.join(directory, `index${extension}`),
    ]);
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

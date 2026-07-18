import * as fs from 'node:fs';
import * as path from 'node:path';
import {
    GenMapping,
    maybeAddSegment,
    setSourceContent,
    toEncodedMap,
} from '@jridgewell/gen-mapping';
import type { DebugArtifactInput, FileSystemLike, VirtualTemplate } from '../types';

interface OffsetPosition {
    column: number;
    line: number;
    offset: number;
}

interface DebugArtifactPaths {
    debugRoot: string;
    mapFilePath: string;
    outputFilePath: string;
    projectRootPath: string;
}

interface ResolveDebugArtifactPathsOptions {
    projectRootPath: string;
    templateFileName: string;
    virtualFileName: string;
}

interface WriteDebugArtifactsOptions {
    fileSystem?: FileSystemLike;
    projectRootPath?: string;
    source: string;
    templateFileName: string;
    virtual: VirtualTemplate;
    workspaceRootPath?: string;
}

const DEBUG_CACHE_PATH = path.join('node_modules', '.cache', 'oak-mp-debug');

function isPathInside(parentPath: string, childPath: string): boolean {
    const relativePath = path.relative(parentPath, childPath);
    return relativePath === '' || (
        relativePath !== '..' &&
        !relativePath.startsWith(`..${path.sep}`) &&
        !path.isAbsolute(relativePath)
    );
}

function findNearestProjectRoot(
    filePath: string,
    workspaceRoot?: string,
    fileSystem: FileSystemLike = fs
): string {
    const resolvedWorkspaceRoot = workspaceRoot
        ? path.resolve(workspaceRoot)
        : undefined;
    let currentDirectory = path.dirname(path.resolve(filePath));
    while (true) {
        if (fileSystem.existsSync(path.join(currentDirectory, 'package.json'))) {
            return currentDirectory;
        }
        if (
            resolvedWorkspaceRoot &&
            currentDirectory === resolvedWorkspaceRoot
        ) {
            return resolvedWorkspaceRoot;
        }
        const parentDirectory = path.dirname(currentDirectory);
        if (
            parentDirectory === currentDirectory ||
            (resolvedWorkspaceRoot &&
                !isPathInside(resolvedWorkspaceRoot, parentDirectory))
        ) {
            break;
        }
        currentDirectory = parentDirectory;
    }
    return resolvedWorkspaceRoot || path.dirname(path.resolve(filePath));
}

function createOffsetLocator(source: string): (offset: number) => OffsetPosition {
    const lineStarts = [0];
    for (let index = 0; index < source.length; index += 1) {
        if (source.charCodeAt(index) === 10) {
            lineStarts.push(index + 1);
        }
    }
    return (offset: number): OffsetPosition => {
        const safeOffset = Math.max(0, Math.min(Number(offset) || 0, source.length));
        let low = 0;
        let high = lineStarts.length - 1;
        while (low < high) {
            const middle = Math.ceil((low + high) / 2);
            if (lineStarts[middle] <= safeOffset) {
                low = middle;
            } else {
                high = middle - 1;
            }
        }
        return {
            column: safeOffset - lineStarts[low],
            line: low,
            offset: safeOffset,
        };
    };
}

function offsetToPosition(source: string, offset: number): OffsetPosition {
    return createOffsetLocator(source)(offset);
}

function createDebugSourceMap({
    mapFilePath,
    outputFilePath,
    source,
    templateFileName,
    virtual,
}: DebugArtifactInput) {
    const outputDirectory = path.dirname(mapFilePath);
    const sourceName = path.relative(
        outputDirectory,
        templateFileName
    ).replace(/\\/gu, '/');
    const generator = new GenMapping({
        file: path.basename(outputFilePath),
    });
    setSourceContent(generator, sourceName, source);
    const locateGenerated = createOffsetLocator(virtual.code);
    const locateSource = createOffsetLocator(source);
    const readableMappings = virtual.sourceMap.mappings.map((mapping) => {
        const generated = locateGenerated(mapping.generatedStart);
        const original = locateSource(mapping.sourceStart);
        const generatedLength = Math.max(mapping.generatedLength, 0);
        for (let delta = 0; delta <= generatedLength; delta += 1) {
            const sourceDelta = generatedLength > 0
                ? Math.min(
                    Math.round(
                        (delta / generatedLength) * mapping.sourceLength
                    ),
                    mapping.sourceLength
                )
                : 0;
            const generatedPosition = locateGenerated(
                mapping.generatedStart + delta
            );
            const sourcePosition = locateSource(
                mapping.sourceStart + sourceDelta
            );
            maybeAddSegment(
                generator,
                generatedPosition.line,
                generatedPosition.column,
                sourceName,
                sourcePosition.line,
                sourcePosition.column
            );
        }
        return {
            generated: {
                ...generated,
                length: mapping.generatedLength,
            },
            kind: mapping.kind,
            source: {
                ...original,
                length: mapping.sourceLength,
            },
        };
    });
    return {
        ...toEncodedMap(generator),
        x_oakMappings: readableMappings,
        x_oakTemplateFile: path.resolve(templateFileName),
        x_oakVirtualFile: virtual.fileName,
    };
}

function resolveDebugArtifactPaths({
    projectRootPath,
    templateFileName,
    virtualFileName,
}: ResolveDebugArtifactPathsOptions): DebugArtifactPaths {
    const resolvedProjectRoot = path.resolve(projectRootPath);
    const resolvedTemplate = path.resolve(templateFileName);
    const relativeTemplate = isPathInside(resolvedProjectRoot, resolvedTemplate)
        ? path.relative(resolvedProjectRoot, resolvedTemplate)
        : path.join('_external', path.basename(resolvedTemplate));
    const relativeDirectory = path.dirname(relativeTemplate);
    const debugRoot = path.join(resolvedProjectRoot, DEBUG_CACHE_PATH);
    const outputFilePath = path.join(
        debugRoot,
        relativeDirectory,
        path.basename(virtualFileName)
    );
    return {
        debugRoot,
        mapFilePath: `${outputFilePath}.map`,
        outputFilePath,
        projectRootPath: resolvedProjectRoot,
    };
}

function writeDebugArtifacts({
    fileSystem = fs,
    projectRootPath,
    source,
    templateFileName,
    virtual,
    workspaceRootPath,
}: WriteDebugArtifactsOptions): DebugArtifactPaths {
    const resolvedProjectRoot = projectRootPath || findNearestProjectRoot(
        templateFileName,
        workspaceRootPath,
        fileSystem
    );
    const paths = resolveDebugArtifactPaths({
        projectRootPath: resolvedProjectRoot,
        templateFileName,
        virtualFileName: virtual.fileName,
    });
    const mkdirSync = fileSystem.mkdirSync;
    const writeFileSync = fileSystem.writeFileSync;
    if (!mkdirSync || !writeFileSync) {
        throw new Error('Debug artifact output requires writable file-system methods.');
    }
    mkdirSync(path.dirname(paths.outputFilePath), {
        recursive: true,
    });
    const sourceMap = createDebugSourceMap({
        mapFilePath: paths.mapFilePath,
        outputFilePath: paths.outputFilePath,
        source,
        templateFileName,
        virtual,
    });
    writeFileSync(paths.outputFilePath, virtual.code, 'utf8');
    writeFileSync(
        paths.mapFilePath,
        `${JSON.stringify(sourceMap, null, 2)}\n`,
        'utf8'
    );
    return paths;
}

export {
    DEBUG_CACHE_PATH,
    DebugArtifactPaths,
    createDebugSourceMap,
    createOffsetLocator,
    findNearestProjectRoot,
    offsetToPosition,
    resolveDebugArtifactPaths,
    writeDebugArtifacts,
};

import * as fs from 'node:fs';
import * as path from 'node:path';
import * as ts from 'typescript';
import { requireMiniProgramShared } from '../support/shared';
import type {
    FileSystemLike,
    LessAnalysis,
    LessStoreOptions,
} from '../types';

const lessClasses = requireMiniProgramShared('less-classes');

const PATH_CONFIG_NAMES = [
    'tsconfig.paths.json',
    'tsconfig.build.paths.json',
    'tsconfig.es.paths.json',
    'tsconfig/paths.json',
    'tsconfig/paths.build.json',
    'tsconfig/paths.es.json',
    'tsconfig.lib.paths.json',
    'tsconfig/paths.lib.json',
    'tsconfig.json',
    'tsconfig.es.json',
    'tsconfig.lib.json',
];

function isRecord(value: unknown): value is Record<string, unknown> {
    return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function readStructuredFile(
    filePath: string,
    fileSystem: FileSystemLike
): Record<string, unknown> | undefined {
    if (!fileSystem.readFileSync || !fileSystem.existsSync(filePath)) {
        return undefined;
    }
    try {
        const source = fileSystem.readFileSync(filePath, 'utf8');
        const parsed = ts.parseConfigFileTextToJson(filePath, source).config as unknown;
        return isRecord(parsed) ? parsed : undefined;
    } catch (_error) {
        return undefined;
    }
}

function findNearestPackageRoot(
    filePath: string,
    fileSystem: FileSystemLike
): string | undefined {
    let directory = path.dirname(path.resolve(filePath));
    while (true) {
        if (fileSystem.existsSync(path.join(directory, 'package.json'))) {
            return directory;
        }
        const parent = path.dirname(directory);
        if (parent === directory) {
            return undefined;
        }
        directory = parent;
    }
}

function getPathAliasTarget(
    configPath: string,
    compilerOptions: Record<string, unknown>,
    aliasPattern: string,
    targets: unknown,
    fileSystem: FileSystemLike
): { alias: string; target: string } | undefined {
    if (!aliasPattern.startsWith('@') || !Array.isArray(targets)) {
        return undefined;
    }
    const targetPattern = targets.find((target): target is string => (
        typeof target === 'string' && target.length > 0
    ));
    if (!targetPattern) {
        return undefined;
    }
    const wildcard = aliasPattern.endsWith('/*');
    if (wildcard !== targetPattern.endsWith('/*')) {
        return undefined;
    }
    const alias = wildcard ? aliasPattern.slice(0, -2) : aliasPattern;
    const targetWithoutWildcard = wildcard
        ? targetPattern.slice(0, -2)
        : targetPattern;
    const baseUrl = typeof compilerOptions.baseUrl === 'string'
        ? compilerOptions.baseUrl
        : '.';
    const target = path.resolve(
        path.dirname(configPath),
        baseUrl,
        targetWithoutWildcard
    );
    return fileSystem.existsSync(target)
        ? { alias, target }
        : undefined;
}

function collectTsConfigAliases(
    projectRoot: string,
    fileSystem: FileSystemLike
): Record<string, string> {
    const aliases: Record<string, string> = {};
    PATH_CONFIG_NAMES.forEach((relativePath) => {
        const configPath = path.join(projectRoot, relativePath);
        const config = readStructuredFile(configPath, fileSystem);
        const compilerOptions = config && isRecord(config.compilerOptions)
            ? config.compilerOptions
            : undefined;
        const paths = compilerOptions && isRecord(compilerOptions.paths)
            ? compilerOptions.paths
            : undefined;
        if (!compilerOptions || !paths) {
            return;
        }
        Object.entries(paths)
            .sort(([left], [right]) => (
                Number(right.endsWith('/*')) - Number(left.endsWith('/*'))
            ))
            .forEach(([aliasPattern, targets]) => {
                const entry = getPathAliasTarget(
                    configPath,
                    compilerOptions,
                    aliasPattern,
                    targets,
                    fileSystem
                );
                if (entry && !aliases[entry.alias]) {
                    aliases[entry.alias] = entry.target;
                }
            });
    });
    return aliases;
}

function readPackageNames(
    projectRoot: string,
    fileSystem: FileSystemLike
): string[] {
    const packageJson = readStructuredFile(
        path.join(projectRoot, 'package.json'),
        fileSystem
    );
    if (!packageJson) {
        return [];
    }
    const names = new Set<string>();
    if (typeof packageJson.name === 'string') {
        names.add(packageJson.name);
    }
    ['dependencies', 'devDependencies', 'peerDependencies'].forEach((field) => {
        const dependencies = packageJson[field];
        if (!isRecord(dependencies)) {
            return;
        }
        Object.keys(dependencies).forEach((name) => names.add(name));
    });
    return Array.from(names);
}

function findPackageDirectory(
    packageName: string,
    projectRoot: string,
    filePath: string,
    fileSystem: FileSystemLike
): string | undefined {
    const projectPackage = readStructuredFile(
        path.join(projectRoot, 'package.json'),
        fileSystem
    );
    if (projectPackage?.name === packageName) {
        return projectRoot;
    }
    return lessClasses.getNodeModulesSearchPaths(filePath, fileSystem)
        .map((nodeModulesPath) => path.join(
            nodeModulesPath,
            ...packageName.split('/')
        ))
        .find((directory) => fileSystem.existsSync(
            path.join(directory, 'package.json')
        ));
}

function findPackageSourceDirectory(
    packageDirectory: string,
    fileSystem: FileSystemLike
): string {
    return ['src', 'es', 'lib']
        .map((directory) => path.join(packageDirectory, directory))
        .find((directory) => fileSystem.existsSync(directory)) || packageDirectory;
}

function createOakLessAliases(
    filePath: string,
    fileSystem: FileSystemLike = fs
): Record<string, string> {
    const projectRoot = findNearestPackageRoot(filePath, fileSystem);
    if (!projectRoot) {
        return {};
    }
    const aliases = collectTsConfigAliases(projectRoot, fileSystem);
    if (!aliases['@project']) {
        aliases['@project'] = path.join(projectRoot, 'src');
    }
    readPackageNames(projectRoot, fileSystem)
        .filter((packageName) => packageName.startsWith('oak-'))
        .forEach((packageName) => {
            const alias = `@${packageName}`;
            if (aliases[alias]) {
                return;
            }
            const packageDirectory = findPackageDirectory(
                packageName,
                projectRoot,
                filePath,
                fileSystem
            );
            if (packageDirectory) {
                aliases[alias] = findPackageSourceDirectory(
                    packageDirectory,
                    fileSystem
                );
            }
        });
    return aliases;
}

class LessClassStore {
    readonly fileSystem: FileSystemLike;
    readonly resolveAlias: Record<string, string>;
    readonly resolveAliasProvider?: LessStoreOptions['resolveAliasProvider'];
    readonly sourceProvider?: LessStoreOptions['sourceProvider'];
    readonly byFile = new Map<string, LessAnalysis>();

    constructor(options: LessStoreOptions = {}) {
        this.fileSystem = options.fileSystem || fs;
        this.resolveAlias = options.resolveAlias || {};
        this.resolveAliasProvider = options.resolveAliasProvider;
        this.sourceProvider = options.sourceProvider;
    }

    clear(): void {
        this.byFile.clear();
    }

    get(filePath: string): LessAnalysis {
        const cacheKey = String(filePath || '').replace(/\\/gu, '/');
        const cached = this.byFile.get(cacheKey);
        if (cached) {
            return cached;
        }
        const aliases = {
            ...createOakLessAliases(filePath, this.fileSystem),
            ...(this.resolveAliasProvider?.(filePath, this.fileSystem) || {}),
            ...this.resolveAlias,
        };
        const analysis = lessClasses.analyzeLessFile(filePath, {
            fileSystem: this.fileSystem,
            resolveAlias: aliases,
            source: this.sourceProvider?.(filePath),
        });
        this.byFile.set(cacheKey, analysis);
        return analysis;
    }
}

export { LessClassStore, createOakLessAliases };
export const analyzeLessFile = lessClasses.analyzeLessFile;
export const collectLessClassDefinitions = lessClasses.collectLessClassDefinitions;
export const collectLessClassNames = lessClasses.collectLessClassNames;
export const createAliasLessPlugin = lessClasses.createAliasLessPlugin;
export const getNodeModulesSearchPaths = lessClasses.getNodeModulesSearchPaths;
export const parseLessSync = lessClasses.parseLessSync;
export const renderLessSync = lessClasses.renderLessSync;
export const resolveAliasPath = lessClasses.resolveAliasPath;

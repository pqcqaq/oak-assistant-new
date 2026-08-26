import { createRequire } from 'node:module';
import * as fs from 'node:fs';
import * as path from 'node:path';
import type * as ts from 'typescript/lib/tsserverlibrary';
import { initializeI18n } from './i18n';
import {
    collectEntityExternalFiles,
    createEntityDiagnosticsLanguageService,
} from './entityDiagnostics';

interface PluginModules {
    typescript: typeof import('typescript/lib/tsserverlibrary');
}

type OakTypeScriptPluginFactory = (modules: PluginModules) => ts.server.PluginModule;

const runtimeRequire = createRequire(__filename);

const resolverPath = [
    path.resolve(__dirname, '..', 'oak-cli-resolver.js'),
    path.resolve(__dirname, '..', '..', 'oak-cli-resolver.js'),
    path.resolve(__dirname, '..', '..', 'dist', 'oak-cli-resolver.js'),
].find((candidate) => fs.existsSync(candidate));

if (!resolverPath) {
    throw new Error('Cannot find the Oak CLI dependency resolver.');
}

const { requireOakCliExport } = runtimeRequire(resolverPath) as typeof import('../oak-cli-resolver');

function oakWechatMpTypeScriptPlugin(modules: PluginModules): ts.server.PluginModule {
    const childPlugins = new Set<ts.server.PluginModule>();
    let latestConfiguration: unknown;
    const configureChild = (
        plugin: ts.server.PluginModule,
        configuration: unknown
    ) => {
        plugin.onConfigurationChanged?.(configuration);
    };
    return {
        create(info: ts.server.PluginCreateInfo): ts.LanguageService {
            const wxmlPlugin = requireOakCliExport<OakTypeScriptPluginFactory>(
                'mini-program/runtime/tsserverPlugin'
            )(modules);
            const renderPlugin = requireOakCliExport<OakTypeScriptPluginFactory>(
                'render-types/runtime/tsserverPlugin'
            )(modules);
            childPlugins.add(wxmlPlugin);
            childPlugins.add(renderPlugin);
            const configuration = latestConfiguration === undefined
                ? info.config
                : latestConfiguration;
            if (configuration !== undefined) {
                const locale = configuration && typeof configuration === 'object'
                    ? (configuration as { locale?: unknown }).locale
                    : undefined;
                initializeI18n(locale);
                configureChild(wxmlPlugin, configuration);
                configureChild(renderPlugin, configuration);
            }
            const wxmlLanguageService = wxmlPlugin.create(info);
            const renderLanguageService = renderPlugin.create({
                ...info,
                languageService: wxmlLanguageService,
            });
            return createEntityDiagnosticsLanguageService(
                modules.typescript,
                info,
                renderLanguageService
            );
        },
        onConfigurationChanged(configuration: unknown): void {
            latestConfiguration = configuration;
            const locale = configuration && typeof configuration === 'object'
                ? (configuration as { locale?: unknown }).locale
                : undefined;
            initializeI18n(typeof locale === 'string' ? locale : undefined);
            childPlugins.forEach((plugin) => {
                configureChild(plugin, configuration);
            });
        },
        getExternalFiles(
            project: ts.server.Project,
            updateLevel: ts.ProgramUpdateLevel
        ): string[] {
            const files = new Map<string, string>();
            collectEntityExternalFiles(modules.typescript, project).forEach((fileName) => {
                files.set(path.normalize(fileName).toLowerCase(), fileName);
            });
            childPlugins.forEach((plugin) => {
                plugin.getExternalFiles?.(project, updateLevel).forEach((fileName) => {
                    files.set(path.normalize(fileName).toLowerCase(), fileName);
                });
            });
            return Array.from(files.values());
        },
    };
}

// TypeScript server discovers plugins through CommonJS' callable module
// contract. This is the only intentional CJS boundary; the implementation
// and the rest of the extension use ES module imports/exports.
export = oakWechatMpTypeScriptPlugin;

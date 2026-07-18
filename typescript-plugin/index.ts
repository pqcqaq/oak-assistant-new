import { createRequire } from 'node:module';
import * as fs from 'node:fs';
import * as path from 'node:path';
import type * as ts from 'typescript/lib/tsserverlibrary';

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
    return {
        create(info: ts.server.PluginCreateInfo): ts.LanguageService {
            const wxmlPlugin = requireOakCliExport<OakTypeScriptPluginFactory>(
                'wechat-mp/runtime/tsserverPlugin',
                { searchPaths: [info.project.getCurrentDirectory()] }
            )(modules);
            const renderPlugin = requireOakCliExport<OakTypeScriptPluginFactory>(
                'render-types/runtime/tsserverPlugin',
                { searchPaths: [info.project.getCurrentDirectory()] }
            )(modules);
            const wxmlLanguageService = wxmlPlugin.create(info);
            return renderPlugin.create({
                ...info,
                languageService: wxmlLanguageService,
            });
        },
    };
}

// TypeScript server discovers plugins through CommonJS' callable module
// contract. This is the only intentional CJS boundary; the implementation
// and the rest of the extension use ES module imports/exports.
export = oakWechatMpTypeScriptPlugin;

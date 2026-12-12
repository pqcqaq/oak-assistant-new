import * as path from 'node:path';
import {
    createOakComponent,
    createOakComponentPlan,
    discoverOakEntityCandidates,
    resolveOakComponentCreationTarget,
    type OakComponentCreationContext,
    type OakComponentCreationRequest,
    type OakComponentPlatform,
} from '../../oak/component-creation';
import { convertLegacyPageConfigFile } from '../../oak/page-config-conversion';
import {
    applyMultiPlatformConversion,
    createMultiPlatformConversionPlan,
    type MultiPlatformConversionOptions,
    type MultiPlatformPlatform,
} from '../../oak/multi-platform-conversion';

export type ZedAuthoringCommand = 'create-component' | 'convert-config' | 'convert-platforms';

export interface ZedAuthoringRequest {
    command: ZedAuthoringCommand;
    projectRoot: string;
    sourceKind?: 'components' | 'pages';
    selectedDirectory?: string;
    componentPath?: string;
    entityName?: string;
    isList?: boolean;
    platforms?: string[];
    sourcePath?: string;
    layout?: 'directory' | 'flat';
    planOnly?: boolean;
    listEntities?: boolean;
}

export interface ZedAuthoringResult {
    command: ZedAuthoringCommand;
    planOnly: boolean;
    result: unknown;
}

export interface ZedTaskDefinition {
    label: string;
    command: string;
    args: string[];
    use_new_terminal: boolean;
    allow_concurrent_runs: boolean;
    reveal: 'always';
    save: 'none';
}

/** Zed runs workspace tasks in a terminal; command/args are standard task fields. */
export function createZedAuthoringTasks(authoringEntrypoint: string): ZedTaskDefinition[] {
    const runner = path.resolve(authoringEntrypoint);
    return [
        { label: 'Oak: list entities for component', command: 'node', args: [runner, '--list-entities', '$ZED_WORKTREE_ROOT', '$ZED_DIRNAME'], use_new_terminal: false, allow_concurrent_runs: false, reveal: 'always', save: 'none' },
        { label: 'Oak: preview component creation (edit args for target/platforms)', command: 'node', args: [runner, '--plan-component', '$ZED_WORKTREE_ROOT', '$ZED_DIRNAME', 'mobile/upsert', 'virtual', 'single', 'webPc'], use_new_terminal: false, allow_concurrent_runs: false, reveal: 'always', save: 'none' },
        { label: 'Oak: convert current page config', command: 'node', args: [runner, '--convert-config', '$ZED_FILE'], use_new_terminal: false, allow_concurrent_runs: false, reveal: 'always', save: 'none' },
        { label: 'Oak: preview platform conversion', command: 'node', args: [runner, '--plan-platforms', '$ZED_FILE', 'web', 'mp'], use_new_terminal: false, allow_concurrent_runs: false, reveal: 'always', save: 'none' },
    ];
}

function creationContext(request: ZedAuthoringRequest): OakComponentCreationContext {
    const selectedDirectory = request.selectedDirectory || path.join(request.projectRoot, 'src', request.sourceKind || 'components');
    const context = resolveOakComponentCreationTarget(selectedDirectory);
    const relative = context && path.relative(path.resolve(request.projectRoot), path.resolve(context.projectRoot));
    if (!context || relative === undefined || relative.startsWith('..') || path.isAbsolute(relative)) {
        throw new Error('selectedDirectory must resolve to an Oak project inside projectRoot');
    }
    return context;
}

export function runZedAuthoring(request: ZedAuthoringRequest): ZedAuthoringResult {
    if (request.command === 'create-component') {
        const context = creationContext(request);
        if (request.listEntities) return { command: request.command, planOnly: true, result: discoverOakEntityCandidates(context) };
        if (!request.componentPath || !request.platforms?.length) throw new Error('componentPath and platforms are required');
        const componentRequest = {
            componentPath: request.componentPath,
            platforms: request.platforms as OakComponentPlatform[],
            ...(request.entityName ? { entityName: request.entityName, isList: Boolean(request.isList) } : {}),
        } as OakComponentCreationRequest;
        const plan = createOakComponentPlan(context, componentRequest);
        return { command: request.command, planOnly: Boolean(request.planOnly), result: request.planOnly ? plan : createOakComponent(context, componentRequest) };
    }
    if (request.command === 'convert-config') {
        if (!request.sourcePath) throw new Error('sourcePath is required');
        return { command: request.command, planOnly: false, result: convertLegacyPageConfigFile(request.sourcePath) };
    }
    if (!request.sourcePath || !request.platforms?.length) throw new Error('sourcePath and platforms are required');
    const options: MultiPlatformConversionOptions = { layout: request.layout || 'directory', platforms: request.platforms as MultiPlatformPlatform[] };
    const plan = createMultiPlatformConversionPlan(request.sourcePath, options);
    return { command: request.command, planOnly: Boolean(request.planOnly), result: request.planOnly ? plan : applyMultiPlatformConversion(plan) };
}

if (require.main === module) {
    const [flag, ...args] = process.argv.slice(2);
    const rootFor = (input: string) => path.resolve(input);
    let request: ZedAuthoringRequest;
    if (flag === '--list-entities') {
        request = { command: 'create-component', projectRoot: rootFor(args[0]), selectedDirectory: args[1], listEntities: true };
    } else if (flag === '--plan-component' || flag === '--create-component') {
        const entity = args[3];
        request = { command: 'create-component', projectRoot: rootFor(args[0]), selectedDirectory: args[1], componentPath: args[2],
            ...(entity && entity !== 'virtual' ? { entityName: entity, isList: args[4] === 'list' } : {}),
            platforms: args.slice(5), planOnly: flag === '--plan-component' };
    } else if (flag === '--convert-config') {
        const sourcePath = path.resolve(args[0]);
        request = { command: 'convert-config', projectRoot: path.resolve(sourcePath, '..'), sourcePath };
    } else if (flag === '--plan-platforms' || flag === '--convert-platforms') {
        const sourcePath = path.resolve(args[0]);
        const layout = args[1] === 'flat' ? 'flat' : 'directory';
        const platformStart = args[1] === 'flat' || args[1] === 'directory' ? 2 : 1;
        request = { command: 'convert-platforms', projectRoot: path.dirname(sourcePath), sourcePath, layout, platforms: args.slice(platformStart), planOnly: flag === '--plan-platforms' };
    } else if (flag === '--json') {
        request = JSON.parse(args[0]) as ZedAuthoringRequest;
    } else {
        throw new Error('Usage: oak-zed-authoring --list-entities <projectRoot> <selectedDirectory> | --plan-component <projectRoot> <selectedDirectory> <componentPath> <virtual|entity> <single|list> <platform...> | --create-component ... | --convert-config <index.json> | --plan-platforms <file> [directory|flat] <platform...> | --convert-platforms ...');
    }
    const result = runZedAuthoring(request);
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
}

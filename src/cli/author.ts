import path from 'node:path';
import { parseArgs } from 'node:util';
import { createOakComponent, createOakComponentPlan, PLATFORM_ORDER, resolveOakComponentCreationTarget } from '../oak/component-creation';
import { applyMultiPlatformConversion, createMultiPlatformConversionPlan, MULTI_PLATFORM_ORDER } from '../oak/multi-platform-conversion';

function platforms<T extends string>(value: string, allowed: readonly T[]) {
    const selected = value.split(',');
    const result = allowed.filter(platform => selected.includes(platform));
    if (result.length !== selected.length) throw new Error(`Choose distinct platforms from ${allowed.join(', ')}`);
    return result;
}

export function author(command: 'create' | 'transfer', root: string, file: string, args: string[]) {
    const common = { platforms: { type: 'string' }, 'dry-run': { type: 'boolean' } } as const;
    const relative = path.relative(root, file).split(path.sep);
    if (relative[0] !== 'src' || relative.length < 2) throw new Error('Target must be under src/');
    if (command === 'transfer') {
        const { values } = parseArgs({ args, options: { ...common, layout: { type: 'string', default: 'directory' } } });
        if (values.layout !== 'directory' && values.layout !== 'flat') throw new Error('Use --layout directory or flat');
        const plan = createMultiPlatformConversionPlan(file, {
            layout: values.layout, platforms: platforms(values.platforms ?? 'web,mp,backend', MULTI_PLATFORM_ORDER),
        });
        if (!values['dry-run']) applyMultiPlatformConversion(plan);
        return plan.operations.map(op => `${op.kind} ${path.relative(root, op.path)}`);
    }
    const { values } = parseArgs({ args, options: { ...common, entity: { type: 'string' }, list: { type: 'boolean' } } });
    if (values.list && !values.entity) throw new Error('--list requires --entity');
    const context = resolveOakComponentCreationTarget(path.join(root, 'src', relative[1]));
    if (!context || context.projectRoot !== root) throw new Error('Choose a target in src/components/ or src/pages/');
    const base = {
        componentPath: relative.slice(2).join('/'),
        platforms: platforms(values.platforms ?? 'webPc,miniProgram', PLATFORM_ORDER),
    };
    const request = values.entity === undefined ? base : { ...base, entityName: values.entity, isList: Boolean(values.list) };
    const plan = values['dry-run'] ? createOakComponentPlan(context, request) : createOakComponent(context, request);
    return plan.files.map(item => `create ${path.relative(root, path.join(plan.componentPath, item.fileName))}`);
}

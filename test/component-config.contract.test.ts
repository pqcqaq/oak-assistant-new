import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import test from 'node:test';
import {
    collectComponentGenerics,
    loadConfiguredComponents,
} from '../src/metadata/component-config';

function writeFile(filePath: string, source: string): void {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, source, 'utf8');
}

test('discovers static usingComponents from a component config without build metadata', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oak-mp-component-config-'));
    const packageRoot = path.join(root, 'oak-general-business');
    const templatePath = path.join(
        packageRoot,
        'src',
        'components',
        'demo',
        'index.xml'
    );
    try {
        writeFile(
            path.join(packageRoot, 'package.json'),
            JSON.stringify({ name: 'oak-general-business' })
        );
        writeFile(
            path.join(packageRoot, 'src', 'components', 'demo', 'index.config.ts'),
            [
                "import { CreateComponentConfig } from '@oak-frontend-base/config';",
                'export default CreateComponentConfig({',
                '    mp: {',
                '        usingComponents: {',
                "            'oak-child': '@oak-general-business/components/shared/index',",
                "            'native-popup': '@oak-frontend-base/miniprogram_npm/popup/index',",
                '        },',
                '    },',
                '});',
            ].join('\n')
        );
        writeFile(templatePath, '<oak-child />');
        writeFile(
            path.join(packageRoot, 'src', 'components', 'shared', 'index.ts'),
            'export default () => undefined;'
        );
        writeFile(
            path.join(packageRoot, 'node_modules', 'oak-frontend-base', 'package.json'),
            JSON.stringify({ name: 'oak-frontend-base' })
        );
        writeFile(
            path.join(
                packageRoot,
                'node_modules',
                'oak-frontend-base',
                'src',
                'miniprogram_npm',
                'popup',
                'index.js'
            ),
            'Component({ properties: { show: Boolean } });'
        );

        const components = loadConfiguredComponents(templatePath);
        const oakChild = components.find((component) => component.tagName === 'oak-child');
        const nativePopup = components.find((component) => component.tagName === 'native-popup');
        assert.equal(oakChild?.componentKind, 'oak');
        assert.equal(
            oakChild?.sourcePath,
            path.join(packageRoot, 'src', 'components', 'shared', 'index.ts')
        );
        assert.equal(nativePopup?.componentKind, 'native');
        assert.deepEqual(nativePopup?.props, [{
            name: 'show',
            type: 'boolean',
            values: [],
        }]);
        assert.equal(
            nativePopup?.sourcePath,
            path.join(
                packageRoot,
                'node_modules',
                'oak-frontend-base',
                'src',
                'miniprogram_npm',
                'popup',
                'index.js'
            )
        );
    } finally {
        fs.rmSync(root, { force: true, recursive: true });
    }
});

test('discovers componentGenerics defaults and abstract tags from CreateComponentConfig', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oak-mp-component-generics-'));
    const templatePath = path.join(root, 'src', 'components', 'group', 'index.xml');
    try {
        writeFile(
            path.join(root, 'package.json'),
            JSON.stringify({ name: 'generic-fixture' })
        );
        writeFile(
            path.join(root, 'src', 'components', 'group', 'index.config.ts'),
            [
                'export default CreateComponentConfig({',
                '    mp: {',
                '        componentGenerics: {',
                "            selectable: { default: './radio/index' },",
                '            fallback: true,',
                '        },',
                '    },',
                '});',
            ].join('\n')
        );
        writeFile(templatePath, '<selectable /><fallback />');
        writeFile(
            path.join(root, 'src', 'components', 'group', 'radio', 'index.ts'),
            'export default () => undefined;'
        );

        const components = loadConfiguredComponents(templatePath);
        const selectable = components.find((component) => component.tagName === 'selectable');
        const fallback = components.find((component) => component.tagName === 'fallback');
        assert.equal(selectable?.generic?.name, 'selectable');
        assert.equal(
            selectable?.sourcePath,
            path.join(root, 'src', 'components', 'group', 'radio', 'index.ts')
        );
        assert.equal(fallback?.generic?.name, 'fallback');
        assert.equal(fallback?.sourcePath, undefined);
        assert.deepEqual(
            collectComponentGenerics(
                '{"componentGenerics":{"picker":{"default":"./picker/index"},"plain":true}}',
                path.join(root, 'index.json')
            ),
            [
                { defaultRequest: './picker/index', tagName: 'picker' },
                { tagName: 'plain' },
            ]
        );
    } finally {
        fs.rmSync(root, { force: true, recursive: true });
    }
});

test('discovers TDesign-style class props through package miniprogram roots and imports', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oak-mp-component-tdesign-'));
    const packageRoot = path.join(root, 'app');
    const templatePath = path.join(
        packageRoot,
        'src',
        'components',
        'demo',
        'index.xml'
    );
    const tdesignRoot = path.join(
        packageRoot,
        'node_modules',
        'tdesign-miniprogram'
    );
    try {
        writeFile(
            path.join(packageRoot, 'package.json'),
            JSON.stringify({ name: 'tdesign-host' })
        );
        writeFile(
            path.join(packageRoot, 'src', 'components', 'demo', 'index.config.ts'),
            [
                'export default CreateComponentConfig({',
                '    mp: { usingComponents: {',
                "        't-cell': '/npm_components/tdesign-miniprogram/miniprogram_dist/cell/cell',",
                '    } },',
                '});',
            ].join('\n')
        );
        writeFile(templatePath, '<t-cell title="Home" arrow />');
        writeFile(
            path.join(tdesignRoot, 'package.json'),
            JSON.stringify({
                miniprogram: 'miniprogram_dist',
                name: 'tdesign-miniprogram',
            })
        );
        const commonPropsPath = path.join(
            tdesignRoot,
            'miniprogram_dist',
            'common',
            'props.js'
        );
        const cellPropsPath = path.join(
            tdesignRoot,
            'miniprogram_dist',
            'cell',
            'props.js'
        );
        const cellPath = path.join(
            tdesignRoot,
            'miniprogram_dist',
            'cell',
            'cell.js'
        );
        writeFile(commonPropsPath, 'export const common = { disabled: Boolean };\n');
        writeFile(cellPropsPath, [
            "import { common } from '../common/props';",
            'const props = {',
            '    ...common,',
            "    align: { type: String, value: 'middle' },",
            '    arrow: { type: null, value: false },',
            '    description: { type: String },',
            '    title: { type: String },',
            '};',
            'export default props;',
        ].join('\n'));
        writeFile(cellPath, [
            "import props from './props';",
            'export default class Cell {',
            '    constructor() { this.properties = props; }',
            "    click() { this.triggerEvent('click'); }",
            '}',
        ].join('\n'));

        const components = loadConfiguredComponents(templatePath);
        const cell = components.find((component) => component.tagName === 't-cell');
        assert.equal(cell?.componentKind, 'native');
        assert.equal(cell?.sourcePath, cellPath);
        assert.deepEqual(
            cell?.props?.map((prop) => prop.name).sort(),
            ['align', 'arrow', 'description', 'disabled', 'title']
        );
        assert.equal(
            cell?.props?.find((prop) => prop.name === 'title')?.type,
            'string'
        );
        assert.deepEqual(cell?.events, [{ name: 'click' }]);
        assert.deepEqual(
            cell?.watchFiles?.map((filePath) => path.resolve(filePath)).sort(),
            [cellPath, cellPropsPath, commonPropsPath]
                .map((filePath) => path.resolve(filePath))
                .sort()
        );
    } finally {
        fs.rmSync(root, { force: true, recursive: true });
    }
});

test('does not borrow miniprogram component props across project roots', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oak-mp-component-projects-'));
    try {
        const createProject = (name: string, propName: string): string => {
            const projectRoot = path.join(root, name);
            const templatePath = path.join(
                projectRoot,
                'src',
                'components',
                'demo',
                'index.xml'
            );
            writeFile(
                path.join(projectRoot, 'package.json'),
                JSON.stringify({ name })
            );
            writeFile(
                path.join(projectRoot, 'src', 'components', 'demo', 'index.config.ts'),
                "export default CreateComponentConfig({ mp: { usingComponents: { 'x-cell': 'fixture-mp/cell' } } });"
            );
            writeFile(templatePath, '<x-cell />');
            const dependencyRoot = path.join(projectRoot, 'node_modules', 'fixture-mp');
            writeFile(
                path.join(dependencyRoot, 'package.json'),
                JSON.stringify({ name: 'fixture-mp', miniprogram: 'dist' })
            );
            writeFile(
                path.join(dependencyRoot, 'dist', 'cell.js'),
                `Component({ properties: { ${propName}: String } });`
            );
            return templatePath;
        };
        const firstTemplate = createProject('first-project', 'firstOnly');
        const secondTemplate = createProject('second-project', 'secondOnly');

        assert.deepEqual(
            loadConfiguredComponents(firstTemplate)[0].props?.map((prop) => prop.name),
            ['firstOnly']
        );
        assert.deepEqual(
            loadConfiguredComponents(secondTemplate)[0].props?.map((prop) => prop.name),
            ['secondOnly']
        );
    } finally {
        fs.rmSync(root, { force: true, recursive: true });
    }
});

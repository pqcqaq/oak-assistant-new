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

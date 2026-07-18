import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import test from 'node:test';
import { loadConfiguredComponents } from '../src/metadata/component-config';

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

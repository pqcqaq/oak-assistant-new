'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const {
    LessClassStore,
    analyzeLessFile,
    getNodeModulesSearchPaths,
} = require('../src/analysis/less-classes');

function writeFile(filePath, content) {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, content, 'utf8');
}

test('LESS class analyzer includes imported and generated effective selectors', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oak-mp-xml-less-'));
    const lessPath = path.join(root, 'src', 'pages', 'demo', 'index.less');
    const importedPath = path.join(root, 'node_modules', 'demo-style', 'index.less');
    writeFile(importedPath, [
        '.importedClass { color: red; }',
        '.themeMixin() {',
        '  .mixinGenerated { color: blue; }',
        '}',
    ].join('\n'));
    writeFile(lessPath, [
        '@import "demo-style/index.less";',
        '@dynamicName: interpolatedClass;',
        '.localClass {',
        '  &Active { color: green; }',
        '  .nestedClass { color: black; }',
        '}',
        '.@{dynamicName} { color: purple; }',
        ':global(.globalClass) { color: gray; }',
        '.themeMixin();',
    ].join('\n'));

    try {
        const analysis = analyzeLessFile(lessPath);

        assert.equal(analysis.error, undefined);
        [
            'globalClass',
            'importedClass',
            'interpolatedClass',
            'localClass',
            'localClassActive',
            'mixinGenerated',
            'nestedClass',
        ].forEach((className) => {
            assert.equal(analysis.classNames.has(className), true, className);
        });
        assert.equal(analysis.classNames.has('themeMixin'), false);
        assert.equal(
            analysis.classDefinitions.get('localClass')[0].filePath,
            lessPath.replace(/\\/gu, '/')
        );
        assert.equal(
            analysis.classDefinitions.get('localClassActive')[0].line,
            3
        );
        assert.equal(
            analysis.classDefinitions.get('interpolatedClass')[0].line,
            6
        );
        assert.equal(
            analysis.classDefinitions.get('importedClass')[0].filePath,
            importedPath.replace(/\\/gu, '/')
        );
        assert.equal(
            analysis.classDefinitions.get('mixinGenerated')[0].filePath,
            importedPath.replace(/\\/gu, '/')
        );
        assert.ok(analysis.imports.some((filePath) => filePath === importedPath));
        assert.ok(getNodeModulesSearchPaths(lessPath).includes(path.join(root, 'node_modules')));

        const store = new LessClassStore();
        assert.equal(store.get(lessPath), store.get(lessPath));
        store.clear();
        assert.notEqual(store.get(lessPath), analysis);

        const overlayStore = new LessClassStore({
            sourceProvider(filePath) {
                return filePath === lessPath ? '.unsavedClass { color: pink; }' : undefined;
            },
        });
        assert.equal(overlayStore.get(lessPath).classNames.has('unsavedClass'), true);
        assert.equal(overlayStore.get(lessPath).classNames.has('localClass'), false);
    } finally {
        fs.rmSync(root, { force: true, recursive: true });
    }
});

test('LESS class analyzer reports missing files and parser errors', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oak-mp-xml-less-error-'));
    const missingPath = path.join(root, 'missing.less');
    const invalidPath = path.join(root, 'invalid.less');
    writeFile(invalidPath, '.broken { color: red;');

    try {
        assert.equal(analyzeLessFile(missingPath).missing, true);
        const invalid = analyzeLessFile(invalidPath);
        assert.ok(invalid.error);
        assert.match(invalid.errorMessage, /invalid\.less/u);
    } finally {
        fs.rmSync(root, { force: true, recursive: true });
    }
});

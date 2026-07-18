import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import test from 'node:test';
import {
    originalPositionFor,
    TraceMap,
} from '@jridgewell/trace-mapping';
import {
    findNearestProjectRoot,
    resolveDebugArtifactPaths,
    writeDebugArtifacts,
} from '../src/support/debug-artifacts';
import runtime from './oak-cli-runtime';

function createFixture() {
    const workspaceRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'oak-mp-debug-'));
    const projectRoot = path.join(workspaceRoot, 'TripSlayer');
    const templateFileName = path.join(
        projectRoot,
        'src',
        'pages',
        'frontend',
        'home',
        'index.wxml'
    );
    fs.mkdirSync(path.dirname(templateFileName), { recursive: true });
    fs.writeFileSync(
        path.join(projectRoot, 'package.json'),
        JSON.stringify({ name: 'trip-slayer' }),
        'utf8'
    );
    const source = '<view>{{hotel.name}}</view>';
    fs.writeFileSync(templateFileName, source, 'utf8');
    const virtual = runtime.createOakVirtualTsx({
        components: [],
        projectRootPath: projectRoot,
        scriptFileName: templateFileName.replace(/\.wxml$/u, '.ts'),
        source,
        templateFileName,
    });
    return {
        projectRoot,
        source,
        templateFileName,
        virtual,
        workspaceRoot,
    };
}

test('finds the nearest package root inside a parent VS Code workspace', () => {
    const fixture = createFixture();
    try {
        assert.equal(
            findNearestProjectRoot(
                fixture.templateFileName,
                fixture.workspaceRoot
            ),
            fixture.projectRoot
        );
    } finally {
        fs.rmSync(fixture.workspaceRoot, { force: true, recursive: true });
    }
});

test('preserves the template directory structure under the project debug cache', () => {
    const fixture = createFixture();
    try {
        const paths = resolveDebugArtifactPaths({
            projectRootPath: fixture.projectRoot,
            templateFileName: fixture.templateFileName,
            virtualFileName: fixture.virtual.fileName,
        });
        assert.equal(
            paths.outputFilePath,
            path.join(
                fixture.projectRoot,
                'node_modules',
                '.cache',
                'oak-mp-debug',
                'src',
                'pages',
                'frontend',
                'home',
                'index.__oak_wxml.tsx'
            )
        );
        assert.equal(paths.mapFilePath, `${paths.outputFilePath}.map`);
    } finally {
        fs.rmSync(fixture.workspaceRoot, { force: true, recursive: true });
    }
});

test('keeps sibling XML and WXML virtual artifacts separate', () => {
    const fixture = createFixture();
    try {
        const xmlTemplateFileName = fixture.templateFileName.replace(/\.wxml$/u, '.xml');
        fs.writeFileSync(xmlTemplateFileName, fixture.source, 'utf8');
        const xmlVirtual = runtime.createOakVirtualTsx({
            components: [],
            projectRootPath: fixture.projectRoot,
            scriptFileName: xmlTemplateFileName.replace(/\.xml$/u, '.ts'),
            source: fixture.source,
            templateFileName: xmlTemplateFileName,
        });
        const wxmlPaths = resolveDebugArtifactPaths({
            projectRootPath: fixture.projectRoot,
            templateFileName: fixture.templateFileName,
            virtualFileName: fixture.virtual.fileName,
        });
        const xmlPaths = resolveDebugArtifactPaths({
            projectRootPath: fixture.projectRoot,
            templateFileName: xmlTemplateFileName,
            virtualFileName: xmlVirtual.fileName,
        });
        assert.equal(
            path.basename(wxmlPaths.outputFilePath),
            'index.__oak_wxml.tsx'
        );
        assert.equal(
            path.basename(xmlPaths.outputFilePath),
            'index.__oak_xml.tsx'
        );
        assert.notEqual(wxmlPaths.outputFilePath, xmlPaths.outputFilePath);
    } finally {
        fs.rmSync(fixture.workspaceRoot, { force: true, recursive: true });
    }
});

test('writes exact virtual TSX and a standard source map with readable Oak mappings', () => {
    const fixture = createFixture();
    try {
        const paths = writeDebugArtifacts({
            projectRootPath: fixture.projectRoot,
            source: fixture.source,
            templateFileName: fixture.templateFileName,
            virtual: fixture.virtual,
            workspaceRootPath: fixture.workspaceRoot,
        });
        assert.equal(
            fs.readFileSync(paths.outputFilePath, 'utf8'),
            fixture.virtual.code
        );
        const sourceMap = JSON.parse(fs.readFileSync(paths.mapFilePath, 'utf8'));
        assert.equal(sourceMap.version, 3);
        assert.equal(sourceMap.file, path.basename(paths.outputFilePath));
        assert.deepEqual(sourceMap.sourcesContent, [fixture.source]);
        assert.equal(sourceMap.x_oakTemplateFile, fixture.templateFileName);
        assert.equal(sourceMap.x_oakVirtualFile, fixture.virtual.fileName);
        assert.ok(sourceMap.x_oakMappings.some((mapping) => (
            mapping.kind === 'expression'
        )));

        const sourceOffset = fixture.source.indexOf('name');
        const generatedOffset = fixture.virtual.sourceMap.toGeneratedOffset(sourceOffset);
        const generatedPrefix = fixture.virtual.code.slice(0, generatedOffset);
        const generatedLine = generatedPrefix.split('\n').length;
        const generatedColumn = generatedOffset - (generatedPrefix.lastIndexOf('\n') + 1);
        const traced = originalPositionFor(new TraceMap(sourceMap), {
            line: generatedLine,
            column: generatedColumn,
        });
        assert.equal(traced.line, 1);
        assert.equal(traced.column, sourceOffset);
    } finally {
        fs.rmSync(fixture.workspaceRoot, { force: true, recursive: true });
    }
});

import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import test from 'node:test';
import * as ts from 'typescript';

const projectRoot = path.resolve(__dirname, '..', '..');
const productionEntries = [
    'extension.ts',
    'oak-cli-resolver.ts',
    'scripts',
    'src',
    'typescript-plugin',
];

function collectTypeScriptFiles(entryPath: string): string[] {
    const stat = fs.statSync(entryPath);
    if (stat.isFile()) {
        return entryPath.endsWith('.ts') ? [entryPath] : [];
    }
    return fs.readdirSync(entryPath, { withFileTypes: true }).flatMap((entry) => (
        collectTypeScriptFiles(path.join(entryPath, entry.name))
    ));
}

test('production TypeScript uses ES module syntax', () => {
    const violations = productionEntries
        .flatMap((entry) => collectTypeScriptFiles(path.join(projectRoot, entry)))
        .flatMap((filePath) => {
            const source = fs.readFileSync(filePath, 'utf8');
            const relativePath = path.relative(projectRoot, filePath);
            return [
                [/^\s*['"]use strict['"];?/mu, 'manual strict directive'],
                [/\brequire\s*\(/u, 'CommonJS require'],
                [/\bmodule\.exports\b/u, 'CommonJS module.exports'],
                [/\bexports\.[A-Za-z_$]/u, 'CommonJS exports assignment'],
            ]
                .filter(([pattern]) => (pattern as RegExp).test(source))
                .map(([, label]) => `${relativePath}: ${label}`);
        });

    assert.deepEqual(violations, []);
});

test('production TypeScript rejects implicit and explicit any', () => {
    const tsconfig = JSON.parse(fs.readFileSync(
        path.join(projectRoot, 'tsconfig.json'),
        'utf8'
    ));
    assert.equal(tsconfig.compilerOptions?.noImplicitAny, true);
    assert.equal(tsconfig.compilerOptions?.strict, true);

    const violations = productionEntries
        .flatMap((entry) => collectTypeScriptFiles(path.join(projectRoot, entry)))
        .flatMap((filePath) => {
            const source = fs.readFileSync(filePath, 'utf8');
            const sourceFile = ts.createSourceFile(
                filePath,
                source,
                ts.ScriptTarget.Latest,
                true,
                ts.ScriptKind.TS
            );
            const locations: string[] = [];
            const visit = (node: ts.Node): void => {
                if (node.kind === ts.SyntaxKind.AnyKeyword) {
                    const position = sourceFile.getLineAndCharacterOfPosition(
                        node.getStart(sourceFile)
                    );
                    locations.push(
                        `${path.relative(projectRoot, filePath)}:${position.line + 1}`
                    );
                }
                ts.forEachChild(node, visit);
            };
            visit(sourceFile);
            return locations;
        });

    assert.deepEqual(violations, []);
});

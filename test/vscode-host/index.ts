import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import { createRequire } from 'node:module';
import * as path from 'node:path';
import { performance } from 'node:perf_hooks';
import * as vscodeApi from 'vscode';

const runtimeRequire = createRequire(__filename);
const vscode: any = vscodeApi;

const EXTENSION_ID = 'oak-team.oak-assistant-new';
const DIAGNOSTIC_SOURCE = 'oak-assistant';
const DIAGNOSTIC_TIMEOUT = 10000;

function getOakDiagnostics(uri) {
    return vscode.languages.getDiagnostics(uri)
        .filter((diagnostic) => diagnostic.source === DIAGNOSTIC_SOURCE);
}

function getEntityDiagnostics(uri) {
    return vscode.languages.getDiagnostics(uri).filter((diagnostic) => (
        /^(?:TS)?93\d{2}$/u.test(String(diagnostic.code || ''))
    ));
}

async function waitForEntityDiagnostics(uri, predicate, description) {
    const startedAt = Date.now();
    let diagnostics = getEntityDiagnostics(uri);
    while (!predicate(diagnostics)) {
        if (Date.now() - startedAt >= DIAGNOSTIC_TIMEOUT) {
            throw new Error([
                `Timed out waiting for ${description}.`,
                formatDiagnostics(vscode.languages.getDiagnostics(uri)) || '(no diagnostics)',
            ].join('\n'));
        }
        await new Promise((resolve) => setTimeout(resolve, 50));
        diagnostics = getEntityDiagnostics(uri);
    }
    return diagnostics;
}

function formatDiagnostics(diagnostics) {
    return diagnostics
        .map((diagnostic) => `${diagnostic.severity}: ${diagnostic.message}`)
        .join('\n');
}

async function waitForDiagnostics(uri, predicate, description) {
    const startedAt = Date.now();
    let diagnostics = getOakDiagnostics(uri);

    while (!predicate(diagnostics)) {
        if (Date.now() - startedAt >= DIAGNOSTIC_TIMEOUT) {
            throw new Error([
                `Timed out waiting for ${description}.`,
                formatDiagnostics(diagnostics) || '(no Oak diagnostics)',
            ].join('\n'));
        }
        await new Promise((resolve) => setTimeout(resolve, 50));
        diagnostics = getOakDiagnostics(uri);
    }

    return diagnostics;
}

async function waitForTypeScriptDiagnostics(uri, predicate, description) {
    const startedAt = Date.now();
    let diagnostics = vscode.languages.getDiagnostics(uri);
    while (!predicate(diagnostics)) {
        if (Date.now() - startedAt >= DIAGNOSTIC_TIMEOUT) {
            throw new Error([
                `Timed out waiting for ${description}.`,
                formatDiagnostics(diagnostics) || '(no TypeScript diagnostics)',
            ].join('\n'));
        }
        await new Promise((resolve) => setTimeout(resolve, 50));
        diagnostics = vscode.languages.getDiagnostics(uri);
    }
    return diagnostics;
}

async function waitForFile(filePath, description) {
    const startedAt = Date.now();
    while (!fs.existsSync(filePath)) {
        if (Date.now() - startedAt >= DIAGNOSTIC_TIMEOUT) {
            throw new Error(`Timed out waiting for ${description}: ${filePath}`);
        }
        await new Promise((resolve) => setTimeout(resolve, 50));
    }
}

function getCompletionLabels(result) {
    return (result?.items || result || []).map((item) => (
        typeof item.label === 'string' ? item.label : item.label?.label
    ));
}

function getHoverText(hovers) {
    return (hovers || []).flatMap((hover) => hover.contents || [])
        .map((content) => typeof content === 'string' ? content : content.value || '')
        .join('\n');
}

function getDefinitionTarget(definition) {
    return definition.targetUri
        ? {
            range: definition.targetSelectionRange || definition.targetRange,
            uri: definition.targetUri,
        }
        : {
            range: definition.range,
            uri: definition.uri,
        };
}

async function assertDefinitionTargetsText(document, marker, expectedText, sourceMarker) {
    const offset = document.getText().indexOf(marker);
    assert.notEqual(offset, -1, `Definition marker ${marker} was not found.`);
    const nameOffset = marker.indexOf(expectedText);
    assert.notEqual(nameOffset, -1, `${expectedText} was not found in ${marker}.`);
    const definitions = await vscode.commands.executeCommand(
        'vscode.executeDefinitionProvider',
        document.uri,
        document.positionAt(offset + nameOffset + Math.max(expectedText.length - 1, 0))
    );
    assert.ok(definitions?.length > 0, `Expected a definition for ${marker}.`);
    const targets = await Promise.all(definitions.map(async (definition) => {
        const target = getDefinitionTarget(definition);
        const targetDocument = await vscode.workspace.openTextDocument(target.uri);
        return {
            path: target.uri.fsPath,
            start: targetDocument.offsetAt(target.range.start),
            text: targetDocument.getText(target.range),
        };
    }));
    const expectedPath = path.normalize(
        path.join(path.dirname(document.uri.fsPath), 'index.ts')
    ).toLowerCase();
    const expectedStart = sourceMarker === undefined
        ? undefined
        : (await vscode.workspace.openTextDocument(
            vscode.Uri.file(expectedPath)
        )).getText().indexOf(sourceMarker);
    const expected = targets.find((target) => (
        target.text === expectedText
        && (expectedStart === undefined || target.start === expectedStart)
    ));
    assert.ok(
        expected,
        `Expected ${marker} to target ${expectedText}, got: ${JSON.stringify(targets)}`
    );
    return expected;
}

async function waitForHoverText(document, offset, predicate, description) {
    const startedAt = Date.now();
    let text = '';
    while (true) {
        const hovers = await vscode.commands.executeCommand(
            'vscode.executeHoverProvider',
            document.uri,
            document.positionAt(offset)
        );
        text = getHoverText(hovers);
        if (predicate(text)) {
            return text;
        }
        if (Date.now() - startedAt >= DIAGNOSTIC_TIMEOUT) {
            throw new Error(`Timed out waiting for ${description}. Last hover: ${text}`);
        }
        await new Promise((resolve) => setTimeout(resolve, 50));
    }
}

async function assertRuntimeContextCurrentUserTypes(workspacePath) {
    const projectSourceRoot = path.join(workspacePath, 'src');
    const nestedContextRoot = path.join(projectSourceRoot, 'context');
    const sourceRoot = fs.existsSync(
        path.join(nestedContextRoot, 'BackendRuntimeContext.ts')
    ) ? nestedContextRoot : projectSourceRoot;
    const usagePath = path.join(sourceRoot, 'usage.ts');
    const contextDocument = await vscode.workspace.openTextDocument(
        vscode.Uri.file(path.join(sourceRoot, 'BackendRuntimeContext.ts'))
    );
    const frontendContextDocument = await vscode.workspace.openTextDocument(
        vscode.Uri.file(path.join(sourceRoot, 'FrontendRuntimeContext.ts'))
    );
    if (fs.existsSync(usagePath)) {
        const usageDocument = await vscode.workspace.openTextDocument(
            vscode.Uri.file(usagePath)
        );
        await vscode.window.showTextDocument(usageDocument, { preview: false });

        const typeCases: Array<[string, RegExp]> = [
            ['defaultUserId', /const defaultUserId: string(?! \| undefined)/u],
            ['falseUserId', /const falseUserId: string(?! \| undefined)/u],
            ['optionalUserId', /const optionalUserId: string \| undefined/u],
            ['dynamicUserId', /const dynamicUserId: string \| undefined/u],
            ['frontendDefaultUserId', /const frontendDefaultUserId: string(?! \| undefined)/u],
            ['frontendFalseUserId', /const frontendFalseUserId: string(?! \| undefined)/u],
            ['frontendOptionalUserId', /const frontendOptionalUserId: string \| undefined/u],
            ['frontendDynamicUserId', /const frontendDynamicUserId: string \| undefined/u],
        ];
        for (const [name, expected] of typeCases) {
            const offset = usageDocument.getText().indexOf(name);
            assert.notEqual(offset, -1, `${name} marker was not found.`);
            await waitForHoverText(
                usageDocument,
                offset + 2,
                (text) => expected.test(text),
                `${name} current-user type`
            );
        }
    }

    const expectOverrideFailure = process.env.OAK_RUNTIME_CONTEXT_HOST_EXPECT_2416 === '1';
    for (const document of [contextDocument, frontendContextDocument]) {
        await vscode.window.showTextDocument(document, { preview: false });
        const methodOffset = document.getText().indexOf('getCurrentUserId');
        assert.notEqual(methodOffset, -1, 'getCurrentUserId marker was not found.');
        await vscode.commands.executeCommand(
            'vscode.executeHoverProvider',
            document.uri,
            document.positionAt(methodOffset + 2)
        );
        const diagnostics = expectOverrideFailure
            ? await waitForTypeScriptDiagnostics(
                document.uri,
                (items) => items.some((diagnostic) => String(diagnostic.code) === '2416'),
                `${path.basename(document.uri.fsPath)} TS2416 reproduction`
            )
            : (await new Promise((resolve) => setTimeout(resolve, 500)),
                vscode.languages.getDiagnostics(document.uri));
        assert.equal(
            diagnostics.some((diagnostic) => String(diagnostic.code) === '2416'),
            expectOverrideFailure,
            `${path.basename(document.uri.fsPath)} TS2416 expectation was not met:\n${formatDiagnostics(diagnostics)}`
        );
    }
    console.log('PASS BackendRuntimeContext current-user types in the real Extension Host');
}

async function getCompletionLabelsAt(document, marker, positionOffset = marker.length) {
    const offset = document.getText().indexOf(marker);
    assert.notEqual(offset, -1, `Completion marker ${marker} was not found.`);
    const result = await vscode.commands.executeCommand(
        'vscode.executeCompletionItemProvider',
        document.uri,
        document.positionAt(offset + positionOffset)
    );
    return getCompletionLabels(result);
}

async function waitForCompletion(
    document,
    marker,
    expectedLabel,
    positionOffset = marker.length
) {
    const startedAt = Date.now();
    let labels = await getCompletionLabelsAt(document, marker, positionOffset);
    while (!labels.includes(expectedLabel)) {
        if (Date.now() - startedAt >= DIAGNOSTIC_TIMEOUT) {
            throw new Error(
                `Timed out waiting for completion ${expectedLabel}: ${labels.join(', ')}`
            );
        }
        await new Promise((resolve) => setTimeout(resolve, 50));
        labels = await getCompletionLabelsAt(document, marker, positionOffset);
    }
    return labels;
}

async function getFormattedDocumentText(document, options: any = {}) {
    const edits = await vscode.commands.executeCommand(
        'vscode.executeFormatDocumentProvider',
        document.uri,
        {
            insertSpaces: options.insertSpaces ?? true,
            tabSize: options.tabSize ?? 4,
        }
    );
    assert.ok(edits?.length, 'Expected Oak XML/WXML formatting edits.');
    const edit = new vscode.WorkspaceEdit();
    edit.set(document.uri, edits);
    assert.equal(await vscode.workspace.applyEdit(edit), true);
    return document.getText();
}

function assertAnalysisFailureDiagnostic(document, extensionApi) {
    const diagnosticsCollection = vscode.languages.createDiagnosticCollection(
        'oak-assistant-failure-probe'
    );
    try {
        extensionApi.safeUpdateDiagnostics(
            {
                output: {
                    appendLine() {},
                },
                getAnalysis() {
                    throw new Error('host diagnostic failure probe');
                },
            },
            diagnosticsCollection,
            document
        );
        const diagnostics = diagnosticsCollection.get(document.uri);
        assert.equal(diagnostics.length, 1);
        assert.equal(diagnostics[0].severity, vscode.DiagnosticSeverity.Error);
        assert.equal(diagnostics[0].code, 'oak-wxml-analysis-failed');
        assert.equal(diagnostics[0].source, DIAGNOSTIC_SOURCE);
        assert.match(diagnostics[0].message, /host diagnostic failure probe/u);
    } finally {
        diagnosticsCollection.dispose();
    }
}

function assertTypeScriptServerCrashDiagnostic(document, extensionApi) {
    const diagnosticsCollection = vscode.languages.createDiagnosticCollection(
        'oak-assistant-tsserver-failure-probe'
    );
    try {
        const published = extensionApi.publishTypeScriptServerErrorDiagnostic(
            diagnosticsCollection,
            document,
            new Error('<semantic> TypeScript Server Error (6.0.3)')
        );
        assert.equal(published, true);
        const diagnostics = diagnosticsCollection.get(document.uri);
        assert.equal(diagnostics.length, 1);
        assert.equal(diagnostics[0].severity, vscode.DiagnosticSeverity.Error);
        assert.equal(diagnostics[0].code, 'oak-wxml-typescript-server-error');
        assert.equal(diagnostics[0].range.start.line, 0);
        assert.equal(diagnostics[0].range.end.line, 0);
        assert.match(diagnostics[0].message, /tsserver.*(?:崩溃|crashed)/iu);
        assert.match(diagnostics[0].message, /(?:formData.*返回值类型|return type.*formData)/iu);
        assert.match(diagnostics[0].message, /data.*(?:类型|type)/iu);
        assert.match(diagnostics[0].message, /properties.*methods/iu);
        assert.match(diagnostics[0].message, /(?:原始错误|Original error)/iu);
        const ignored = extensionApi.publishTypeScriptServerErrorDiagnostic(
            diagnosticsCollection,
            document,
            new Error('ordinary request failed')
        );
        assert.equal(ignored, false);
    } finally {
        diagnosticsCollection.dispose();
    }
}

function replaceDocument(document, text) {
    const edit = new vscode.WorkspaceEdit();
    edit.replace(
        document.uri,
        new vscode.Range(
            document.positionAt(0),
            document.positionAt(document.getText().length)
        ),
        text
    );
    return vscode.workspace.applyEdit(edit);
}

type PerformanceSampleMap = Map<string, number[]>;

function recordPerformanceSample(
    samples: PerformanceSampleMap,
    name: string,
    duration: number
) {
    const values = samples.get(name) || [];
    values.push(duration);
    samples.set(name, values);
}

async function measurePerformance<T>(
    samples: PerformanceSampleMap,
    name: string,
    operation: () => Promise<T>
) {
    const startedAt = performance.now();
    const result = await operation();
    recordPerformanceSample(samples, name, performance.now() - startedAt);
    return result;
}

async function samplePerformance(
    samples: PerformanceSampleMap,
    name: string,
    operation: () => Promise<void>,
    sampleCount = 5,
    warmupCount = 1
) {
    for (let index = 0; index < warmupCount; index += 1) {
        await operation();
    }
    for (let index = 0; index < sampleCount; index += 1) {
        await measurePerformance(samples, name, operation);
    }
}

function percentile(values: readonly number[], ratio: number) {
    const sorted = Array.from(values).sort((left, right) => left - right);
    return sorted[Math.max(0, Math.ceil(sorted.length * ratio) - 1)];
}

function summarizePerformance(samples: PerformanceSampleMap) {
    return Object.fromEntries(Array.from(samples, ([name, values]) => {
        const p50 = percentile(values, 0.5);
        const p95 = percentile(values, 0.95);
        const max = Math.max(...values);
        const total = values.reduce((sum, value) => sum + value, 0);
        return [name, {
            samples: values.length,
            samples_ms: values.map((value) => Number(value.toFixed(4))),
            p50_ms: Number(p50.toFixed(4)),
            p95_ms: Number(p95.toFixed(4)),
            max_ms: Number(max.toFixed(4)),
            total_ms: Number(total.toFixed(4)),
        }];
    }));
}

function reportPerformance(
    group: 'external' | 'internal',
    samples: PerformanceSampleMap,
    enforceBudget = false
) {
    for (const [name, values] of samples) {
        const p50 = percentile(values, 0.5);
        const p95 = percentile(values, 0.95);
        const max = Math.max(...values);
        const total = values.reduce((sum, value) => sum + value, 0);
        console.log([
            '[oak-perf]',
            'suite=oak-assistant',
            `group=${group}`,
            `operation=${name}`,
            `samples=${values.length}`,
            `p50_ms=${p50.toFixed(2)}`,
            `p95_ms=${p95.toFixed(2)}`,
            `max_ms=${max.toFixed(2)}`,
            `total_ms=${total.toFixed(2)}`,
        ].join(' '));
        if (!enforceBudget) {
            continue;
        }
        const budget = name.includes('cache-refresh') ? 15000 : 10000;
        assert.ok(
            p95 <= budget,
            `${name} p95 ${p95.toFixed(2)}ms exceeded ${budget}ms regression budget.`
        );
    }
}

async function runEntityDiagnosticsHostSuite(workspacePath) {
    const entityUri = (projectRoot, entity) => vscode.Uri.file(path.join(
        projectRoot,
        'src',
        'entities',
        `${entity}.ts`
    ));
    const openEntity = async (projectRoot, entity) => {
        const uri = entityUri(projectRoot, entity);
        const document = await vscode.workspace.openTextDocument(uri);
        await vscode.window.showTextDocument(document, { preview: false });
        return document;
    };

    const validDocument = await openEntity(workspacePath, 'Valid');
    await new Promise((resolve) => setTimeout(resolve, 300));
    assert.deepEqual(
        getEntityDiagnostics(validDocument.uri),
        [],
        `Valid entity must not have Oak schema diagnostics: ${formatDiagnostics(vscode.languages.getDiagnostics(validDocument.uri))}`
    );

    const invalidDocument = await openEntity(workspacePath, 'Invalid');
    const invalidDiagnostics = await waitForEntityDiagnostics(
        invalidDocument.uri,
        (diagnostics) => diagnostics.length >= 10,
        'multiple Oak entity diagnostics in one file'
    );
    const invalidCodes = new Set(invalidDiagnostics.map((diagnostic) => String(diagnostic.code)));
    assert.ok(
        invalidDiagnostics.every((diagnostic) => diagnostic.source === DIAGNOSTIC_SOURCE),
        `Entity diagnostics must use ${DIAGNOSTIC_SOURCE} as their source.`
    );
    for (const code of ['TS9305', 'TS9308', 'TS9311', 'TS9313', 'TS9314', 'TS9318', 'TS9321', 'TS9322']) {
        assert.ok(
            invalidCodes.has(code) || invalidCodes.has(code.slice(2)),
            `Expected ${code}, got ${Array.from(invalidCodes).join(', ')}`
        );
    }
    assert.ok(
        invalidDiagnostics.every((diagnostic) => diagnostic.range.end.isAfter(diagnostic.range.start)),
        'Every Oak entity diagnostic must point to a concrete source range.'
    );
    const invalidNameDiagnostic = invalidDiagnostics.find((diagnostic) => (
        /^(?:TS)?9305$/u.test(String(diagnostic.code))
    ));
    assert.equal(
        invalidDocument.getText(invalidNameDiagnostic.range),
        'x',
        'Invalid attribute names must be diagnosed at the exact identifier.'
    );
    if (process.env.OAK_MP_XML_TEST_LOCALE) {
        assert.match(invalidDiagnostics[0].message, /[\u3400-\u9fff]/u);
    } else {
        assert.doesNotMatch(invalidDiagnostics[0].message, /[\u3400-\u9fff]/u);
    }

    const missingSchemaDocument = await openEntity(workspacePath, 'MissingSchema');
    await waitForEntityDiagnostics(
        missingSchemaDocument.uri,
        (diagnostics) => diagnostics.some((diagnostic) => /^(?:TS)?9300$/u.test(String(diagnostic.code))),
        'missing Schema diagnostic'
    );
    const cycleDocument = await openEntity(workspacePath, 'CycleA');
    await waitForEntityDiagnostics(
        cycleDocument.uri,
        (diagnostics) => diagnostics.some((diagnostic) => /^(?:TS)?9303$/u.test(String(diagnostic.code))),
        'Schema inheritance cycle diagnostic'
    );
    const conflictDocument = await openEntity(workspacePath, 'Conflict');
    await waitForEntityDiagnostics(
        conflictDocument.uri,
        (diagnostics) => diagnostics.some((diagnostic) => /^(?:TS)?9307$/u.test(String(diagnostic.code))),
        'inherited attribute conflict diagnostic'
    );
    const reverseDocument = await openEntity(workspacePath, 'ReferenceOwner');
    await new Promise((resolve) => setTimeout(resolve, 300));
    assert.deepEqual(
        getEntityDiagnostics(reverseDocument.uri),
        [],
        'A reverse entity array must not require a dynamic entity/entityId pointer pair.'
    );

    const alphaRoot = path.join(workspacePath, 'projects', 'alpha');
    const betaRoot = path.join(workspacePath, 'projects', 'beta');
    const alphaDocument = await openEntity(alphaRoot, 'ProjectEntity');
    await new Promise((resolve) => setTimeout(resolve, 300));
    assert.deepEqual(
        getEntityDiagnostics(alphaDocument.uri),
        [],
        'The valid alpha entity must not inherit beta diagnostics.'
    );
    const betaDocument = await openEntity(betaRoot, 'ProjectEntity');
    await waitForEntityDiagnostics(
        betaDocument.uri,
        (diagnostics) => diagnostics.some((diagnostic) => /^(?:TS)?9305$/u.test(String(diagnostic.code)))
            && diagnostics.some((diagnostic) => /^(?:TS)?9318$/u.test(String(diagnostic.code))),
        'nested beta entity diagnostics'
    );

    const originalInvalid = invalidDocument.getText();
    const fixedInvalid = [
        "import type { EntityDesc, EntityShape, String } from '../entity-runtime';",
        'export interface Schema extends EntityShape { title: String<32>; }',
        "export const entityDesc: EntityDesc<Schema> = { locales: { zh_CN: { attr: { title: '标题' } }, en_US: { attr: { title: 'Title' } } } };",
        '',
    ].join('\n');
    try {
        assert.equal(await replaceDocument(invalidDocument, fixedInvalid), true);
        await waitForEntityDiagnostics(
            invalidDocument.uri,
            (diagnostics) => diagnostics.length === 0,
            'Oak entity diagnostics to clear after an unsaved fix'
        );
    } finally {
        await replaceDocument(invalidDocument, originalInvalid);
    }
    await waitForEntityDiagnostics(
        invalidDocument.uri,
        (diagnostics) => diagnostics.length >= 10,
        'Oak entity diagnostics to return after restoring the invalid source'
    );
    console.log('PASS Oak entity diagnostics cover positive, negative, cross-file, nested-project, and unsaved-edit cases');
}

async function runRealEntityDiagnosticsHostSuite(workspacePath) {
    const entitiesPath = path.join(workspacePath, 'src', 'entities');
    const entityNames = fs.readdirSync(entitiesPath)
        .filter((fileName) => /\.tsx?$/iu.test(fileName) && !/\.d\.ts$/iu.test(fileName))
        .sort();
    assert.ok(entityNames.length > 0, `No direct entities found in ${entitiesPath}.`);
    const documents = [];
    for (const entityName of entityNames) {
        const document = await vscode.workspace.openTextDocument(
            vscode.Uri.file(path.join(entitiesPath, entityName))
        );
        documents.push(document);
        await vscode.window.showTextDocument(document, { preview: true, preserveFocus: true });
    }
    const systemDocument = documents.find((document) => (
        path.basename(document.uri.fsPath).toLowerCase() === 'system.ts'
    ));
    assert.ok(systemDocument, 'TripSlayer System.ts fixture is required.');
    await vscode.window.showTextDocument(systemDocument, { preview: false });
    const originalSource = systemDocument.getText();
    try {
        const invalidSource = 'export const invalidEntity = true;\n';
        assert.equal(await replaceDocument(systemDocument, invalidSource), true);
        await waitForEntityDiagnostics(
            systemDocument.uri,
            (diagnostics) => diagnostics.some((diagnostic) => (
                String(diagnostic.code) === '9300'
            )),
            'TripSlayer entity diagnostics to detect an unsaved missing Schema'
        );
    } finally {
        assert.equal(await replaceDocument(systemDocument, originalSource), true);
    }
    await waitForEntityDiagnostics(
        systemDocument.uri,
        (diagnostics) => diagnostics.length === 0,
        'TripSlayer System.ts diagnostics to clear after restoring valid source'
    );
    await new Promise((resolve) => setTimeout(resolve, 1500));
    const diagnostics = documents.flatMap((document) => (
        getEntityDiagnostics(document.uri).map((diagnostic) => ({
            code: String(diagnostic.code),
            file: path.basename(document.uri.fsPath),
            message: diagnostic.message,
        }))
    ));
    assert.deepEqual(
        diagnostics,
        [],
        `TripSlayer entities must have no Oak diagnostics: ${JSON.stringify(diagnostics)}`
    );
    console.log(`PASS real TripSlayer entity diagnostics (${documents.length} entities, zero TS93xx)`);
}

async function runPerformanceSuite(
    workspacePath: string,
    extensionApi
) {
    const samples: PerformanceSampleMap = new Map();
    const suiteStartedAt = performance.now();
    const pagePath = path.join(workspacePath, 'src', 'pages', 'diagnostics');
    const xmlUri = vscode.Uri.file(path.join(pagePath, 'index.xml'));
    const wxmlUri = vscode.Uri.file(path.join(pagePath, 'index.wxml'));
    const renderUri = vscode.Uri.file(path.join(
        workspacePath,
        'src',
        'components',
        'renderProbe',
        'web.tsx'
    ));

    let xmlDocument;
    await measurePerformance(samples, 'editor.xml.cold-open', async () => {
        xmlDocument = await vscode.workspace.openTextDocument(xmlUri);
        await vscode.window.showTextDocument(xmlDocument, { preview: false });
    });
    await measurePerformance(samples, 'editor.xml.diagnostics-ready', async () => {
        const diagnostics = await waitForDiagnostics(
            xmlUri,
            (current) => current.length > 0,
            'XML performance diagnostics'
        );
        assert.ok(diagnostics.length > 0);
    });

    await samplePerformance(samples, 'editor.xml.component-tag-completion', async () => {
        const labels = await getCompletionLabelsAt(xmlDocument, '<oak');
        assert.ok(labels.includes('oak-card'));
    });
    await waitForCompletion(xmlDocument, '<view><oak-card ', 'currentStep');
    await samplePerformance(
        samples,
        'editor.xml.component-prop-completion',
        async () => {
            const labels = await getCompletionLabelsAt(xmlDocument, '<view><oak-card ');
            assert.ok(labels.includes('cardCount'));
            assert.ok(labels.includes('currentStep'));
        }
    );
    await samplePerformance(samples, 'editor.xml.native-attribute-completion', async () => {
        const labels = await getCompletionLabelsAt(xmlDocument, '<image ');
        assert.ok(labels.includes('mode'));
        assert.ok(labels.includes('src'));
    });
    await samplePerformance(samples, 'editor.xml.native-enum-completion', async () => {
        const labels = await getCompletionLabelsAt(xmlDocument, 'mode="aspect');
        assert.ok(labels.includes('aspectFit'));
    });
    await measurePerformance(samples, 'typescript.project-plugin-warmup', async () => {
        const scriptDocument = await vscode.workspace.openTextDocument(
            vscode.Uri.file(path.join(pagePath, 'index.ts'))
        );
        await vscode.commands.executeCommand(
            'vscode.executeHoverProvider',
            scriptDocument.uri,
            scriptDocument.positionAt(0)
        );
        assert.equal(scriptDocument.languageId, 'typescript');
    });
    await waitForCompletion(xmlDocument, 'hotelGroups.', 'length');
    await samplePerformance(
        samples,
        'editor.xml.expression-completion',
        async () => {
            const labels = await getCompletionLabelsAt(xmlDocument, 'hotelGroups.');
            assert.ok(labels.includes('length'));
            assert.ok(labels.includes('map'));
        }
    );
    const oakCardOffset = xmlDocument.getText().indexOf('<oak-card') + 2;
    await samplePerformance(samples, 'editor.xml.component-hover', async () => {
        const hovers = await vscode.commands.executeCommand(
            'vscode.executeHoverProvider',
            xmlUri,
            xmlDocument.positionAt(oakCardOffset)
        );
        assert.match(getHoverText(hovers), /OakCard|OakComponent/u);
    });
    await samplePerformance(samples, 'editor.xml.component-definition', async () => {
        const definitions = await vscode.commands.executeCommand(
            'vscode.executeDefinitionProvider',
            xmlUri,
            xmlDocument.positionAt(oakCardOffset)
        );
        assert.ok(definitions?.length > 0);
    });
    const currentStepOffset = xmlDocument.getText().indexOf('currentStep') + 2;
    await samplePerformance(samples, 'editor.xml.component-prop-hover', async () => {
        const hovers = await vscode.commands.executeCommand(
            'vscode.executeHoverProvider',
            xmlUri,
            xmlDocument.positionAt(currentStepOffset)
        );
        assert.match(getHoverText(hovers), /currentStep/u);
        assert.match(getHoverText(hovers), /negotiate/u);
    });
    await samplePerformance(samples, 'editor.xml.component-prop-definition', async () => {
        const definitions = await vscode.commands.executeCommand(
            'vscode.executeDefinitionProvider',
            xmlUri,
            xmlDocument.positionAt(currentStepOffset)
        );
        assert.ok(definitions?.length > 0);
        const target = getDefinitionTarget(definitions[0]);
        assert.match(target.uri.fsPath, /oakCard[\\/]index\.ts$/u);
    });
    const countTemplateOffset = xmlDocument.getText().indexOf('{{count') + 3;
    await samplePerformance(samples, 'editor.xml.data-definition', async () => {
        const definitions = await vscode.commands.executeCommand(
            'vscode.executeDefinitionProvider',
            xmlUri,
            xmlDocument.positionAt(countTemplateOffset)
        );
        assert.ok(definitions?.length > 0);
        assert.match(getDefinitionTarget(definitions[0]).uri.fsPath, /diagnostics[\\/]index\.ts$/u);
    });
    const methodTemplateOffset = xmlDocument.getText().indexOf('onConfirm') + 2;
    await samplePerformance(samples, 'editor.xml.method-definition', async () => {
        const definitions = await vscode.commands.executeCommand(
            'vscode.executeDefinitionProvider',
            xmlUri,
            xmlDocument.positionAt(methodTemplateOffset)
        );
        assert.ok(definitions?.length > 0);
        assert.match(getDefinitionTarget(definitions[0]).uri.fsPath, /diagnostics[\\/]index\.ts$/u);
    });
    const styleOffset = xmlDocument.getText().indexOf('importedClass') + 2;
    await samplePerformance(samples, 'editor.xml.less-class-hover', async () => {
        const hovers = await vscode.commands.executeCommand(
            'vscode.executeHoverProvider',
            xmlUri,
            xmlDocument.positionAt(styleOffset)
        );
        assert.match(getHoverText(hovers), /position: absolute/u);
    });
    await samplePerformance(samples, 'editor.xml.less-class-definition', async () => {
        const definitions = await vscode.commands.executeCommand(
            'vscode.executeDefinitionProvider',
            xmlUri,
            xmlDocument.positionAt(styleOffset)
        );
        assert.ok(definitions?.length >= 2);
        assert.match(getDefinitionTarget(definitions[0]).uri.fsPath, /shared\.less$/u);
    });
    const resourceOffset = xmlDocument.getText().indexOf('./assets/photo.png') + 4;
    await samplePerformance(samples, 'editor.xml.resource-definition', async () => {
        const definitions = await vscode.commands.executeCommand(
            'vscode.executeDefinitionProvider',
            xmlUri,
            xmlDocument.positionAt(resourceOffset)
        );
        assert.ok(definitions?.length > 0);
        assert.match(getDefinitionTarget(definitions[0]).uri.fsPath, /photo\.png$/u);
    });
    const templateImportOffset = xmlDocument.getText().indexOf(
        './templates/performance-card.wxml'
    ) + 4;
    await samplePerformance(samples, 'editor.xml.template-import-definition', async () => {
        const definitions = await vscode.commands.executeCommand(
            'vscode.executeDefinitionProvider',
            xmlUri,
            xmlDocument.positionAt(templateImportOffset)
        );
        assert.ok(definitions?.length > 0);
        assert.match(
            getDefinitionTarget(definitions[0]).uri.fsPath,
            /performance-card\.wxml$/u
        );
    });
    const i18nOffset = xmlDocument.getText().indexOf("t('title')") + 3;
    await samplePerformance(samples, 'editor.xml.i18n-hover', async () => {
        const hovers = await vscode.commands.executeCommand(
            'vscode.executeHoverProvider',
            xmlUri,
            xmlDocument.positionAt(i18nOffset)
        );
        assert.match(getHoverText(hovers), /zh_CN/u);
        assert.match(getHoverText(hovers), /en_US/u);
    });
    await samplePerformance(samples, 'editor.xml.i18n-definition', async () => {
        const definitions = await vscode.commands.executeCommand(
            'vscode.executeDefinitionProvider',
            xmlUri,
            xmlDocument.positionAt(i18nOffset)
        );
        assert.ok(definitions?.length >= 2);
        assert.ok(definitions.every((definition) => (
            /locales[\\/].+\.json$/u.test(getDefinitionTarget(definition).uri.fsPath)
        )));
    });
    await samplePerformance(samples, 'editor.xml.formatting', async () => {
        const edits = await vscode.commands.executeCommand(
            'vscode.executeFormatDocumentProvider',
            xmlUri,
            { insertSpaces: true, tabSize: 4 }
        );
        assert.ok(edits?.length > 0);
    }, 3, 1);
    await samplePerformance(samples, 'editor.xml.semantic-tokens', async () => {
        const tokens = await vscode.commands.executeCommand(
            'vscode.provideDocumentSemanticTokens',
            xmlUri
        );
        assert.ok(tokens?.data?.length > 0);
    }, 3, 1);

    let wxmlDocument;
    await measurePerformance(samples, 'editor.wxml.cold-open', async () => {
        wxmlDocument = await vscode.workspace.openTextDocument(wxmlUri);
        await vscode.window.showTextDocument(wxmlDocument, { preview: false });
    });
    await measurePerformance(samples, 'editor.wxml.diagnostics-ready', async () => {
        const diagnostics = await waitForTypeScriptDiagnostics(
            wxmlUri,
            (current) => current.some((diagnostic) => String(diagnostic.code) === 'TS9200'),
            'WXML i18n performance diagnostics'
        );
        assert.ok(diagnostics.some((diagnostic) => String(diagnostic.code) === 'TS9200'));
    });
    await waitForCompletion(wxmlDocument, 'currentStep="n', 'negotiate');
    await samplePerformance(
        samples,
        'editor.wxml.literal-union-completion',
        async () => {
            const labels = await getCompletionLabelsAt(
                wxmlDocument,
                'currentStep="n'
            );
            assert.ok(labels.includes('negotiate'));
        }
    );
    await samplePerformance(samples, 'editor.wxml.wx-key-completion', async () => {
        const labels = await getCompletionLabelsAt(wxmlDocument, 'wx:key="id');
        assert.ok(labels.includes('id'));
    });
    const wxmlItemOffset = wxmlDocument.getText().indexOf('item.id') + 5;
    await samplePerformance(samples, 'editor.wxml.loop-item-hover', async () => {
        const hovers = await vscode.commands.executeCommand(
            'vscode.executeHoverProvider',
            wxmlUri,
            wxmlDocument.positionAt(wxmlItemOffset)
        );
        assert.match(getHoverText(hovers), /id: string/u);
    });
    const wxmlI18nOffset = wxmlDocument.getText().indexOf("t('wxmlTitle')") + 3;
    await samplePerformance(samples, 'editor.wxml.i18n-hover', async () => {
        const hovers = await vscode.commands.executeCommand(
            'vscode.executeHoverProvider',
            wxmlUri,
            wxmlDocument.positionAt(wxmlI18nOffset)
        );
        assert.match(getHoverText(hovers), /WXML/u);
    });
    await samplePerformance(samples, 'editor.wxml.i18n-definition', async () => {
        const definitions = await vscode.commands.executeCommand(
            'vscode.executeDefinitionProvider',
            wxmlUri,
            wxmlDocument.positionAt(wxmlI18nOffset)
        );
        assert.ok(definitions?.length >= 2);
    });
    await samplePerformance(samples, 'editor.wxml.semantic-tokens', async () => {
        const tokens = await vscode.commands.executeCommand(
            'vscode.provideDocumentSemanticTokens',
            wxmlUri
        );
        assert.ok(tokens?.data?.length > 0);
    }, 3, 1);
    const originalWxml = wxmlDocument.getText();
    try {
        for (let index = 0; index < 3; index += 1) {
            assert.equal(
                await replaceDocument(wxmlDocument, `${originalWxml}\n${' '.repeat(index + 1)}`),
                true
            );
            await new Promise((resolve) => setTimeout(resolve, 225));
            await measurePerformance(
                samples,
                'editor.wxml.foreground-completion-during-diagnostics',
                async () => {
                    const labels = await getCompletionLabelsAt(
                        wxmlDocument,
                        'currentStep="n'
                    );
                    assert.ok(labels.includes('negotiate'));
                }
            );
        }
    } finally {
        await replaceDocument(wxmlDocument, originalWxml);
    }

    let renderDocument;
    await measurePerformance(samples, 'editor.render.cold-open', async () => {
        renderDocument = await vscode.workspace.openTextDocument(renderUri);
        await vscode.window.showTextDocument(renderDocument, { preview: false });
    });
    const propsOffset = renderDocument.getText().indexOf('props') + 2;
    await waitForHoverText(
        renderDocument,
        propsOffset,
        (text) => /streamEvents/u.test(text) && /submitHotel/u.test(text),
        'performance render props hover'
    );
    await samplePerformance(samples, 'editor.render.props-hover', async () => {
        const hovers = await vscode.commands.executeCommand(
            'vscode.executeHoverProvider',
            renderUri,
            renderDocument.positionAt(propsOffset)
        );
        const text = getHoverText(hovers);
        assert.match(text, /streamEvents/u);
        assert.match(text, /submitHotel/u);
    });
    await waitForCompletion(renderDocument, 'data.', 'count');
    await samplePerformance(samples, 'editor.render.data-completion', async () => {
        const labels = await getCompletionLabelsAt(renderDocument, 'data.');
        assert.ok(labels.includes('count'));
        assert.ok(labels.includes('summary'));
        assert.ok(labels.includes('disableDownload'));
    });
    await samplePerformance(samples, 'editor.render.method-completion', async () => {
        const labels = await getCompletionLabelsAt(renderDocument, 'methods.');
        assert.ok(labels.includes('setCount'));
        assert.ok(labels.includes('submitHotel'));
    });
    await samplePerformance(samples, 'editor.render.completion-resolve', async () => {
        const position = renderDocument.positionAt(
            renderDocument.getText().indexOf('data.') + 'data.'.length
        );
        const result = await vscode.commands.executeCommand(
            'vscode.executeCompletionItemProvider',
            renderUri,
            position,
            undefined,
            1
        );
        assert.ok(result?.items?.some((item) => (
            (typeof item.label === 'string' ? item.label : item.label?.label) === 'count'
        )));
    }, 3, 1);
    const countOffset = renderDocument.getText().indexOf('data.count') + 6;
    await samplePerformance(samples, 'editor.render.data-hover', async () => {
        const hovers = await vscode.commands.executeCommand(
            'vscode.executeHoverProvider',
            renderUri,
            renderDocument.positionAt(countOffset)
        );
        assert.match(getHoverText(hovers), /count: number/u);
    });
    await samplePerformance(samples, 'editor.render.data-definition', async () => {
        const definitions = await vscode.commands.executeCommand(
            'vscode.executeDefinitionProvider',
            renderUri,
            renderDocument.positionAt(countOffset)
        );
        assert.ok(definitions?.length > 0);
        const target = getDefinitionTarget(definitions[0]);
        assert.match(target.uri.fsPath, /renderProbe[\\/]index\.ts$/u);
    });
    const methodOffset = renderDocument.getText().indexOf('methods.setCount')
        + 'methods.'.length + 2;
    await samplePerformance(samples, 'editor.render.method-definition', async () => {
        const definitions = await vscode.commands.executeCommand(
            'vscode.executeDefinitionProvider',
            renderUri,
            renderDocument.positionAt(methodOffset)
        );
        assert.ok(definitions?.length > 0);
        const target = getDefinitionTarget(definitions[0]);
        assert.match(target.uri.fsPath, /renderProbe[\\/]index\.ts$/u);
    });
    const signatureOffset = renderDocument.getText().indexOf(
        'methods.setCount(data.count)'
    ) + 'methods.setCount('.length;
    await samplePerformance(samples, 'editor.render.signature-help', async () => {
        const signatureHelp = await vscode.commands.executeCommand(
            'vscode.executeSignatureHelpProvider',
            renderUri,
            renderDocument.positionAt(signatureOffset),
            '('
        );
        assert.ok(signatureHelp?.signatures.length > 0);
        assert.match(signatureHelp.signatures[0].label, /value: number/u);
    });
    await samplePerformance(samples, 'editor.render.less-class-completion', async () => {
        const labels = await getCompletionLabelsAt(renderDocument, 'Styles.');
        assert.ok(labels.includes('container'));
        assert.ok(labels.includes('container2'));
        assert.ok(labels.includes('sharedRoot'));
    });
    const renderStyleOffset = renderDocument.getText().indexOf('Styles.container;')
        + 'Styles.'.length + 2;
    await samplePerformance(samples, 'editor.render.less-class-hover', async () => {
        const hovers = await vscode.commands.executeCommand(
            'vscode.executeHoverProvider',
            renderUri,
            renderDocument.positionAt(renderStyleOffset)
        );
        assert.match(getHoverText(hovers), /align-items: center/u);
    });
    await samplePerformance(samples, 'editor.render.less-class-definition', async () => {
        const definitions = await vscode.commands.executeCommand(
            'vscode.executeDefinitionProvider',
            renderUri,
            renderDocument.positionAt(renderStyleOffset)
        );
        assert.ok(definitions?.length >= 2);
        assert.match(getDefinitionTarget(definitions[0]).uri.fsPath, /web\.module\.less$/u);
    });
    const renderI18nOffset = renderDocument.getText().indexOf("t('renderTitle')") + 3;
    await samplePerformance(samples, 'editor.render.i18n-hover', async () => {
        const hovers = await vscode.commands.executeCommand(
            'vscode.executeHoverProvider',
            renderUri,
            renderDocument.positionAt(renderI18nOffset)
        );
        assert.match(getHoverText(hovers), /Render title/u);
        assert.match(getHoverText(hovers), /渲染标题/u);
    });
    await samplePerformance(samples, 'editor.render.i18n-definition', async () => {
        const definitions = await vscode.commands.executeCommand(
            'vscode.executeDefinitionProvider',
            renderUri,
            renderDocument.positionAt(renderI18nOffset)
        );
        assert.ok(definitions?.length >= 2);
    });
    await measurePerformance(samples, 'editor.render.diagnostics-ready', async () => {
        const diagnostics = await waitForTypeScriptDiagnostics(
            renderUri,
            (current) => current.some((diagnostic) => (
                String(diagnostic.code) === '2339'
                && renderDocument.getText(diagnostic.range) === 'missing'
            )),
            'render performance diagnostics'
        );
        assert.equal(
            diagnostics.some((diagnostic) => String(diagnostic.code) === '7006'),
            false
        );
    });

    const alphaXmlDocument = await vscode.workspace.openTextDocument(vscode.Uri.file(path.join(
        workspacePath,
        'projects',
        'alpha',
        'src',
        'pages',
        'home',
        'index.xml'
    )));
    const betaXmlDocument = await vscode.workspace.openTextDocument(vscode.Uri.file(path.join(
        workspacePath,
        'projects',
        'beta',
        'src',
        'pages',
        'home',
        'index.xml'
    )));
    const switchDocuments = [
        xmlDocument,
        wxmlDocument,
        renderDocument,
        alphaXmlDocument,
        betaXmlDocument,
    ];
    let switchIndex = 0;
    await samplePerformance(samples, 'editor.multi-project-file-switch', async () => {
        const document = switchDocuments[switchIndex % switchDocuments.length];
        switchIndex += 1;
        const editor = await vscode.window.showTextDocument(document, { preview: false });
        assert.equal(editor.document.uri.fsPath, document.uri.fsPath);
    }, 10, 2);
    await samplePerformance(samples, 'editor.multi-project-completion', async () => {
        const projectDocument = switchIndex % 2 === 0
            ? alphaXmlDocument
            : betaXmlDocument;
        const projectName = projectDocument === alphaXmlDocument ? 'alpha' : 'beta';
        switchIndex += 1;
        await vscode.window.showTextDocument(projectDocument, { preview: false });
        const labels = await getCompletionLabelsAt(
            projectDocument,
            `<${projectName[0]}`
        );
        assert.ok(labels.includes(`${projectName}-card`));
        assert.equal(labels.includes(`${projectName === 'alpha' ? 'beta' : 'alpha'}-card`), false);
    }, 6, 1);

    const xmlEditor = await vscode.window.showTextDocument(xmlDocument, { preview: false });
    const commandPosition = xmlDocument.positionAt(currentStepOffset);
    xmlEditor.selection = new vscode.Selection(commandPosition, commandPosition);
    await samplePerformance(samples, 'command.show-status', async () => {
        await vscode.commands.executeCommand('oak-assistant.showStatus');
    }, 3, 1);
    await samplePerformance(samples, 'command.show-current-props', async () => {
        await vscode.commands.executeCommand('oak-assistant.showCurrentProps');
    }, 3, 1);
    await samplePerformance(samples, 'command.toggle-component-hover', async () => {
        await vscode.commands.executeCommand('oak-assistant.toggleComponentTagHover');
    }, 4, 0);
    await measurePerformance(samples, 'command.reload-metadata.cold', async () => {
        await vscode.commands.executeCommand('oak-assistant.reloadMetadata');
    });
    await samplePerformance(samples, 'command.reload-metadata.warm', async () => {
        await vscode.commands.executeCommand('oak-assistant.reloadMetadata');
    }, 3, 0);

    const lessDocument = await vscode.workspace.openTextDocument(vscode.Uri.file(path.join(
        pagePath,
        'index.less'
    )));
    const originalLess = lessDocument.getText();
    try {
        await measurePerformance(samples, 'editor.less.cache-refresh', async () => {
            assert.equal(
                await replaceDocument(lessDocument, `${originalLess}\n.missingClass { color: red; }\n`),
                true
            );
            const diagnostics = await waitForDiagnostics(
                xmlUri,
                (current) => !current.some((diagnostic) => (
                    xmlDocument.getText(diagnostic.range) === 'missingClass'
                )),
                'LESS performance cache refresh'
            );
            assert.equal(diagnostics.some((diagnostic) => (
                xmlDocument.getText(diagnostic.range) === 'missingClass'
            )), false);
        });
    } finally {
        await replaceDocument(lessDocument, originalLess);
    }

    const renderIndexDocument = await vscode.workspace.openTextDocument(
        vscode.Uri.file(path.join(
            workspacePath,
            'src',
            'components',
            'renderProbe',
            'index.ts'
        ))
    );
    const componentI18nOffset = renderIndexDocument.getText().indexOf(
        "this.t('componentTitle')"
    ) + 'this.t(\''.length;
    await samplePerformance(samples, 'editor.component-index.i18n-hover', async () => {
        const hovers = await vscode.commands.executeCommand(
            'vscode.executeHoverProvider',
            renderIndexDocument.uri,
            renderIndexDocument.positionAt(componentI18nOffset)
        );
        assert.match(getHoverText(hovers), /Component title/u);
    });
    await samplePerformance(samples, 'editor.component-index.i18n-definition', async () => {
        const definitions = await vscode.commands.executeCommand(
            'vscode.executeDefinitionProvider',
            renderIndexDocument.uri,
            renderIndexDocument.positionAt(componentI18nOffset)
        );
        assert.ok(definitions?.length >= 2);
    });
    const originalRenderIndex = renderIndexDocument.getText();
    try {
        for (let index = 0; index < 3; index += 1) {
            const field = `performanceRefresh${index}`;
            const refreshed = originalRenderIndex.replace(
                'type ProbeData = { count: number; shared: string; streaming: boolean };',
                `type ProbeData = { count: number; shared: string; streaming: boolean; ${field}: boolean };`
            );
            await measurePerformance(samples, 'editor.render.cache-refresh', async () => {
                assert.equal(await replaceDocument(renderIndexDocument, refreshed), true);
                const labels = await waitForCompletion(renderDocument, 'data.', field);
                assert.ok(labels.includes(field));
            });
        }
    } finally {
        await replaceDocument(renderIndexDocument, originalRenderIndex);
    }

    const alphaRenderUri = vscode.Uri.file(path.join(
        workspacePath,
        'projects',
        'alpha',
        'src',
        'components',
        'renderProbe',
        'web.tsx'
    ));
    const alphaRenderDocument = await vscode.workspace.openTextDocument(alphaRenderUri);
    await vscode.window.showTextDocument(alphaRenderDocument, { preview: false });
    await waitForTypeScriptDiagnostics(
        alphaRenderUri,
        (current) => current.some((diagnostic) => (
            String(diagnostic.code) === '9200'
            && alphaRenderDocument.getText(diagnostic.range).includes('missingKey')
        )),
        'alpha i18n diagnostic before performance refresh'
    );
    const alphaLocaleDirectory = path.join(
        path.dirname(alphaRenderUri.fsPath),
        'locales'
    );
    const alphaLocalePaths = ['zh_CN.json', 'en_US.json'].map((fileName) => (
        path.join(alphaLocaleDirectory, fileName)
    ));
    const originalLocales = alphaLocalePaths.map((fileName) => (
        fs.readFileSync(fileName, 'utf8')
    ));
    const originalAlphaRender = alphaRenderDocument.getText();
    try {
        alphaLocalePaths.forEach((fileName, index) => {
            const locale = JSON.parse(originalLocales[index]);
            locale.missingKey = 'available';
            fs.writeFileSync(fileName, JSON.stringify(locale, null, 2), 'utf8');
        });
        await measurePerformance(samples, 'editor.i18n.cache-refresh', async () => {
            assert.equal(
                await replaceDocument(alphaRenderDocument, `${originalAlphaRender}\n`),
                true
            );
            const diagnostics = await waitForTypeScriptDiagnostics(
                alphaRenderUri,
                (current) => !current.some((diagnostic) => (
                    String(diagnostic.code) === '9200'
                    && alphaRenderDocument.getText(diagnostic.range).includes('missingKey')
                )),
                'alpha i18n performance cache refresh'
            );
            assert.equal(diagnostics.some((diagnostic) => (
                String(diagnostic.code) === '9200'
                && alphaRenderDocument.getText(diagnostic.range).includes('missingKey')
            )), false);
        });
    } finally {
        alphaLocalePaths.forEach((fileName, index) => {
            fs.writeFileSync(fileName, originalLocales[index], 'utf8');
        });
        await replaceDocument(alphaRenderDocument, originalAlphaRender);
    }

    recordPerformanceSample(
        samples,
        'suite.total',
        performance.now() - suiteStartedAt
    );
    await new Promise((resolve) => setTimeout(resolve, 250));
    const internalSnapshot = extensionApi.getPerformanceSnapshot();
    assert.equal(internalSnapshot.enabled, true);
    const internalSamples: PerformanceSampleMap = new Map(
        Object.entries(internalSnapshot.samples)
    );
    for (const requiredProbe of [
        'activation.total',
        'metadata.reload',
        'metadata.analysis.cache-miss',
        'typescript.virtual.create',
        'typescript.request.completion.tsserver',
        'decorations.rainbow.update',
        'decorations.style.update',
        'decorations.i18n.update',
        'decorations.i18n.cache-hit',
        'provider.completion.metadata-only',
    ]) {
        assert.ok(
            internalSamples.get(requiredProbe)?.length > 0,
            `Expected internal performance probe ${requiredProbe}.`
        );
    }
    console.log(
        '[oak-perf] suite=oak-assistant fixture_projects=3 '
        + 'generated_components=72 generated_render_files=144 huge_type_fields=5000'
    );
    reportPerformance('external', samples, true);
    reportPerformance('internal', internalSamples);
    const reportPath = process.env.OAK_MP_XML_TEST_PERFORMANCE_REPORT;
    assert.ok(reportPath, 'OAK_MP_XML_TEST_PERFORMANCE_REPORT is required.');
    fs.mkdirSync(path.dirname(reportPath), { recursive: true });
    fs.writeFileSync(reportPath, JSON.stringify({
        schemaVersion: 1,
        generatedAt: new Date().toISOString(),
        environment: {
            node: process.version,
            platform: process.platform,
            vscode: vscode.version,
        },
        fixture: {
            projects: 3,
            generatedComponents: 72,
            generatedRenderFiles: 144,
            hugeTypeFields: 5000,
        },
        external: summarizePerformance(samples),
        internal: summarizePerformance(internalSamples),
        excluded: [{
            operation: 'command.pick-current-prop.quick-pick',
            reason: 'Interactive QuickPick duration is dominated by user input; its completion provider path is benchmarked separately.',
        }],
    }, null, 2), 'utf8');
    console.log(`[oak-perf] report=${reportPath}`);
    console.log('PASS real VS Code complex-workspace performance suite');
}

async function runMultiPlatformConversionHostSuite(workspacePath) {
    const command = 'oak-assistant.convertToMultiPlatform';
    const commands = await vscode.commands.getCommands(true);
    assert.ok(commands.includes(command), `${command} must be registered.`);
    const menu = runtimeRequire('../../../package.json').contributes.menus[
        'explorer/context'
    ].find((item) => item.command === command);
    assert.ok(menu, 'Expected the multi-platform conversion Explorer menu.');
    assert.match(menu.when, /!explorerResourceIsFolder/u);
    assert.match(menu.when, /resourceExtname == '\.ts'/u);
    assert.match(menu.when, /resourceExtname == '\.tsx'/u);
    assert.match(menu.when, /src/u);

    const sourcePath = path.join(workspacePath, 'src', 'utils', 'convertProbe.ts');
    const source = [
        "import helper = require('./helper');",
        'export const value = helper.value;',
        'export default value;',
        '',
    ].join('\n');
    fs.mkdirSync(path.dirname(sourcePath), { recursive: true });
    fs.writeFileSync(sourcePath, source, 'utf8');

    const originalQuickPick = vscode.window.showQuickPick;
    const originalWarning = vscode.window.showWarningMessage;
    const originalInformation = vscode.window.showInformationMessage;
    const picks = [];
    try {
        vscode.window.showQuickPick = async (items, options) => {
            if (options.canPickMany) {
                picks.push('platforms');
                return items.filter((item) => ['web', 'backend'].includes(item.platform));
            }
            picks.push('layout');
            return items.find((item) => item.layout === 'directory');
        };
        vscode.window.showWarningMessage = async (...args) => {
            assert.equal(args[1]?.modal, true, 'Conversion must require explicit confirmation.');
            assert.match(args[0], /convertProbe[\\/]index\.web\.ts/u);
            assert.match(args[0], /convertProbe[\\/]index\.backend\.ts/u);
            return args.at(-1);
        };
        vscode.window.showInformationMessage = async () => undefined;

        const result = await vscode.commands.executeCommand(
            command,
            vscode.Uri.file(sourcePath)
        );
        assert.ok(result, 'The confirmed conversion should return its result.');
        assert.deepEqual(picks, ['platforms', 'layout']);
        const targetDirectory = path.join(path.dirname(sourcePath), 'convertProbe');
        assert.equal(fs.existsSync(sourcePath), false);
        assert.equal(
            fs.readFileSync(path.join(targetDirectory, 'index.web.ts'), 'utf8'),
            [
                "import helper = require('../helper');",
                'export const value = helper.value;',
                'export default value;',
                '',
            ].join('\n')
        );
        assert.equal(
            fs.readFileSync(path.join(targetDirectory, 'index.ts'), 'utf8'),
            "export { default } from './index.backend';\nexport * from './index.backend';\n"
        );
        assert.ok(result.undo, 'The command should return undo information.');
        runtimeRequire('../../src/oak/multi-platform-conversion')
            .revertMultiPlatformConversion(result.undo);
        assert.equal(fs.readFileSync(sourcePath, 'utf8'), source);
        assert.equal(fs.existsSync(targetDirectory), false);
        console.log('PASS multi-platform conversion Explorer command, confirmation, path rewrite, and undo');
    } finally {
        vscode.window.showQuickPick = originalQuickPick;
        vscode.window.showWarningMessage = originalWarning;
        vscode.window.showInformationMessage = originalInformation;
        fs.rmSync(path.join(path.dirname(sourcePath), 'convertProbe'), {
            force: true,
            recursive: true,
        });
        if (!fs.existsSync(sourcePath)) {
            fs.writeFileSync(sourcePath, source, 'utf8');
        }
    }
}

async function runCreateOakComponentHostSuite(workspacePath, extensionApi) {
    const command = 'oak-assistant.createOakComponent';
    const convertPageConfigCommand = 'oak-assistant.convertLegacyPageConfig';
    const commands = await vscode.commands.getCommands(true);
    assert.ok(commands.includes(command), `${command} must be registered.`);
    assert.ok(
        commands.includes(convertPageConfigCommand),
        `${convertPageConfigCommand} must be registered.`
    );

    const contextKeyInfo = await vscode.commands.executeCommand('getContextKeyInfo');
    const registeredContextKeys = new Set(
        contextKeyInfo.map((item) => item.key)
    );
    assert.ok(registeredContextKeys.has('explorerResourceIsFolder'));
    const packageJson = runtimeRequire('../../../package.json');
    const convertMenu = packageJson.contributes.menus['explorer/context'].find(
        (item) => item.command === convertPageConfigCommand
    );
    assert.ok(convertMenu, 'Expected the page config conversion Explorer menu.');
    assert.doesNotMatch(
        convertMenu.when,
        /\bexplorerResourceIsFile\b/u,
        'Explorer menu conditions must not use the unregistered explorerResourceIsFile context key.'
    );
    await runMultiPlatformConversionHostSuite(workspacePath);

    const componentsPath = path.join(workspacePath, 'src', 'components');
    const rootContext = extensionApi.resolveOakComponentCreationTarget(componentsPath);
    assert.equal(rootContext.projectRoot, workspacePath);
    assert.equal(rootContext.sourceKind, 'components');
    assert.equal(
        extensionApi.resolveOakComponentCreationTarget(
            path.join(workspacePath, 'src', 'entities')
        ),
        undefined
    );

    const rootCandidates = await extensionApi.discoverOakEntityCandidates(rootContext);
    assert.equal(rootCandidates[0].entityName, undefined);
    assert.ok(rootCandidates.some((candidate) => candidate.entityName === 'base'));
    assert.ok(rootCandidates.some((candidate) => candidate.entityName === 'rootDependencyA'));
    assert.ok(rootCandidates.some((candidate) => candidate.entityName === 'rootDependencyB'));

    const explorerUri = vscode.Uri.file(componentsPath);
    let explorerInvocationSettled = false;
    const explorerInvocation = vscode.commands.executeCommand(
        command,
        explorerUri,
        [explorerUri]
    ).finally(() => {
        explorerInvocationSettled = true;
    });
    await new Promise((resolve) => setTimeout(resolve, 250));
    const openedComponentPathInput = !explorerInvocationSettled;
    if (openedComponentPathInput) {
        await vscode.commands.executeCommand('workbench.action.closeQuickOpen');
        await explorerInvocation;
    }
    assert.equal(
        openedComponentPathInput,
        true,
        'Explorer invocation must open the component path input instead of treating selectedUris as a creation request.'
    );

    const createResult = await vscode.commands.executeCommand(
        command,
        vscode.Uri.file(componentsPath),
        {
            componentPath: 'mobile/upsert',
            entityName: 'rootDependencyB',
            isList: false,
            platforms: ['webPc', 'miniProgram', 'native', 'desktop'],
        }
    );
    assert.ok(createResult, 'Expected component creation to return a result.');
    const componentPath = path.join(componentsPath, 'mobile', 'upsert');
    const expectedFiles = [
        'index.ts',
        'index.config.ts',
        'locales',
        'web.pc.tsx',
        'web.pc.module.less',
        'index.xml',
        'index.less',
        'render.native.tsx',
        'render.native.scss',
        'render.desktop.tsx',
        'render.desktop.module.less',
    ];
    assert.deepEqual(
        fs.readdirSync(componentPath).sort(),
        expectedFiles.slice().sort()
    );
    assert.match(
        fs.readFileSync(path.join(componentPath, 'index.ts'), 'utf8'),
        /entity: 'rootDependencyB'[\s\S]*isList: false/u
    );
    assert.match(
        fs.readFileSync(path.join(componentPath, 'index.config.ts'), 'utf8'),
        /CreateComponentConfig[\s\S]*mp: \{\}/u
    );
    for (const renderFile of [
        'web.pc.tsx',
        'render.native.tsx',
        'render.desktop.tsx',
    ]) {
        const renderSource = fs.readFileSync(path.join(componentPath, renderFile), 'utf8');
        assert.match(
            renderSource,
            /export default function MobileUpsert\(props\)/u
        );
        assert.match(renderSource, /const \{ t \} = props\.methods;/u);
        assert.match(renderSource, /t\('title'\)/u);
    }
    assert.match(
        fs.readFileSync(path.join(componentPath, 'index.xml'), 'utf8'),
        /\{\{t\('title'\)\}\}/u
    );
    for (const locale of ['zh_CN', 'en_US']) {
        assert.deepEqual(
            JSON.parse(fs.readFileSync(
                path.join(componentPath, 'locales', `${locale}.json`),
                'utf8'
            )),
            { title: 'MobileUpsert' }
        );
    }

    const generatedRenderDocument = await vscode.workspace.openTextDocument(
        path.join(componentPath, 'web.pc.tsx')
    );
    const generatedRenderTitleOffset = generatedRenderDocument.getText().indexOf("'title'") + 2;
    await waitForHoverText(
        generatedRenderDocument,
        generatedRenderTitleOffset,
        (text) => text.includes('zh_CN: MobileUpsert') && text.includes('en_US: MobileUpsert'),
        'generated component Render i18n hover'
    );
    const generatedXmlDocument = await vscode.workspace.openTextDocument(
        path.join(componentPath, 'index.xml')
    );
    const generatedXmlTitleOffset = generatedXmlDocument.getText().indexOf("'title'") + 2;
    await waitForHoverText(
        generatedXmlDocument,
        generatedXmlTitleOffset,
        (text) => text.includes('zh_CN: MobileUpsert') && text.includes('en_US: MobileUpsert'),
        'generated component XML i18n hover'
    );

    const pageResult = await vscode.commands.executeCommand(
        command,
        vscode.Uri.file(path.join(workspacePath, 'src', 'pages')),
        {
            componentPath: 'generated/detail',
            platforms: ['webPc'],
        }
    );
    assert.ok(pageResult, 'Expected page creation to return a result.');
    const pagePath = path.join(workspacePath, 'src', 'pages', 'generated', 'detail');
    assert.match(
        fs.readFileSync(path.join(pagePath, 'index.config.ts'), 'utf8'),
        /CreatePageConfig/u
    );
    assert.doesNotMatch(
        fs.readFileSync(path.join(pagePath, 'index.ts'), 'utf8'),
        /entity:/u
    );
    assert.doesNotMatch(
        fs.readFileSync(path.join(pagePath, 'index.ts'), 'utf8'),
        /isList:/u
    );
    assert.ok(fs.existsSync(path.join(pagePath, 'locales', 'zh_CN.json')));
    assert.ok(fs.existsSync(path.join(pagePath, 'locales', 'en_US.json')));

    const legacyPageDirectory = path.join(
        workspacePath,
        'src',
        'pages',
        'frontend',
        'legacyConfig'
    );
    fs.mkdirSync(legacyPageDirectory, { recursive: true });
    const legacyPageJsonPath = path.join(legacyPageDirectory, 'index.json');
    const legacyPageJson = [
        '{',
        '    "path": "/legacy/:id",',
        '    "enablePullDownRefresh": false,',
        '    "usingComponents": {',
        '        "legacy-card": "@project/components/legacy/card/index"',
        '    }',
        '}',
        '',
    ].join('\n');
    fs.writeFileSync(legacyPageJsonPath, legacyPageJson, 'utf8');
    const conversionTarget = extensionApi.resolveLegacyPageConfigTarget(legacyPageJsonPath);
    assert.equal(conversionTarget.projectRoot, workspacePath);
    const conversionResult = await vscode.commands.executeCommand(
        convertPageConfigCommand,
        vscode.Uri.file(legacyPageJsonPath)
    );
    assert.ok(conversionResult, 'Expected legacy page config conversion to return a result.');
    const convertedPageConfigPath = path.join(legacyPageDirectory, 'index.config.ts');
    assert.equal(fs.readFileSync(legacyPageJsonPath, 'utf8'), legacyPageJson);
    const convertedPageConfig = fs.readFileSync(convertedPageConfigPath, 'utf8');
    assert.match(convertedPageConfig, /CreatePageConfig/u);
    assert.match(convertedPageConfig, /path: '\/legacy\/:id'/u);
    assert.match(convertedPageConfig, /enablePullDownRefresh: false/u);
    assert.match(convertedPageConfig, /"legacy-card"/u);
    const secondConversion = await vscode.commands.executeCommand(
        convertPageConfigCommand,
        vscode.Uri.file(legacyPageJsonPath)
    );
    assert.equal(secondConversion, undefined);
    assert.equal(fs.readFileSync(convertedPageConfigPath, 'utf8'), convertedPageConfig);

    const nestedProjectRoot = path.join(workspacePath, 'projects', 'alpha');
    const nestedPageDirectory = path.join(
        nestedProjectRoot,
        'src',
        'pages',
        'frontend',
        'invite',
        'landing'
    );
    fs.mkdirSync(nestedPageDirectory, { recursive: true });
    const nestedPageJsonPath = path.join(nestedPageDirectory, 'index.json');
    fs.writeFileSync(
        nestedPageJsonPath,
        '{\n    "navigationBarTitleText": "Invite"\n}\n',
        'utf8'
    );
    const nestedConversionTarget = extensionApi.resolveLegacyPageConfigTarget(
        nestedPageJsonPath
    );
    assert.equal(nestedConversionTarget.projectRoot, nestedProjectRoot);
    const nestedConversionResult = await vscode.commands.executeCommand(
        convertPageConfigCommand,
        vscode.Uri.file(nestedPageJsonPath)
    );
    assert.ok(
        nestedConversionResult,
        'Expected conversion to work when VS Code opens the parent multi-project directory.'
    );
    assert.ok(fs.existsSync(path.join(nestedPageDirectory, 'index.config.ts')));

    for (const project of ['alpha', 'beta']) {
        const projectComponentsPath = path.join(
            workspacePath,
            'projects',
            project,
            'src',
            'components'
        );
        const context = extensionApi.resolveOakComponentCreationTarget(
            projectComponentsPath
        );
        assert.equal(
            context.projectRoot,
            path.join(workspacePath, 'projects', project)
        );
        const candidates = await extensionApi.discoverOakEntityCandidates(context);
        const names = candidates.map((candidate) => candidate.entityName).filter(Boolean);
        assert.ok(names.includes(`${project}DependencyA`));
        assert.ok(names.includes(`${project}DependencyB`));
        assert.equal(
            names.includes(`${project === 'alpha' ? 'beta' : 'alpha'}DependencyA`),
            false
        );
        assert.equal(names.includes('rootDependencyA'), false);
    }
    console.log('PASS real VS Code Oak component creation command and project isolation');
}

async function run() {
    const workspacePath = process.env.OAK_MP_XML_TEST_WORKSPACE;
    assert.ok(workspacePath, 'OAK_MP_XML_TEST_WORKSPACE is required.');

    const extension = vscode.extensions.getExtension(EXTENSION_ID);
    assert.ok(extension, `${EXTENSION_ID} was not loaded in the Extension Host.`);
    assert.equal(
        extension.packageJSON.version,
        runtimeRequire('../../../package.json').version
    );
    assert.equal(
        extension.packageJSON.repository?.url,
        'https://github.com/pqcqaq/oak-assistant-new'
    );
    await extension.activate();
    assert.equal(extension.isActive, true);
    if (process.env.OAK_RUNTIME_CONTEXT_HOST_TEST === '1') {
        await assertRuntimeContextCurrentUserTypes(workspacePath);
        return;
    }
    const oakCliSearchPaths = [extension.extensionPath];
    const oakCliPublicExports = [
        'render-types/runtime',
        'render-types/runtime/tsserverPlugin',
        'component-reuse/runtime',
        'component-reuse/runtime/compilerPlugin',
        'wechat-mp/runtime',
        'wechat-mp/shared/component-properties',
        'wechat-mp/shared/native-components',
        'wechat-mp/shared/less-classes',
        'wechat-mp/shared/template-checks',
        'wechat-mp/shared/wxml-parser',
        'wechat-mp/shared/wxml-tags',
    ];
    oakCliPublicExports.forEach((exportPath) => {
        const resolved = runtimeRequire.resolve(
            `@xuchangzju/oak-cli/${exportPath}`,
            { paths: oakCliSearchPaths }
        ).replace(/\\/gu, '/');
        assert.match(
            resolved,
            /\/lib\//u,
            `${exportPath} must resolve to Oak CLI compiled lib output.`
        );
    });
    assert.throws(
        () => runtimeRequire.resolve(
            '@xuchangzju/oak-cli/wechat-mp/shared/internal/less-classes',
            { paths: oakCliSearchPaths }
        ),
        (error) => {
            assert.equal(
                (error as { code?: string }).code,
                'ERR_PACKAGE_PATH_NOT_EXPORTED'
            );
            return true;
        },
        'Oak CLI shared internal modules must not be package exports.'
    );
    console.log('PASS Oak CLI public WXML APIs resolve from lib output');
    const extensionApi = runtimeRequire('../../extension').__test;
    const requestedLocale = process.env.OAK_MP_XML_TEST_LOCALE;
    if (requestedLocale) {
        extensionApi.initializeI18n(requestedLocale);
        const { configureOakTypeScriptPlugin } = runtimeRequire(
            '../../src/support/typescript-compatibility'
        );
        await configureOakTypeScriptPlugin(vscode);
    }
    const expectedLocale = /^zh(?:[-_]|$)/iu.test(requestedLocale || vscode.env.language)
        ? 'zh_CN'
        : 'en_US';
    assert.equal(extensionApi.getLocale(), expectedLocale);
    console.log(
        `PASS extension locale follows requested/VS Code language (${
            requestedLocale || vscode.env.language
        } -> ${expectedLocale})`
    );
    if (expectedLocale === 'zh_CN') {
        const { showTypeScriptCompatibilityWarning } = runtimeRequire(
            '../../src/support/typescript-compatibility'
        );
        const warningCalls = [];
        await showTypeScriptCompatibilityWarning({
            commands: {
                executeCommand() {
                    return Promise.resolve(undefined);
                },
            },
            window: {
                showWarningMessage(...args) {
                    warningCalls.push(args);
                    return Promise.resolve(undefined);
                },
            },
        }, {
            enabled: false,
            isTypeScript7: true,
            version: '7.0.0',
        });
        assert.match(warningCalls[0][0], /最低要求 TypeScript 7\.1（当前：7\.0\.0）。请升级编辑器的 TypeScript SDK/u);
        assert.deepEqual(warningCalls[0].slice(1), [
            '打开 TypeScript 设置',
        ]);
    }

    if (process.env.OAK_MP_XML_TEST_REAL_ENTITIES === '1') {
        await runRealEntityDiagnosticsHostSuite(workspacePath);
        return;
    }

    if (
        process.env.OAK_MP_XML_TEST_MULTI_PROJECT === '1'
        && process.env.OAK_MP_XML_TEST_PERFORMANCE !== '1'
        && !process.env.OAK_MP_XML_TEST_DOCUMENT
    ) {
        await runCreateOakComponentHostSuite(workspacePath, extensionApi);
    }

    if (
        process.env.OAK_MP_XML_TEST_PERFORMANCE !== '1'
        && process.env.OAK_MP_XML_TEST_TYPESCRIPT_FALLBACK !== '1'
        && !process.env.OAK_MP_XML_TEST_DOCUMENT
    ) {
        await runEntityDiagnosticsHostSuite(workspacePath);
    }

    if (process.env.OAK_MP_XML_TEST_PERFORMANCE === '1') {
        await runPerformanceSuite(workspacePath, extensionApi);
        return;
    }

    if (process.env.OAK_MP_XML_TEST_MULTI_PROJECT === '1') {
        const nestedDebugConfiguration = vscode.workspace.getConfiguration(
            'oak-assistant'
        );
        await nestedDebugConfiguration.update(
            'debug.enabled',
            true,
            vscode.ConfigurationTarget.Workspace
        );
        const multiProjectCases = [
            { project: 'alpha', other: 'beta' },
            { project: 'beta', other: 'alpha' },
        ];
        for (const { project, other } of multiProjectCases) {
            const document = await vscode.workspace.openTextDocument(
                vscode.Uri.file(path.join(
                    workspacePath,
                    'projects',
                    project,
                    'src',
                    'pages',
                    'home',
                    'index.xml'
                ))
            );
            await vscode.window.showTextDocument(document, { preview: false });
            const labels = await waitForCompletion(
                document,
                `<${project[0]}`,
                `${project}-card`
            );
            assert.ok(labels.includes(`${project}-child`));
            assert.equal(
                labels.includes(`${other}-card`),
                false,
                `Metadata from ${other} must not leak into the ${project} project.`
            );
            const childTagOffset = document.getText().indexOf(`${project}-child`) + 2;
            const childTagHovers = await vscode.commands.executeCommand(
                'vscode.executeHoverProvider',
                document.uri,
                document.positionAt(childTagOffset)
            );
            const childHoverText = getHoverText(childTagHovers);
            assert.match(childHoverText, /OakComponent|title: string|dependencyOnly/u);
            const childDefinitions = await vscode.commands.executeCommand(
                'vscode.executeDefinitionProvider',
                document.uri,
                document.positionAt(childTagOffset)
            );
            assert.ok(childDefinitions?.length, `Expected ${project}-child definition.`);
            const localChildPath = path.join(
                workspacePath,
                'projects',
                project,
                'src',
                'components',
                'child',
                'index.ts'
            );
            assert.ok(
                childDefinitions.some((definition) => (
                    path.normalize(getDefinitionTarget(definition).uri.fsPath).toLowerCase()
                    === path.normalize(localChildPath).toLowerCase()
                )),
                `Configured @project component must override cached dependency metadata: ${(
                    childDefinitions || []
                ).map((definition) => getDefinitionTarget(definition).uri.fsPath).join(', ')}`
            );

            const virtualCode = 'const debugProjectRoot = true;\n';
            const virtualFileName = path.join(
                path.dirname(document.uri.fsPath),
                'index.__oak_xml.tsx'
            );
            const artifacts = extensionApi.writeProjectDebugArtifacts(
                document,
                {
                    code: virtualCode,
                    fileName: virtualFileName,
                    sourceMap: {
                        mappings: [],
                        toGeneratedOffset() { return undefined; },
                        toSourceRange() { return undefined; },
                    },
                },
                virtualCode
            );
            assert.equal(
                path.normalize(artifacts.outputFilePath).toLowerCase(),
                path.normalize(path.join(
                    workspacePath,
                    'projects',
                    project,
                    'node_modules',
                    '.cache',
                    'oak-mp-debug',
                    'src',
                    'pages',
                    'home',
                    'index.__oak_xml.tsx'
                )).toLowerCase()
            );
            assert.equal(fs.existsSync(artifacts.outputFilePath), true);
            assert.equal(fs.existsSync(artifacts.mapFilePath), true);

            const nestedRenderPath = path.join(
                workspacePath,
                'projects',
                project,
                'src',
                'components',
                'renderProbe',
                'web.tsx'
            );
            const nestedRenderUri = vscode.Uri.file(nestedRenderPath);
            assert.equal(
                vscode.languages.getDiagnostics(nestedRenderUri)
                    .some((diagnostic) => String(diagnostic.code) === '9200'),
                false,
                `${project} render i18n diagnostics must not be published before the render is opened.`
            );
            const nestedRenderDocument = await vscode.workspace.openTextDocument(
                nestedRenderUri
            );
            await vscode.window.showTextDocument(nestedRenderDocument, { preview: false });
            const nestedI18nDiagnostics = await waitForTypeScriptDiagnostics(
                nestedRenderUri,
                (diagnostics) => diagnostics.some((diagnostic) => (
                    String(diagnostic.code) === '9200'
                    && nestedRenderDocument.getText(diagnostic.range).includes('t(')
                )),
                `${project} render i18n diagnostics`
            );
            const expectedMissingKey = project === 'alpha' ? 'betaOnly' : 'alphaOnly';
            assert.ok(
                nestedI18nDiagnostics.some((diagnostic) => (
                    String(diagnostic.code) === '9200'
                    && nestedRenderDocument.getText(diagnostic.range).includes(expectedMissingKey)
                    && diagnostic.severity === vscode.DiagnosticSeverity.Warning
                )),
                `Expected ${project} render to warn about ${expectedMissingKey}.`
            );
            assert.ok(
                nestedI18nDiagnostics.some((diagnostic) => (
                    String(diagnostic.code) === '9200'
                    && nestedRenderDocument.getText(diagnostic.range).includes('missingKey')
                )),
                `Expected ${project} render to warn about missingKey.`
            );
            assert.equal(
                nestedI18nDiagnostics.some((diagnostic) => (
                    String(diagnostic.code) === '9200'
                    && nestedRenderDocument.getText(diagnostic.range).includes(`${project}Only`)
                )),
                false,
                `${project} render own i18n key must be valid.`
            );
            if (expectedLocale === 'zh_CN') {
                const missingDiagnostic = nestedI18nDiagnostics.find((diagnostic) => (
                    String(diagnostic.code) === '9200'
                ));
                assert.match(missingDiagnostic.message, /未找到 i18n key/u);
            }
            const sharedHover = await waitForHoverText(
                nestedRenderDocument,
                nestedRenderDocument.getText().indexOf("t('shared')") + "t('".length,
                (text) => /zh_CN:.*shared/iu.test(text) && /en_US:.*shared en/iu.test(text),
                `${project} render i18n hover`
            );
            assert.match(sharedHover, /zh_CN:/u);
            assert.match(sharedHover, /en_US:/u);
            assert.match(
                sharedHover,
                /\[(?:zh_CN|en_US):[^\]]+\]\((?:file|command):/u
            );
            assert.match(
                sharedHover,
                /\) {2}\r?\n\[(?:zh_CN|en_US):/u,
                'Each i18n locale value must render on its own hover line.'
            );
            if (project === 'alpha') {
                const renderFunctionHover = await waitForHoverText(
                    nestedRenderDocument,
                    nestedRenderDocument.getText().indexOf("t('shared')") + 1,
                    (text) => /t\(key: string/iu.test(text),
                    'Render t default TypeScript hover'
                );
                assert.doesNotMatch(renderFunctionHover, /\[(?:zh_CN|en_US):/u);
                const componentDocument = await vscode.workspace.openTextDocument(
                    vscode.Uri.file(path.join(
                        workspacePath,
                        'projects',
                        project,
                        'src',
                        'components',
                        'renderProbe',
                        'index.ts'
                    ))
                );
                await vscode.window.showTextDocument(componentDocument, { preview: false });
                const componentFunctionHover = await waitForHoverText(
                    componentDocument,
                    componentDocument.getText().indexOf("this.t('shared')") + 'this.'.length,
                    (text) => /t\(key: string/iu.test(text),
                    'OakComponent this.t default TypeScript hover'
                );
                assert.doesNotMatch(componentFunctionHover, /\[(?:zh_CN|en_US):/u);
                const componentTranslationOffset = componentDocument.getText()
                    .indexOf("this.t('shared')") + "this.t('".length;
                const componentTranslationHover = await waitForHoverText(
                    componentDocument,
                    componentTranslationOffset,
                    (text) => /\[(?:zh_CN|en_US):[^\]]+\]\((?:file|command):/u.test(text),
                    'OakComponent this.t i18n hover'
                );
                assert.match(
                    componentTranslationHover,
                    /\[(?:zh_CN|en_US):[^\]]+\]\((?:file|command):/u
                );
                assert.match(
                    componentTranslationHover,
                    /\) {2}\r?\n\[(?:zh_CN|en_US):/u,
                    'Each this.t i18n locale value must render on its own hover line.'
                );
                const componentTranslationDefinitions = await vscode.commands.executeCommand(
                    'vscode.executeDefinitionProvider',
                    componentDocument.uri,
                    componentDocument.positionAt(componentTranslationOffset)
                );
                assert.ok(
                    (componentTranslationDefinitions || []).some((definition) => (
                        getDefinitionTarget(definition).uri.fsPath.toLowerCase().endsWith(
                            path.join('renderProbe', 'locales', 'zh_CN.json')
                                .toLowerCase()
                        )
                    )),
                    'Expected OakComponent this.t definition to target the locale JSON field.'
                );
                const componentTranslationLinkRanges = await extensionApi.createI18nLinkRanges(
                    vscode,
                    componentDocument
                );
                assert.ok(
                    componentTranslationLinkRanges.some((range) => (
                        componentDocument.getText(range) === 'shared'
                        && componentDocument.offsetAt(range.start) === componentTranslationOffset
                    )),
                    'Expected OakComponent this.t to receive the default link underline range.'
                );
                const sharedOffset = nestedRenderDocument.getText().indexOf("t('shared')") + "t('".length;
                const sharedDefinitions = await vscode.commands.executeCommand(
                    'vscode.executeDefinitionProvider',
                    nestedRenderDocument.uri,
                    nestedRenderDocument.positionAt(sharedOffset)
                );
                assert.ok(
                    (sharedDefinitions || []).some((definition) => (
                        getDefinitionTarget(definition).uri.fsPath.toLowerCase().endsWith(
                            path.join('renderProbe', 'locales', 'zh_CN.json')
                                .toLowerCase()
                        )
                        && getDefinitionTarget(definition).range
                    )),
                    `Expected render i18n hover definition to target the locale JSON field: ${(
                        sharedDefinitions || []
                    ).map((definition) => getDefinitionTarget(definition).uri.fsPath).join(', ')}`
                );
                const sharedLinkRanges = await extensionApi.createI18nLinkRanges(
                    vscode,
                    nestedRenderDocument
                );
                assert.ok(
                    sharedLinkRanges.some((range) => (
                        nestedRenderDocument.getText(range) === 'shared'
                        && nestedRenderDocument.offsetAt(range.start) === sharedOffset
                    )),
                    'Expected render i18n call to receive the default link underline range.'
                );
            }
            if (project === 'alpha') {
                const localePath = path.join(
                    workspacePath,
                    'projects',
                    project,
                    'src',
                    'components',
                    'renderProbe',
                    'locales',
                    'zh_CN.json'
                );
                const originalLocale = fs.readFileSync(localePath, 'utf8');
                try {
                    fs.writeFileSync(
                        localePath,
                        JSON.stringify({
                            shared: 'alpha shared',
                            alphaOnly: 'alpha only',
                            betaOnly: 'now available',
                            missingKey: 'now available',
                        }, null, 2),
                        'utf8'
                    );
                    const originalRenderSource = nestedRenderDocument.getText();
                    assert.equal(
                        await replaceDocument(
                            nestedRenderDocument,
                            `${originalRenderSource}\n`
                        ),
                        true
                    );
                    const refreshedI18nDiagnostics = await waitForTypeScriptDiagnostics(
                        nestedRenderUri,
                        (diagnostics) => !diagnostics.some((diagnostic) => (
                            String(diagnostic.code) === '9200'
                            && nestedRenderDocument.getText(diagnostic.range).includes('missingKey')
                        )),
                        'alpha render i18n cache refresh'
                    );
                    assert.equal(
                        refreshedI18nDiagnostics.some((diagnostic) => (
                            String(diagnostic.code) === '9200'
                            && nestedRenderDocument.getText(diagnostic.range).includes('missingKey')
                        )),
                        false
                    );
                    await replaceDocument(nestedRenderDocument, originalRenderSource);
                } finally {
                    fs.writeFileSync(localePath, originalLocale, 'utf8');
                }
            }
            const nestedRenderHoverText = await waitForHoverText(
                nestedRenderDocument,
                nestedRenderDocument.getText().indexOf('props') + 2,
                (text) => /nestedValue/u.test(text),
                `${project} nested render props injection`
            );
            assert.match(
                nestedRenderHoverText,
                /nestedValue/u,
                `Expected nested render props injection, got: ${nestedRenderHoverText}`
            );
            const nestedRenderDebugPath = path.join(
                workspacePath,
                'projects',
                project,
                'node_modules',
                '.cache',
                'oak-render-debug',
                'src',
                'components',
                'renderProbe',
                'web.__oak_render.tsx'
            );
            await waitForFile(
                nestedRenderDebugPath,
                `${project} nested render debug virtual TSX`
            );
            assert.equal(
                fs.existsSync(path.join(
                    workspacePath,
                    'node_modules',
                    '.cache',
                    'oak-render-debug',
                    'projects',
                    project,
                    'src',
                    'components',
                    'renderProbe',
                    'web.__oak_render.tsx'
                )),
                false,
                'Nested render debug output must not leak to the parent workspace cache.'
            );
        }
        await nestedDebugConfiguration.update(
            'debug.enabled',
            false,
            vscode.ConfigurationTarget.Workspace
        );
        console.log('PASS nested Oak projects keep metadata and debug artifacts scoped inside each project');
    }

    if (process.env.OAK_MP_XML_TEST_TYPESCRIPT_FALLBACK === '1') {
        const compatibility = await extensionApi.detectTypeScriptCompatibility(vscode);
        assert.equal(compatibility.enabled, false);
        assert.equal(compatibility.isTypeScript7, true);
        const document = await vscode.workspace.openTextDocument(
            vscode.Uri.file(path.join(
                workspacePath,
                'src',
                'pages',
                'diagnostics',
                'index.xml'
            ))
        );
        await vscode.window.showTextDocument(document, { preview: false });
        const completions = await getCompletionLabelsAt(document, '<oak-card ');
        assert.ok(completions.includes('legacyOnly'));
        assert.ok(completions.includes('oakPath'));
        assert.equal(completions.includes('oakValue'), false);
        const tagOffset = document.getText().indexOf('<oak-card') + 2;
        const hovers = await vscode.commands.executeCommand(
            'vscode.executeHoverProvider',
            document.uri,
            document.positionAt(tagOffset)
        );
        const hoverText = getHoverText(hovers);
        assert.match(hoverText, /OakComponent/u);
        assert.match(hoverText, /legacyOnly/u);
        assert.match(hoverText, /oakPath/u);
        assert.doesNotMatch(hoverText, /OakTemplateComponent/u);
        await new Promise((resolve) => setTimeout(resolve, 350));
        assert.equal(
            fs.existsSync(path.join(
                workspacePath,
                'node_modules',
                '.cache',
                'oak-mp-debug'
            )),
            false,
            'TypeScript 7 fallback must not emit unchecked virtual artifacts.'
        );
        console.log('PASS TypeScript 7 keeps metadata completion and hover fallback');
        console.log('PASS TypeScript 7 fallback skips virtual debug artifacts');
        return;
    }

    const existingDocument = process.env.OAK_MP_XML_TEST_DOCUMENT;
    if (!existingDocument) {
        const protocolScriptPath = path.join(
            workspacePath,
            'src',
            'pages',
            'diagnostics',
            'index.ts'
        );
        const protocolScript = await vscode.workspace.openTextDocument(
            vscode.Uri.file(protocolScriptPath)
        );
        await vscode.commands.executeCommand(
            'vscode.executeHoverProvider',
            protocolScript.uri,
            protocolScript.positionAt(0)
        );
        const directVirtualCode = [
            'const room = {} as { imageUrl: string; name: string };',
            'room.',
            'export {};',
        ].join('\n');
        const directTsResponse = await vscode.commands.executeCommand(
            'typescript.tsserverRequest',
            '_oak:miniProgramTemplate',
            {
                kind: 'completion',
                position: directVirtualCode.indexOf('room.') + 'room.'.length,
                projectRootPath: workspacePath,
                scriptFileName: protocolScriptPath,
                virtualCode: directVirtualCode,
                virtualFileName: path.join(
                    path.dirname(protocolScriptPath),
                    'protocol.__oak_wxml.tsx'
                ),
            },
            { isAsync: true }
        );
        assert.ok(directTsResponse, 'Oak tsserver request should return a response.');
        assert.ok(
            directTsResponse.body?.entries?.some((entry) => entry.name === 'imageUrl'),
            'Oak tsserver completion should include imageUrl.'
        );
        console.log('PASS Oak TypeScript server protocol handler is registered');
    }

    if (
        process.env.OAK_MP_XML_TEST_TYPESCRIPT_FALLBACK !== '1'
        && !existingDocument
    ) {
        const renderPath = path.join(
            workspacePath,
            'src',
            'components',
            'renderProbe',
            'web.tsx'
        );
        const renderDocument = await vscode.workspace.openTextDocument(
            vscode.Uri.file(renderPath)
        );
        await vscode.window.showTextDocument(renderDocument, { preview: false });
        const propsHover = await vscode.commands.executeCommand(
            'vscode.executeHoverProvider',
            renderDocument.uri,
            renderDocument.positionAt(renderDocument.getText().indexOf('props') + 2)
        );
        const propsHoverText = getHoverText(propsHover);
        for (const field of [
            'data',
            'count',
            'summary',
            'brandOptions',
            'areaOptions',
            'hugeRows',
            'derivedId',
            'formattedLabel',
            'disableDownload',
            'menuEmpty',
            'size',
            'mode',
            'methods',
            'setCount',
            'submitHotel',
        ]) {
            assert.match(
                propsHoverText,
                new RegExp(`\\b${field}\\b`, 'u'),
                `Expected props hover to expose ${field}, got: ${propsHoverText}`
            );
        }
        assert.match(
            propsHoverText,
            /menuEmpty\?: React\.ReactNode/u,
            `Expected the original React.ReactNode alias, got: ${propsHoverText}`
        );
        assert.doesNotMatch(
            propsHoverText,
            /menuEmpty\?[^\n]*Promise/u,
            `React.ReactNode must not expand into its implementation union: ${propsHoverText}`
        );
        console.log('PASS render props hover exposes complete inferred data and methods');
        const reusedRenderPath = path.join(
            workspacePath,
            'src',
            'components',
            'reusedRender',
            'web.tsx'
        );
        const reusedRenderDocument = await vscode.workspace.openTextDocument(
            vscode.Uri.file(reusedRenderPath)
        );
        await vscode.window.showTextDocument(reusedRenderDocument, { preview: false });
        const reusedFields = [
            'reusedCount',
            'reusedSummary',
            'reusedEnabled',
            'submitReused',
            'resetReused',
        ];
        const reusedPropsHoverText = await waitForHoverText(
            reusedRenderDocument,
            reusedRenderDocument.getText().indexOf('props') + 2,
            (text) => reusedFields.every((field) => (
                new RegExp(`\\b${field}\\b`, 'u').test(text)
            )),
            'reused Oak component props contract'
        );
        for (const field of reusedFields) {
            assert.match(
                reusedPropsHoverText,
                new RegExp(`\\b${field}\\b`, 'u'),
                `Expected reused props hover to expose ${field}, got: ${reusedPropsHoverText}`
            );
        }
        const reusedDataCompletions = await waitForCompletion(
            reusedRenderDocument,
            'props.data.reusedCount',
            'reusedSummary',
            'props.data.'.length
        );
        assert.ok(reusedDataCompletions.includes('reusedSummary'));
        assert.ok(
            reusedDataCompletions.some((label) => label.replace(/\?$/u, '') === 'reusedEnabled'),
            `Expected reusedEnabled completion, got: ${reusedDataCompletions.join(', ')}`
        );
        const reusedMethodCompletions = await waitForCompletion(
            reusedRenderDocument,
            'props.methods.submitReused',
            'resetReused',
            'props.methods.'.length
        );
        assert.ok(reusedMethodCompletions.includes('submitReused'));
        const reusedSourceIndexPath = path.join(
            `${workspacePath}-general-source`,
            'src',
            'components',
            'reusable',
            'index.ts'
        ).toLowerCase();
        for (const member of ['reusedCount', 'submitReused']) {
            const memberOffset = reusedRenderDocument.getText().indexOf(member);
            const definitions = await vscode.commands.executeCommand(
                'vscode.executeDefinitionProvider',
                reusedRenderDocument.uri,
                reusedRenderDocument.positionAt(memberOffset + 2)
            );
            assert.ok(definitions?.length, `Expected a definition for ${member}.`);
            const targets = definitions.map(getDefinitionTarget);
            assert.ok(
                targets.some((target) => (
                    path.resolve(target.uri.fsPath).toLowerCase()
                        === path.resolve(reusedSourceIndexPath).toLowerCase()
                )),
                `Expected ${member} to resolve into the reused component source.`
            );
        }
        const reusedDiagnostics = await waitForTypeScriptDiagnostics(
            reusedRenderDocument.uri,
            (current) => current.some((diagnostic) => (
                String(diagnostic.code) === '2339'
                && reusedRenderDocument.getText(diagnostic.range) === 'missingReused'
            )),
            'reused Oak component render props diagnostics'
        );
        assert.equal(
            reusedDiagnostics.some((diagnostic) => String(diagnostic.code) === '7006'),
            false,
            `Reused render props must not remain implicit any: ${formatDiagnostics(reusedDiagnostics)}`
        );
        assert.equal(
            reusedDiagnostics.some((diagnostic) => String(diagnostic.code) === '6059'),
            false,
            `Reused render contracts must stay inside the consuming rootDir: ${formatDiagnostics(reusedDiagnostics)}`
        );
        const reusedTemplatePath = path.join(
            workspacePath,
            'src',
            'components',
            'reusedRender',
            'index.xml'
        );
        const reusedTemplateDocument = await vscode.workspace.openTextDocument(
            vscode.Uri.file(reusedTemplatePath)
        );
        await vscode.window.showTextDocument(reusedTemplateDocument, { preview: false });
        const reusedTemplateHover = await waitForHoverText(
            reusedTemplateDocument,
            reusedTemplateDocument.getText().indexOf('reusedCount') + 2,
            (text) => /number/u.test(text),
            'reused Oak component XML source context'
        );
        assert.match(reusedTemplateHover, /number/u);
        const reusedTemplateDiagnostics = await waitForTypeScriptDiagnostics(
            reusedTemplateDocument.uri,
            (current) => current.some((diagnostic) => (
                String(diagnostic.code) === 'TS2339'
                && reusedTemplateDocument.getText(diagnostic.range) === 'missingReusedXml'
            )),
            'reused Oak component XML diagnostics'
        );
        assert.ok(reusedTemplateDiagnostics.some((diagnostic) => (
            String(diagnostic.code) === 'TS2339'
            && reusedTemplateDocument.getText(diagnostic.range) === 'missingReusedXml'
        )));
        assert.equal(reusedTemplateDiagnostics.some((diagnostic) => (
            String(diagnostic.code).startsWith('oak-wxml-undeclared-')
        )), false);
        const reusedTemplateDefinitions = await vscode.commands.executeCommand(
            'vscode.executeDefinitionProvider',
            reusedTemplateDocument.uri,
            reusedTemplateDocument.positionAt(
                reusedTemplateDocument.getText().indexOf('reusedSummary') + 2
            )
        );
        assert.ok(reusedTemplateDefinitions?.length);
        assert.ok(reusedTemplateDefinitions.map(getDefinitionTarget).some((target) => (
            path.resolve(target.uri.fsPath).toLowerCase()
                === path.resolve(reusedSourceIndexPath).toLowerCase()
        )));
        console.log('PASS reused Oak component Render and XML inherit published source types');
        const renderCompletions = await waitForCompletion(
            renderDocument,
            'data.',
            'count'
        );
        assert.ok(
            renderCompletions.includes('summary'),
            `Expected render data summary completion: ${renderCompletions.join(', ')}`
        );
        assert.ok(
            renderCompletions.some((label) => label.startsWith('brandOptions')),
            `Expected render data brandOptions completion: ${renderCompletions.join(', ')}`
        );
        assert.ok(
            renderCompletions.some((label) => label.startsWith('areaOptions')),
            `Expected render data areaOptions completion: ${renderCompletions.join(', ')}`
        );
        assert.ok(
            renderCompletions.includes('disableDownload'),
            `Expected render data disableDownload completion: ${renderCompletions.join(', ')}`
        );
        assert.ok(
            renderCompletions.includes('size'),
            `Expected render data size completion: ${renderCompletions.join(', ')}`
        );
        assert.ok(
            renderCompletions.includes('mode'),
            `Expected render data mode completion: ${renderCompletions.join(', ')}`
        );
        assert.ok(
            renderCompletions.includes('hugeRows'),
            `Expected render data hugeRows completion: ${renderCompletions.join(', ')}`
        );
        assert.ok(
            renderCompletions.includes('formattedLabel'),
            `Expected render data formattedLabel completion: ${renderCompletions.join(', ')}`
        );
        const styleCompletions = await waitForCompletion(
            renderDocument,
            'rootStyle = Styles.',
            'container'
        );
        assert.ok(
            styleCompletions.includes('container'),
            `Expected LESS module class completion: ${styleCompletions.join(', ')}`
        );
        assert.ok(
            styleCompletions.includes('sharedClass'),
            `Expected imported LESS class completion: ${styleCompletions.join(', ')}`
        );
        assert.ok(styleCompletions.includes('container2'));
        assert.equal(styleCompletions.includes('list'), false);
        assert.equal(styleCompletions.includes('btns'), false);
        assert.equal(styleCompletions.includes('name'), false);
        assert.ok(styleCompletions.includes('sharedRoot'));
        assert.equal(styleCompletions.includes('sharedChild'), false);
        const containerScopeCompletions = await waitForCompletion(
            renderDocument,
            '<div className={Styles.list',
            'list',
            '<div className={Styles.'.length
        );
        assert.ok(containerScopeCompletions.includes('btns'));
        assert.ok(containerScopeCompletions.includes('container2'));
        assert.ok(containerScopeCompletions.includes('noData'));
        assert.equal(containerScopeCompletions.includes('name'), false);
        const listScopeCompletions = await waitForCompletion(
            renderDocument,
            '<span className={Styles.name',
            'name',
            '<span className={Styles.'.length
        );
        assert.ok(listScopeCompletions.includes('list'));
        assert.ok(listScopeCompletions.includes('btns'));
        assert.ok(listScopeCompletions.includes('noData'));
        const avatarScopeCompletions = await waitForCompletion(
            renderDocument,
            '<span className={Styles.noData',
            'noData',
            '<span className={Styles.'.length
        );
        assert.ok(avatarScopeCompletions.includes('avatar'));
        assert.ok(avatarScopeCompletions.includes('list'));
        assert.ok(avatarScopeCompletions.includes('btns'));
        assert.ok(avatarScopeCompletions.includes('container2'));
        const importedScopeCompletions = await waitForCompletion(
            renderDocument,
            '<span className={Styles.sharedChild',
            'sharedChild',
            '<span className={Styles.'.length
        );
        assert.ok(importedScopeCompletions.includes('sharedRoot'));
        const aliasedScopeCompletions = await waitForCompletion(
            renderDocument,
            '<span className={Styles.aliasedChild',
            'aliasedChild',
            '<span className={Styles.'.length
        );
        assert.ok(aliasedScopeCompletions.includes('aliasedRoot'));
        const aliasedClassOffset = renderDocument.getText().indexOf('Styles.aliasedChild')
            + 'Styles.'.length;
        const aliasedClassDefinitions = await vscode.commands.executeCommand(
            'vscode.executeDefinitionProvider',
            renderDocument.uri,
            renderDocument.positionAt(aliasedClassOffset + 2)
        );
        assert.ok(
            aliasedClassDefinitions?.length,
            'Expected a definition for a class emitted by an aliased LESS import.'
        );
        const aliasedClassTarget = getDefinitionTarget(aliasedClassDefinitions[0]);
        assert.match(
            aliasedClassTarget.uri.fsPath,
            /fixture-theme[\\/]palette\.less$/u
        );
        const aliasedClassDocument = await vscode.workspace.openTextDocument(
            aliasedClassTarget.uri
        );
        assert.equal(
            aliasedClassDocument.getText(aliasedClassTarget.range),
            'aliasedChild'
        );
        const styleDiagnostics = await waitForTypeScriptDiagnostics(
            renderDocument.uri,
            (current) => current.some((diagnostic) => (
                String(diagnostic.code) === '2339'
                && renderDocument.getText(diagnostic.range) === 'missing'
            )) && current.some((diagnostic) => (
                String(diagnostic.code) === '2339'
                && renderDocument.getText(diagnostic.range) === 'list'
            )) && current.some((diagnostic) => (
                String(diagnostic.code) === '2339'
                && renderDocument.getText(diagnostic.range) === 'name'
            )),
            'render LESS module diagnostics'
        );
        assert.equal(
            styleDiagnostics.some((diagnostic) => String(diagnostic.code) === '2307'),
            false,
            'LESS module type injection must resolve the module without TS2307.'
        );
        assert.equal(styleDiagnostics.some((diagnostic) => (
            String(diagnostic.code) === '2339'
            && renderDocument.getText(diagnostic.range) === 'noData'
        )), false);
        for (const importMarker of ['import Styles', "'./web.module.less'"]) {
            const importOffset = renderDocument.getText().indexOf(importMarker)
                + (importMarker === 'import Styles' ? 'import Sty'.length : 3);
            const importDefinitions = await vscode.commands.executeCommand(
                'vscode.executeDefinitionProvider',
                renderDocument.uri,
                renderDocument.positionAt(importOffset)
            );
            assert.ok(importDefinitions?.length, `Expected a definition for ${importMarker}.`);
            const importTarget = getDefinitionTarget(importDefinitions[0]);
            assert.equal(
                fs.existsSync(importTarget.uri.fsPath),
                true,
                `Definition for ${importMarker} must exist on disk: ${importTarget.uri.fsPath}`
            );
            assert.match(
                importTarget.uri.fsPath,
                /renderProbe[\\/]web\.module\.less$/u
            );
        }
        const styleOffset = renderDocument.getText().indexOf('Styles.container;')
            + 'Styles.'.length + 2;
        const styleHover = await waitForHoverText(
            renderDocument,
            styleOffset,
            (text) => /display: flex/u.test(text),
            'render LESS module hover'
        );
        assert.match(styleHover, /align-items: center/u);
        const styleDefinitions = await vscode.commands.executeCommand(
            'vscode.executeDefinitionProvider',
            renderDocument.uri,
            renderDocument.positionAt(styleOffset)
        );
        assert.ok(styleDefinitions?.length >= 2, 'Expected all Styles.container definitions.');
        const styleTarget = getDefinitionTarget(styleDefinitions[0]);
        assert.match(styleTarget.uri.fsPath, /renderProbe[\\/]web\.module\.less$/u);
        const styleTargetDocument = await vscode.workspace.openTextDocument(styleTarget.uri);
        assert.equal(styleTargetDocument.getText(styleTarget.range), 'container');
        const styleFileName = path.join(
            workspacePath,
            'src',
            'components',
            'renderProbe',
            'web.module.less'
        );
        const originalStyleSource = fs.readFileSync(styleFileName, 'utf8');
        try {
            fs.writeFileSync(
                styleFileName,
                `${originalStyleSource}.addedAfterOpen { gap: 4px; }\n`,
                'utf8'
            );
            const refreshedStyleCompletions = await waitForCompletion(
                renderDocument,
                'Styles.',
                'addedAfterOpen'
            );
            assert.ok(refreshedStyleCompletions.includes('addedAfterOpen'));
        } finally {
            fs.writeFileSync(styleFileName, originalStyleSource, 'utf8');
        }
        console.log('PASS Render LESS module types diagnose, complete, hover, and navigate');
        const nativeRenderPath = path.join(
            workspacePath,
            'src',
            'components',
            'renderProbe',
            'render.native.tsx'
        );
        const nativeRenderDocument = await vscode.workspace.openTextDocument(nativeRenderPath);
        await vscode.window.showTextDocument(nativeRenderDocument, { preview: false });
        const nativeStyleDiagnostics = await waitForTypeScriptDiagnostics(
            nativeRenderDocument.uri,
            (current) => current.some((diagnostic) => (
                String(diagnostic.code) === '2339'
                && nativeRenderDocument.getText(diagnostic.range) === 'missing'
            )),
            'render Native SCSS module diagnostics'
        );
        for (const code of ['2307', '2345', '2769']) {
            assert.equal(
                nativeStyleDiagnostics.some((diagnostic) => String(diagnostic.code) === code),
                false,
                `Native SCSS injection must remove TS${code}: ${nativeStyleDiagnostics
                    .map((diagnostic) => `${diagnostic.code}:${diagnostic.message}`)
                    .join('\n')}`
            );
        }
        const nativeStyleCompletions = await waitForCompletion(
            nativeRenderDocument,
            'Styles.missing',
            'form',
            'Styles.'.length
        );
        for (const className of ['form', 'label', 'icon', 'shared', 'hyphenClass']) {
            assert.ok(
                nativeStyleCompletions.includes(className),
                `Expected Native SCSS completion ${className}: ${nativeStyleCompletions.join(', ')}`
            );
        }
        assert.equal(nativeStyleCompletions.includes('nested'), false);
        const nativeStyleOffset = nativeRenderDocument.getText().indexOf('Styles.form')
            + 'Styles.'.length + 2;
        const nativeStyleHover = await waitForHoverText(
            nativeRenderDocument,
            nativeStyleOffset,
            (text) => /display: flex/u.test(text),
            'render Native SCSS module hover'
        );
        assert.match(nativeStyleHover, /gap: 18px/u);
        const nativeStyleDefinitions = await vscode.commands.executeCommand(
            'vscode.executeDefinitionProvider',
            nativeRenderDocument.uri,
            nativeRenderDocument.positionAt(nativeStyleOffset)
        );
        assert.ok(nativeStyleDefinitions?.length, 'Expected Native SCSS class definition.');
        const nativeStyleTarget = getDefinitionTarget(nativeStyleDefinitions[0]);
        assert.match(nativeStyleTarget.uri.fsPath, /renderProbe[\\/]render\.native\.scss$/u);
        const nativeStyleTargetDocument = await vscode.workspace.openTextDocument(
            nativeStyleTarget.uri
        );
        assert.equal(nativeStyleTargetDocument.getText(nativeStyleTarget.range), 'form');
        const nativeImportOffset = nativeRenderDocument.getText().indexOf("'./render.native.scss'")
            + 3;
        const nativeImportDefinitions = await vscode.commands.executeCommand(
            'vscode.executeDefinitionProvider',
            nativeRenderDocument.uri,
            nativeRenderDocument.positionAt(nativeImportOffset)
        );
        assert.ok(nativeImportDefinitions?.length, 'Expected Native SCSS import definition.');
        assert.match(
            getDefinitionTarget(nativeImportDefinitions[0]).uri.fsPath,
            /renderProbe[\\/]render\.native\.scss$/u
        );
        console.log('PASS Render Native SCSS types diagnose, complete, hover, and navigate');
        const selectorRenderPath = path.join(
            workspacePath,
            'src',
            'components',
            'selectorProbe',
            'web.tsx'
        );
        const selectorDocument = await vscode.workspace.openTextDocument(selectorRenderPath);
        await vscode.window.showTextDocument(selectorDocument);
        const selectorCompletion = async (caseName, expectedLabel) => {
            const marker = `data-case="${caseName}" className={Styles.`;
            return waitForCompletion(selectorDocument, marker, expectedLabel);
        };
        assert.ok((await selectorCompletion('compound-valid', 'compoundChild')).includes('compoundChild'));
        assert.ok((await selectorCompletion('direct-valid', 'directChild')).includes('directChild'));
        assert.ok((await selectorCompletion('adjacent-valid', 'right')).includes('right'));
        assert.ok((await selectorCompletion('sibling-valid', 'follower')).includes('follower'));
        const branchCompletions = await selectorCompletion(
            'branch-common-valid',
            'commonChild'
        );
        assert.equal(branchCompletions.includes('aOnly'), false);
        assert.equal(branchCompletions.includes('bOnly'), false);
        assert.ok((await selectorCompletion('camel-valid', 'hyphenClass')).includes('hyphenClass'));
        const globalCompletions = await selectorCompletion('global-child', 'noData');
        assert.equal(globalCompletions.includes('ant-card-head'), false);
        const selectorSource = selectorDocument.getText();
        const selectorTokenOffset = (caseName, className) => {
            const caseOffset = selectorSource.indexOf(`data-case="${caseName}"`);
            return selectorSource.indexOf(`Styles.${className}`, caseOffset)
                + 'Styles.'.length;
        };
        const selectorDiagnostics = await waitForTypeScriptDiagnostics(
            selectorDocument.uri,
            (current) => ['compound-invalid', 'direct-invalid', 'adjacent-invalid', 'branch-a-invalid']
                .every((caseName) => current.some((diagnostic) => (
                    String(diagnostic.code) === '2339'
                    && selectorDocument.offsetAt(diagnostic.range.start) === selectorTokenOffset(
                        caseName,
                        caseName === 'branch-a-invalid'
                            ? 'aOnly'
                            : caseName.startsWith('compound')
                                ? 'compoundChild'
                                : caseName.startsWith('direct')
                                    ? 'directChild'
                                    : 'right'
                    )
                ))),
            'render LESS selector diagnostics'
        );
        for (const [caseName, className] of [
            ['compound-valid', 'compoundChild'],
            ['direct-valid', 'directChild'],
            ['adjacent-valid', 'right'],
            ['sibling-valid', 'follower'],
            ['branch-common-valid', 'commonChild'],
            ['camel-valid', 'hyphenClass'],
        ]) {
            assert.equal(selectorDiagnostics.some((diagnostic) => (
                String(diagnostic.code) === '2339'
                && selectorDocument.offsetAt(diagnostic.range.start)
                    === selectorTokenOffset(caseName, className)
            )), false, `${caseName} must be accepted by the selector matcher.`);
        }
        const elementAccessOffset = selectorSource.indexOf("Styles['article-selected']")
            + "Styles['".length;
        assert.equal(selectorDiagnostics.some((diagnostic) => (
            String(diagnostic.code) === '2339'
            && selectorDocument.offsetAt(diagnostic.range.start) === elementAccessOffset
        )), false, 'Static element access must inherit the same JSX ancestor scope.');
        const elementAccessDefinitions = await vscode.commands.executeCommand(
            'vscode.executeDefinitionProvider',
            selectorDocument.uri,
            selectorDocument.positionAt(elementAccessOffset + 2)
        );
        assert.ok(
            elementAccessDefinitions?.length,
            'Expected a LESS definition for static element access.'
        );
        assert.match(
            getDefinitionTarget(elementAccessDefinitions[0]).uri.fsPath,
            /selectorProbe[\\/]web\.module\.less$/u
        );
        console.log('PASS Render LESS compound, combinator, union, global, and camelCase selectors');
        const helperScopeRenderPath = path.join(
            workspacePath,
            'src',
            'components',
            'helperScopeProbe',
            'web.tsx'
        );
        const helperScopeDocument = await vscode.workspace.openTextDocument(helperScopeRenderPath);
        await vscode.window.showTextDocument(helperScopeDocument);
        const helperCompletion = async (caseName: string, expectedLabel: string) => {
            const marker = `data-case="${caseName}" className={Styles.`;
            return waitForCompletion(helperScopeDocument, marker, expectedLabel);
        };
        for (const [caseName, className] of [
            ['nested-valid', 'nestedChild'],
            ['direct-helper-valid', 'directChild'],
            ['arrow-valid', 'child'],
            ['call-valid', 'callChild'],
            ['array-item-valid', 'btnItem'],
            ['array-wechat-valid', 'btnWechatPay'],
        ]) {
            const completions = await helperCompletion(caseName, className);
            assert.ok(
                completions.includes(className),
                `Expected ${className} through the local helper call context: ${completions.join(', ')}`
            );
        }
        const helperScopeSource = helperScopeDocument.getText();
        const helperTokenOffset = (caseName: string, className: string) => {
            const caseOffset = helperScopeSource.indexOf(`data-case="${caseName}"`);
            return helperScopeSource.indexOf(`Styles.${className}`, caseOffset)
                + 'Styles.'.length;
        };
        const helperScopeDiagnostics = await waitForTypeScriptDiagnostics(
            helperScopeDocument.uri,
            (current) => [
                ['mixed-invalid', 'mixedChild'],
                ['array-mixed-invalid', 'mixedArrayChild'],
            ].every(([caseName, className]) => current.some((diagnostic) => (
                String(diagnostic.code) === '2339'
                && helperScopeDocument.offsetAt(diagnostic.range.start)
                    === helperTokenOffset(caseName, className)
            ))),
            'render LESS helper component diagnostics'
        );
        for (const [caseName, className] of [
            ['nested-valid', 'nestedChild'],
            ['direct-helper-valid', 'directChild'],
            ['arrow-valid', 'child'],
            ['call-valid', 'callChild'],
            ['array-item-valid', 'btnItem'],
            ['array-wechat-valid', 'btnWechatPay'],
        ]) {
            assert.equal(helperScopeDiagnostics.some((diagnostic) => (
                String(diagnostic.code) === '2339'
                && helperScopeDocument.offsetAt(diagnostic.range.start)
                    === helperTokenOffset(caseName, className)
            )), false, `${caseName} must be accepted through its helper call context.`);
        }
        console.log('PASS Render LESS local helper component scopes stay precise across call sites');
        const originalRenderSource = renderDocument.getText();
        const partialRenderSource = originalRenderSource
            .replace('streamEvents } = props.data', 'streamEv } = props.data')
            .replace('stopStreaming } = props.methods', 'stopStream } = props.methods');
        assert.notEqual(partialRenderSource, originalRenderSource);
        try {
            assert.equal(await replaceDocument(renderDocument, partialRenderSource), true);
            const dataBindingCompletions = await waitForCompletion(
                renderDocument,
                'streamEv',
                'streamEvents'
            );
            assert.ok(
                dataBindingCompletions.includes('streaming'),
                `Expected all data binding candidates: ${dataBindingCompletions.join(', ')}`
            );
            const emptyBindingSource = partialRenderSource.replace(
                'streaming, streamEv } = props.data',
                ' } = props.data'
            );
            assert.equal(await replaceDocument(renderDocument, emptyBindingSource), true);
            const emptyDataBindingCompletions = await waitForCompletion(
                renderDocument,
                'const {  } = props.data',
                'streamEvents',
                'const {  '.length
            );
            assert.ok(emptyDataBindingCompletions.includes('streaming'));
            const methodBindingCompletions = await waitForCompletion(
                renderDocument,
                'stopStream',
                'stopStreaming'
            );
            assert.ok(
                methodBindingCompletions.includes('setCount'),
                `Expected all method binding candidates: ${methodBindingCompletions.join(', ')}`
            );
        } finally {
            await replaceDocument(renderDocument, originalRenderSource);
        }
        const renderIndexPath = path.join(
            workspacePath,
            'src',
            'components',
            'renderProbe',
            'index.ts'
        );
        for (const [marker, name, sourceMarker] of [
            ['streaming, streamEvents', 'streaming', 'streaming: false'],
            ['streamEvents } = props.data', 'streamEvents', 'streamEvents: []'],
            ['stopStreaming } = props.methods', 'stopStreaming', 'stopStreaming() {}'],
            ['data.disableDownload', 'disableDownload', 'disableDownload: false'],
        ]) {
            const target = await assertDefinitionTargetsText(
                renderDocument,
                marker,
                name,
                sourceMarker
            );
            assert.equal(
                path.normalize(target.path).toLowerCase(),
                path.normalize(renderIndexPath).toLowerCase()
            );
        }
        const countOffset = renderDocument.getText().indexOf('data.count') + 6;
        const countHovers = await vscode.commands.executeCommand(
            'vscode.executeHoverProvider',
            renderDocument.uri,
            renderDocument.positionAt(countOffset)
        );
        assert.match(getHoverText(countHovers), /count: number/u);
        const sizeHovers = await vscode.commands.executeCommand(
            'vscode.executeHoverProvider',
            renderDocument.uri,
            renderDocument.positionAt(renderDocument.getText().indexOf('data.size') + 6)
        );
        assert.match(getHoverText(sizeHovers), /size: number/u);
        const modeHovers = await vscode.commands.executeCommand(
            'vscode.executeHoverProvider',
            renderDocument.uri,
            renderDocument.positionAt(renderDocument.getText().indexOf('data.mode') + 6)
        );
        assert.match(getHoverText(modeHovers), /mode: [\s\S]*(?:default[\s\S]*simple|simple[\s\S]*default)/u);
        const derivedIdHovers = await vscode.commands.executeCommand(
            'vscode.executeHoverProvider',
            renderDocument.uri,
            renderDocument.positionAt(renderDocument.getText().indexOf('derivedId') + 2)
        );
        assert.match(getHoverText(derivedIdHovers), /derivedId: string/u);
        const formattedLabelHovers = await vscode.commands.executeCommand(
            'vscode.executeHoverProvider',
            renderDocument.uri,
            renderDocument.positionAt(renderDocument.getText().indexOf('formattedLabel') + 2)
        );
        assert.match(getHoverText(formattedLabelHovers), /formattedLabel: string/u);
        const countDefinitions = await vscode.commands.executeCommand(
            'vscode.executeDefinitionProvider',
            renderDocument.uri,
            renderDocument.positionAt(countOffset)
        );
        assert.ok(countDefinitions?.length > 0);
        assert.ok(
            countDefinitions[0].uri || countDefinitions[0].targetUri,
            `Unexpected render definition result: ${JSON.stringify(countDefinitions)}`
        );
        const countDefinitionUri = countDefinitions[0].uri || countDefinitions[0].targetUri;
        assert.equal(
            path.normalize(countDefinitionUri.fsPath).toLowerCase(),
            path.normalize(path.join(
                workspacePath,
                'src',
                'components',
                'renderProbe',
                'index.ts'
            )).toLowerCase()
        );
        const signatureCallOffset = renderDocument.getText().indexOf(
            'methods.setCount(data.count)'
        );
        assert.ok(signatureCallOffset >= 0);
        const signatureHelp = await vscodeApi.commands.executeCommand<vscodeApi.SignatureHelp>(
            'vscode.executeSignatureHelpProvider',
            renderDocument.uri,
            renderDocument.positionAt(
                signatureCallOffset + 'methods.setCount('.length
            ),
            '('
        );
        assert.ok(signatureHelp?.signatures.length);
        assert.match(signatureHelp.signatures[0].label, /value: number/u);
        const renderDiagnostics = await waitForTypeScriptDiagnostics(
            renderDocument.uri,
            (diagnostics) => diagnostics.some((diagnostic) => (
                String(diagnostic.code) === '2339'
                && renderDocument.getText(diagnostic.range) === 'missing'
            )),
            'render props TypeScript diagnostic'
        );
        assert.equal(
            renderDiagnostics.some((diagnostic) => String(diagnostic.code) === '7006'),
            false,
            'Automatically typed render props must not retain implicit-any diagnostics.'
        );
        console.log('PASS render props are inferred from sibling OakComponent in the real Extension Host');

        const renderIndexDocument = await vscode.workspace.openTextDocument(
            vscode.Uri.file(renderIndexPath)
        );
        const originalRenderIndex = renderIndexDocument.getText();
        const refreshedRenderIndex = originalRenderIndex.replace(
            'type ProbeData = { count: number; shared: string; streaming: boolean };',
            'type ProbeData = { count: number; shared: string; streaming: boolean; refreshed: boolean };'
        );
        assert.notEqual(
            refreshedRenderIndex,
            originalRenderIndex,
            'Render cache refresh fixture must change index.ts.'
        );
        try {
            assert.equal(await replaceDocument(renderIndexDocument, refreshedRenderIndex), true);
            await waitForCompletion(
                renderDocument,
                'data.',
                'refreshed'
            );
            const refreshedHovers = await vscode.commands.executeCommand(
                'vscode.executeHoverProvider',
                renderDocument.uri,
                renderDocument.positionAt(renderDocument.getText().indexOf('data.count') + 6)
            );
            assert.match(getHoverText(refreshedHovers), /count: number/u);
            console.log('PASS render props cache refreshes after sibling index.ts edits in the real Extension Host');
        } finally {
            await replaceDocument(renderIndexDocument, originalRenderIndex);
        }
    }

    if (existingDocument) {
        const document = await vscode.workspace.openTextDocument(
            vscode.Uri.file(existingDocument)
        );
        await vscode.window.showTextDocument(document, { preview: false });
        if (/\.(?:tsx|ts)$/iu.test(existingDocument)) {
            const componentPath = path.dirname(existingDocument);
            for (const fileName of [
                'web.tsx',
                'render.native.tsx',
                'render.desktop.tsx',
            ]) {
                const renderPath = path.join(componentPath, fileName);
                if (!fs.existsSync(renderPath)) {
                    continue;
                }
                const renderDocument = await vscode.workspace.openTextDocument(
                    vscode.Uri.file(renderPath)
                );
                await vscode.window.showTextDocument(renderDocument, { preview: false });
                await new Promise((resolve) => setTimeout(resolve, 1200));
                if (fileName === 'web.tsx') {
                    const originalRenderSource = renderDocument.getText();
                    const completionProbeSource = originalRenderSource.replace(
                        't("todo:attr.title")',
                        "t('todo:attr.t"
                    );
                    assert.notEqual(
                        completionProbeSource,
                        originalRenderSource,
                        'web.tsx must contain todo:attr.title for the i18n completion probe.'
                    );
                    try {
                        assert.equal(
                            await replaceDocument(renderDocument, completionProbeSource),
                            true
                        );
                        const completionLabels = await getCompletionLabelsAt(
                            renderDocument,
                            'todo:attr.t'
                        );
                        assert.ok(
                            completionLabels.includes('todo:attr.title'),
                            `Expected todo:attr.title i18n completion, got: ${completionLabels.join(', ')}`
                        );
                    } finally {
                        await replaceDocument(renderDocument, originalRenderSource);
                    }
                }
                const i18nDiagnostics = vscode.languages.getDiagnostics(renderDocument.uri)
                    .filter((diagnostic) => (
                        String(diagnostic.code).replace(/^TS/u, '') === '9200'
                    ));
                console.log(`${fileName} diagnostics: ${formatDiagnostics(i18nDiagnostics) || '(none)'}`);
                assert.deepEqual(
                    i18nDiagnostics,
                    [],
                    `${fileName} must not report valid entity i18n keys: ${formatDiagnostics(i18nDiagnostics)}`
                );
            }

            const xmlPath = path.join(componentPath, 'index.xml');
            const xmlDocument = await vscode.workspace.openTextDocument(
                vscode.Uri.file(xmlPath)
            );
            await vscode.window.showTextDocument(xmlDocument, { preview: false });
            const originalXmlSource = xmlDocument.getText();
            const xmlCompletionProbeSource = originalXmlSource.replace(
                "todo:attr.title",
                "todo:attr.t"
            );
            assert.notEqual(
                xmlCompletionProbeSource,
                originalXmlSource,
                'index.xml must contain todo:attr.title for the i18n completion probe.'
            );
            try {
                assert.equal(
                    await replaceDocument(xmlDocument, xmlCompletionProbeSource),
                    true
                );
                const xmlCompletionLabels = await getCompletionLabelsAt(
                    xmlDocument,
                    "t('todo:attr.t"
                );
                assert.ok(
                    xmlCompletionLabels.includes('todo:attr.title'),
                    `Expected XML todo:attr.title i18n completion, got: ${xmlCompletionLabels.join(', ')}`
                );
            } finally {
                await replaceDocument(xmlDocument, originalXmlSource);
            }
            const xmlKeyStart = xmlDocument.getText().indexOf('todo:attr.title');
            assert.notEqual(xmlKeyStart, -1, 'index.xml must contain the entity i18n key.');
            await waitForHoverText(
                xmlDocument,
                xmlKeyStart + 2,
                (value) => value.includes('zh_CN: 标题') && value.includes('en_US: Title'),
                'index.xml entity i18n hover'
            );
            const indexPath = path.join(componentPath, 'index.ts');
            const indexDocument = await vscode.workspace.openTextDocument(
                vscode.Uri.file(indexPath)
            );
            const originalIndexSource = indexDocument.getText();
            const indexCompletionProbeSource = originalIndexSource.replace(
                'this.update({ title });',
                "this.t('todo:attr.t');\n            this.update({ title });"
            );
            assert.notEqual(
                indexCompletionProbeSource,
                originalIndexSource,
                'index.ts must contain a setTitle method for the i18n completion probe.'
            );
            try {
                assert.equal(
                    await replaceDocument(indexDocument, indexCompletionProbeSource),
                    true
                );
                const indexCompletionLabels = await getCompletionLabelsAt(
                    indexDocument,
                    "this.t('todo:attr.t"
                );
                assert.ok(
                    indexCompletionLabels.includes('todo:attr.title'),
                    `Expected index.ts todo:attr.title i18n completion, got: ${indexCompletionLabels.join(', ')}`
                );
            } finally {
                await replaceDocument(indexDocument, originalIndexSource);
            }
            assert.equal(
                vscode.languages.getDiagnostics(xmlDocument.uri).some((diagnostic) => (
                    String(diagnostic.code).replace(/^TS/u, '') === '9200'
                )),
                false,
                'index.xml must continue accepting the same entity i18n key.'
            );
            console.log('PASS Web, Native, Desktop, and XML entity i18n resolve in the real Extension Host');
            return;
        }
        assertAnalysisFailureDiagnostic(document, extensionApi);
        const analysis = extensionApi.analyzeDocument(document);
        assert.equal(
            analysis.diagnostics.some((diagnostic) => (
                diagnostic.message.includes('`t` is not declared')
            )),
            false,
            'Compiler injected i18n `t(...)` must not be reported as undeclared.'
        );
        const diagnosticProbe = vscode.languages.createDiagnosticCollection(
            'oak-assistant-probe'
        );
        try {
            analysis.diagnostics.forEach((diagnostic, index) => {
                try {
                    diagnosticProbe.set(document.uri, [diagnostic]);
                } catch (error) {
                    throw new Error([
                        `Diagnostic ${index} was rejected by VS Code.`,
                        diagnostic.message,
                        `range=${diagnostic.range.start.line}:${diagnostic.range.start.character}-${diagnostic.range.end.line}:${diagnostic.range.end.character}`,
                        error instanceof Error ? error.stack : String(error),
                    ].join('\n'));
                }
            });
            diagnosticProbe.set(document.uri, analysis.diagnostics);
        } finally {
            diagnosticProbe.dispose();
        }
        console.log([
            `ANALYZED ${existingDocument}`,
            `diagnostics=${analysis.diagnostics.length}`,
            `bindings=${analysis.wxmlAnalysis.bindings.length}`,
            `semanticTokens=${analysis.semanticTokens.length}`,
        ].join(' '));
        if (existingDocument.replace(/\\/gu, '/').endsWith('/TripSlayer/src/components/tripOptionSubRoom/list/index.xml')) {
            for (const [marker, folder] of [['guestText=', 'item'], ['guestText}}', 'list'], ['handleSelectRoomCount=', 'item']]) {
                const offset = document.getText().indexOf(marker);
                assert.ok(offset >= 0);
                const results = await vscode.commands.executeCommand('vscode.executeDefinitionProvider', document.uri, document.positionAt(offset + 2));
                const targets = await Promise.all(results.map(async entry => {
                    const target = getDefinitionTarget(entry);
                    const source = await vscode.workspace.openTextDocument(target.uri);
                    return `${path.basename(path.dirname(target.uri.fsPath))}/${path.basename(target.uri.fsPath)}:${source.getText(target.range)}`;
                }));
                console.log(`TripSlayer ${marker} -> ${targets.join(', ')}`);
                assert.ok(targets.includes(`${folder}/index.ts:${marker.replace(/[=}]+$/u, '')}`));
            }
            return;
        }
        if (
            existingDocument.replace(/\\/gu, '/').endsWith(
                '/TripSlayer/src/pages/frontend/user/info/index.xml'
            )
        ) {
            assert.equal(document.languageId, 'xml');
            const navCompletions = await waitForCompletion(
                document,
                'navMetrics.',
                'menuTop'
            );
            assert.ok(navCompletions.includes('navHeight'));
            const userInfoOffset = document.getText().indexOf('<user-info') + 2;
            const userInfoDefinitions = await vscode.commands.executeCommand(
                'vscode.executeDefinitionProvider',
                document.uri,
                document.positionAt(userInfoOffset)
            );
            const expectedLocalDefinition = path.normalize(path.join(
                workspacePath,
                'TripSlayer',
                'src',
                'components',
                'user',
                'info',
                'index.ts'
            )).toLowerCase();
            assert.ok(userInfoDefinitions?.length);
            assert.ok(userInfoDefinitions.some((definition) => (
                path.normalize(getDefinitionTarget(definition).uri.fsPath).toLowerCase()
                    === expectedLocalDefinition
            )));
            const originalSource = document.getText();
            const diagnosticProbeSource = originalSource.replace(
                'navMetrics.navHeight',
                'navMetrics.__oakMissingHostProbe'
            );
            assert.notEqual(diagnosticProbeSource, originalSource);
            try {
                assert.equal(
                    await replaceDocument(document, diagnosticProbeSource),
                    true
                );
                const probeDiagnostics = await waitForTypeScriptDiagnostics(
                    document.uri,
                    (current) => current.some((diagnostic) => (
                        String(diagnostic.code).replace(/^TS/u, '') === '2339'
                        && document.getText(diagnostic.range) === '__oakMissingHostProbe'
                    )),
                    'installed VSIX XML TypeScript diagnostic mapping'
                );
                assert.ok(probeDiagnostics.some((diagnostic) => (
                    diagnostic.source === DIAGNOSTIC_SOURCE
                    && document.getText(diagnostic.range) === '__oakMissingHostProbe'
                )));
            } finally {
                assert.equal(await replaceDocument(document, originalSource), true);
            }
            console.log('PASS installed VSIX activates XML typing, completion, diagnostics, and local component navigation');
        }
        const oakFullpathStart = document.getText().indexOf('oakFullpath');
        if (oakFullpathStart >= 0) {
            const oakFullpathPosition = document.positionAt(oakFullpathStart + 2);
            const oakFullpathHovers = await vscode.commands.executeCommand(
                'vscode.executeHoverProvider',
                document.uri,
                oakFullpathPosition
            );
            const oakFullpathHoverText = getHoverText(oakFullpathHovers);
            assert.match(
                oakFullpathHoverText,
                /oakFullpath[^\n]*string/u,
                `Oak runtime oakFullpath must retain its string type in real template hover: ${oakFullpathHoverText}`
            );
            await new Promise((resolve) => setTimeout(resolve, 350));
            const oakFullpathDiagnostics = vscode.languages.getDiagnostics(document.uri)
                .filter((diagnostic) => (
                    String(diagnostic.code).replace(/^TS/u, '') === '2339'
                    && document.getText(diagnostic.range).includes('oakFullpath')
                ));
            assert.deepEqual(
                oakFullpathDiagnostics,
                [],
                `oakFullpath must not receive TS2339: ${formatDiagnostics(oakFullpathDiagnostics)}`
            );
            console.log('PASS OakComponentData oakFullpath is typed in the real Extension Host');
        }
        if (
            existingDocument.replace(/\\/gu, '/').includes(
                '/TripSlayer/src/pages/frontend/tripResult/list/index.xml'
            )
            && document.getText().includes('currentStep="negotiate"')
        ) {
            const originalDocumentSource = document.getText();
            await vscode.window.showTextDocument(document, { preview: false });
            try {
                assert.equal(
                    await replaceDocument(
                        document,
                        originalDocumentSource.replace(
                            'currentStep="negotiate"',
                            'currentStep="n"'
                        )
                    ),
                    true
                );
                const literalValueCompletions = await waitForCompletion(
                    document,
                    'currentStep="n',
                    'negotiate'
                );
                assert.ok(literalValueCompletions.includes('choose'));
                assert.ok(literalValueCompletions.includes('order'));
            } finally {
                assert.equal(
                    await replaceDocument(document, originalDocumentSource),
                    true
                );
            }
            console.log('PASS TripSlayer step-header currentStep literal union completes in the real document');
        }
        if (
            existingDocument.replace(/\\/gu, '/').includes('/oak-general-business/') &&
            document.getText().includes('<oak-icon')
        ) {
            await vscode.window.showTextDocument(document, { preview: false });
            const tagOffset = document.getText().indexOf('<oak-icon') + 2;
            const tagHovers = await vscode.commands.executeCommand(
                'vscode.executeHoverProvider',
                document.uri,
                document.positionAt(tagOffset)
            );
            const hoverText = getHoverText(tagHovers);
            assert.match(hoverText, /name: string/u);
            assert.match(hoverText, /size/u);
            console.log('PASS oak-general-business config components use TypeScript hover without metadata');
            const buttonOffset = document.getText().indexOf('<l-button');
            const sizeOffset = document.getText().indexOf('size', buttonOffset) + 2;
            const propHovers = await vscode.commands.executeCommand(
                'vscode.executeHoverProvider',
                document.uri,
                document.positionAt(sizeOffset)
            );
            assert.match(getHoverText(propHovers), /size\?: string/u);
            console.log('PASS oak-general-business native config component props use source fallback');
        }
        if (document.getText().includes('room.imageUrl')) {
            await vscode.window.showTextDocument(document, { preview: false });
            const completions = await getCompletionLabelsAt(document, 'room.');
            assert.ok(
                completions.includes('imageUrl'),
                `Expected imageUrl in real completions: ${completions.join(', ')}`
            );
            assert.ok(completions.includes('name'));
            const roomOffset = document.getText().indexOf('room.imageUrl') + 6;
            const hovers = await vscode.commands.executeCommand(
                'vscode.executeHoverProvider',
                document.uri,
                document.positionAt(roomOffset)
            );
            assert.match(getHoverText(hovers), /imageUrl/u);
            console.log('PASS real workspace nested wx:for TypeScript inference');
        }
        if (
            document.getText().includes('oakLoading') &&
            document.getText().includes('oakExecuting')
        ) {
            const typeDiagnostics = await waitForDiagnostics(
                document.uri,
                (diagnostics) => diagnostics.some((diagnostic) => (
                    String(diagnostic.code).startsWith('TS')
                )),
                'real workspace TypeScript diagnostics'
            );
            const runtimeNames = new Set(['oakLoading', 'oakExecuting']);
            assert.equal(
                typeDiagnostics.some((diagnostic) => (
                    runtimeNames.has(document.getText(diagnostic.range))
                )),
                false,
                'Oak runtime fields must not produce TypeScript diagnostics.'
            );
            if (
                document.getText().includes('myRefreshMp') &&
                existingDocument.replace(/\\/gu, '/').includes(
                    '/tripOption/recommendList/'
                )
            ) {
                assert.ok(
                    typeDiagnostics.some((diagnostic) => (
                        diagnostic.code === 'TS2339' &&
                        document.getText(diagnostic.range) === 'myRefreshMp'
                    )),
                    'An app-specific method missing from index.ts must remain diagnosable.'
                );
            }
            console.log('PASS real workspace Oak runtime fields are typed without hiding app omissions');
        }
        if (document.getText().includes('<order-pay')) {
            const orderPayCompletions = await getCompletionLabelsAt(
                document,
                '<order-pay\n'
            );
            assert.ok(orderPayCompletions.includes('accountId'));
            assert.ok(orderPayCompletions.includes('accountAvailMax'));
            assert.ok(orderPayCompletions.includes('accountTips'));
            const autoStartPayOffset = document.getText().indexOf('autoStartPay') + 2;
            const autoStartPayHovers = await vscode.commands.executeCommand(
                'vscode.executeHoverProvider',
                document.uri,
                document.positionAt(autoStartPayOffset)
            );
            assert.match(getHoverText(autoStartPayHovers), /autoStartPay\??: boolean/u);
            const autoStartPayDefinitions = await vscode.commands.executeCommand(
                'vscode.executeDefinitionProvider',
                document.uri,
                document.positionAt(autoStartPayOffset)
            );
            assert.ok(autoStartPayDefinitions.length > 0);
            assert.equal(
                path.normalize(autoStartPayDefinitions[0].uri.fsPath).toLowerCase(),
                path.normalize(path.join(
                    workspacePath,
                    'node_modules',
                    'oak-pay-business',
                    'src',
                    'components',
                    'order',
                    'pay',
                    'index.ts'
                )).toLowerCase()
            );
            console.log('PASS real workspace Oak component props come from imported TypeScript');
        }
        if (document.getText().includes('<option-baseRoom-detail')) {
            const tagOffset = document.getText().indexOf('<option-baseRoom-detail') + 2;
            const tagHovers = await vscode.commands.executeCommand(
                'vscode.executeHoverProvider',
                document.uri,
                document.positionAt(tagOffset)
            );
            const tagHoverText = getHoverText(tagHovers);
            assert.match(tagHoverText, /OptionBaseRoomDetail/u);
            assert.doesNotMatch(
                tagHoverText,
                /No declared props|没有已声明的属性/u
            );
            console.log('PASS real workspace Oak component tag hover comes from TypeScript');
        }
        if (
            document.getText().includes('<ueg-picker') &&
            existingDocument.replace(/\\/gu, '/').includes(
                '/userEntityGrant/claim/index.xml'
            )
        ) {
            await vscode.window.showTextDocument(document, { preview: false });
            const genericCompletions = await waitForCompletion(
                document,
                '<ueg-picker\n            ',
                'disabled'
            );
            const genericTagOffset = document.getText().indexOf('<ueg-picker') + 2;
            const genericTagHovers = await vscode.commands.executeCommand(
                'vscode.executeHoverProvider',
                document.uri,
                document.positionAt(genericTagOffset)
            );
            const genericTagHoverText = getHoverText(genericTagHovers);
            assert.match(genericTagHoverText, /UegPicker/u);
            assert.match(genericTagHoverText, /relationIds/u);
            const disabledOffset = document.getText().indexOf(
                'disabled',
                document.getText().indexOf('<ueg-picker')
            ) + 2;
            const disabledHovers = await vscode.commands.executeCommand(
                'vscode.executeHoverProvider',
                document.uri,
                document.positionAt(disabledOffset)
            );
            assert.match(getHoverText(disabledHovers), /disabled\??: boolean/u);
            const entityOffset = document.getText().indexOf(
                'entity=',
                document.getText().indexOf('<ueg-picker')
            ) + 2;
            const entityHovers = await vscode.commands.executeCommand(
                'vscode.executeHoverProvider',
                document.uri,
                document.positionAt(entityOffset)
            );
            assert.match(getHoverText(entityHovers), /entity\??:/u);
            const relationIdsOffset = document.getText().indexOf(
                'relationIds=',
                document.getText().indexOf('<ueg-picker')
            ) + 2;
            const relationIdsHovers = await vscode.commands.executeCommand(
                'vscode.executeHoverProvider',
                document.uri,
                document.positionAt(relationIdsOffset)
            );
            assert.match(getHoverText(relationIdsHovers), /relationIds\??: string\[\]/u);
            const genericDefinitions = await vscode.commands.executeCommand(
                'vscode.executeDefinitionProvider',
                document.uri,
                document.positionAt(genericTagOffset)
            );
            const expectedSourcePath = path.normalize(path.join(
                path.dirname(existingDocument),
                'ubPicker',
                'index.ts'
            )).toLowerCase();
            assert.ok(genericDefinitions.some((definition) => (
                path.normalize(definition.uri.fsPath).toLowerCase() === expectedSourcePath
            )));
            console.log('PASS userEntityGrant ueg-picker uses componentGenerics default TypeScript type');
        }
        console.log('PASS analysis failures publish a visible fallback diagnostic');
        return;
    }

    const documentUri = vscode.Uri.file(path.join(
        workspacePath,
        'src',
        'pages',
        'diagnostics',
        'index.xml'
    ));
    const document = await vscode.workspace.openTextDocument(documentUri);
    await vscode.window.showTextDocument(document, {
        preview: false,
    });
    await new Promise((resolve) => setTimeout(resolve, 100));
    assert.equal(vscode.window.activeTextEditor?.document.uri.fsPath, document.uri.fsPath);
    console.log('PASS rainbow tags controller decorates a visible XML editor');
    const originalSource = document.getText();
    const tagCompletions = await getCompletionLabelsAt(document, '<');
    assert.ok(tagCompletions.includes('view'));
    assert.ok(tagCompletions.includes('swiper'));
    assert.ok(tagCompletions.includes('oak-card'));
    assert.ok(tagCompletions.includes('native-popup'));
    assert.ok(tagCompletions.includes('t-cell'));
    assert.ok(tagCompletions.includes('generic-picker'));
    assert.equal(tagCompletions.includes('unrelated-component'), false);
    console.log('PASS tag completion combines native and current usingComponents tags');

    const genericCompletions = await waitForCompletion(
        document,
        '<generic-picker ',
        'genericValue'
    );
    assert.ok(genericCompletions.includes('oakPath'));
    const genericTagOffset = document.getText().indexOf('<generic-picker') + 2;
    const genericTagHovers = await vscode.commands.executeCommand(
        'vscode.executeHoverProvider',
        document.uri,
        document.positionAt(genericTagOffset)
    );
    const genericTagHoverText = getHoverText(genericTagHovers);
    assert.match(genericTagHoverText, /GenericPicker/u);
    assert.match(genericTagHoverText, /genericValue/u);
    const genericPropOffset = document.getText().indexOf('genericValue') + 2;
    const genericPropHovers = await vscode.commands.executeCommand(
        'vscode.executeHoverProvider',
        document.uri,
        document.positionAt(genericPropOffset)
    );
    assert.match(getHoverText(genericPropHovers), /genericValue\??: boolean/u);
    const genericTagDefinitions = await vscode.commands.executeCommand(
        'vscode.executeDefinitionProvider',
        document.uri,
        document.positionAt(genericTagOffset)
    );
    assert.ok(genericTagDefinitions.length > 0);
    assert.equal(
        path.normalize(genericTagDefinitions[0].uri.fsPath).toLowerCase(),
        path.normalize(path.join(
            workspacePath,
            'src',
            'components',
            'genericPicker',
            'index.ts'
        )).toLowerCase()
    );
    console.log('PASS componentGenerics default drives real TypeScript editing features');

    const literalValueSource = document.getText().replace(
        'currentStep="negotiate"',
        'currentStep="n"'
    );
    assert.equal(await replaceDocument(document, literalValueSource), true);
    const literalValueCompletions = await getCompletionLabelsAt(
        document,
        'currentStep="n'
    );
    assert.ok(
        literalValueCompletions.includes('negotiate'),
        `Expected negotiate for currentStep literal union, got: ${literalValueCompletions.join(', ')}`
    );
    const literalValueOffset = document.getText().indexOf('currentStep="n')
        + 'currentStep="n'.length;
    const literalValueCompletionResult = await vscode.commands.executeCommand(
        'vscode.executeCompletionItemProvider',
        document.uri,
        document.positionAt(literalValueOffset)
    );
    const negotiateCompletion = literalValueCompletionResult.items.find((item) => (
        item.label === 'negotiate'
    ));
    assert.ok(negotiateCompletion);
    assert.equal(document.getText(negotiateCompletion.range), 'n');
    assert.equal(await replaceDocument(document, originalSource), true);
    console.log('PASS Oak component literal-union prop values complete inside quotes');

    const editor = vscode.window.activeTextEditor;
    assert.equal(await replaceDocument(document, '<oa>'), true);
    const tagCompletionResult = await vscode.commands.executeCommand(
        'vscode.executeCompletionItemProvider',
        document.uri,
        document.positionAt('<oa'.length)
    );
    const oakCardTagCompletion = tagCompletionResult.items.find((item) => (
        item.label === 'oak-card'
    ));
    assert.ok(oakCardTagCompletion);
    assert.equal(oakCardTagCompletion.insertText.value, 'oak-card>$0</oak-card>');
    assert.equal(
        await editor.insertSnippet(
            oakCardTagCompletion.insertText,
            oakCardTagCompletion.range
        ),
        true
    );
    assert.equal(document.getText(), '<oak-card></oak-card>');
    assert.equal(document.offsetAt(editor.selection.active), '<oak-card>'.length);
    assert.equal(await replaceDocument(document, originalSource), true);
    console.log('PASS accepting a tag completion inserts its closing tag and inner caret');

    const semanticAnalysis = extensionApi.analyzeDocument(document);
    const functionTokenTexts = semanticAnalysis.semanticTokens
        .filter((token) => token.tokenType === 'function')
        .map((token) => document.getText(token.range));
    assert.ok(functionTokenTexts.includes('bindchange'));
    assert.ok(functionTokenTexts.includes('onHotelChange'));
    console.log('PASS event names and handler values use function semantic tokens');
    const debugConfiguration = vscode.workspace.getConfiguration(
        'oak-assistant',
        document.uri
    );
    assert.equal(debugConfiguration.get('debug.enabled', false), false);
    await debugConfiguration.update(
        'debug.enabled',
        true,
        vscode.ConfigurationTarget.Workspace
    );
    assert.equal(
        vscode.workspace.getConfiguration(
            'oak-assistant',
            document.uri
        ).get('debug.enabled', false),
        true
    );
    if (process.env.OAK_MP_XML_TEST_TYPESCRIPT_FALLBACK !== '1') {
        const renderPath = path.join(
            workspacePath,
            'src',
            'components',
            'renderProbe',
            'web.tsx'
        );
        const renderDocument = await vscode.workspace.openTextDocument(
            vscode.Uri.file(renderPath)
        );
        await vscode.commands.executeCommand(
            'vscode.executeHoverProvider',
            renderDocument.uri,
            renderDocument.positionAt(renderDocument.getText().indexOf('props') + 2)
        );
        const renderDebugDirectory = path.join(
            workspacePath,
            'node_modules',
            '.cache',
            'oak-render-debug',
            'src',
            'components',
            'renderProbe'
        );
        const renderVirtualPath = path.join(
            renderDebugDirectory,
            'web.__oak_render.tsx'
        );
        const renderContractPath = path.join(
            renderDebugDirectory,
            'index.__oak_render_web_types.ts'
        );
        const renderLessModulePath = path.join(
            renderDebugDirectory,
            'web.__oak_less_module_0.ts'
        );
        await waitForFile(renderVirtualPath, 'render debug virtual TSX');
        await waitForFile(`${renderVirtualPath}.map`, 'render debug virtual TSX source map');
        await waitForFile(renderContractPath, 'render debug contract TS');
        await waitForFile(`${renderContractPath}.map`, 'render debug contract source map');
        await waitForFile(renderLessModulePath, 'render debug LESS module type');
        assert.match(
            fs.readFileSync(renderVirtualPath, 'utf8'),
            /props: __OakAutoRenderProps/u
        );
        assert.match(
            fs.readFileSync(renderContractPath, 'utf8'),
            /export type OakRenderProps = import\("oak-frontend-base"\)\.WebComponentProps/u
        );
        const renderLessModuleSource = fs.readFileSync(renderLessModulePath, 'utf8');
        assert.match(
            renderLessModuleSource,
            /export interface OakLessType_container2 extends OakLessType \{/u
        );
        assert.match(
            renderLessModuleSource,
            /export interface OakLessType_container2_list extends OakLessType_container2 \{/u
        );
        assert.doesNotMatch(renderLessModuleSource, /OakLessScope/u);
        const renderSourceMap = JSON.parse(
            fs.readFileSync(`${renderVirtualPath}.map`, 'utf8')
        );
        const contractSourceMap = JSON.parse(
            fs.readFileSync(`${renderContractPath}.map`, 'utf8')
        );
        assert.equal(renderSourceMap.version, 3);
        assert.equal(
            renderSourceMap.x_oakSourceFile.replace(/\\/gu, '/').toLowerCase(),
            renderPath.replace(/\\/gu, '/').toLowerCase()
        );
        assert.equal(contractSourceMap.version, 3);
        assert.match(contractSourceMap.x_oakSourceFile, /renderProbe[\\/]index\.ts$/u);
        console.log('PASS debug mode writes render virtual TSX, LESS types, and contract source maps');
    }
    for (const extension of ['xml', 'wxml']) {
        const formattedFilePath = path.join(
            workspacePath,
            'src',
            'pages',
            'diagnostics',
            `format-probe.${extension}`
        );
        fs.writeFileSync(
            formattedFilePath,
            '<view><text>{{name}}</text><image src="./assets/photo.png" mode="aspectFit" /></view>',
            'utf8'
        );
        const formattedFile = await vscode.workspace.openTextDocument(
            vscode.Uri.file(formattedFilePath)
        );
        const formattedSource = await getFormattedDocumentText(formattedFile, {
            insertSpaces: true,
            tabSize: 2,
        });
        assert.equal(formattedSource.replace(/\r\n/gu, '\n'), [
            '<view>',
            '  <text>{{name}}</text>',
            '  <image src="./assets/photo.png" mode="aspectFit" />',
            '</view>',
        ].join('\n'));
        fs.rmSync(formattedFilePath, { force: true });
    }
    console.log('PASS XML and WXML document formatter is registered');
    const lessDocument = await vscode.workspace.openTextDocument(
        vscode.Uri.file(path.join(
            workspacePath,
            'src',
            'pages',
            'diagnostics',
            'index.less'
        ))
    );
    const originalLessSource = lessDocument.getText();

    assertAnalysisFailureDiagnostic(document, extensionApi);
    console.log('PASS analysis failures publish a visible fallback diagnostic');
    assertTypeScriptServerCrashDiagnostic(document, extensionApi);
    console.log('PASS TypeScript server crashes publish a detailed first-line diagnostic');

    const xmlI18nDiagnostics = await waitForTypeScriptDiagnostics(
        documentUri,
        (diagnostics) => diagnostics.some((diagnostic) => (
            String(diagnostic.code) === 'TS9200'
            && document.getText(diagnostic.range).includes('missingXmlKey')
            && diagnostic.severity === vscode.DiagnosticSeverity.Warning
        )),
        'WXML render i18n diagnostics'
    );
    assert.ok(
        xmlI18nDiagnostics.some((diagnostic) => (
            String(diagnostic.code) === 'TS9200'
            && document.getText(diagnostic.range).includes('missingXmlKey')
        )),
        'Expected missingXmlKey to produce a WXML i18n diagnostic.'
    );
    if (expectedLocale === 'zh_CN') {
        assert.match(
            xmlI18nDiagnostics.find((diagnostic) => String(diagnostic.code) === 'TS9200').message,
            /未找到 i18n key/u
        );
    }
    const xmlI18nHover = await waitForHoverText(
        document,
        document.getText().indexOf("t('title')") + "t('".length,
        (text) => /zh_CN:\s*标题/u.test(text) && /en_US:\s*Title/u.test(text),
        'WXML render i18n hover'
    );
    assert.match(xmlI18nHover, /zh_CN:\s*标题/u);
    assert.match(xmlI18nHover, /en_US:\s*Title/u);
    assert.match(
        xmlI18nHover,
        /\[(?:zh_CN|en_US):[^\]]+\]\((?:file|command):/u
    );
    assert.match(
        xmlI18nHover,
        /\) {2}\r?\n\[(?:zh_CN|en_US):/u,
        'Each XML i18n locale value must render on its own hover line.'
    );
    const xmlI18nDefinitions = await vscode.commands.executeCommand(
        'vscode.executeDefinitionProvider',
        document.uri,
        document.positionAt(document.getText().indexOf("t('title')") + "t('".length)
    );
    assert.ok(
        (xmlI18nDefinitions || []).some((definition) => (
            getDefinitionTarget(definition).uri.fsPath.toLowerCase().endsWith(
                path.join('diagnostics', 'locales', 'zh_CN.json').toLowerCase()
            )
            && getDefinitionTarget(definition).range
        )),
        'Expected XML i18n definition to target the locale JSON field.'
    );
    const xmlI18nLinkRanges = await extensionApi.createI18nLinkRanges(
        vscode,
        document
    );
    assert.ok(
        xmlI18nLinkRanges.some((range) => document.getText(range) === 'title'),
        'Expected XML i18n call to receive the default link underline range.'
    );
    console.log('PASS WXML render i18n diagnostics and hover');

    const wxmlDocument = await vscode.workspace.openTextDocument(
        vscode.Uri.file(path.join(
            workspacePath,
            'src',
            'pages',
            'diagnostics',
            'index.wxml'
        ))
    );
    await vscode.window.showTextDocument(wxmlDocument, { preview: false });
    const wxmlI18nDiagnostics = await waitForTypeScriptDiagnostics(
        wxmlDocument.uri,
        (diagnostics) => diagnostics.some((diagnostic) => (
            String(diagnostic.code) === 'TS9200'
            && wxmlDocument.getText(diagnostic.range).includes('missingWxmlKey')
            && diagnostic.severity === vscode.DiagnosticSeverity.Warning
        )),
        'WXML extension render i18n diagnostics'
    );
    assert.ok(
        wxmlI18nDiagnostics.some((diagnostic) => (
            String(diagnostic.code) === 'TS9200'
            && wxmlDocument.getText(diagnostic.range).includes('missingWxmlKey')
        )),
        'Expected missingWxmlKey to produce a WXML extension diagnostic.'
    );
    if (expectedLocale === 'zh_CN') {
        assert.match(
            wxmlI18nDiagnostics.find((diagnostic) => String(diagnostic.code) === 'TS9200').message,
            /未找到 i18n key/u
        );
    }
    const wxmlHover = await waitForHoverText(
        wxmlDocument,
        wxmlDocument.getText().indexOf("t('wxmlTitle')") + "t('".length,
        (text) => /zh_CN:\s*WXML 标题/u.test(text) && /en_US:\s*WXML Title/u.test(text),
        'WXML extension render i18n hover'
    );
    assert.match(wxmlHover, /zh_CN:\s*WXML 标题/u);
    assert.match(wxmlHover, /en_US:\s*WXML Title/u);
    assert.match(
        wxmlHover,
        /\[(?:zh_CN|en_US):[^\]]+\]\((?:file|command):/u
    );
    assert.match(
        wxmlHover,
        /\) {2}\r?\n\[(?:zh_CN|en_US):/u,
        'Each WXML i18n locale value must render on its own hover line.'
    );
    console.log('PASS WXML extension render i18n diagnostics and hover');

    try {
        const comparisonDiagnostics = await waitForDiagnostics(
            documentUri,
            (diagnostics) => diagnostics.some((diagnostic) => (
                diagnostic.message.includes('missingLimit')
            )) && diagnostics.some((diagnostic) => (
                diagnostic.code === 'oak-wxml-class-not-found'
            )) && diagnostics.some((diagnostic) => (
                diagnostic.code === 'oak-wxml-formdata-not-declared-in-data'
            )),
            'raw WXML comparison analysis'
        );
        const debugVirtualPath = path.join(
            workspacePath,
            'node_modules',
            '.cache',
            'oak-mp-debug',
            'src',
            'pages',
            'diagnostics',
            'index.__oak_xml.tsx'
        );
        const debugSourceMapPath = `${debugVirtualPath}.map`;
        await waitForFile(debugVirtualPath, 'debug virtual TSX');
        await waitForFile(debugSourceMapPath, 'debug source map');
        const debugVirtualSource = fs.readFileSync(debugVirtualPath, 'utf8');
        assert.match(
            debugVirtualSource,
            /Generated by oak-cli for WXML TypeScript analysis/u
        );
        assert.match(
            debugVirtualSource,
            /type OakTemplateSourceContext(?:Framework|Custom) =/u,
            'Debug output must include the component context appended by tsserver.'
        );
        const debugSourceMap = JSON.parse(
            fs.readFileSync(debugSourceMapPath, 'utf8')
        );
        assert.equal(debugSourceMap.version, 3);
        assert.equal(debugSourceMap.x_oakTemplateFile, document.uri.fsPath);
        assert.ok(debugSourceMap.x_oakMappings.length > 0);
        console.log('PASS debug mode writes virtual TSX and source map artifacts');
        const debugSourceMapBeforeDisable = fs.readFileSync(
            debugSourceMapPath,
            'utf8'
        );
        await vscode.workspace.getConfiguration(
            'oak-assistant',
            document.uri
        ).update(
            'debug.enabled',
            false,
            vscode.ConfigurationTarget.Workspace
        );
        assert.equal(
            vscode.workspace.getConfiguration(
                'oak-assistant',
                document.uri
            ).get('debug.enabled', true),
            false
        );
        assert.equal(
            comparisonDiagnostics.filter((diagnostic) => (
                !String(diagnostic.code).startsWith('TS')
            )).length,
            3
        );
        assert.equal(
            comparisonDiagnostics.some((diagnostic) => (
                diagnostic.message.includes('visible') ||
                diagnostic.message.includes('onConfirm')
            )),
            false,
            'Fresh version 2 metadata must declare cached data and methods.'
        );
        const formDataDiagnostic = comparisonDiagnostics.find((diagnostic) => (
            diagnostic.code === 'oak-wxml-formdata-not-declared-in-data'
        ));
        assert.equal(document.getText(formDataDiagnostic.range), 'summary');
        assert.equal(
            formDataDiagnostic.severity,
            vscode.DiagnosticSeverity.Warning
        );
        const dataCompletions = await getCompletionLabelsAt(document, '{{visible');
        assert.ok(dataCompletions.includes('visible'));
        assert.ok(dataCompletions.includes('count'));
        assert.ok(dataCompletions.includes('summary'));
        const methodCompletions = await getCompletionLabelsAt(
            document,
            'bindtap="onConfirm'
        );
        assert.ok(methodCompletions.includes('onConfirm'));
        console.log('PASS TypeScript context provides data, formData, and method completions');

        const keyCompletions = await getCompletionLabelsAt(document, 'wx:key="');
        assert.ok(keyCompletions.includes('id'));
        assert.ok(keyCompletions.includes('rooms'));
        const keyOffset = document.getText().indexOf('wx:key="id"') + 'wx:key="'.length;
        const keyHovers = await vscode.commands.executeCommand(
            'vscode.executeHoverProvider',
            document.uri,
            document.positionAt(keyOffset)
        );
        assert.match(getHoverText(keyHovers), /id: string/u);
        console.log('PASS wx:key provides typed completion and hover');

        const invalidKeySource = document.getText().replace(
            'wx:key="id"',
            'wx:key="missingHotelKey"'
        );
        await replaceDocument(document, invalidKeySource);
        await waitForDiagnostics(
            documentUri,
            (diagnostics) => diagnostics.some((diagnostic) => (
                diagnostic.code === 'TS2339' &&
                document.getText(diagnostic.range) === 'missingHotelKey'
            )),
            'wx:key TypeScript diagnostic'
        );
        await replaceDocument(document, originalSource);
        await waitForDiagnostics(
            documentUri,
            (diagnostics) => diagnostics.every((diagnostic) => (
                document.getText(diagnostic.range) !== 'missingHotelKey'
            )),
            'wx:key diagnostic restoration'
        );
        console.log('PASS wx:key missing fields publish mapped TypeScript diagnostics');

        const roomCompletions = await getCompletionLabelsAt(document, 'room.');
        assert.ok(roomCompletions.includes('imageUrl'));
        assert.ok(roomCompletions.includes('name'));
        const roomHoverOffset = document.getText().indexOf('room.imageUrl') + 6;
        const roomHovers = await vscode.commands.executeCommand(
            'vscode.executeHoverProvider',
            document.uri,
            document.positionAt(roomHoverOffset)
        );
        assert.match(getHoverText(roomHovers), /imageUrl: string/u);
        const roomDefinitions = await vscode.commands.executeCommand(
            'vscode.executeDefinitionProvider',
            document.uri,
            document.positionAt(roomHoverOffset)
        );
        assert.ok(roomDefinitions.length > 0);
        assert.equal(
            path.normalize(roomDefinitions[0].uri.fsPath).toLowerCase(),
            path.normalize(path.join(
                workspacePath,
                'src',
                'pages',
                'diagnostics',
                'index.ts'
            )).toLowerCase()
        );
        console.log('PASS virtual TSX provides nested wx:for completion, hover, and definition');

        const invalidMemberSource = document.getText().replace(
            'room.imageUrl',
            'room.missingMember'
        );
        assert.equal(await replaceDocument(document, invalidMemberSource), true);
        const typeDiagnostics = await waitForDiagnostics(
            documentUri,
            (diagnostics) => diagnostics.some((diagnostic) => (
                diagnostic.code === 'TS2339' &&
                document.getText(diagnostic.range) === 'missingMember'
            )),
            'TypeScript member diagnostic'
        );
        const missingMemberDiagnostic = typeDiagnostics.find((diagnostic) => (
            diagnostic.code === 'TS2339' &&
            document.getText(diagnostic.range) === 'missingMember'
        ));
        assert.equal(missingMemberDiagnostic.severity, vscode.DiagnosticSeverity.Error);
        await new Promise((resolve) => setTimeout(resolve, 100));
        assert.equal(
            fs.readFileSync(debugSourceMapPath, 'utf8'),
            debugSourceMapBeforeDisable,
            'Disabling debug mode must stop writes for later document versions.'
        );
        console.log('PASS disabling debug mode stops artifact writes');
        assert.equal(await replaceDocument(document, originalSource), true);
        console.log('PASS TypeScript diagnostics map to exact WXML member ranges');

        const invalidPropSource = document.getText().replace(
            'show="{{visible}}"',
            'show="{{count}}"'
        );
        assert.equal(await replaceDocument(document, invalidPropSource), true);
        const propDiagnostics = await waitForDiagnostics(
            documentUri,
            (diagnostics) => diagnostics.some((diagnostic) => (
                diagnostic.code === 'TS2322' &&
                document.getText(diagnostic.range).includes('count')
            )),
            'native component prop TypeScript diagnostic'
        );
        const propDiagnostic = propDiagnostics.find((diagnostic) => (
            diagnostic.code === 'TS2322'
        ));
        assert.equal(document.getText(propDiagnostic.range), 'count');
        assert.equal(await replaceDocument(document, originalSource), true);
        console.log('PASS virtual TSX checks component prop value types');

        const oakCompletionProbeSource = document.getText().replace(
            '<oak-card oakValue="value" cardCount="3" enabled="true" currentStep="negotiate" />',
            '<oak-card />'
        );
        assert.equal(await replaceDocument(document, oakCompletionProbeSource), true);
        const oakComponentCompletions = await getCompletionLabelsAt(
            document,
            '<oak-card '
        );
        assert.ok(oakComponentCompletions.includes('oakValue'));
        assert.ok(oakComponentCompletions.includes('cardCount'));
        assert.ok(oakComponentCompletions.includes('enabled'));
        assert.ok(oakComponentCompletions.includes('oakPath'));
        assert.equal(oakComponentCompletions.includes('legacyOnly'), false);
        assert.equal(await replaceDocument(document, originalSource), true);
        const oakTagOffset = document.getText().indexOf('<oak-card') + 2;
        const oakTagHovers = await vscode.commands.executeCommand(
            'vscode.executeHoverProvider',
            document.uri,
            document.positionAt(oakTagOffset)
        );
        const oakTagHoverText = getHoverText(oakTagHovers);
        assert.match(oakTagHoverText, /oakValue: string/u);
        assert.match(oakTagHoverText, /OakCard/u);
        assert.doesNotMatch(oakTagHoverText, /No declared props|没有已声明的属性/u);
        const oakValueOffset = document.getText().indexOf('oakValue') + 2;
        const oakValueHovers = await vscode.commands.executeCommand(
            'vscode.executeHoverProvider',
            document.uri,
            document.positionAt(oakValueOffset)
        );
        assert.match(getHoverText(oakValueHovers), /oakValue: string/u);
        const oakValueDefinitions = await vscode.commands.executeCommand(
            'vscode.executeDefinitionProvider',
            document.uri,
            document.positionAt(oakValueOffset)
        );
        assert.ok(oakValueDefinitions.length > 0);
        assert.equal(
            path.normalize(oakValueDefinitions[0].uri.fsPath).toLowerCase(),
            path.normalize(path.join(
                workspacePath,
                'src',
                'components',
                'oakCard',
                'index.ts'
            )).toLowerCase()
        );
        const nativeComponentCompletions = await getCompletionLabelsAt(
            document,
            '<native-popup sho'
        );
        assert.ok(nativeComponentCompletions.includes('show'));
        assert.equal(nativeComponentCompletions.includes('oakPath'), false);
        assert.equal(nativeComponentCompletions.includes('oakId'), false);
        const nativeBuiltinCompletions = await getCompletionLabelsAt(
            document,
            '<button '
        );
        assert.ok(nativeBuiltinCompletions.includes('type'));
        assert.ok(nativeBuiltinCompletions.includes('disabled'));
        assert.ok(nativeBuiltinCompletions.includes('bindtap'));
        console.log('PASS WeChat native component attributes expose names and types');
        const nativeTagOffset = document.getText().indexOf('<native-popup') + 2;
        const nativeTagHovers = await vscode.commands.executeCommand(
            'vscode.executeHoverProvider',
            document.uri,
            document.positionAt(nativeTagOffset)
        );
        const nativeTagHoverText = getHoverText(nativeTagHovers);
        assert.match(nativeTagHoverText, /native-popup/u);
        assert.match(
            nativeTagHoverText,
            expectedLocale === 'zh_CN'
                ? /微信 Component/u
                : /WeChat Component/u
        );
        assert.match(nativeTagHoverText, /show/u);
        assert.doesNotMatch(nativeTagHoverText, /OakTemplateComponent/u);
        console.log('PASS Oak tags use TypeScript hover while native tags retain metadata hover');

        const tDesignComponentCompletions = await getCompletionLabelsAt(
            document,
            '<t-cell '
        );
        assert.ok(tDesignComponentCompletions.includes('title'));
        assert.ok(tDesignComponentCompletions.includes('description'));
        assert.ok(tDesignComponentCompletions.includes('arrow'));
        const tDesignTagOffset = document.getText().indexOf('<t-cell') + 2;
        const tDesignTagHoverText = await waitForHoverText(
            document,
            tDesignTagOffset,
            (text) => text.includes('title') && text.includes('arrow'),
            'TDesign class component imported properties hover'
        );
        assert.match(tDesignTagHoverText, /WeChat Component|微信 Component/u);
        assert.doesNotMatch(
            tDesignTagHoverText,
            /No declared props|没有已声明的属性/u
        );
        const tDesignTitleOffset = document.getText().indexOf(
            'title=',
            document.getText().indexOf('<t-cell')
        ) + 2;
        const tDesignTitleHovers = await vscode.commands.executeCommand(
            'vscode.executeHoverProvider',
            document.uri,
            document.positionAt(tDesignTitleOffset)
        );
        assert.match(getHoverText(tDesignTitleHovers), /title/u);
        assert.match(getHoverText(tDesignTitleHovers), /string/u);
        console.log('PASS TDesign class component imported props expose completion and hover');

        const invalidOakPropSource = document.getText().replace(
            'oakValue="value"',
            'oakValue="{{count}}"'
        );
        assert.equal(await replaceDocument(document, invalidOakPropSource), true);
        const oakPropDiagnostics = await waitForDiagnostics(
            documentUri,
            (diagnostics) => diagnostics.some((diagnostic) => (
                diagnostic.code === 'TS2322' &&
                document.getText(diagnostic.range) === 'count'
            )),
            'Oak component imported prop TypeScript diagnostic'
        );
        assert.ok(oakPropDiagnostics.some((diagnostic) => (
            diagnostic.code === 'TS2322' &&
            document.getText(diagnostic.range) === 'count'
        )));

        const invalidStaticBooleanSource = originalSource.replace(
            'enabled="true"',
            'enabled="yes"'
        );
        assert.equal(
            await replaceDocument(document, invalidStaticBooleanSource),
            true
        );
        const booleanDiagnostics = await waitForDiagnostics(
            documentUri,
            (diagnostics) => diagnostics.some((diagnostic) => (
                diagnostic.code === 'TS2322' &&
                document.getText(diagnostic.range) === 'yes'
            )),
            'Oak component static boolean TypeScript diagnostic'
        );
        assert.ok(booleanDiagnostics.some((diagnostic) => (
            diagnostic.code === 'TS2322' &&
            document.getText(diagnostic.range) === 'yes'
        )));

        const invalidStaticNumberSource = originalSource.replace(
            'cardCount="3"',
            'cardCount="many"'
        );
        assert.equal(await replaceDocument(document, invalidStaticNumberSource), true);
        const numberDiagnostics = await waitForDiagnostics(
            documentUri,
            (diagnostics) => diagnostics.some((diagnostic) => (
                diagnostic.code === 'TS2322' &&
                document.getText(diagnostic.range) === 'many'
            )),
            'Oak component static number TypeScript diagnostic'
        );
        assert.ok(numberDiagnostics.some((diagnostic) => (
            diagnostic.code === 'TS2322' &&
            document.getText(diagnostic.range) === 'many'
        )));
        assert.equal(await replaceDocument(document, originalSource), true);
        await waitForDiagnostics(
            documentUri,
            (diagnostics) => !diagnostics.some((diagnostic) => (
                diagnostic.code === 'TS2322' &&
                ['count', 'yes', 'many'].includes(document.getText(diagnostic.range))
            )),
            'valid Oak component static prop values'
        );
        console.log('PASS imported Oak component types validate dynamic and static props');

        const imageCompletions = await getCompletionLabelsAt(
            document,
            '<image src'
        );
        assert.ok(imageCompletions.includes('src'));
        assert.ok(imageCompletions.includes('mode'));
        assert.ok(imageCompletions.includes('bindload'));
        const imageModeCompletions = await getCompletionLabelsAt(
            document,
            'mode="aspect'
        );
        assert.ok(imageModeCompletions.includes('aspectFit'));
        assert.ok(imageModeCompletions.includes('aspectFill'));
        const imageTagOffset = document.getText().indexOf('<image') + 2;
        const imageHovers = await vscode.commands.executeCommand(
            'vscode.executeHoverProvider',
            document.uri,
            document.positionAt(imageTagOffset)
        );
        assert.match(
            getHoverText(imageHovers),
            expectedLocale === 'zh_CN' ? /微信官方文档/u : /WeChat documentation/u
        );
        const imagePathOffset = document.getText().indexOf('./assets/photo.png') + 2;
        const imageDefinitions = await vscode.commands.executeCommand(
            'vscode.executeDefinitionProvider',
            document.uri,
            document.positionAt(imagePathOffset)
        );
        assert.equal(imageDefinitions.length, 1);
        assert.equal(
            path.normalize(imageDefinitions[0].uri.fsPath).toLowerCase(),
            path.join(
                workspacePath,
                'src',
                'pages',
                'diagnostics',
                'assets',
                'photo.png'
            ).toLowerCase()
        );
        console.log('PASS native component metadata and relative resource navigation');

        const localScopeSource = document.getText();
        const localDefinitionCases = [
            {
                declaration: 'wx:for-item="room"',
                name: 'room',
                usage: 'room.imageUrl',
            },
            {
                declaration: 'wx:for-index="roomIndex"',
                name: 'roomIndex',
                usage: 'roomIndex}}',
            },
            {
                declaration: 'wx:for-index="index"',
                name: 'index',
                usage: 'index}}',
            },
        ];
        for (const entry of localDefinitionCases) {
            const usageOffset = localScopeSource.indexOf(entry.usage);
            const definitions = await vscode.commands.executeCommand(
                'vscode.executeDefinitionProvider',
                document.uri,
                document.positionAt(usageOffset + 1)
            );
            const declarationOffset = localScopeSource.indexOf(entry.declaration) +
                entry.declaration.indexOf('="') + 2;
            assert.equal(definitions.length, 1, entry.name);
            assert.equal(definitions[0].uri.fsPath, document.uri.fsPath);
            assert.equal(
                document.offsetAt(definitions[0].range.start),
                declarationOffset,
                entry.name
            );
            assert.equal(document.getText(definitions[0].range), entry.name);
        }
        const defaultLoopTarget = localScopeSource.indexOf(
            'wx:for="{{defaultRows}}"'
        );
        for (const usage of ['item.defaultName', 'index + defaultOffset']) {
            const usageOffset = localScopeSource.indexOf(usage);
            const definitions = await vscode.commands.executeCommand(
                'vscode.executeDefinitionProvider',
                document.uri,
                document.positionAt(usageOffset + 1)
            );
            assert.equal(definitions.length, 1, usage);
            assert.equal(definitions[0].uri.fsPath, document.uri.fsPath);
            assert.equal(
                document.offsetAt(definitions[0].range.start),
                defaultLoopTarget,
                usage
            );
            assert.equal(document.getText(definitions[0].range), 'wx:for');
        }
        console.log('PASS wx:for locals navigate to lexical and default declarations');

        const declaredClassOffset = document.getText().indexOf('declaredClass');
        const declaredClassPosition = document.positionAt(declaredClassOffset + 2);
        const declaredDefinitions = await vscode.commands.executeCommand(
            'vscode.executeDefinitionProvider',
            document.uri,
            declaredClassPosition
        );
        assert.equal(declaredDefinitions.length, 1);
        assert.equal(
            path.normalize(declaredDefinitions[0].uri.fsPath).toLowerCase(),
            path.join(
                workspacePath,
                'src',
                'pages',
                'diagnostics',
                'index.less'
            ).toLowerCase()
        );
        const importedClassOffset = document.getText().indexOf('importedClass');
        const importedClassPosition = document.positionAt(importedClassOffset + 2);
        const importedDefinitions = await vscode.commands.executeCommand(
            'vscode.executeDefinitionProvider',
            document.uri,
            importedClassPosition
        );
        assert.equal(importedDefinitions.length, 2);
        assert.equal(
            path.normalize(importedDefinitions[0].uri.fsPath).toLowerCase(),
            path.join(
                workspacePath,
                'src',
                'pages',
                'diagnostics',
                'shared.less'
            ).toLowerCase()
        );
        assert.equal(importedDefinitions[0].range.start.line, 0);
        assert.equal(importedDefinitions[1].range.start.line, 6);
        const classHovers = await vscode.commands.executeCommand(
            'vscode.executeHoverProvider',
            document.uri,
            importedClassPosition
        );
        const classHoverText = getHoverText(classHovers);
        assert.match(classHoverText, /importedClass/u);
        assert.match(classHoverText, /position: absolute;/u);
        assert.match(classHoverText, /z-index: 4;/u);
        assert.match(classHoverText, /display: flex;/u);
        assert.match(classHoverText, /align-items: center;/u);
        assert.doesNotMatch(classHoverText, /color: purple;/u);
        assert.doesNotMatch(classHoverText, /shared\.less/u);
        console.log('PASS LESS class hover shows the first declaration and definition keeps all targets');

        const metadataPath = path.join(
            workspacePath,
            'node_modules',
            '.cache',
            'oak-cli-wechat-mp-props',
            'wechat-mp-component-props.json'
        );
        const originalMetadataSource = fs.readFileSync(metadataPath, 'utf8');
        const metadata = JSON.parse(originalMetadataSource);
        metadata.components.find((component) => (
            component.tagName === 'oak-card'
        )).sourcePath = path.join(
            workspacePath,
            'src',
            'components',
            'refreshedOakCard',
            'index.ts'
        );
        fs.writeFileSync(metadataPath, JSON.stringify(metadata, null, 2), 'utf8');
        assert.equal(
            await replaceDocument(
                document,
                document.getText().replace(
                    '<oak-card oakValue="value" cardCount="3" enabled="true" currentStep="negotiate" />',
                    '<oak-card />'
                )
            ),
            true
        );
        const refreshedCompletions = await waitForCompletion(
            document,
            '<oak-card ',
            'refreshedValue'
        );
        assert.ok(refreshedCompletions.includes('refreshedValue'));
        assert.equal(refreshedCompletions.includes('legacyOnly'), false);
        fs.writeFileSync(metadataPath, originalMetadataSource, 'utf8');
        await waitForCompletion(document, '<oak-card ', 'oakValue');
        assert.equal(await replaceDocument(document, originalSource), true);
        console.log('PASS metadata source mapping updates refresh imported component types');
        const missingClass = comparisonDiagnostics.find((diagnostic) => (
            diagnostic.code === 'oak-wxml-class-not-found'
        ));
        assert.equal(document.getText(missingClass.range), 'missingClass');
        assert.match(missingClass.message, /index\.less/u);
        assert.equal(
            await replaceDocument(
                lessDocument,
                `${originalLessSource}.missingClass { color: blue; }\n`
            ),
            true
        );
        const styleFixedDiagnostics = await waitForDiagnostics(
            documentUri,
            (diagnostics) => (
                diagnostics.some((diagnostic) => diagnostic.message.includes('missingLimit')) &&
                !diagnostics.some((diagnostic) => diagnostic.code === 'oak-wxml-class-not-found')
            ),
            'unsaved sibling LESS class update'
        );
        assert.equal(
            styleFixedDiagnostics.filter((diagnostic) => !String(diagnostic.code).startsWith('TS')).length,
            2
        );
        console.log('PASS sibling LESS classes refresh diagnostics before save');
        const comparisonDiagnostic = styleFixedDiagnostics.find((diagnostic) => (
            diagnostic.message.includes('missingLimit')
        ));
        assert.equal(
            comparisonDiagnostic.severity,
            vscode.DiagnosticSeverity.Hint
        );
        assert.equal(
            document.getText(comparisonDiagnostic.range),
            'missingLimit'
        );
        assert.doesNotMatch(
            comparisonDiagnostic.message,
            /WXML syntax error/u
        );
        console.log('PASS raw WXML comparisons publish linked diagnostics');

        assert.equal(
            await replaceDocument(
                document,
                '<view wx:for="{{hotelGroups}}" wx:for-item="row" wx:for-index="row" wx:key="id" />'
            ),
            true
        );
        const duplicateScopeDiagnostics = await waitForDiagnostics(
            documentUri,
            (diagnostics) => diagnostics.some((diagnostic) => (
                diagnostic.code === 'oak-mp-xml-duplicate-loop-scope-name'
            )),
            'duplicate wx:for scope declaration diagnostic'
        );
        const duplicateScopeDiagnostic = duplicateScopeDiagnostics.find((diagnostic) => (
            diagnostic.code === 'oak-mp-xml-duplicate-loop-scope-name'
        ));
        assert.equal(document.getText(duplicateScopeDiagnostic.range), 'row');
        assert.equal(
            duplicateScopeDiagnostic.severity,
            vscode.DiagnosticSeverity.Warning
        );
        console.log('PASS duplicate wx:for scope declarations publish an exact diagnostic');

        assert.equal(
            await replaceDocument(
                document,
                '<view class=>{{emptyTitle}}</view>'
            ),
            true
        );
        await new Promise((resolve) => setTimeout(resolve, 500));
        const emptyAttributeDiagnostics = getOakDiagnostics(documentUri);
        assert.equal(
            emptyAttributeDiagnostics.length,
            0,
            `An unfinished empty attribute must not invalidate the document: ${formatDiagnostics(emptyAttributeDiagnostics)}`
        );
        console.log('PASS unfinished empty WXML attributes remain locally parseable');

        assert.equal(
            await replaceDocument(
                document,
                '<view id="first" id="second">{{emptyTitle}}</view>'
            ),
            true
        );
        const duplicateAttributeDiagnostics = await waitForDiagnostics(
            documentUri,
            (diagnostics) => diagnostics.some((diagnostic) => (
                diagnostic.code === 'oak-wxml-duplicate-attribute'
            )),
            'duplicate WXML attribute diagnostic'
        );
        const duplicateAttributeDiagnostic = duplicateAttributeDiagnostics.find((diagnostic) => (
            diagnostic.code === 'oak-wxml-duplicate-attribute'
        ));
        assert.equal(document.getText(duplicateAttributeDiagnostic.range), 'id');
        assert.equal(
            duplicateAttributeDiagnostic.severity,
            vscode.DiagnosticSeverity.Error
        );
        assert.equal(
            duplicateAttributeDiagnostics.some((diagnostic) => (
                diagnostic.code === 'oak-wxml-analysis-failed'
            )),
            false
        );
        console.log('PASS duplicate WXML attributes stay scoped to the duplicate token');

        assert.equal(
            await replaceDocument(document, '<view><block></view>'),
            true
        );
        const malformedDiagnostics = await waitForDiagnostics(
            documentUri,
            (diagnostics) => diagnostics.length === 1 && (
                diagnostics[0].code === 'wxml-tag-unclosed'
            ),
            'mismatched WXML tag diagnostic'
        );
        assert.equal(
            malformedDiagnostics[0].severity,
            vscode.DiagnosticSeverity.Error
        );
        assert.equal(
            document.getText(malformedDiagnostics[0].range),
            '<block'
        );
        assert.match(
            malformedDiagnostics[0].message,
            expectedLocale === 'zh_CN'
                ? /在 `<\/view>` 之前/u
                : /before `<\/view>`/u
        );
        console.log('PASS mismatched WXML tags publish an exact diagnostic');

        assert.equal(
            await replaceDocument(document, '<view></view></view>'),
            true
        );
        const extraClosingDiagnostics = await waitForDiagnostics(
            documentUri,
            (diagnostics) => diagnostics.length === 1 && (
                diagnostics[0].code === 'wxml-tag-unexpected-close'
            ),
            'extra WXML closing tag diagnostic'
        );
        assert.equal(
            document.getText(extraClosingDiagnostics[0].range),
            '</view'
        );
        assert.match(
            extraClosingDiagnostics[0].message,
            expectedLocale === 'zh_CN'
                ? /没有找到对应/u
                : /no matching opening/u
        );
        console.log('PASS extra WXML closing tags publish an exact diagnostic');

        assert.equal(
            await replaceDocument(document, '<view><block /></view'),
            true
        );
        const incompleteClosingDiagnostics = await waitForDiagnostics(
            documentUri,
            (diagnostics) => diagnostics.some((diagnostic) => (
                diagnostic.code === 'wxml-tag-incomplete'
            )),
            'incomplete WXML closing tag diagnostic'
        );
        const incompleteClosing = incompleteClosingDiagnostics.find((diagnostic) => (
            diagnostic.code === 'wxml-tag-incomplete'
        ));
        assert.equal(document.getText(incompleteClosing.range), '</view');
        assert.match(
            incompleteClosing.message,
            expectedLocale === 'zh_CN'
                ? /补上末尾的 `>`/u
                : /add the final `>`/u
        );
        console.log('PASS incomplete WXML tags publish an exact diagnostic');
    } finally {
        if (lessDocument.getText() !== originalLessSource) {
            await replaceDocument(lessDocument, originalLessSource);
        }
        if (document.getText() !== originalSource) {
            await replaceDocument(document, originalSource);
        }
        await document.save();
    }
}

export {
    run,
};

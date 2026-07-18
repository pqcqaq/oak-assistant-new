import assert from 'node:assert/strict';
import test from 'node:test';
import { analyzeOakComponentSource } from '../src/oak/component-source';
import { createVscodeStub } from './harness';

test('oak component source analyzer module exists', () => {
    assert.equal(typeof analyzeOakComponentSource, 'function');
});

test('oak component source analyzer extracts properties data methods and formData keys', () => {
    const vscode = createVscodeStub();
    const source = `
export default OakComponent({
    formData({ data }) {
        return {
            summary: data,
            nestedTitle: data?.title,
        };
    },
    properties: {
        tripDemandId: '',
        handleCommit: (draft) => undefined,
    },
    data: {
        creatingTripDemand: false,
        handleCommitMp(draft) {
            this.handleCommit(draft);
        },
    },
    methods: {
        onConfirmMp() {},
        chooseAddressMp() {},
    },
});
`;

    const result = analyzeOakComponentSource(source, {
        filePath: 'D:/repo/src/components/tripDemand/upsert/index.ts',
        vscode,
    });

    assert.deepEqual(result.propertyNames.sort(), ['handleCommit', 'tripDemandId']);
    assert.deepEqual(result.dataFieldNames.sort(), ['creatingTripDemand', 'handleCommitMp']);
    assert.deepEqual(result.methodNames.sort(), ['chooseAddressMp', 'onConfirmMp']);
    assert.deepEqual(result.formDataKeys.sort(), ['nestedTitle', 'summary']);
    assert.ok(result.propertyEntries.every((entry) => entry.range));
    assert.ok(result.dataEntries.every((entry) => entry.range));
    assert.ok(result.methodEntries.every((entry) => entry.range));
    assert.ok(result.formDataEntries.every((entry) => entry.range));
});

test('oak component source analyzer tolerates TypeScript annotations and nested object literals', () => {
    const vscode = createVscodeStub();
    const source = `
export default OakComponent({
    properties: {
        postId: '' as string,
    },
    data: {
        navMetrics: {
            navHeight: 88,
        } as any,
        closeDateUpdateMp() {
            this.closeDateUpdate();
        },
    },
    methods: {
        async parseCurrentQuery(): Promise<void> {},
    },
});
`;

    const result = analyzeOakComponentSource(source, {
        filePath: 'D:/repo/src/pages/frontend/tripDemand/confirm/index.ts',
        vscode,
    });

    assert.ok(result.propertyNames.includes('postId'));
    assert.ok(result.dataFieldNames.includes('navMetrics'));
    assert.ok(result.dataFieldNames.includes('closeDateUpdateMp'));
    assert.ok(result.methodNames.includes('parseCurrentQuery'));
});

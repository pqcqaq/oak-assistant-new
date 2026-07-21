import { performance } from 'node:perf_hooks';

interface PerformanceProbeSnapshot {
    enabled: boolean;
    samples: Record<string, number[]>;
}

const enabled = process.env.OAK_MP_XML_TEST_PERFORMANCE === '1';
const samples = new Map<string, number[]>();
const noOp = (): void => undefined;

function recordPerformance(name: string, durationMs: number): void {
    if (!enabled) {
        return;
    }
    const values = samples.get(name) || [];
    values.push(durationMs);
    samples.set(name, values);
}

function startPerformance(name: string): () => void {
    if (!enabled) {
        return noOp;
    }
    const startedAt = performance.now();
    return () => recordPerformance(name, performance.now() - startedAt);
}

function measurePerformance<T>(name: string, operation: () => T): T {
    if (!enabled) {
        return operation();
    }
    const finish = startPerformance(name);
    try {
        return operation();
    } finally {
        finish();
    }
}

async function measurePerformanceAsync<T>(
    name: string,
    operation: () => Promise<T>
): Promise<T> {
    if (!enabled) {
        return await operation();
    }
    const finish = startPerformance(name);
    try {
        return await operation();
    } finally {
        finish();
    }
}

function getPerformanceSnapshot(): PerformanceProbeSnapshot {
    return {
        enabled,
        samples: Object.fromEntries(
            Array.from(samples, ([name, values]) => [name, [...values]])
        ),
    };
}

function clearPerformanceSamples(): void {
    samples.clear();
}

export {
    clearPerformanceSamples,
    getPerformanceSnapshot,
    measurePerformance,
    measurePerformanceAsync,
    recordPerformance,
    startPerformance,
};
export type { PerformanceProbeSnapshot };

import type { API, Snapshot } from 'typescript-native-api/dist/api/async/api';
import type { RequestFileEntries } from 'typescript-native-api/dist/api/fs';
import type { TypeScriptSDK } from 'typescript-native-api/dist/vscode/extensionApi';

export function supportsNativeTypeScriptSDK(sdk: TypeScriptSDK): boolean {
    const version = /^(\d+)\.(\d+)(?:\.|-)/u.exec(sdk.version);
    return Boolean(version && (Number(version[1]) > 7 || Number(version[1]) === 7 && Number(version[2]) >= 1));
}

/** A connection to the editor process, not a separately spawned compiler. */
export class NativeTypeScriptSession {
    private queue: Promise<unknown> = Promise.resolve();
    private canonical?: Snapshot;
    private overlay?: Snapshot;
    private closing?: Promise<void>;
    private revision = 0;
    private preparedRevision = -1;
    private openFiles: readonly string[] = [];
    private entries: RequestFileEntries = [];

    private constructor(
        private readonly api: API<true>,
        private readonly sdk: TypeScriptSDK,
        private readonly createFileSystemLayer: typeof import('typescript-native-api/dist/api/fs').createFileSystemLayer,
    ) {}

    static async connect(sdk: TypeScriptSDK): Promise<NativeTypeScriptSession> {
        if (!supportsNativeTypeScriptSDK(sdk)) throw new Error(`Oak native analysis requires TypeScript 7.1 or newer; received ${sdk.version}.`);
        const [runtime, filesystem] = await Promise.all([
            sdk.importModule('typescript/async'),
            sdk.importModule('typescript/fs'),
        ]);
        const api = await runtime.API.fromLSPConnection({ pipe: await sdk.initializeAPIConnection() });
        return new NativeTypeScriptSession(api, sdk, filesystem.createFileSystemLayer);
    }

    invalidate(): void { this.revision++; }

    /** Snapshot-owned nodes/types must not escape the callback or survive another request. */
    withSnapshot<T>(openFiles: readonly string[], entries: RequestFileEntries, analyze: (snapshot: Snapshot, api: API<true>) => Promise<T>): Promise<T>;
    withSnapshot<T>(openFiles: readonly string[], entries: RequestFileEntries, analyze: (snapshot: Snapshot, api: API<true>) => Promise<T>, cancellation: { readonly isCancellationRequested: boolean } | undefined): Promise<T | undefined>;
    withSnapshot<T>(
        openFiles: readonly string[],
        entries: RequestFileEntries,
        analyze: (snapshot: Snapshot, api: API<true>) => Promise<T>,
        cancellation?: { readonly isCancellationRequested: boolean },
    ): Promise<T | undefined> {
        if (this.closing) return Promise.reject(new Error('Oak native analysis session is closed.'));
        const operation = this.queue.then(async () => {
            if (cancellation?.isCancellationRequested) return undefined;
            if (!this.sdk.isCurrent()) throw new Error('The editor TypeScript SDK has changed or stopped.');
            if (this.overlay && this.preparedRevision === this.revision
                && openFiles.length === this.openFiles.length && openFiles.every((file, index) => file === this.openFiles[index])
                && entries.length === this.entries.length && entries.every(([file, content], index) => (
                    content === this.entries[index][1] && JSON.stringify(file) === JSON.stringify(this.entries[index][0])
                ))) {
                const result = await analyze(this.overlay, this.api);
                return cancellation?.isCancellationRequested ? undefined : result;
            }
            const revision = this.revision;
            const canonical = await this.api.getCurrentLanguageServerSnapshot(undefined, this.canonical);
            let overlay: Snapshot;
            try {
                overlay = await canonical.update({
                    openFiles: [...openFiles],
                    fileSystem: this.createFileSystemLayer(entries),
                    // update() is lazy; querying an old Program without this can return stale types.
                    ensurePrograms: true,
                });
            } catch (error) {
                await canonical.dispose();
                throw error;
            }
            await this.overlay?.dispose();
            await this.canonical?.dispose();
            this.canonical = canonical;
            this.overlay = overlay;
            this.preparedRevision = revision;
            this.openFiles = [...openFiles];
            this.entries = [...entries];
            if (cancellation?.isCancellationRequested) return undefined;
            const result = await analyze(overlay, this.api);
            return cancellation?.isCancellationRequested ? undefined : result;
        });
        // Preserve queue ordering after a failed request; the caller still receives the error.
        this.queue = operation.then(() => undefined, () => undefined);
        return operation;
    }

    close(beforeClose?: () => Promise<void>): Promise<void> {
        return this.closing ??= this.queue.then(async () => {
            try {
                await beforeClose?.();
                await this.overlay?.dispose();
                await this.canonical?.dispose();
            } finally {
                await this.api.close();
            }
        });
    }
}

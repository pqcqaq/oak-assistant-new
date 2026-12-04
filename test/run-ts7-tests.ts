import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { runTests } from '@vscode/test-electron';
import { createTestWorkspace } from './run-vscode-tests';

async function main() {
    const root = path.resolve(__dirname, '../..');
    const extensionRoot = process.env.OAK_TS7_EXTENSION_PATH || path.join(
        os.homedir(), '.vscode/extensions/typescriptteam.native-preview-1.0.1-win32-x64'
    );
    if (!fs.existsSync(path.join(extensionRoot, 'package.json'))) {
        throw new Error('Set OAK_TS7_EXTENSION_PATH to an installed TypeScript 7 extension.');
    }
    const workspace = createTestWorkspace({ typeScriptFallback: true, multipleProjects: true });
    const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'oak-ts7-profile-'));
    const ordinary = path.join(workspace, 'src/components/notOak');
    fs.mkdirSync(ordinary, { recursive: true });
    fs.writeFileSync(path.join(ordinary, 'index.ts'), 'export default {};');
    fs.writeFileSync(path.join(ordinary, 'web.tsx'), 'const ordinary: number = "bad"; export default ordinary;');
    fs.writeFileSync(path.join(workspace, 'src/components/renderProbe/importProbe.ts'), '/** Native import documentation. */ export const OakNativeImportProbe = 1;');
    const declarationComponent = path.join(workspace, 'node_modules/declaration-general/components/example');
    fs.mkdirSync(declarationComponent, { recursive: true });
    fs.writeFileSync(path.join(declarationComponent, '../../package.json'), JSON.stringify({ name: 'declaration-general', version: '1.0.0' }));
    fs.writeFileSync(path.join(declarationComponent, 'index.d.ts'), 'declare const component: unknown; export default component;');
    fs.writeFileSync(path.join(declarationComponent, 'web.d.ts'), 'export default function Render(props: { data: { declarationCount: number }; methods: { submit(): void } }): unknown;');
    const declarationReuse = path.join(workspace, 'src/components/declarationReuse');
    fs.mkdirSync(declarationReuse, { recursive: true });
    fs.writeFileSync(path.join(declarationReuse, 'index.ts'), 'import OakComponent from "declaration-general/components/example/index"; export default OakComponent;');
    fs.writeFileSync(path.join(declarationReuse, 'web.pc.tsx'), 'export default function Render(props) { return props.data.missingDeclaration; }');
    // Actual TS5 workspace dependency; the editor must still use the native TS7 SDK.
    fs.symlinkSync(path.join(root, 'node_modules/typescript'), path.join(workspace, 'node_modules/typescript'), 'junction');
    let workspaceArgument = workspace;
    if (process.env.OAK_TS7_MULTI_ROOT === '1') {
        workspaceArgument = path.join(workspace, 'test.code-workspace');
        fs.writeFileSync(workspaceArgument, JSON.stringify({
            folders: [{ path: '.' }, { path: 'projects/alpha' }, { path: 'projects/beta' }],
            settings: { 'js/ts.experimental.useTsgo': true, 'oak-assistant.debug.enabled': true },
        }));
    }
    try {
        await runTests({
        vscodeExecutablePath: process.env.OAK_VSCODE_EXECUTABLE || path.resolve(
            root, '../oak-cli/.vscode-test/vscode-win32-x64-archive-1.129.0/Code.exe'
        ),
        extensionDevelopmentPath: process.env.OAK_TS7_API_PROBE === '1' ? [extensionRoot]
            : [process.env.OAK_MP_XML_EXTENSION_PATH || root, extensionRoot],
        extensionTestsPath: path.join(__dirname, process.env.OAK_TS7_API_PROBE === '1' ? 'ts7-api-host' : 'ts7-host'),
        extensionTestsEnv: { OAK_TS7_TEST_WORKSPACE: workspace, OAK_TS7_EXPECT_MIDDLEWARE: process.env.OAK_TS7_EXPECT_MIDDLEWARE || '' },
        launchArgs: [workspaceArgument, '--user-data-dir', profile, '--extensions-dir', path.join(profile, 'extensions'),
            '--disable-extensions', '--skip-release-notes', '--skip-welcome', '--disable-workspace-trust'],
        });
    } finally {
        fs.rmSync(workspace, { recursive: true, force: true });
        fs.rmSync(`${workspace}-general-source`, { recursive: true, force: true });
        // Keep the isolated profile logs available for failures; never touch the user's profile.
        console.log(`TS7 Host logs: ${profile}`);
    }
}

main().catch(error => { console.error(error); process.exitCode = 1; });

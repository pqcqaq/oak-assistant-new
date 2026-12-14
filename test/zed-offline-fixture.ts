import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

export function createZedOfflineFixture() {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oak-zed-offline-'));
    const npmRoot = path.join(root, 'npm');
    const packages = path.join(npmRoot, 'node_modules');
    const scopedPackages = path.join(packages, '@typescript');
    fs.mkdirSync(scopedPackages, { recursive: true });
    fs.symlinkSync(path.resolve(__dirname, '../../node_modules/typescript-native-api'), path.join(packages, 'typescript'), 'junction');
    fs.symlinkSync(path.resolve(__dirname, `../../node_modules/@typescript/typescript-${process.platform}-${process.arch}`), path.join(scopedPackages, `typescript-${process.platform}-${process.arch}`), 'junction');

    const env = { ...process.env };
    let config: string;
    if (process.platform === 'win32') {
        env.LOCALAPPDATA = root;
        config = path.join(root, 'oak-assistant');
    } else if (process.platform === 'darwin') {
        env.HOME = root;
        config = path.join(root, 'Library', 'Application Support', 'oak-assistant');
    } else {
        env.XDG_CONFIG_HOME = root;
        env.HOME = root;
        config = path.join(root, 'oak-assistant');
    }
    fs.mkdirSync(config, { recursive: true });
    fs.writeFileSync(path.join(config, 'config.json'), JSON.stringify({ ts7: { path: npmRoot, autoUpdate: false } }));
    return {
        root,
        npmRoot,
        config,
        env,
        dispose() { fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); },
    };
}

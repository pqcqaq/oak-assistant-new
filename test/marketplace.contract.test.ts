import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import test from 'node:test';

const projectRoot = path.resolve(__dirname, '..', '..');
const readJson = (relativePath: string) => JSON.parse(
    fs.readFileSync(path.join(projectRoot, relativePath), 'utf8')
);

function resourcePathPatterns(whenClause: string): RegExp[] {
    const patterns: RegExp[] = [];
    const expression = /resourcePath\s*=~\s*\/((?:\\.|[^/])*)\//gu;
    for (const match of whenClause.matchAll(expression)) {
        patterns.push(new RegExp(match[1]));
    }
    return patterns;
}

test('uses the official oak-assistant marketplace identity', () => {
    const manifest = readJson('package.json');
    const lock = readJson('package-lock.json');

    assert.equal(manifest.name, 'oak-assistant-new');
    assert.equal(manifest.displayName, 'Oak Assistant (oak-team)');
    assert.equal(manifest.description, '%extension.description%');
    assert.match(manifest.version, /^\d+\.\d+\.\d+$/u);
    assert.equal(manifest.publisher, 'oak-team');
    assert.equal(manifest.icon, 'assets/oak_tree.png');
    assert.deepEqual(manifest.repository, {
        type: 'git',
        url: 'https://github.com/pqcqaq/oak-assistant-new',
    });
    assert.deepEqual(manifest.categories, ['Other']);
    assert.equal(manifest.engines.vscode, '^1.94.0');
    assert.ok(manifest.activationEvents.includes('workspaceContains:oak.config.json'));
    assert.equal(manifest.publishConfig.registry, 'https://registry.npmjs.org/');
    assert.equal(manifest.devDependencies['@xuchangzju/oak-cli'], 'file:../oak-cli');
    assert.equal(lock.name, manifest.name);
    assert.equal(lock.version, manifest.version);
    assert.equal(lock.packages[''].name, manifest.name);
    assert.equal(lock.packages[''].version, manifest.version);
    assert.equal(
        fs.existsSync(path.join(projectRoot, manifest.icon)),
        true,
        'The marketplace icon must be packaged from the legacy oak-assistant project.'
    );
});

test('keeps marketplace documentation bilingual and version-aligned', () => {
    const manifest = readJson('package.json');
    const readme = fs.readFileSync(path.join(projectRoot, 'README.md'), 'utf8');
    const changelog = fs.readFileSync(path.join(projectRoot, 'CHANGELOG.md'), 'utf8');
    const releases = changelog.split(/\n(?=## \[\d)/u).slice(1);

    assert.match(readme, /## 中文说明/u);
    assert.match(readme, /## English Overview/u);
    assert.match(readme, new RegExp(`current version[^\n]*${manifest.version}`, 'iu'));
    assert.ok(releases.length > 0);
    for (const release of releases) {
        assert.match(release, /### English/u);
        assert.match(release, /### 中文/u);
    }
});

test('publishes commands and settings under the oak-assistant namespace', () => {
    const manifest = readJson('package.json');
    const zhCnNls = readJson('package.nls.zh-cn.json');
    const commandIds = manifest.contributes.commands.map(
        (command: { command: string }) => command.command
    );
    const configurationKeys = Object.keys(manifest.contributes.configuration.properties);

    assert.ok(commandIds.length > 0);
    assert.ok(commandIds.every((command: string) => command.startsWith('oak-assistant.')));
    assert.ok(commandIds.includes('oak-assistant.createOakComponent'));
    assert.ok(commandIds.includes('oak-assistant.convertLegacyPageConfig'));
    for (const fileName of [
        'package.nls.json',
        'package.nls.zh-cn.json',
        'package.nls.zh-tw.json',
    ]) {
        const messages = readJson(fileName) as Record<string, string>;
        assert.equal(
            messages['command.createOakComponent'],
            'Create OakComponent'
        );
    }
    const createComponentMenu = manifest.contributes.menus['explorer/context'].find(
        (item: { command: string }) => item.command === 'oak-assistant.createOakComponent'
    );
    assert.ok(createComponentMenu);
    assert.match(createComponentMenu.when, /explorerResourceIsFolder/u);
    assert.match(createComponentMenu.when, /components/u);
    assert.match(createComponentMenu.when, /pages/u);
    assert.doesNotMatch(createComponentMenu.when, /\.\*components/u);
    assert.doesNotMatch(createComponentMenu.when, /\.\*pages/u);
    const matchesOakSourceFolder = (resourcePath: string) => resourcePathPatterns(
        createComponentMenu.when
    ).some((pattern) => pattern.test(resourcePath));
    assert.equal(
        matchesOakSourceFolder('D:\\Develop\\Projects\\oak\\TripSlayer\\src\\components\\common'),
        true,
        'The Explorer menu must match Windows component paths.'
    );
    assert.equal(
        matchesOakSourceFolder('/workspace/TripSlayer/src/components/common'),
        true,
        'The Explorer menu must match POSIX component paths.'
    );
    assert.equal(
        matchesOakSourceFolder('D:\\Develop\\Projects\\oak\\TripSlayer\\src\\pages\\frontend'),
        true,
        'The Explorer menu must match Windows page paths.'
    );
    assert.equal(
        matchesOakSourceFolder('D:\\Develop\\Projects\\oak\\TripSlayer\\src\\entities'),
        false,
        'The Explorer menu must stay scoped to src/components and src/pages.'
    );
    const convertPageConfigMenu = manifest.contributes.menus['explorer/context'].find(
        (item: { command: string }) => (
            item.command === 'oak-assistant.convertLegacyPageConfig'
        )
    );
    assert.ok(convertPageConfigMenu);
    assert.equal(
        manifest.contributes.commands.find(
            (item: { command: string }) => (
                item.command === 'oak-assistant.convertLegacyPageConfig'
            )
        )?.title,
        '%command.convertLegacyPageConfig%'
    );
    assert.equal(
        zhCnNls['command.convertLegacyPageConfig'],
        '转换为config.ts'
    );
    assert.doesNotMatch(convertPageConfigMenu.when, /explorerResourceIsFile/u);
    assert.match(convertPageConfigMenu.when, /!explorerResourceIsFolder/u);
    assert.match(convertPageConfigMenu.when, /resourceFilename == index\.json/u);
    const matchesLegacyPageJson = (resourcePath: string) => resourcePathPatterns(
        convertPageConfigMenu.when
    ).some((pattern) => pattern.test(resourcePath));
    assert.equal(
        matchesLegacyPageJson(
            'D:\\Develop\\Projects\\oak\\full-demo\\src\\pages\\frontend\\user\\info\\index.json'
        ),
        true
    );
    assert.equal(
        matchesLegacyPageJson('/workspace/full-demo/src/pages/frontend/user/info/index.json'),
        true
    );
    assert.equal(
        matchesLegacyPageJson('/workspace/full-demo/src/pages/frontend/index.json'),
        false,
        'Namespace index.json must not expose the page conversion command.'
    );
    assert.equal(
        matchesLegacyPageJson('/workspace/full-demo/src/components/user/info/index.json'),
        false
    );
    assert.ok(configurationKeys.length > 0);
    assert.ok(configurationKeys.every((key) => key.startsWith('oak-assistant.')));
    assert.equal(manifest.contributes.configuration.title, 'oak-assistant');
    assert.equal(manifest.scripts['vscode:prepublish'], 'npm run build');
    assert.equal(manifest.scripts.publish, 'npm run publish:marketplace');
    assert.match(
        manifest.scripts['publish:marketplace'],
        /package-vsix\.js --publish/u
    );
    const stagingScript = fs.readFileSync(
        path.join(projectRoot, 'scripts', 'package-vsix.ts'),
        'utf8'
    );
    assert.match(stagingScript, /'@xuchangzju\/oak-cli': oakCliManifest\.version/u);
    assert.match(stagingScript, /fs\.rmSync\(packageRoot/u);
    assert.match(stagingScript, /name !== '@xuchangzju\/oak-cli'/u);
    assert.match(stagingScript, /lib', 'vscode', 'componentReuse/u);
    assert.match(stagingScript, /lib', 'vscode', 'miniProgramShared/u);
    assert.match(stagingScript, /lib', 'shared', 'mini-program\.js/u);
    assert.match(stagingScript, /'\.\/component-reuse\/runtime'/u);
    assert.match(stagingScript, /'\.\/mini-program\/shared\/provider'/u);
    assert.match(
        stagingScript,
        /stagedRequire\(\s*'@xuchangzju\/oak-cli\/mini-program\/runtime'/u
    );
    assert.match(
        stagingScript,
        /stagedRequire\(\s*'@xuchangzju\/oak-cli\/mini-program\/runtime\/tsserverPlugin'/u
    );
});

test('keeps internal Oak TypeScript runtime identifiers stable', () => {
    const manifest = readJson('package.json');

    assert.equal(
        manifest.contributes.typescriptServerPlugins[0].name,
        'oak-wechat-mp-typescript-plugin'
    );
    assert.equal(
        manifest.dependencies['oak-wechat-mp-typescript-plugin'],
        'file:./typescript-plugin'
    );
});

test('does not rerun the source prepublish build inside the compiled VSIX staging tree', () => {
    const packageScript = fs.readFileSync(
        path.join(projectRoot, 'scripts', 'package-vsix.ts'),
        'utf8'
    );

    assert.match(packageScript, /delete stagingScripts\['vscode:prepublish'\]/u);
    assert.match(packageScript, /scripts: stagingScripts/u);
});

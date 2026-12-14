# Oak Assistant (oak-team) for Zed

Oak Assistant is for applications and business packages built with the **[Oak Framework](https://oak.51mars.com/)**. Oak components share data and methods in `index.ts` across multiple platform views. This extension connects those definitions to TypeScript, TSX, WeChat WXML and Alipay AXML in Zed.

For example, renaming a field in `OakComponent` can break both a React render and a Mini Program binding. Oak Assistant checks both against the same component. For general WXML syntax highlighting without an Oak project, use a general-purpose WXML extension instead.

[Oak Framework documentation](https://oak.51mars.com/) · [Source and issues](https://github.com/pqcqaq/oak-assistant-new/issues) · [Downloads](https://github.com/pqcqaq/oak-assistant-new/releases)

## Install

- **Zed registry:** Once listed, open Extensions and install **Oak Assistant (oak-team)** (`oak-assistant`). The extension downloads the matching language server from GitHub Releases on first use. No installer script is needed.
- **GitHub preview:** Check the release assets for your platform first. From a checkout of this repository, quit Zed and run `powershell -NoProfile -ExecutionPolicy Bypass -File .\install\install.ps1` on Windows or `sh ./install/install.sh` on macOS/Linux. This requires Node.js, curl and either Windows tar or Unix unzip. The script verifies the downloaded ZIP and refreshes the extension index on restart. Do not install both channels into the same profile.

When a TypeScript/TSX file is first opened, a lightweight Oak workspace check looks for the Oak setup in `.zed/settings.json`. It does not start the compiler. If any setting is missing, it offers **Enable now**, **Cancel**, or **Never ask in this workspace**. Only **Enable now** edits settings, using Zed's Workspace Edit so the change appears for you to review and save. The merge preserves comments, formatting and other language servers. The dismissal choice is scoped to the worktree and persists through extension updates. Your `oak.config.json`, `package.json` and dependencies are not changed.

The server uses Node.js from your worktree's PATH or Zed's managed Node when none is found. On first start, Oak Assistant installs a matching TS7 SDK and compiler into the user cache it shares with `oa`. The existing cached version starts immediately. Updates download in the background and take effect when the language server restarts. It does not replace your project's build tools. Install the application's dependencies and generate its domain as usual.

Release assets use `win32`, `darwin` or `linux` and `x64` or `arm64`. A target is available only if its `oak-language-server-<version>-<platform>-<arch>.tar.gz` exists for the extension version. The preview installer also requires the corresponding `oak-assistant-zed-...zip`. The original 4.1.2 release shipped only Windows x64.

## TypeScript runtime settings

Use the shared user config file to set an absolute local installation path or configure the registry mirror. Run the following commands from any terminal, including Zed’s terminal.

```sh
oa ts version
oa ts open
oa ts update
```

Set `autoUpdate` to `false` to turn off background updates. Zed can also set `lsp.oak-assistant.initialization_options.ts7.autoUpdate` for a session. The user config controls the executable path and mirror URL. See [runtime configuration and commands](../../docs/ts7-runtime-management.md) for the paths and JSON settings.

## Style highlighting

Oak resolves jumps to the original stylesheets. For highlighting there, install **LESS** (`less`) and **SCSS & SASS** (`scss`) from Zed Extensions. These provide separate Tree-sitter grammars for `.less` (including `.module.less`), `.scss` and indented `.sass`. Remove any `file_types` overrides that force these files to CSS or Plain Text.

Alternatively, quit Zed, run `node install/install.cjs --styles` from the repository root and restart Zed. This optional command uses curl and tar to install only missing style extensions from the Zed registry, verifying pinned SHA-256 checksums. It does not install or upgrade Oak, overwrite existing extensions or edit settings. Set `OAK_ZED_DATA_DIR` for a custom profile.

## Configure an Oak workspace

Merge the following into `.zed/settings.json` at the root you open in Zed. In a parent workspace containing several projects, put it at that parent root if you want it to apply to all of them. TypeScript and TSX are **opt-in**. These settings select Oak for those languages in the workspace; leave them out if you only want template support. The extension never rewrites your settings.

```json
{
  "file_types": {
    "Oak WXML": ["**/src/components/**/index.xml", "**/src/pages/**/index.xml"],
    "Oak AXML": ["**/src/components/**/index.ali.xml", "**/src/pages/**/index.ali.xml"]
  },
  "languages": {
    "TypeScript": { "language_servers": ["oak-assistant", "!vtsls", "!typescript-language-server", "..."] },
    "TSX": { "language_servers": ["oak-assistant", "!vtsls", "!typescript-language-server", "..."] },
    "Oak WXML": { "semantic_tokens": "combined" },
    "Oak AXML": { "semantic_tokens": "combined" }
  }
}
```

`.wxml` and `.axml` have their own language registrations. If another extension handles `.wxml`, add `"**/src/components/**/*.wxml"` and `"**/src/pages/**/*.wxml"` to the Oak WXML patterns. Do not map all XML files to Oak. If a second TypeScript server still reports duplicate diagnostics, set `language_servers` to `["oak-assistant"]` for TypeScript and TSX in this workspace.

## Try it in an Oak component

In an existing Oak project, create `src/components/greeting/index.ts`:

```ts
export default OakComponent({
    properties: { name: 'Oak' },
    data: { greeting: 'Hello' },
    methods: {
        welcome() { this.setState({ greeting: 'Welcome' }); },
    },
});
```

Add `web.tsx` in the same folder:

```tsx
export default function Greeting(props) {
    return <button onClick={() => props.methods.welcome()}>
        {props.data.greeting}, {props.data.name}
    </button>;
}
```

Add `index.xml` alongside it:

```xml
<button bindtap="welcome">{{greeting}}, {{name}}</button>
```

Hover `props`, complete `props.data.` or go to the definition of `welcome`. Temporarily change `greeting` to `greetign` in the TSX or template and check that a diagnostic appears. Undo the typo. No handwritten Render props type is required.

For a binding such as `<room-item guest-text="{{guestText}}" />`, go to definition on `guest-text` to open the child component's `properties.guestText`. On `{{guestText}}`, the same command follows the current component's data, property or local binding. The tag itself opens the component configured in `usingComponents`.

## What Oak checks

- `web.tsx`, `web.pc.tsx`, `render.native.tsx` and `render.desktop.tsx`: props inferred from `properties`, `data`, `formData` and `methods`, including reused components.
- Oak templates: component metadata, bindings, completions, hovers, definitions and diagnostics. Style modules and translation keys support checks and navigation to their sources.
- `src/entities/*.ts`: Oak schema diagnostics while editing. Domain generation and builds remain the project's responsibility.

Projects load as files open, including dependencies and project references. Initial type analysis can take longer than returning to a cached render. If the service is missing, check the buffer language and Zed's language server logs. For download errors check the versioned asset, GitHub access and Zed download permissions. For missing render data check the sibling `index.ts` and project dependencies.

## Development

Use the [release and testing guide](https://github.com/pqcqaq/oak-assistant-new/blob/main/docs/zed-release.md). The Zed registry builds this directory, not the optional GitHub preview ZIP. This extension is licensed under the [GNU GPL v3 or later](LICENSE).

### XML grammar

WXML and AXML reuse the XML grammar from `tree-sitter-grammars/tree-sitter-xml`, pinned at commit `5000ae8f22d11fbe93939b05c1e37cf21117162d`. The XML grammar is in the repository's `xml/` subdirectory, so `extension.toml` sets `path = "xml"`.

Zed compiles extension grammars with the WASI SDK. Set `WASI_SDK_PATH` to the SDK root if needed. To inspect the pinned grammar source:

```sh
git clone https://github.com/tree-sitter-grammars/tree-sitter-xml.git
cd tree-sitter-xml
git checkout 5000ae8f22d11fbe93939b05c1e37cf21117162d
cd xml
```

During Zed dev-extension build, the extension host checks out that exact grammar revision and compiles its checked-in `xml/src/parser.c` and `xml/src/scanner.c` with the WASI clang from `WASI_SDK_PATH`. The generated parser is installed as `grammars/xml.wasm` and kept outside version control.

The language `highlights.scm` queries provide base XML syntax coloring. Oak LSP semantic tokens add Rainbow Tags, attribute coloring, class value underlines, and JavaScript lexical coloring within template expressions. Matching tags and their brackets share a color. Nesting cycles through eight theme styles using the same tag pairing as VS Code. Expression coloring uses the installed TS7 scanner locally and does not wait for a TypeScript project to load. Plain XML text retains the editor foreground color. Per-language `semantic_token_rules.json` maps the Oak token types to the active theme. Use `semantic_tokens: "combined"` to combine these with Tree-sitter highlights. Full mode also receives complete template lexical tokens. Exact colors follow the user's Zed theme.

### Windows Host test

Build the extension with `cargo +stable build --locked --manifest-path adapters/zed/Cargo.toml --target wasm32-wasip2 --release` and create the runtime archive with `npm run package:zed`. Set `OAK_ZED_EXECUTABLE` to the installed Zed application and `OAK_ZED_XML_WASM` to the compiled grammar. Run `npm run test:zed:host`. The test loads the WASM and archive in a temporary profile and checks real Render/LESS and WXML diagnostics in Zed's LSP trace.

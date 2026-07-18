# Oak Assistant

Standalone VS Code tooling for Oak WeChat mini-program XML/WXML templates.

The project contains the editor extension, WXML language support, Oak TypeScript server plugin, and its contract/Extension Host tests. Build-time template diagnostics and metadata generation remain in `oak-cli`.

## Local development

This checkout expects the sibling repository layout:

```text
oak/
├── oak-assistant-new/
└── oak-cli/
```

Install dependencies and synchronize the generated Oak CLI runtime:

```powershell
npm install
npm run sync:oak-cli
```

The runtime copy is generated under `oak-cli-lib/` and is intentionally ignored. Set `OAK_CLI_ROOT` when Oak CLI is located elsewhere.

## Validation

```powershell
npm run test:contracts
npm run test:vscode
npm run package:vsix
```

The VS Code Extension Host tests use VS Code 1.129.0 to avoid the updater mutex race seen with the moving `stable` channel.
The runner honors `OAK_VSCODE_EXECUTABLE`, reuses a matching sibling `oak-cli/.vscode-test` archive when present, and otherwise downloads the requested test version normally.
Set `OAK_MP_XML_EXTENSION_PATH` to an installed extension directory to run the same Extension Host suite against packaged VSIX contents.

`package:vsix` creates a temporary production staging tree, includes the generated `oak-cli-lib` runtime and the TypeScript server plugin, and writes `oak-wechat-mp-xml-<version>.vsix` in the project root.

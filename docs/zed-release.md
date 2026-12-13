# Oak Assistant: Zed release checklist

The registry extension is `oak-assistant` in `adapters/zed`. It provides Oak-specific WXML/AXML language definitions and an Oak Framework language server, not a replacement for general XML highlighting. The TypeScript and TSX integrations are opt-in. Keep the ID stable for existing settings and installations.

## Build the candidate

1. Use a clean checkout of this repository next to a compiled `oak-cli` checkout. This repository uses `file:../oak-cli` for build-time types. The 4.1.3 candidate requires the template framework fields fix **after** `c25bbe1` (CLI 5.2.1). Record the actual CLI revision for each release. Check `git status` in both repositories. Install dependencies with `npm ci` in the extension checkout.
2. Align `package.json`, the two root versions in `package-lock.json`, `adapters/zed/extension.toml`, `SERVER_VERSION` in `adapters/zed/src/lib.rs`, and README versions. Move the unreleased notes in CHANGELOG to the dated version when releasing. The private Rust crate version is not the registry version.
3. Use a recent Node 22 (tested with 22.20 and 22.23), npm, curl, tar, stable Rust with `rustup target add wasm32-wasip2 --toolchain stable`, and zip/unzip on Unix. Point `OAK_ZED_XML_WASM` at the XML grammar compiled by Zed for the exact revision and subdirectory in `extension.toml`. Do not use an arbitrary grammar from a different extension. Zed builds its own grammar for the registry; this input is for preview ZIPs and host tests.
4. From the repository root, run:

```sh
npm run package:zed:release
npm run test:zed:release
```

The release build stages the same Oak CLI snapshot for all targets, downloads native dependencies from the npm registry, verifies their lockfile SHA-512 values before extraction, and writes six server tarballs, six preview ZIPs and `artifacts/SHA256SUMS-<version>.txt`. Linux includes glibc and musl watcher bindings. Do not mix old files from `artifacts/` into a release. Use only the names in the newly generated checksum file. The single-host `npm run package:zed` command is for development and will overwrite one tarball, invalidating the checksum set.

`test:zed:release` checks versions, manifests, archive hashes, WASM signatures, native executable and watcher architectures, and launches the **host** tarball against the TS7 protocol suite. On Unix the adapter and installer restore the executable bit on `tsc`; Windows-created tarballs do not preserve it. Cross-architecture checks do not imply execution. To run on another OS with the same candidate, transfer the artifacts and checksum file, compile the tests with `npm run build`, then run `npm run test:zed:release` there without repackaging.

## Test and release the server

Set `OAK_ZED_TRIPSLAYER` to a local TripSlayer checkout to include the real `tripOptionSubRoom/list/index.xml` hover and definition regressions in the packaged protocol test. The ordinary suite covers child attribute names vs. parent bindings, imported properties, nested loops, unsaved edits, multi-project AXML, union completions, incorrect assignment ranges, styles and locales.

On Windows, set `OAK_ZED_EXECUTABLE` to the installed Zed executable and retain `OAK_ZED_XML_WASM`. For style coverage set `OAK_ZED_STYLE_ARCHIVES` to a folder containing `oak-zed-less-0.1.0.tar.gz` and `oak-zed-scss-0.2.1.tar.gz` downloaded from `https://api.zed.dev/extensions/<id>/<version>/download`. The Host installs these via the same checksum-verified path as `--styles` and checks the load of each grammar with third-party language servers disabled. Run:

```sh
node --test dist/test/zed-host.test.js dist/test/zed-install.contract.test.js
```

The automated Host uses isolated profiles with a pre-staged runtime. It does not test downloading an unpublished asset. For 4.1.3, Windows x64 Host and Windows x64/Linux x64 (WSL Ubuntu) protocol tests ran locally. Windows arm64, Linux arm64 and both macOS builds require native validation; no macOS or Linux GUI test is implied.

Before requesting registry review:

- Review the exact changes, commit to a public branch, tag `v<version>`, and prepare a GitHub Release for that same commit. Upload the 12 files in the checksum manifest plus the manifest. Verify uploaded sizes and digests before making it public. Do not replace previously published assets. No VS Code Marketplace release is required for a Zed submission.
- Verify anonymous downloads for all six `oak-language-server-<version>-<target>.tar.gz` URLs. The Zed extension downloads these using the Zed API; it never downloads a preview ZIP. The standalone installer uses the latest release's matching ZIP and requires its GitHub SHA-256 digest.
- Manually install `adapters/zed` as a **dev extension** in a clean Zed profile from the exact proposed commit. Do not pre-seed `extensions/work`. Confirm first-use download, `oak-assistant` server startup and reuse on restart. Check the [README example](../adapters/zed/README.md) with the settings snippet: props hover, completion, navigation, a deliberate typo and recovery in TSX and WXML. Check AXML, LESS, translation keys, and a workspace with another unopened project. Verify that unrelated XML files are not claimed. Record OS, architecture, Zed version and commit. Repeat on supported native targets as available.

## Submit to the registry

Read the current [contribution guidelines](https://github.com/zed-industries/extensions/blob/main/CONTRIBUTING.md), [AI policy](https://github.com/zed-industries/extensions/blob/main/AI_POLICY.md), [prerequisites](https://zed.dev/docs/extensions/publishing/prerequisites), [license requirements](https://zed.dev/docs/extensions/publishing/license-requirements) and [publishing guide](https://zed.dev/docs/extensions/publishing/publishing-guide). A human maintainer must review the code, test the dev extension, make the contribution, write the PR description in their own words and handle maintainer feedback. Do not automate the upstream contribution or generate PR text for the maintainer.

In a personal fork of `zed-industries/extensions`, confirm the ID is still unused. Add `https://github.com/pqcqaq/oak-assistant-new.git` as the Git submodule `extensions/oak-assistant` and pin it to the reviewed public branch commit. Use the following root `extensions.toml` entry for this candidate:

```toml
[oak-assistant]
submodule = "extensions/oak-assistant"
path = "adapters/zed"
version = "4.1.3"
```

Run `pnpm install --frozen-lockfile` and `pnpm sort-extensions`. Check that the staged registry diff contains only `.gitmodules`, `extensions.toml` and the Oak submodule pointer. Submit one extension per PR. Explain the Oak-specific functionality in your own words and check the existing `wxml` entry for overlap. Keep the extension license in the subdirectory. For future updates, change the gitlink and matching version together following the [update guide](https://zed.dev/docs/extensions/publishing/updating-and-maintenance).

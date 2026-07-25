# Change Log

All notable changes to the "oak-assistant" extension are documented in this file.

## [Unreleased]

## [3.7.1] - 2026-07-25

- Fixed reused Render contracts being generated beside dependency source files, which could add an external `src/components/**/index.__oak_render_*_types.ts` root file and trigger TS6059 in consuming projects with `rootDir`.
- Kept virtual contracts beside the consuming wrapper while preserving hover, completion, diagnostics, source maps, debug artifacts, and definitions against the final reused component source.
- Added strict `rootDir`, external package junction, multi-level reuse, normal TypeScript Host, TypeScript 7 fallback, Render, and XML/WXML regression coverage.

## [3.7.0] - 2026-07-25

- Added recursive Oak component source reuse from published `src/components/**/index.ts` across Web, Mini Program, Native, Desktop, Render props, and XML/WXML TypeScript analysis, while preserving each consuming component's local Render, config, styles, and locales.
- Bundled the Oak CLI `componentReuse` runtime and source maps into the VSIX, including stable module-path rewriting, multi-level reuse, cycle/missing-source diagnostics, dependency invalidation, and cached TypeScript analysis.
- Fixed reused XML/WXML components to use precise tsserver symbol diagnostics instead of legacy wrapper-only undeclared-field warnings, with real VS Code 1.129 hover, completion, diagnostics, and definition coverage.

## [3.6.0] - 2026-07-25

- Added an Explorer context command that is shown only for folders under an Oak project's `src/components` or `src/pages` tree and creates current Oak component/page templates through a guided name, entity, Single/List, and multi-platform flow.
- Added project-local plus recursive Oak dependency entity discovery with nested-project isolation, virtual-component fallback, safe relative paths, deterministic Web PC/Mini Program/Native/Desktop file sets, and no-overwrite behavior.
- Added focused generator contracts and real VS Code 1.129 multi-project Extension Host coverage for command registration, recursive dependency candidates, page/component config selection, render naming, and generated files.

## [3.5.0] - 2026-07-25

- Added automatic Render props inheritance when a local component default-imports an Oak component as `OakComponent` and directly re-exports it, allowing the local Web, Web PC, Native, and Desktop Render to reuse the original component logic without manual props declarations.
- Recovered precise data and methods from linked source components or published platform Render declarations, with completion, expanded props hover, diagnostics, definition navigation, platform fallback, cycle protection, and per-project caching.
- Preserved declaration emit behavior: default builds keep untyped props as `any`, while `--emit-injection-types` emits stable public module references without virtual paths or Windows absolute imports.
- Added real tscBuilder, consuming declaration, TypeScript Language Service, and VS Code 1.129 Extension Host coverage; the Render gate passes with 95.17% line coverage.

## [3.4.0] - 2026-07-24

- Added precise virtual `.scss` / `.sass` module types for Native, iOS, and Android Oak Render files, with React Native-compatible `ViewStyle & TextStyle & ImageStyle` values.
- Added Dart Sass compilation for variables, partials, `@use`, imports, aliases, source definitions, dependency invalidation, completion, hover, navigation, debug output, and `--check-style-less` build diagnostics.
- Added focused Oak CLI contracts, a real tscBuilder project, a consuming Oak application build, and real VS Code Extension Host regression coverage for Native Sass styles.

## [3.3.2] - 2026-07-22

- Fixed Entity Schema diagnostics to deduplicate compatible inherited ActionDef state fields, accept stored `T[]` value arrays, and stop requiring ordinary reverse-relation targets to declare dynamic `entity/entityId` pointers.
- Added direct TripSlayer TypeScript Program and real VS Code Host regression coverage for all 48 compiler-accepted entities.

## [3.3.1] - 2026-07-22

- Fixed i18n hover Markdown so every locale value renders on its own line while preserving clickable locale definitions.
- Added real Extension Host assertions for Render, `this.t()`, XML, and WXML locale line breaks.

## [3.3.0] - 2026-07-22

- Added cached tsserver diagnostics for direct `src/entities/*.ts(x)` files, covering Schema inheritance, attributes, Action/Relation definitions, locale, indexes, metadata, and reverse pointers with multiple precise `TS93xx` results per file.
- Added inferred-project discovery, dependency Schema resolution, nested Oak project isolation, locale-aware cache invalidation, and visible analysis fallback diagnostics without changing schemaBuilder.
- Added real VS Code Host coverage for positive/negative entities, cross-file cycles and conflicts, nested projects, unsaved edits, TypeScript 7 fallback, installed VSIX layout, and a warm 120-entity performance contract.

## [3.2.8] - 2026-07-22

- Preserved precise Oak runtime WXML types such as `oakFullpath: string` when an editor TypeScript program cannot resolve the `WechatMiniprogram` property constraint.
- Fixed generated Render unions containing function and constructor signatures so they no longer emit TS1385 or TS1386.
- Added real Extension Host coverage for runtime WXML hover and diagnostics.

## [3.2.7] - 2026-07-21

- Added a reproducible real Extension Host performance matrix with structured cold/warm/cache-refresh samples for XML, WXML, Render, LESS, i18n, commands, decorations, and multi-project workflows.
- Cached and coalesced i18n link resolution, reducing background link work by 48% and TypeScript definition requests by 25% in the complex workspace fixture.
- Bypassed virtual TypeScript requests for metadata-owned tag/native completions, coalesced duplicate diagnostics, and removed redundant metadata reload analysis; the complete fixture improved by 9.1% without weakening type checking or navigation.

## [3.2.6] - 2026-07-21

- Resolved recursive Render LESS imports through the nearest TypeScript project's `baseUrl` and `paths`, including extended tsconfig files and exact/wildcard alias pairs.
- Preserved local and imported CSS Module classes, source definitions, and cache invalidation dependencies when a LESS file imports aliased framework styles.
- Applied JSX ancestor scopes consistently to dot access and static bracket access such as `Styles['article-selected']`, while leaving dynamic indexes unchanged.

## [3.2.5] - 2026-07-21

- Propagated Render LESS selector scopes from local JSX array initializers and `array.push(...)` producers to every statically resolved JSX insertion site.
- Preserved diagnostics when the same local JSX container is rendered both inside and outside the required selector scope.
- Removed the valid `btnWechatPay` and `btnItem` false positives in `oak-pay-business` while retaining unrelated real missing/scope diagnostics.

## [3.2.4] - 2026-07-21

- Propagated Render LESS selector scopes through reachable local function, arrow, memo, and ordinary JSX helper call chains.
- Kept mixed valid/invalid helper call sites type-safe through union receivers, while excluding event-handler calls from rendered DOM contexts.
- Added Oak CLI coverage and real VS Code Host regression tests for multi-level helpers, direct-child selectors, mapped JSX calls, and invalid call sites.

## [3.2.3] - 2026-07-21

- Preserved compound selectors plus descendant, direct-child, adjacent-sibling, and general-sibling combinators in Render LESS type injection.
- Added branch-accurate `:is`, `:where`, compound `:not`, `:local`, and `:global` handling with TypeScript interface inheritance, unions, and intersections.
- Added Fragment-aware and conditional JSX selector matching, Vite-compatible camelCase class aliases, and precise LESS navigation for those aliases.

## [3.2.2] - 2026-07-21

- Fixed nested LESS scope lookup so deep JSX descendants retain root classes and every satisfied parent selector scope.
- Kept classes from unsatisfied selector branches unavailable, preserving precise TypeScript completion and `TS2339` diagnostics.
- Added real VS Code coverage for using a root `.noData` class inside a `container2/list/avatar` subtree.

## [3.2.1] - 2026-07-20

- Fixed Ctrl+click on a LESS default import identifier or module path so it opens the real `.less` file instead of a memory-only virtual TypeScript module.
- Renamed generated LESS scope interfaces to readable `OakLessType_<classPath>` names while preserving collision-safe full paths.
- Added generated `*.__oak_less_module_*.ts` files to `node_modules/.cache/oak-render-debug` when Render debug output is enabled.

## [3.2.0] - 2026-07-20

- Added precise TypeScript CSS Module types for LESS imports in standard Oak Render files, including completion, diagnostics, hover declarations, and multi-definition navigation.
- Preserved nested LESS selector scope through JSX ancestors instead of flattening child classes into the root `Styles` object.
- Added the matching Oak CLI `--check-style-less` build check for tscBuilder and Vite diagnostics while keeping it disabled by default during compilation.
- Completed localization for extension-owned TypeScript compatibility messages, component metadata, and Render i18n diagnostics.

## [3.1.3] - 2026-07-20

- Fixed i18n hover and navigation to target the static key argument instead of the `t` function name.
- Preserved the default TypeScript hover and definition behavior for `t` and `this.t` themselves.
- Underlined the complete key text and kept locale JSON links available from the key.

## [3.1.2] - 2026-07-20

- Added clickable locale JSON definitions, Ctrl+click navigation, and solid underlines for static `t(...)` calls.
- Added i18n diagnostics, hover links, definitions, and underlines for `this.t(...)` in OakComponent index files.
- Cached OakComponent detection by TypeScript project version to avoid repeated editor analysis.

## [3.1.1] - 2026-07-20

- Reduced repeated Render contract analysis across Web, Web PC, and Native platforms.
- Avoided unnecessary TypeScript project graph updates when virtual Render scripts are unchanged.
- Improved watch-mode Render analysis reuse and added real multi-project editor responsiveness coverage.

## [3.1.0] - 2026-07-19

- Added cached i18n diagnostics for open Web, Web PC, Native, XML, and WXML render files.
- Added locale-value hover for `t(...)`, including local, common namespace, and entity locale keys.
- Added project-isolated XML/WXML virtual `ctx.t(...)` checking with exact source mapping.
- Added a detailed first-line XML diagnostic when TypeScript template analysis crashes because of excessively recursive types.
- Raised the Oak CLI peer baseline to `5.0.4` and expanded real VS Code multi-project coverage.

## [3.0.1] - 2026-07-19

- Fixed render destructuring completion for `props.data` and `props.methods`, including empty binding patterns.
- Mapped render member definitions to concrete `data`, `formData`, `properties`, and `methods` declarations in `index.ts`.
- Updated the bundled Oak CLI workspace to `5.0.4`.

## [3.0.0] - 2026-07-19

- Established `oak-assistant-new` as the standalone source repository and unique Marketplace name for `oak-team.oak-assistant-new`.
- Added Oak CLI-backed render props inference for Web, Web PC, and Native render files.
- Added tolerant WXML parsing, virtual TSX diagnostics, literal prop completion, and debug artifacts.
- Added first-definition LESS declaration previews while preserving multi-definition navigation.
- Renamed the Marketplace display name to `Oak Assistant (oak-team)`.

## [2.0.4] - 2026-07-19

- Rebuilt the extension around Oak CLI's shared TypeScript tooling.
- Added XML/WXML diagnostics, formatting, completion, navigation, semantic highlighting, and tolerant WXML parsing.
- Added inferred render props for Web, Web PC, and Native Oak components.
- Restored the official `oak-team.oak-assistant` Marketplace identity.

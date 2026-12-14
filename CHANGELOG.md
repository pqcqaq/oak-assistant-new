# Change Log / 更新日志

All notable changes to the Oak Assistant extension are documented in English and Chinese.

Oak Assistant 的重要变更均同时使用英文和中文记录。

## [4.2.0] - 2026-12-15

### English

- Zed and `oa` now share a per-user TypeScript 7 installation, not a running compiler process. Zed packages no longer bundle the SDK or compiler. VS Code still uses its existing TypeScript integration; project dependencies are unchanged.
- **Upgrading:** the first language service start needs network access unless you set `ts7.path` to a local SDK and matching platform package. The setup prompt itself does not download TypeScript. A cached runtime works offline and is reinstalled if its directory is removed.
- Cached starts check for updates in the background by default. Choose `stable`, `rc` (default) or `next`, configure a registry mirror, or disable automatic updates. Verified updates take effect on the next start.
- Use `oa ts list`, `check`, `update`, `install <version>`, `use <version>`, `rollback` or `open` to manage runtimes. Project commands now have per-command help and clearer option validation.

### 中文

- Zed 和 `oa` 共用用户级 TypeScript 7 安装，各自独立运行编译器。Zed 安装包不再内置 SDK 和编译器。VS Code 沿用原有 TypeScript 接入方式，不修改业务项目依赖。
- **升级须知：**首次启动语言服务需要联网，离线环境请提前将 `ts7.path` 指向包含 SDK 和对应平台编译器的安装目录。首次配置提示本身不会下载 TypeScript。已有缓存可离线启动；清理版本目录后，下次启动会重新安装。
- 有缓存时默认在后台检查更新，可选择 `stable`、`rc`（默认）或 `next` 渠道，指定镜像源或关闭自动更新。新版本通过校验后在下次启动时生效。
- 新增 `oa ts` 命令，支持查看版本、检查更新、安装、切换、回退及打开缓存目录。项目命令补充独立帮助和参数校验。

## [4.1.3] - 2026-12-14

### English

- Add a Zed workspace setup prompt with options to enable Oak, cancel or dismiss future prompts for this workspace. Match opening and closing tag colors by nesting depth.
- Prepare Oak Assistant for the Zed registry. The setup guide explains how Oak Framework components share data and methods across TSX and Mini Program templates.
- Keep XML bindings in the component's TypeScript project and prevent unresolved React props from turning the entire template into `any`. Add `--styles` for optional Zed LESS, SCSS and Sass highlighting.
- In VS Code and Zed, go to the child component's `properties` from an attribute name and to the caller from its binding. Share TS7 template analysis, show the declared prop type on hover and highlight the incorrect value on assignment errors.
- Build paired language server archives and preview ZIPs for Windows, macOS and Linux on x64 and arm64. Verify locked native dependencies and produce SHA-256 checksums. Restore compiler execute permissions on Unix after download.

### 中文

- 新增 Zed 工作区配置提示，可选择立即启用、取消或此工作区不再提示。模板按嵌套层级着色，开始与结束标签同色。
- 为 Zed 官方扩展目录准备 Oak Assistant，补充 Oak 框架文档、组件示例和工作区配置说明。
- XML 虚拟文件沿用组件的 TypeScript 项目配置，避免 React 声明缺失导致整个模板变成 `any`。支持通过 `--styles` 单独补装 Zed 的 LESS、SCSS 和 Sass 语法高亮。
- VS Code 与 Zed 的模板属性名跳转到子组件 `properties`，绑定表达式跳转到调用方。统一 TS7 模板分析，属性悬浮显示声明类型，赋值错误定位到传入值。
- 支持生成 Windows、macOS、Linux 的 x64 与 arm64 语言服务包和预览安装包。校验锁定的原生依赖，生成 SHA-256 清单，并在 Unix 下载后恢复编译器执行权限。

## [4.1.2] - 2026-12-13

### English

- Load TypeScript projects when files are opened and release unused snapshots when buffers close. Windows and macOS use native TypeScript file watching to avoid recursive client scans of ignored dependencies.
- Keep Render injection caches when switching between files and skip stale or cancelled diagnostic work. Cold project initialization still requires TypeScript analysis.
- Restore complete WXML/AXML coloring for tags, attributes and template expressions, underline class values, and keep plain text in the editor foreground color. Colors follow the active Zed theme.
- Add platform installation scripts that download the latest matching GitHub ZIP, verify SHA-256 and invalidate Zed's extension index after installation.
- Add real Zed Host, project lifecycle, performance and highlighting regression tests. Release archives are available for Windows x64.

### 中文

- 按打开文件加载 TypeScript 项目，关闭缓冲区时释放不再使用的快照。Windows 和 macOS 使用 TypeScript 原生文件监听，避免客户端递归扫描忽略的依赖目录。
- 切换文件时保留 Render 类型注入缓存，跳过过期或已取消的诊断任务。项目冷启动仍需执行 TypeScript 分析。
- 补全 WXML/AXML 标签、属性和模板表达式着色，为 class 值添加下划线，普通文本保留编辑器前景色。具体颜色遵循当前 Zed 主题。
- 新增各平台安装脚本，下载 GitHub 最新匹配 ZIP，校验 SHA-256，并在安装后使 Zed 扩展索引失效。
- 补充真实 Zed Host、项目生命周期、性能和着色回归测试。本次发布 Windows x64 归档。

## [4.1.1] - 2026-12-12

### English

- First Windows x64 Zed preview of Oak Assistant (oak-team). The extension shares Oak CLI analysis with VS Code and uses TypeScript 7.1 for Render, template and style checks. Enable TypeScript and TSX in project settings.

### 中文

- 首次发布 Oak Assistant (oak-team) 的 Zed Windows x64 预览版。与 VS Code 共用 Oak CLI 分析逻辑，使用 TypeScript 7.1 检查 Render、模板和样式。TS 与 TSX 需在项目配置中启用。

## [4.1.0] - 2026-11-03

### English

- Added a localized Explorer command that converts a TypeScript module under `src` into Oak's multi-platform layout. It creates selected web/mp/native/backend platform files using either a barrel directory or flat-suffix layout, adjusts relative imports when files move, previews the planned files, and supports conflict-safe undo.
- Fixed platform conversion so `import x = require('./x')` relative references are rewritten along with standard imports when moving into a directory layout. Conversion now aborts if the source changes during the confirmation flow, and undo refuses to overwrite files changed after conversion.

### 中文

- 新增本地化的资源管理器命令，可将 `src` 下的 TypeScript 模块转换为 Oak 多平台结构：按所选平台生成 web/mp/native/backend 文件，支持桶文件目录或文件平铺布局；移动文件时会调整相对导入，并提供文件预览与冲突保护的撤销能力。
- 修复目录布局转换未调整 `import x = require('./x')` 相对路径的问题；若确认期间源文件发生变化则中止转换，撤销时若生成文件已被修改也会拒绝覆盖。

## [4.0.0] - 2026-10-23

### English

- Added native TypeScript 7.1 editor analysis in the same language-service process while preserving the existing TypeScript 5/6 plugin path. TypeScript 7.1 remains a beta prerequisite for the native path.

### 中文

- 新增在同一语言服务进程内运行的 TypeScript 7.1 原生编辑器分析，同时保留 TypeScript 5/6 的现有插件路径。原生路径目前要求 TypeScript 7.1（Beta）。

## [3.8.7] - 2026-10-17

### English

- Bundled the Oak CLI `5.0.7` editor runtime, including the latest Render props contract inference for explicitly typed `formData` rows and `RowWithActions` fields.

### 中文

- 内置 Oak CLI `5.0.7` 编辑器 runtime，包含最新的 Render props 类型推导能力，能够保留显式声明的 `formData` 行类型以及 `RowWithActions` 字段。

## [3.8.6] - 2026-08-28

### English

- Fixed the published VSIX failing to activate because the bundled Oak CLI snapshot omitted the shared mini-program provider runtime. Packaging now validates the complete editor and tsserver runtime dependency closure before producing a VSIX.
- Fixed XML TypeScript features not initializing when an XML file is opened directly, especially from a parent multi-project workspace. The sibling script project is initialized on first use and requests use the nearest package root.

### 中文

- 修复已发布 VSIX 因内置 Oak CLI 快照遗漏小程序统一 provider runtime 而无法激活的问题。打包阶段现在会在生成 VSIX 前校验编辑器与 tsserver runtime 的完整依赖闭包。
- 修复直接打开 XML 时 TypeScript 类型能力未初始化的问题，尤其覆盖从父目录打开多项目工作区的场景。首次使用时会初始化同级脚本项目，并以最近的 package 根作为请求项目根。

## [3.8.5] - 2026-08-27

### English

- Fixed XML/WXML component navigation when a page-level `usingComponents` entry overrides a dependency component with the same tag. Explicit `@project` mappings now keep the local component source as the definition target, including parent-directory multi-project workspaces.

### 中文

- 修复页面级 `usingComponents` 使用同名标签覆盖依赖组件时，XML/WXML 标签跳转仍进入依赖源码的问题。显式 `@project` 映射现在会以项目本地组件作为定义目标，并覆盖从公共父目录打开多个项目的工作区场景。

## [3.8.4] - 2026-08-12

### English

- Shortened the legacy page config conversion Explorer command title to `Convert to config.ts`.

### 中文

- 将旧式页面配置转换命令的资源管理器菜单名称简化为“转换为config.ts”。

## [3.8.3] - 2026-08-11

### English

- Fixed the legacy page config conversion Explorer menu being hidden because its `when` clause referenced the nonexistent `explorerResourceIsFile` context key; nested Oak projects opened from a shared parent directory are now covered by the real VS Code Host suite.

### 中文

- 修复旧式页面配置转换菜单因引用不存在的 `explorerResourceIsFile` 上下文键而始终隐藏的问题；真实 VS Code Host 测试现已覆盖从公共父目录打开嵌套 Oak 项目的场景。

## [3.8.2] - 2026-08-10

### English

- Added an Explorer command for converting legacy page `index.json` files under `src/pages` into typed `index.config.ts` files while preserving the original JSON.
- The conversion maps legacy web route fields to `route`, keeps shared pull-down refresh compatibility, and moves WeChat page fields into `mp` without overwriting an existing target.

### 中文

- 新增资源管理器命令，可将 `src/pages` 下旧式页面 `index.json` 转换为带类型的 `index.config.ts`，并保留原 JSON。
- 转换会把历史 web 路由字段迁移到 `route`，保留下拉刷新兼容语义，并将微信页面字段归入 `mp`；已有目标文件时不会覆盖。

## [3.8.1] - 2026-08-10

### English

- Virtual Oak components now skip the Single/List prompt and no longer emit an invalid `isList` option.
- Created components and pages now include `locales/zh_CN.json` and `locales/en_US.json`; generated Render/XML templates use `t('title')`.
- Component creation now supports validated nested output paths with complete file and directory rollback after write failures.

### 中文

- 虚拟 Oak 组件现在会跳过 Single/List 选择，并且不再生成无效的 `isList` 配置。
- 新建组件和页面现在默认包含 `locales/zh_CN.json`、`locales/en_US.json`，生成的 Render/XML 模板通过 `t('title')` 使用文案。
- 组件创建现在支持经过校验的嵌套输出路径，并在写入失败后完整回滚文件和目录。

## [3.8.0] - 2026-08-08

### English

- Added i18n key completion inside `t(...)`, OakComponent `this.t(...)`, and XML/WXML template translation calls, including unfinished string literals and local, shared-namespace, and entity keys.
- Fixed false missing-key diagnostics in Web, Native, and Desktop Render files when tsserver's current directory is the project's `src` directory; locale resolution now uses the nearest package root.
- Added Oak CLI contract coverage and real VS Code Extension Host coverage for i18n completion, cache refresh, unfinished strings, and multi-platform entity locale resolution.

### 中文

- 新增 `t(...)`、OakComponent `this.t(...)` 以及 XML/WXML 模板翻译调用中的 i18n key 候选补全，支持未闭合字符串、本地 key、共享 namespace 和实体 key。
- 修复 tsserver 当前目录位于项目 `src` 目录时 Web、Native、Desktop Render 的实体 locale 被误判缺失的问题，现在按最近的 package 根目录解析 locale。
- 增加 Oak CLI 合同测试和真实 VS Code Extension Host 测试，覆盖 i18n 补全、缓存刷新、未闭合字符串以及多平台实体 locale 解析。

## [3.7.5] - 2026-07-26

### English

- Preserved explicit named types declared by OakComponent `data` and `properties` when generating Render props, so aliases such as `React.ReactNode` remain compact and accurate instead of expanding into implementation unions.
- Kept top-level `undefined` as an optional Render data property while leaving inline callable types, `typeof` queries, `as const`, and merged multi-branch `formData` inference on the existing TypeChecker path.
- Added Oak CLI contract coverage and real VS Code Extension Host coverage for alias-preserving Render props hover.

### 中文

- 生成 Render props 时保留 OakComponent `data` 和 `properties` 中显式声明的命名类型，使 `React.ReactNode` 等别名保持精确紧凑，不再展开为实现层的巨大联合类型。
- 顶层 `undefined` 仍转换为可选 Render data 属性；内联函数类型、`typeof` 查询、`as const` 和多分支 `formData` 合并继续使用原有 TypeChecker 推导链。
- 增加 Oak CLI 合同测试与真实 VS Code Extension Host 测试，覆盖 Render props Hover 的类型别名保留。

## [3.7.4] - 2026-07-26

### English

- Restored completion and hover metadata for npm mini-program components whose properties are declared through class fields or imported `props` modules, including TDesign components resolved through `package.json.miniprogram` and `/npm_components/...` paths.
- Unified Oak CLI build-time and Oak Assistant component-property analysis behind the bundled public Oak CLI API, with recursive dependency tracking for cache invalidation.
- Fixed Explorer `Create OakComponent` invocations that pass selected resource arrays so the guided component creation flow opens normally.

### 中文

- 恢复 npm 小程序组件的属性补全和悬浮信息，支持通过类字段或独立 `props` 模块声明属性的组件，包括通过 `package.json.miniprogram` 和 `/npm_components/...` 路径解析的 TDesign 组件。
- Oak CLI 构建期与 Oak Assistant 统一使用插件内置的 Oak CLI 公共组件属性分析 API，并递归跟踪依赖文件以正确失效缓存。
- 修复资源管理器调用 `Create OakComponent` 时携带所选资源数组会被误判为无效请求的问题，现在可以正常进入引导式创建流程。

## [3.7.3] - 2026-07-25

### English

- Fixed the Explorer "Create Oak Component" menu visibility on Windows by matching both backslash and slash resource paths.
- Added regression coverage for Windows and POSIX component/page paths while keeping the command scoped to `src/components` and `src/pages`.

### 中文

- 修复 Windows 下资源管理器“创建 Oak 组件”菜单不显示的问题，现在同时匹配反斜杠和正斜杠路径。
- 增加 Windows、POSIX 组件/页面路径回归测试，并继续将命令限制在 `src/components` 和 `src/pages` 范围内。

## [3.7.2] - 2026-07-25

### English

- Reworked the Marketplace README around the current Oak Assistant feature set, bundled runtime model, supported TypeScript versions, component reuse workflow, build checks, debug artifacts, and troubleshooting guidance.
- Made every maintained release entry bilingual and added a documentation contract that keeps future release notes bilingual and aligned with the extension manifest version.
- Corrected stale capability documentation that still described platform Render declaration recovery and workspace-local Oak CLI runtime loading.

### 中文

- 按当前 Oak Assistant 能力重写 Marketplace README，补充内置 runtime、TypeScript 版本边界、组件复用、编译检查、调试产物和故障排查说明。
- 将所有仍维护的版本记录改为中英文双语，并新增文档契约，确保后续发布说明保持双语且版本号与 manifest 一致。
- 修正能力文档中仍在描述“从平台 Render 声明恢复类型”和“运行时加载工作区 Oak CLI”的过期内容。

## [3.7.1] - 2026-07-25

### English

- Fixed reused Render contracts being generated beside dependency source files, which could add an external `src/components/**/index.__oak_render_*_types.ts` root file and trigger TS6059 in consuming projects with `rootDir`.
- Kept virtual contracts beside the consuming wrapper while preserving hover, completion, diagnostics, source maps, debug artifacts, and definitions against the final reused component source.
- Added strict `rootDir`, external package junction, multi-level reuse, normal TypeScript Host, TypeScript 7 fallback, Render, and XML/WXML regression coverage.

### 中文

- 修复复用 Render 合同错误生成到依赖源码目录的问题；该问题会把外部 `src/components/**/index.__oak_render_*_types.ts` 加入消费项目并触发 TS6059。
- 虚拟合同现在始终位于消费 wrapper 目录，同时保留最终复用源码上的悬浮、补全、诊断、source map、debug 产物和定义跳转。
- 补充严格 `rootDir`、外部包 junction、多层复用、正常 TypeScript Host、TypeScript 7 fallback、Render 和 XML/WXML 回归测试。

## [3.7.0] - 2026-07-25

### English

- Added recursive Oak component source reuse from published `src/components/**/index.ts` across Web, Mini Program, Native, Desktop, Render props, and XML/WXML TypeScript analysis, while preserving each consuming component's local Render, config, styles, and locales.
- Bundled the Oak CLI `componentReuse` runtime and source maps into the VSIX, including stable module-path rewriting, multi-level reuse, cycle/missing-source diagnostics, dependency invalidation, and cached TypeScript analysis.
- Fixed reused XML/WXML components to use precise tsserver symbol diagnostics instead of legacy wrapper-only undeclared-field warnings.

### 中文

- 新增从发布包 `src/components/**/index.ts` 递归复用 Oak 组件源码的能力，覆盖 Web、小程序、Native、Desktop、Render props 和 XML/WXML 类型分析，同时保留消费组件自己的 Render、config、style 和 locales。
- 将 Oak CLI `componentReuse` runtime 和 source map 打入 VSIX，支持稳定模块路径改写、多层复用、循环/缺源诊断、依赖失效和 TypeScript 分析缓存。
- 复用组件的 XML/WXML 改用精确 tsserver 符号诊断，不再依赖只理解 wrapper 的旧未声明字段检查。

## [3.6.0] - 2026-07-25

### English

- Added an Explorer command for creating Oak components and pages under `src/components` or `src/pages` through a guided name, entity, Single/List, and multi-platform flow.
- Added project-local and recursive dependency entity discovery, nested-project isolation, safe paths, deterministic platform file sets, and no-overwrite behavior.
- Added generator contracts and real VS Code multi-project Extension Host coverage.

### 中文

- 在资源管理器的 `src/components` 或 `src/pages` 下新增创建 Oak 组件/页面命令，依次选择名称、实体、Single/List 和多个目标平台。
- 支持当前项目与递归依赖实体发现、多项目隔离、安全路径、稳定的平台文件集合和禁止覆盖。
- 补充生成器契约与真实 VS Code 多项目 Extension Host 测试。

## [3.5.0] - 2026-07-25

### English

- Added automatic Render props inheritance for transparent Oak component reuse wrappers across Web, Web PC, Native, and Desktop.
- Recovered precise data and methods with completion, expanded hover, diagnostics, definitions, platform fallback, cycle protection, and per-project caching.
- Preserved declaration emit behavior and added `--emit-injection-types` output with stable public module references.

### 中文

- 为透明复用 Oak 组件的 wrapper 新增自动 Render props 继承，覆盖 Web、Web PC、Native 和 Desktop。
- 提供精确 data/methods 补全、展开悬浮、诊断、定义、平台回退、循环保护和项目级缓存。
- 保持默认声明输出行为，并通过 `--emit-injection-types` 输出稳定的公开模块类型引用。

## [3.4.0] - 2026-07-24

### English

- Added precise virtual `.scss` / `.sass` module types for Native, iOS, and Android Render files with React Native-compatible style values.
- Added Dart Sass compilation, aliases, source definitions, invalidation, completion, hover, navigation, debug output, and `--check-style-less` diagnostics.
- Added focused Oak CLI, tscBuilder, consuming-app, and real Extension Host coverage.

### 中文

- 为 Native、iOS 和 Android Render 新增精确的虚拟 `.scss` / `.sass` 模块类型，返回 React Native 可接受的样式值。
- 接入 Dart Sass、路径别名、源码定义、依赖失效、补全、悬浮、跳转、debug 输出和 `--check-style-less` 诊断。
- 补充 Oak CLI、tscBuilder、消费应用和真实 Extension Host 测试。

## [3.3.2] - 2026-07-22

### English

- Aligned Entity Schema diagnostics with schemaBuilder for inherited ActionDef state fields, stored `T[]` values, and ordinary reverse relations.
- Added TripSlayer Program and real VS Code Host coverage for all compiler-accepted entities.

### 中文

- 对齐 Entity Schema 诊断与 schemaBuilder：兼容继承 ActionDef 状态字段、存储型 `T[]` 值和普通反向关系。
- 使用 TripSlayer Program 和真实 VS Code Host 覆盖全部编译器可接受实体。

## [3.3.1] - 2026-07-22

### English

- Fixed i18n hover Markdown so every locale value renders on its own line while preserving clickable definitions.
- Added real Host assertions for Render, `this.t()`, XML, and WXML line breaks.

### 中文

- 修复 i18n 悬浮 Markdown，让每个语言值独占一行并保留可点击定义。
- 为 Render、`this.t()`、XML 和 WXML 换行补充真实 Host 断言。

## [3.3.0] - 2026-07-22

### English

- Added cached tsserver diagnostics for direct `src/entities/*.ts(x)` files, covering Schema inheritance, attributes, actions, relations, locale, indexes, metadata, and reverse pointers.
- Added inferred-project discovery, dependency Schema resolution, nested-project isolation, locale invalidation, and visible fallback diagnostics without changing schemaBuilder.
- Added positive/negative, multi-project, unsaved-edit, TypeScript 7 fallback, installed-VSIX, and performance coverage.

### 中文

- 为直接的 `src/entities/*.ts(x)` 新增缓存式 tsserver 诊断，覆盖 Schema 继承、属性、Action、Relation、locale、索引、元数据和反向指针。
- 在不修改 schemaBuilder 的前提下支持 inferred project、依赖 Schema、多项目隔离、语言失效和可见降级诊断。
- 补充正反、多项目、未保存编辑、TypeScript 7 fallback、已安装 VSIX 和性能测试。

## [3.2.8] - 2026-07-22

### English

- Preserved Oak runtime WXML types such as `oakFullpath: string` when WeChat property constraints cannot be resolved.
- Fixed generated Render unions containing function and constructor signatures so they no longer emit TS1385 or TS1386.
- Added real Host coverage for runtime WXML hover and diagnostics.

### 中文

- 当微信属性约束无法解析时，仍保留 `oakFullpath: string` 等 Oak runtime WXML 类型。
- 修复包含函数或构造签名的 Render 联合类型，避免生成 TS1385/TS1386。
- 补充 runtime WXML 悬浮和诊断的真实 Host 测试。

## [3.2.7] - 2026-07-21

### English

- Added a reproducible Extension Host performance matrix for XML, WXML, Render, LESS, i18n, commands, decorations, and multi-project workflows.
- Cached and coalesced i18n link resolution, reducing background work and TypeScript definition requests.
- Removed redundant virtual TypeScript and metadata work, improving the complete fixture by 9.1%.

### 中文

- 新增可复现的 Extension Host 性能矩阵，覆盖 XML、WXML、Render、LESS、i18n、命令、装饰和多项目流程。
- 缓存并合并 i18n 链接解析，减少后台工作和 TypeScript definition 请求。
- 移除重复虚拟 TypeScript 与 metadata 工作，完整复杂 fixture 提升 9.1%。

## [3.2.6] - 2026-07-21

### English

- Resolved recursive Render LESS imports through the nearest TypeScript project's `baseUrl` and `paths`, including extended configs and exact/wildcard aliases.
- Preserved local/imported classes, source definitions, and invalidation dependencies.
- Applied JSX ancestor scopes consistently to dot and static bracket access.

### 中文

- 通过最近 TypeScript 项目的 `baseUrl` 与 `paths` 递归解析 Render LESS import，支持继承配置和精确/通配别名。
- 保留本地/导入 class、源码定义和依赖失效。
- 对点访问和静态方括号访问统一应用 JSX 祖先作用域。

## [3.2.5] - 2026-07-21

### English

- Propagated Render LESS scopes from local JSX arrays and `array.push(...)` producers to resolved insertion sites.
- Preserved diagnostics when a container is rendered both inside and outside the required scope.
- Removed valid `btnWechatPay` and `btnItem` false positives while retaining real errors.

### 中文

- 将本地 JSX 数组和 `array.push(...)` 生产者的 Render LESS 作用域传播到静态可解析的插入点。
- 同一容器同时在合法与非法作用域渲染时继续保留诊断。
- 消除合法 `btnWechatPay`、`btnItem` 误报，同时保留真实错误。

## [3.2.4] - 2026-07-21

### English

- Propagated Render LESS scopes through reachable local function, arrow, memo, and ordinary JSX helper call chains.
- Kept mixed valid/invalid helper sites type-safe through union receivers and excluded event handlers from DOM contexts.
- Added Oak CLI and real Host regression coverage for helper chains and selector scopes.

### 中文

- 通过可达的本地函数、箭头函数、memo 和普通 JSX helper 调用链传播 Render LESS 作用域。
- 使用联合 receiver 保持合法/非法混合调用点的类型安全，并排除事件处理器调用。
- 补充 helper 调用链和 selector 作用域的 Oak CLI 与真实 Host 回归测试。

## [3.2.3] - 2026-07-21

### English

- Preserved compound selectors and descendant, child, adjacent-sibling, and general-sibling combinators in Render LESS types.
- Added branch-accurate `:is`, `:where`, compound `:not`, `:local`, and `:global` handling with interfaces, unions, and intersections.
- Added Fragment/conditional JSX matching, camelCase aliases, and precise LESS navigation.

### 中文

- 在 Render LESS 类型中保留复合选择器以及后代、子代、相邻兄弟和普通兄弟组合关系。
- 使用 interface、联合和交叉类型精确处理 `:is`、`:where`、复合 `:not`、`:local` 和 `:global`。
- 新增 Fragment/条件 JSX 匹配、camelCase 别名和精确 LESS 跳转。

## [3.2.2] - 2026-07-21

### English

- Fixed nested LESS lookup so deep JSX descendants retain root classes and every satisfied parent scope.
- Kept unsatisfied selector branches unavailable and preserved `TS2339` diagnostics.
- Added real Host coverage for root classes inside deep subtrees.

### 中文

- 修复嵌套 LESS 查找，使深层 JSX 后代仍能访问根 class 和所有已满足的父级作用域。
- 未满足的 selector 分支继续不可用并保留 `TS2339`。
- 补充深层子树使用根 class 的真实 Host 测试。

## [3.2.1] - 2026-07-20

### English

- Fixed Ctrl+click on LESS imports so it opens the real file instead of a memory-only TypeScript module.
- Renamed generated scope interfaces to readable `OakLessType_<classPath>` names.
- Added virtual LESS modules to the Render debug cache.

### 中文

- 修复 LESS import 的 Ctrl+点击，使其打开真实文件而不是内存虚拟 TypeScript 模块。
- 将生成作用域接口改为可读的 `OakLessType_<classPath>` 名称。
- 将虚拟 LESS 模块加入 Render debug 缓存。

## [3.2.0] - 2026-07-20

### English

- Added precise TypeScript CSS Module types for LESS imports in standard Oak Render files.
- Preserved nested selector scope through JSX ancestors instead of flattening classes.
- Added the Oak CLI `--check-style-less` build check and completed localization for editor-owned TypeScript and i18n messages.

### 中文

- 为标准 Oak Render 的 LESS import 新增精确 TypeScript CSS Module 类型。
- 通过 JSX 祖先保留嵌套 selector 作用域，不再扁平化所有 class。
- 新增 Oak CLI `--check-style-less` 编译检查，并补全编辑器 TypeScript/i18n 文案本地化。

## [3.1.3] - 2026-07-20

### English

- Moved i18n hover, underline, and navigation to the static key argument instead of the `t` function name.
- Preserved default TypeScript behavior for `t` and `this.t` themselves.

### 中文

- 将 i18n 悬浮、下划线和跳转定位到静态 key 参数，而不是 `t` 函数名。
- 保留 `t` 与 `this.t` 自身默认的 TypeScript 行为。

## [3.1.2] - 2026-07-20

### English

- Added clickable locale JSON definitions, Ctrl+click navigation, and solid underlines for static `t(...)` keys.
- Added matching support for `this.t(...)` in OakComponent index files.
- Cached OakComponent detection by TypeScript project version.

### 中文

- 为静态 `t(...)` key 新增可点击 locale JSON 定义、Ctrl+点击跳转和实线下划线。
- 在 OakComponent `index.ts` 中为 `this.t(...)` 提供相同能力。
- 按 TypeScript project version 缓存 OakComponent 识别。

## [3.1.1] - 2026-07-20

### English

- Reduced repeated Render contract analysis across platforms.
- Avoided unnecessary TypeScript project graph updates when virtual scripts are unchanged.
- Improved watch-mode reuse and real multi-project responsiveness coverage.

### 中文

- 减少多平台之间重复的 Render contract 分析。
- 虚拟脚本未变化时避免不必要的 TypeScript project graph 更新。
- 改进 watch 模式复用并补充真实多项目响应测试。

## [3.1.0] - 2026-07-19

### English

- Added cached i18n diagnostics and locale hover for open Render, XML, and WXML files.
- Added project-isolated virtual `ctx.t(...)` checking with exact source maps.
- Added a detailed first-line XML diagnostic for excessively recursive TypeScript analysis.
- Expanded real VS Code multi-project coverage.

### 中文

- 为已打开的 Render、XML 和 WXML 新增缓存式 i18n 诊断与语言值悬浮。
- 新增按项目隔离的虚拟 `ctx.t(...)` 检查和精确 source map。
- TypeScript 分析因类型递归过深崩溃时，在 XML 第一行显示详细诊断。
- 扩充真实 VS Code 多项目测试。

## [3.0.1] - 2026-07-19

### English

- Fixed Render destructuring completion for `props.data` and `props.methods`.
- Mapped member definitions to concrete `data`, `formData`, `properties`, and `methods` declarations.
- Updated the bundled Oak CLI baseline.

### 中文

- 修复 `props.data` 与 `props.methods` 的 Render 解构补全。
- 将成员定义映射到具体的 `data`、`formData`、`properties` 和 `methods` 声明。
- 更新内置 Oak CLI 基线。

## [3.0.0] - 2026-07-19

### English

- Established `oak-assistant-new` as the standalone source repository and Marketplace identity.
- Added Oak CLI-backed Render props inference, tolerant WXML parsing, virtual TSX diagnostics, literal prop completion, debug artifacts, and LESS previews.
- Renamed the Marketplace display name to `Oak Assistant (oak-team)`.

### 中文

- 确立 `oak-assistant-new` 独立源码仓库和 Marketplace 身份。
- 新增 Oak CLI 驱动的 Render props 推导、容错 WXML parser、虚拟 TSX 诊断、字面量属性补全、debug 产物和 LESS 预览。
- Marketplace 显示名改为 `Oak Assistant (oak-team)`。

## [2.0.4] - 2026-07-19

### English

- Rebuilt the extension around Oak CLI's shared TypeScript tooling.
- Added XML/WXML diagnostics, formatting, completion, navigation, semantic highlighting, tolerant parsing, and inferred Render props.
- Restored the official Oak Team Marketplace identity used at that stage.

### 中文

- 基于 Oak CLI 共享 TypeScript 工具重建插件。
- 新增 XML/WXML 诊断、格式化、补全、跳转、语义高亮、容错解析和 Render props 推导。
- 恢复当时使用的 Oak Team 官方 Marketplace 身份。

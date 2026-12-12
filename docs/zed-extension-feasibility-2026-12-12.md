# Oak Assistant 的 Zed 扩展可行性审计

日期为 2026-12-12。对照 Oak Assistant `56359a3`、本地 Oak CLI `c25bbe1`、Zed `7d0c075aec33f8adcf0dd800eaf02e3ab7d1a586` 和 TypeScript release-7.1 checkout `0f2841184`。Zed 扩展 ABI 以该 checkout 的 `zed_extension_api` 0.8.0 和 WIT 为准。功能统计来自 `package.json`、`extension.ts`、`src` 及 `typescript-plugin`，文档里遗漏的支付宝模板和多平台转换也纳入。

**可以做成一个可安装的 Zed 扩展。** WXML/XML/AXML、Render props 与样式、实体、i18n 的核心能力都有可行路线。Oak 规则和虚拟文件仍由现有 TypeScript runtime 执行。Zed 的 Rust/WASM 扩展负责注册语言、启动语言服务器和提供配置。三项项目树右键入口、原样的向导和默认常驻下划线有明确的公开 API 缺口，可保留操作能力并改用 Zed 的入口。

## 一、逐项能力与迁移判断

| 当前功能 | VS Code 实现入口 | Zed 方案与可保留程度 |
| --- | --- | --- |
| WXML、AXML 语言，XML 中的 Mustache、指令与标签语法着色 | `contributes.languages`、4 个 TextMate grammar/injection 条目、语言配置 | 用 Tree-sitter grammar、`highlights.scm`、`brackets.scm`、`indents.scm` 等。先复用 XML grammar，验证 Mustache、`wx:`、`a:`、WXS/SJS 边界后决定是否扩 grammar。用 `file_types` glob 关联 Oak `index.xml` 和平台后缀，按服务端路径和项目根复核，避免把所有 XML 当 Oak。Zed 的 XML 语言来源于 XML 扩展，也可自带 Oak 模板语言。 |
| XML/WXML/AXML 格式化 | `registerDocumentFormattingEditProvider`、`TextEdit.replace`、`format.maxLineLength` | `textDocument/formatting`，复用 `formatXmlDocument` 和格式参数。Zed 有其他 XML formatter 时按语言选中 Oak server 的 formatter。可保留普通 XML 格式化入口，Oak 语义检查仍按文件范围限制。 |
| 微信及支付宝原生标签、属性、类型、布尔值和枚举；标签插入与文档 | `registerCompletionItemProvider`、`SnippetString`、`registerHoverProvider`、Markdown | `textDocument/completion`、snippet、`textEdit`、`completionItem/resolve`、`textDocument/hover`。复用内置目录和 metadata。精确替换 `currentStep="n"` 一类正在编辑的属性值。 |
| 小程序指令、事件绑定、Mustache；`wx:for`/`a:for` 和自定义循环项 | 同上，加 `registerDocumentSemanticTokensProvider` | 用 LSP 补全、hover、definition 和 semantic tokens。回归 `wx:key="*this"`、可访问字段、嵌套作用域、事件方法、未闭合字符串。语义颜色受 Zed `semantic_tokens` 设置及 theme 规则控制。 |
| 自定义组件标签、组件属性、枚举、配置/源码定位 | `metadata/store.ts`、`component-config.ts`、completion/hover/definition | 用相同的配置优先级、最近项目、`usingComponents`、`@project` 和依赖解析。经 LSP 返回结果，未保存 config 用文档缓存提供。纯声明依赖与发布源码复用分别验证。 |
| 标签漏闭合、多闭合、错配、重复属性、半成品属性，条件分支和循环规则 | `createDiagnosticCollection`、编辑器文档变更、共享 WXML parser | `publishDiagnostics` 或 `textDocument/diagnostic`。沿用容错 parser、code、severity 与定位逻辑。Tree-sitter 用于编辑器语法，Oak parser 仍负责 Oak 诊断。若普通 XML 服务也报同类问题，按语言配置避免重叠。 |
| 未声明 data/methods、formData-only、框架内置属性、模板 TypeScript 诊断 | 虚拟 TSX、Oak tsserver 请求或 TS7 SDK、source map | Oak LSP 协调同级 `index.ts/tsx`、模板作用域及虚拟 TSX，将诊断、hover、补全和跳转映射回原文档。保留 `oakFullpath` 等框架属性和原版本的候选规则。TypeScript 接入见第三节。 |
| 标签、组件、循环别名、数据、事件与模板符号跳转 | `registerDefinitionProvider`、`Location`、辅助的 `openTextDocument` | `textDocument/definition` 返回 `Location` 或能力协商后的 `LocationLink`，本地/跨文件多个定义保留。涵盖 `<template name/is>`、`import/include` 和自定义组件实际实现。 |
| image、import、include、外部 wxs/sjs 等本地资源导航、缺失提示 | `resource-navigation.ts`、资源分析、Definition/Hover、诊断集合 | 用 LSP definition、documentLink、hover 和 diagnostics，复用 URL 与本地路径的区分规则。远程资源及 Windows 路径需用 URI 编解码。 |
| XML class，LESS 递归导入、缺失 class、跳转及首条定义内容 hover | `style-navigation.ts`、`style-links.ts`、hover/definition、decoration | LSP 可提供首条样式内容、全部定义及诊断。单目标可补 documentLink，多目标应优先 definition 选择列表。已解析 class 的默认常驻实线下划线见下一行。 |
| 已解析 XML class / i18n key 的实线链接装饰 | `createTextEditorDecorationType`、`setDecorations`、可见/活动编辑器事件 | Zed documentLink 和 modifier-hover 可提供链接反馈。公开 ABI 没有任意范围的常驻装饰。语义 token 样式可配置，但适用范围、主题及下划线视觉需 Host 验证。原样显示需要 Zed 编辑器支持。 |
| Rainbow Tags，开闭标签使用按嵌套深度分配的颜色 | `rainbow-tags.ts` 按层列表计算，以多个 decoration 类型绘制 | 保留同一深度算法，改用几个 token 类型/修饰符和 Zed semantic token rules。`brackets.scm` 的彩虹括号可补匹配体验。颜色外观和默认启用方式由 Zed 主题/设置决定。 |
| Web/PC/Mobile、Native、Desktop 系列 Render 自动推导 props | `typescriptServerPlugins`；Native provider + `registerLspMiddleware` | 可复用 `createOakNativeRenderContract`、`createOakNativeVirtualRender` 与旧插件。`properties`、data/formData 多返回分支、methods、entity/list、显式类型、便携类型及 props 展开 hover 均是共享语义。vtsls 路线和 TS7.1 路线见第三节。 |
| 通过依赖的 index.ts 直接复用组件，纯声明发布的 Render 回退 | `componentReuse`、Native/旧合同、虚拟文件和定义源映射 | 复用源码展开、原依赖模块路径、平台声明回退。必须保留消费组件自己的样式、locale 和 config，且正确跳到依赖源码或声明。 |
| TSX LESS Modules 检查、补全、悬浮、跳转 | Render virtual source、tsserver LanguageService / Native overlay | 复用 `lessModule` 与 Render 作用域逻辑。保留相对/包/alias imports、点和静态方括号、camelCase、后代/子代/兄弟、辅助组件和数组插入等现有语义。样式 import 跳真实 LESS，虚拟文件路径不直接暴露给用户。 |
| Native SCSS/Sass 样式类型 | Dart Sass、Render 样式虚拟声明、TypeScript 语义服务 | 同一 Node 语言服务器复用 Dart Sass、partials、`@use`/导入、依赖刷新和 `ViewStyle & TextStyle & ImageStyle`。开发诊断由 LSP 发出。 |
| Entity Schema 即时诊断 | `entityDiagnostics.ts` / `nativeEntityDiagnostics.ts`、TS 插件/诊断集合 | 复用实体规则和 TS AST/checker 适配，向 `src/entities/*.ts` 发布多条独立结果。保留 TS9300–9327、TS9399、继承与依赖符号、Action/State/ActionDef、关联、locale、index 等规则，按最近项目与文档版本分区缓存。 |
| Render `t()`、组件 `this.t()`、模板 `t()` 的 i18n | tsserver 代理/Native provider、`i18n-links.ts` | 复用本地、`namespace::key`、`entity:key`、动态表达式和占位符校验。warning、候选、hover 每种语言一行、跳 JSON 字段可用 LSP。选择多语言目标保留 definition，单条 hover 链接的精确位置需要实际点击验证。 |
| tsserver 出错时首行诊断、升级提示、日志、性能计量 | `DiagnosticCollection`、通知、OutputChannel、设置命令 | `publishDiagnostics` 在模板首行保留原因与解决建议，`window/showMessage` 和 `window/logMessage` 承载消息，Zed LSP log 查看输出。VS Code 的专用设置按钮改成文案/配置说明。服务器崩溃由 Oak LSP 管理子进程状态。 |
| metadata 查找/合并/重载、项目隔离、未保存内容、设置、虚拟文件 debug | `workspace.*`、`RelativePattern`、watcher、`env.language`、fs 缓存和 `.cache` 输出 | LSP 文档同步、工作区列表、`workspace/configuration`、watch 通知加按需文件签名。每 URI 找最近 Oak 项目，workspace/worktree 只是容器。`initialize.locale` 可取时采用，亦提供显式语言设置。虚拟文件和 source map 仍输出到归属项目的 `.cache`。 |

### 八个命令

| VS Code 命令 | 当前 API 或操作 | Zed 可交付入口 |
| --- | --- | --- |
| `createOakComponent` | 项目树目录菜单、`showInputBox`、实体及平台 `showQuickPick` | Oak CLI + Zed task/终端。重用最近 `pages/components`、多层依赖实体、虚拟组件跳过 List/Single、平台文件与 locales 生成。LSP action 可从已打开文件提供快捷入口，但项目树目录本身没有等价公开入口。 |
| `convertLegacyPageConfig` | 仅页面 `index.json` 的菜单、打开结果文件 | Code action 或 task。Code action 需要让 Oak server 附着 JSON 并按 URI 精确过滤，支持创建 config，保留原 JSON。`window/showDocument` 用于打开结果。 |
| `convertToMultiPlatform` | TS/TSX 菜单、多选、目录/平铺、预览/确认、生成后撤销 | Code action 提供显式方案，或 CLI 交互保持多选和预览。LSP `WorkspaceEdit` 有 create/rename/delete/text edits，仍需实测多文件 undo 及失败回滚。可直接复用现有计划和回滚逻辑。 |
| `reloadMetadata` | 注册命令、状态提示 | 文档内 action 执行服务器重载，配合 watcher 自动刷新。Zed 重启语言服务器也是恢复入口。 |
| `showStatus` | 当前活动编辑器及消息 | Code action 或任务查询文件归属项目、backend、metadata 和当前分析状态，输出到 LSP 日志或消息。 |
| `showCurrentProps` | 读当前标签，显示 props 统计/列表 | 标签 hover 保留摘要，也可用 Code action 查询列表。 |
| `pickCurrentProp` | 3 组快捷键 × 3 条，`editor.action.triggerSuggest`、quick pick、`editor.edit` | 用普通 LSP 属性补全精确替换当前属性名，Zed 自带补全快捷键可用。完整独立 QuickPick 交互没有 WASM 替代项。 |
| `toggleComponentTagHover` | `WorkspaceConfiguration.update`、提示 | 读 Zed LSP settings。文档级服务器开关可通过 action 落在内存，持久化优先由用户的项目配置管理。 |

### 编译期能力

Oak CLI 自己负责 metadata 生成、WXML 检查、JS/声明 emit、`--emit-injection-types`、`--check-style-less`、`--ts7` 和构建/watch。Zed 可通过 tasks 调用这些 CLI 命令，语言服务器消费同一公开 runtime。构建结果仍由 CLI 和 oak-domain 决定。VSIX 目前固定打包公开 CLI runtime，Zed 服务包也应固定版本和产物，避免工作区多个 CLI 版本改变编辑器行为。

## 二、VS Code API 台账

直接扫描 `extension.ts` 与 `src` 中 `vscode.{languages,workspace,window,commands,extensions,env}`，对 optional chaining 归一化后是 33 个不同的命名空间成员。以下另外列出在对象/SDK 上的调用和清单贡献点，避免用这个计数冒充全部对象方法或类型数。

| 组 | 当前调用 | Zed / LSP 替换 |
| --- | --- | --- |
| `languages`，7 | `createDiagnosticCollection`、`registerCompletionItemProvider`、`registerDefinitionProvider`、`registerDocumentFormattingEditProvider`、`registerDocumentSemanticTokensProvider`、`registerHoverProvider`、`registerSignatureHelpProvider` | server capabilities、相应 `textDocument/*` 请求、diagnostics 与 semantic tokens，及 `completionItem/resolve`。 |
| `workspace`，10 | `getConfiguration`、`getWorkspaceFolder`、`workspaceFolders`、`textDocuments`、`openTextDocument`、`createFileSystemWatcher`、`onDidChangeConfiguration`、`onDidOpenTextDocument`、`onDidChangeTextDocument`、`onDidCloseTextDocument` | 初始化和动态 workspace folders、文档同步及服务器文档表、LSP configuration/watch，或 `Worktree` 的配置和只读能力。读取分析目标可由服务器完成，打开到用户当前窗口由 `showDocument` 或 definition 完成。 |
| `window`，12 | `activeTextEditor`、`visibleTextEditors`、`onDidChangeActiveTextEditor`、`onDidChangeVisibleTextEditors`、`createOutputChannel`、`createTextEditorDecorationType`、`showTextDocument`、`showInformationMessage`、`showWarningMessage`、`showErrorMessage`、`showInputBox`、`showQuickPick` | 文档 URI 和发来的选区表示请求上下文。LSP 日志、通知、`showDocument`、`showMessageRequest` 支持简单动作选择。公开扩展接口没有对应的可见编辑器枚举、自定义输入框、多选 QuickPick 和任意 decoration。 |
| `commands`，2 | `registerCommand`、`executeCommand` | CodeAction、CodeLens、`workspace/executeCommand`、项目任务和用户绑定。可绑定现有 Zed action，LSP server command 不等于注册全局菜单/命令。 |
| `extensions` 与 `env`，各 1 | `extensions.getExtension`、`env.language` | 语言服务器版本握手、匹配的 SDK 和工具配置。翻译仍复用 Oak 字典。 |
| 对象和数据结构 | `ExtensionContext.subscriptions`、`Disposable`、watcher create/change/delete、`Configuration.update`、`TextEditor.edit`/`setDecorations`、`TextDocument` 文本/位置/版本、`Uri.file`/`with`、`Range/Position/Location`、`Diagnostic`、`CompletionItem/List`、`Hover/MarkdownString`、`SignatureHelp`、`SemanticTokensBuilder`、`TextEdit` | server 生命周期和 per-document 版本管理、LSP 类型及 UTF-16 坐标，JSON-RPC 取消加代际检查。对象级编辑走 LSP `WorkspaceEdit`，颜色走 grammar/semantic tokens。 |
| VS Code 特定系统命令、插件与 SDK | `typescript.tsserverRequest`、`vscode.executeDefinitionProvider`、`editor.action.triggerSuggest`、`workbench.action.openSettings`、内置 TS 扩展 `activate/getAPI/getTypeScriptVersion/configurePlugin`、Native Preview `onLanguageServerInitialized`/`registerLspMiddleware`/`initializeAPIConnection`，兼容探测还要求 `registerContentMappers` | vtsls 设置与协议、自有 LSP 内调用共享服务、由编辑器正常触发补全。Native Preview SDK 的挂接改为 Oak LSP 启动 tsgo 并连 API pipe。当前注册检查包含 Content Mapper 方法，Render `.tsx` 的主链用快照 overlay。 |
| `package.json` 静态贡献 | 2 个语言、4 个 grammar、1 个 TS 插件、8 个命令、3 个 explorer 菜单、9 条 keybinding、5 个配置；另有 activationEvents 和 NLS | `extension.toml`、Tree-sitter queries、LSP settings、可选语言/服务器和 Zed task/keymap。WASM manifest 没有 VS Code 式 explorer menu/command contribution；语言服务器由匹配语言启动，Oak 项目判断放服务器。 |

## 三、TypeScript 接入

### 优先验证 TS7.1 方案

让 Rust/WASM 扩展启动 `oak-language-server`，在用户选择 Oak TypeScript 后，由这个服务器代理 Zed 与 `tsgo --lsp --stdio`。每个 Oak LSP 实例管理一个匹配版本的 tsgo 后端。普通 TypeScript/TSX 请求和文档变更转发给 tsgo。Oak Render 请求从同一 tsgo 的快照派生 overlay，生成 props/样式虚拟合同，复用 Oak CLI 的诊断、跳转和候选映射。WXML/AXML 则由 Oak LSP 直接处理，必要时把虚拟 TSX 作为该快照的临时输入。TS7.1 的 `custom/initializeAPISession` 可从同一 LSP 连接请求返回 API pipe，用 `API.fromLSPConnection` 连接。公开 Zed 扩展 ABI 提供自己启动 server 的钩子，无法给已经独立运行的 TS server 安装任意响应拦截器。TS7 路线的 TS/TSX 挂载应 opt-in，通过 Zed `language_servers` 明确选择并禁用同一缓冲区的 vtsls，避免双诊断。

**已实测底层连接。** Windows 上启动本地 TypeScript 7.1.0-beta `tsc.exe --lsp --stdio`。用 stdio 发送 `initialize`、`initialized`、`custom/initializeAPISession`。随后 `didOpen` 传入只存在于内存的 TypeScript 文本，普通 LSP `textDocument/hover` 读到了 `"unsaved"`，相同进程的 `getCurrentLanguageServerSnapshot` 读取的 SourceFile 与该缓冲区完全一致。两侧为同版本 SDK 与 native binary，无第二个 compiler 进程。探针使用 `node -e` 与现有依赖，测试输出含 shutdown 时的 `context canceled`，进程退出码为 0。该探针覆盖协议握手和未保存文本共享，Zed Host 与 Oak 派生注入还待验收。

实现时优先迁移现有 Native 请求处理和版本失效逻辑，其他 TS 的引用、rename、代码动作、语义 token、inlay hints 和文件操作等保留服务器转发。尤其要协调 push/pull diagnostics、completion resolve 和请求取消，确保旧普通诊断不会覆盖注入结果。VS Code 版已有两个边界需要继承验证。Native 补全候选缺 symbol 时无法可靠生成自动导入编辑，已发出的 SDK 请求只能丢弃结果而无法保证中断。标准 LSP cancellation 可继续转发。Content Mapper 对 `.ts/.tsx` 等保留扩展有限制，不能单独承担 Render 注入。

### 保留旧版 TypeScript 的 vtsls 路线

该 Zed checkout 默认用 vtsls，也列出 `typescript-language-server` 为替代。vtsls adapter 明确要求 `tsserver.js`，因此 `vtsls` global plugin 路线覆盖遗留 TypeScript 后端。vtsls 官方 schema 的 `vtsls.tsserver.globalPlugins` 支持 `name`、`location`、`enableForWorkspaceTypeScriptVersions`、`configNamespace` 等。Zed 的 `language_server_additional_workspace_configuration` 可针对 `vtsls` 返回这一段 JSON，客户端会合并它。可以先用 `.zed/settings.json` 试配。对其工作区 TypeScript 版本、插件安装路径和启动时机做 Host 验证后，再决定是否自动注入。通用注册可能覆盖非 Oak 工作区，需要沿用插件项目判断。

现有插件组合 WXML、Render、Entity 逻辑，可先验证 TS/TSX 的 LanguageService 行为。模板语义走 `_oak:miniProgramTemplate`，原来由 VS Code `typescript.tsserverRequest` 发给 tsserver。vtsls README 定义了对应的 execute command，但 Oak LSP 无法通过 Zed API 取得另一个 adapter 的连接来调用。若首版要求旧语义服务同时覆盖模板，需要自管 vtsls 的协议转发并验证自定义 command 的路由，或把模板处理接到 Oak 自持有的同一旧 TS 服务。仅配置 `globalPlugins` 无法跑通模板通信。默认项目继续使用 TS5 构建和编辑器选用 TS7.1 后端是独立的选择。

## 四、交付顺序与验收

1. 先完成 Oak 模板语言和 Oak LSP，用已有 fixture 验证结构/资源诊断、格式、标签属性补全、跳转、i18n 和多项目 metadata。把依赖 VS Code 类的边界改成 URI、范围与纯数据，复用可独立运行的 oak-cli 导出。
2. 验证 TS7.1 代理的普通 TS 能力，然后依次接入 Render、LESS/SCSS、Entity、WXML 虚拟代码。用真正的 Zed 开发扩展核对同一实例的 tsgo 进程数、闭合/释放、工作区隔离、未保存 `index.ts` 与 locale，以及 Zed 的补全/hover/诊断不会重复。
3. 把三个生成/迁移命令转换成 CLI/task 并选少量适合的 code actions。验证不覆盖现有文件、工作区路径、变更预览、打开生成结果和 undo。最后校准 rainbow、链接装饰及主题默认效果。

真实 Host 测试优先覆盖四类情境。开父目录和多个 worktree 时项目互不污染。TS5 项目依赖在 TS7.1 编辑服务下仍能获取正确合同。样式/locale/配置的未保存编辑和依赖变更能及时失效。Windows URI、中文/emoji 与 CRLF 下，诊断、hover 链接和跳转坐标一致。然后测冷启动与热编辑延迟、点击跳转、切换项目、文件数增长、取消和重复诊断。发布扩展时需提供可下载的固定版本 server 包和 Windows/macOS/Linux 可用的 Node/tsgo 路径，Zed 扩展使用 `language_server_command` 按平台启动。

## 源码索引

- Oak 功能入口在 [package.json](/D:/Develop/Projects/oak/oak-assistant-new/package.json)、[extension.ts](/D:/Develop/Projects/oak/oak-assistant-new/extension.ts:259)、[TS 插件入口](/D:/Develop/Projects/oak/oak-assistant-new/typescript-plugin/index.ts:39)、[旧模板调用](/D:/Develop/Projects/oak/oak-assistant-new/src/providers/typescript.ts:605)、[Native provider](/D:/Develop/Projects/oak/oak-assistant-new/src/providers/typescript-native.ts:78) 和 [Native session](/D:/Develop/Projects/oak/oak-assistant-new/src/support/native-typescript-session.ts:28)。
- Zed WASM 边界在 [Extension trait](/D:/Develop/Projects/oak/zed/crates/extension_api/src/extension_api.rs:69)、[WIT](/D:/Develop/Projects/oak/zed/crates/extension_api/wit/since_v0.8.0/extension.wit) 和 [语言扩展文档](/D:/Develop/Projects/oak/zed/docs/src/extensions/languages.md:472)。项目树菜单在 [project_panel.rs](/D:/Develop/Projects/oak/zed/crates/project_panel/src/project_panel.rs:1134)。
- Zed LSP 客户端能力在 [lsp.rs](/D:/Develop/Projects/oak/zed/crates/lsp/src/lsp.rs:892)、[请求及配置合并](/D:/Develop/Projects/oak/zed/crates/project/src/lsp_store.rs:4741)、[文件操作](/D:/Develop/Projects/oak/zed/crates/project/src/lsp_store.rs:3839)、[文档链接](/D:/Develop/Projects/oak/zed/crates/project/src/lsp_store/document_links.rs:125)、[语义 token](/D:/Develop/Projects/oak/zed/crates/project/src/lsp_store/semantic_tokens.rs:90) 和 [编辑器 modifier-hover](/D:/Develop/Projects/oak/zed/crates/editor/src/hover_links.rs:555)。
- TypeScript 接口在 [Zed TypeScript 文档](/D:/Develop/Projects/oak/zed/docs/src/languages/typescript.md:21)、[vtsls adapter](/D:/Develop/Projects/oak/zed/crates/languages/src/vtsls.rs:62)、[tsgo API pipe](/D:/Develop/Projects/oak/typescript-release-7.1-audit/tsc/internal/lsp/server.go:2406)、[Native Preview 的实际协议请求](/D:/Develop/Projects/oak/typescript-release-7.1-audit/packages/vscode-typescript/src/client.ts:437) 和 [Content Mapper 保留扩展判断](/D:/Develop/Projects/oak/typescript-release-7.1-audit/tsc/internal/contentmapper/contentmapper.go:79)。vtsls 的配置依据为官方仓库 `packages/service/configuration.schema.json` 的 `vtsls.tsserver.globalPlugins` 部分与 README 的 Commands 列表。

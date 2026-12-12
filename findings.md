# 虚拟 TSX 类型重构发现

## 2026-12-12：Zed 扩展 API 初查

- Windows Zed 1.32.0 临时 profile 首次索引扩展时会触发一次 WASM 重载，可能在启动阶段取消 LSP。Host 先用同一临时 profile 初始化索引，再打开 fixture。该运行成功通过 Rust adapter 解析包内 `server.js` 并启动，未使用 `lsp.binary` 覆盖。
- Oak LSP 在编辑器 `initialized` 后初始化 TS7 SDK，避免编辑器注册服务器之前处理 TS 的配置请求。TS 与 WXML 共用一个 semantic-token legend，保留 TS 原始索引并重映射模板索引。真实协议测试同时验证两种语言的 token 类型。
- Zed 扩展可启动语言服务器、返回配置并补充其他服务器配置。工作区编辑、文档链接、补全解析和语义着色由 Zed LSP 客户端实现。
- Oak 旧版 TypeScript 入口通过 tsserver 插件与自定义模板请求接入。原生路径使用 VS Code Native Preview SDK 的快照连接和 LSP 中间件，需单独审计迁移入口。
- TS7.1 `custom/initializeAPISession` 是 tsgo 语言服务器的协议请求，本地探针不加载 VS Code 即可连接同一进程，并在 LSP hover 和 SDK 快照中读取相同的未保存文本。Zed WASM 扩展没有现成中间件，Oak 可自己提供 LSP 前端接入。
- vtsls 的 `vtsls.tsserver.globalPlugins` 可指定插件位置，Zed 可补充 vtsls 的工作区配置。模板的 `_oak:miniProgramTemplate` 需另接协议桥。右键、任意 QuickPick、常驻装饰没有公开 WASM 对应入口。

## 2026-12-04：TS7 差异修复结果

- 当前编译链 alias/JSON/config/skip/watch 六项差异已修复，纯声明复用与补全/取消可实现部分已补齐；下方历史审计不代表最新缺口。完整状态见 ../oak-cli/docs/ts7-parity-audit-2026-12-04.md。
- Native 补全自动导入候选缺少 symbol，import adder 要求 symbol，无法可靠生成编辑；SDK 已发出请求没有取消入口，只能抛弃结果。补全详情不能在 analyze callback 内修改 item，否则会绕过最终版本/代际失效判断；已补真实 Host 回归。
- TS7 .tsbuildinfo、第三方旧插件合同、完整 watch 排除过滤、复杂类型和配置的穷尽差分仍有文档边界；不以真实 Host 主链路通过声称全面等价。

## 2026-12-03 TS7.1 release-7.1 复核

- 最新源码与执行版本分别核对。2026-12-03 官方 `release-7.1` HEAD 为 `0f2841184c7904612fd1c24e5e7a5e366664c4be`，npm `next` 为 `7.1.0-dev.20261202.1`，其 gitHead 为较早的 `23091b541b898c22c9695f72b417bdb631261c37`。npm `latest` 为 `7.0.2`，`beta` 为 `7.1.0-beta`。
- 相比 10 月 Beta，新增或完善的公开 API 包括 Checker 类型查询（#65589）、类型节点构造（#65585）、模块解析工具（#65591），以及 AST 更新和复制时保留文本范围（#65649）。Content mapper 修复了不匹配 `include` 时的声明文件解析回退（#65737）。Snapshot、Program emit 和自定义模块解析回调在 10 月 Beta 已存在。
- Content mapper 采用项目配置与子进程协议。`contentMappers` 需要 `--runExternalCode`，每个 mapper 通过 `initialize`、`openProject`、`transform`、`closeProject` 工作，输出主虚拟源文件、补充虚拟源文件、SpanMap 和原文件诊断。`HasReservedSourceExtension` 仍拒绝以 `.ts`、`.tsx`、`.js`、`.jsx`、`.json` 等结尾的源扩展，因此 Render `.tsx` 不能注册成 mapper 输入。
- 7.1 的 `API.createSnapshot` 支持 `fileSystem` layer、`fileNotifications`、`ensurePrograms`、`openFiles` 和 `reconfigurePrograms`。`Snapshot.update` 可以在同一个 TS7 进程中替换已打开文件、重新构造 project、刷新虚拟 TSX 和 style declaration 文件。
- `API.createModuleResolver` 支持异步 `resolveModuleName` 回调和 `moduleResolutions` fallback。这个入口足以承载 Oak 的 package alias、虚拟 style declaration 与生成文件映射，但需要 Oak 自己把 module resolver/cache 与项目身份绑定。
- `Program.getSemanticDiagnostics`、`getSyntacticDiagnostics`、`getDeclarationEmit` 和 `emitToString` 可以直接覆盖编辑器检查及 `--emit-injection-types` 的声明输出。emit 返回的是 `ReadonlyMap<RootedFilePath, EmitOutputFile>`，不是旧 API 的数组。
- nightly 独立探针验证了虚拟模板 root、Render 覆盖、LESS 虚拟声明与自定义模块解析、相关 TS2339 诊断、注入前后声明输出区别，以及重配 Program 后依赖类型从 `string` 更新为 `number`。在测试配置中，仅提供虚拟样式声明时得到了 TS2307，探针用显式解析回调接通。
- 另一探针直接使用已编译的 Oak CLI `createOakNativeRenderContract` 和 `createOakNativeVirtualRender`，从现有 Host fixture 推导 `streamEvents`、`stopStreaming` 并在 TS7 编译中得到预期 TS2339。仅通知文件变更的首次测试仍得到旧 TS7006，显式 `reconfigurePrograms` 后通过。原始声明引用 `__OakAutoRenderProps` 和虚拟合同，发布时需内联或输出可解析的声明，并保留模块路径规范化。
- Oak 现有 `tscBuilder` 仍以 TS5.9.3 `CompilerHost`、`createIncrementalProgram`、`createWatchCompilerHost`、`createWatchProgram`、`afterProgramCreate` 和 `TscCompilerPlugin.prepareProgram` 为核心。Oak CLI Render/组件复用插件继续直接包裹 CompilerHost，删除 module resolver callbacks，并通过 `writeFile` 处理声明输出。
- 可着手实现基于 TS7 Snapshot 的 Oak 编译入口并复用编辑器已有的原生规则。正式替换仍需验证完整 `oak-cli build`、watch、诊断回映射、组件复用、i18n 及发布用 JS/.d.ts 与 TS5 路径的行为一致。当前探针集中验证编译器扩展点及实际 Render 生成器。

## 2026-10-23 TS7 兼容实现

- 最新状态（优先于下方过程记录）：正式 activation 与包内 native runtime 已接通，TS7.1 单进程 Host 已通过多根和父目录工作区布局。旧 TS6.0.3 Host 的合成请求仍复现此前崩溃，不能用契约通过代替此回归。原生 `this.t()` 诊断已限制到 OakComponent，普通文件与移除组件后的旧诊断清理均经 Host 验证。

- 当前原生 Render provider 仅在 API Host 手动实例化，正式 activation 仍是旧入口；必须接线后以完整 Host 验收。模板仍需要异步生成 hook，不能在原生路径调用 TS5 的表达式 parser。已有 XML/JSX 代码生成和实体规则已提取共用主体。

- 续接确认：现有生产规则仍使用同步 checker；`NativeTypeScriptSession` 只是连接基础，没有接入生产。Render 的纯成员合并与映射可以直接提取共用，不能把旧 TS5 checker 强转为原生 checker。当前优先做两套 checker 的合同输出对照。
- 共享成员模块已从 Render 旧实现提取；原生生成器只做 type-only SDK 引用，运行时由编辑器提供 `ast`/`async` 模块。API 差异：遍历为 `node.forEachChild()`；原生 PropertyDeclaration/MethodDeclaration 覆盖旧 property/method signature，不存在旧守卫名称。
- oak-cli 安装开发声明首次被既有 Vite/esbuild peer 冲突阻止，未改业务依赖版本，按现有依赖布局使用 legacy peer 安装。开发别名带有 tsc bin，因此 build/dev 显式执行原 TS5 编译器，避免无关升级。
- 原生 property/method signature 守卫准确名称为 `isPropertySignatureDeclaration` / `isMethodSignatureDeclaration`（与 class 的 Declaration 仍区分）；已据 SDK 声明修正成员位置提取。
- 以下早期 TS5 sidecar 记录为已废弃候选方案，不代表当前设计。最新约束是最低 TS7.1、单进程、异步共享规则；`ensurePrograms: true` 已解决派生快照增量读取旧类型。

- 追加方向：暂不采用 TS5 独立 checker 候选实现，验证 `API.fromLSPConnection` + canonical/derived snapshot 是否能直接复用编辑器 TS7.1 原生进程。必须区分已安装 7.0.2 扩展（无 middleware）与 release-7.1 扩展/API。
- API 已核实：`Project.checker`、`Project.languageService.getCompletionsAtPosition`、`NodeHandle.resolve()` 可用于派生快照的类型、候选和声明定位；并非旧 `Program.getTypeChecker()` 接口。正式实现前先以隔离 Host 实测覆盖已打开文件的可行性。
- 单进程 Host 新增正反检查：ReactNode 类型查询必须对 TypeReference 节点调用，查询其 QualifiedName 中的 Identifier 返回 any，不能误判为别名推导丢失。canonical -> derived 首次覆盖已通过，但 derived -> derived 再覆盖已打开文件仍读取旧 number（包括传 changed 通知），正在按原生 session overlay 优先级排查；尚不能宣称增量适配完成。
- 添加 TS7 API 开发声明别名会同时安装 `tsc` bin，覆盖项目原来的 `.bin/tsc`；当前测试显式用 TS5 编译脚本构建，后续依赖/脚本必须避免此冲突，不修改业务项目的 TypeScript 版本。
- 原生 TS7 扩展已安装在 `typescriptteam.native-preview-1.0.1-win32-x64`，公开初始化事件和 LSP response middleware；可在隔离 Host 中加载真实扩展，不再以设置开关模拟 TS7。
- 实现采用插件内置 TS5 服务复用既有 Oak CLI 注入，而非声称把 compiler API 全面迁到 TS7。普通文件继续由原生 TS7 服务，Oak Render 类型检查以现有统一规则为准；用户项目编译配置不改动。
- 原有已知脏文件只有本次及之前审计的规划/报告；oak-cli 和 oak-domain 工作区干净。

## 2026-10-22 TypeScript 7.1 Compiler API 迁移审计

### TS Server 注入专项补充

- 当前 Oak 插件的真实注入边界已核对：`oak-assistant-new/src/providers/typescript.ts` 负责 XML/WXML 虚拟 TSX 请求和 source map；`typescript-plugin/index.ts` 组合 Oak CLI 的 WXML/Render plugin 和实体诊断；Oak CLI 两个 `tsserverPlugin.ts` 直接操作 `ts.server.Project`、`ScriptInfo`、LanguageService Proxy，并在 WXML 侧注册自定义 protocol。
- TS7.1 content mapper 比此前报告描述得更完整：一次 transform 支持 canonical virtual source、多个 supplemental virtual source、每个输出独立 SpanMap、原始坐标 diagnostics 和 diagnostic directives；TS7 SourceFile 会保存 `contentMapper`、`virtualFileName`、`spanMap`、`SupplementalSourceFiles()`/`CanonicalSourceFile()`，所以 XML/WXML/LESS/SCSS 的虚拟文件链有实际迁移面。
- 关键硬限制：TS7 mapper 注册会拒绝 `.ts`、`.tsx`、`.js`、`.jsx`、`.json` 及 module 变体等内置扩展。当前 `web.pc.tsx`、`render.native.tsx` 等 Render 文件不能直接通过 mapper 替换成 Oak 虚拟 TSX；LSP middleware 只能修改已完成的 response，不能在请求前改变 configured project 的输入图。
- 因此，Render props/data/methods、JSX LESS scope、render i18n 以及自定义 definition 不能宣称已经可由 TS7 mapper 覆盖。现实选项是保留 TS5/TS6 plugin，或建立独立 TS7 sidecar Snapshot/Checker 后由 Oak provider 映射结果；两者都不是旧 tsserver plugin 的原样迁移。
- `registerLspMiddleware()` 适合 hover/completion/definition/diagnostic 的结果变换和 Oak 诊断合并，但不能替代 `project.addRoot()`、`ScriptInfo.editContent()`、`session.addProtocolHandler()`、`getExternalFiles()` 或任意 CompilerHost/module-resolution hook。
- 多项目缓存必须以项目根、tsconfig/compilerOptions、mapper identity、Oak CLI 版本、组件/locale/样式依赖版本和 mapper options 共同构成；TS7 mapper 运行还受 workspace trust、`js/ts.contentMappers.enabled`、`runExternalCode` 和 mapper process failure 影响。
- 专项评级：XML/WXML mapper 高；LESS/SCSS mapper 中；i18n 自定义诊断中高；Render `.tsx` props 注入中低；自定义 tsserver protocol 低。推荐先做 TS7 XML/WXML mapper Host fixture，再做 Render sidecar fixture，生产继续保留 TS5.9.3/现有 fallback。

### 版本与公共来源

- 截至 2026-10-22，TypeScript 7.1 处于 Beta（7.1.0-beta，官方发布公告 2026-10-20）；npm registry 的 stable `latest` 为 7.0.2。Oak CLI 和 oak-domain 当前都固定依赖 TypeScript 5.9.3。
- 官方公告：https://devblogs.microsoft.com/typescript/announcing-typescript-7-1-beta/
- TypeScript 7.1 Beta package/export 声明经 npm `typescript@7.1.0-beta` tarball核对：API 分成 `typescript/sync`、`typescript/async`、`typescript/fs`、`typescript/ast`、`typescript/ast/is`、`typescript/ast/factory` 等入口；根 `typescript` 导出并非 TS 5 的完整 compiler namespace。

### Oak 现有使用面

- oak-domain：`compiler/schemaBuilder.ts` 用 Program/TypeChecker/AST factory/printer 做实体 schema 语义分析和代码生成；`tscBuilder.ts` 持有编译主链、`CompilerHost` 包装、增量 Program、watch Program、diagnostic 映射及 emit 后处理；`compiler/customChecks/*` 对 Program/Checker 做 AST 遍历和语义诊断；`dependencyBuilder.ts`、`entityDescEnum.ts`、`entitySource.ts`、`localeBuilder.ts`、`routerBuilder.ts` 以及 `utils/dependency-analyzer.ts` 做解析、检查、打印或生成。
- oak-cli 的一般 AST/生成工具包括 `commands/add.ts`、`commands/migrateContext.ts`、`commands/migrateTsConfig.ts`、`create/finalize.ts`、`shared/template.ts`、`server/server-build.ts`。
- oak-cli 的编辑器虚拟代码链包括 `vscode/renderTypeScript/{renderContract,virtualRender,lessModule,renderI18n,audit,compilerPlugin,declarationEmit,tsserverPlugin}.ts`、`vscode/componentReuse/{index,compilerPlugin}.ts`、`vscode/wechatMpTypeScript/{virtualTsx,componentContext,buildDiagnostics,tsserverPlugin}.ts` 和 `wechatMpShared/internal/component-properties.ts`。
- 当前类型查询广泛依赖 SourceFile/Node 原位操作及 `Program.getTypeChecker()`；Render/componentReuse build 插件直接覆写 CompilerHost 的 `fileExists/readFile/getSourceFile/getSourceFileByPath/writeFile`。`tscBuilder` watch 使用 `createWatchCompilerHost/createWatchProgram` 及 `afterProgramCreate`。
- 代码搜索确认 oak-cli 只有 `renderTypeScript/declarationEmit.ts` 使用旧 `ts.transform()`/TransformerFactory 管道；其余代码生成多使用 `ts.factory`、`visitEachChild` 和 printer。
- 两个包的 TypeScript 版本目前固定为 5.9.3（domain 的 package.json 以及 cli 的 package.json）。

### 新 API 对应能力

- `typescript/sync` 和 `/async` 提供 API client、Program/Snapshot、LanguageService/Checker、诊断、模块解析、transpile、declaration emit、printer 和 BuildOrchestrator；高层 TypeChecker 查询（如类型/符号/签名/属性/类型节点打印）覆盖现有主流查询的大部分。
- `typescript/ast` 提供 AST Node 类型与遍历/文本范围操作，`ast/is` 提供节点守卫，`ast/factory` 提供 create/update factory；AST 操作不是基于旧 TS5 的同一个 runtime namespace。
- Snapshot + `typescript/fs` 的 file-system layer 可表达内存/覆盖文件和文件变更；`snapshot.update()` 可复用 Program 状态。新 API 要显式释放 API/Program/Snapshot 等 disposable 对象。
- 7.1 新 content mapper 是 XML/WXML、Render 虚拟代码及样式辅助类型的潜在官方接入点：可为扩展名生成 TS 虚拟表示和源码映射；tsconfig 需注册，CLI 执行需要 `--runExternalCode`，VS Code 编辑器侧要求 workspace trust 和 mapper permission。
- `typescript/vscode` 新 Extension API 暴露 `registerContentMappers`、`registerLspMiddleware` 和连接当前 TS Language Server API 的机制；middleware 覆盖 hover/completion/definition/diagnostic 等 LSP 响应。

### 不可直接一比一替代的部分

- 不是 drop-in API：TS7 package 使用子路径入口和 API client 对象；TS5 `import * as ts from 'typescript'`、`ts.Program`、`ts.TypeChecker`、`ts.server.*` 类型不能靠升级 package version 原样编译。
- 无旧式可替换 `CompilerHost` hook：新 Program 从文件系统/Snapshot 创建，没有 `createProgram({host})` 等价的任意 callback host 对象。因此当前 Oak 插件链逐层接管 host 的方式需要重构为 Snapshot/file-system layer、content mapper 或 Oak 自有 TS7 编译协调器。
- 无旧 transformer pipeline 的直接等价：`ast/factory`/visitor 支持构造和遍历，但公开 API 里没有 TS5 `ts.transform(source, TransformerFactory[])`、`TransformationContext` 的通用同形入口。declarationEmit 的路径改写/合同插入需要改为 AST visitor/factory + printer 或 emit 输出后处理；编译内自定义变换还需另找 mapper/协调层。
- 无 `createWatchCompilerHost/createWatchProgram/BuilderProgram.afterProgramCreate` 同形接口。Snapshot 更新和 BuildOrchestrator 提供可组合基础，但 Oak 文件监听、diagnostic/emit 回调、changed-file 缓存和 tscBuilder 自定义检查需要自建编排。
- 旧 tsserver plugin 接口（`init(modules)`, `PluginCreateInfo`, `ts.server.Project`, proxy `LanguageService` 和自定义 protocol handler）与 TS7 VS Code Extension API 不是同一契约；当前 Render/XML 自定义 language service 不能只换 import。可评估将虚拟文件变换迁成 content mapper、结果覆盖迁成 LSP middleware，其余补全/hover/诊断迁 VS Code providers。
- TS7.1 的 API 仍是 Beta/preview，部分 TS5 checker 专用/内部行为、格式细节、config 加载边界、project reference、emit 路径、performance 和诊断映射一致性需要针对 Oak fixture 实测；不能只凭类型签名宣称完全兼容。

### 迁移可行性评级

| 链路 | 可行性 | 主要工作/限制 |
| --- | --- | --- |
| 只解析 AST、遍历、识别语法节点 | 高 | 转到 `typescript/ast` + `API.createSourceFile`；注意 source file lease 生命周期和文本位置一致性 |
| TypeChecker 读取实体/Render/i18n 类型 | 中高 | 查询多数有 API 覆盖；调用边界变为 API client/新类型对象，async API 要异步化，sync API 要考虑 RPC 成本并用 batch |
| Oak schemaBuilder 语义检查与生成 | 中 | Checker能力大致可覆盖，但 10k 行逻辑的类型和节点身份需要重写/适配并逐条语义对照；不要以“API 有 Program”视为零成本移植 |
| 普通 AST 生成 + print | 中高 | factory/visitor/printer 有替代项；旧 printer/注释/格式输出要 golden-test |
| `ts.transform` 声明重写 | 中低 | 无同形 pipeline；改写本身有限但必须保证 source range、imports、类型别名、emit 等价 |
| tscBuilder host injection + declaration emit customization | 中低 | 需 Oak 自有 TS7 build driver、虚拟文件层/mapper 和 emit 输出收口；tsconfig 与错误路径/缓存要重新接线 |
| watch/incremental build | 中 | snapshot 更新提供复用，但没有现成旧 watch host callback；需自管 watcher 和文件通知，重测性能 |
| VS Code tsserver plugins | 低（原样迁移）/中（重构） | 必须转 `typescript/vscode` 扩展 API、content mapper/LSP middleware/providers；7.1 permission 与 VS Code 版本是硬要求 |

### 建议

先维持 TS5.9.3 为生产编译基线，不要全仓替换。建立独立 TS7 adapter/prototype，优先证明最有收益的路径：Render/组件复用/LESS虚拟类型和 WXML/XML content mapper，之后再评估 tscBuilder。对 schemaBuilder/定制检查做 golden fixtures（诊断代码、位置、生成文件）对照 TS5.9.3 与 TS7.1；编辑器另建真实 VS Code Host 对照 completion/hover/definition/diagnostics、映射与权限行为。TS7.1 出 stable、扩展最低 VS Code 引擎具备 API 后再决定切换。

**总判断：**常规 AST/语义分析可以迁；整个 Oak 能力面不能“所有地方直接迁”。硬缺口集中于任意 CompilerHost 插件化、旧 transformer/watch 回调模型以及 TS Server plugin 协议，需以 Snapshot/content mapper/LSP middleware 重构，不是补几个 TS7 API import 即可。

详细的逐调用点、签名级入口、迁移分级和验证矩阵见 [`docs/typescript-7.1-compiler-api-audit.md`](docs/typescript-7.1-compiler-api-audit.md)。复核后补充确认：TS7.1 的 `Program.getProgramDiagnostics()` 已包含 compiler-options diagnostics，不应虚构或依赖独立的 `getOptionsDiagnostics()`。

## 2026-08-28 已发布 VSIX XML 能力回归

- 发布前 `3.8.5` 只运行了 231 项契约测试；此前真实 Host 只确认多项目 `@project` 标签定义跳转，没有以最终 VSIX 安装布局验证真实 XML 的完整 TypeScript 注入链。
- 本机安装目录 `C:/Users/pqcmm/.vscode/extensions/oak-team.oak-assistant-new-3.8.5` 包含 `dist/extension.js`、`node_modules/oak-wechat-mp-typescript-plugin` 和内置 `@xuchangzju/oak-cli/lib/vscode`，初步排除整个依赖目录漏包。
- 现有 `OAK_MP_XML_TEST_DOCUMENT` 分支会分析真实 XML，但普通 XML 没有统一断言 extension active、tsserver protocol、hover/completion/diagnostics；测试存在发布链路盲区。
- 使用本机实际安装的 `3.8.5` 启动 VS Code 1.129 Host 后，在扩展激活阶段稳定失败：缺少 `node_modules/@xuchangzju/oak-cli/lib/vscode/miniProgramShared/provider.js`。因此不是 XML 配置或缓存问题，而是 VSIX staging 仍只复制旧的四个 runtime 目录，遗漏了支付宝/微信统一 provider 及其 `lib/shared/mini-program.js` 依赖。
- 修复后的打包目录已成功激活；后续唯一失败来自测试 harness 在打开 Oak 父目录时，先用 `projectRootPath=oak` 对 TripSlayer `index.ts` 发一个脱离真实 XML 的合成协议请求，触发 TS Server 6.0.3 递归崩溃。该探针不代表正常文档操作，真实文档分支应直接验证自身链路。
- 绕开错误合成探针后，真实 XML 基础分析正常（0 结构诊断、9 bindings、8 semantic tokens），但 `navMetrics.` 候选只有 `messageOffset/navMetrics/onConfirmMp/onBack/onConfirm` 等顶层静态符号，没有 `menuTop/navHeight`。说明扩展激活恢复，但 TypeScript 虚拟 TSX 请求仍未进入正确 TripSlayer tsserver project。
- 既有完整 Host 在 XML 断言之前总会打开 `index.ts` 并执行 TypeScript hover，无意中预热了 tsserver project，掩盖了用户“直接打开 XML”时协议 handler 尚未注册的问题。XML 服务必须自行初始化 sibling script project；父工作区下请求根必须收敛到最近 package 根 `TripSlayer`。
- 最终从新 VSIX 解包目录启动真实 VS Code 1.129 Host 通过：直接打开 `TripSlayer/src/pages/frontend/user/info/index.xml` 后，`navMetrics.` 返回 `menuTop/navHeight`，故意写入的缺失成员产生精确 TS2339，`oakFullpath` 保持 string，`user-info` 定义指向 `TripSlayer/src/components/user/info/index.ts`。

## 2026-07-26 Render 显式类型 alias 丢失

- `checker.getTypeAtLocation(menuEmpty initializer)` 的真实类型仍带 `aliasSymbol=ReactNode`；直接 `typeToString` 会得到绝对 `import(...).ReactNode`，加 `UseAliasDefinedOutsideCurrentScope` 会得到不可直接使用的裸 `ReactNode`。
- 当前巨大联合不是 TypeScript 无法识别原类型，而是 `formatDefinedType()` 调用 `getTypeConstituents()` 后逐项格式化，主动丢掉 union alias identity。
- 最稳妥的来源是 OakComponent 源属性初始化器上的 `as TypeNode` / angle-bracket assertion：其文本没有工作站绝对路径，相关 imports/type/interface 会被既有 `supportStatements` 复制到虚拟合同。
- 只保留包含 TypeReference/ImportType 且不含 TypeQuery 的显式节点，避免把 `typeof LOCAL_CONST` 带入不会复制值声明的合同；普通字面量、函数 union 继续走现有 TypeChecker 格式化。
- “命名类型”不能只按后代是否出现 TypeReference 判断：内联泛型函数中的类型参数、构造签名返回的 `Date`、以及 `as const` 都会误命中。显式别名保留必须同时排除内联函数/构造 TypeNode 与 const assertion。
- 顶层显式 `| undefined` 转成属性可选标记，alias 自身内部包含 undefined 时仍保留 alias；多分支 formData 只保留来源映射，不使用单一分支显式类型覆盖合并结果。

## 2026-07-25 复用 Render 合同 rootDir 缺陷

- 正确身份应分为消费 wrapper、消费目录虚拟合同、依赖最终源码三项；前两项属于 TripSlayer Program，第三项只用于展开输入和 source map/definition。
- 当前 `createOakRenderContractFromAnalysis` 使用 `reuseExpansion.sourceFileName` 生成 `contract.fileName`，并把同一路径写入 `contract.indexFileName`；`createOakRenderContract` 的平台缓存分支又依据该字段重建合同路径，导致虚拟合同落到 general 源码目录。
- `createOakVirtualRender` 按错误的 `contract.fileName` 生成相对 import，CompilerHost 再把合同注册为 root file，因此任何带 `rootDir` 的消费项目都会得到 TS6059。debug cache 只是内存虚拟输入的镜像，不是报错根因。
- 旧复用测试只覆盖 `noEmit`、类型能力和定义来源，并明确断言 `contract.indexFileName === sourceIndex`；没有设置严格 `rootDir`，因而把错误耦合固化成预期。
- 修复后的合同身份保持以下不变量：`indexFileName` 是消费 wrapper 的真实 `index.ts`，`contract.fileName` 是该 wrapper 旁边的虚拟平台合同，`sourceIndexFileName` 是最终复用源码。只有前两者会进入消费项目 Program；最后一项仅用于 source map、诊断和定义跳转。
- `createOakRenderContractFromAnalysis` 必须显式接收消费侧 `indexFileName`，不能从 `analysis.sourceFile.fileName` 推断合同位置，因为本地多级复用的 analysis source 可能已经是最终源文件。
- 严格 rootDir fixture 将外部包放在临时目录并通过 `node_modules` junction 暴露，显式把生成合同加入 rootNames；修复前稳定得到 TS6059，修复后合同目录与消费组件目录一致，最终源码路径仍位于外部包并可跳转。
- 真实 Host 使用轮询等待新 configured project 的 hover 完成，避免 `(loading...)` 瞬态造成误报；最终同时验证了 Render 和 XML 的成员定义指向外部包最终 `src/components/**/index.ts`，而不是消费 wrapper 或虚拟合同。

## 2026-07-25 统一复用组件虚拟 index.ts

- 架构方案已落到 `oak-cli/docs/oak-component-source-reuse.md`：公共递归展开器作为唯一语义层，CompilerHost、Babel、Render/WXML 和 tsserver 只做宿主适配。
- `--disablePropsInject` 只关闭 Render 参数类型注入，不能关闭组件源码展开；否则移除 `#resetRender` 后编译产物会退化为错误的组件引用。
- 路径重写规则以真实解析目标为依据：同一 package root 重定位相对路径，跨 package root 使用目标包 `module`/`main` 所在的 `es`/`lib` 公开子路径；任何产物禁止 Windows 绝对路径。
- tsserver 不覆盖用户正在编辑的 wrapper snapshot；WXML 与 Render 通过按基础 Program 缓存的派生分析 Program 读取展开源码，避免 wrapper 的光标位置和原生 import 导航失真。
- 真实 `oak-tutorial-todo/src/components/group/upsert2` MP 构建稳定失败：MP Vite 错误执行旧 React 复用插件，注入 `@oak/web-render-runtime`；生成的部分产物同时包含原 `OakComponent({...})` 和 React wrapper。
- 用户确定复用边界：只继承最终 `index.ts` 逻辑；config、Render、XML、style、locales 全由当前组件提供，`t(...)` 继续按当前组件 i18n 检查。
- 发布包只需包含 `src/components/**/index.ts`。已审计 general 154 个、pay 62 个直接 OakComponent 入口，均为 `index.ts`，没有 `index.tsx` OakComponent 入口；helper/type/value import 改写到既有 es/lib 产物。
- 多层复用递归到最终直接实现；中间 import/default-export 壳不会进入虚拟源码。
- 缓存审计发现并修复三项编辑态问题：package manifest 变化后公开路径不刷新、首次模块缺失后解析负缓存不恢复、同一 Program 每个复用组件各建一份完整派生 Program。当前同基础 Program 所有复用组件共享一份派生 Program。
- Vite 构建日志中的 `Maximum call stack size exceeded` 可用纯 TypeScript、完全绕过 Oak Render/复用代码稳定复现，属于 tutorial 当前深类型项目诊断限制；`build:es --stackSize 4096` 正常通过，本次不把它归因到复用展开器。
- Babel 五平台批次的 tsconfig 解析已从每组件一次收口为每配置版本一次；配置 mtime/size 变化会清理旧配置和 expander，watch 场景仍可刷新。
- 真实 VS Code 1.129 Host 最终证明 Render 与 XML/WXML 都使用发布包 `src/components/**/index.ts`：字段 hover/补全为精确类型，缺失字段由 `TS2339` 定位，定义跳到最终源码。首轮 `any` 来自 Host fixture 缺少真实 Oak 框架上下文类型，并非复用解析失败。
- 插件旧静态 WXML 链接器无法仅从 wrapper 文本判断依赖字段；复用形态现在跳过旧符号误报并交由 tsserver 精确检查，WXML 结构、资源和样式检查仍独立执行。
- 组件展开微基准：cold 9.055ms，warm P50 0.113ms、P95 0.131ms，最终源码变化刷新 1.747ms；100 次热请求命中 100 次，热路径约为 cold 的 1/80。
- 发布复用的稳定契约不是平台 Render `.d.ts`，而是业务包随 npm 包携带的 `src/components/**/index.ts`；Oak CLI 递归展开到最终 `OakComponent({...})`，中间 wrapper 不参与合同，消费组件继续拥有本地 Render/XML/config/style/locales。该结论已同步到 oak-skills `0369b3c`。
- “真机验证”必须单独满足设备连接和安装运行条件。当前 `adb devices -l` 为空，Android 36/GraalVM `jlink` 又在第三方 Native 编译阶段失败；已有 VS Code Extension Host、Metro production bundle、Web/MP/Desktop/Electron 构建结果不能表述为物理 Android 真机通过。

## 2026-07-25 右键创建 Oak 组件

- 用户要求资源管理器右键菜单仅在项目 `src/components` / `src/pages` 范围出现，交互顺序为组件相对路径、实体、List/Single、多平台。
- 实体候选不能只扫描本项目 `src/entities`；必须沿 Oak 业务依赖递归扫描，同时保持多项目边界和虚拟组件首项。
- 需要先审计 Oak CLI 已有生成模板与公开 API，再决定插件只做交互还是同时拥有模板；目标是避免两套 Oak 组件规范漂移。
- 旧 `oak-assistant` 有 `createOakComponent.ts` 原型和 Handlebars 模板，但菜单正则会误匹配任意包含 `components/pages` 的路径，实体是单项目全局缓存，输出仍是 `index.json/styles.module.less` 旧规范且无 Desktop；不能直接搬运。
- 当前 Oak CLI `add` 负责平台工作区，不提供单组件 generator 公共 API；本能力属于 VS Code 交互和文件创建，核心实现放在插件内，模板按当前 Oak 仓库实例校准。
- 当前平台文件约定确认：Web PC 为 `web.pc.tsx + web.pc.module.less`，MP 为 `index.xml + index.less`，Native 为 `render.native.tsx + render.native.scss`，Desktop 为 `render.desktop.tsx + render.desktop.module.less`。
- `pages` 与 `components` 的配置入口不同，分别使用 `CreatePageConfig` 和 `CreateComponentConfig`；虚拟 OakComponent 可以省略 `entity`，仍可设置 `isList`。
- 菜单 `when` 应精确要求 `explorerResourceIsFolder` 且 `resourcePath` 命中 `/src/components(?:/|$)` 或 `/src/pages(?:/|$)`；命令运行时仍需通过最近项目根二次校验。
- 最终实体递归从项目依赖出发，只继续深入带 Oak package/business metadata 或实际 entities 的包；支持嵌套 `node_modules`、hoist、`oak.business.dependencies` 对象/数组和 `src/es/lib entities`，避免遍历 React 等无关依赖的完整依赖图。
- 真实 Host 通过同一生产命令的可选结构化请求参数绕过人工 QuickPick，仅用于可重复自动化；普通右键调用仍严格执行名称、实体、Single/List、平台四步原生 VS Code 输入流程。
- 文件写入先确认目标目录不存在，所有文件使用 `wx` 创建；中途失败只逐个删除本轮新文件和空目录，不递归删除用户目录。

## 2026-07-24：复用组件 Render Props 注入

- Web/Desktop 运行时已有 `reuse-oak-component`：仅识别本地标识符名为 `OakComponent` 的直接 `export default OakComponent`，编译后向原组件传入 `#resetRender`；`page.react.tsx` 会优先使用该本地 Render。
- 当前类型链不支持该入口：`getComponentOptions()` 只识别本地 `export default OakComponent({...})`，`createOakRenderCompilerEnvironment()` 在 contract 缺失时直接跳过虚拟 Render，因此本地覆写 Render 无法获得 data/methods 注入。
- 正常发布的 `oak-general-business` 不包含 `src/components`，但开启 `--emit-injection-types` 后的 `es/components/**/web*.d.ts` 已包含完整 `WebComponentProps<data, methods>`；`index.d.ts` 只包含外部 React props，不能单独恢复内部 Render contract。
- 修复前真实 VS Code 1.129 Host 已稳定红灯：普通 render 的 props hover 完整，而复用组件本地 render 显示 `(parameter) props: any`，在首个 `reusedCount` hover 断言处失败。
- TypeScript 的真实模块解析已在 TripSlayer `tsconfig.es.json` 下确认：`@oak-general-business/components/user/info`、`/web`、`/web.pc` 分别解析到 general 的 `es/components/user/info/*.d.ts`，因此无需猜测 `es/lib` 物理目录。
- 发布包 `index.d.ts` 只描述外部 React properties，不能恢复内部 Render data/methods；开启 `--emit-injection-types` 后的各平台 Render `.d.ts` 才是完整且稳定的复用 contract 来源。
- VS Code 1.129 的 completion label 会把可选属性展示为 `reusedEnabled?`；TypeScript Language Service 的原始 symbol 名仍是 `reusedEnabled`，Host 测试应兼容 UI 展示后缀，不能把它误判为类型丢失。


## 2026-07-22：实体数组与 ActionDef 继承

- schemaBuilder 只把 `Array<EntitySchema>` 强制视为反向实体引用；括号数组 `T[]` 仅在 `T` 是已导入实体 Schema 时表示反向关系，否则是普通存储属性。因此 `string[]`、`Preference[]`、`DailyPrice[]` 不应产生反向关系诊断。
- 一对多反向数组描述普通 Oak 关系，目标实体通过其 Schema 关系属性回指父实体，不要求目标使用动态 `entity + entityId` 指针对；该要求只适用于实体自身显式声明了其中一个动态指针字段的配对检查。
- `oak-pay-business/System` 继承 general System 后用相同状态类型再次声明 `TranslateActionDef`；schemaBuilder 会按兼容枚举值合并 `translateState`。插件必须对 inherited ActionDef 状态值做兼容去重，而不是只按 descriptor owner 判冲突。

## 2026-07-22：i18n hover 换行

- VS Code 的 `MarkdownString` 会把普通单换行当作同一段落内空格；locale 链接必须使用 Markdown 硬换行 `两个空格 + 换行`，才能稳定显示为上下两行。
- i18n hover 有两条生成路径：虚拟 TypeScript hover 的 definition 追加器，以及 `this.t()`/普通源码 key 的独立链接 provider；两处必须保持相同换行合同。

## 2026-07-22：实体 Schema 即时诊断

- schemaBuilder 静态失败出口为 184 个 assert、31 个 throw；其中大量是生成阶段重复 AST 不变量，编辑器实现应按实体作者可修复的语义规则归并，而不是照搬出口。
- 目标必须是 tsserver configured project 级别的诊断，因为继承冲突、反向指针、locale 语言覆盖和关系引用都需要跨实体文件上下文；单文件正则无法正确实现。
- 正常编辑体验要求一次返回所有可独立判断的错误，不能沿用 schemaBuilder 首错即停；规则执行器需要隔离单条规则异常并继续收集。
- schemaBuilder 不主动收集 TypeScript 全量 diagnostics；实体诊断只补充 Oak 语义，原生 TS 语法/类型错误仍由 tsserver 自身负责。
- 当前 `typescript-plugin/index.ts` 组合内置 Oak CLI 的 WXML 与 Render 两个 child plugin；最清晰的接入点是在这层再包一层实体诊断 language service，不需要修改 schemaBuilder 或复制 Oak CLI 加载逻辑。
- VSIX 的 resolver 已固定只加载插件自身 `node_modules/@xuchangzju/oak-cli`，测试 workspace 还故意放置不可加载的假 Oak CLI，能够证明新能力不会依赖用户项目版本。
- 真实 Host harness 已支持根项目、嵌套 alpha/beta package、正常 TypeScript 与 TS7 fallback；实体测试应直接通过 `vscode.languages.getDiagnostics()` 验证 tsserver 返回值，并在正常 Host 执行、TS7 明确跳过完整语义。
- tsserver language service 只能在请求某个文件诊断时返回结果；实现可以对整个 `Program` 的 entities 建立项目快照，但最终按当前 `fileName` 返回该文件的全部 Oak 诊断。
- 首次真实仓库审计发现 117 条误报集中在四个模型差异：Action 中间别名被重复累计、ActionDef 状态属性未进入 Schema、系统固有索引字段未放行、依赖包继承属性未解析；修复后 `oak-domain` 15、`oak-general-business` 58、`oak-pay-business` 47 个实体均为 0 条插件诊断。
- `oak-general-business` 的 `jump_wxa` 证明名称规则必须复现当前 schemaBuilder 的宽松正则，不能擅自收紧为标准 camelCase；真正反例使用 schemaBuilder 也会拒绝的单字符属性。
- schemaBuilder 对 locale 枚举的运行时对象只强制存在 `v` 区块，不逐个验证所有 Schema 字面量值；更严格的逐值检查会误报 Captcha.origin、OauthProvider.protocol 等既有合法文件。
- 真实仓库单次项目分析耗时（TypeScript Program 已创建）为：oak-domain 145ms、oak-general-business 121ms、oak-pay-business 94ms；tsserver wrapper 按 Program/projectVersion 缓存，后续同版本文件诊断只查 Map。
- configured project 不需要插件重复注入 `src/entities`：tsconfig 项目图已经拥有这些文件；只有 inferred project 需要扫描直接兄弟实体，才能在无 tsconfig 文件夹中完成跨实体检查。
- TypeScript 6 在编辑器快速切换新文件时可能先发 documentHighlights，再把该文件加入新 Program；原生服务会对此抛 `Could not find source file`。最终 LanguageService 代理只在 Program 尚未包含目标文件的瞬时窗口返回 `undefined`，不拦截文件稳定后的高亮、定义或诊断。
- ActionDef 状态字段必须先对本项目实体和继承依赖的全部 descriptor 统一生成，再执行继承、locale 和索引规则；逐文件边生成边验证会受文件顺序影响，也会漏掉项目外父 Schema 的生成状态字段。

## 2026-07-21：插件性能重构

## 2026-07-21：插件性能重构

- i18n link 的正确缓存键必须包含文档版本和 locale revision；只按 URI 缓存会在编辑 key 或 locale JSON 变化后保留错误下划线。
- 同一文件重复调用同一个 i18n key 时，其 definition 目标相同，可以按 key 请求一次后把结果映射回全部 range；这不改变每个调用位置的装饰。
- metadata-only completion 只能短路插件拥有完整答案的上下文：标签、原生属性、原生枚举/布尔值。OakComponent prop、Mustache 表达式、事件 handler 和 `wx:key` 仍依赖虚拟 TSX/TypeChecker，不得短路。
- `MetadataStore.reload()` 的 `onDidReload` 已刷新所有打开模板，command 再遍历 `workspace.textDocuments` 属于确定的重复工作；删除第二次遍历不改变 refresh 所有权。
- diagnostics timer 已去重排队任务，但 reload/open/change 仍可能让同版本 request 并发；in-flight map 需在 `clear()` 时失效，并用请求对象 identity 防止旧 Promise 清掉新请求。

## 2026-07-21：插件真实 Host 性能审计

- 原有 `extension.activate-call` 在测试开始前扩展已经由 activation event 激活，只测到重复 `activate()` 的 Promise 返回，不代表冷激活；真实激活必须在扩展模块内部从 `activate()` 首行分阶段记录。
- 性能判断需同时保留外部和内部两组数据：外部只通过真实 VS Code provider/command/diagnostics 测用户等待，内部只用于把同一次 Host 操作拆到 metadata、虚拟代码、tsserver 和 decoration，不可用内部直调替代外部指标。
- `OakTypeScriptTemplateService.request()` 是 completion/hover/definition/diagnostics 的共同重路径；将 total、virtual create/cache hit 和 `typescript.tsserverRequest` 分开后，才能判断优化应落在插件还是 TypeScript server。
- `MetadataStore.reload()` 会清空全部 workspace metadata、配置组件、分析和依赖缓存并重建 watcher；`onDidReload` 又会清 TypeScript 虚拟缓存并重诊断所有已打开模板，是 reload 与文件监听的重点候选。
- Rainbow、Style、i18n 三个 controller 各自监听 visible/active/change 事件并维护 timer；文件切换时会重复遍历 visible editors。i18n controller 还会为每个 key 发 definition provider 请求，复杂 render 中可能形成放大效应。
- diagnostics 固定 debounce 和 LESS watcher debounce 属于用户感知等待的一部分，不能只看实际分析函数耗时；报告必须同时列出 diagnostics-ready/cache-refresh 端到端结果。
- `pickCurrentProp` 的 QuickPick 完成时间由用户输入决定，绝对耗时没有可比性；真实 completion provider、command 前置上下文分析和非交互 commands 应继续纳入矩阵。

## 2026-07-21：Render LESS import 与静态方括号作用域

- 用户提供的 `oak-general-business` 样例显示，入口 `*.module.less` 首行存在 `@import` 时，`createOakLessModules()` 生成空 `OakLessType`，连入口自身 `.container` 都丢失；正确结果必须来自完整 Less 编译树而非只处理某个导入节点。
- `articleMenu/detail/web.pc.tsx` 的 `Styles.article` 已获得 `.container .menu` 祖先 scope，而同一 JSX 元素的 `Styles['article-selected']` 仍落在根 scope，说明 selector IR 已正确，遗漏集中在虚拟 Render 对 `ElementAccessExpression` receiver 的识别/重写。
- Oak CLI 规则要求入口与有效递归 imports 的最终 selector 都参与分析，并保留 source map 到真实定义；静态方括号访问应与点访问共享 receiver 计算，动态索引必须继续跳过。
- 源码已确认方括号遗漏点：`virtualRender.ts#getModuleClassName()` 能识别静态 `ElementAccessExpression`，但 `createScopedLessRenderEdits()` 的 visitor 只处理 `PropertyAccessExpression`，因此 class 表达式分析正确、receiver scope 重写却没有执行。
- 用当前编译产物直接调用报告中的 `my/info/web.pc.tsx` 已稳定复现空接口。入口 `web.pc.module.less` 相对导入 `src/config/styles/web/index.less`，后者再导入 `@oak-frontend-base/config/styles/web/index.less`；Render 入口没有向 `analyzeLessFile()` 传 alias，深层导入失败后整个 analysis 进入 catch，`createOakLessModules()` 又未暴露错误而生成空 scope，dependency 也只剩入口文件。
- 修复需覆盖两层语义：可解析的项目别名 import 必须递归编译并进入 dependency/source map；暂时不可解析的 import 不应清空同文件剩余本地 selector，编辑态需要容错地保留入口可分析部分。
- 现有 Oak CLI 契约只覆盖 `web.module.less -> ./shared.module.less` 相对导入，且已经断言 imported `sharedClass`；缺口是 `tsconfig compilerOptions.paths` alias 和递归 alias import。真实项目 `tsconfig.es.paths.json` 明确提供 `@oak-frontend-base/* -> node_modules/oak-frontend-base/es/*`，目标 Less 文件存在。
- 共享 `LessAnalyzeOptions` 已有 `resolveAlias`（甚至保留了尚未消费的 `resolveAliasProvider`）且同步 Less FileManager 已实现 alias 加载，所以无需新增第二套 Less parser；Render 层只需把最近 tsconfig 的路径映射规范化后传入共享分析器。
- 第一次真实业务绿灯复核仍为空，进一步定位为 paths 冲突：`@oak-frontend-base` 精确项先映射到 `.../es/index`，`@oak-frontend-base/*` 通配项后映射到 `.../es/*`；两者规范化成同一 alias 名时必须由通配目录覆盖精确文件，才能拼接 `config/styles/...` 后缀。
- 有效 OGB 全项目诊断建立了 5 个 virtual render / 5 个 style module；目标 `container/header/body/article-selected` 不再出现 TS2339。`user/info` 剩余 15 条是独立作用域边界：本地 helper 返回值经数组和 JSX prop 交给外部 `List.Item`，静态分析无法证明外部组件的 DOM 插入位置；其中移动端 `Styles.input` 的 Less 选择器明确是 `.editor .input`，而 JSX 没有 `.editor` 祖先，属于真实错误，不能靠 import 修复掩盖。

## 2026-07-21：Render LESS 局部 JSX 数组

- `pay/detail/web.tsx` 和 `web.pc.tsx` 的 `BtnPart2` 先初始化为 `React.ReactElement[]`，通过多次 `push(...)` 加入带 `Styles.btnWechatPay` / `Styles.btnItem` 的 JSX，最后在 `<div className={Styles.btn}>{BtnPart2}</div>` 中插入。
- 当前 helper 调用图只能在函数边界处继续寻找 DOM 父节点；`push` 参数中的 JSX 到达数组调用表达式后就丢失父 JSX，没有反向跟踪 `{BtnPart2}` 消费点。
- 正确中间表示是把 `{BtnPart2}` 中的标识符作为一个透明上下文 site：数组元素的最外层 JSX 走到语法根时，跳到该标识符所在 JSX 容器，然后继续原 selector matcher。
- 容器同时在 `.btn` 内外消费时，两个 site 会形成 `(OakLessType & OakLessType_btn) | OakLessType`，TypeScript 仍拒绝只存在于 `.btn` scope 的 class。

## 2026-07-21：Render LESS 辅助组件边界

- Oak 规则库已明确记录现有限制：`--check-style-less` 只跟踪同一 Render 函数内的 JSX 祖先，不会把 `RenderPayChannel` / `OfflineAccount` 等本地 React 辅助组件的返回 DOM 与调用点连接。
- 修复不能简化为“辅助组件内允许任意嵌套 class”；CSS selector 是对真实 DOM 生效，因此调用者祖先可传递，但所有可达调用点都必须满足相同的必需作用域。
- `order/pay/web.tsx` 与 `web.pc.tsx`：`.pc1 -> .content -> .tips` 定义在 `.container .ctrl` 下，真实调用是 `.container > .ctrl > <RenderAccountPay|RenderPayChannel />`，直接证明调用点祖先丢失。
- `pay/detail/web.tsx` 与 `web.pc.tsx`：`.bold/.value/.qrCode` 分别依赖 `.meta` 或 `.container .oper/.detail`，调用链为 `Render -> RenderPayMeta -> RenderOffline`，要求跨多级本地组件传递上下文。
- `offlineAccount/config/web.pc.tsx`：`OfflineAccount` 中的 `.qrCode` 实际由 `.container .list .item > <OfflineAccount />` 满足。`payConfig/system/web.pc.tsx` 的 `PayConfig` 中 `.help` 由外层 `.container > <PayConfig />` 满足。
- `withdrawAccount/list/web.tsx`：`.avatar` 位于局部箭头函数 `getItem()` 返回的 JSX，调用以普通函数 `getItem(ele, idx)` 形式出现在 `.container2 .list` 下；修复不能只覆盖 `<PascalCase />` 调用。
- 修复后用 Oak CLI 真实编译 API + `oak-pay-business/tsconfig.es.json` 只读分析 7 个目标 Render，成功生成 `7 virtual / 7 style modules`。`order/pay` 的 `.pc1/.content/.tips`、`offlineAccount/config` 的 `.qrCode`、`payConfig/system` 的 `.help`、`withdrawAccount/list` 的 `.avatar` 均不再出现 TS2339，证明一级 helper 和普通 JSX helper 调用已连通。
- `pay/detail` 需区分真实错误：当前 `web.mobile.module.less` 没有任何 `.bold` / `.value` 定义，因此 `web.tsx:39` 的 `.bold` 应报错；`web.pc.module.less` 的 `.value` 只在 `.container .detail` 下，但 `RenderOffline` 真实挂在 `.container .oper` 下，因此 `web.pc.tsx:39` 及同类 `.value` 在运行时也不会命中该 CSS。这些诊断必须保留。
- `pay/detail` 中 `.bold` 的虚拟 receiver 已实际生成 `OakLessType & OakLessType_container & OakLessType_meta`，证明 `Render -> RenderPayMeta -> RenderOffline` 两级调用链已正确传递；它仍 TS2339 只因移动 LESS 中缺少属性。

## 2026-07-21：Render LESS 完整 Selector IR

- 真实 VS Code 1.129 Host 在修复前无法给 `.left + .right` 的目标 JSX 元素补全 `right`，等待结果超时；同一结果只包含根级类，说明问题位于 Oak CLI 生成的虚拟模块/receiver，而不是 VS Code 展示层。
- 当前 `collectSelectorClassPaths` 把同一 compound 的多个类拆成多个独立路径，并把 `> + ~` 都当作路径分隔；这同时造成 AND 变 OR、兄弟变祖先、直接子代退化为任意后代。
- Render 侧 `getLessScopePathsAtNode` 只遍历 JSX ancestors，无法表达前一个 sibling；条件 `className={condition ? Styles.a : Styles.b}` 又被收集成无条件交叉，导致分支专属 class 泄漏。
- 正确中间表示必须保留 compound、combinator、`:is/:where` alternatives、`:not` negative conditions 和 local/global 标记。WXML 仍可使用兼容的全量 `classNames/classPaths`，CSS Module Render 只导出 local 类，并按真实 JSX 结构判断 selector branch 是否满足。
- 虚拟类型应让父 scope 使用 interface `extends`，同时满足的独立条件使用 intersection，条件分支使用 union；CSS Modules 还需为连字符类生成 Vite `localsConvention: camelCase` 对齐的驼峰属性。
- selector 的目标 compound 不能要求“候选 class 已经存在”：例如 `.root .child.active` 在满足 `.root` 的子树中应同时候选 `child` 和 `active`；只有继续匹配更深 selector 时，才要求祖先 compound 的全部 AND/negative 条件已经成立。
- `:not(.disabled.loading)` 表示禁止两个 class 同时存在，不能错误拆成分别禁止 `disabled` 和 `loading`；IR 因此保存 forbidden class sets，而不是单一 forbidden class 数组。
- CSS Modules 的 global class 仍可作为 selector 前置条件，通过 JSX 静态字符串匹配，但不能成为 `Styles.*` 导出；local 连字符 class 的 camelCase 属性必须保留 source-name 映射，否则 hover/definition 会指向不存在的别名。
- className 条件需要保持状态相关性：`${root} ${condition ? a : b}` 是 `(root & a) | (root & b)`，不是 `root & a & b`。生成 receiver 采用 union-of-intersections 后，TypeScript 原生只允许各分支共有属性。
- JSX Fragment 不产生 DOM 层级；`>` 和相邻/普通兄弟匹配必须穿透 Fragment。条件 JSX 兄弟则产生多个可能 DOM 子序列，固定 selector scope 只有在每个结构分支都成立时才暴露，避免一般兄弟 selector 的假阳性。
- 真实 pay-business 样本表明新结构没有明显生成成本：31.61ms 完成 LESS 编译/分析，1.56ms 完成 Render 虚拟注入；同一 JSX target 的 class variants 和 scope alternatives在单次生成中缓存，多个 `Styles.*` 访问不会重复遍历。

## 2026-07-20：Render LESS CSS 向上作用域查找

- 真实 VS Code 1.129 Host 红灯显示，在 `container2` 子树请求 `Styles.` completion 时连根级 `container2` 都不存在；当前 scoped receiver 只引用最深 scope interface。
- 对编译后的后代 selector 路径 `container2/list/avatar`，CSS 可匹配 class 集合来自所有已满足前缀：根、`container2`、`container2/list`、`container2/list/avatar`。虚拟 receiver 应使用这些 interface 的交叉类型，不能只用末级，也不能合并未满足的其他路径。
- 多条可能路径时，应分别展开每条路径前缀后去重，再按模块 scope 的稳定顺序生成交叉类型；这样既支持向上查找，也保留同名 class 多父路径能力。

## 2026-07-20：Render LESS import 定义跳转

- 真实 VS Code 1.129 Host 已复现：Ctrl+点击 `Styles` 返回临时工作区中的 `web.__oak_less_module_0.ts`，该文件只存在于 tsserver ScriptInfo，磁盘 `existsSync` 为 false。
- class 属性定义已有 `OakLessModuleSourceMap` 精确 mapping；默认 import 标识符和模块 specifier 指向虚拟 module 的 `styles`/module span，这些 span 没有 class mapping，旧逻辑原样返回虚拟 definition。
- 正确边界是 Oak CLI 的 LESS module definition mapper：有 class ranges 时保留全部精确目标，无 ranges 时回退 `sourceLessFileName` 的文件入口，并清除虚拟 module 的 context/original spans。
- 原 debug writer 只落盘 render TSX 和 props contract；新 LESS scope 类型位于独立内存虚拟模块，导致 debug TSX 引用的类型文件无法查看。现将每个 `render.lessModules` 原样写入同一 cache 目录。
- 数字序号 scope 名虽然稳定但不可读；使用完整 class path 生成 `OakLessType_<classPath>`，并对非法标识符字符编码、对真实碰撞追加序号，可以同时满足可读性、合法 TypeScript 和多父路径唯一性。

## 2026-07-20：普通 Render CSS Module LESS 导航

- 需求所有权在 oak-assistant 编辑器能力；`oak-pay-business` 只用于验证，不应修改业务源码。
- 预期复用 XML/WXML 已有 `LessClassStore`、`LessClassDefinition.declarations` 和 LESS source map，新增部分只负责识别普通 Render 中合法的 CSS Module 属性访问及映射 VS Code range。
- 用户补充要求优先采用 TypeScript 原生能力：应生成 `*.module.less` 的虚拟模块声明并接入 Oak CLI Render virtual overlay，不能只在扩展 provider 中旁路实现诊断。
- 编译端新增显式 `--check-style-less`：开启时由 Oak CLI 将相同虚拟 LESS Module 类型接入 tscBuilder/Vite diagnostics；默认编译不新增 style 诊断。
- 真实 VS Code Host 红灯：`Styles.` completion 没有 `container`，最终等待候选超时；当前 Render virtual overlay 没有 `.module.less` 类型模块。
- 第一版虚拟 LESS Module 已能提供平铺 class 的补全、TS2339、hover 和 definition，但用户补充的 CSS Modules + Less 语义要求嵌套 class 受 JSX 父级作用域约束，因此平铺类型只能作为中间实现。
- 作用域真相必须来自 LESS 编译后的有效 selector class 路径，例如 `.container2 .list .name` 形成 `container2 -> list -> name`；源码嵌套结构本身不足以覆盖 mixin、`&`、插值、`:global(...)` 和 import。
- 虚拟 module 顶层只能导出根 class；Render 虚拟源码需要基于 TypeScript JSX AST 和祖先 `className={Styles.xxx}` 使用点切换当前 `Styles` 类型视图，才能继续让 TypeScript 原生完成不同位置的 completion 和 TS2339。
- 嵌套作用域真实 Host 红灯已复现：根位置的 completion 返回了 `list`，新增断言 `styleCompletions.includes('list') === false` 失败；VS Code Extension Host 确实加载了当前插件与 Oak CLI runtime，不是静态 mock。
- 最终实现保留默认 import 作为根 scope，只在嵌套 JSX 使用点把 receiver 改写为对应虚拟 scope 常量；属性名本身保持原位，因此 TypeScript 的 completion、TS2339、QuickInfo 和 definition 仍沿用原 source map。
- 同一 class 可存在多条父路径；虚拟 scope 常量使用相关接口的交叉类型合并候选。LESS import、mixin、嵌套、父选择器等仍先编译为 CSS，再从有效 selector 路径建 scope，不读取源码缩进。
- 最终真实 Host 已验证根 scope、`container2` scope、`container2/list` scope、imported nested scope、非法顶层/越级 class、hover、多定义跳转和 LESS 文件变更后的候选刷新。


## 2026-07-20：编辑器可见文案 i18n 审计

- 用户确认中文 VS Code 中仍能看到扩展自有英文，TS7 兼容提示是明确样本；不能只修单点，需要同时审计 runtime locale 与 package NLS 两套入口。
- 审计边界应区分扩展文案与外部原始技术文本：前者必须本地化，后者可保留原文但其包装标题、建议和按钮必须本地化。
- TS7 调用点已经使用 `t('warning.typescript7Unsupported')`，且 `locales/zh_CN.json` 有中文值；如果中文 VS Code 仍显示英文，根因更可能在 locale 初始化或 VS Code language 识别，而不是该调用点遗漏翻译。
- 扩展入口在 `activate()` 中调用 `initializeI18n(vscode.env.language)`；TS7 warning 的消息和两个操作按钮都经 `t(...)`。下一步需要验证 `resolveLocale` 对实际 VS Code language/NLS 值的处理，以及激活前是否有模块级文案过早读取默认英文。
- `resolveLocale` 已覆盖常见中文 language 变体；现有真实 Host 没有用 `--locale=zh-cn` 强制启动中文 VS Code，TS7 中文只在 mock contract 中验证。当前测试因此无法发现真实中文 Extension Host 中的英文泄漏。
- 有效中文 Host 红灯已复现标准 Render `TS9200` 返回英文 `i18n key not found: betaOnly.`；TS7 warning 本身在同一 runtime locale 下为中文，说明用户提到的“TS7 英文”需要继续覆盖真实通知，但当前确定的框架缺口是 tsserver 子插件未收到 locale。
- 中文 Host 运行至组件 hover 时发现生产文案已经按 locale 变为 `微信 Component`，只有旧测试仍期望英文；这说明后续全量审计必须同时修正测试中的英文假设，不能把外部组件类型名误判为扩展泄漏。
- `typescript-plugin/index.ts` 已把同一配置转发给 WXML 与 Render 两个 Oak CLI 子插件；扩展只需在 `configurePlugin` 配置中增加 locale，Oak CLI 两个子插件分别消费即可，不需要复制诊断翻译逻辑到插件层。

## 2026-07-20：i18n Hover 定义链接

- `OakRenderI18nCache.getHover()` 已统一解析 local/common/entity key 并缓存所有语言值，但返回值只有合并文本和 `t` 的 span，没有 locale 文件名或 JSON 字段 span。
- Render tsserver 的 `getQuickInfoAtPosition` 直接把文本放进 `displayParts`；definition 仍转发虚拟 Render 定义。WXML protocol 同样只返回纯文本 hover，definition 未询问 i18n cache。
- TypeScript 类型允许 `JSDocLinkDisplayPart` 携带 `target: DocumentSpan`，但 VS Code/tsserver 实际链路会把插件 QuickInfo 中的 target 压成纯文本，WXML 自定义协议也不会保留该字段；因此不能把它作为公开跳转协议。
- LESS class 默认下划线由 `StyleLinksController` 的 `textDecoration: underline solid` 提供；i18n 应复用同一装饰选项，而不是修改语义 token 颜色。
- VS Code 可以展示源码中正常的 JSDoc 链接，但 Oak 插件 QuickInfo 和 WXML `typescript.tsserverRequest` 都不能可靠保留自定义 target；公共 WXML protocol 因此需要显式 `i18nDefinitions` 字段。
- 最终实现由 Oak CLI 对 Render/WXML definition 统一返回 locale JSON 字段，并给 WXML hover 返回显式 `i18nDefinitions`；插件的 Render hover provider 复用 definition 结果生成 Markdown 文件链接，避免复制 key 解析规则。
- 下划线控制器先轻量扫描静态 key 参数，再通过 definition provider 验证至少存在一个 JSON target；范围只覆盖 key 文本，不覆盖 `t`/`this.t` 函数名，也避免给 `helper.t(...)`、动态 key 和缺失 key 画链接样式。
- OakComponent `index.ts` 需要独立的 component receiver：Oak CLI 通过 `analyzeOakComponent` 确认文件所有权后只匹配 `this.t(...)`，插件也只扫描该调用形态；这避免把任意类或普通对象的 `.t(...)` 当作 Oak i18n。

## 2026-07-20：统一 Render 合同与内置 Oak CLI runtime

- 用户明确要求普通注入和 emit 共用统一 Render 合同；任何只在 emit 生效的 portable contract 分支都不应引入。本轮尝试已撤回，`oak-cli` 工作区无改动。
- 插件原 resolver 会依次读取 configured search paths、`OAK_CLI_ROOT`、当前工作目录、同级 `../oak-cli` 和项目根，导致用户项目版本可以覆盖 VSIX 快照。
- 运行时已收口为 `extensionPath/node_modules/@xuchangzju/oak-cli`，并缓存固定根目录检查和 package `require`。`configureOakCliSearchPaths` 仅保留兼容 no-op，旧调用不会改变加载位置。
- 打包阶段仍允许从同级 `oak-cli` 或 `OAK_CLI_ROOT` 选择源码，之后会把 `lib/vscode/{wechatMpTypeScript,wechatMpShared,renderTypeScript}` 复制到 staging；运行时不继承该选择过程。
- 真实 VS Code fixture 内放入会抛错的伪造工作区 Oak CLI，1.129 normal 与 TS7 fallback 均成功，证明插件未加载工作区副本。

## 2026-07-20 Emit 性能隔离与内置 Oak CLI

- `oak-cli/src/vscode/renderTypeScript/renderContract.ts` 的实体 Schema、RowWithActions 和 formData 当前行压缩位于共享 `createOakRenderContract`，普通 compiler diagnostics 与 tsserver 都会执行；`emitInjectionTypes` 只在 declaration writer 中控制最终 `.d.ts` 替换。
- Oak Assistant 的 VSIX staging 已把 `oak-cli/lib/vscode/{wechatMpTypeScript,wechatMpShared,renderTypeScript}` 复制到 `node_modules/@xuchangzju/oak-cli`，但 `oak-cli-resolver.ts` 与 bootstrap 仍优先加入工作区、同级仓库和 `OAK_CLI_ROOT` 搜索路径。
- `package.json` 仍把 `@xuchangzju/oak-cli >=5.0.4` 声明为 optional peer dependency，README 也明确描述项目依赖优先、VSIX 快照回退；这与固定内置版本目标相反。

## Render i18n 编辑器诊断审计

- `oak-domain/src/compiler/customChecks/i18n.ts` 是 tscBuilder 规则参考，诊断码覆盖缺 key、缺 local locale、无法静态确定的 key 类型以及 placeholder 参数问题；编辑器实现必须独立留在 Oak CLI 公共插件中，不能依赖 oak-domain 私有编译路径。
- 用户指定的调用识别比 tscBuilder 宽：标准 render 源文件内只要 call expression 的 callee 是名为 `t` 的 Identifier 就检查，不验证其导入来源，也不检查 `obj.t(...)`。
- Oak CLI `RenderProjectState` 已按 `ts.server.Project` 放在 WeakMap 中隔离。i18n 缓存应继续放在该 state 内，避免多根工作区的同名 render/locales 相互污染。
- 真实 VS Code Host 已加入 alpha/beta 两个 configured project 及各自 `locales/zh_CN.json`。修复前打开 alpha render 后等待 `TS9200` 超时且无 TypeScript 诊断，红灯证明缺口位于 Oak CLI tsserver plugin。
- 目标触发面仅为 `getSemanticDiagnostics` 请求的、已打开的标准 render。实现不扫描 workspace，也不要求 render 能成功生成 props contract；locale 缓存以文件 `mtimeMs + size` 签名失效。

## TypeScript Server 崩溃诊断

- `OakTypeScriptTemplateService.request()` 在模板请求异常时调用 `onError` 并返回 `undefined`；原先 `updateDiagnostics()` 直接 return，XML 不会留下任何可见诊断。
- 扩展层现在只匹配错误摘要中的 `TypeScript Server Error`，在 `typeScriptDiagnosticsCollection` 中写入 `oak-wxml-typescript-server-error`，范围固定为 XML 第 1 行，避免把普通 completion/hover 网络或命令错误误报成 tsserver 崩溃。
- 诊断文案按扩展当前 locale 提供中英文多行方案：formData 显式返回类型、data 显式对象类型、properties/methods/复杂泛型显式类型、减少递归/交叉/循环引用后重试；完整原始错误仍由现有 output logger 记录。
- 真实 Host 红灯先因测试入口不存在失败，随后在英文 VS Code 环境下修正断言兼容中英文，最终通过 `PASS TypeScript server crashes publish a detailed first-line diagnostic`。

## 多项目根目录 i18n 排查

- 新增并运行了父根 tsconfig 管理 `projects/alpha`、`projects/beta`，父根没有 Oak CLI、子项目各自安装 Oak CLI 的 root-only Extension Host 布局；真实 VS Code 1.129 回归通过，说明 Project 隔离和 locale 根查找在该布局下正常。
- 旧结论“XML 不在 render i18n 检查范围”已被用户纠正并修复：XML/WXML 都是 render 输入，虚拟 TSX 中的 `ctx.t(...)` 现在复用 Oak CLI i18n checker。
- WXML locale 目录从虚拟文件所在模板目录解析，项目根通过 `findNearestOakRenderProjectRoot` 查找；缓存仍按 tsserver Project 隔离，不会因在 oak 父目录打开工作区而跨项目串 locale。
- 真实 `.xml` 与 `.wxml` Host fixture 均验证缺失 key warning、locale hover 和源范围映射；标准 `.tsx` render 继续只检查独立标识符 `t(...)`，`helper.t(...)` 不误报。

## oak-assistant 发布身份基线

- 旧项目 `../oak-assistant/package.json` 的身份为 `publisher=QCQCQC`、`name=oak-assistant`、`displayName=oak-assistant`、`version=2.0.3`，图标为 `assets/oak_tree.png`，仓库为 `https://github.com/pqcqaq/oak-assistant`。用户随后明确覆盖 publisher，新项目最终使用 `oak-team.oak-assistant`。
- 迁移前新项目身份为 `oak-team.oak-wechat-mp-xml@0.0.35`；真实 Extension Host 基线也通过该旧 ID 获取扩展。用户最终指定新市场 ID 为 `oak-team.oak-assistant`。
- 市场扩展 ID 由 `publisher.name` 决定，因此迁移必须同时更新 package manifest 和 Host 测试中的 `EXTENSION_ID`，只改 displayName 不会替换旧市场条目。
- 新项目的 `oak-assistant.*` 命令/配置属于公开外部命名空间。作为旧 `oak-assistant` 的后继版本，应统一使用该命名空间；内部 TypeScript server package `oak-wechat-mp-typescript-plugin`、Oak CLI exports 和 `node_modules/.cache/oak-*` 不属于市场身份，不应为改名而破坏协议或缓存兼容。
- VSIX 打包脚本已按 `packageJson.name-version` 生成输出名；主 manifest 改名后应自然生成 `oak-assistant-<version>.vsix`，但必须用解包/安装测试验证 staging manifest、图标和扩展 ID。
- 真实 Host 红灯已锁定 marketplace ID：只把测试期望改为 `oak-team.oak-assistant` 时，VS Code 正确拒绝并报告扩展未加载；因此后续绿色结果可以证明 manifest 身份迁移真实生效，而非只改显示文案。
- `vsce package` 会读取 staging manifest 并自动执行 `vscode:prepublish`。本项目 staging 只携带编译后的 `dist`，所以必须在源码树完成 build 后从 staging manifest 移除该 hook；否则会因临时目录没有 `tsconfig.json` 而失败。
- 最终 VSIX manifest 为 `oak-team.oak-assistant@2.0.4`，包含旧项目图标和 CHANGELOG，不包含 `src`、`test`、`scripts`、`tsconfig` 或 package lock；内部 TypeScript server/Oak CLI 标识保持兼容。

## Render Props 编译入口重复装配

- Oak CLI `tooling/scripts/build.js` 已默认调用 `createOakRenderTscPlugin(...)` 并传给 `oak-domain/lib/compiler/tscBuilder.build(...)`；默认注入的正确所有者已经存在。
- 重复 loader 仅存在于 `oak-general-business/scripts/build.cjs`、`oak-pay-business/scripts/build.cjs`、`oak-backend-base/scripts/build.js`。三者都绕过 Oak CLI，直接调用 tscBuilder 并从相邻 oak-cli 路径加载插件。
- OGB/OPB 正式 `build:lib/build:es` 已走 `oak-cli build`，只有 `test:build*` 仍使用 wrapper；应改为 Oak CLI `--noEmit` 构建并删除 wrapper。
- oak-backend-base 没有组件，当前 build wrapper 装配 render 插件属于错误跨层。它应改走 Oak CLI 并传 `--disablePropsInject`，随后删除 `scripts/build.js`。
- Oak CLI 需要在 commander options、BuildCommandOptions、tsc 子进程参数和 `tooling/scripts/build.js` 四层贯通 `--disablePropsInject`；传给 oak-domain tscBuilder 前必须移除该 Oak CLI 专属参数。
- 修复后的真实子进程契约为：默认 `plugins.length === 1`；传 `--disablePropsInject` 时 `plugins.length === 0`，且 tscBuilder 收到的参数中不存在该 flag。
- `--esbuild` 的 TypeScript noEmit 分支和普通 tsc 分支共用 `createTscCommandArgs`，因此禁用参数不会只在其中一个编译路径生效。
- backend 不需要也不应知道 `createOakRenderTscPlugin`；它只在 package script 表达“这是无 frontend component 的 TypeScript 构建”，即传 `--disablePropsInject`。
- OGB/OPB frontend 的大量新诊断属于自动合同揭示的旧类型债务。当前收口任务只验证装配一致性，不修改业务 render 来压低错误数量。

## 自定义组件属性字面量补全

- TripSlayer `src/components/common/stepHeader/index.ts` 将 `currentStep` 明确声明为 `'choose' | 'negotiate' | 'order'`，页面 `index.config.ts` 也通过 `usingComponents` 正确引用该组件；用户对静态候选的预期成立。
- 扩展 `provideAttributeValueCompletionItems` 当前只消费 `ComponentProp.values`，缺省时仅对 `boolean` 补 `true/false`。OakComponent metadata 没有把 TypeChecker 中的字面量联合写入 `values`，因此这条显式补全链不会提供 `negotiate`。
- Oak CLI 虚拟 TSX 已用于自定义组件属性的 TS2322 类型诊断，但还需用真实 Host 验证普通引号字符串内部的 completion position 是否映射到可产生联合字面量候选的位置。
- 修复前真实 VS Code 1.129 Host 在 `currentStep="n"` 处只返回 `oakId, oakPath`。静态 Oak 属性值没有独立 mapping，source offset 被整个 open tag 的 `attributeAnchor` 映射到 JSX 属性区，因此 TypeScript 返回的是属性名补全。
- Oak CLI 现在生成 `OakTemplateStaticValue(Component, "prop", "value")`。第三个参数内容单独映射到 XML 值，不含两侧引号；typed overload 用真实组件 props 产生字面量、boolean 和 number 上下文，fallback overload 保持非法值的原 TS2322 行为。
- 通用真实 Host 与指定 TripSlayer 原文件均验证成功：输入 `currentStep="n"` 返回 `choose / negotiate / order`；测试只修改内存文档并在 finally 恢复，不写业务文件。

## Render debug 输出

- WXML debug 由扩展进程读取 `oak-assistant.debug.enabled`，写入最近 package 根的 `node_modules/.cache/oak-mp-debug`；render 虚拟代码则在 Oak CLI tsserver plugin 内生成，当前没有文件输出，也没有接收扩展设置的通道。
- VS Code 的 TypeScript 扩展 API 提供 `configurePlugin`；外层 `oak-wechat-mp-typescript-plugin` 需要把 `onConfigurationChanged` 转发给 Oak CLI 的 WXML/render 子插件，render 子插件再按项目版本写一次 debug 产物。
- Oak CLI 的 render TSX 依赖平台合同虚拟文件，例如 `index.__oak_render_web_types.ts`。可检查的 debug 输出必须同时包含二者，Source Map 分别指向 render 源文件和同级 `index.ts`。
- TypeScript 可为每个 configured project 重新实例化插件 factory。仅保存某个实例收到的 `onConfigurationChanged` 会让“先开启 debug、后首次打开子项目”的新实例丢失设置；wrapper 创建 WXML/render 子插件时还必须读取并转发 `PluginCreateInfo.config`。
- 最终行为已由真实 VS Code 1.129 验证：正常 TS Host 写 `web.__oak_render.tsx`、`index.__oak_render_<platform>_types.ts` 和两份 map；每个文件按最近 package 根写入 `node_modules/.cache/oak-render-debug`；TS7/tsgo fallback 不启动该插件，因此不写 render debug 文件。

## 当前问题

- 虚拟模板头部曾由 Oak CLI `virtualTsx.ts` 拼接 `*TemplateRuntimeContext`，其中重复声明了 `t`、分页、导航、执行状态等框架注入成员；当前已移除这份副本。
- `t` 等类型应来自 Oak 前端类型入口（例如 `oak-frontend-base/es/types/Page.d.ts`），而不是扩展或 CLI 自己维护的 `Record<string, unknown>`/`(...args: unknown[])`。
- 事件处理器值已经生成到虚拟 TSX，但部分 source map 缺少 `expression` kind；插件侧已增加事件处理器范围放行，后续应在 runtime source map 协议层补齐。

## 待确认事实

- `oak-frontend-base` 的实际可导入类型入口、`OakComponent` 的泛型上下文和 `Page`/`OakComponentBase` 注入成员需要以当前 `es`/`lib` 输出为准。
- Oak CLI 的 `createOakComponentContext` 可能仍需要保留最小的组件脚本类型桥接，但不能再复制框架公共类型。

## 已确认类型入口

- `oak-frontend-base/es/types/Page.d.ts` 导出 `OakComponentData`、`OakCommonComponentMethods`、`OakListComponentMethods`、`OakSingleComponentMethods`、`ComponentProps` 等真实框架类型。
- `OakCommonComponentMethods` 已包含准确的 `t`、`navigateTo`、`navigateBack`、`redirectTo`、`switchTab`、`clean`、`execute`、`refresh` 等方法签名；虚拟 TSX 当前对应的手写签名会丢失实体和参数类型。
- `OakComponentData` 已包含 `oakExecuting`、`oakFocused`、`oakModified`、`oakDirty`、加载状态、实体、locale 等框架注入数据；列表分页由框架列表数据类型补充。
- 当前 `componentContext.ts` 通过 TypeScript checker 抽取组件脚本的 `data/properties/methods/formData`，这一层负责项目自定义成员及到 `index.ts` 的 definition mapping；同一 checker 还从 `this.state`、`this.props` 和方法成员发现 Oak 框架注入。
- 虚拟 TSX 的事件处理器确实生成 `ctx.<handler>`，但 `appendMapped` 未传 `expression` kind，runtime 层仍需修正。

## 框架组合边界

- 项目依赖名和 `oak-frontend-base` 根导出均可直接访问 `Page` 中的类型；根 `src/index.ts`/`es/index.d.ts` 已 `export * from './types/Page'`。
- 当前框架缺少一个直接面向 WXML 的扁平 context 类型。现有 `ComponentPublicThisType` 将模板数据放在 `state`、属性放在 `props`，而 WXML 访问模型需要把 data/formData/properties/methods/framework injections 放在同一层。
- 不新增 `oak-frontend-base` 公共模板别名：完整交叉 alias 会触发 checker 栈溢出。CLI 通过 TypeChecker 展平实际注入成员，并只在虚拟文件中引用 Page.d.ts 已有类型的单成员索引。
- `OakListComoponetData` 当前是私有且拼写有误；本次不改动框架公共声明，模板只使用已经公开且稳定的 `OakListComponentMethods['loadMore']` 入口。
- `oakParent` 当前属于 `OakNavigateToParameters`，并非组件 props/data 的正式类型。重构时不应继续因为旧手写表存在就伪造为所有模板都可用；需要以真实 runtime/Page 类型为准。

## TypeChecker 验证

- 在 TripSlayer 实际组件上，`checker.getContextualType(OakComponent(options))` 可稳定得到已实例化的 `OakComponentOption`，包含 12 个真实类型参数；其中 `ED/T/IsList/TData/TProperty` 可直接用于组合框架模板 context。
- 当前 OakComponent 项目类型加载正常时，嵌套 `methods` 内的 `this` 可由 checker 解析为实例化的 `ComponentPublicThisType`；在类型缺失或 `this` 仍为 `any` 时，逻辑回退到 `OakComponentOption` 的公开泛型成员索引，而不会把任意 `this` 当成模板上下文。
- 初次生成结果已不再包含手写 `RuntimeContext`，表达式会输出为 `ctx.oakLoading`、`ctx.onCloseMp`、`ctx.t(...)`，并在文件尾生成 `OakTemplateSourceContext`。
- 发现 raw `properties` 对象会把 `open: false` 保留成字面量类型，而已实例化的 `TProperty` 是正确的 `boolean`。context 属性类型优先取 TypeChecker 的 `OakComponentOption` 类型参数，不能直接照抄 raw initializer type。
- 使用外部声明位置调用 `typeToString` 会把 `NotificationProps` 等名字生成为虚拟文件无法解析的裸类型；框架成员现在用公开 Oak 类型的单成员索引，避免未知类型诊断。
- 原生 `Component` 可能也包含 `this` 表达式，因此框架上下文提取必须先确认存在 `OakComponentOption` 泛型；否则会把原生组件实例方法错误暴露为 WXML 全局成员。
- 虚拟 context 会在文件级别只声明一次实体、属性泛型别名，再用成员索引复用它们，避免每个框架成员重复展开大型 `EntityDict`/`TProperty` 文本。

## 验证记录

- Oak CLI 和 oak-frontend-base 的 TypeScript 编译均通过。
- 第一次内存 semantic check 脚本在自定义 CompilerHost 注册虚拟文件时失败，错误来自 TypeScript API 对不存在 SourceFile 的调用，不是模板类型诊断；后续静态检查不重复使用该错误 host 方案。
- 第二次检查已正确注册虚拟 SourceFile，但完整 `OakComponentTemplateContext` 交叉 `OakCommonComponentMethods & OakListComponentMethods & OakSingleComponentMethods` 在 TypeScript checker 展开时触发 `Maximum call stack size exceeded`。这证明不能把完整实体泛型方法树直接留给虚拟文件反复求值。
- 分层验证确认以内联方式保留 `OakComponentData`、组件 props、组件自定义成员、Oak common 的翻译/导航/刷新/执行方法，以及列表 `loadMore` 的单成员索引可以避免巨型方法树展开；模板实际注入面与旧 runtime context 一致。

## componentGenerics 迭代发现

- 插件当前 `component-config.ts` 只解析 `usingComponents`，没有读取 `mp.componentGenerics` 或传统 `index.json.componentGenerics`。
- Oak CLI 的 `CreateComponentConfig` 类型已经支持 `componentGenerics`，并规定 `default` 与 `usingComponents` 一样支持相对路径、`@project` 和 Oak 包别名；插件应复用相同路径解析语义。
- Oak CLI 虚拟 TSX 已将 `generic:*` 视为框架属性，当前缺口主要是把抽象节点解析为其 default/调用方指定的真实组件 descriptor。
- 用户要求本轮先增加真正加载扩展的 Extension Host 测试，再实现和验证修复。
- Oak CLI `tooling/plugins/wechat-mp-plugin/xml-props.js` 当前只将 `usingComponents` 送入模板组件 metadata、属性检查和虚拟 TSX；`componentGenerics.default` 虽参与 entry/resource 收集，却未进入类型诊断，必须同步修复以保持编辑器与 build 一致。
- Oak CLI build 修复后的组件优先级为：generic default 提供抽象节点实现，若同名 `usingComponents` 存在则由显式 using 声明覆盖；`true` generic 进入 `customComponentNames`，但不进入 typed component descriptor。

## 2026-07-19 对外 API / lib 对齐审计

- `oak-cli` 当前工作树同时存在 `src/vscode/wechatMpTypeScript` 和 `lib/vscode/wechatMpTypeScript` 的未提交修改，需以 TypeScript 源码为准并通过构建重新生成 `lib`，不能手工维护两份逻辑。
- 插件公开解析入口包括 `wechat-mp/runtime` 和 `wechat-mp/shared/*`；本轮需确认 package exports、`lib` 输出和 VSIX staging 都只消费公开编译产物，不回退到源码 `tooling` 实现。
- 已确认旧 `package.json` 将 `./wechat-mp/shared/*` 直接导向 `tooling/shared/wechat-mp/*.js`，不符合 TypeScript 源码编译到 `lib` 的要求；真实 VS Code Extension Host 已先在 `shared/native-components` 路径断言处失败，形成红灯基线。
- 已新增 `src/vscode/wechatMpShared` 并由 `npm run build` 生成 `lib/vscode/wechatMpShared/*.js + *.d.ts`；package exports、编译器内部 require、插件 resolver、VSIX staging 已切到这一 lib 入口。
- 插件本地 `src/analysis` 仍负责 VS Code Range/Diagnostic/semantic token/definition 适配和 metadata 组织；虚拟 TSX、source map、组件上下文、LESS 解析、WXML tag scanner、原生组件目录与公共 template checks 均应由 Oak CLI lib 提供。
- `wechat-mp/shared/*` 通配导出会把 `shared/internal/*` 一并暴露，扩大不稳定公共面；真实 Extension Host 已证明内部 LESS 实现可被解析。共享导出应固定为 `native-components`、`less-classes`、`template-checks`、`wxml-tags` 四项。
- 共享内部实现已全部去除 `@ts-nocheck` 和 `module.exports`，由严格 TypeScript 编译；公共 wrapper 不再用未校验的 runtime cast，而是以 `LessClassesApi` / `TemplateChecksApi` 等接口在编译期校验内部实现形状。
- 相关 `wechat-mp/runtime` 根入口及通配子模块均有对应 `src/vscode/wechatMpTypeScript/*.ts`、`lib/**/*.js` 和 `.d.ts`；所有 `./wechat-mp/...` package export 目标均位于 `lib`，不再指向 `tooling`。

## 2026-07-19 Oak WXML Parser 审计结果

- Oak CLI 已新增 TypeScript `wxml-parser`，由 `lib/vscode/wechatMpShared/wxml-parser.js` 对外提供解析、诊断、遍历、mutation 和序列化 API。
- Parser 已替换 Oak CLI `xml-fragment`、Vite XML transform、webpack WXML loader、旧内置扩展和独立插件的 DOM 语义树；运行链不再依赖第三方 XML DOM 库。
- 编辑态 `<view class=>{{emptyTitle}}</view>` 会保留为空值属性，不产生级联错误；重复属性只标记第二个属性名 token，并保留首次声明位置。
- AST 直接保留绝对 offset、父子/前一元素兄弟关系、Mustache/WXS 原始文本及未修改源文本；插件不再使用 DOM locator、合成根换行偏移、重复属性遮罩或二次开始标签扫描。
- Parser 已覆盖嵌套/多根、自闭合、引号/无引号/空属性、Mustache 比较式、WXS、注释、CDATA、处理指令、doctype、实体、未闭合/错配/多余闭合标签和未闭合引号等正反用例。
- Node 22 原生覆盖率门禁已启用：Parser 专属测试行覆盖率 100%、函数覆盖率 100%、分支覆盖率 96.06%，均高于 95%。

## 2026-07-19 非小程序 Render Props 自动推导审计

### 可行性结论

- 标准 Oak render 可以做到完全免写 `WebComponentProps`，但必须在 TypeScript Program/LanguageService 层注入虚拟合同；普通 `before` transformer 只影响 emit，不能满足语义诊断和编辑器类型服务。
- 推荐 Oak CLI 提供唯一的 checker analyzer、类型 serializer、virtual render、source map、compiler plugin 和 tsserver plugin；oak-assistant-new、Vite 和 tscBuilder 只能消费编译后的公共 API。
- 整体难度中高。最大工作量是多编译入口、watch/declaration emit、可移植类型序列化和 render-only props，不是简单给函数参数拼接一个类型名。

### 已确认编译链事实

- `oak-cli/src/commands/build.ts:35` 的 `tsc` 目标最终通过 `oak-cli/tooling/scripts/build.js:12` 调用 `oak-domain/lib/compiler/tscBuilder.js`。
- `oak-domain/src/compiler/tscBuilder.ts` 的 one-shot 在约 1323 行创建普通/增量 Program，watch 在约 1438 行创建 watch host；当前没有可注入 Oak compiler plugin 的公开 hook。
- Web/MP Vite 类型检查不复用 tscBuilder。`oak-cli/tooling/plugins/vite-typescript-diagnostics/support.js` 自行使用 `ts.createProgram` 和 `ts.createWatchCompilerHost`。
- `ViteTypeScriptDiagnosticsPlugin.js` 将 TypeScript 错误作为 warning 并继续构建，接入 render 合同时必须保持该兼容语义。
- `oak-general-business`、`oak-pay-business`、`oak-frontend-base`、`oak-backend-base` 和 Oak CLI watch server 都存在直接调用 tscBuilder 的脚本；不能只修改 `oak-cli build` 主命令。

### 已确认类型事实

- `OakComponentOption` 已包含 entity/isList/data/properties/formData/methods 的实例化类型，是自动合同的可靠来源。
- `WebComponentProps` 的 `data` 当前由自定义 `TData`、`OakComponentData` 和 list/single runtime data 组成；React wrapper 实际还将 `defaultProperties`、`state`、`props` 合并，所以生成合同至少要合并 `TData & FormedData & TProperty & RuntimeComponentProps`。
- `width` 是 Web/Native wrapper 稳定注入的字段，合同中应作为 runtime 字段明确表达；`isList` 未声明时应按运行时语义归一为 `false`。
- virtual component 的实体泛型通常较宽，实体组件可从 `entity` 得到字面量。生成器必须为无实体组件定义明确策略，不能让 `boolean`/`keyof ED` 的宽泛推断污染标准 single render。

### 原型与反例

- 只读生成原型已从 `oak-general-business/src/components/user/login/index.ts` 生成 render contract；`render.native.tsx` 得到 0 诊断。
- `user/login/web.tsx` 移除 `@ts-nocheck` 后得到 1 个 TS2722 和 2 个 TS2322。当前手写 `loginMode?: number`、`setLoginMode(value: number)` 与 index.ts 的 `string` 类型不一致，证明自动合同能揭露真实旧债。
- `extraFile/upload/web.tsx` 的 `draggable`、`beforeUpload`、`children`、`onPreview`、`onDownload`、`directory`、`disableInsert` 不全部存在于 index.ts，因此必须设计 `renderProps` 平台扩展或 `// @oak-render-manual-props`，不能声称所有业务字段都能无条件推导。

### 必须避免的实现

- 不修改 `MakeOakComponent` 返回值加入 phantom metadata；oak-frontend-base 的 `7ac90267` 曾尝试，`382e76df` 因破坏类型推断回滚。
- 不用正则或字符串替换 TSX；应使用 TypeScript AST、TypeChecker 和 CompilerHost。
- 不让 Oak CLI 与 oak-assistant-new 各维护一套 analyzer。
- 不把虚拟 render 写入打开的 workspace 根目录；debug 产物必须位于具体项目的 `node_modules/.cache/oak-cli-render-types`。
- 不让 `.d.ts`、source map 或 debug 合同泄露本机绝对路径。
- 不遗漏 declaration emit、watch、Vite one-shot/watch 或 TS7 fallback。

完整方案、测试矩阵和验收标准见 `docs/render-props-type-inference-design.md`。

## 2026-07-19 Render Props 实现启动发现

- 当前 Oak CLI tsserver plugin 只注册 `_oak:wechatMpTemplate` 自定义协议并原样返回 `info.languageService`；真实 TSX 文件的标准 diagnostics/completion/hover/definition 没有代理层。
- 现有 `createOakTemplateTypeScriptDiagnostics` 已实现自定义 CompilerHost，但只把 WXML 生成的虚拟文件加入 Program；它不能直接复用来替换真实 render 文件，需新增独立 render virtual overlay。
- `oak-frontend-base` 的 `MakeOakComponent` 返回值只暴露 `ReactComponentProps<ED,T,IsList,TProperty>`，无法从 `typeof import('./index').default` 反推出 `TData/FormedData/TMethod`；必须由 Oak CLI checker 读取 sibling `OakComponentOption` 的 contextual type arguments。
- 可避免复制 index.ts 运行代码的方案是生成同目录 companion virtual module（例如 `index.__oak_render_types.ts`）：复制 index 的 type/import support statements，再导出 `OakRenderProps`；render virtual source 只追加一个尾部 alias 并在 props 参数处做 AST/offset 注入。
- 现有 `WebComponentProps` 没有 `FormedData` 和 wrapper `ComponentProps`，生成合同需要把 `TData & FormedData & ComponentProps<ED,T,TProperty>` 作为自定义 data 合同，再交给 `WebComponentProps` 合并 Oak runtime data；methods 需要组合 `TMethod`、必要的 `EMethod` 和 WebComponent runtime methods。
- OGB 首次接入 tscBuilder overlay 时，直接替换所有已有 props 注解造成约 430 个旧错误，证明平台 render 合同包含 index.ts 无法推导的额外字段。兼容策略已收紧为只注入未声明 props 的 render；已有手写参数类型和 `forwardRef` 泛型保持原行为，迁移时删除注解后再获得自动合同。

## 2026-07-19 Render Props 实现验证与修复

- `methods` section 不能只使用 `OakComponentOption` 的 `TMethod` 泛型：匿名 methods 会被 `Record<string, Function>` 宽化，`{} as Methods` 又会在通用表达式解包后丢失别名。合同生成现在优先对 methods initializer 本身求 checker type，保留显式断言和方法签名。
- render data 合同同时组合 `__OakRenderProperties` 与 `ComponentProps`。前者保留 index.ts 默认 property 的必填/精确类型，后者补充 `oakPath`、`width`、`oakId` 等运行时字段；这修复了自动推导后 `redirectUri` 等默认属性被错误视为 possibly undefined 的问题。
- Vite/tscBuilder watch 的 virtual host 必须设置 `SourceFile.version`，每轮创建独立 host，清掉 watch host 自带 `resolveModuleNames/resolveModuleNameLiterals` 缓存；否则 companion `index.__oak_render_*_types.ts` 会报 TS2307 或复用上一轮 render 内容。
- tsserver language service 使用 Proxy 绑定原服务方法，覆盖 syntactic/semantic/suggestion diagnostics、completion、quick info、signature help 和 definition；contract 诊断现在映射回真实 index.ts，completion replacementSpan 在 offset 0 时不会错误回退。
- 真实 OGB 迁移中，`user/login` web/native 与 `userRelation/list/web.pc.tsx` 删除手写 props 后首次红灯暴露真实旧债；通过 `renderProps.native.data.oakFullpath`、`size: number | undefined`、可选回调保护和 relation/id narrowing 后 frontend build 通过。

## 2026-07-19 Render Props 测试增强发现

- 旧合同债务测试中，TypeScript 对 `const label: number = props.data.requiredLabel` 的 TS2322 范围落在赋值目标 `label`；这不是 source map 错位。为了验证精确成员定位，测试同时使用 `requiredLabel.toFixed()`、`summary.toUpperCase()`、未知字段和错误方法参数，断言范围分别包含真实错误 token。
- `renderProps` 可能合法地通过对象简写传入：`const renderProps = {...}; OakComponent({ renderProps })`。旧实现只接受对象字面量，红灯暴露该缺口；现在保留 AST 字面量路径，并在非字面量时从 TypeChecker 类型读取平台成员，支持变量、别名和平台 fallback。
- 平台合同在同一 Program 中按 `web`、`native`、`web.pc` 分别生成；`web.pc` 只与 `web` fallback 合并，不会把 native-only 字段串入 web 合同。测试明确检查三份 companion contract 的平台和字段集合。
- 真实 Host 修改 sibling `index.ts` 后，tsserver project version 变化会使 render virtual contract 重建；completion 能看到新增字段，说明缓存失效链路在编辑器侧成立，而非只在一次性编译器测试成立。
- 当前 render 专项分支覆盖率 94.21%，未将命令门禁提高到分支 95%，因为剩余分支主要是底层 CompilerHost/TypeChecker 的互斥 fallback 组合；行 100%、函数 97.01% 已满足发布级实现覆盖目标。
- renderTypeScript 11 个 contract/host 测试覆盖标准平台、解构参数、memo/forwardRef/manual opt-out、renderProps fallback、malformed input、declaration emit、source map、watch host 和 canonical path；行覆盖 96.49%、函数 97.01%、分支 85.25%。

## 2026-07-19 Render Props 类型推导纠偏发现

- `oak-frontend-base` 提交 `5a167e16` 在 `OakComponentOption` 中加入了 `renderProps: OakRenderPropsOptions`。这是为了解决 render-only 字段反例而增加的公共运行时 API，超出用户要求，必须移除；render 推导能力应完全由 oak-cli 编译期完成。
- 真实 TripSlayer Program 生成的错误 companion contract 为：`__OakRenderData = WechatMiniprogram.Component.DataOption & WechatMiniprogram.Component.DataOption & __OakRenderProperties & {} & ComponentProps<...>`。`formData` 实际返回的 `hotel/systemId/brandOptions/areaOptions/createMode` 完全没有进入合同。
- 根因是 `renderContract.ts` 使用 `optionTypeArguments[7]` 作为 FormedData；Oak 的泛型上下文在该组件中将其宽化为 `DataOption`。必须改为读取 `formData` 函数/方法的 TypeChecker call signature return type，并按返回对象的所有属性生成可移植类型。
- 当 render 没有显式 `data` 时，不能把 `optionTypeArguments[8]` 的宽泛 `DataOption` 注入合同；应使用实际 `data` section 类型或 `{}`。methods 同样必须使用 index.ts methods initializer 的成员签名，而不是宽泛泛型。
- props hover 验收必须直接检查 `vscode.executeHoverProvider` 在 `props`、`data`、`methods` 上包含完整字段和函数签名；只验证字段 completion 不足以证明合同可读。

## 2026-07-19 Render Props 类型推导最终验证

- Oak CLI contract 测试最终为 20/20，通过率 100%；renderTypeScript 覆盖率为 97.42% 行、96.77% 函数，超过 95% 门槛。
- 合同推导现在逐个读取 `formData` 函数体的 return 表达式，缺失分支字段变为可选；真实带 Oak action 元数据的行保留 `RowWithActions`，普通 relation row 保留 Schema 语义；properties 会在精化同名 any/undefined 后完整并入 render data。
- 普通 render 函数即使已有手写 props 类型，也会在虚拟 TSX 中替换为 sibling OakComponent 合同；`@oak-render-manual-props` 和 forwardRef 外层泛型仍可明确退出。
- TripSlayer 真实 Program 合同为：`hotel?: EntityDict["hotel"]["Schema"]`、`systemId: string`、`brandOptions: BrandOption[]`、`areaOptions: AreaOption[]`、`createMode: boolean`，methods 为 `submitHotel(values: HotelFormValues): Promise<void>`。
- TripSlayer `npm run build:es` 已真实经过 Oak tscBuilder，自动注入后报告 58 个业务类型错误；这些是旧 render 手写字段与 index.ts 实际声明不一致的暴露结果，未修改业务代码。
- Oak CLI 全插件测试 389/389 通过；assistant contracts 172/172 通过；真实 VS Code 1.129 Extension Host 的正常 TypeScript 与 TS7 fallback 两条路径均通过，props hover 展开多分支 data、properties 与 methods。

## 2026-07-19 Properties 合同缺口

- `src/vscode/renderTypeScript/renderContract.ts` 当前先收集 `optionTypeArguments[9]` 的 properties 成员，但只将其传给 `refineDataMembers`；该函数仅修正 data/formData 中已经存在的同名 `any`、`undefined` 和 boolean 类型，不会新增 properties-only 成员。
- `tooling/plugins/render-types.contract.test.js` 现有测试甚至断言 `requiredLabel`、`onlyProperty` 不应出现在 data，和 Oak React wrapper 将 properties 合并为 render data 的真实语义相反。
- 正确合同应为 `data + formData + properties` 的成员并集。同名冲突仍以 TypeChecker 得到的具体类型合并，并由 properties 修正宽化的 `any`/可选性；properties-only 字段必须保持其声明类型和必填性，且出现在 props hover 中。
- 修复采用两步合并：先用 properties 精化 data/formData 的 `any`、`undefined`、boolean literal，再将 properties 全量成员并入最终 data。这样 properties-only 字段可用，同名字段不会因重复合并丢失，wrapper 的 `width` 仍不属于自定义合同。
- TripSlayer 全量 render AST/TypeChecker 审计首轮确认没有生成器制造的 `any`；7 个 any 都来自同级 index.ts 的字段或方法签名。审计器必须避免递归命名实体 Schema 的内部 `$expr?: any`，否则任何完整 Oak row 都会误报。
- 进一步审计将 7 个 source-any 中 4 个确认成生成器可精化的 formData `this.method()` 调用；修复后只剩 `extraFile/commit.onSubmit(e: any)` 的两个平台合同，以及 `getFreshEnterpriseForCommit(): any` 的源码推导结果。
- `getFreshEnterpriseForCommit` 的 any 来自返回 `this.state.applyment?.enterprise` 与显式 Entity Schema 分支的联合，源码没有稳定 return annotation，生成器不能安全丢弃 any 分支。
- `buttonProps: {}` 来自 properties 初始化器本身的空对象类型；底部组件外层 cast 不改变 OakComponent option 的 TProperty，审计正确归为 source broad。
- 4 个无合同文件的默认 render 均无 props 参数，状态应为 `no-props-parameter` 而不是生成失败。
- 超长 formData 类型在 TripSlayer 中可达 0.6MB-1.8MB；不能直接去除 64K 保护。当前 serializer 保留 TypeChecker 事实来源，将 single row 压缩为 Entity Schema、list row 保留公开 RowWithActions，并交叉 map/spread 新增字段。
- 最终 TripSlayer 审计确认生成器没有制造 `any`、`unknown` 或 `{}`：3 个 any 和 2 个 `{}` 都可追溯到组件源码；20 个合同诊断用于暴露旧 render 与 index.ts 的真实类型偏差。
- 真实 `build:es` 比审计多出的 1 条错误是当前用户修改的 `enterprise/upsert/index.ts` TS2742，与 render 类型生成无关；TripSlayer 业务工作区必须继续保持原样。
- `login`、relation-path list、password update 等缺字段诊断均可由 index.ts 直接解释：render 使用了 index 未声明、未返回或声明位置错误的 data/methods，不需要生成器猜测不存在的合同成员。

## 2026-07-19 LESS class 悬浮声明预览

- 旧 hover 和 definition 共用同一份 `classDefinitions`，但 hover 只把 `filePath:line` 列成 Markdown；因此无需更改导航，只需让 definition 元数据携带规则声明并调整展示层。
- `collectLessClassDefinitions` 已经遍历 Oak CLI 编译后的有效 LESS AST，并通过 source map 恢复每个 class 的源文件、行列；在同一遍历中收集当前 ruleset 的直接 CSS declarations，可以覆盖 import、变量求值、mixin 和生成选择器，同时保持 definition 源位置不变。
- 同名 class 的定义顺序来自生成 CSS AST 遍历顺序。TripSlayer `.stepHeaderWrap` 的第二处来自 `.stepHeaderWrap step-header`，因此普通 hover 取数组首项，definition provider 继续返回两项，正好符合需求。
- `declarations` 是 `LessClassDefinition` 的可选新增字段，旧消费者仍可读取原有位置字段；Oak CLI `src`、`lib` JavaScript 和 `.d.ts` 均由标准 build 对齐。

## 2026-07-19 3.0.0 发布身份确认

- 正式源码仓库是 `https://github.com/pqcqaq/oak-assistant-new`；目录名、repository URL 和唯一 Marketplace name 使用 `oak-assistant-new`，VS Code Marketplace ID 为 `oak-team.oak-assistant-new`，用户显示名为 `Oak Assistant (oak-team)`。
- 从 `2.0.4` 升到 `3.0.0` 只改变发布版本和文档，不改变扩展 ID、命令命名空间、配置键、tsserver plugin 名称或 Oak CLI 缓存/API 协议。

## 2026-07-19 Render 解构补全与定义映射

- 待验证：当前 render props 合同可能只把成员类型序列化进 companion type，而没有保留每个 data/methods 成员到 `index.ts` declaration 的 definition source map；TypeScript 因此回退到整个 OakComponent option 的类型来源。
- 待验证：解构属性名位置的 completion 请求是否被 render virtual overlay/source map 拒绝，或 TypeScript 原生 object-binding completion 是否因虚拟参数替换范围缺少映射而丢失。
- 真实 Host 证明合同并未整体失效：同一文件的 props hover 和 `data.` completion 正常，`streamEv` 也能匹配 `streamEvents`；但 TypeScript object-binding 原生结果只给前缀匹配项，不提供该对象类型的完整成员集合，因此不能满足“始终有候选并可浏览全部字段”的编辑要求。
- 当前 contract source map 只映射复制的 support statement；`__OakRenderData` 和 `__OakRenderMethods` 的生成成员没有 mapping，`OakRenderGeneratedSourceMap` 未命中时回退到 `options.getStart()`，即用户看到的 `OakComponent({` 起点。
- 修复后成员 mapping 覆盖合同生成的 data/methods 字段名，且对直接对象字面量优先映射实际 `data`、formData return、`properties`、`methods` 成员；这避免 `as SomeType` 场景退回类型别名或 OakComponent 调用。
- completion fallback 只在光标位于对象 binding 元素时启用，类型来源仍是虚拟 render 的 TypeChecker，不解析合同文本、不手造业务类型；已有属性访问 completion 和 replacementSpan 行为保持原样。
- fallback 也识别空 ObjectBindingPattern；在 `{` 后尚未输入字段名时可以直接列出 data/methods 全部成员，半截字段则复用真实字段名 replacement span。
- 已用真实 Host 断言 `streaming` -> `data: { ... streaming: false }`、`streamEvents` -> formData return、`stopStreaming` -> methods、`disableDownload` -> properties，均为同级 `index.ts` 精确成员 range。
# 2026-07-20 i18n 收尾审计补充

- 当前未提交实现保持正确边界：`oak-cli` 集中本地化 `TS9200-TS9213`，标准 Render 与 XML/WXML tsserver 共用 locale；`oak-assistant` 仅透传 VS Code 当前语言。
- 中文真实 Host 已通过 i18n 缺失诊断和 TS7 通知，当前失败点是旧测试仍硬编码 `WeChat Component`，并非生产文案回归。
- 剩余审计范围是扩展自有 `show*Message`、`Diagnostic`、hover/Markdown 标题和 package NLS；TypeScript/Node/第三方返回的原始技术文本保留原文。
- 发现真实启动顺序缺陷：`src/support/constants.ts` 在 `activate()` 调用 `initializeI18n(...)` 之前就把补全/hover 文案求值为英文，中文运行时无法刷新。契约红灯已直接按“先加载常量、再切换语言”复现。
- 修复采用 locale 访问器，不新增刷新总线：导出的常量数组和对象身份保持不变，`detail`、`documentation`、`source`、枚举值说明在读取时使用当前 locale，因此已有 Map/Set 元数据索引无需重建。
- `package.json.description` 原来硬编码中文且没有使用已有 `%extension.description%`，已纳入 package NLS。
# 2026-07-26 小程序 npm 组件属性类型恢复

- 初始症状说明 tag/source resolution 已成功，缺口位于属性声明发现或解析，不是 `usingComponents` 标签映射本身完全失败。
- 目标不能是 TDesign 专用属性表；应复用 Oak CLI 公共组件属性分析，并让编译生成 metadata、插件 Host 与直接 XML 分析得到同一结果。
- 工作区基线并非全净：插件已有与创建组件/i18n/Host 契约相关的未提交改动；`oak-cli/dev` 与 `oak-general-business/dev` 各领先远端一个提交。后续必须与这些改动共存，不做回退。
- `address/list/index.config.ts` 将 `t-cell` 映射到 `@oak-frontend-base/miniprogram_npm/tdesign/cell/cell`，插件 hover 已证明 tag/source resolution 成功；但 `oak-frontend-base/src/miniprogram_npm/tdesign/cell` 不存在，属性分析需要继续追踪发布产物或依赖中的真实组件声明。
- `oak-frontend-base` 的 `src/es/lib`、`package.json` 和 lockfile 均未发现 TDesign；从 general 项目根解析 `@oak-frontend-base/.../tdesign/cell/cell.js` 与 `tdesign-miniprogram/cell/cell.js` 都失败。当前 hover 的“来源”只是配置字符串，不等价于真实组件声明已解析。
- 对整个 `D:/Develop/Projects/oak` 搜索也没有 TDesign 目录；general 的 TS paths 只把 `@oak-frontend-base/*` 映射到 `node_modules/oak-frontend-base/es/*`，不会凭空映射到 `tdesign-miniprogram`。该组件配置在当前 checkout 中是悬空引用。
- 修复需要区分两种状态：已解析第三方 `Component({ properties })` 的真实属性与来源无法解析；后者不能继续伪装为“微信 Component 且没有已声明属性”。
- 插件的 `extractNativeComponentProperties()` 只支持同一 JS 文件里的 `Component({ properties: { ... } })` 内联对象；现有契约与 Host fixture 也仅覆盖这种最简单形态。TDesign 1.15.3 发布 `miniprogram_dist/index.d.ts`，真实组件属性很可能来自独立 props 模块或类字段，当前没有覆盖。
- 已检查 TDesign 1.15.3 实际包体：`cell/cell.js` 是 `@wxComponent()` class，构造器写入 `this.properties = props`，`props` 从 `./props.js` 默认导入；包入口通过 `package.json.miniprogram = "miniprogram_dist"` 暴露。当前插件既不解析 class/imported props，也不读取 package `miniprogram` 根目录。
- `cell/props.js` 明确声明 `title`、`description`、`arrow`、`align` 等属性；只要静态跟随一层默认 import，就能恢复完整属性名和大部分 runtime 类型，无需 TDesign 专用硬编码。
- 修复前 Host fixture 将复刻 TDesign 发布结构：`package.json.miniprogram`、class 构造器 `this.properties = props`、独立 `props.js`。红灯断言覆盖 `t-cell` 的 `title/arrow` 补全、tag hover 和属性 hover，避免简单内联 Component 假阳性。
- Oak CLI 已通过 `src/vscode/wechatMpShared/<capability>.ts -> internal/<capability>.ts` 和 package exports 暴露稳定公共分析 API；本修复应新增同级 `component-properties`，让 tooling metadata 与插件内置 runtime 共用实现，避免插件继续维护独立解析器。
- 最终公共边界采用 `component-properties`，不依赖 TDesign 名称或属性表；TDesign 只是验证 fixture。构建侧旧的 300 余行 Babel 属性解析已被公共 API 调用替换。
- Oak 小程序构建把 npm 文件输出到 `/npm_components/<package>/...`，因此共享包源码配置需使用该产物路径；分析层另外读取 `package.json.miniprogram`，使裸包请求和真实发布目录也能解析。
- `oak-general-business` 的 address/list 原有 TDesign 路径不仅缺类型，实际文件也不存在。修复后它直接依赖 `tdesign-miniprogram`，该组件的四个真实依赖指向 `/npm_components/tdesign-miniprogram/miniprogram_dist/...`。
- 扩展检查时发现 address/upsert 还引用了 TDesign 1.15.3 不存在的 `button-group`；这属于既有 UI/依赖迁移问题，不在本次 address/list 类型修复中擅自改写，已撤回对 upsert 和 area picker 的顺手迁移。
- 插件配置元数据缓存此前只比较 `index.config.*` mtime；现把递归 props `watchFiles` 的 mtime 一并纳入命中条件，修改第三方/本地 props 文件后不会继续返回陈旧属性。
# 2026-11-03 多平台转换能力审查

- 新增功能由 `src/commands/convert-multi-platform.ts` 提供 Explorer 交互，文件规划/应用/撤销在 `src/oak/multi-platform-conversion.ts`。
- 当前支持 `src` 下普通 `.ts/.tsx` 文件、目录/平铺两种布局、web/mp/native/backend 平台；`index.ts` 可就地拆分；目标检查排除 node_modules、声明文件和已平台后缀文件。
- 转换支持默认/具名导出 barrel，并拒绝 `export =`。目录布局搬移实现时用 AST 改写相对 module specifier；平铺不改写。
- 新增合同测试覆盖 export 形态、两种布局、相对 import、冲突保护、undo、BOM/CRLF；尚待执行以确认实际通过情况。
- 待重点验证：目录操作的失败回滚是否会残留父目录；replace/delete 非原子写入边界；菜单 regex 的真实 VS Code 可见范围；QuickPick 取消/空选择；undo 异常路径；声明文件与 `.d.tsx` 识别。
- 定向合同 19/19 通过，覆盖导出形态、目录/平铺、标准相对导入与 `import x = require(...)`、冲突保护、计划后源文件变化、undo 冲突以及 BOM/CRLF；真实 VS Code Host 也验证了命令菜单/注册、QuickPick、modal 确认、生成内容和显式撤销。
- 实际发现并修复的是 Host 用例对编译目录的错误引用；生产转换实现的既有正反合同通过。全量合同另有 1 项相邻项目集成合同失败：TripSlayer 当前 dirty 工作树使 `TokenAccount.ts`、`System.ts`、`Enterprise.ts`、`TripBooking.ts` 被实体诊断器报告；本次没有修改那个项目或实体诊断能力。
- `4.1.0` VSIX 已打包并成功发布至 Marketplace；发布身份为 `oak-team.oak-assistant-new`。
## 2026-12-03 TS7 CLI 实施发现

- TypeScript 7.1 native API 的 `async.API` 能力足以覆盖一次性编译：`parseConfigFile`、`createSnapshot`、`Snapshot.update`、`Program.get*Diagnostics`、`emitToString`；虚拟文件必须通过 Snapshot filesystem layer 注入，不能依赖 TS7 content mapper 处理 `.tsx` overlay。
- `oak-domain` 的旧 `TscCompilerPlugin` 只接受 TS5 `CompilerHost`，不能直接让 TS7 Program 实现该接口；TS7 入口因此采用独立 async plugin 合同，Oak CLI 在该合同内做适配。
- Oak Render 的同步合同/virtual render 已有 native 版本，直接复用可避免第二套 TypeChecker 逻辑；声明输出仍需使用现有声明文本重写器，因此 `--emit-injection-types` 的 TS7 emit 结果保留独立 post-process 边界。
- `--ts7` 传到 Vite/webpack 时，必须阻止 `fork-ts-checker-webpack-plugin` 读取项目 TS5；否则会违反“不要后台启动 TS5”。当前 Webpack 包装插件在 `OAK_TS7=true` 下走 TS7 一次诊断，Vite 的 idle/watch 支持走 `runOakTs7Build`。
- 真实已安装 native-preview 版本为 `7.0.2`，不是 TS7.1；编辑器端 `supportsNativeTypeScriptSDK` 已明确要求 `7.1+`，不能把 TS7.0 当作兼容通过。

## 2026-12-04 TS7.0.2 能力边界复核

- 真实 VS Code Host 再次启动本机 `typescriptteam.native-preview-1.0.2`，实际 SDK 为 `7.0.2`。Host 在版本边界断言处按预期停止，未将 7.0.2 冒充为受支持版本。
- 既有 7.0.2 Host 运行证据显示 XML-only 模板诊断可以启动，但进入 Render 检查时调用 `getCurrentLanguageServerSnapshot` 失败；该版本没有 TS7.1 的 canonical snapshot API，Oak Render props hover 退化成 `any`。因此 7.0.2 的检查能力与 TS5 不等价，不能放宽边界。
- 插件源代码恢复为只加载 `typescript/ast`、`typescript/async`、`typescript/fs`，并要求 TS7.1+；不保留 TS7.0 `unstable/*` 路径或强制类型断言伪造缺失 API。
- 插件 `npm run build` 与原生兼容性合同通过（6/6）。本机 Host 的预期拒绝验证为失败退出（SDK `7.0.2` 小于要求的 `7.1`），这是版本门槛正确工作的负向测试，不是兼容通过。
- 对比 oak-domain：TS5 `tscBuilder` 执行 `performCustomChecks` 和 `collectPathAliasImportDiagnostics`；新增 TS7 builder 未接入这两条检查。故即使编辑器插件 TS7.1 Host 的 Render/XML/WXML/LESS/SCSS/i18n/entity 等链路通过，也不能据此声称 oak-cli 编译诊断与 TS5 完全对齐。
- 决策：保留最低 TS7.1，不声明 TS7.0.2 或 TS7 编译链整体与 TS5 全面对齐。后续若要达成整体等价，需为 TS7 builder 补齐并以 TS5/TS7 golden fixtures 对照上述自定义检查，再做一轮 TS7.1 编译及真实 Host 验收。

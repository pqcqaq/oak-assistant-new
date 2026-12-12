# oak-assistant 进度记录

## 2026-12-12 Zed 适配开发

- 分派共享分析、语言服务器和 Zed 扩展任务。合并后由主控验证单 TS7.1 子进程、Render 与模板共享逻辑，以及两个编辑器的打包入口。
- Zed 扩展子任务因 PATH 中缺少 CLI 误用了安装器。安装器已停止，核实本机 Zed 1.32.0 CLI 位于 `D:/Software/Zed/bin/zed.exe`。探针要求显式指定现有 CLI 路径。
- `npm run package:editors` 产出 VSIX 与 Windows x64 Zed 语言服务器归档。解包后的归档通过真实 TS7.1 协议测试，完整契约通过 255 项。`wasm32-wasip2` Rust 扩展构建通过。
- 隔离 VS Code 常规、TS7 fallback 与 TS7.1 Native 多根 Host 通过。完整契约通过 261 项，包括真实 TS7 协议的 Render、WXML 复用和普通 TS/WXML 语义 token。
- Zed 1.32.0 已在隔离 profile 通过 WASM 启动测试，实际收到 Render/LESS 与 WXML 的 TS2339。首次扫描会重载已发现扩展，测试先完成该 profile 的扩展索引再打开文件。验收关闭测试 PID 及其子进程，保留用户实例。

## 2026-12-12 Zed 扩展可行性审计

- 对照 Oak Assistant `56359a3` 与本地 Zed `7d0c075aec`。PowerShell 批处理包装转发多行参数失败，改为直接调用 apply_patch 对应可执行文件。
- 运行 Windows 本机 TS7.1 beta stdio LSP 探针，普通 hover 和 Native API 快照均读到只通过 LSP 打开的未保存内容。初次 JSON-RPC 引用缺实际入口，之后补齐入口和 `--stdio` 后通过。
- 交付 `docs/zed-extension-feasibility-2026-12-12.md`。主要依据为本地源码、vtsls 官方配置和 TS7.1 真实协议探针。VS Code 扩展源码和 Zed checkout 保持原样，本次只写审计文档。

## 2026-12-04：TS7 全链路差异修复验收

- Native providers 和 session 贯穿取消，取消排队工作、丢弃在途结果；异步结果通过文档版本/代际校验，补全说明在验证后修改候选。补全支持 labelDetails、普通词范围及 symbol 可用时的说明。
- 隔离完整多根 VS Code 1.129 Host 通过，SDK 7.1.0-dev.20261202.1，覆盖 XML/WXML、Render、i18n、实体、LESS/SCSS、源码/声明复用、未保存修改及清理。props 首次 hover 227.5ms、warm 中位数 2.2ms/最大 68.4ms。
- 最后 API Host 固定自动导入 symbol 缺失限制、取消、过期补全详情及共享规则差分；插件 build 与完整契约 254/254（9.91s）通过，最终改动后 build/API Host 也通过。
- domain 18/18、旧路径 28/28、CLI 19/19 及构建通过。完整状态和限制见 ../oak-cli/docs/ts7-build-status.md 与 ../oak-cli/docs/ts7-parity-audit-2026-12-04.md。未改变最低 7.1 门槛、版本或用户安装扩展，未提交/推送/发布。

## 2026-12-04：TS7.0.2 放宽边界核验

- 按本机版本尝试真实 VS Code TS7 Host：Host 加载实际 `7.0.2` 后，在最低版本断言处按预期拒绝，命令退出码 1。该结果只证明门槛有效，不代表 7.0.2 功能通过。
- 结合此前未放宽门槛时的真实 Host 结果，TS7.0.2 能启动 XML-only 检查，但 Render 注入因缺少 `getCurrentLanguageServerSnapshot` 而失败，props hover 退化为 `any`；不具备 TS7.1 Snapshot API，因此该版本不可能满足用户要求的完整对齐。
- 已撤销本轮尝试过的 TS7.0 版本放宽和 `unstable/*` API 导入，恢复 `typescript/ast|async|fs` 与 TS7.1+ gate。构建通过，compatibility contract 6/6 通过。
- 编译链对照还发现 oak-domain TS5 的 `performCustomChecks`、路径别名诊断没有接入新 TS7 builder。故总体验收结论仍为“尚未与 TS5 完全对齐”，不应放宽边界或宣称全能力通过。
- 本轮未提交、未推送、未改版本；保留原有工作区变更。TS7.1 的此前真实 Host 全绿记录保留，但尚不能覆盖编译检查差异。

## 2026-12-03：TS7.1 最新 release 复核

- 通过本机 `7890` 代理克隆官方 `release-7.1`，复核到 2026-12-03 HEAD `0f2841184`，并安装 nightly `7.1.0-dev.20261202.1` 做 API 实测。
- 独立探针验证了 Render/模板/样式虚拟文件、模块解析、TS2339、声明 emit 和 Program 重配。另一探针直接调用 Oak CLI 已编译的原生 Render 生成器，验证 props 推导及错误字段诊断，并发现原始 .d.ts 仍引用虚拟合同。结论已写入 `findings.md`。
- TS7.1 现在可以承载一个新的 Oak 编译器 runner，适配方向明确。当前 oak-domain `tscBuilder` 与 oak-cli CompilerHost 插件仍不能直接替换 import，需要重写 build/watch/emit 编排层。Content mapper 不能注册 `.tsx`，因此 Render props 注入仍需 Snapshot runner。

## 2026-10-23：Oak Assistant 4.0.0 发布

- 版本从 `3.8.7` 升级到 `4.0.0`，README 与双语 CHANGELOG 已同步更新；修复真实 Host 契约测试使用过期 Oak CLI 协议名的问题。
- `npm run test:contracts` 通过（234/234）；VS Code 1.129 Extension Host 通过，包含 TypeScript 5 路径与 TypeScript 7 回退模式。
- `npm run package:vsix` 成功生成 `oak-assistant-new-4.0.0.vsix`（968 个文件，7.74 MB）；Marketplace 已成功发布 `oak-team.oak-assistant-new v4.0.0`。

## 2026-10-23：TS7 编辑器适配

- 用户要求提交本次修改：已核对 oak-cli 和插件差异、历史提交风格及 whitespace 检查；将分别提交，不推送、不发布、不改版本。oak-domain 没有修改。沿用已经完成的构建、契约与真实 Host 验证，不重复运行测试。

- 收尾：最终 VSIX 布局的 TS7.1 多根和父目录 Host 均通过；新增普通 index.ts 的 this.t 排除、移除 OakComponent 后诊断清理也通过。全插件契约 234/234、CLI Render/i18n 73/73、组件复用 12/12。旧 TS6 Host 在实体、多项目通过后复现审计阶段相同 Server Error，不能记为全绿。最新包第一次 props hover 251.9 ms、热请求中位数 4.0 ms、最大 211.1 ms；仅为单机 Host 样本。

- 正式多根 Host 已通过：Render/未保存更新、i18n 项目隔离、XML/WXML、实体、LESS/SCSS、复杂选择器与辅助组件、组件复用及源码跳转、重启/debug。原生 API Host 再次通过，并新增所有实体 fixture 的 TS5/TS7 诊断逐项一致性与 5000 字段 map/spread 实体压缩断言。全插件契约 232/233，唯一失败为安装布局测试只复制旧实体文件清单，已补共享文件并修正原生 provider 的发布布局加载路径；最终打包 Host 待核验。

- 正式入口首轮 Host：Render/middleware、未保存类型更新、多项目 i18n 通过；XML 快速编辑暴露异步虚拟文件缓存把旧内容标成新版本的竞态，已改为进入生成前捕获版本。首轮 props hover 288.5 ms，warm 中位数 4.5 ms。共享规则回归 Render/i18n 73/73、实体/XML/兼容契约 38/38。

- 本轮续接：确认生产入口尚未启用原生服务。已提取 JSX 样式作用域、XML 生成主体和实体规则，共享实现的 AST 接口同时容纳 TS5 与 TS7；待完成正式入口、模板上下文和实体/i18n 调度后集中跑真实 Host。保留已有修改，不提交或发布半成品。

- 续接工作：已核对已有修改和共享规则范围，开始提取 Render compiler-independent 成员规则及原生异步合同生成器。此前通过的 API 探针不重复作为功能验收。
- 已提取共用 contractMembers，旧生成器继续复用；新增原生异步 nativeContract 并编译通过，正补真实 Host 合同注入/诊断/定义映射断言。此阶段还不包含组件复用、所有 entity portability 规则或编辑器 providers，不宣称功能完整。
- 真实单进程 Host 已通过 CLI 合同生成、注入后无合同诊断、字段映射和关键类型断言；旧 Render 契约 62/62 通过。新增真实 VS Code provider 测试发现解构变量定义仍落到本地 binding，正在通过 initializer 的属性 symbol 回溯到合同字段，保留红灯记录。

- 用户已选择：最低 TS7.1、单进程、异步化共享规则，禁止 TS5 或额外 TS7 辅助服务。同步 `API.fromLSPConnection` 虽有声明，运行实际抛出 `Socket connections are not yet supported in the sync client`；相应实验适配器已删除。
- 原生异步会话基础已添加，真实 Host 已通过文件覆盖、`ensurePrograms: true` 增量重建、多项目、ReactNode alias、候选 symbol、定义定位、异常后继续请求和幂等关闭；关闭连接不会终止编辑器 server。尚未接通完整 Oak 规则，不作功能完成声明。
- 原生单进程 API 探针已真实执行：仅加载官方 7.1 扩展（不加载 Oak），`fromLSPConnection` 读取 formData 联合返回类型，derived snapshot 覆盖已打开 TSX 成功（4.1 ms），类型、诊断、补全、NodeHandle 声明定位和函数签名断言均通过，canonical 原文保持不变。测试清理错误使用了 `api.dispose()`，已按公开契约改为 `api.close()`；整套退出成功仍待重跑确认。
- 用户要求优先单一 TS7，已暂停 TS5 独立服务候选方案的收尾，转为实测新 API。此前候选方案包内多根 Host 已通过；不把它作为用户新要求的完成结果。
- 上游 API 复核：canonical snapshot 不接受文件覆盖，但 derived snapshot 支持 filesystem layer，可能在同一原生 server 内完成注入分析，需实际验证。补全/符号/签名可用性不能只看旧 LanguageService 方法名称。

- 真实安装的 TS7 7.0.2 扩展尚无 middleware API，第一次 Host 确认此边界；适配后精确 props hover 通过。7.1 源码分支与已发布 7.0 扩展不能混称为同一个 API。
- 临时目录构建官方 release-7.1 扩展（固定审计 commit），加载 npm TypeScript 7.1.0-beta 原生程序。完整 Host 通过 Render props、补全/跳转/诊断、未保存 index 更新、多项目 i18n、XML/WXML、实体诊断、LESS 文件跳转和 debug 输出。
- 独立服务契约通过，验证真实 TS5 tsserver 加载同一 Oak CLI 插件、错误请求后继续服务、退出释放与多项目隔离。
- 临时构建安装依赖时遇到默认 npm 缓存冲突，改独立缓存和官方 registry；复制的上游 workspace manifest 无法直接 npm install，改独立 SDK 前缀。项目依赖未升级到 TS7。
- 正在补齐生命周期/普通文件边界、最终包内验证和 README。首次编译报旧 moduleResolution 不支持 CLI exports 类型引用，改用精确的运行时接口声明，与仓库现有写法一致。

- 已恢复审计上下文，检查实际激活、XML 请求、内置 CLI 打包与 tsserver 插件组合入口。
- 正在建立真实原生 TS7 Host 红灯；不使用仅设置 useTsgo 的旧 fallback 测试冒充 TS7 验证。

## 2026-10-22：TypeScript 7.1 Compiler API 迁移可行性审计

### TS Server 注入专项

- 逐项核对 Render/WXML 两个 Oak CLI tsserver plugin：确认虚拟文件注入依赖 `Project`、`ProjectService`、`ScriptInfo`、LanguageService Proxy 和 WXML 自定义 protocol，不是普通 compiler API 升级即可完成。
- 核对 TS7.1 content mapper 实现和 Go host：确认 canonical + supplemental 输出、SpanMap、原文件 diagnostics、diagnostic directives、动态 project identity/watch files 都是正式能力。
- 确认 TS7 mapper 拒绝内置 `.tsx` 输入扩展；因此 Render `.tsx` props/data/methods 注入不能直接迁为 mapper，LSP middleware 也不能在 TypeScript 计算前替换 configured project 输入。
- 已把插件专项迁移矩阵、两条推荐架构、权限/多项目缓存风险和最小真实 Host 验收门槛补充到 `docs/typescript-7.1-compiler-api-audit.md`；本轮仍未修改 oak-cli、oak-domain 或生产插件源码。
- `npm run build` 通过；`npm run test:vscode` 已真实启动 VS Code 1.129 Extension Host，实体诊断、多项目隔离和 debug 归属场景通过，但后续既有合成 tsserver 探针复现 TypeScript 6.0.3 server crash，Host 退出码 1。该失败发生在本次文档变更之前的现有测试链，未产生源码修改；它被保留为当前旧插件宿主边界证据。

- 只读盘点 oak-cli 与 oak-domain 的 TypeScript 使用文件、依赖版本、`tscBuilder` 自定义 Host/watch 链、Render/小程序 tsserver 插件和唯一的 `ts.transform()` 使用点；源码仓库未修改。
- 检查 TypeScript 官方 7.1 Beta 公告，以及 `typescript@7.1.0-beta` 实际 package exports、sync API 声明、AST visitor/factory、VS Code Extension API；确认当前日期该版仍为 Beta，npm stable 是 7.0.2。
- 结论已整理进 findings：常规 AST、Program、Checker、diagnostic、emit 大多存在新入口，但新 API 不是 TS5 namespace 的兼容实现；host 注入、watch builder callbacks、TS transform pipeline 和旧 tsserver plugin 接口需架构重构。
- 迁移建议是保留 TS5.9.3 生产路径，在隔离原型里先验证 content mapper + LSP middleware 对 XML/WXML/Render/LESS 的覆盖，再评估 Oak 自有 Snapshot build runner 和 schemaBuilder 语义等价；TS7.1 stable 前不做整体替换。
- 复核源码后确认：oak-domain 的 tscBuilder 主链与 oak-cli 的两类编辑器注入都确实依赖 TS5 `CompilerHost`/Program/TypeChecker 边界；Render declaration pipeline 另有旧 transformer 迁移点。尝试再次查询 registry 时 npm 缓存报告临时文件冲突，未清理缓存、未改变仓库源码；本次以已取得的 Beta 包声明和官方公告为依据。
- 新增 `docs/typescript-7.1-compiler-api-audit.md`：逐类覆盖 AST/guard、factory/printer、Program/Checker、诊断/emit、module resolver、CompilerHost/Snapshot、watch/BuildOrchestrator、transform、tsserver/VS Code；记录 API 入口、不可同形替代点、迁移分级、实施顺序和 Host/性能验证矩阵。
- 复核 TS7.1 `Program` 实现后修正诊断结论：`getProgramDiagnostics()` 明确包含 compiler-options diagnostics，报告不再建议不存在的 `getOptionsDiagnostics()`。

## 2026-08-28：已发布 VSIX XML 类型能力回归

- 用户报告从 Oak 父目录打开 TripSlayer `src/pages/frontend/user/info/index.xml` 后，类型注入检查和语法提示整体消失。
- 已确认发布前验证不充分：契约 231/231 通过，组件跳转 Host 场景通过，但没有从最终 `3.8.5` VSIX/安装目录验证真实 XML 完整链路。
- 已检查本机安装包基本布局，扩展主文件、tsserver plugin 和内置 Oak CLI 文件均存在；正在启动真实发布布局 Host 复现。
- 修复前真实安装布局 Host 已形成红灯：扩展激活直接报 `Cannot find module .../lib/vscode/miniProgramShared/provider.js`，所以 XML providers 和 tsserver 注入均未注册。
- 已开始修复 staging 闭包：新增统一 provider 与 `lib/shared/mini-program`，补齐 `mini-program/*` exports，并让打包过程实际加载 provider、虚拟 TSX runtime 和两个 tsserver plugin 后才允许生成 VSIX。
- 契约测试 231/231 通过；新 VSIX 生成成功，包含 940 个文件、7.71 MB。首次最终解包命令因组合递归清理被终端策略拒绝且未产生修改，已改用全新目录继续。
- 修复包 Host 已成功加载扩展并通过公共 WXML API 校验，确认缺包根因已消除；测试 harness 随后在不正确父 projectRoot 的合成 tsserver 请求处崩溃，正在改为真实 XML 直接验证。
- 第二轮 Host 进入真实 XML 分析，但 `navMetrics.` 仅返回静态顶层候选，未得到 `MpNavMetrics` 成员；正在定位父工作区下 TypeScript 请求的项目根选择。
- 第二层实现已落地：按 sibling script 路径缓存 TypeScript project 初始化，首次 XML 请求自动预热；虚拟 TSX 和协议请求统一使用最近 package 根，并新增父工作区根解析契约。
- 最终发布布局 Host 退出码 0：XML 精确成员补全、TS2339 source map、Oak runtime 字段和项目本地组件跳转全部通过；TripSlayer 源码未改动。

## 2026-07-26：Oak Assistant 3.7.5 发布准备

- 插件版本已从 `3.7.4` 更新到 `3.7.5`，README 与双语 CHANGELOG 已同步 Render 显式命名类型 alias 保留能力。
- 首次发布契约共 215 项，214 项通过；唯一失败是 Marketplace identity 测试仍固定期望 `3.7.4`，已同步为 `3.7.5`。
- 修正后 Marketplace 定向发布契约 5/5 通过；版本、双语文档、命令命名空间和 staging 行为保持一致。
- `npm run publish:marketplace` 已成功发布 `oak-team.oak-assistant-new v3.7.5`；VSIX 共 933 个文件、7.69 MB。
- 已直接检查最终 VSIX：`extension/package.json` 为 `3.7.5`，内置 Oak CLI `renderContract.js` 包含显式命名类型 alias 保留、内联 callable/const assertion 过滤逻辑。
- annotated tag `v3.7.5` 已指向发布提交 `6c60381` 并推送到远端。

## 2026-07-26：Render 显式类型 alias 保留

- 真实 `articleMenu/container` debug 合同确认 `menuEmpty/articleEmpty` 被展开为 React 19 `ReactNode` 的全部 union constituents；源码明确为 `React.ReactNode | undefined`。
- 根因是 `formatDefinedType()` 先拆 union 再逐项 `typeToString`，导致 union 自身的 `aliasSymbol=ReactNode` 丢失。
- 修复前真实 VS Code 1.129 Host 已失败；字段在类型模块暂不可用的 fixture 中进一步退化为 `any`，证明生成器没有保留源码类型节点。
- Oak CLI 新定向契约要求生成 `menuEmpty?: React.ReactNode` 且不得出现字段级 `Promise` 展开；修复后该契约通过。
- 实现仅对 `data/properties` 属性初始化器上的显式命名类型断言保留源 TypeNode，并从顶层 union 去除 `undefined` 转为可选标记；formData 多返回分支不应用覆盖。
- 真实 general 合同现在输出 `menuEmpty?: React.ReactNode`、`articleEmpty?: React.ReactNode`、`origin: EntityDict[...]`、`generateUrl: GenerateUrlFn`，生成合同 TypeScript 诊断为 0。
- Oak CLI 全量插件门禁首次运行 516 项，其中新增 alias 用例通过，并暴露内联泛型函数 union 与 `as const` 两个筛选回归；收紧条件后，这两个既有契约与 alias 用例共 3 项全部通过。
- 最终真实 VS Code 1.129 Host 通过：props Hover 保留 `menuEmpty?: React.ReactNode`，完整 render/LESS/SCSS/WXML 链和 TS7 fallback 均通过。

## 2026-07-26：Oak Assistant 3.7.4 发布

- 合并发布 npm 小程序组件属性恢复与资源管理器 `Create OakComponent` 参数修复；版本、lockfile、README、双语 CHANGELOG 和 Marketplace 契约同步为 `3.7.4`。
- 发布前完整契约 `215/215` 通过；此前最终真实 VS Code 1.129 normal/TS7 Host 均通过。
- 生成 `oak-assistant-new-3.7.4.vsix`（7.69 MB），Marketplace 已成功发布 `oak-team.oak-assistant-new v3.7.4`。
- 发布提交 `5be5566 chore: release 3.7.4` 已推送；注释 tag `v3.7.4` 已推送。

## 2026-07-26：小程序 npm 组件属性类型恢复

- 用户在 `oak-general-business/src/components/address/list/index.xml` 复现：`t-cell` hover 能识别来源 `@oak-frontend-base/miniprogram_npm/tdesign/cell/cell`，但显示“没有已声明的属性”。
- 已建立 T1-T4 计划；先检查真实组件声明与 metadata 解析路径并运行一次修复前 Host，最终只再运行一次 Host。
- 已定位两段根因：包路径解析忽略 `package.json.miniprogram`，native 属性解析只支持内联 `Component({ properties })`，不支持 TDesign class + imported props。
- 修复前 `npm run test:vscode` 已真实启动 VS Code 1.129：所有既有套件通过后，在 `tDesignComponentCompletions.includes('title')` 处退出 1；`t-cell` 标签存在但 imported props 缺失，T1 红灯成立。
- Oak CLI 已新增编译到 `lib` 的公共 `wechat-mp/shared/component-properties` API；原 `xml-props.js` 的 Babel 内联解析已删除，构建与插件共同调用 TS 实现。
- 公共分析支持 `OakComponent`、`Component`、class field/`this.properties`、相对 import、named re-export、spread、`Object.assign`、事件、`externalClasses`、循环与最大深度保护，并把递归 props 文件加入 `watchFiles`。
- npm 组件解析同时支持 `package.json.miniprogram` 和 `/npm_components/...` 产物路径；插件定向契约覆盖 TDesign 发布结构、多项目隔离，Oak CLI 定向 24 项全部通过。
- 真实 `oak-general-business/address/list/index.xml` 已读取官方 `tdesign-miniprogram@1.15.3`：`t-cell` 恢复 13 个属性及 `click` 事件，其中包括 `align`、`arrow`、`description`、`title`。
- 最终 Oak CLI `test:plugins` 通过 515/515；Oak Assistant 完整契约通过。
- 最终 `npm run test:vscode` 真实启动 VS Code 1.129 Extension Host 和 TS7 fallback Host，`TDesign class component imported props expose completion and hover` 通过，两个 Host 均退出 0。

## 2026-07-25：复用 Render 合同 rootDir 修复

- 已用真实 TripSlayer debug 虚拟文件确认：`web.pc.__oak_render.tsx` 错误 import `oak-general-business/src/components/mobile/upsert/index.__oak_render_web_pc_types`，该虚拟合同被加入 TripSlayer Program 后越过 `rootDir`，产生 TS6059。
- 根因位于 Oak CLI `renderContract.ts`：复用分析已保持 TripSlayer wrapper 的虚拟 `SourceFile.fileName`，但合同生成又用 `reuseExpansion.sourceFileName` 同时设置合同文件路径和定义来源，破坏了消费组件文件身份。
- F1 红灯已完成：Oak CLI fixture 在严格 `rootDir` 下真实产生 TS6059，VS Code 1.129 Host 复用 Render 首轮也稳定暴露问题。
- 已修复 `OakRenderContract` 身份模型：`indexFileName` 与 `contract.fileName` 始终属于消费 wrapper；新增 `sourceIndexFileName` 仅用于最终源码定义、诊断映射和 debug source map。平台缓存重建也改用消费 wrapper，避免再次把合同放入依赖包 `src`。
- 已同步更新 `compilerPlugin.ts`、`debugArtifacts.ts`、`tsserverPlugin.ts` 和编译产物 `lib`，保留字段 hover/补全/定义跳转到最终复用源码的行为。
- 聚焦 Oak CLI 回归 `node --test --test-name-pattern=reused tooling/plugins/render-types.contract.test.js`：7/7 通过，耗时 49.9 秒；覆盖发布包、链接源码、多级复用、平台 fallback、emit 声明和严格 rootDir。
- 真实 VS Code 1.129 normal/TS7 fallback Host 均通过，复用 Render 与 XML 的精确类型、补全、诊断、定义跳转保持正常，并明确无 TS6059。TripSlayer `npm run build:es` 已不再出现依赖源码目录下的虚拟合同 TS6059，但仍有任务前的业务 EntityDict 错误和 XML warning。
- 全量 Render 门禁曾因一条旧断言把 `indexFileName` 误当最终源码而报 69/70；更新期望后受影响用例 2/2 通过，既有报告覆盖率为行 95.21%、函数 98.10%、分支 88.63%。

## 2026-07-25：Oak Assistant 3.7.1 发布

- Oak CLI rootDir 修复提交 `2dad62d` 已推送至 `dev`；插件真实 Host fixture 与追踪文档提交 `3f225bb` 已推送至 `main`。
- 插件版本已由 `3.7.0` 升至 `3.7.1`，CHANGELOG、README、package lock 和 Marketplace 版本契约同步；发布提交为 `22aabcb chore: release 3.7.1`。
- `npm run test:contracts` 为 212/212 通过；`npm run package:vsix` 生成并核验 `oak-assistant-new-3.7.1.vsix`（7.67 MB），包内 manifest 为 `oak-team.oak-assistant-new@3.7.1`，包含修复后的内置 Oak CLI Render/componentReuse runtime。
- `npm run publish:marketplace` 成功发布 `oak-team.oak-assistant-new v3.7.1`；注释 tag `v3.7.1` 已推送。VSCE 的 bundling/文件数提示为既有性能建议，不影响发布成功。

## 2026-07-25：Oak Assistant 3.7.2 发布

- README 已补充中英文入口、当前能力重点、Marketplace 安装命令、TypeScript 版本要求、内置 Oak CLI runtime 边界、组件源码复用和 rootDir 合同说明。
- `CHANGELOG.md` 的全部维护版本已改为 English/中文双语，覆盖 `2.0.4` 至 `3.7.2`；新增 Marketplace 文档契约，确保每个版本同时包含两种语言且 README 版本与 manifest 一致。
- `docs/capabilities.md` 已更新至 `3.7.2`，修正发布包 Render `.d.ts` 恢复和运行时动态加载工作区 Oak CLI 的过期描述。
- 文档契约先真实红灯（缺少 `## 中文说明`/`## English Overview`），修复后 `npm run test:contracts` 为 213/213 通过。
- `npm run package:vsix` 生成并核验 `oak-assistant-new-3.7.2.vsix`（7.68 MB）；包内 README 25.42 KB、Change Log 17.08 KB，manifest 为 `oak-team.oak-assistant-new@3.7.2`。
- `npm run publish:marketplace` 成功发布 `oak-team.oak-assistant-new v3.7.2`；发布提交 `d315c48 chore: release 3.7.2` 已推送，注释 tag `v3.7.2` 已推送。

## 2026-07-25：Oak Assistant 3.7.3 发布

- 在真实 TripSlayer `pure` Profile 中复现 `src/components/common` 右键菜单缺失；确认 VS Code Windows `resourcePath` 使用反斜杠，而 manifest 仅匹配正斜杠。
- Explorer 菜单条件已同时匹配 Windows/POSIX 路径，并增加 `src/components`、`src/pages` 正例及 `src/entities` 反例契约。
- 修复后完整契约和真实 VS Code 1.129 normal/TS7 Host 均通过；版本、README、双语 CHANGELOG、lockfile 与 Marketplace 契约同步为 `3.7.3`。
- 发布提交 `361823b chore: release 3.7.3`、tag `v3.7.3` 已推送；Marketplace 已确认在线版本为 `oak-team.oak-assistant-new v3.7.3`。

## 2026-07-25：Oak Assistant 3.7.0 发布

- 已确认 VSIX 固定打包 Oak CLI runtime，Marketplace `3.6.0` 不会自动获得新的 `componentReuse` 能力；本次按新增功能发布 `3.7.0`。
- 已同步 `package.json`、`package-lock.json`、README 安装示例、递归发布源码语义、CHANGELOG 和版本契约；进入发布构建与 VSIX 内容核验。
- `npm run package:vsix` 已通过并生成 `oak-assistant-new-3.7.0.vsix`（7.67 MB）；归档 manifest 为 `oak-team.oak-assistant-new@3.7.0`，内置 `componentReuse/index`、`compilerPlugin` 的 JS 与 `.d.ts`，Marketplace 定向契约 4/4 通过。
- 发布提交 `5aeedb3 chore: release 3.7.0` 已推送至 `main`，注释 tag `v3.7.0` 已推送；`npm run publish:marketplace` 成功发布 `oak-team.oak-assistant-new v3.7.0`。VSCE 仍提示 929 个文件应考虑 bundling，这是既有包体性能建议，不影响本次发布成功。

## 2026-07-25：统一复用组件虚拟 index.ts

- 已完成 R1 架构入口审计并创建可追溯设计文档：确认 Babel 五处平台配置、tscBuilder CompilerHost、Render/WXML 共享 componentContext、Oak Assistant 内置 runtime 四条接入链路。
- 修复前真实 MP 构建已复现 `@oak/web-render-runtime` 无法解析；真实 VS Code 1.129 对发布包复用 XML 生成 fallback context，两条红灯成立。
- 统一展开器与 CompilerHost 定向门禁 11/11 通过；核心目录行覆盖率 100%、分支覆盖率 96.37%、函数覆盖率 96.92%，超过 95% 要求。
- Web、MP、Native、Desktop 共用 Babel 适配契约 2/2 通过，四个平台均展开为最终 `OakComponent({...})`，且输出不含 `#resetRender` 或 `@oak/web-render-runtime`。
- Render 复用/source map/debug 契约 4/4、XML/WXML 上下文 1/1、tscBuilder/CLI 参数组合 9/9 通过。
- 新增缓存反例并修复：包 module 目录变化、首次缺文件后恢复、同 Program 多组件共享派生 Program，定向 3/3 通过。
- general/pay 发布清单只增加 `src/components/**/index.ts`，`npm pack --dry-run` 成功；未发布 Render/config/style/locales。
- frontend 已删除运行时 `#resetRender` 分支；插件 Host fixture 已升级为发布源码提供真实 data/methods，声明文件故意提供不相干类型，以证明新链路没有回退到旧 `.d.ts` 方案。
- 插件侧改动已迁入依赖完整的最新 3.6.0 `main` 工作树；下一步运行最终契约、真实 Host和各平台构建。
- 最新插件主仓库 `npm run build` 与 Marketplace 定向契约 4/4 通过。
- tutorial 真实 `build:es` 通过；修复前失败的 MP Vite 构建现于 6.78 秒完成，模板类型检查 0 个 TS 提示，产物不再解析 `@oak/web-render-runtime`。
- tutorial Web staging Vite 构建于 9.78 秒完成；Desktop renderer 于 8.99 秒完成，并成功生成 Windows x64 Electron NSIS 安装包。
- Android 构建在 Gradle 配置阶段因未设置 Android SDK 终止，尚未进入 Metro；下一步用真实 Metro bundle 验证 Native 编译链，Android 设备安装保留为环境阻塞。
- 真实 Metro Android production bundle 已成功生成；`upsert2` 在 bundle 中直接展开为最终 `OakComponent({...})`，且不含 `#resetRender`。
- 最终核心覆盖率：组件复用公共层 12/12，行 100%、分支 97.46%、函数 96.97%；Oak CLI 复用相关定向回归 83/83，插件完整契约 211/211。
- 最终真实 VS Code 1.129 Host 首轮形成有效红灯：Render 已读取发布源码，XML 虚拟 TSX 也含精确字段，但 Host fixture 缺少 Oak 框架上下文类型使交叉类型退化为 `any`；补齐 fixture 后 hover 恢复 `number`。
- 同轮发现 wrapper 被旧静态 WXML 链接器误报；新增严格复用形态识别，普通组件仍保留快速静态诊断，复用组件由 tsserver 输出精确 `TS2339`。专项 2/2、完整插件契约 212/212 通过。
- 最终真实 VS Code 1.129 normal/TS7 fallback Host 全部通过，明确覆盖复用 Render/XML 的 hover、补全、诊断、定义和旧误报消失；VSIX 3.6.0 staging 成功，包内含完整 `componentReuse`、Render 和 XML runtime。
- 性能微基准为 cold 9.055ms、warm P50 0.113ms、P95 0.131ms、源码刷新 1.747ms；同 Program 多组件共享一个派生 Program，五平台批次只解析一次 tsconfig。
- Android SDK/Gradle 已进入真实 native 编译，因本机 Java/Android 36 jlink 链失败未完成 APK；真实 Metro production bundle 成功，但 `adb devices -l` 无设备，无法执行物理 Android 安装。Web、MP、Desktop 和 Windows Electron 安装包构建均通过。
- 最终仓库审计完成：oak-cli、oak-frontend-base、oak-general-business、oak-pay-business 和 oak-assistant-new 的预期差异均通过 `git diff --check`；tutorial 只剩任务前已有的 VS Code/微信配置与 `src/components/group/upsert2` 用户样例，未清理或覆盖。
- Oak 可复用知识已同步：将旧的“发布包继承平台 Render `.d.ts`”说明修正为递归展开发布的 `src/components/**/index.ts`，提交 `0369b3c docs: document recursive component source reuse` 已推送至 oak-skills `master`。
- 最终设备复核再次执行 `adb devices -l`，设备列表仍为空；因此交付结论明确区分“真实 VS Code Host、平台构建/打包已通过”和“物理 Android 安装未执行”，不把 Metro/Gradle 构建等同于真机测试。
- 收尾只读审计曾两次使用环境不支持/不存在的输入：PowerShell 无 `tail`，以及 `fd` 包含不存在的 `desktop` 目录；均未修改文件，随后改用 `bat --line-range` 和现有目录完成核对。
- 收尾门禁再次通过：`npm run test:component-reuse` 为 12/12，行 100%、分支 97.46%、函数 96.97%；`npm run test:contracts` 为 212/212。期间一次误用不存在的异步 cell id 调用 `wait` 立即失败，未启动命令、未影响文件，随后用真实测试 cell 正常完成。

## 2026-07-25：Oak Assistant 3.6.0 发布

- 右键创建 Oak 组件能力已完成最终发布验证：完整契约 `211/211`、真实 VS Code 1.129 normal/TS7 Host 均通过；发布阶段构建和 11 个市场/生成器定向契约再次通过。
- 已生成并核验 `oak-assistant-new-3.6.0.vsix`：manifest 为 `oak-team.oak-assistant-new v3.6.0`，新命令与 generator 运行时代码均已包含。
- 功能与发布提交 `0888cf1 feat: add Oak component creation workflow` 已推送到 `main`，注释 tag `v3.6.0` 已推送；核验后的 VSIX 已成功发布 Marketplace。

## 2026-07-25：右键创建 Oak 组件

- 已建立 C1-C4 计划；先审计扩展命令/菜单、真实 Host 和 Oak CLI 现有组件生成能力，再建立修复前 Host 红灯。
- 实体范围已按用户补充调整为“当前项目 + Oak 业务依赖递归实体”，虚拟组件为首项，多项目按右键目标隔离。
- 已审计旧插件原型、当前扩展激活入口、Oak CLI `add`、当前四平台组件实例和 Host harness；决定在插件内实现生产 generator，使用当前 Oak 文件命名和 page/component config API。
- 准备新增真实 Host fixture：根项目两层依赖实体、alpha/beta 独立依赖实体、命令注册与真实文件生成；先运行一次得到生产命令缺失红灯。
- 修复前 `npm run test:vscode` 已真实启动 VS Code 1.129，扩展和内置 Oak CLI 正常加载，新增套件在 `oak-assistant.createOakComponent must be registered` 处退出 1；C1 红灯成立。
- 已实现纯文件系统 generator、VS Code 四步交互、精确 Explorer 菜单、运行时项目校验、中英文提示、递归 Oak 依赖实体发现和四平台当前模板；C2/C3 完成。
- 新增 generator 5 组契约及 manifest/i18n 定向回归，当前 21/21 通过；README、capabilities 和 Unreleased changelog 已同步，进入最终全量 contracts 与真实 Host。
- Generator 最终专项为 7/7，核心行覆盖率 97.71%、分支覆盖率 91.21%；写入失败回滚、依赖环、缺包、realpath 失败和禁止覆盖均已覆盖。
- `npm run test:contracts` 最终 211/211 通过；最后一次 `npm run test:vscode` 正常 TypeScript 与 TS7 fallback 两个真实 Host 均退出码 0，正常 Host 明确通过 Oak 组件创建命令和项目隔离套件。C4 完成。

## 2026-07-25：Oak Assistant 3.5.0 发布

- 复用组件 Render Props 注入和发布提交 `0a4323b chore: release 3.5.0` 已推送到 `main`，注释 tag `v3.5.0` 已推送。
- 已使用核验后的 `oak-assistant-new-3.5.0.vsix` 成功发布 Marketplace：`oak-team.oak-assistant-new v3.5.0`。

## 2026-07-24：复用组件 Render Props 注入

- 已确认 Web/Desktop 运行时的 `#resetRender` 复用链路存在，但 Oak CLI 的 Render contract 分析只支持本地直接 `OakComponent({...})`，导致复用 general 组件时本地 Render 没有自动 props 类型。
- 已建立四阶段计划；下一步先在真实 VS Code Host 中加入已发布 `.d.ts` 依赖包 fixture 并得到修复前红灯，不提前修改生产实现。
- 修复前真实 Host 已完成：复用 render hover 为 `(parameter) props: any`，新增 fixture 在 `reusedCount` 精确断言处失败；R1 红灯成立，开始 R2。
- Oak CLI 已实现两级恢复：linked source 递归继承原 OakComponent 分析，published package 从平台 Render `.d.ts` 恢复 props；严格匹配运行时支持的 default import `OakComponent` + 直接 default export 形态，并有循环保护。
- Oak CLI 专项覆盖发布声明、两层源码复用、web.pc/web fallback、Native、错误声明跳过、别名/本地变量/包装导出拒绝、循环、缓存只分析一次、diagnostics/completion/definition 和 declaration emit。
- 独立临时项目通过真实 `oak-cli build --target tsc`：默认输出仍为 `props: any`；开启 `--emit-injection-types` 后输出公开模块 `Parameters<typeof import(...).default>[0]`，消费编译零诊断、无绝对路径。
- 修复后隔离 VS Code 1.129 normal/TS7 Host 全部通过；复用 Render 的 props hover 展开全部 data/methods，可选字段及 methods 有候选，缺失字段产生 TS2339，成员定义跳到依赖 `web.d.ts`。
- 最终 Render 门禁 68/68 通过；总行覆盖率 95.17%、函数覆盖率 98.09%，本次核心 `renderContract` 行覆盖率 95.90%。


## 2026-07-24：Native Sass 类型注入

- 修复前已在 `oak-tutorial-todo/src/components/todo/upsert/render.native.tsx` 和真实 VS Code Host 中复现 8 个 `TS2769`：普通 `*.scss` 声明把 `styles.*` 错误收窄为 `string`，不能传给 React Native `StyleProp`。
- Oak CLI 现对 Native/iOS/Android Render 的 `.scss` / `.sass` 使用 Dart Sass 编译并生成 `OakNativeScssType`，class 值为 `ViewStyle & TextStyle & ImageStyle`；复用既有 Render 虚拟模块、source map、缓存、补全、hover、定义跳转、debug 和 `--check-style-less` 链路。
- Native Sass 专项、真实 tscBuilder 构建、完整 Render 门禁 62/62、真实 Extension Host 和 `oak-tutorial-todo npm run build:es` 均通过；Render 门禁行覆盖率 95.08%、函数覆盖率 98.23%。
- 插件生产依赖显式固定 `sass@1.101.0`，确保 VSIX 内置 Oak CLI runtime 不依赖用户项目或相邻开发仓库提供 Sass。
- Oak CLI 提交 `0d06504 feat: add Native Sass render types`、插件提交 `c5f2ecb feat: add Native Sass style diagnostics` 和注释 tag `v3.4.0` 已推送；Marketplace 已成功发布 `oak-team.oak-assistant-new v3.4.0`。

## 2026-07-22：实体继承与数组诊断对齐

- 真实 VS Code Host 在 `TripSlayer/System.ts` 恢复原始源码后稳定复现 `System.translateState` 自冲突；直接 Program 审计进一步发现 48 个实体共有 14 条插件误报。
- 已对齐 schemaBuilder：兼容 ActionDef 状态字段去重、primitive/本地值类型的 `T[]` 作为存储属性、普通反向关系不要求动态 `entity/entityId` 指针。
- 实体专项 22/22 通过；TripSlayer Program 为 48 个实体、0 诊断。真实 Host 通过未保存缺失 Schema 红灯证明插件生效，恢复后全部 48 个实体零 `TS93xx`；TripSlayer `make:domain` 同时成功。
- 发布提交 `dd1e5a5 fix: align entity diagnostics with schema builder`、注释 tag `v3.3.2` 已推送，并使用核验后的 VSIX 成功发布 Marketplace：`oak-team.oak-assistant-new v3.3.2`。

## 2026-07-22：Oak Assistant 3.3.1 发布

- 真实 VS Code 1.129 Host 先以 Markdown 硬换行断言稳定复现 locale 值被折叠到一行，修复后 normal 与 TS7 fallback Host 全部通过。
- Render、XML/WXML 和 `this.t()` 的 i18n hover 现使用 Markdown 硬换行，每个 locale 各占一行且保留 JSON 定义链接。
- 发布提交 `fc06e9f fix: preserve i18n hover line breaks`、注释 tag `v3.3.1` 已推送，并使用核验后的 VSIX 成功发布 Marketplace：`oak-team.oak-assistant-new v3.3.1`。

## 2026-07-22：实体 Schema 即时诊断

- 已审计 schemaBuilder 的 215 个失败出口并归并为实体作者可理解的规则类别；两个现有 schemaBuilder 测试文件 39/39 通过。
- 已启动 E1：读取插件目录、Host harness 和规划历史，下一步建立真实 VS Code 实体项目 fixture 和修复前红灯。
- 当前尚未修改生产诊断逻辑。
- 已确认实现入口为 `typescript-plugin/index.ts` 的第三层 language-service wrapper；插件使用内置 Oak CLI，不依赖 workspace Oak CLI。
- 已确认 Host 测试可直接观察 TypeScript 插件诊断，且现有 fixture 能扩展根项目和嵌套 package 场景。
- 已新增真实 Host fixture：合法继承、单文件十余个并列错误、缺少 Schema、循环、多父属性冲突、无效反向指针，以及 alpha/beta 嵌套项目正反隔离。
- Host 断言还覆盖每条诊断必须有具体 range，以及未保存修复后诊断清空、恢复源码后诊断重新出现；生产实现仍未修改，准备运行红灯。
- 首次真实 Host 启动成功，但被既有 `3.2.7` 硬编码与当前 manifest `3.2.8` 不一致提前阻断；已改为对比运行时 package manifest，尚未把这次算作有效实体红灯。
- 动态版本断言第一次相对路径少一级，第二次 Host 仍未到实体测试；已修正编译后路径并记录，不重复该调用形式。
- 有效修复前红灯完成：真实 VS Code 1.129 Host 在 `Invalid.ts` 等待多个 `TS93xx` 时得到空诊断并超时；这证明 fixture 已进入真实 tsserver 项目且生产端尚无实体诊断。
- E1 完成，E2 开始。
- 首次实现编译发现 8 处同源 TS2345：TypeReference 的 `typeName` 可能是 QualifiedName；已收口到一个通用 `ts.Node` 名称提取器修复。
- 完整 contracts 首轮 181/182；唯一失败是 installed VSIX 最小布局没有新实体模块/i18n 路径。已将 tsserver i18n loader 收口到 plugin 包内，并让 staging/契约复制完整编译 plugin 文件。
- 新增 `getExternalFiles`，使没有 tsconfig 或未显式 include 的项目也把直接 `src/entities/*.ts(x)` 加入 tsserver；首次编译补齐 child plugin 所需的 updateLevel 参数。
- 使用真实 schemaBuilder 对 general 进行只读复核并修正插件过严规则；随后插件只读分析 oak-domain/general/pay 共 120 个真实实体，三库均为 0 诊断，单次分析分别为 145/121/94ms。
- 规模契约首轮因 `Entity0...` 命中系统保留前缀产生 120 条正确诊断，已将 fixture 改为非保留 `Model0...`；生产规则不变。
- 实体专项现为 19/19，覆盖 inferred/configured project、正反 Schema、并列错误、diamond/cycle、依赖继承、外部父 Schema 的 ActionDef 状态属性、反向数组、索引/元数据继承、locale severity/i18n revision、Program 切换保护和 120 实体性能。
- README、capabilities 和 Unreleased changelog 已记录 TS9300-TS9327/TS9399、缓存、项目隔离和 TS7 边界；E2/E3/E4 完成。
- 最终 Host 功能断言通过后仍观察到 TypeScript 6 在切换刚打开实体时先请求 documentHighlights，而新 Program 尚未接纳文件；最终代理现对该瞬时窗口返回暂无高亮，避免 tsserver 抛异常，文件进入 Program 后继续使用原生高亮。
- `getExternalFiles` 最终只服务 inferred project；configured project 完全由 tsconfig 管理文件图，避免插件与项目重复拥有实体源码。
- 最终实体专项 19/19、完整 contracts 201/201、真实 VS Code 1.129 normal/TS7 Host 全部通过，且日志中不再出现 source-file 异常；VSIX 已确认携带完整实体诊断 runtime。
- `3.3.0` 发布提交 `6053537 feat: add entity schema diagnostics` 已推送到 `main`，注释 tag `v3.3.0` 已推送，并使用核验后的 VSIX 成功发布 Marketplace：`oak-team.oak-assistant-new v3.3.0`。

## 2026-07-21：Oak Assistant 3.2.7 发布

## 2026-07-21：Oak Assistant 3.2.7 发布

- 用户要求发布性能重构后的新版，补丁版本确定为 `3.2.7`。
- manifest、lockfile、README、capabilities、CHANGELOG、Marketplace 契约和真实 Host 版本断言已同步；正在构建 VSIX 并核对 staging 内容。
- `npm run package:vsix` 已生成 `oak-assistant-new-3.2.7.vsix`（750 files，6.08 MB）；包内 manifest 为 `oak-team.oak-assistant-new@3.2.7`，并包含编译后的 performance、i18n-links、completion 和 TypeScript runtime。
- Marketplace 定向契约 4/4 通过；准备提交、推送、tag 和正式发布。
- 性能重构和版本提交 `b797b6a perf: reduce editor background work` 已推送到 `main`，注释 tag `v3.2.7` 已创建并推送。
- 已使用核验后的 `oak-assistant-new-3.2.7.vsix` 成功发布 Marketplace：`oak-team.oak-assistant-new v3.2.7`。

## 2026-07-21：插件性能重构与复测

- 用户要求依据真实 Host 耗时报告实施重构优化，并给出各能力前后性能提升比例。
- 复用刚完成的 `latest.json` 作为修改前基线，不重复运行相同 Host；当前优先级为 i18n link 重复 definition、metadata-only completion 冷链路、同版本 diagnostics 重复请求、reload/hover 重复分析。
- 正在实现缓存、请求合并和精确短路；最终将用同一 fixture 生成 after 报告和对比文档。
- i18n link 已按唯一 key 合并 definition 请求，并按 `uri + version + locale revision` 缓存；同版本并发 update 复用 in-flight Promise，locale watcher 和文档关闭会精确失效。
- 标签、微信原生属性和有完整静态候选的原生枚举现在直接使用 metadata 结果，不再创建虚拟 TSX 或等待 tsserver；OakComponent prop、表达式、事件和 `wx:key` 仍走原类型链。
- TypeScript diagnostics 已增加同文档同版本 in-flight 合并；metadata reload command 删除 `onDidReload` 之后的第二次全量静态诊断；hover 只读取一次 analysis。
- 首轮优化复测尝试将 WXML diagnostics debounce 从 220ms 调到 180ms、LESS refresh 从 100ms 调到 60ms；WXML 就绪快 10.8%，但 tsserver diagnostics P95 从 180ms 升到 262ms，LESS 端也没有真实收益，因此已撤回这两个参数，避免用更高的前后台争用换表面延迟。
- 完整 Host 首轮回归发现普通 fixture 多 1 条静态诊断；定位为上一阶段新增的 performance template import 被无条件加入普通 fixture，并非生产优化逻辑。现已按 `options.performance` 隔离该资源/模板基准场景。
- 最终同 fixture 性能套件通过：suite total 6922.67ms -> 6292.61ms（提升 9.1%）；i18n decoration 总耗时降低 48.0%，metadata-only completion 让 TypeScript request 减少 45.5%，多项目切换 P95 提升 20.2%，Render cache refresh P95 提升 15.9%。
- 完整 `npm test` 的 contracts 182/182 通过；普通真实 Host 首次失败仅由 performance fixture 未隔离导致，修正后 `npm run test:vscode` 的正常 Host 和 TS7 fallback Host 均通过。
- 已新增 `docs/performance-optimization-2026-07-21.md`，逐项记录外部 P95、内部请求数/总耗时、样本组成变化和未形成稳定收益的能力。
- 新增正反契约：重复 i18n key 只发一个 definition 请求；metadata-only 短路只覆盖标签/原生静态值，不会截断 OakComponent 类型补全。定向 `extension.test` 47/47 通过。

## 2026-07-21：插件真实 Host 性能能力矩阵

- 用户要求以真实 VS Code Extension Host 统计插件所有能力的耗时细节，并根据报告审计可优化函数与可重构逻辑。
- 已确认既有 `test:performance` 使用真实 provider command，但主要覆盖 XML/WXML/Render 和多项目缓存，尚未分项覆盖格式化、语义 token/Rainbow Tags、metadata 命令、静态 LESS/resource/template navigation、原生属性和 i18n link。
- 修改前真实 Host 基线已完成：suite total 5361.72ms；i18n cache refresh 594.81ms、TS project warmup 341.81ms、WXML diagnostics 225.40ms、Render diagnostics 169.35ms 是主要等待项。
- 已新增仅在 `OAK_MP_XML_TEST_PERFORMANCE=1` 开启的内部探针；生产环境直接 no-op。探针分解真实 activation、metadata reload/analysis cache、虚拟 TSX create/hit、各类 tsserver request、静态诊断、格式化/semantic provider 和 Rainbow/Style/i18n decoration controller。
- 真实 Host 外部矩阵已补到 XML 标签/组件属性/native 属性和枚举补全，data/method/prop/LESS/resource/template/i18n 导航，格式化与 semantic tokens；WXML 循环/wx:key/i18n；Render data/method/LESS/i18n/签名/补全 resolve；index.ts `this.t`；metadata 命令、多项目切换及 LESS/Render/i18n cache refresh。
- 性能结果将写入 `node_modules/.cache/oak-assistant-performance/latest.json`，保留每个样本和 P50/P95/max/total；QuickPick 因等待真实用户输入不纳入绝对耗时，底层补全路径已覆盖。
- `npm run build` 已通过；修改后唯一一次 `npm run test:performance` 已在真实 VS Code 1.129 Host 通过，报告写入 `node_modules/.cache/oak-assistant-performance/latest.json`。
- 扩展后的 suite total 为 6922.67ms；热补全/hover/definition 多数在 1-12ms。主要外部等待为 TS project warmup 467.42ms、i18n cache refresh 413.08ms、WXML diagnostics 260.11ms、LESS refresh 156.53ms。
- 内部热点已定位：`I18nLinksController.update/createI18nLinkRanges` 约 2 秒累计、P95 283ms；后台 i18n definition 使 tsserver definition P95 达 186.77ms。metadata analysis P95 5.20ms、virtual TSX create P95 12.70ms、Rainbow/Style update 均低于 1.1ms。
- 已新增 `docs/performance-audit-2026-07-21.md`，按 P0-P3 记录 i18n link 缓存/批处理、TS 冷预热与 metadata-only 短路、诊断去重与自适应 debounce、统一 decoration scheduler、metadata reload 所有权等函数级建议。
- 最终轻量回归 `npm run test:contracts` 180/180 通过，确认生产严格 TypeScript、Oak CLI 内置 runtime、i18n、LESS/WXML/Render 等原有契约未受性能探针影响。

## 2026-07-21：Oak Assistant 3.2.6 发布

- 用户要求补丁版本增加 `0.0.1` 并发布，目标版本为 `3.2.6`。
- 复用刚完成的 Render 60/60、95.63% 行覆盖率及真实 VS Code normal/TS7 Host；发布阶段只做 build、版本契约、VSIX 内容和 Marketplace 验证。
- manifest、lockfile、README、capabilities、CHANGELOG、Marketplace 契约和真实 Host 版本断言均已同步到 `3.2.6`；`npm run test:contracts` 180/180 通过。
- `npm run package:vsix` 已生成 `oak-assistant-new-3.2.6.vsix`（749 files，6.08 MB）；归档 manifest 为 `oak-team.oak-assistant-new 3.2.6`，内置 Oak CLI `lessModule.js` / `virtualRender.js` 已核对包含本次两处 runtime。
- Oak CLI 修复已提交为本地 `b145142 fix: resolve render Less aliases and bracket scopes`；因该分支原本已有未推送的无关 commit，本轮未擅自推送 `oak-cli/dev`。
- 插件发布提交 `028e0b5 fix: support aliased render Less imports` 已推送到 `main`，注释 tag `v3.2.6` 已创建并推送。
- `npx --no-install vsce publish --packagePath oak-assistant-new-3.2.6.vsix` 已成功发布 `oak-team.oak-assistant-new v3.2.6`。

## 2026-07-21：Render LESS import 与静态方括号作用域

- 已同步并读取 Oak 框架规则；当前工作区干净，`oak-cli` / `oak-general-business` 各自仅有一个历史 ahead commit，无未提交修改。
- 已确认现有规则明确要求基于 Less 编译后的有效 selector 分析 imports、mixin、插值与 source map；本轮不会修改业务组件。
- 正在建立 `@import + 本地嵌套类` 与 `Styles['article-selected']` 的修复前真实 Host/编译契约。
- 已从生产源码确认静态方括号缺陷是 scoped edit visitor 的节点种类遗漏；尚未修改实现，先补红灯。
- 已用 `oak-cli/lib` 直接分析真实 `my/info/web.pc.tsx`：输出只有空 `OakLessType`，dependency 只有入口 Less，确认问题可重复；深层 `@oak-frontend-base` alias import 是触发点。
- 已定位现有测试缺口：只有相对 import，没有 tsconfig paths alias 递归；将先在 Oak CLI 契约和真实 Host 同时补红灯。
- 首个跨三个文件的测试补丁因 Host fixture 上下文不匹配而未应用；已确认无部分写入，改为小补丁继续。
- 修复前 Oak CLI 定向契约已运行：递归 alias import 用例按预期生成空接口并失败；普通嵌套用例原断言仍通过，因此追加虚拟代码 receiver 断言，直接锁定静态方括号必须改写为 scoped binding。
- 生产实现首次编译仅有 `pathsBasePath` 的公开类型过宽错误，已用局部交叉接口窄化；未改变运行时方案。
- 首次真实 OGB 复核暴露 exact/wildcard 同名 alias 优先级，已在契约中补精确项在前的排列并让通配目录覆盖。
- Oak CLI 定向 2/2 已通过，覆盖 tsconfig extends、exact/wildcard 冲突、多路径 fallback、扩展配置缓存失效、alias source map、静态字符串/模板方括号与动态索引反例。
- 真实 OGB API 复核已恢复：`my/info` 两个平台各 29 个 class，`user/info` 各 30 个，`container/header/body` 均存在；`articleMenu/detail` 的 `article-selected` 也存在。
- 完整 Render 覆盖率门禁 60/60 通过，总行 95.63%、函数 98.73%。
- 最终真实 VS Code 1.129 normal Host 与 TS7 fallback Host 均退出码 0；alias import class 补全/定义、静态方括号诊断/定义及既有能力全部通过。
- OGB 有效编译诊断建立 5 virtual / 5 style；本次目标 class 无 TS2339。另有 15 条 helper/外部组件 DOM 边界诊断，其中 `.editor .input` 是真实 selector 不匹配，未在本轮放宽规则或修改业务代码。
- Oak 规则库已补充 Render Less tsconfig alias / extends / 缓存依赖规则，以 `0075853 docs: record render Less alias resolution` 提交并推送。

## 2026-07-21：Oak Assistant 3.2.5 发布

- 用户要求在局部 JSX 容器 LESS 作用域修复后发布补丁版本，目标版本为 `3.2.5`。
- Oak CLI 修复已以 `beeb834 fix: propagate render Less scopes through local containers` 提交并推送到 `dev`；其他并行工作区改动未纳入该提交。
- 发布阶段复用刚完成的 LESS 定向 4/4、真实业务只读诊断和 normal/TS7 Host，不重复重型测试。
- manifest、lockfile、README、CHANGELOG 和版本契约已同步到 `3.2.5`；`npm run build` 与 Marketplace 定向契约 4/4 通过。
- `npm run package:vsix` 已生成 `oak-assistant-new-3.2.5.vsix`（749 files，6.08 MB）；包内 manifest 和 Oak CLI 局部 JSX 容器 runtime 已直接核对。
- 插件修复与版本提交 `a71c56a` 已推送，注释 tag `v3.2.5` 已创建并推送。
- `npm run publish:marketplace` 成功，Marketplace 已发布 `oak-team.oak-assistant-new v3.2.5`。

## 2026-07-21：Render LESS 局部 JSX 容器

- 已确认用户报告的 4 个诊断来自 `BtnPart2.push(JSX) -> {BtnPart2}` 的局部数组数据流，与上一轮本地 helper 函数调用链是相邻但独立的语义边界。
- 尚未修改生产实现，正在增加真实 Host 红灯。
- 修复前 `npm run test:vscode` 在 `array-item-valid` 的 `btnItem` 补全处按预期超时，当时只有 `btn/directRoot/root` 候选；原有 helper 跨边界用例先通过。
- Oak CLI 已新增独立编译契约，覆盖多参数 `push`、数组字面量初始化、单一有效插入点以及同一容器的混合插入点。
- Oak CLI 已建立跟踪函数内非重名局部变量与 JSX 子表达式消费点的映射；`push` 参数或数组字面量中的 JSX 优先接入所有容器消费点，再拼接 helper 外层调用链。
- 新 Oak CLI 容器契约已通过。真实 `pay/detail/web.tsx` / `web.pc.tsx` 只读诊断从 19 个降为 15 个，目标 `btnWechatPay` 2 处和 `btnItem` 2 处全部消失；剩余均为已确认的真实 LESS 缺失/作用域不匹配。
- LESS 定向回归 4/4 通过，包含旧嵌套作用域、完整 selector、helper 调用链和新局部 JSX 容器。
- 修复后 `npm run test:vscode` 已通过，真实 VS Code 1.129 normal Host 验证 `btnItem/btnWechatPay` 补全、无诊断和混合插入点反例，TS7 fallback Host 同时通过。
- Oak 规则库已更新局部 JSX 容器边界，提交 `5881de9` 已推送。

## 2026-07-21：Oak Assistant 3.2.4 发布

- 用户要求在 helper 跨边界 LESS 作用域修复后发布补丁版本，目标版本为 `3.2.4`。
- Oak CLI 修复已以 `c39b438 fix: propagate render Less scopes through helpers` 提交并推送到 `dev`；发布阶段复用刚完成的 59/59 覆盖率门禁和 normal/TS7 真实 Host，不重复重型测试。
- manifest、lockfile、README、CHANGELOG 和版本契约已同步到 `3.2.4`；`npm run build` 与 Marketplace 定向契约 4/4 通过。
- `npm run package:vsix` 已生成 `oak-assistant-new-3.2.4.vsix`（749 files，6.08 MB）；包内 manifest 为 `oak-team.oak-assistant-new@3.2.4`，内置 Oak CLI runtime 已核对包含 helper 调用链、事件排除和限幅逻辑。
- 插件修复与版本提交 `b87947b` 已推送，注释 tag `v3.2.4` 已创建并推送。
- `npm run publish:marketplace` 成功，Marketplace 已发布 `oak-team.oak-assistant-new v3.2.4`。

## 2026-07-21：Render LESS 辅助组件跨边界检查

- 已同步 `oak-skills` 并读取 Oak 主技能与 `oak-pay-business` 专项说明。
- 已确认规则库中存在与用户报告一致的已知限制；尚未修改生产源码，正在进入真实业务样例和 Host 红灯阶段。
- 已逐一核对用户列出的 7 个 Render 文件及对应 LESS，确认 class 均存在且 selector 在真实 DOM 上可满足；样例同时包含一级/两级本地组件链和普通局部箭头函数返回 JSX。
- 已新增独立 `helperScopeProbe` 真实 Host fixture；修复前 `npm run test:vscode` 在 `nestedChild` 补全处按预期超时，当时只有 `directRoot/root` 根类候选，而旧 LESS 与 selector 用例先通过。
- 已在 Oak CLI 增加对应的编译契约，要求函数组件、两级调用链、箭头组件和普通 JSX 函数调用通过，混合有效/无效调用点仍报 TS2339。
- Oak CLI 专项新用例已经转绿，并增加 `map -> const Item = helper() -> return Item` 和 helper 内 JSX 数组回归。首次完整覆盖率 runner 在 240 秒工具上限后留下大内存子进程，已精确终止并收紧无 LESS 短路与调用链生成上限。
- 收紧后旧嵌套 selector、完整 combinator 和新 helper 专项 3/3 通过，约 9.6 秒；事件属性内调用 JSX helper 的反例也已通过，不会把 `onClick={() => helper()}` 误认为渲染。
- 真实 `oak-pay-business` 只读编译复核已完成：报告的 `order/pay`、`offlineAccount/config`、`payConfig/system`、`withdrawAccount/list` helper 误报全部消失；`pay/detail` 剩余诊断经核对是 LESS 缺失或真实 selector 不命中，未放宽。
- 最终 Oak CLI `npm run test:render-types` 已 59/59 通过，耗时 347.8 秒；`virtualRender` 行/函数覆盖率 96.04% / 99.14%，Render 全体行/函数覆盖率 95.85% / 98.87%。
- 最终 `npm run test:vscode` 已通过，真实 VS Code 1.129 normal Host 验证 helper 补全/诊断和混合调用点反例，TS7 fallback Host 也通过；总耗时 21.8 秒。
- Oak 规则库已移除过期的“不支持 helper 边界”说明，改为当前可达调用点、混合上下文和事件属性边界；提交 `cb61493` 已推送。

## 2026-07-21：Oak Assistant 3.2.3 发布

- 用户要求提交并发布补丁版本，版本由 `3.2.2` 更新为 `3.2.3`。
- Oak CLI 完整 selector IR 提交 `c51abcf` 已推送；插件 manifest、lockfile、README、CHANGELOG 和版本契约已同步，复用刚完成的 normal/TS7 Host 与 95% 覆盖率门禁，不重复重型测试。
- `npm run build` 和 Marketplace 身份/版本契约 4/4 通过；已生成 `oak-assistant-new-3.2.3.vsix`（749 files，6.07 MB），包内 manifest 与 Oak CLI selector/DOM sequence/camelCase runtime 已直接解包核对。
- 插件提交 `fd4821e` 和注释 tag `v3.2.3` 已推送；Marketplace 已成功发布 `oak-team.oak-assistant-new v3.2.3`。

## 2026-07-21：Render LESS 完整 Selector IR 重构

- 审计确认当前实现只正确覆盖普通后代嵌套；compound AND 被拆成 OR，所有 combinator 被压成祖先链，`:is()` 条件丢失，`:global()` 被错误纳入模块 class，JSX 条件分支被无条件交叉合并。
- 开始建立独立真实 Host selector fixture，先锁定 `.root.active .child`、`>`、`+`、`~`、条件 union、CSS Module global/camelCase 的红灯。
- 真实 VS Code 1.129 Extension Host 红灯已完成：在 selector fixture 请求 `right` 等候选时超时，实际候选只有根级 `branchA/branchB/card/compoundRoot/directRoot/hyphen-class/lead/left/noData` 等，证明组合条件、父子/兄弟 combinator 和 camelCase 映射尚未进入真实 TypeScript scope。
- X1 完成，开始在 Oak CLI 公共 LESS 分析结果中加入保留 selector 结构的 IR；旧 `classNames/classPaths` 仅继续兼容 WXML，Render 不再以扁平路径作为语义真相。
- Oak CLI 共享 LESS 分析现输出 `localClassNames` 和 selector IR，保留 compound AND、空格/`>`/`+`/`~`、`:is/:where` alternatives、复合 `:not` 禁止集合以及 functional/bare `:local/:global`；WXML 原 `classNames/classPaths` 行为保持兼容。
- LESS 虚拟模块改为按 selector 前缀生成 interface，普通后代链使用 `extends`；连字符类同时输出原名和 Vite camelCase 别名，别名 definition/source map 仍精确回到原始 LESS class。
- Render JSX 匹配器会展开 template、conditional、`+`、`&&/||/??`、数组、对象、`join`、`classnames/clsx/cx` 的 class 状态；同一状态的 scope 用 intersection，条件状态用 union。Fragment 透明，条件兄弟展开为可能 DOM 序列，避免把互斥兄弟误当成同时存在。
- Oak CLI selector 正反契约和旧后代 scope 回归通过；最终 LESS Module/virtualRender 定向覆盖率为行 95.93%、函数 98.11%，其中 `virtualRender` 单文件行 96.21%、函数 97.98%。完整 Render 门禁首次 56/57 功能项通过，唯一旧 debug regex 已按新的 `extends` 输出修正；最终定向门禁与真实 Host 均全绿。
- 只读真实 `oak-pay-business/withdrawAccount/list/web.pc.tsx` 审计：6 branches、7 scopes、虚拟 LESS 1311 bytes；LESS 分析 31.61ms，JSX 注入 1.56ms，输出继承关系正确，业务仓库无修改。
- 首次最终 Host 中新增 selector 能力已经全部 PASS，随后只因旧 debug regex 未接受 `extends` 退出 1；更新断言为具体继承链后重跑，真实 VS Code 1.129 normal Host 与 TS7 fallback Host 均退出 0，X4 完成。

## 2026-07-21：Oak Assistant 3.2.2 发布

- 用户要求发布新版本，按连续补丁版本从 `3.2.1` 更新为 `3.2.2`。
- Oak CLI 父 scope 修复提交 `162954b` 已推送；插件版本、README、CHANGELOG 和版本契约已同步，复用刚完成的最终 normal/TS7 Host 回归，不重复测试。
- `npm run build` 通过并生成 `oak-assistant-new-3.2.2.vsix`（749 files，6.07 MB）；staging manifest 为 `3.2.2`，内置 runtime 已确认包含 selector prefix scope 合并逻辑。
- 插件提交 `7793097` 和注释 tag `v3.2.2` 已推送；Marketplace 已成功发布 `oak-team.oak-assistant-new v3.2.2`。

## 2026-07-20：Render LESS CSS 向上作用域查找

- 用户指出深层 `.avatar` 后代仍应允许使用根级 `.noData`；当前只注入最深 scope，错误丢失了已满足的父 selector 和全局根 selector。
- 正确模型以编译后 CSS 后代 selector 为准：当前路径 `container2/list/avatar` 的类型视图应合并根、`container2`、`container2/list`、`container2/list/avatar` 四层，同时继续拒绝未满足路径的 class。
- 真实 VS Code 1.129 Host 红灯完成：`container2` 子树的 completion 不包含根级 `container2`；Oak CLI 已开始把当前路径展开为全部 selector 前缀 interface。
- Oak CLI 现在把每条当前 selector path 展开为根到最深层的全部 prefix interface，并在多路径情况下去重后生成稳定交叉类型；专项契约通过。
- 最终真实 VS Code 1.129 normal/TS7 Host 均退出 0：`avatar` 内可以使用根级 `noData` 及已满足父 scope，顶层/越级反例仍保持 TS2339。

## 2026-07-20：Oak Assistant 3.2.1 发布

- 用户明确要求补丁版本增加 `0.0.1` 并发布，版本由 `3.2.0` 更新为 `3.2.1`。
- Oak CLI 修复提交 `72cc213` 已推送；插件 manifest、lockfile、README、CHANGELOG 和版本契约已同步，复用刚完成的最终 normal/TS7 Host 回归，不重复测试。
- `npm run build` 通过并生成 `oak-assistant-new-3.2.1.vsix`（749 files，6.07 MB）；staging manifest 和内置 runtime 的 definition mapper、可读类型名、LESS debug 输出均已核对。
- 插件提交 `513f451` 和注释 tag `v3.2.1` 已推送；Marketplace 已成功发布 `oak-team.oak-assistant-new v3.2.1`。

## 2026-07-20：Render LESS import 定义跳转修复

- 用户报告 Ctrl+点击默认导入标识符 `Styles` 或 `'./web.pc.module.less'` 时，VS Code 尝试打开不存在的文件；初步根因是模块级 definition 落到内存虚拟 LESS TypeScript module，现先补真实 Host 红灯。
- 真实 VS Code 1.129 Host 红灯完成：`Styles` 的 definition 明确返回 `web.__oak_less_module_0.ts`，磁盘不存在；开始在 Oak CLI 统一定义映射中增加原始 LESS 文件回退。
- Oak CLI 已增加统一 LESS module definition mapper：class span 保留精确多目标，无 mapping 的默认 import/module span 回退真实 `sourceLessFileName` 文件入口。
- scope 接口改为可读路径命名：根为 `OakLessType`，例如 `.videoMedia` 为 `OakLessType_videoMedia`，多级路径为 `OakLessType_container2_list`，实际重名时才增加数字后缀。
- render debug 现会在所属项目的 `node_modules/.cache/oak-render-debug` 同时写出 `*.__oak_less_module_*.ts`；Oak CLI 专项 3/3、最终真实 VS Code 1.129 normal/TS7 Host 均通过。

## 2026-07-20：Oak Assistant 3.2.0 发布

- 用户要求插件版本增加 `0.1` 并发布，按 SemVer minor 升级从 `3.1.3` 调整为 `3.2.0`。
- 已同步 package manifest、lockfile、README 安装示例、Marketplace/Host 版本契约和 CHANGELOG；复用刚完成的最终 VS Code normal/TS7 回归，不重复执行全量测试。
- `npm run build` 通过；已生成 `oak-assistant-new-3.2.0.vsix`（749 files，6.07 MB），staging manifest 为 `oak-team.oak-assistant-new@3.2.0`，并确认 VSIX 内含新 `lessModule`/`virtualRender` Oak CLI runtime。
- Oak CLI 提交 `fdbf874` 和插件提交 `2bd8a0e` 已推送；注释 tag `v3.2.0` 已推送；Marketplace 已成功发布 `oak-team.oak-assistant-new v3.2.0`。

## 2026-07-20：普通 Render LESS 嵌套作用域补充

- 用户明确补充 CSS Modules + Less 作用域规则：顶层仅允许根 class，嵌套 class 只能在使用父 class 的 JSX 元素子树中访问，且多级嵌套必须逐级进入。
- 已确认当前第一版平铺虚拟 module 不满足该规则；后续先增加真实 VS Code Host 和 Oak CLI contract 红灯，再扩展共享 LESS 分析器输出编译后选择器路径，并在虚拟 Render 中按 JSX 祖先生成作用域类型视图。
- 保留既有普通 class 补全、TS2339、hover 首定义预览、多定义跳转、import/cache 失效以及 `--check-style-less` 编译开关，不修改 `oak-pay-business` 业务源码。
- 已启动真实 VS Code 1.129 Extension Host 完成嵌套 scope 红灯：根 `Styles.` 候选错误包含 `list`，Host 在新增负断言处退出 1；开始实现编译后 class path 与 JSX 祖先 scope 注入。
- Oak CLI 完整 Render 覆盖率门禁已执行：55/56 通过，总行 95.64%、函数 98.58%；唯一失败是 `classPaths` 未显式列出无声明父 selector 前缀，实际诊断测试已经通过，现已补齐公共合同并改跑专项验证。
- 前缀合同修复后的 LESS/Render 专项 3/3 通过；Oak CLI CLI/Vite/真实 build 链路 24/24 通过，其中真实独立项目验证默认关闭检查、`--check-style-less` 开启后只报告顶层 `list` 和越级 `name`。
- oak-assistant 契约 180/180 通过；最终真实 VS Code 1.129 normal Host 和 TS7 fallback Host 均退出 0，normal Host 覆盖根/两级嵌套/import scope completion、TS2339、hover、多 definition 与缓存刷新。
- 只读验证真实 `oak-pay-business/src/components/withdrawAccount/list/web.pc.tsx`：生成路径为 `container`、`container2`、`container/noData`、`container2/list`、`container2/btns`、`container2/list/name`，虚拟 Render 实际生成 5 个 scoped receiver；业务仓库保持无修改。

## 2026-07-20：普通 Render CSS Module LESS 导航

- 已按 Oak/文件规划规则启动 S1；目标以 `oak-pay-business/src/components/withdrawAccount/list/web.pc.tsx` 的 `Styles.container` 为真实样本。
- 计划先建立真实 VS Code Host 红灯，再复用现有 LESS class store 完成 Render 诊断、hover、definition，最后只跑一次完整回归。
- 已根据用户补充将实现方案收口为 Oak CLI 的 LESS Module TypeScript 注入；当前正在建立 `Styles.container` 缺失类型/跳转红灯。
- 用户新增编译要求：Oak CLI 提供 `--check-style-less`，仅开启时在编译链执行相同检查；已纳入 S3。
- S1 红灯完成：真实 Host 在 `renderProbe/web.tsx` 的 `Styles.container` 无法补全，证明需要 Oak CLI 虚拟 LESS Module 类型。
- 首次 tsserver 集成使用点开头虚拟文件名，真实 Host 在项目图更新后找不到 `web.__oak_render.tsx`；已记录并改为普通虚拟文件名。
- 非隐藏文件名仍复现相同 Program 缺失，根因收窄为虚拟脚本注册顺序；已调整为先注册被依赖的 LESS module，再注册 Render 根脚本。


## 2026-07-20：编辑器可见文案全量 i18n 审计

- 用户报告中文环境仍出现大量英文，明确指出 TS7 兼容提示；本轮按运行时通知、诊断、命令、设置、hover 和输出标题做全量审计。
- 已同步 oak-skills、读取 Oak 与文件规划规则，进入 L1 真实中文 Host 红灯和源码字符串盘点。
- 首次用 `--locale=zh-cn` 启动真实 Host 时，VS Code 测试归档因未安装中文语言包仍报告 `vscode.env.language=en`，中文断言未触发；后续在同一真实 Host 内显式初始化扩展 runtime locale，继续验证真实 tsserver/诊断链。
- 有效红灯已复现：真实 Host runtime locale 为 `zh_CN`，TS7 warning 正文和按钮为中文，但标准 Render `TS9200` 仍返回 `i18n key not found: betaOnly.`；L1 完成，进入 Oak CLI 诊断本地化与配置透传。
- 中文 Host 首次继续运行时，旧断言硬编码 `WeChat Component`，而生产 hover 已正确显示本地化的 `微信 Component`；已确认是测试期望需按 locale 分支，不是产品英文泄漏。

## 2026-07-20：3.1.3 i18n key hover 修正

- 修正 i18n hover、definition 和下划线的目标范围：从 `t`/`this.t` 函数名改为静态 key 文本，保留 TypeScript 默认函数 hover。
- 真实 VS Code 1.129 normal/TS7 fallback、Oak CLI 专项 7/7、插件契约 178/178 均通过。

## 2026-07-20：i18n Hover 可点击定义与链接样式

- 已同步 oak-skills 并读取 Oak frontend i18n、规划规则；开始 I1 真实 Extension Host 红灯。
- 当前 hover 只有 `zh_CN: value`/`en_US: value` 纯文本，Render/WXML definition 请求也没有优先返回 locale JSON 字段。
- 修复前真实 VS Code Host 的 Render hover 只有纯文本代码块，新增链接断言按预期失败；随后确认 TypeScript 自带 JSDoc link target 会在 WXML 自定义协议序列化中丢失。
- Oak CLI 现在使用 JSON AST 定位 local/common/entity locale 的精确属性名 span；Render 与 WXML definition 都返回各语言 JSON 字段，WXML hover 通过显式 `i18nDefinitions` 协议传输。
- 插件新增 i18n link controller：标准 Render 使用补充 hover，XML/WXML 使用 TypeScript provider hover；静态有效 key 通过真实 definition 筛选后添加 `underline solid`。
- 最终真实 VS Code 1.129 normal 与 TS7 fallback Host 通过，包含 Render/XML/WXML hover 文件链接、JSON definition 和下划线范围。
- Oak CLI `npm run test:render-types` 首次最终门禁在 300 秒内无输出并被工具超时终止；不重复同一命令，改为分别运行既有合同测试和覆盖率摘要。
- 最终清理掉失效的 JSDoc target 中间协议后，`oak-cli npm run build`、i18n 专项 6/6、`oak-assistant npm run build` 与插件契约 177/177 全部通过。
- `renderI18n.js` 专项覆盖率为行 95.27%、函数 100%、分支 86.38%，满足本能力 95% 行/函数门禁。
- 新增 OakComponent `index.ts` 的 `this.t(...)` 支持：tsserver 只对可解析为直接 `OakComponent(...)` 的打开文件启用 component receiver，普通对象 `.t(...)` 不匹配。
- 真实 VS Code 1.129 先复现 hover 只有原生 `(method) t(...)` 签名，修复后验证 hover JSON 链接、Ctrl+定义和实线下划线；Oak CLI 专项 7/7、插件契约 178/178、正常与 TS7 fallback Host 全绿。

## 2026-07-20：Emit 性能隔离与 Oak CLI 内置运行时

- 已读取 Oak/文件规划规则并同步 oak-skills，`oak-cli` 与 `oak-assistant-new` 初始工作区干净。
- 已确认普通 tsserver/diagnostics 和 emit 共用压缩后的 Render 合同；开始 R1 双路径测试与性能基线。
- 已确认 VSIX 虽含 Oak CLI runtime 快照，但运行时仍动态选择用户项目/本地 Oak CLI；后续 R3 将改为扩展内置路径独占加载。
- 根据用户最新要求，Render 类型生成保持统一逻辑；已撤回双合同拆分改动，`oak-cli` 源码与 `lib` 均恢复干净。
- resolver 现在固定解析扩展根目录下的 `node_modules/@xuchangzju/oak-cli`，并缓存根目录校验与 `createRequire`；工作区、同级仓库和 `OAK_CLI_ROOT` 不再参与运行时选择。
- 插件最初改为本地 `file:../oak-cli` 依赖以验证打包边界，VSIX staging 会删除开发副本后写入编译 runtime 快照；契约测试 7/7 与真实 VS Code 1.129 正常/TS7 Host 全部通过。
- 随后将该依赖调整为开发依赖，发布 staging 显式写入 Oak CLI 编译版本；增加 staging 过滤器，避免打包前递归复制整个本地 `oak-cli` checkout。
- `npm run package:vsix` 生成 `oak-assistant-new-3.1.1.vsix`；解包后的 VSIX 在真实 VS Code 1.129 正常/TS7 Host 通过，Oak CLI public exports 均来自 VSIX 内置 `lib`。
- 最终契约测试 176/176 通过；源码 Extension Host 和解包 VSIX Extension Host 各自的正常 TypeScript/TS7 fallback 均通过，准备提交推送。

最后更新：2026-07-20
当前扩展版本：`3.1.1`
当前仓库基线提交：`caebc20 feat: initialize Oak WeChat MP XML extension`；后续迭代以本文件和 Git 历史追踪。

## 2026-07-20 3.1.1 发布

- VSIX 内嵌最新 Oak CLI Render runtime，包含多平台合同分析复用、watch 分析 Program 复用和虚拟脚本按需更新项目图。
- `npm test` 通过：177/177 契约测试，以及正常 TypeScript / TS7 fallback 两套真实 VS Code Host。
- `npm run publish:marketplace` 成功发布 `oak-team.oak-assistant-new v3.1.1`。

## 2026-07-19 XML/WXML Render i18n 补齐

- 已先在真实 VS Code 1.129 Extension Host 建立红灯：`.xml`/`.wxml` 中的 `{{t('missingKey')}}` 没有 `TS9200`，只出现普通模板类型诊断。
- 根因是 WXML 虚拟 TSX 把 `t(...)` 改写为 `ctx.t(...)`，共享检查器只识别独立 `t` 且按标准 `.tsx` render 文件名过滤；同级 locale 目录也需要从模板虚拟文件路径解析。
- Oak CLI `OakRenderI18nCache` 现在支持虚拟模板的 locale 目录覆盖，并检查 `ctx.t(...)`；WXML tsserver ProjectState 复用同一缓存，对 diagnostics 合并 warning，对 hover 返回所有 locale 值。
- `.xml` 和 `.wxml` 均已加入真实 Extension Host 正反用例：缺失 key 精确映射到调用范围，存在 key hover 显示 `zh_CN`/`en_US`；同级 Oak CLI unit fixture 还验证 `helper.t(...)` 不会误报。
- Oak CLI `npm run test:render-types`：33/33，renderTypeScript 行覆盖率 96.34%、函数覆盖率 98.76%；全插件 `npm run test:plugins`：403/403；oak-assistant 合约 177/177；真实 VS Code 正常 Host 与 TS7 fallback 均通过。

## 2026-07-19 Render i18n 编辑器诊断

- 已在真实 VS Code Extension Host 多项目 fixture 中加入 alpha/beta 独立 render locale，并验证未打开文件不发布 i18n 诊断。
- 已运行修复前 `npm run test:vscode`：Extension Host 正常启动，新增用例因等待 alpha render `TS9200` 超时而失败，确认生产实现尚未追加 i18n 诊断。
- 已完成 tscBuilder i18n 规则、Oak CLI render tsserver 接口及 Project 缓存边界审计；当前进入 Oak CLI checker 与缓存实现阶段。
- Oak CLI 已新增 `src/vscode/renderTypeScript/renderI18n.ts`，并由 `tsserverPlugin.ts` 只对已打开标准 render 合并 warning；locale 读取和 render 诊断均按 Project/file 缓存。
- Oak CLI i18n 契约测试已扩展为 6/6 通过；覆盖 local/common/entity、placeholder、TypeChecker 联合/模板/拼接、`@oak-ignore`、缓存失效、项目隔离以及 WXML 虚拟 `ctx.t(...)`。
- 真实 VS Code 1.129 Extension Host `npm run test:vscode` 通过，包含 alpha/beta 多项目、未打开不诊断、warning severity 和 locale 修改清理旧诊断。
- 早期一次 `fd "*render*"` 在 Windows fd 中因 glob 写法错误退出；已改为 `fd render`，不影响代码和测试。

## 2026-07-19 TypeScript Server 崩溃诊断

- 已建立真实 Extension Host 红灯：模拟 `<semantic> TypeScript Server Error (6.0.3)` 时，原实现没有 `publishTypeScriptServerErrorDiagnostic`，XML 无法得到专门提示。
- 已实现扩展层错误识别、独立错误 code、第 1 行范围和中英文详细解决方案；普通 `ordinary request failed` 不发布该诊断。
- `npm run test:vscode` 绿色通过，包含正常 VS Code 1.129 Host、TS7 fallback、多项目 render i18n/hover 及崩溃诊断。
- `node --test dist/extension.test.js dist/test/*.contract.test.js` 177/177 通过；一次 `npm run test:contracts` 出现 Node runner 瞬态 174/175，直接重跑同一编译产物后全绿。
- 随后重跑 `npm run test:contracts` 已正式 177/177 通过，确认语言包新增 key、扩展入口和全部契约均无回归。
- Oak CLI 全插件回归此前 401/401 通过；hover 变更后一次并发 runner 401 项中仅既有 `start-shutdown.test.js` IPC 反序列化失败，单独 shutdown 3/3 通过，其余文件运行受 Windows `fd` 路径参数写法影响未作为代码失败归因。

## 2026-07-19 多项目根目录排查

- 新增 root-only 多项目真实 Host fixture：父根 tsconfig 包含 alpha/beta，父根无 Oak CLI，子项目各自安装 Oak CLI；Host 通过，未发现根目录 Project 隔离缺陷。
- 该阶段的旧结论已被后续需求覆盖：XML/WXML 已接入 `ctx.t(...)`，OakComponent `index.ts` 也已接入 `this.t(...)`；三类输入都复用 Oak CLI i18n cache。

## 2026-07-19 3.0.1 / Oak CLI 5.0.4 补丁发布

- Render 解构补全、成员级定义映射和空 binding 候选已完成；插件版本升至 `3.0.1`，Oak CLI 版本升至 `5.0.4`。
- 版本契约、README、能力文档、CHANGELOG、Extension Host 测试和 package lock 已同步。

## 2026-07-19 oak-assistant 发布身份迁移

- 用户要求目录继续保留 `oak-assistant-new`，扩展公开名称改为 `oak-assistant`，发布信息以 `../oak-assistant` 老项目为准，为后续官方 VS Code Marketplace 发布做准备。
- 已确认旧项目最后版本是 `QCQCQC.oak-assistant@2.0.3`，含 `assets/oak_tree.png` 和 GitHub repository；迁移前新项目仍是 `oak-team.oak-wechat-mp-xml@0.0.35`。用户随后明确指定最终 publisher 为 `oak-team`。
- 已完成 `oak-team.oak-assistant@2.0.4` 身份迁移：manifest、lockfile、公开命令/配置、诊断 source、输出通道、语言包、测试常量、README/能力文档和 VSIX 文件名均已统一；磁盘目录仍为 `oak-assistant-new`，内部 Oak CLI/runtime/缓存标识未改。
- 新增 Marketplace 契约并通过 177/177 测试；VS Code 1.129 正常 TypeScript Host 与 TypeScript 7 fallback Host 均以新 ID 激活并通过。
- 首次 VSIX 打包真实暴露 staging 重复执行 `vscode:prepublish`、缺少 `tsconfig.json` 的问题；修复后 `npm run package:vsix` 通过并生成 `oak-assistant-2.0.4.vsix`。
- 解包确认 VSIX 的发布身份为 `oak-team.oak-assistant@2.0.4`，包含 `assets/oak_tree.png`、CHANGELOG 和编译运行时，不包含源码、测试、构建脚本、tsconfig 或 package lock。未执行 Marketplace 发布。
- 使用解包后的 `extension/` 作为 `OAK_MP_XML_EXTENSION_PATH` 再次启动真实 VS Code 1.129；正常 TypeScript Host 与 TypeScript 7 fallback Host 均通过，确认发布物可直接加载。
- 改名前真实 VS Code 1.129 normal/TS7 fallback Host 均通过，确认现有能力基线正常。
- 测试先改为查找 `oak-team.oak-assistant` 后，真实 Host 按预期失败并报告该扩展未加载，红灯证明当前 manifest 仍使用旧 ID。
- 用户进一步指定最终 ID 为 `oak-team.oak-assistant`；publisher 和全部身份契约已按最新要求调整。
- 生产 manifest 已迁移为 `oak-assistant@2.0.4`，并加入老项目图标、repository、marketplace 分类/engine、`oak.config.json` 激活和 staging 后发布脚本。
- 首次发布契约按预期暴露 lockfile 旧包名；同时发现脚本契约对实现方式约束过度，已改为验证同一 staging 脚本的 `--publish` 路径。

## 2026-07-19 Render Props 编译入口收口

- 用户指出各仓库手写 `loadRenderPlugin` 破坏编译边界，backend 无组件却加载 render 插件尤其错误。
- 审计确认 Oak CLI 自身已经默认注入 render plugin；重复代码集中在 OGB、OPB、oak-backend-base 三个 wrapper。
- 已新增真实 Node 子进程红灯：默认调用记录 `pluginCount=1`；修复前传 `--disablePropsInject` 仍是 1 且参数泄漏给 tscBuilder。修复后禁用调用为 0，私有参数在 Oak CLI tooling 层被剥离。
- `--disablePropsInject` 已贯通 commander options、`BuildCommandOptions`、普通 tsc/`--esbuild` noEmit 参数生成和 tooling build 入口；源码与 `lib` 编译产物同步。
- OGB 的 `test:build*` 已改走 `oak-cli build`，OGB/OPB 的 `scripts/build.cjs` 已删除；oak-backend-base build 已改为 `oak-cli build --target tsc --configFile tsconfig.json --disablePropsInject` 并删除 `scripts/build.js`。
- 新项目脚手架不再复制无引用的 `scripts/build.js`；Oak CLI 内部 `tooling/scripts/build.js` 继续作为唯一 tsc 子进程入口。
- Oak CLI `test:plugins` 394/394、smoke、render-types 26/26 通过；render-types 总行覆盖率 96.26%、函数覆盖率 98.39%。
- 真实 VS Code 1.129 normal Host 与 TS7 fallback Host 全部通过；render props hover、编辑刷新、debug 虚拟 TSX 等断言保持通过。
- OGB lib、OPB lib、oak-backend-base build 通过。默认注入后 OGB/OPB frontend 分别暴露 290/145 条已有 render 类型问题；OGB 禁用注入对照只剩 16 条，符合“先暴露旧类型债务、不在本轮修业务代码”的既定目标。

## 2026-07-19 自定义组件属性字面量补全

- 用户报告 TripSlayer `tripResult/list/index.xml` 中输入 `<step-header currentStep="n" />` 时没有提示 `negotiate`。
- 源码审计确认组件属性类型为 `'choose' | 'negotiate' | 'order'`，usingComponents 路径正确；问题属于补全链路能力缺口，不是业务组件缺少静态类型。
- 下一步严格先增加真实 VS Code 1.129 Extension Host 红灯，确认 metadata 与 TypeScript completion 的实际返回，再修改 Oak CLI 生产实现。
- 红灯已真实复现：VS Code 1.129 返回值只有 `oakId, oakPath`，断言 `negotiate` 失败并退出 1。
- 根因是自定义静态属性值没有独立 source mapping，光标落到 `attributeAnchor`；metadata 也没有 TypeChecker 联合值，两个补全来源均无法返回字面量。
- Oak CLI 已改为生成带 typed/fallback overload 的 `OakTemplateStaticValue(Component, key, value)`，只映射字符串内容；合法联合提供候选，数字/布尔转换保留，非法值继续报告原 TS2322。
- 扩展 contracts 173/173 通过；通用 VS Code 1.129 正常 Host 和 TS7 fallback 均通过，输出 `PASS Oak component literal-union prop values complete inside quotes`。
- 已直接对 TripSlayer 指定 `tripResult/list/index.xml` 启动真实 Host：内存输入 `currentStep="n"` 后 `choose/negotiate/order` 全部存在，随后恢复原文，Host 退出码 0。
- completion item replacement range 已由真实 Host 断言只覆盖已输入的 `n`；接受 `negotiate` 不会重写属性名或引号。
- Oak CLI 全插件 390/390、嵌入式 WXML TypeScript 契约 13/13 通过；源码与 `lib` 编译产物一致，TripSlayer 原有 9 个工作区修改保持不变。
- Oak-skills 已补充静态属性字面量补全、mapping 和 TS2322 兼容规则，并通过独立干净 worktree 推送提交 `0403b67`；本机技能仓库原有两处用户修改未触碰。

## 2026-07-19 Render 虚拟 TSX debug 输出

- 用户要求非小程序 render 类型注入像 WXML 虚拟 TSX 一样支持 `.cache` 调试产物，便于直接检查最终送入 tsserver 的代码。
- 复用 `oak-assistant.debug.enabled`，不新增重复开关；计划输出到最近 package 根下的 `node_modules/.cache/oak-render-debug`，保留项目相对目录。
- 每个 render 同时输出虚拟 render TSX、平台合同 TS 和各自的标准 Source Map，否则单独打开 TSX 时无法继续查看其引用的 `OakRenderProps` 实体。
- 当前阶段只新增真实 VS Code 1.129 Extension Host 红灯；确认现有生产插件不会写这些文件后才修改实现。
- 红灯已真实运行：正常 TS Host 的 render hover/注入继续通过，但等待 `oak-render-debug/src/components/renderProbe/web.__oak_render.tsx` 10 秒后超时，Extension Host 退出码 1；缺失能力已由生产插件链路确认。
- 首次修复后真实 Host 已找到虚拟 render、合同和两份 map；仅 Source Map 中 tsserver 的小写 Windows 盘符与 fixture 大写盘符断言不等，已按规范化路径修正测试。
- 最终真实 VS Code 1.129 Host 通过：根项目和 alpha/beta 嵌套项目均写入各自 `oak-render-debug`，父工作区无泄漏；TypeScript 7 fallback 保持不写虚拟 render 产物。
- Oak CLI render+audit：26/26，行覆盖率 96.26%、函数覆盖率 98.39%；debugArtifacts 模块行 95.56%、函数 100%。扩展 contracts：173/173。
- Oak CLI 全插件等价拆分回归：除 Node runner 瞬时故障文件外 387/387，`start-shutdown.test.js` 单独 3/3；总功能子测试 390 个均通过。
- 扩展版本已升至 `0.0.35`；`npm run package:vsix` 已生成 `oak-wechat-mp-xml-0.0.35.vsix`，staging 依赖和 Oak CLI 编译产物加载验证通过。

## 2026-07-19 Render properties 与全项目 any 审计

- 用户指出 `OakComponent({ properties })` 的每个字段都应当进入非小程序 render 的 `props.data`；现有 Oak CLI 只用 properties 精化 data/formData 同名的 `any` 或 optional 字段，并明确排除了 properties-only 字段，确认属于生成器能力缺陷。
- 将先在 oak-assistant-new 真实 VS Code Extension Host fixture 中增加 properties-only 字段的 hover/usage 失败断言，再修改 Oak CLI contract 测试和 TypeScript 实现。
- 修复后新增基于 TypeScript AST/TypeChecker 的全项目 render 审计脚本，扫描 TripSlayer `src/components` 与 `src/pages` 所有标准 render，并将 `any` 分类为生成器丢失或业务源码自身传播。
- TripSlayer 当前已有 9 个用户修改文件，本轮只读审计，不覆盖、回滚或提交这些业务改动。
- 修复前已真实启动 VS Code 1.129 Extension Host：测试在 props hover 断言处失败，hover 仅含 `count/shared/summary/brandOptions/areaOptions` 和 methods，不含 `disableDownload/size/mode`。Extension Host 测试退出码 1，确认现有 tsserver 生产链路确实丢失 properties-only 字段。
- Oak CLI contract 红灯同样成立：新测试在 `__OakRenderData` 缺少 `requiredLabel/optionalFlag/onlyProperty` 处失败，19/20 通过；修复已将精化后的 data/formData 成员与完整 properties 成员并集合并。
- 修复后 Oak CLI render contract 20/20 通过，覆盖率 97.42% lines、96.77% functions；真实 VS Code 1.129 正常 Host 与 TS7 fallback Host 均退出码 0，properties 的 props hover、data completion 和具体成员 hover 全部通过。
- 新增 `tooling/scripts/audit-render-types.js` 和契约测试。首次全量扫描误把 Oak Entity Schema 内部 `$expr?: any` 递归算进 row 字段，已收紧为只审计 render 合同成员本身、容器元素和函数签名，不深入命名外部对象的内部辅助字段。
- TripSlayer 当前扫描结果：76 个标准 render，72 个成功注入，0 个 generator-any，7 个 source-any，10 个 `unknown/{}`，4 个 no-contract。下一步逐项审计 broad/no-contract，确认是否仍有生成器缺口。
- 审计修复完成：properties 全量并入 data；超过 64K 的 row/relation/map/spread 类型压缩成可移植 Entity Schema 或 RowWithActions 交叉新增字段；formData 的 `this.method()` 调用支持沿 shorthand symbol 精化返回类型。
- 审计核心已迁入 `src/vscode/renderTypeScript/audit.ts`，由 `lib` 和 `@xuchangzju/oak-cli/render-types/runtime` 公开导出；tooling JS 仅负责 CLI 参数、TypeScript 版本解析和退出码。
- TripSlayer 最终扫描：76 render、72 injected、4 no-props、0 no-index/no-contract；3 个 source any（2 explicit、1 inferred）、2 个 source `{}`、0 generator any/broad；组件/虚拟合同语义诊断 20 条。
- TripSlayer `npm run build:es` 真实经过 tscBuilder，共报告 21 条源码错误：20 条来自 render/业务合同，另 1 条 TS2742 来自当前未提交的 `enterprise/upsert/index.ts`；业务源码未修改。
- Oak CLI render+audit 统一门禁 25/25，通过率 100%；覆盖率 96.21% lines、98.29% functions。audit 单模块 96.55% lines、100% functions；Oak CLI 全插件 389/389 通过。
- oak-assistant-new contracts 172/172 通过；真实 VS Code 1.129 Host 已验证 5000 字段实体、Row map/spread、properties、method-derived shorthand、props hover/completion/definition/signature/diagnostics，正常 Host 与 TS7 fallback 均通过。
- `npm run package:vsix` 已生成 `oak-wechat-mp-xml-0.0.34.vsix`，实际 VSIX staging 和依赖加载验证通过。

## 2026-07-19 非小程序 Render Props 自动推导设计

- 状态：可行性审计和实施设计已完成，生产实现尚未开始。
- 新增 `docs/render-props-type-inference-design.md`，记录目标、编译链证据、类型合同、两阶段 Program、tscBuilder/Vite/tsserver 接入、render-only props、缓存、错误恢复、测试矩阵、M0-M6 里程碑和验收标准。
- 已核对 Oak CLI `build --target tsc`、oak-domain tscBuilder one-shot/watch、Web/MP Vite diagnostics、oak-frontend-base `OakComponentOption/WebComponentProps`、React runtime data 合并和 oak-assistant-new tsserver 转发入口。
- 已确认不能只修改 tscBuilder：Vite diagnostics 有独立 Program/watch host，多个仓库又直接调用 tscBuilder，最终需要 Oak CLI 公共 analyzer/generator + 通用 compiler hook + 调用方迁移。
- 已确认标准 render 可零声明；`extraFile/upload` 证明平台额外 props 无法只从 index.ts 推导，M0 必须确定 `renderProps` 扩展或稳定 opt-out。
- 既有真实基线：`oak-assistant-new/npm run test:vscode` 正常 TS Host 与 TS7 fallback 通过；`oak-cli/npm run test:vscode:mp-xml` 正常 TS Host 与 TS7 fallback 通过；`oak-general-business/npm run test:build:frontend` 通过。
- 只读原型：`user/login/render.native.tsx` 使用生成合同为 0 诊断；`user/login/web.tsx` 移除 `@ts-nocheck` 后出现 1 个 TS2722 和 2 个 TS2322，暴露手写 number 与 index.ts string 的真实偏差。
- 本轮真实验证：`npm run test:vscode` 启动 VS Code 1.129 Extension Host，正常 TypeScript Host 与 TS7 fallback Host 全部通过并以退出码 0 结束；测试宿主的 mutex、Mermaid API 和 `url.parse` 警告不影响断言。
- 本轮只记录设计，不修改 Oak CLI、oak-domain、oak-frontend-base 或业务 render，不将计划标记为已实现。
- 阻塞项：实现前需要确定 `renderProps` 类型扩展 API；TS7/tsgo 明确不在完整插件支持范围内。
- 下一步：M0 先增加真实 Extension Host 和 tscBuilder 红灯 fixture，再实现 Oak CLI analyzer/generator。

## 2026-07-19 Render Props 自动推导实现启动（M0）

- 状态：实现进行中，当前阶段为红灯基线和公共 API 设计。
- 已重新读取 Oak framework/planning 技能、三份规划文件，并确认 oak-skills 远端抓取成功但本地用户修改阻止 fast-forward 同步；未覆盖 `oak-skills` 用户文件。
- 已核对 Oak CLI 现有 `wechatMpTypeScript` runtime、`componentContext`、`buildDiagnostics` 和 tsserver plugin；现有能力只服务 WXML 虚拟 TSX，不会给真实 `web.tsx`/`render.native.tsx` 注入 props 类型。
- 下一步：先增加 Oak CLI render contract 红灯测试和真实 Extension Host 红灯，再实现 analyzer/CompilerHost overlay。

## 2026-07-19 Render Props 自动推导实现进展（M0 完成，M1-M6 收口中）

- 真实 VS Code 1.129 Extension Host 已再次启动验证：正常 TypeScript Host 中 sibling `OakComponent` 推导出的 render props 可用于补全、悬浮和定义，未知字段产生映射到真实 `web.tsx` 的 TS2339，且不再出现 props 的 TS7006；TypeScript 7 fallback Host 退出码同样为 0。
- Oak CLI 已新增 `src/vscode/renderTypeScript` 的 contract、virtual render、source map、compiler plugin 和 tsserver plugin，并由 `npm run build` 生成 `lib/vscode/renderTypeScript` 公共 JS/声明产物；package exports 暂定为 `render-types/runtime` 及其子模块。
- oak-domain tscBuilder 已加入 Oak 无关 compiler plugin hook，当前覆盖 one-shot、incremental/composite 和 watch host；Oak CLI build/watch、Vite diagnostics、OGB/OPB/frontend-base/backend-base 直接构建脚本已开始接入同一 Oak CLI plugin。
- `oak-frontend-base` 已加入 `renderProps` 平台扩展类型；自动注入仅作用于没有 props 参数类型、且没有 `forwardRef` props 泛型的 render，显式合同继续兼容，`// @oak-render-manual-props` 可主动跳过。
- OGB 初次强制覆盖全部旧手写 props 暴露约 430 个平台额外字段错误，因此采用逐组件删除旧注解的迁移策略；最终验收仍须迁移 login/native、web、web.pc、list 和 render-only props 代表组件。
- 已通过的阶段性验证包括 Oak CLI build、render contract、Vite one-shot、oak-domain compiler hook、OGB frontend build、frontend-base lib build、旧 install staging 和真实 Extension Host。
- 当前缺口：核心模块 95% 覆盖率、source map 正反用例、memo/forwardRef/manual opt-out/renderProps、declaration emit、tscBuilder/Vite watch 变更、VSIX exports 契约、真实业务迁移、全量测试和逐仓库提交。

## 2026-07-19 Render Props 自动推导完整实现与回归

- Oak CLI `renderTypeScript` 已覆盖 standard render filename、解构/可选参数、memo/forwardRef、manual opt-out、平台 `renderProps` fallback、malformed index、declaration emit、host/source map/diagnostic mapping；11/11 contract tests 通过，行覆盖 96.49%、函数 97.01%、分支 85.25%。
- 修复 Vite watch 的三个真实问题：虚拟 SourceFile 缺少 version 导致 BuilderProgram Debug Failure；原地修改 CompilerHost 导致上一轮虚拟代码闭包被复用；watch host module-resolution cache 绕过 virtual `fileExists` 导致 companion TS2307。真实 watch 测试现在通过“绿灯 → TS2339 → 绿灯”。
- tscBuilder compiler hook 已通过 oak-domain 完整 builder 测试 8/8；oak-domain `npm run build` 的 lib/es 均通过。
- OGB 真实迁移：`user/login/web.tsx`、`user/login/render.native.tsx`、`userRelation/list/web.pc.tsx` 删除手写 `WebComponentProps`；`index.ts` 用 `renderProps.native` 声明 native-only `oakFullpath`。自动合同揭露并修复 `loginMode` 手写 number 偏差、可选 OAuth 回调、二维码 size property 和 relation/id 空值处理。`npm run test:build:frontend` 通过。
- OPB 直接 tscBuilder ES noEmit build、oak-backend-base build、oak-frontend-base lib/es build 与 package test 均通过。
- Oak CLI `npm run test:plugins` 全量 372/372 通过，包含新的 Vite one-shot/watch 与 render contract 测试。
- oak-assistant-new 真实 VS Code 1.129 Host 通过 render completion/hover/definition/signature help/TS2339/无 TS7006；TypeScript 7 fallback Host 通过。合同测试 172/172，VSIX 0.0.32 打包通过并包含 render public runtime。
- `extraFile/upload/web.tsx` 已明确 `// @oak-render-manual-props`，说明 antd Upload 的 render-only 字段不来自 index.ts，避免误把兼容手写合同当成自动推导遗漏；OGB frontend build 回归通过。
- 分仓库提交已完成：oak-cli `2629638`、oak-domain `aa0b738`、oak-frontend-base `5a167e16`、oak-general-business `98a049ba1` + `9f15fe50f`、oak-pay-business `b2259e21`、oak-backend-base `f11322b`、oak-assistant-new `7255ff0` + `2ee3e45` + `795442a`。
- 除 oak-backend-base 中任务开始前已存在的 `ARCHITECTURE.md`、`SYNC_ANALYSIS.md`、`SYNC_REAL_CASE.md`，以及 oak-skills 的两份用户修改外，本轮相关工作区均已干净；这些既有文件未删除、未 stash、未提交。

## 2026-07-19 Render Props 测试增强

- 用户要求继续补全测试，让自动注入主动暴露旧手写合同中不准确的类型，而不是降低类型精度迁就旧代码。
- 修复前基线已真实启动 VS Code 1.129 Extension Host：正常 TypeScript Host 与 TS7 fallback Host 全部通过，退出码 0；mutex、Mermaid API 和 `url.parse` 警告仍为已知无关输出。
- 当前阶段为 M7：先增加 properties、formData、methods、实体/列表、runtime data、平台扩展和真实源码定位的正反 fixture，再依据红灯结果修复实现。
- Oak CLI render contract 测试已扩展到 16 个子测试：旧 properties/formData/methods/runtime 类型债务、list 与 web/native/web.pc 平台隔离、包装/展开/计算属性、简写 `renderProps`、无 EMethod 泛型、类型格式化失败回退、source map 和 CompilerHost 防御分支均有正反断言。
- 新增红灯先证明 `renderProps` 对象简写未被读取，再在 Oak CLI `renderContract.ts` 中通过 TypeChecker 对变量引用解析平台成员；修复后简写 data/methods 扩展测试通过。
- `npm run test:render-types` 通过：16/16，行覆盖率 100%、函数覆盖率 97.01%、分支覆盖率 94.21%；命令保留行/函数 95% 门禁，分支已显著提升，剩余主要是不可观测的防御性组合分支。
- `npm run test:plugins` 通过：380/380（TAP 子测试 378，包含并发测试文件展开）；Oak CLI build 和 `lib` 产物同步通过。
- 真实 `oak-assistant-new/npm run test:vscode` 已重新启动 VS Code 1.129 Extension Host：新增 sibling `index.ts` 编辑后 completion 刷新测试通过，正常 Host 与 TS7 fallback 均退出码 0。
- `oak-assistant-new/npm run test:contracts` 通过：172/172；`npm run package:vsix` 通过并生成 `oak-wechat-mp-xml-0.0.32.vsix`，无新增提交文件。
- M7/M8 已完成；提交前只保留 Oak CLI 源码/lib/契约测试和 assistant Host/追踪文档修改，未触碰其他仓库既有用户文件。

## 2026-07-19 版本发布

- 扩展补丁版本从 `0.0.32` 升至 `0.0.33`，同步更新 `package.json`、`package-lock.json`、README 安装示例和能力文档当前版本。
- `npm run package:vsix` 通过，生成 `oak-wechat-mp-xml-0.0.33.vsix`；VSIX 内 `extension/package.json` 的版本确认是 `0.0.33`。
- 版本变更前后真实 VS Code Host 均通过；本次只改变发布版本和文档，不改变运行时代码。

## 2026-07-19 Render Props 类型推导纠偏

- 用户指出两项问题：`oak-frontend-base` 被擅自增加 `renderProps` 公共字段；TripSlayer `hotel/upsert/web.pc.tsx` 中自动合同把 `brandOptions` 等 formData 字段推导成 `any`。
- 已先启动真实 VS Code 1.129 Extension Host，正常 TypeScript Host 与 TS7 fallback 均通过既有 fixture；随后用真实 TripSlayer Program 生成 companion contract，确认当前合同错误为 `__OakRenderData = WechatMiniprogram.Component.DataOption & ... & {}`，没有包含 `hotel/systemId/brandOptions/areaOptions/createMode`。
- TripSlayer `index.ts` 的 `formData` 明确返回上述字段，说明问题在 Oak CLI 使用了宽泛 `optionTypeArguments[7]`，没有使用 formData 函数实际 return 类型；本阶段先保留红灯证据，不修改 TripSlayer 用户文件。

## 2026-07-19 对外 API / lib 对齐审计

- 已确认插件仓库在上一个任务提交后干净；同级 `oak-cli` 仍有源码与 `lib` 的未提交改动，后续审计必须保留并验证这些改动。
- 当前阶段：检查 Oak CLI package exports、TypeScript 源码、`lib` 编译产物、共享 WXML/LESS 检查入口、插件 resolver 和 VSIX fallback。
- 真实 Extension Host 红灯已确认：`wechat-mp/shared/native-components` 旧入口解析到 `tooling/shared` 而非 `lib`。
- Oak CLI build 已生成 `lib/vscode/wechatMpShared`，WXML 相关 71 项测试及公共 API 契约已通过；完整 `test:plugins` 首轮 348/349，唯一失败为新测试使用当前 Node 不支持的断言方法，已修复。
- 共享 LESS/template 内部实现已移除 `@ts-nocheck`，`npm run build` 严格编译通过；公共声明改为具体参数和结果类型，并在 wrapper 与实现之间加入编译期接口校验。
- Oak CLI 完整 `npm run test:plugins` 已 349/349 通过。
- 新增真实 Extension Host 内部 API 隔离断言；修复前因 `wechat-mp/shared/internal/less-classes` 可解析而失败，收口为四个明确共享导出后，正常 TypeScript Host 与 TypeScript 7 fallback Host 均通过。
- 插件 `npm run test:contracts` 已 171/171 通过；嵌套项目虚拟 TSX 调试产物仍写入各自项目的 `node_modules/.cache/oak-mp-debug`。
- `npm run package:vsix` 已通过；解包检查确认 VSIX 内置 Oak CLI manifest 仅公开 runtime lib 与四个 shared lib 入口，内部实现虽作为运行依赖存在于包内，但不可通过 package exports 导入。
- 最终顺序回归：插件契约 171/171、Oak CLI 插件/配置/服务/脚本测试 349/349。并行执行会因 Oak CLI build 清理 `lib` 干扰插件读取，已明确改为顺序验证。

## 2026-07-19 Oak WXML Parser

- 已先用真实 VS Code Extension Host 建立 `<view class=>{{emptyTitle}}</view>` 和重复属性的红灯，修复后正常 Host 与 TypeScript 7 fallback Host 均通过。
- Oak CLI 已实现 TypeScript WXML Parser，并在 `npm run test:wxml-parser` 中以公共 `lib` 入口通过 13 个正反测试；行/函数/分支覆盖率为 100%/100%/96.06%。
- Oak CLI fragment、Vite transform、webpack loader、旧内置扩展和独立插件已全部切换到 Parser AST；属性修改、文本修改、oakPath 注入和源资源改写均保留原有行为。
- Oak CLI 与插件的 package manifest/lock、公共类型和运行源码已移除第三方 XML DOM 依赖；全仓库运行代码搜索无残留依赖。
- Oak CLI 完整插件/配置/服务测试 362/362、旧内置扩展真实 Extension Host、独立插件契约测试 172/172、正常/TypeScript 7 fallback Extension Host 均已通过。
- 独立插件 `npm run package:vsix` 已通过，最终 VSIX 约 5.95 MB；依赖树与源码搜索均确认第三方 XML DOM 包不存在。

## 当前结论

插件已经从 `oak-cli/tooling/vscode/oak-wechat-mp-xml` 拆分为同级独立项目 `oak-assistant-new`。编辑器代码、TypeScript server plugin、语法文件、语言包、测试和 VSIX 打包流程已迁移；Oak CLI 继续提供编译期检查、metadata、虚拟 TSX 和共享分析器。

当前验证结果：

- `npm install`：通过。
- `npm run test:contracts`：170/170 通过，包含原生属性类型/枚举补全、标准及组件专属事件属性回归、config 无 metadata 组件发现、`componentGenerics` default/true/传统 JSON、ES Module 源码风格、生产 `any` 门禁、工作区 peer dependency、公开导出解析和已安装 VSIX tsserver plugin 布局测试。
- `npm run test:vscode`：正常 TypeScript Extension Host 通过，TypeScript 7 fallback Extension Host 通过。
- `npm run package:vsix`：通过，生成约 6.04 MB 的 VSIX；包内只包含 `dist` 编译产物和已编译的 tsserver plugin，不包含 `oak-cli-lib`、TypeScript 源码或完整 Oak CLI。
- 使用 VSIX 安装目录作为 `OAK_MP_XML_EXTENSION_PATH`，并让测试 workspace 通过 `node_modules/@xuchangzju/oak-cli` 解析：再次通过完整 Extension Host 测试。
- `npm run build`：通过，先清理 `dist`，再由生产 `tsconfig.json`（`strict: true`、`noImplicitAny: true`）和独立的 `tsconfig.test.json` 生成扩展、测试和工具的 JavaScript；生产源码 0 个隐式或显式 `any`，源码目录已无维护中的 `.js` 文件。
- `npm ls --omit=dev`：退出码为 0；独立插件 checkout 中显示预期的 `UNMET OPTIONAL DEPENDENCY @xuchangzju/oak-cli`，真实 Extension Host 测试由 workspace dependency 提供该 peer。

VS Code 测试日志中出现的 updater mutex 和内置 Mermaid 扩展 API 警告来自测试宿主本身，所有 Extension Host 均以退出码 `0` 结束，不影响断言结果。

## 能力完成度

### 编辑器基础能力

- [x] XML、HTML、WXML 语言激活和 Oak 模板路径识别。
- [x] WXML TextMate grammar、指令和事件语义 token。
- [x] 微信原生组件标签、属性、枚举值、悬浮和官方文档链接。
- [x] 原生组件属性补全显示声明类型，并为枚举和布尔属性提供值候选；标准 `bindtap`/`catchtap` 与冒号自定义事件均保持函数语义。
- [x] OakComponent 与原生 `Component` 的属性来源区分。
- [x] `usingComponents` 标签补全。
- [x] `componentGenerics` 抽象节点识别；default 组件接入标签/属性补全、TypeScript 悬浮、诊断和定义跳转。
- [x] 标签补全后自动插入闭合标签和内容光标。
- [x] XML/WXML 格式化和最大行宽配置。
- [x] Rainbow Tags，按嵌套深度使用低饱和度颜色。

### WXML 结构和语义诊断

- [x] 开始/闭合标签配对、错配、多余闭合和不完整标签诊断。
- [x] 重复属性只标记第二个属性，并保留首次声明位置提示，不再把整个文档标红。
- [x] `wx:if`、`wx:elif`、`wx:else` 兄弟关系诊断。
- [x] `wx:for`、`wx:for-item`、`wx:for-index` 的默认变量和词法作用域。
- [x] 嵌套循环的 `item`/`index` 定位和同名作用域重复诊断。
- [x] `wx:key` 必填、语法和循环项属性访问检查。
- [x] `<template>`、`<import>`、`<include>`、`<wxs>` 的属性和相对资源检查。
- [x] 注释、CDATA 和 inline WXS 中的类标签文本不会误报。
- [x] 原始 WXML 比较表达式如 `<`、`>` 不会被错误染红或误解析。

### 样式和资源导航

- [x] `class="..."` 静态类名检查。
- [x] LESS 自动读取根目录和 `tsconfig/` 目录下的 paths 配置，解析 `@project` 与 Oak 包别名。
- [x] 同级 `index.less`、相对 import、`node_modules` LESS 和生成选择器解析。
- [x] LESS 类名定义跳转、悬浮详情和匹配类名实线装饰。
- [x] 不匹配类名保留警告和原有诊断样式。
- [x] `src="./..."`、`src="../..."` 的资源定义跳转和缺失目标诊断。
- [x] 模板声明和直接 import/include 的定义跳转。

### Oak TypeScript 智能能力

- [x] Oak CLI metadata 的组件和模板符号读取、缓存、变更刷新。
- [x] 同级 `index.ts` 的 `properties`、`data`、`methods` 提示和定义跳转；`formData` 参与源映射并检查是否提前声明在 data 中。
- [x] 事件属性值按函数语义检查，不再作为普通字符串着色。
- [x] 虚拟 TSX 导入当前实际使用的 Oak/native 组件类型。
- [x] OakComponent props 类型检查和 native component props 类型检查。
- [x] 嵌套 `wx:for` 类型推导、`wx:key` 属性补全和错误诊断。
- [x] Oak 注入的全局 `t`、分页/加载/导航变量和方法声明。
- [x] 虚拟文件到 WXML 的 source map 诊断、悬浮、补全和定义映射。
- [x] TypeScript 6 及以下的 tsserver plugin 注册。
- [x] TypeScript 7/tsgo 警告和 metadata/native fallback。
- [x] build 侧虚拟 TSX diagnostics，并映射回 XML/WXML。
- [x] 原生微信 Component 静态扫描 `triggerEvent`，补全和悬浮自定义事件监听属性。
- [x] 事件处理器值（如 `catch:lintap="sendCaptcha"`）放行到虚拟 TSX 的 hover、定义和补全请求。

### 工程化和可维护性

- [x] 中英文 runtime i18n 与 VS Code manifest i18n。
- [x] debug 模式输出虚拟 TSX、标准 source map 和 `x_oakMappings`。
- [x] Oak CLI peer/workspace dependency resolver，支持当前工作区、同级 checkout 和 `OAK_CLI_ROOT`。
- [x] 独立 VSIX staging 打包，不携带完整 Oak CLI。
- [x] 生产扩展代码、Oak CLI resolver、tsserver plugin 和 VSIX staging 脚本迁移到 TypeScript；VSIX 只执行 `dist` JavaScript。
- [x] 契约测试和 Extension Host harness 也迁移到 TypeScript，由 `dist/test` 编译产物执行。
- [x] 维护源码统一使用 ES Module `import`/`export`，并通过契约测试禁止生产代码回退到 `require()`/`module.exports`。
- [x] 生产函数参数和回调边界显式类型化，`tsc` 生产编译开启 `strict` 与 `noImplicitAny`；测试 mock 通过独立配置隔离。
- [x] 契约测试、Extension Host 测试、TypeScript 7 fallback 测试。
- [x] 独立 Git 仓库初始化和初始提交。
- [x] `docs/capabilities.md` 完整记录当前能力、架构、协议、配置、诊断、测试、边界和新会话维护规则。

## 当前边界

1. TypeScript 7/tsgo 目前不能加载 VS Code TypeScript server plugin。插件会保留 metadata/native fallback，但无法提供完整虚拟 TSX 类型能力。
2. 动态拼接的 class 名称只能在静态可推断部分进行 LESS 检查；运行时生成的任意字符串不会被错误猜测。
3. WXML 表达式会转换为 TypeScript 可分析的虚拟 TSX 子集，微信运行时独有的非 TypeScript 语义仍以 Oak CLI 专用检查为准。
4. 完整语言能力优先使用当前 Oak 工作区安装的 `@xuchangzju/oak-cli`；VSIX 只内置 `wechat-mp/runtime` 和共享 WXML/LESS/native 数据的精简编译快照，不携带完整 Oak CLI。
5. 旧版 oak-cli 中的插件源码暂时保留，用于兼容现有安装命令和构建链；后续编辑器代码的主维护位置是本项目。

## 下一阶段任务

- [ ] 将 VSIX 发布、版本号更新和 release notes 接入自动化流程。
- [ ] 为 Oak CLI runtime 增加版本契约检查，避免插件和编译器使用不兼容的虚拟 TSX 协议。
- [ ] 在不牺牲 source map 可读性的前提下评估扩展 bundling，降低 Extension Host 加载文件数量。
- [ ] 增加跨工作区、多根 workspace、monorepo metadata 路径的 Extension Host 覆盖。
- [ ] 继续补齐微信官方组件属性和文档目录的增量同步测试。
- [ ] 评估 TypeScript 7 官方 plugin API 稳定后的完整启用方案。

## 2026-07-18 虚拟 TSX 框架类型重构

- 已开始核对 Oak CLI 虚拟模板头部与 `oak-frontend-base/es/types/Page.d.ts` 的真实类型来源。
- 已确认当前虚拟 TSX 曾重复手写框架 data/methods，现已改为由 TypeChecker 提取并组合真实的 `OakComponentData` 和 Oak methods 类型。
- Oak CLI 现在通过 tsserver `TypeChecker` 读取已实例化的 `OakComponentOption` 泛型和组件各 section 类型，生成带 source map 的 `SourceContext`。
- 虚拟 TSX 不再生成 `RuntimeContext` 或独立的 `t` 函数声明；模板表达式统一使用 `ctx.<name>`。
- 框架成员从真实的 `this.state`、`this.props` 和 Oak 方法类型中按成员提取；虚拟文件只引用 `oak-frontend-base` 的公开类型索引，避免展开完整递归泛型导致 tsserver 栈溢出。
- 对没有可用 `this` 上下文的 OakComponent，保留按公开 Oak 类型成员索引的轻量回退；原生微信 `Component` 不会误用 Oak 框架上下文。
- Oak CLI 的 WXML TypeScript 契约测试已覆盖 `ctx.t`、Oak 状态、自定义方法、未知变量诊断和 source map 映射，当前 10/10 通过。

## 2026-07-18 componentGenerics/default 支持

- 已确认目标场景为 `oak-general-business/src/components/userEntityGrant/claim/index.xml` 中的抽象节点 `ueg-picker`。
- 本轮采用真实 VS Code Extension Host 测试优先：先复现 default 组件的补全、悬浮和类型分析缺失，再修改实现并回归。
- 实现前已确认 Oak CLI 配置模型和路径重写规则具备 `componentGenerics` 基础，而插件 metadata/store/provider 链路尚未接入。
- 同步本地 `oak-skills` 被该仓库已有未提交修改阻止；已保留修改并继续，不执行 stash/reset。
- 已先新增真实 Extension Host fixture：`componentGenerics['generic-picker'].default` 指向一个仅存在于源码的 OakComponent，测试标签候选、属性候选、悬浮和定义。
- 修复前运行 `npm run test:vscode`，Extension Host 确实加载扩展并在 `tagCompletions.includes('generic-picker')` 处失败，完成红灯基线。
- 第一轮实现后真实 Host 已出现 `generic-picker` 标签候选；属性测试暴露 fixture default 相对路径错误，已修正测试数据后继续验证。
- 便携式正常 TypeScript Host 和 TypeScript 7 fallback Host 均通过；正常 Host 验证 default 组件属性、标签/属性悬浮和定义跳转。
- 真实 `oak-general-business/src/components/userEntityGrant/claim/index.xml` Host 回归通过：`ueg-picker` 使用 `./ubPicker/index.ts` 的 TypeScript props，并可跳转到 default 源文件。
- 契约测试增至 170/170，覆盖 `CreateComponentConfig`、传统 `index.json`、`true` 抽象节点和 default 相对路径。
- Oak CLI build 侧 `xml-props` 同步接入 `componentGenerics`：所有抽象节点进入合法标签作用域，default 组件进入属性检查、metadata 和虚拟 TSX descriptor。
- Oak CLI `npm run build` 通过；`xml-props.test.js` 12/12 通过，包含 default 组件属性诊断和虚拟 TSX 真实 import。
- `oak-wechat-mp-xml-0.0.32.vsix` 已解包到临时扩展目录并作为 `OAK_MP_XML_EXTENSION_PATH` 运行完整正常/fallback Extension Host，两套均通过；VS Code 测试宿主的 mutex/Mermaid API 警告不影响退出码 0。

## 2026-07-19 Render Props 类型推导纠偏完成

- 已回滚 `oak-frontend-base` 未经授权的 `renderProps` 公共类型扩展，frontend 工作区保持干净。
- Oak CLI 已改为从 sibling `index.ts` 的真实 data、formData 每个 return 分支和 methods initializer 读取 TypeChecker 类型，准确生成 entity、isList、data 和 methods 合同。
- 普通 render 的旧显式 props 类型也会在虚拟 TSX 中被自动合同替换；props hover 会完整显示 data/methods。
- TripSlayer `hotel/upsert` 真实合同精确符合目标；`build:es` 注入后暴露 58 个既有业务类型问题，按用户要求保留给后续修复。
- 验证通过：Oak CLI render+audit 25/25（96.21% 行、98.29% 函数）、Oak CLI plugins 389/389、assistant contracts 172/172、真实 VS Code Host 正常/TS7 fallback。

## 2026-07-19 LESS class 悬浮声明预览

- 修复前先启动真实 VS Code 1.129 Extension Host：同名 class 的 definition 已返回两处，但 hover 只列出两条 LESS 文件位置，首个声明块断言失败。
- Oak CLI 公共 `wechat-mp/shared/less-classes` API 的 `LessClassDefinition` 新增可选 `declarations`，由 TypeScript LESS 分析实现按生成 CSS 顺序提取并编译到 `lib`；插件没有新增第二套 LESS parser。
- oak-assistant hover 只展示第一个 definition 的 LESS 声明代码块，不再展示文件路径；definition provider 保持全部目标，Ctrl+点击和多定义跳转行为不变。
- 真实 TripSlayer `tripResult/list/index.less` 验证得到第 48、55 行两处 `.stepHeaderWrap` definition；首处声明为 `position/z-index/display/align-items`，第二处为后代选择器的 `width`。
- 验证通过：Oak CLI LESS 专项 1/1、全插件 396/396、真实 VS Code Host 正常和 TS7 fallback。assistant 全契约 176/177；唯一失败是工作期间出现的无关 `package.json` repository URL 改动与既有发布契约不一致，本轮未回滚该外部修改。

## 2026-07-19 3.0.0 发布准备

- 用户确认正式源码仓库为 `https://github.com/pqcqaq/oak-assistant-new`，旧 marketplace 契约中的 `oak-assistant` 仓库地址已同步纠正。
- 真实 VS Code 1.129 Host 先以 `3.0.0` 断言对 `2.0.4` manifest 形成红灯，再统一更新 manifest、lockfile、README、CHANGELOG 和发布契约。
- `3.0.0` 代表独立插件新版；初始市场 ID 为 `oak-team.oak-assistant`，随后因 Marketplace 全局名称冲突按下方记录调整。
- 发布前验证完成：契约测试 177/177，真实 VS Code 1.129 正常 TypeScript/TS7 fallback Host 均通过；`npm run package:vsix` 生成 `oak-assistant-3.0.0.vsix`。
- 已从 VSIX 读取 staging manifest，确认 `name=oak-assistant`、`publisher=oak-team`、`version=3.0.0`、repository 为 `oak-assistant-new`。当前未配置 `VSCE_PAT`，未执行 Marketplace 发布。

## 2026-07-19 Marketplace 唯一名称调整

- 发布 `oak-team.oak-assistant@3.0.0` 时，Marketplace 返回该扩展名已被旧 `QCQCQC.oak-assistant` 占用；官方不支持跨 publisher 转移，也不会因下架释放名称。
- 按用户要求将唯一 name 改为 `oak-assistant-new`，displayName 改为 `Oak Assistant (oak-team)`，命令/配置命名空间和内部协议保持不变；新 Marketplace ID 为 `oak-team.oak-assistant-new`，打包输出名为 `oak-assistant-new-3.0.0.vsix`。

## 2026-07-19 Render 解构补全与定义映射

- 用户报告普通 render 中 `const { streaming, streamEvents } = props.data` 的 `streaming` Ctrl+点击只跳到 `index.ts` 的 `OakComponent(...)` 调用，输入 `streamEvents` 时没有任何候选；data 和 methods 都需要真实成员级跳转与补全。
- 当前阶段先新增并运行真实 VS Code Extension Host 红灯，不在确认前修改 Oak CLI 实现。
- 已在真实 VS Code 1.129 Extension Host fixture 中加入直接从 `props.data` / `props.methods` 解构的编辑场景，并把定义断言收紧到 `index.ts` 的具体成员名 range。
- 修复前 Host 退出码 1：普通 props hover 与 `data.` completion 均通过，解构位置输入 `streamEv` 能返回 `streamEvents`，但候选集合不包含同类型的其他字段 `streaming`；定义断言因该红灯尚未执行。
- Oak CLI 已为合同 data/methods 成员生成独立 source map，并优先使用 data/properties/methods 对象和 formData return 对象的实际成员声明；TypeChecker 声明作为无法定位语法成员时的回退。
- tsserver render plugin 已补充 object binding completion：从虚拟 render 的 TypeChecker 读取 `props.data`/`props.methods` 成员并合并候选，补全 replacement span 映射回真实 render。
- object binding fallback 同时覆盖已有半截标识符和 `const {  } = props.data` 的空 binding 光标位置。
- 真实 Host 修复回归通过：正常 TypeScript Host 和 TS7 fallback 均退出码 0；`streamEv`/`stopStream` 解构候选、data/formData/methods/properties 四类精确跳转、props hover、缓存刷新和原有 40+ 项能力全部通过。
- Oak CLI `npm run test:render-types` 通过 27/27，renderTypeScript 行覆盖率 96.32%、函数覆盖率 98.47%。
- Oak CLI 全量 `npm run test:plugins` 通过 394/395；唯一失败为并发 runner 下既有 `start-shutdown.test.js` 数据反序列化瞬态，单独运行该文件 3/3 通过。
# 2026-07-20 i18n 收尾继续

- 已恢复 L2 计划并同步 `oak-skills`，规则库为最新。
- 已核对 `oak-assistant-new` 与 `oak-cli` 未提交差异：诊断语言实现位于 Oak CLI，插件只透传 locale，没有复制检查规则。
- 开始审计剩余扩展可见裸英文；最终只运行一轮中文/英文真实 Host。
- 新增常量加载顺序契约并得到预期红灯：中文 locale 下 `image` 仍显示 `WeChat native component`。
- 已将内置组件、属性、WXML 指令/模板/事件和 Oak runtime 来源改为访问时本地化，并为通知、诊断、Markdown 构造器增加禁止裸文案的 AST 契约。
- 已让扩展描述使用 package NLS 占位符；尚未运行最终回归。
- Oak CLI `render-i18n` 专项 8/8 已通过，全部 TS9200–TS9213 消息覆盖中文路径；插件 i18n/Marketplace 定向契约 15/15 已通过。
- 已补充 package NLS 反向使用契约；接下来执行唯一一轮完整 contracts、中文真实 VS Code Host、英文真实 VS Code Host 和 diff 检查。
- 最终 `npm run test:contracts` 通过：180/180。
- 最终 `npm run test:vscode:zh` 通过：真实 VS Code 1.129 Host 验证中文 Render/XML/WXML i18n 诊断、TS7 通知正文与按钮、中文内置组件 hover，并通过 TS7 fallback 子进程。
- 最终 `npm run test:vscode` 通过：真实英文 Host 与 TS7 fallback 均通过。
- Host 输出仅保留 VS Code 测试归档自身的 mutex、内置扩展 proposed API 和 Node `url.parse()` 警告，进程退出码均为 0，与本次功能无关。
# 2026-11-03 多平台转换能力

- 用户要求测试新能力，修复问题，按 `4.0.0 + 0.1.0 = 4.1.0` 发布，并提交推送。
- 首轮仓库检查：`main` 在 `a663601`，与 `origin/main` 一致；工作区有 9 个修改文件和 3 个新文件，均为新增转换能力相关；`git diff --check` 通过，版本当前仍为 `4.0.0`。
- 审查转换实现并补足 Host 验证：19/19 转换合同通过；真实 VS Code 1.129 Host 验证 Explorer 命令注册、QuickPick/确认、目录布局、路径重写、barrel 导出和显式撤销，TS7 fallback 一并通过。
- Host 首次运行暴露测试模块相对路径错误，修正为编译后的 `dist/src/oak` 目标后重跑通过；测试改为在信息提示不选择撤销的条件下先检查生成结果，再显式调用撤销。
- 完整合同测试 252/253 通过；唯一失败是 `test/entity-diagnostics.contract.test.ts` 将相邻 `../TripSlayer` 的实体目录作为集成 fixture，而该项目当前有大量未提交改动，分析得到 TokenAccount、System、Enterprise、TripBooking 的 4 条诊断。未改动相邻用户工作树。
- `npm run build`、多平台转换/发布/i18n 聚焦合同 36/36、VSIX 打包成功；VSIX 为 `oak-assistant-new-4.1.0.vsix`，7.74 MB。
- Marketplace 已成功发布 `oak-team.oak-assistant-new v4.1.0`；剩余为本仓库提交、推送和 tag。
## 2026-12-03：TS7 CLI 路径实现中

- `oak-domain/src/compiler/ts7Builder.ts` 新增 native async Snapshot/Program 编译入口，支持 `--noEmit`、声明/JS emit、诊断聚合和 watch；默认 TS5 入口保持不变。
- `oak-cli` 新增 `src/compiler/ts7.ts`，将 Render props/LESS/SCSS/组件复用/WXML 虚拟文件和 i18n 规则接到 TS7 Snapshot；`build --target tsc --ts7` 已通过临时 fixture 的真实命令测试。
- CLI `--ts7` 已从 build/start 传到 tsc、Vite、Webpack、Desktop 及 watch 入口；Webpack 在 TS7 模式不再启动 ForkTsChecker 的 TS5 子进程。
- 新增 `oak-cli/tooling/scripts/ts7-build.test.js`：通过真实 `oak-cli build` 先验证无错误，再验证 `Styles.missing`/`props.data.absent` 的 TS2339、`--emit-injection-types` 的声明输出、默认 TS7 声明回退和默认 TS5 路径。
- 本轮真实 CLI 回归当前 1/1 通过；Oak CLI build 与 oak-domain tsc 编译通过。
- 真实 VS Code Host 使用的 `typescriptteam.native-preview-1.0.2` 报告 `7.0.2`，按既定最低 TS7.1 策略正确拒绝继续；TS7.1 extension host 仍待隔离构建/启动验证。

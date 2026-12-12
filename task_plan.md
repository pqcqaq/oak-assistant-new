# TypeScript 7.1 编辑器兼容实现

## 2026-12-12 Zed 扩展开发

- [completed] 用真实子进程固定协议测试，实现单 TS7.1 进程的 LSP 转发。
- [completed] 抽取 Native Render 和模板分析供两端复用，接入项目操作命令行入口。
- [completed] 构建 Zed WASM、VSIX 和 Zed 运行时归档，验证归档可独立运行。
- [completed] 验收 Windows Zed 1.32.0 的 WASM 启动、XML grammar、Render/LESS 和 WXML 类型诊断，以及 TS7 Native VS Code 多根 Host。
- [documented] Zed 的项目操作用终端或 Tasks。诊断和语法加载已做真实 Zed Host 验收，补全、悬浮与跳转目前以协议测试为证据。macOS/Linux 和远程发行附件交付待对应平台验证。

## 2026-12-12 Zed 扩展可行性审计

- [completed] 从清单、激活入口、provider 及 TypeScript 服务清点能力与调用。
- [completed] 核对本地 Zed 0.8.0 扩展 ABI、LSP 客户端、TypeScript 配置和 UI 能力。
- [completed] 完成 TS7.1 同进程 LSP/SDK 探针，记录逐项结论、VS Code API 清单与 Host 验收范围。

## 2026-12-04 TS7 差异修复验收

- [completed] provider 取消贯穿、排队取消与在途过期结果丢弃、文档版本校验。
- [completed] 补全 labelDetails/范围/说明，过期详情不修改候选；共享 CLI 声明组件复用接通。
- [completed] 插件 build、契约 254/254、隔离完整多根 Host 与 API Host 通过。
- [completed] 编译链 domain 18/18、CLI 19/19，边界与证据落在 ../oak-cli/docs/ts7-parity-audit-2026-12-04.md；旧条目为历史状态，未提交或发布。

## 2026-12-03 TS7 构建与开发检查

- [in_progress] 为 `oak-cli --ts7` 建立真实命令行回归，覆盖默认路径、注入、声明输出和 watch。
- [in_progress] 接入 oak-domain 原生编译入口、Oak CLI 注入和各开发检查入口。
- [pending] 以隔离 VS Code Host 验证 TS7 编辑器，补齐可支持的差异并记录其余边界。

## 2026-12-04 TS7.0.2 放宽边界审计

- [completed] 恢复插件对原生 TypeScript 7.1+ API 的显式门槛，拒绝基于版本号猜测兼容。
- [completed] 在真实 VS Code Host 中验证本机 TS7.0.2 被拒绝，并确认 Render 注入 API 缺失的既有复现证据。
- [completed] 对照 oak-domain TS5/TS7 编译检查入口，确认尚有自定义检查与路径别名诊断差异，因此整体检查能力尚未与 TS5 完全对齐。
- [incomplete] TS7.0.2 完整能力 Host 回归：版本边界测试已按设计拒绝启动能力链；该版本没有 Snapshot/LSP API，不具备完成等价性测试所需入口。

结论：不放宽最低版本。TS7.1 插件能力已有真实 Host 全链通过记录，但 TS7 编译检查链仍存在可确认差异；因此当前不能宣称 TS7 与 TS5 全面等价。

## 本轮实施决策

- `--ts7` 只改变显式 `build/start` 传递的 TypeScript 检查链；未传参仍调用原有 TS5 `tscBuilder`/ForkTsChecker。
- `oak-domain` 新增 `ts7Builder`，使用 TypeScript 7.1 native async API 的 Snapshot/Program/emit 接口；不把 TS7 AST/Program 类型混入 TS5 插件合同。
- `oak-cli` 新增 TS7 Oak 适配器，复用现有 native Render、组件复用、LESS/SCSS、WXML 和 i18n 共享实现；CLI 输出通过 TS7 产生，声明类型按 `--emit-injection-types` 决定是否改写。
- VS Code 原生编辑器仍由 `oak-assistant-new` 连接单一 TS7 进程；实测机器上的扩展是 TS7.0.2，因此按既定策略拒绝冒充 TS7.1，通过提示要求升级。

## 2026-12-03 TypeScript 7.1 编译插件复核

- [completed] 核对官方 release-7.1 最新提交、10 月 Beta 差异及分发版本。
- [completed] 对照 Oak 编译入口和三个核心注入场景，实测关键扩展点。
- [completed] 记录迁移边界与结论。

## 目标与约束

- 使用当前编辑器 TS7.1 语言服务的单进程 API；异步适配共享 Oak 检查规则。
- TS7.0 仅提示升级；不静默启动 TS5，也不启第二个 TS7 服务。
- 不改变 Oak 项目的 TypeScript/build 版本；oak-domain 编译、emit 和 watch 不属于本次迁移范围。
- 不修改用户 VS Code 配置，不发布或改版本；按用户最新要求提交本次修改。

## 阶段与结果

- [completed] A1：在官方 TS7.1 Beta Host 确认 LSP pipe、canonical/derived snapshot、增量、多项目及资源释放 API。
- [completed] A2：将合同成员格式化/source map、Render JSX scope、XML 生成主体、locale 存储和实体规则提取为共享逻辑，并接入原生异步 checker。
- [completed] A3：接通正式 extension activation、Render/XML/WXML、LESS/SCSS、i18n、entity、组件源码复用和 middleware。
- [completed] A4：运行隔离真实 Host 与打包 VSIX Host，覆盖多根/父目录工作区、未保存更新、定义/补全/诊断、重启、debug 与诊断清理。
- [completed] A5：构建、契约测试、包布局和改动复核；记录旧 TS6 Host 的既有 Server Error 与 TS7 补全 API 限制。

验证摘要：插件契约 234/234；oak-cli Render/i18n 73/73、组件复用 12/12；TS7.1.0-beta 最终 VSIX Host（多根工作区）通过。旧版 VS Code Host 的 TS6.0.3 合成 tsserver 请求仍抛 Server Error，因此不能声称旧 Host 全套回归通过。

本次按用户要求提交 oak-cli 和插件的修改，未发布、未更改版本。详细发现及历史审计见 `findings.md`、`progress.md` 和 `docs/typescript-7.1-compiler-api-audit.md`。

## 2026-10-22 TypeScript 7.1 Compiler API 迁移可行性审计

### 目标

盘点 oak-domain 与 oak-cli 所有 TypeScript 5 compiler API 使用链路，对照 TypeScript 7.1 Beta 新 API，区分有等价入口、需要架构改造、不能直接替代的能力；本次只研究，不修改两个源码仓库。

### 阶段

- [completed] T1：确认 Oak CLI/Domain 的 TS 版本约束和 compiler API 使用文件/类别。
- [completed] T2：检查官方 TypeScript 7.1 API、content mapper、VS Code 扩展接入面及实际 npm beta 导出声明。
- [completed] T3：按 build/check/emit/watch/editor plugin/AST transformation 链路给出迁移矩阵和建议。
- [completed] T4：专项审计 Oak VS Code tsserver 注入，核对 Project/ScriptInfo/LanguageService Proxy、自定义 protocol 与 TS7 content mapper/LSP middleware 的逐项边界。
- [completed] T5：确认 TS7 mapper 支持 canonical/supplemental/SpanMap，但拒绝内置 `.tsx` 输入；补充 Render sidecar 与 XML/WXML mapper 的分阶段 Host 验收方案。

详细交付文档：`docs/typescript-7.1-compiler-api-audit.md`。本轮只提交审计记录，没有修改 oak-cli 或 oak-domain 源码；未宣称 TS7.1 Oak 编译/真实 Host 兼容性已经通过。

### 结论摘要

TypeScript 7.1 Beta 已有新的 compiler API，但不是旧 `typescript` namespace 的 drop-in replacement。绝大部分 AST、Program、diagnostic、emit 和 TypeChecker 高层语义能力有可用入口；Oak `tscBuilder` 的 `CompilerHost`/watch builder 注入、`ts.transform` 变换器和旧 `tsserver` plugin 接口不能直接迁移。7.1 Beta 的 content mapper 与 LSP middleware 是相关替代方向，但需迁移到新 VS Code TypeScript Extension API，且要处理 workspace trust/外部代码运行许可。

## 2026-08-28 已发布 VSIX 的 XML 类型能力回归

### 目标

复现并修复 `3.8.5` 在以 `D:\Develop\Projects\oak` 为工作区打开 TripSlayer `index.xml` 时，类型注入检查与语法智能能力消失的问题；验证必须加载真实安装/打包布局，而不是仅加载源码开发目录。

### 阶段

- [completed] X1：使用已安装 `3.8.5` 和真实 TripSlayer XML 启动 VS Code Host，记录激活、语言、tsserver、hover、completion、diagnostics 状态。
- [completed] X2：增加能稳定复现发布布局问题的 Host/打包契约测试，定位根因。
- [completed] X3：修复扩展激活、打包闭包和 XML-only tsserver 初始化链路，并完成定向契约验证。
- [completed] X4：重新打包 VSIX，以打包目录运行最终真实 Host，核对工作区差异并给出结论。

### 约束

- 不修改 TripSlayer 源码；Host 探针如需编辑必须通过未保存文档并在 finally 中恢复。
- 真实 Host 修复前一次、修复后一次；中间只跑定向测试，避免无止境重复测试。
- 必须同时覆盖从 Oak 父目录打开多项目和发布 VSIX 布局，不能再用源码开发目录通过代替发布包通过。

### 遇到的错误

| 错误 | 尝试次数 | 处理 |
| --- | ---: | --- |
| `oak-framework` 技能目录按 catalog 路径读取失败 | 1 | 该技能本身明确不用于维护 Oak 框架内部；本任务继续按仓库测试规范处理，不重复读取错误路径 |
| 组合解包命令包含递归清理，被终端策略拒绝 | 1 | 未产生文件变更；改用全新的唯一缓存目录直接解包，不再执行清理 |
| 修复后 Host 在真实父工作区的合成 tsserver 协议探针崩溃 | 1 | 扩展已经成功激活；真实文档测试不再用父目录伪造 projectRoot，改为直接验证实际 XML 的补全、hover、诊断和跳转 |
| 修复包激活后 `navMetrics.` 仍只有顶层静态候选 | 1 | 证明存在第二处 tsserver 注入/项目归属问题；继续检查真实请求使用的 projectRoot 和插件加载状态，不降低断言 |
| 第二层整组补丁未找到 `extension.ts` 预期导入行 | 1 | 整组未应用；读取实际导入/导出结构后拆成小补丁应用 |

## 2026-07-26 Oak Assistant 3.7.5 发布

### 目标

发布包含 Render 显式命名类型 alias 保留修复的 `3.7.5`，确保 VSIX 内置当前 `oak-cli/lib` runtime，Marketplace、Git 提交和 tag 一致。

### 阶段

- [completed] B1：完成 Oak CLI 契约、真实 VS Code Host 和真实 general 组件验证，提交并推送 Oak CLI 修复。
- [completed] B2：更新插件补丁版本、README、双语 CHANGELOG 和发布契约。
- [completed] B3：构建并发布 `oak-team.oak-assistant-new@3.7.5`，核对 VSIX 内置 runtime。
- [completed] B4：记录发布结果，提交、创建并推送 `v3.7.5` tag，确认仓库干净。

### 遇到的错误

| 错误 | 尝试次数 | 处理 |
| --- | ---: | --- |
| 发布契约仍固定期望 manifest `3.7.4` | 1 | 同步到 `3.7.5`；其余 214 项已通过，仅重跑 Marketplace 契约 |

## 2026-07-26 Render 显式类型 alias 保留

### 目标

修复 `articleMenu/container` 中 `React.ReactNode | undefined` 被 Render props 合同展开为巨大联合或退化为 `any` 的问题；编辑器 Hover、虚拟合同和 emit 链应保留源码显式命名类型，同时不破坏 formData 多分支合并与可移植声明。

### 阶段

- [completed] A1：读取真实源码/debug 合同并启动 VS Code 1.129 Host，建立修复前红灯。
- [completed] A2：增加 Oak CLI 定向契约与 Host fixture，定位 alias identity 在 union constituent 格式化阶段丢失。
- [completed] A3：保留 data/properties 初始化器的显式命名 TypeNode，验证真实 articleMenu 合同无诊断。
- [completed] A4：运行 Oak CLI 全量插件门禁与最终真实 VS Code Host，审计性能和仓库差异。

### 遇到的错误

| 错误 | 尝试次数 | 处理 |
| --- | ---: | --- |
| 首次批量测试补丁因目标行引号与实际源码不一致而未应用 | 1 | 读取精确片段后拆成小补丁；失败调用未修改文件 |
| 首轮 Host fixture 的 `react` import 在临时项目未解析，字段退化为 `any` | 1 | fixture 改用全局 React namespace，继续覆盖 alias 保留；真实 general 项目仍稳定复现完整联合展开 |
| 全量门禁发现内联泛型函数和 `as const` 被误当作命名类型 | 1 | 排除内联函数/构造 TypeNode 和 const assertion；新用例及两个既有失败契约共同通过 |

## 2026-07-26 Oak Assistant 3.7.4 发布

### 目标

将 npm 小程序组件属性恢复和资源管理器创建命令修复作为补丁版本 `3.7.4` 发布，并保证 CLI、业务包和插件仓库全部提交、推送、干净同步。

### 阶段

- [completed] P1：审计三个仓库差异，确认额外修复为 Explorer 所选资源数组参数兼容。
- [completed] P2：同步 manifest、lockfile、README、双语 CHANGELOG 与发布契约，完整契约 `215/215` 通过。
- [completed] P3：提交并推送 Oak CLI、oak-general-business 与 Oak Assistant 改动。
- [completed] P4：生成 7.69 MB VSIX，发布 Marketplace，并创建、推送 `v3.7.4` 注释 tag。

## 2026-07-26 小程序 npm 组件属性类型恢复

### 目标

修复 Oak Assistant 分析 `oak-general-business/src/components/address/list/index.xml` 时能够识别 `t-cell` 来源、却把 TDesign 小程序组件判定为“没有已声明的属性”的问题；属性 hover、补全和 XML 诊断必须读取真实组件声明，并与 Oak CLI 编译链保持一致。

### 阶段

- [completed] T1：审计真实 XML/config、TDesign 组件声明、metadata 与解析链，并启动真实 VS Code 1.129 Host 建立修复前红灯。
- [completed] T2：在 Oak CLI 公共分析层实现根因修复，补齐 npm/编译产物/多项目正反契约。
- [completed] T3：更新插件内置 Oak CLI runtime 与真实 Host fixture，验证 hover、补全、诊断及缓存刷新。
- [completed] T4：运行最终专项、完整契约与真实 Host，审计相关仓库差异并总结结果。

### 约束

- 开始时只运行一次真实 Host 复现，最终修复后再运行一次；中间只用定向契约。
- 不为 TDesign 硬编码属性表，必须从组件自身可发布声明中恢复，并兼容项目本地/依赖包、多根工作区和缓存失效。
- 插件继续使用 VSIX 内置 Oak CLI runtime，Oak CLI 对外 API 保持 TS 源码与 `lib` 编译产物对齐。

### 遇到的错误

| 错误 | 尝试次数 | 处理 |
| --- | ---: | --- |
| 直接枚举 `oak-frontend-base/src/miniprogram_npm/tdesign/cell` 失败，目录不存在 | 1 | 转为从 package exports、编译产物和依赖解析真实组件来源，不重复假设源码目录存在 |

## 2026-07-25 复用 Render 合同 rootDir 修复

### 目标

复用组件的 Render 类型必须由消费组件当前目录下的虚拟 `index.ts` 和虚拟合同产生；依赖包最终 `src/components/**/index.ts` 只提供展开源码及定义/source map 来源，绝不能作为消费项目 Program 的虚拟 root file，从而避免跨出 `rootDir` 的 TS6059。

### 阶段

- [completed] F1：新增严格 `rootDir` Oak CLI 编译红灯和真实 VS Code 1.129 Host 红灯，复现外部虚拟合同 TS6059。
- [completed] F2：拆分消费组件合同身份与最终源码定义位置，重定位虚拟合同和 import，同时保持字段定义跳转到依赖源码。
- [completed] F3：补齐本地/发布包/多层复用、rootDir、source map、debug、诊断和缓存正反测试，运行 Oak CLI 专项门禁。
- [completed] F4：运行最终真实 VS Code Host 与 TripSlayer 实际编译，确认 TS6059 消失并审计性能/工作区差异。

### 验证结果

- Oak CLI 聚焦复用/rootDir 回归：7/7 通过，覆盖发布包、链接源码、多级复用、平台回退、声明输出和严格 `rootDir`。
- Oak CLI Render 全量门禁在修正一条过时身份断言前为 69/70；修正后受影响的本地多级复用与 rootDir 用例 2/2 通过。报告覆盖率为行 95.21%、函数 98.10%、分支 88.63%。
- 真实 VS Code 1.129 normal 与 TypeScript 7 fallback Host 均通过：Render/XML hover、补全、诊断、定义跳转和 TS6059 缺失均已验证。
- TripSlayer `npm run build:es` 已确认原始 TS6059 消失；剩余 EntityDict/业务兼容错误和一个既有 XML warning 与本修复无关，未改动消费项目。

### 遇到的错误

| 错误 | 尝试次数 | 处理 |
| --- | ---: | --- |
| 首次并行只读审计脚本存在 JavaScript 字符串语法错误 | 1 | 命令均未执行；拆成简单独立调用继续，未修改文件 |

## 2026-07-25 Oak Assistant 3.7.1 发布

### 阶段

- [completed] P1：按 patch 版本从 `3.7.0` 升至 `3.7.1`，同步 manifest、lockfile、README、CHANGELOG 和 Marketplace 版本契约。
- [completed] P2：执行完整插件契约、VSIX 打包和包内 manifest/Oak CLI runtime 核验。
- [completed] P3：提交并推送 Oak CLI 修复、插件 Host 测试和发布元数据，创建并推送 `v3.7.1` 注释 tag。
- [completed] P4：使用已配置凭据发布 Marketplace，并确认目标仓库干净同步。

## 2026-07-25 Oak Assistant 3.7.2 发布

### 阶段

- [completed] P1：审查并更新 README、CHANGELOG 和能力文档，补齐当前组件复用、内置 Oak CLI runtime、Render/LESS/SCSS/i18n、debug 和 TypeScript 版本说明。
- [completed] P2：将全部维护中的 Change Log 版本改为 English/中文双语，并新增 README/版本一致性契约。
- [completed] P3：版本由 `3.7.1` 升至 `3.7.2`，同步 manifest、lockfile、安装示例和 Marketplace 契约。
- [completed] P4：完整契约 `213/213`、VSIX 内容核验和 Marketplace 发布完成；`v3.7.2` tag 已推送。

## 2026-07-25 Oak Assistant 3.7.3 发布

### 阶段

- [completed] P1：在真实 Windows VS Code Profile 复现创建 Oak 组件菜单缺失，并确认 `resourcePath` 分隔符不兼容。
- [completed] P2：修复 Explorer `when` 条件，补齐 Windows/POSIX components/pages 正例与越界目录反例。
- [completed] P3：同步 `3.7.3` manifest、lockfile、README、双语 CHANGELOG 和版本契约，完成构建与 Host 验证。
- [completed] P4：提交并推送发布代码与 `v3.7.3`，发布 Marketplace 并在线确认版本。

## 2026-07-25 统一复用组件虚拟 index.ts

### 目标

将 `import OakComponent from '<component>'; export default OakComponent;` 统一展开为最终被复用组件的 `OakComponent({...})` 虚拟 `index.ts`，由当前组件继续提供 Web、Native、Desktop Render 和小程序 XML/config/style；Web、Native、Desktop、MP、tscBuilder、tsserver 和 XML/WXML 共用同一递归展开规则，并移除 React `#resetRender` 特例。

### 阶段

- [completed] R1：记录架构约束，建立四平台构建、tscBuilder、真实 VS Code/XML 和递归复用的修复前红灯与性能基线。
- [completed] R2：在 Oak CLI TS/lib 公共层实现递归源码展开、模块路径拼接、循环检测、缓存、source map、debug 和发布源码发现。
- [completed] R3：让 Vite/Webpack/Metro/tscBuilder/tsserver 使用统一虚拟 `index.ts`，删除 React `#resetRender` 运行时分支。
- [completed] R4：更新 Oak 业务库发布清单为 `src/components/**/index.ts`，补齐本地/发布包/多层/循环/缺源/多项目/热更新正反测试。
- [completed] R5：完成核心代码 95%+ 覆盖率、性能对比、真实 VS Code Host、Web/Native/Desktop/MP 构建及可用设备验证，审计所有仓库差异；Android 物理设备缺失作为环境阻塞明确记录。

### 约束

- 只复用最终 `index.ts` 逻辑；当前组件自己的 `index.config.ts`、Render、XML、style 和 locales 不继承。
- 多层复用递归到最终直接 `OakComponent({...})`，绝不复制中间 import/export 壳；循环必须产生可定位错误。
- 发布库仅新增 `src/components/**/index.ts`；最终源码的相对模块引用按复用入口模块路径直接 join/normalize，裸模块名不改写。
- 编译器内部以当前 wrapper `index.ts` 身份替换源码，定义/source map 指向最终源 `index.ts`；不向用户源码目录写入替换文件。
- 插件按 Program/project version 和依赖版本缓存；补全、hover、诊断请求不得重复扫描包或组件树。
- 重型真实 Host 和平台构建只在修复前与最终运行；中间使用定向单元/契约测试。

### 遇到的错误

| 错误 | 尝试次数 | 处理 |
| --- | ---: | --- |
| 隔离 worktree 缺少 `@types/vscode`，首次真实 Host 未进入测试链路 | 1 | 改用同版本且依赖完整的主仓库启动 VS Code 1.129 Host |
| PowerShell 中复杂 `rg` 引号和 glob 未按预期解析 | 3 | 改用简单固定模式、`-g` 参数和精确路径，不再重复复杂内联正则 |
| 首次接入后 Render 全量契约超过 180 秒超时 | 1 | 增加直接 OakComponent 零额外 Program 快路径，中间改跑定向测试 |
| 隔离 worktree 仅有 `@types/vscode`、缺少三个运行依赖，无法完整编译 | 1 | 将插件改动迁入依赖完整且已发布 3.6.0 的主仓库后继续，不伪报旧 worktree 构建成功 |
| Android 真机构建在 Gradle 配置阶段找不到 SDK | 1 | 不修改消费项目 SDK 配置；改用真实 Metro bundle 验证 Native 变换链，并在结果中明确 Android 真机环境阻塞 |
| 首轮最终 Host 中复用组件 Render 正常，但 XML 字段 hover 为 `any` | 1 | 读取真实虚拟 TSX 后确认复用上下文已生成；补齐 Host fixture 缺失的 Oak 框架类型，hover 恢复精确类型 |
| XML 精确类型恢复后仍出现 wrapper 静态扫描误报 | 1 | 严格识别复用 wrapper，旧静态符号诊断交给 tsserver，保留结构、资源、样式等独立检查 |
| Host 最终诊断断言只接受数字 `2339` | 1 | 对齐插件既有字符串诊断码 `TS2339`，并增加旧静态误报码消失断言 |
| 收尾只读命令使用当前 PowerShell 未安装的 `tail`，以及让 `fd` 扫描不存在的 `desktop` 目录 | 1 | 不重复失败命令；改用 `bat --line-range` 和现存目录完成审计，未修改任何文件 |
| 收尾时误用不存在的异步 cell id 调用 `wait` | 1 | 该调用立即失败且未启动任务；随后对真实测试 cell 等待并取得完整通过结果 |

## 2026-07-25 Oak Assistant 3.7.0 发布

### 阶段

- [completed] P1：确认组件源码复用属于新增功能，版本按 minor 从 `3.6.0` 升至 `3.7.0`。
- [completed] P2：同步 manifest、lockfile、README、CHANGELOG 和版本契约，执行发布构建与 VSIX 内容核验。
- [completed] P3：提交并推送发布元数据，创建并推送 `v3.7.0` 注释 tag。
- [completed] P4：发布 Marketplace 并确认最终仓库状态。

### 遇到的错误

| 错误 | 尝试次数 | 处理 |
| --- | ---: | --- |
| Windows 下将 `package*.json` 直接传给 `rg` 被解析为非法路径 | 1 | 改用显式 `package.json package-lock.json`，未修改文件 |

## 2026-07-25 Oak Assistant 3.6.0 发布

### 目标

将右键创建 Oak 组件能力作为次版本 `3.6.0` 发布，完成定向发布验证、提交推送、注释 tag 与 Marketplace 发布，并保持仓库干净。

### 阶段

- [completed] P1：更新版本号、CHANGELOG、README 和发布契约。
- [completed] P2：执行构建、定向契约、VSIX 打包及包内容核验。
- [completed] P3：提交并推送 `main`，创建并推送 `v3.6.0` 注释 tag。
- [completed] P4：发布 Marketplace，记录结果并确认仓库干净同步。

## 2026-07-25 右键创建 Oak 组件

### 目标

在 VS Code 资源管理器中，仅当右键目标位于某个 Oak 项目的 `src/components` 或 `src/pages` 子树时显示“创建 Oak 组件”；通过组件相对路径、递归依赖实体、List/Single 和多平台选择生成规范化组件模板，并在多项目/多根工作区中严格归属到右键所在项目。

### 阶段

- [completed] C1：审计现有扩展命令、菜单、真实 Host harness 与 Oak CLI 组件模板/API，建立修复前真实 VS Code Host 红灯。
- [completed] C2：实现目标项目识别、本地与递归 Oak 依赖实体发现、输入/单选/多选交互及路径安全校验。
- [completed] C3：实现 Web PC、小程序、Native、Desktop 的组合模板生成、文件并集合并和规范化 Render 函数名。
- [completed] C4：补齐单项目、多项目、多根、依赖递归、非法路径、取消/冲突和平台组合测试，运行最终真实 Host 与契约回归。

### 约束

- 菜单可见性只允许 `src/components/**` 与 `src/pages/**`；项目根、`src`、`entities`、其他目录和非 Oak 项目都不显示。
- 右键目录作为创建基准；右键文件时使用其所在目录，并且最终目标必须仍在同一 `components/pages` 根内。
- 实体候选首项固定为虚拟组件，随后包含本项目实体以及 `package.json` Oak 业务依赖递归发现的实体；按右键目标项目隔离。
- 平台是可多选 QuickPick；公共 `index.ts` / `index.config.ts` 只生成一次，多个平台的文件集合并且不得静默覆盖已有文件。
- 重型真实 VS Code Host 只在实现前和最终各运行一次，中间使用定向契约测试。

### 遇到的错误

| 错误 | 尝试次数 | 处理 |
| --- | ---: | --- |
| 读取历史规划文件时合并输出被截断 | 1 | 已读取顶部当前状态；在文件顶部追加独立任务阶段，不改写历史内容 |
| 首次同时补丁三个规划文件时误用了 `findings.md` 标题 | 1 | 整组补丁未应用；读取真实标题后按文件分别应用 |
| 首轮跨仓库样例搜索包含不存在的 `test_demo2/src/components` | 1 | 改用现存 TripSlayer、oak-general-business、oak-pay-business、oak-tutorial-todo 样例 |
| PowerShell 环境没有 `head`，Render 名称抽样命令失败 | 1 | 不再调用 `head`；后续使用 `rg` 限定目录/模式和输出上限 |
| `rg` 默认正则不支持负向前瞻 | 1 | 改用明确样例文件验证虚拟组件，不依赖复杂否定正则 |
| 修复前 Host 启动日志出现既有 `Error mutex already exists` | 1 | Extension Host 仍正常启动并到达新增断言；红灯根因明确为创建命令未注册，不对该环境噪音做代码处理 |

## 2026-07-24 复用组件 Render Props 注入

### 目标

让项目组件可以通过 `import OakComponent from '@oak-general-business/components/...'; export default OakComponent;` 复用依赖组件的全部 OakComponent 逻辑，同时让同目录自定义 Render 获得与原组件一致的精确 `WebComponentProps` / Native props 自动注入、补全、hover、定义与编译诊断。

### 阶段

- [completed] R1：建立真实 VS Code Host 红灯，覆盖已发布依赖包只有 `es/lib .d.ts` 的核心失败场景。
- [completed] R2：在 Oak CLI 中解析复用组件默认导入，继承原 Render contract，保持缓存、source map、debug 和 emit 行为稳定。
- [completed] R3：补充 tscBuilder 正反契约，覆盖平台 fallback、别名/重导出、循环、缺失声明、类型定义与 diagnostics。
- [completed] R4：执行最终专项、覆盖率、真实 Host 和消费项目构建，审计性能及工作区差异。

### 约束

- 运行时现有 `#resetRender` 行为不改；本任务只补齐类型/编辑器/编译链路。
- 精确匹配运行时支持的复用入口，不把任意 default export 误判为 Oak 组件。
- 已发布包不包含 `src/components`，必须能从 `es/lib` 声明产物恢复内部 Render props；linked source 仍要支持。
- 重型真实 Host 只在修复前和最终各运行一次，中间使用定向编译器契约。

### 实现方案

- 源码依赖：TypeChecker 跟随名为 `OakComponent` 的 default import，递归查找原组件的 `OakComponent({...})`，继续使用现有 formData/data/properties/methods 精确推导和 source map。
- 发布依赖：当 npm 包只有 `.d.ts` 时，根据本地 Render 平台解析依赖的 `web.pc`、`web`、`render.native`、`render.desktop` 等声明，从 default Render 首参恢复完整 props，并生成 `Parameters<typeof import("公开模块").default>[0]` contract。
- 缓存分层：源码 contract 仍按组件/Program 只分析一次；发布声明按组件与平台缓存，避免平台 fallback 互相污染，也不退化已有多平台性能。
- 声明 emit：不开 `--emit-injection-types` 时保持原行为；开启后复用 Render 的 `.d.ts` 输出稳定公开包模块引用，不输出虚拟文件名或 Windows 绝对路径。

## 2026-07-22 实体 Schema 即时诊断

### 目标

在 Oak Assistant 的 tsserver 插件中检查当前 TypeScript 项目所覆盖的 `src/entities/*.ts`，以可并列的编辑器诊断尽可能复现 `oak-domain/schemaBuilder` 的实体定义规则；先建立真实 VS Code Extension Host 正反 fixture，再实现共享、可缓存、可增量失效的诊断系统，不修改 `oak-domain/schemaBuilder`。

### 阶段

- [completed] E1：盘点插件 tsserver 架构、内置 Oak CLI 入口、项目归属和现有 Host harness；建立最小正反实体 fixture 并运行修复前真实 Host 红灯。
- [completed] E2：设计并实现实体扫描、跨文件继承/关系上下文、规则分层、诊断码和缓存失效。
- [completed] E3：扩展 Host 正反矩阵，覆盖单项目、多项目、多根工作区、未保存编辑、增删改和多个并列错误。
- [completed] E4：运行专项、契约、真实 Host normal/TS7 边界与性能回归，审计与 schemaBuilder 的一致性和明确差异。

### 约束

- 不修改 `oak-domain/schemaBuilder`，也不复制其 1.2 万行生成器；抽取独立诊断语义并用 fixture 对齐行为。
- 正常 TypeScript tsserver plugin 提供完整诊断；TypeScript 7/tsgo 无插件 API 时只保持现有明确降级，不伪造完整语义。
- 诊断必须支持同一文件同时返回多个问题，并尽量落在实体名、属性、Action/Relation、locale/index 等精确节点。
- 只扫描对应 TypeScript configured/inferred project 下的 `src/entities/*.ts`；多项目工作区按最近 tsconfig/package 边界隔离。
- 重型真实 Host 按修复前一次、最终一次执行；中间优先跑轻量契约。

### 遇到的错误

| 错误 | 尝试次数 | 处理 |
| --- | ---: | --- |
| 读取历史规划文件时输出被终端截断 | 1 | 读取文件顶部当前状态并在顶部追加独立阶段，不改写历史内容 |
| 首次 Host 红灯被历史版本断言 `3.2.7 !== 3.2.8` 提前阻断 | 1 | Host 改为读取当前 package manifest 版本，保留发布信息一致性检查但不再硬编码旧版本 |
| manifest 动态版本首次使用 `../../package.json`，从编译后 `dist/test/vscode-host` 少返回一级 | 1 | 修正为 `../../../package.json`，不重复错误路径 |
| 首次生产编译中 `getNameText` 参数未覆盖 TypeScript `QualifiedName` | 1 | 将只读名称提取入口扩大为任意 `ts.Node`，仅在节点存在字符串 `text` 时返回 |
| installed VSIX layout 契约只放置 plugin 入口，新增实体模块和 `../src/i18n` 无法解析 | 1 | tsserver plugin 改为自包含 i18n loader；staging 与 installed-layout 契约复制完整编译 plugin 目录，locale 仍使用扩展根 JSON |
| child plugin `getExternalFiles` 调用缺少 `ProgramUpdateLevel` | 1 | 外层签名接收并原样传递 updateLevel，保持 TypeScript plugin 合同兼容 |
| 120 实体规模 fixture 使用 `Entity0` 等保留前缀，正确产生 120 条 TS9304 | 1 | fixture 改为非保留的 `Model0...`，保留前缀规则不放宽 |
| 最终 Host 的实体唤醒 helper 调用 Render hover，Oak child plugin 对实体文件报 source file 不存在 | 1 | 删除无关 hover 唤醒，只通过打开实体和真实 Problems diagnostics 触发实体链路 |
| configured project 在项目图加载期不应通过 `getExternalFiles` 重复接管实体 | 1 | 仅 inferred project 扫描未导入的兄弟实体；configured project 完全使用 tsconfig 项目图 |
| TypeScript 6 切换新打开文件时先发 documentHighlights，但新 Program 尚未包含该文件 | 1 | 最终 LanguageService 代理先检查当前 Program；仅在这个瞬时窗口返回暂无高亮，后续请求正常委托原生服务 |

## 2026-07-21 Oak Assistant 3.2.7 发布

### 阶段

- [completed] V1：同步 manifest、lockfile、README、capabilities、CHANGELOG 和版本契约到 `3.2.7`。
- [completed] V2：构建并打包 VSIX，核对性能 runtime 与 staging manifest。
- [completed] V3：提交推送、创建并推送 `v3.2.7` tag、发布 Marketplace，并记录发布结果。

### 约束

- 复用刚完成的真实性能 Host、182/182 contracts、正常 Host 与 TS7 fallback，不重复重型测试。
- 只发布 `oak-assistant-new`，不修改或推送 `oak-cli`。

## 2026-07-21 插件性能重构与复测

### 目标

依据同日真实 Host 审计实施可证明的优化，在同一 VS Code、同一复杂 fixture 下对比各能力 P50/P95/total，保持补全、诊断、导航、装饰和多项目隔离功能不变。

### 阶段

- [completed] O1：锁定修改前结构化基线与函数级热点。
- [completed] O2：实现 i18n definition 合并/缓存、metadata-only 补全短路、诊断 in-flight 去重和重复分析清理。
- [completed] O3：补充正反测试，运行一次修改后真实 Host 性能矩阵。
- [completed] O4：生成逐能力性能差异结论并完成全量回归。

### 约束

- 不以取消类型检查、source map、i18n 跳转或装饰能力换取速度。
- 生产环境性能探针继续为低开销 no-op。
- 修改前基线复用 `node_modules/.cache/oak-assistant-performance/latest.json`，不重复启动 Host。

## 2026-07-21 插件真实 Host 性能能力矩阵

### 目标

把 `test:performance` 扩展为可复现的真实 VS Code Extension Host 性能矩阵，输出每项能力的 cold/warm/cache-refresh 耗时、样本数、P50/P95/max/total，并据此形成函数级优化与重构审计，不以 provider 内部直调替代编辑器链路。

### 阶段

- [completed] P1：运行现有真实 Host 基线，盘点已测与未测的插件能力、缓存与命令链路。
- [completed] P2：补齐结构化性能报告、能力覆盖矩阵和缺失的真实 Host 操作采样。
- [completed] P3：运行扩展后的复杂工作区基准，写入结果、优化优先级和重构建议。

### 约束

- 只通过真实 VS Code command/provider、诊断和编辑器切换测量，不伪造内部函数耗时。
- 冷启动与预热缓存结果分开；不把开发机绝对数值当硬 SLA。
- 功能断言必须和每个计时操作绑定，空结果或跨项目泄漏即失败。

### 遇到的错误

| 错误 | 尝试次数 | 处理 |
| --- | ---: | --- |
| PowerShell 环境没有 `head` / `tail` | 1 | 改用 `bat --line-range`，不再重复调用缺失命令 |
| 首次 fixture 补丁的方法源码上下文不匹配 | 1 | 整个补丁未应用；读取精确行后拆成小块应用 |

## 2026-07-21 Oak Assistant 3.2.6 发布

### 阶段

- [completed] V1：同步 manifest、lockfile、README、CHANGELOG 和版本契约到 `3.2.6`。
- [completed] V2：构建并打包 VSIX，核对内置 Oak CLI Less alias / 静态方括号 runtime。
- [completed] V3：提交插件与 Oak CLI 修复，创建发布 tag，并发布 Marketplace。

### 约束

- 复用上一阶段已通过的 60/60 Render 覆盖率与真实 VS Code normal/TS7 Host，不重复重型测试。
- 不修改 `oak-general-business` 业务代码。
- 发布包必须使用当前本地编译后的 Oak CLI runtime，不依赖用户项目版本。

## 2026-07-21 Render LESS import 与静态方括号作用域

### 目标

修复标准 Render 的 CSS Module LESS 分析：带 `@import` 的入口必须保留当前文件本地 selector，并递归纳入有效导入；`Styles['class-name']` 与 `Styles.className` 必须获得完全相同的 JSX 祖先作用域、诊断、补全和定义映射。

### 阶段

- [completed] L1：用 `oak-general-business` 报告样例建立 Oak CLI 契约与真实 VS Code Host 红灯，定位 import 清空和 element access 漏写路径。
- [completed] L2：修复 LESS 编译结果/导入递归处理与静态方括号 receiver 重写，保持 source map、缓存和 debug 产物一致。
- [completed] L3：运行专项契约、业务样例只读诊断与一次最终 normal/TS7 真实 Host 回归，审计 diff 和工作区状态。

### 约束

- 不修改 `oak-general-business` 业务代码来规避诊断。
- 导入语义以 Less 编译后的有效 selector 为准；既要保留入口本地类，也要纳入递归导入产生的类，并保持原始定义位置。
- 仅对静态字符串方括号访问做类型作用域重写；动态索引不伪造 class。
- 重型真实 Host 只在修复前、修复后各执行一次。

### 遇到的错误

| 错误 | 尝试次数 | 处理 |
| --- | ---: | --- |
| 首个跨仓库测试补丁在 Host fixture 的共享 Less 上下文未匹配 | 1 | 整组未应用；改为按仓库、按小段精确补丁，不重复大块补丁 |
| alias 配置首次编译将 TypeScript 内部 `pathsBasePath` 宽联合直接传给 `path.resolve` | 1 | 用 `CompilerOptions & { pathsBasePath?: string }` 明确窄化运行时字段 |
| Oak CLI 规则库对应说明是超长单行，短片段替换无法匹配 | 1 | 整组未应用；改为在明确小节增加独立 bullet，不改写原超长行 |

## 2026-07-21 Oak Assistant 3.2.5 发布

### 阶段

- [completed] V1：更新 manifest、lockfile、README、CHANGELOG 和版本契约到 `3.2.5`。
- [completed] V2：构建、打包 VSIX 并核对内置 Oak CLI 局部 JSX 容器 runtime。
- [completed] V3：提交推送插件，创建并推送 `v3.2.5` tag，发布 Marketplace。

## 2026-07-21 Render LESS 局部 JSX 容器反向作用域

### 目标

让 `BtnPart2.push(<... Styles.btnItem />)` 等先放入局部数组、后通过 `{BtnPart2}` 插入 JSX 的元素，能从所有真实插入点反向获得 LESS selector 作用域；任一插入点不满足 selector 时仍保留诊断。

### 阶段

- [completed] A1：增加真实 VS Code Host 红灯，覆盖数组 `push` 生产、JSX 插入和混合有效/无效插入点。
- [completed] A2：在 Oak CLI 建立同一跟踪函数内的局部 JSX 容器生产/消费上下文，与已有 helper 调用链组合。
- [completed] A3：补齐 Oak CLI 正反契约，只读复核 `oak-pay-business` 4 个诊断，完成最终 normal/TS7 Host 和 diff 审计。

### 约束

- 不修改 `oak-pay-business`。
- 只跟踪同一本地函数内可静态解析的容器标识符和 JSX 插入点，不猜测跨函数可变别名。
- 混合插入点继续生成 union receiver，利用 TypeScript 要求所有分支都存在 class。
- 重型 Host 只在修复前、修复后各执行一次。

### 遇到的错误

| 错误 | 尝试次数 | 处理 |
| --- | ---: | --- |
| `getContextualTargets` 新增 AST 容器判断后未接收 `typescript`，首次编译 TS2304 | 1 | 将 TypeScript API 实例从作用域计算入口显式传入 |

## 2026-07-21 Oak Assistant 3.2.4 发布

### 阶段

- [completed] V1：更新 manifest、lockfile、README、CHANGELOG 和版本契约到 `3.2.4`。
- [completed] V2：构建、打包 VSIX 并核对 staging manifest 与内置 Oak CLI helper scope runtime。
- [completed] V3：提交推送插件，创建并推送 `v3.2.4` tag，发布 Marketplace。

### 遇到的错误

| 错误 | 尝试次数 | 处理 |
| --- | ---: | --- |
| 首个 VSIX `tar -tf | rg` 路径正则未命中已存在的 runtime 文件 | 1 | 改为直接搜索 `oak-cli.*virtualRender`，再用精确 archive path 读取内容 |

## 2026-07-21 Render LESS 辅助组件跨边界作用域

### 目标

让 `--check-style-less` 和 Oak Assistant 的普通 Render CSS Module 检查能跟随本地 React 辅助组件的 JSX 调用点，将调用者的真实 DOM 祖先作用域传递给辅助组件返回的 DOM，同时保留不满足作用域的调用点诊断。

### 阶段

- [completed] H1：审计 `oak-pay-business` 报告样例，建立真实 VS Code Extension Host 红灯，覆盖有效调用、无效调用和混合调用点。
- [completed] H2：在 Oak CLI 建立本地组件返回根与 JSX 调用点的透明 DOM 上下文分析，加入缓存和递归保护。
- [completed] H3：补齐 Oak CLI 正反契约，完成一次最终 normal/TS7 真实 Host 回归、业务样例复核和 diff 审计。

### 约束

- 不修改 `oak-pay-business` 业务代码来规避诊断。
- 辅助组件只在可静态确定的本地 JSX 调用点上透明；外部组件、动态别名和无法证明的调用不猜测。
- 同一辅助组件有任一可达调用点不满足必需 selector 时，对应 class 仍应报错。
- 每个重型真实 Host 测试只在修复前、修复后各运行一次。

### 遇到的错误

| 错误 | 尝试次数 | 处理 |
| --- | ---: | --- |
| 首次规划补丁使用了错误的 `findings.md` / `progress.md` 一级标题，整组未应用 | 1 | 读取真实文件头后用精确标题重新补丁 |
| PowerShell 下 `rg path/*.less` 的 glob 没有由 shell 展开 | 1 | 使用 `fd` 定位确切文件后直接读取 |
| `collectRelevantElements` 的 `while` 变量在 `forEach` 闭包中丢失非空收窄，导致 TS18048 | 1 | 进入闭包前将 `callSites` 保存为局部常量 |
| 首轮专项契约仅 `call-valid` 失败，普通 JSX 子表达式的调用点未登记 | 1 | 新增从任意 AST 子节点查找父 `JsxElement` 的 `getContainingCssElement` |
| 首次完整 Render 覆盖率门禁超过 240 秒，子进程未随 shell 超时退出且内存约 2.4 GB | 1 | 精确终止本次 runner；无 LESS import 直接短路 helper 分析，调用链改为生成时限幅而非事后截断 |

## 2026-07-21 Oak Assistant 3.2.3 发布

### 阶段

- [completed] V1：把补丁版本从 `3.2.2` 更新为 `3.2.3`，同步 manifest、lockfile、README、CHANGELOG 和版本契约。
- [completed] V2：编译并生成 VSIX，核对 staging manifest 和内置 Oak CLI selector runtime。
- [completed] V3：提交推送插件，创建并推送 `v3.2.3` tag，发布 Marketplace。

## 2026-07-21 Render LESS 完整 Selector IR 重构

### 目标

把当前只支持普通后代路径的 `string[][] classPaths` 重构为保留 compound AND、` `、`>`、`+`、`~`、`:is/:where/:not/:global/:local` 的 selector IR；虚拟 TS 使用 interface inheritance、条件 union 和同时成立 intersection，尽可能接近 LESS 编译后 CSS 与 CSS Modules 的真实行为。

### 阶段

- [completed] X1：建立独立真实 VS Code Host selector fixture，覆盖复合、父子、兄弟、条件分支、global/local 和 camelCase 红灯。
- [completed] X2：扩展 Oak CLI 公共 LESS 分析结果，保留 selector compound、combinator、local/global 与正负条件。
- [completed] X3：用 interface inheritance 生成 scope 类型，用 JSX class 状态变体生成 union/intersection receiver 类型。
- [completed] X4：补齐 Oak CLI 正反契约、真实业务样本审计和一次最终 VS Code normal/TS7 Host 回归。

## 2026-07-21 Oak Assistant 3.2.2 发布

### 阶段

- [completed] U1：把补丁版本从 `3.2.1` 更新为 `3.2.2`，同步 manifest、lockfile、README、CHANGELOG 和版本契约。
- [completed] U2：编译并生成 VSIX，核对 staging manifest 和内置 Oak CLI runtime。
- [completed] U3：提交推送插件，创建并推送 `v3.2.2` tag，发布 Marketplace。

## 2026-07-20 Render LESS CSS 向上作用域查找

### 目标

让虚拟 LESS 类型遵守编译后 CSS 后代 selector 的真实可匹配条件：进入深层 class 后继续合并所有已满足 selector 前缀及根 selector 的 class，同时不暴露尚未满足的其他分支。

### 阶段

- [completed] C1：在真实 VS Code Host 中建立 `container2/list/avatar` 内使用根级 `noData` 的 completion/TS2339 红灯。
- [completed] C2：让虚拟 Render scope 类型组合包含当前 selector 路径的全部前缀，覆盖单路径、多父路径和越级反例。
- [completed] C3：运行 Oak CLI 专项与一次最终真实 VS Code normal/TS7 Host，完成 diff 审计。

## 2026-07-20 Oak Assistant 3.2.1 发布

### 阶段

- [completed] R1：把补丁版本从 `3.2.0` 更新为 `3.2.1`，同步 manifest、lockfile、README、CHANGELOG 和版本契约。
- [completed] R2：编译并生成 VSIX，核对 staging manifest 和内置 Oak CLI runtime。
- [completed] R3：提交推送插件，创建并推送 `v3.2.1` tag，发布 Marketplace。

## 2026-07-20 Render LESS import 定义跳转修复

### 目标

让标准 Render 中默认导入 LESS 的标识符和模块路径都跳转到真实 `.less` 文件，不再把 VS Code 导向仅存在于 tsserver 内存的 `__oak_less_module_*.ts`。

### 阶段

- [completed] D1：在真实 VS Code Host 中分别建立 `Styles` 标识符和 import 路径定义跳转红灯，并记录 tsserver 返回的虚拟目标。
- [completed] D2：在 Oak CLI Render tsserver 公共插件中把无 class source-map span 的虚拟 LESS module 定义映射到原始 LESS 文件；scope 接口改为 `OakLessType_<classPath>` 可读命名，并把 LESS 虚拟类型写入 render debug cache。
- [completed] D3：运行 Oak CLI 契约与一次最终真实 VS Code Host normal/TS7 回归并完成 diff 审计；补丁版本发布等待用户明确指令。

### 遇到的错误

| 错误 | 尝试次数 | 处理 |
| --- | ---: | --- |
| debug writer 在 `forEach` 闭包中丢失 `writeFileSync` 判空收窄，TS2722 | 1 | 判空后保存局部函数引用，保持严格类型并继续构建 |

## 2026-07-20 Oak Assistant 3.2.0 发布

### 阶段

- [completed] P1：将 minor 版本从 `3.1.3` 更新为 `3.2.0`，同步 manifest、lockfile、README、CHANGELOG 和版本契约。
- [completed] P2：编译并生成 VSIX，核对 staging manifest 和内置 Oak CLI runtime。
- [completed] P3：提交推送 oak-cli 与 oak-assistant-new，创建并推送 `v3.2.0` tag，发布 Marketplace。

## 2026-07-20 普通 Render CSS Module LESS 导航

### 目标

让普通 `web.tsx`、`web.pc.tsx` 等 Render 文件中的 `Styles.className` 获得同级 `*.module.less` 的 TypeScript 虚拟模块类型；TypeScript 原生负责 class 补全和不存在 class 的诊断，并通过注入 source map 支持 hover 预览和 Ctrl+点击跳转到 LESS 精确位置。嵌套 LESS class 必须遵守选择器作用域：顶层只暴露根 class，子 class 只有在 JSX 祖先已经使用其父 class 的子树内才可见。编辑器默认启用；Oak CLI 编译新增 `--check-style-less` 显式启用同一检查。

### 阶段

- [completed] S1：使用真实 VS Code Host 和 `oak-pay-business` 风格 fixture 建立 TypeScript 模块属性诊断、补全、hover、definition 及嵌套作用域红灯，审计现有 Render virtual overlay 和 LESS AST/source map 边界。
- [completed] S2：在 Oak CLI 实现 `*.module.less` 虚拟 declaration/type injection、编译后选择器路径、JSX 祖先作用域视图、source map 和缓存失效；插件只消费公共 tsserver 能力。
- [completed] S3：新增 `oak-cli build --check-style-less`，把同一注入接入 tscBuilder/Vite 编译诊断；不开启时保持原编译行为。
- [completed] S4：补齐契约与真实 Host 正反回归，运行完整测试和 diff 审计，更新追踪文档。

### 约束

- 不修改 `oak-pay-business` 业务组件来迎合插件。
- 只识别 Render 中默认导入的相对 `*.less` 标识符，避免把普通对象属性访问误判为样式。
- LESS 解析、import、mixin 和源码位置继续由现有共享分析器负责，不复制解析逻辑。
- 嵌套 class 的可见性以 LESS 编译后的有效选择器路径为准，不能依据源码缩进或把所有 class 平铺到顶层。
- `Styles.container2` 只在根 scope 可见；`Styles.list`/`Styles.btns` 只在带 `Styles.container2` 的 JSX 元素子树可见；`Styles.name` 还必须处于带 `Styles.list` 的更深子树，离开父节点后不得泄漏。
- 编辑器默认检查；编译端只在 `--check-style-less` 开启时检查。

### 遇到的错误

| 错误 | 尝试次数 | 处理 |
| --- | ---: | --- |
| LESS module 在 Render 虚拟脚本之后加入 configured project，图更新时 Render 虚拟文件被移出 Program | 2 | 使用非隐藏文件名，并按 contract -> LESS module -> Render 的依赖顺序注册虚拟脚本 |
| 规划文档补丁使用了错误的 `progress.md` 一级标题，整组补丁未应用 | 1 | 读取真实标题后拆分补丁，避免重复使用错误上下文 |
| 临时 selector AST 探针多写了一个右花括号，Node `-e` 语法失败 | 1 | 改用递归 `dump` 函数的短探针，确认 combinator、`:is` 与 `:global` 的真实 AST |
| Windows 大小写不敏感，`README.md` 与 `readme.md` 被当成同一文件，重复补丁的第二个 hunk 失败 | 1 | 保留已经成功应用的首个 hunk，不再对同一路径重复编辑 |
| 完整 Render 覆盖率 56 项中 scope 合同的前缀断言失败 | 1 | `classPaths` 补齐无自身声明但可建立父 scope 的所有 selector 前缀；其余 55 项和 95.64% 总行覆盖率均已通过 |


## 2026-07-20 编辑器可见文案全量 i18n 审计

### 目标

让 oak-assistant 的运行时通知、TS7 兼容提示、诊断、命令、设置、hover 辅助文案和输出标题全部通过现有中英文 locale/NLS 体系提供，中文 VS Code 不再出现扩展自有英文文案，英文环境继续显示英文。

### 阶段

- [completed] L1：在真实中文 VS Code Host 中建立 TS7 提示及其他裸英文文案红灯，并枚举全部用户可见字符串入口。
- [completed] L2：补齐 runtime locale、package NLS 和调用点，移除扩展自有硬编码英文，保持技术日志/TypeScript 原生文案边界。
- [completed] L3：增加 locale key 对齐和裸文案契约，运行中文/英文真实 Host 与完整契约回归，更新文档。

### 约束

- VS Code、TypeScript、Node 和第三方库自身返回的原始技术文本不做错误翻译；扩展包装层标题、提示、诊断和操作按钮必须 i18n。
- 所有语言 key 必须在 `zh_CN`、`en_US` 及 package NLS 变体中保持一致。
- 先真实 Host 复现，最后只运行一次完整真实 Host 回归。

### 遇到的错误

| 错误 | 尝试次数 | 处理 |
| --- | ---: | --- |
| VS Code 测试归档未包含中文语言包，`--locale=zh-cn` 后 `vscode.env.language` 仍为 `en` | 1 | 保留真实 Host，测试入口显式调用扩展 runtime locale 初始化，不伪造 tsserver/诊断结果 |
| 内置补全元数据在 `activate()` 初始化 locale 前固化为英文 | 1 | 用真实加载顺序契约复现，改为读取属性时按当前 locale 解析 |

## 2026-07-20 i18n Hover 可点击定义与链接样式

### 目标

让标准 Render TSX、XML/WXML 和 OakComponent `index.ts` 中可静态解析的 `t(...)`/`this.t(...)` 在 hover 中显示可点击的各语言 JSON 定义链接，Ctrl+点击跳转到对应 JSON 字段，并默认使用与 LESS class 相同的实线下划线。

### 阶段

- [completed] I1：在真实 VS Code Extension Host 中补 Render/XML/WXML hover 链接、definition 和默认装饰红灯。
- [completed] I2：在 Oak CLI i18n cache 中生成带 JSON 精确 span 的结构化 hover/definition 数据，接入 Render 与 WXML tsserver。
- [completed] I3：在 oak-assistant 中渲染 Markdown 文件链接并增加统一 i18n link decoration controller。
- [completed] I4：运行 Oak CLI 专项覆盖、插件契约和一次最终真实 Host 回归，并更新追踪文档。
- [completed] I5：将组件 `index.ts` 的 `this.t(...)` 接入同一缓存、hover、definition、诊断与下划线链路，并用真实 Host 验证。

### 约束

- JSON 字段位置必须通过 TypeScript JSON AST 定位，不使用正则猜测嵌套 key。
- hover、Ctrl+点击和下划线只能对存在定义的静态单值 key 生效；动态联合 key 不伪造链接。
- locale 解析、common/entity/local namespace 和缓存继续由 Oak CLI 统一所有，插件不复制规则。

## 2026-07-20 Emit 性能隔离与 Oak CLI 内置运行时

### 目标

先确认 Render 类型注入继续使用统一合同，不拆分普通注入与 emit 路径；仅优化不改变类型结果的共享缓存，然后让 Oak Assistant 只加载 VSIX 随包携带的固定 Oak CLI runtime，不再读取工作区、全局安装、同级仓库或 `OAK_CLI_ROOT`。

### 阶段

- [completed] R1：确认普通注入与 emit 必须共用统一合同，撤回不符合要求的双合同拆分尝试。
- [completed] R2：仅缓存固定 runtime 根目录校验和 `createRequire`，不改变 Render 类型结果。
- [completed] R3：补 VSIX 内置 runtime 独占加载红灯，移除运行时 Oak CLI 搜索和 peer dependency。
- [completed] R4：调整 VSIX staging、TypeScript server plugin 与文档，真实 Extension Host 在带伪造项目 Oak CLI 的 fixture 中通过。
- [completed] R5：完整回归、版本审计、提交推送并确认所有相关工作区干净。

### 约束

- 普通 Render hover、completion、definition、diagnostics 与 declaration emit 继续使用同一套 Render 合同。
- 性能优化不得改变合同内容或引入额外的类型推导分支。
- 扩展运行时只允许从 `extensionPath/node_modules/@xuchangzju/oak-cli` 加载随包快照；用户项目版本不得参与选择。
- Oak CLI 仍是源码/API 唯一所有者，插件不复制手写实现。

## 目标

让 WXML 虚拟 TSX 直接复用 Oak/TypeScript 框架类型定义，移除手写的框架运行时类型副本，并保留 XML/WXML 原始表达式、变量、函数和组件属性的 source map 能力。

## 2026-07-19 Oak WXML Parser 目标

在 Oak CLI 内实现 TypeScript WXML Parser，替换 CLI 和插件的第三方 XML DOM 依赖。解析器需面向编辑态容错并保留精确 offset，覆盖常见 WXML 语法、正反用例、局部错误恢复和结构诊断，专属测试行/函数/分支覆盖率均不低于 95%。

## 2026-07-19 非小程序 Render Props 自动推导目标

让 `web.tsx`、`web.pc.tsx`、`render.native.tsx` 等标准 Oak render 从同级 `index.ts` 自动获得 `WebComponentProps` 合同，不再重复手写实体、列表状态、data、properties、formData 和 methods 类型。Oak CLI 是唯一的分析与生成实现，tscBuilder、Vite diagnostics 和 oak-assistant-new tsserver plugin 必须消费同一套编译到 `lib` 的公共 API。

## 2026-07-19 自定义组件属性字面量补全目标

让 XML/WXML 自定义组件属性从 OakComponent `properties` 的 TypeChecker 类型获得字符串字面量联合候选，并保留数字/布尔静态值的类型转换与诊断。例如 `currentStep: 'choose' | 'negotiate' | 'order'` 在输入 `currentStep="n"` 时应提示并替换为 `negotiate`，且真实 VS Code Host、Oak CLI 公共 API、编译产物和插件行为保持一致。

## 2026-07-19 Render Props 编译入口收口目标

让 `oak-cli build --target tsc` 默认装配 render props 注入插件，并提供 `--disablePropsInject` 显式禁用。业务包不得再直接调用 tscBuilder 后手写 `loadRenderPlugin`；无前端组件的 backend 包必须通过禁用参数走同一 Oak CLI 编译入口。

## 2026-07-19 oak-assistant 发布身份迁移目标

保持仓库目录为 `oak-assistant-new`，将 VS Code 扩展的公开身份迁移为用户指定的 `oak-team.oak-assistant`；名称、图标、仓库地址、版本延续和市场发布方式参考旧项目 `../oak-assistant`。现有 WXML/render 能力继续保留，扩展命令、配置、输出通道、测试与 VSIX 文件名统一使用 `oak-assistant`，内部 Oak CLI runtime、缓存路径和 TypeScript server package 名保持技术兼容。

## 2026-07-19 Render i18n 编辑器诊断目标

让 Oak CLI 的 render tsserver plugin 对当前打开的标准 render 文件以及 `.xml`/`.wxml` 虚拟 TSX 执行 `t(...)` i18n 静态检查，复用 tscBuilder 的 key、locale namespace 和 placeholder 语义，但按用户要求只依据调用函数名 `t` 判定（WXML 虚拟代码对应 `ctx.t`）。所有诊断为 warning；检查按 tsserver Project 隔离，只读取当前 render/模板依赖的 locale 文件，并用源码版本和 locale 文件签名缓存，oak-assistant-new 只通过 Oak CLI 公共插件能力消费结果。

## 2026-07-19 TypeScript Server 崩溃诊断目标

当 XML/WXML 的 TypeScript 模板请求收到 `<semantic> TypeScript Server Error` 时，在 XML 第 1 行发布独立错误诊断，明确说明可能是类型递归过深，并列出 formData 返回值、data、properties、methods 和递归/交叉类型的显式声明与简化建议；普通请求异常不误报，完整错误仍写入 Oak 输出通道。

## 阶段

- [completed] 梳理 Oak CLI 虚拟 TSX、source map、context 类型生成和 oak-frontend-base 类型入口。
- [completed] 设计并实现基于真实框架类型的虚拟模板头部和上下文注入。
- [completed] 修复表达式、事件处理器、循环变量和组件调用的映射覆盖。
- [completed] 同步 Oak CLI 源码与编译产物，更新插件运行时协议/版本契约。
- [completed] 做静态检查并运行 Oak CLI WXML TypeScript 契约测试。
- [completed] 先用真实 VS Code Extension Host 覆盖 componentGenerics/default 场景，确认当前缺失能力和回归基线。
- [completed] 接入 componentGenerics 声明和 default 实现到 metadata/解析链路，并保留 `true` 抽象节点作用域。
- [completed] 将 generic default 实现组件接入补全、悬浮、定义、诊断和虚拟 TSX 类型分析。
- [completed] 将 componentGenerics.default 同步接入 Oak CLI build metadata、属性检查和虚拟 TSX diagnostics。
- [completed] 完成契约测试、真实 fixture 回归、版本递增、能力文档和最终打包验证。
- [completed] 审计 oak-cli 对外 WXML/LESS/虚拟 TSX API：源码、package exports、lib 编译产物、插件消费入口和 VSIX fallback 必须一致。
- [completed] 修正所有发现的源码/lib/API/插件对齐问题，并用 oak-cli build、插件契约测试和真实 Extension Host 回归验证。
- [completed] 收口共享 package exports，禁止 `wechat-mp/shared/internal/*` 被通配规则意外导入，并用真实 Extension Host 完成红绿测试。
- [completed] 完成最终 VSIX staging 验证、全量回归和 diff 审计；提交动作作为本轮最后一步执行。
- [completed] 盘点旧 XML DOM 调用链，并用真实 VS Code Extension Host 建立未完成属性、重复属性和标签结构错误的红灯基线。
- [completed] 设计并实现 Oak CLI TypeScript WXML lexer/parser、容错 AST、精确问题范围和公共 API。
- [completed] 补齐 parser 正反测试并配置不低于 95% 的行、函数和分支覆盖率门禁。
- [completed] 替换 Oak CLI 编译器 xml-fragment、Vite/webpack transform、旧内置扩展与独立插件 DOM 分析，删除全部第三方 XML DOM 依赖和类型引用。
- [completed] 运行 Oak CLI 全量、插件契约、真实 VS Code Host、VSIX 和依赖审计，更新文档并提交全部修改。
- [in_progress] 先用真实 Extension Host 和虚拟 TSX 契约锁定由组件 tag key 生成的可读组件名。
- [pending] 实现 tag key 到 PascalCase TypeScript 标识符的规范化、冲突处理和编译产物同步。
- [pending] 回归插件、真实工作区、Oak CLI build，递增版本并更新文档/VSIX。

## oak-assistant 发布身份迁移里程碑

- [completed] P1：对比新旧 package manifest、图标、发布脚本和扩展 ID，并用真实 VS Code Host 记录旧身份基线。
- [completed] P2：迁移 marketplace 元数据、外部命令/配置命名空间、测试常量、文案与 package lock，不重命名磁盘目录。
- [completed] P3：运行契约测试和真实 VS Code Host，生成并解包 VSIX，验证 `oak-team.oak-assistant` 安装身份和发布文件完整性。

## Render Props 自动推导里程碑

- [completed] 审计 Oak CLI build、oak-domain tscBuilder、Web/MP Vite diagnostics、oak-assistant-new tsserver plugin 和 Oak runtime data 合并链路。
- [completed] 用 `user/login` 只读原型验证 index.ts 合同能够生成可用 render props，并记录旧手写类型与真实类型的偏差。
- [completed] 记录 `extraFile/upload` 的 render-only props 反例，确认必须提供平台扩展或人工 opt-out。
- [completed] 新增 `docs/render-props-type-inference-design.md`，固化两阶段 Program、公共 API、缓存、测试矩阵、风险和验收标准。
- [completed] M0：先新增真实 VS Code Extension Host 和 tscBuilder 红灯 fixture，确认未注入时的失败基线，并确定 `renderProps`/opt-out 最终 API。
- [completed] M1：在 Oak CLI `src/vscode/renderTypeScript` 实现 checker analyzer、可移植类型 serializer、虚拟 render/source map 和高覆盖率测试（行 96.49%、函数 97.01%、分支 85.25%，剩余为 defensive 分支）。
- [completed] M2：为 tscBuilder 增加 Oak 无关的 compiler hook，接入 one-shot、incremental/composite 和 declaration emit。
- [completed] M3：接入 tscBuilder/Vite watch，修复虚拟 SourceFile version、host 闭包复用和 watch module resolution 缓存，验证按组件变更失效。
- [completed] M4：让 Web/MP Vite diagnostics 的 one-shot/watch 消费同一 Oak CLI Program wrapper。
- [completed] M5：让 oak-assistant-new tsserver plugin 加载 Oak CLI render 公共插件，完成正常 Host、TS7 fallback、signature help 和 VSIX 回归。
- [completed] M6：迁移 login/list/web.pc/native 真实组件，覆盖 forwardRef 正反 fixture，并为 `extraFile/upload` 明确 render-only manual opt-out；全量回归和最终提交已完成。
- [completed] M7：补齐旧手写合同类型债务测试，覆盖 properties、formData、methods、实体/列表、runtime data 和平台扩展，并断言诊断精确映射到真实源码。
- [completed] M8：补齐同一 TypeScript Host 的 index/render 缓存刷新、多平台合同隔离和真实 VS Code Extension Host 回归；更新覆盖率与追踪记录后提交。
- [completed] M9：移除未经授权的 `oak-frontend-base` `renderProps` 公共类型改动，并以真实组件红灯锁定 formData 多 return、data/methods 和 props hover 的正确合同。
- [completed] M10：让 Oak CLI 用 TypeChecker 展平真实 data/formData/methods 成员，生成 `WebComponentProps<EntityDict, Entity, IsList, Data, Methods>`，补齐 TripSlayer/Extension Host/全量构建回归。
- [completed] M11：用真实 VS Code Extension Host 锁定 `properties` 必须完整合并进 render `props.data`，修复 Oak CLI 合同生成并回归 hover/diagnostics。
- [completed] M12：新增可复用的全项目 render 类型审计脚本，扫描 TripSlayer 所有标准 render，按生成器缺陷与组件源码 `any` 分类并输出报告。
- [completed] M13：修复审计暴露的 Oak CLI 类型丢失并补真实回归，运行覆盖率、插件、Extension Host 和 TripSlayer 全量验证后提交。
- [completed] M14：复用现有 debug 开关，将非小程序 render 虚拟 TSX、合同 TS 和 Source Map 写入所属项目的 `node_modules/.cache/oak-render-debug`；先完成真实 Extension Host 红灯，再实现 Oak CLI 公共输出能力和 tsserver 配置转发。

## 自定义组件属性值补全里程碑

- [completed] V1：在真实 VS Code Extension Host 中复现 `currentStep="n"` 没有 `negotiate` 候选，并检查虚拟 TSX/metadata/TypeScript completion 三条链路。
- [completed] V2：在 Oak CLI 内用 TypeChecker 提取属性字面量联合并通过公共编译产物暴露，扩展只消费公共结果。
- [completed] V3：补齐正反契约、真实 Host、嵌套项目和类型诊断回归，更新追踪文档。

## Render Props 编译入口收口里程碑

- [completed] B1：审计全部 `loadRenderPlugin`、项目 build wrapper、Oak CLI build 参数和 tscBuilder 插件入口，并建立默认启用/显式禁用红灯。
- [completed] B2：在 Oak CLI 增加 `--disablePropsInject`，默认注入 render plugin，保证 CLI 参数只在 Oak CLI 层消费。
- [completed] B3：删除 OGB、OPB、backend 的手写 build wrapper，统一 package scripts；backend 使用禁用参数。
- [completed] B4：运行 Oak CLI 契约、真实 VS Code Host、OGB/OPB frontend 构建和 backend 构建回归，审计所有 loader 已清零。

## Render i18n 编辑器诊断里程碑

- [completed] M16.1：在真实 VS Code Extension Host 多项目 fixture 中建立红灯，确认未打开 render 不发布诊断、打开后当前实现仍缺少 `TS9200`。
- [completed] M16.2：审计 oak-domain tscBuilder i18n 规则、Oak CLI render tsserver Project 隔离和现有虚拟文件缓存边界。
- [completed] M16.3：在 Oak CLI 实现只匹配标识符 `t` 的 render i18n checker、精确 warning 和 locale/source 缓存。
- [completed] M16.4：补齐 local/common/entity、placeholder、表达式、ignore、缓存失效及多项目隔离单元测试。
- [completed] M16.5：编译同步 Oak CLI `lib`，运行 render/plugin 契约与真实 VS Code Host 回归，审计工作区改动；全插件命令仅有既有 Node shutdown IPC 瞬态，单测与其余回归均通过。
- [completed] M16.6：将同一 i18n checker 接入 WXML tsserver 虚拟 TSX，覆盖 `.xml`/`.wxml` diagnostics、hover、locale 路径、`ctx.t` 识别、缓存和真实 VS Code 1.129 Host 回归。

## TypeScript Server 崩溃诊断里程碑

- [completed] E1：在真实 VS Code Extension Host 中建立 tsserver 错误诊断红灯，锁定第 1 行、独立 code 和详细解决方案断言。
- [completed] E2：扩展层识别 TypeScript Server Error，发布中英文详细诊断并保留完整错误日志。
- [completed] E3：真实 Host、契约测试和语言包 key 对齐回归通过。

## 遇到的错误

> M13 已完成：Oak CLI 推导合同与全项目审计均已通过；TripSlayer 当前保留 20 个 render 合同诊断，真实 `build:es` 另包含 1 个用户当前源码的 TS2742，均待业务侧后续处理。

| 错误 | 尝试次数 | 处理 |
| --- | ---: | --- |
| 自定义 CompilerHost 的虚拟文件未正确注册，`getSyntacticDiagnostics` 收到不存在 SourceFile | 1 | 记录为验证脚本错误，改用源码/编译产物静态检查，不将其归因于虚拟模板类型逻辑 |
| 完整 Oak 模板 context 交叉类型触发 TypeScript checker 栈溢出 | 1 | 缩小虚拟文件中的框架类型展开面，改为 TypeChecker 解析后输出按成员的扁平类型 |
| 同步 oak-skills 时遇到本地未提交修改 | 1 | 保留本地修改，不做 stash/reset，以当前本地规则继续 |
| 用 `tail`/`sed` 统计规则文件行数失败 | 2 | Windows 环境未安装对应工具，后续直接用 `bat --line-range` 分段读取 |
| 首次更新计划补丁上下文不匹配 | 1 | 缩小补丁范围并按文件现有内容更新 |
| 首次真实 Host 测试命令超时设置过短 | 1 | 改用 300 秒命令超时，让 Extension Host 正常结束 |
| 修复前真实 Host 缺少 `generic-picker` 标签候选 | 1 | 预期失败，证明 componentGenerics 尚未进入组件作用域；下一阶段实现解析 |
| 首次修复后 Host 找不到 default 组件属性 | 1 | fixture 相对路径多写了一级 `..`；修正为从 `src/pages/diagnostics` 指向 `src/components` 的 `../../components/...` |
| 真实 `ueg-picker` 属性补全测试落在换行后、缩进前 | 1 | 该位置没有属性锚点映射，只得到通用候选；改为实际编辑位置（缩进后的属性起始处） |
| 真实文件属性候选未返回后续已存在的 `entity/relationIds` | 1 | TypeScript 会过滤同一 JSX 标签已存在属性；改为候选验证当前 `disabled`，并用 hover 验证其余属性类型 |
| 真实文件候选也过滤了已存在的 `oakPath` | 1 | 删除对已存在属性的额外断言，只验证当前插入点的 `disabled` 候选 |
| Oak CLI 完整 xml-props 测试仍期待旧 `OakTemplateContext` 名称 | 1 | 实际诊断已按前序类型重构显示 `OakTemplateSourceContextCustom`；更新过期测试断言 |
| Oak CLI generic 测试首次插入到 fixture 模板字符串内部 | 1 | 移出字符串，放到完整 usingComponents 测试之后 |
| VSIX 临时解包目录清理被 Windows 安全策略阻止 | 1 | 已先 Resolve-Path 确认目录为固定 `%TEMP%\\codex-oak-mp-vsix-0032-20260718`；不再重复执行递归删除，保留测试临时目录供系统清理 |
| planning skill 完成检查脚本显示 `0/0 phases` | 1 | 现有 task_plan 沿用旧的中文勾选格式，脚本无法识别；人工核对本文件所有阶段均为 completed |
| 移除共享实现 `@ts-nocheck` 后严格编译暴露大量隐式 any | 1 | 为 LESS AST、文件系统、模板选项和分析结果补充显式类型，并让公共 wrapper 通过接口直接校验内部实现 |
| 真实 Host 仍可解析 `wechat-mp/shared/internal/less-classes` | 1 | 先保留红灯证据，再把共享通配导出收口为四个明确 package exports |
| 并行运行 Oak CLI build 与插件契约时插件测试短暂失败 | 1 | Oak CLI 构建会清理并重建 `lib`，不能与消费该目录的插件测试并行；改为顺序运行后 171/171 通过 |
| Oak CLI 全量测试的 Node runner 一次无法反序列化 shutdown 测试 IPC | 1 | 单独复跑 `start-shutdown.test.js` 3/3 通过，再复跑标准全量命令 349/349 通过，确认是瞬时 runner 故障 |
| 首个 render props 红灯 fixture 使用单引号包裹含 `''` 的 TypeScript 源码行，Node 在加载测试前报 SyntaxError | 1 | 改用双引号包裹该 fixture 行，确保红灯落在待实现 API 而不是测试语法 |
| 首轮共享 `analyzeOakComponent` 强制要求完整 `OakComponentOption` 泛型，导致两个既有简化 WXML fixture 退化 | 1 | 共享分析恢复宽容模式，只在 render contract 入口校验完整泛型，保留原有 WXML fallback |
| tscBuilder watch 的 TypeScript callback 参数在类型定义中可选，直接传入 plugin context 触发 `CompilerOptions/rootNames` undefined 诊断 | 1 | 在 callback 内回退到已解析的 `parsedConfig.options/fileNames` 后再准备 plugin environment |
| OGB 首次启用 overlay 直接替换已有手写 props，前端 build 暴露约 430 个旧错误 | 1 | 改为只注入无 props 类型的 render；保留已有手写合同，后续逐组件删除声明迁移 |
| 读取技能时误用了旧的 planning skill 路径 | 1 | 改用当前可用的 `C:\\Users\\pqcmm\\.agents\\skills\\planning-with-files-zh\\SKILL.md` |
| 首次并行读取业务文件的 PowerShell `for` 语法错误 | 1 | 改为 PowerShell `foreach`，不重复错误命令 |
| 临时全项目扫描脚本的正则被 PowerShell here-string 双重转义 | 1 | 放弃正则解析合同，改用 TypeScript AST/TypeChecker 的可复用审计脚本 |
| Windows 环境没有 `head`，三条只读枚举命令失败 | 1 | 后续使用 `rg` 的限制参数或 `bat --line-range`，不再调用 `head` |
| 修复前真实 VS Code Host 的 properties hover 断言失败 | 1 | 预期红灯；hover 确认缺少 `disableDownload/size/mode`，进入 Oak CLI 合同修复阶段 |
| 首次审计把实体 Schema 内部 `$expr?: any` 计入 row 字段 | 1 | 限定 any 检查边界为合同成员、容器元素和函数签名，不递归命名外部对象属性 |
| 新增 portable serializer 后统一覆盖率降到 89.39% | 1 | 增加 64K 真类型、表达式 helper 和审计分支测试；最终统一覆盖率 96.47% lines、98.26% functions |
| 首次大类型 fixture 出现 `this.formatLabel` TS2339 | 1 | 测试框架补 `ThisType<TMethod>` 并传入真实 method 泛型，确保红灯来自被测能力 |
| 真实 Host 的 method-derived 字段仍为 any | 1 | 沿 return shorthand value symbol 追到局部变量 initializer，再读取 methods call signature |
| 修复后 Host hover 长正则因成员顺序不同失败 | 1 | hover 已含全部正确类型；改为逐字段独立断言，不依赖多 return 合并顺序 |
| RowWithActions 合同测试缺少 fake frontend-base 导出 | 1 | 测试桩补齐生产包已公开的 `RowWithActions` 根导出 |
| PowerShell 中用 `|| exit 0` 忽略空搜索结果失败 | 1 | 不再混用该写法，后续直接读取完整 `git status` 或让 `rg` 独立执行 |
| 公共 API 烟测先猜错 compiler environment 导出名并遇到短超时 | 2 | 先枚举 `lib` 实际导出，再用正确的 `createOakRenderCompilerEnvironment` 和 60 秒超时验证 |
| 首次添加 M14 记录和红灯测试时 findings 标题上下文不匹配 | 1 | 读取文件真实标题后拆成更小补丁，不重复原补丁 |
| i18n 链接完成后的 `npm run test:render-types` 在 300 秒内无输出并超时 | 1 | 保留专项 6/6 与真实 Host 结果，拆分合同测试和覆盖率摘要，不原样重跑 |
| Oak CLI 增加 gen-mapping 直接依赖时 npm 被现有 Vite/esbuild peer 冲突阻止 | 1 | 不改动现有依赖版本，按 npm 提示改用 `--legacy-peer-deps` 只更新声明和 lockfile |
| 首次修复后真实 Host 的 Source Map 路径断言受 Windows 盘符大小写影响 | 1 | 四个产物均已写出；测试改为统一斜杠和小写后比较，不改变真实文件路径 |
| 嵌套项目 render debug fixture 没有子项目 tsconfig，index.ts 未进入 inferred Program | 1 | 为 alpha/beta 增加真实 `tsconfig.json`，让 render 与 sibling index 进入同一 TypeScript 项目后再验证 cache 归属 |
| 子项目 render 首次 hover 返回 `(loading...) props: any` | 1 | 改用带 10 秒门限的 hover 轮询，等待 configured project 加载完成后再判断注入和 debug 输出 |
| 子项目注入成功但 debug 未写出，后来创建的 plugin factory 未收到旧实例配置 | 1 | wrapper 创建子插件时从 `PluginCreateInfo.config` 恢复当前设置，同时保留运行期 `onConfigurationChanged` 转发 |
| Oak CLI 标准全插件命令连续触发 Node runner shutdown IPC 反序列化故障 | 3 | 单独 shutdown 3/3，通过排除该文件的其余 387/387；不再重复同一 runner 组合 |
| 当前问题检索时误用未安装的 `head` | 1 | 后续使用 `rg -m`、`bat --line-range` 或直接读取目标文件，不重复该命令 |
| 首次补红灯 fixture 的补丁因引号上下文不匹配 | 1 | 读取精确行后拆成小补丁，不重复原补丁 |
| 第一版 typed helper 将非法静态值诊断从 TS2322 改成 TS2345 | 1 | 增加类型化重载和宽容回退重载，候选来自前者，非法值继续由 JSX 产生 TS2322 |
| 首次修复 Host 后旧 oak-card 空标签测试未匹配新增 currentStep 的整行 | 1 | 同步两处 fixture 替换源字符串后完整 Host 通过 |
| 首次并行读取旧项目发布文件时猜错 `locales/package.nls*.json` 路径 | 1 | package NLS 位于项目根目录；后续先用 `fd` 枚举再读取，不重复错误路径 |
| 首次发布契约仍读到 lockfile 旧包名，且测试误要求脚本字面调用 `package:vsix` | 1 | 用 npm 同步根 lock 元数据；契约改为验证 staging 发布脚本的 `--publish` 路径，避免硬编码版本 VSIX 文件名 |
| 首次 2.0.4 VSIX staging 在临时目录重复执行 `vscode:prepublish` | 1 | 源码树先完成 build；写入 staging manifest 时移除该 hook，契约测试锁定处理方式，真实 `npm run package:vsix` 随后通过 |

## 约束

- 不再复制 `t`、导航、分页、OakComponent runtime context 等框架类型。
- 虚拟类型只允许通过真实项目的 `oak-frontend-base`/Oak 类型入口获得。
- 保留现有插件未提交改动，不回滚其他功能。

## 2026-07-19 LESS class 悬浮声明预览

- [completed] 在真实 VS Code Host 中增加同名 class 两处 definition 的红灯 fixture，确认旧 hover 只显示文件位置。
- [completed] 在 Oak CLI TypeScript LESS 公共分析结果中加入按 ruleset 收集的声明块，并通过 build 生成对应 `lib` 输出。
- [completed] oak-assistant hover 改为只展示第一个 definition 的 LESS 代码块，移除 hover 位置列表。
- [completed] 锁定 definition provider 仍返回全部位置，并验证真实 TripSlayer `.stepHeaderWrap` 第 48、55 行结果。
- [completed] 运行 Oak CLI 专项/全插件测试及真实 VS Code 正常/TS7 fallback Host 回归。

## 2026-07-19 3.0.0 发布准备

- [completed] 在真实 VS Code Host 中以 `3.0.0` manifest 断言确认升级前红灯。
- [completed] 统一 manifest、lockfile、Marketplace 契约、README 和 CHANGELOG 的版本与正式仓库地址。
- [completed] 运行完整契约、真实 Host 和 VSIX staging/打包验证。

## 2026-07-19 Marketplace 唯一名称调整

- [completed] 真实 Host 先锁定 `oak-team.oak-assistant-new` 缺失的红灯。
- [completed] 将 manifest 唯一 name、VSIX 文件名和发布契约切换到 `oak-assistant-new`。

## 2026-07-19 Render 解构补全与定义映射

- [completed] M15.1：在真实 VS Code Host 中复现 render 解构变量缺少候选、定义只落到 `OakComponent(...)` 调用的问题。
- [completed] M15.2：审计 Oak CLI render 虚拟 overlay、合同生成、source map 和 tsserver completion/definition 转发链路。
- [completed] M15.3：修复 data/methods 解构候选与定义映射，优先跳到同级 `index.ts` 的真实成员声明。
- [completed] M15.4：补齐 Oak CLI 契约、真实 Host 和编译产物回归，记录边界并提交。
# 2026-11-03 多平台 TypeScript 转换能力发布

## 目标与约束

- 审计并验证工作区新增的“转换为多平台写法” Explorer 命令；测试发现缺陷则最小化修复。
- 按用户要求版本 `4.0.0` 增加 `0.1.0` 至 `4.1.0`，同步发布说明和锁文件。
- 完成构建、聚焦合同、真实 VS Code Host 与 VSIX 打包验证；提交并推送分支和版本 tag。
- Marketplace 发布为常规发布步骤；执行前确认当前凭据/脚本可用并验证发布目标。

## 阶段

- [completed] M1：审查转换规划/应用/回滚、菜单条件、文案和现有正反测试。
- [completed] M2：完成 19 项转换合同与真实 VS Code Host 验证；修复 Host 测试路径错误并扩大交互验证；发现相邻脏 TripSlayer 项目导致 1 项既有实体兼容合同失败，未触碰该项目。
- [completed] M3：更新至 `4.1.0`；聚焦转换/发布合同 36/36 通过，生成 7.74 MB VSIX。
- [in_progress] M4：按历史格式提交，推送分支与 `v4.1.0`，确认工作区干净。
- [completed] M5：Marketplace 已发布 `oak-team.oak-assistant-new@4.1.0`。

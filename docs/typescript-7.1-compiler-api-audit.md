# TypeScript 7.1 Compiler API 迁移审计

## 2026-10-23 实施更新（优先于后文原始审计）

用户确认最低 TS7.1、单进程、异步化共享规则。已实测 `API.fromLSPConnection` 连接编辑器同一 TS7 进程；canonical snapshot 派生的 overlay 配合 `ensurePrograms: true` 支持覆盖打开的 TSX 而不修改编辑器源码。**不需要独立 sidecar 进程**。下文提到“独立 sidecar”的早期候选不再是实施方案。

- 类型查询入口是 `Project.checker`，不是 `Program.checker`。
- 同步 API 虽有连接声明，7.1 Beta 实际拒绝 socket；本实现只使用 `typescript/async`。
- 原生 provider 与 LSP response middleware 已连接；组件成员合并/source map、XML 生成主体、LESS/SCSS 作用域、locale 查找和实体检查规则共用。语义查询使用原生 SDK，旧 TS5/TS6 路径保留，不并行启动旧语义服务。
- 已通过真实原生 Host 与最终 VSIX 解包布局 Host：XML-only、Render、组件源码复用、复杂 LESS、Native SCSS、i18n、多根/父目录项目隔离、未保存更新、重启和 debug。实体 fixture 的 TS5/TS7 诊断代码/位置/长度/文案逐项相等。
- 最终包 Host（VS Code 1.129 / TS7.1.0-beta）：props 首次 hover 179.2 ms，10 次热请求中位数 2.6 ms、最大 114.7 ms。首次已经经过 XML 初始化，不能误称整个扩展冷启动；这些是测试机样本，不是所有项目的性能保证。
- 范围仍是编辑器。oak-domain 的 build/emit/watch 没有迁移，开发与旧宿主需要的 TS5 依赖没有移除。原生 SDK 缺少旧 completion-details 的完整导入编辑 DTO，尚不能承诺所有 TypeScript 自带功能等价。

### 当前实现链路

```text
VS Code TS7.1 扩展 API
  -> API.fromLSPConnection + typescript/async（连接同一个编辑器语言服务）
  -> NativeTypeScriptSession 串行化请求
  -> 当前编辑器快照 + dirty 文档覆盖层 + ensurePrograms
  -> Oak CLI 原生异步合同 / 虚拟 Render / 虚拟 XML TSX
  -> 同一快照上的 Project.checker、诊断、补全、定义和签名查询
  -> source map 映射回 Render/XML/LESS/SCSS/index.ts
```

- **Render**：读取 index 的 `OakComponentOption` 上下文类型参数，异步查询 `data`、`properties`、`formData` 和 `methods`，生成合同 `.ts` 覆盖文件及 Render 虚拟 TSX；在派生 Snapshot 中做真实 TS 类型检查。i18n、LESS/SCSS 类型和组件源码复用由 VS Code provider 对映射后的结果提供。
- **XML/WXML**：共享旧 XML→TSX 生成主体；通过 TS7 AST 异步识别表达式标识符，再把虚拟 TSX 和组件合同放入同一派生 Snapshot，查询类型/补全/定义并将诊断映射回原模板。这里没有注册 TS7 content mapper。
- **实体**：TS7 checker 先解析跨文件引用并形成声明绑定，实体语义规则由旧、新 checker 共用的 `analyzeEntitySources` 执行。当前真实 fixture 比较逐项验证了 code、range 和 message 一致；这不是对任意 Oak 实体仓库的穷尽证明。
- **共享边界**：Render 成员合并/格式化、JSX 样式作用域、XML 生成主体、组件复用的源文件选择/路径改写、i18n locale 文件缓存，以及实体规则共享。原生 TypeScript 类型查询和 AST handle 解析由 TS7 适配器实现，不伪装成 TS5 checker。

### 已知缺口与未证明范围

| 能力 | 当前状态 / 限制 |
| --- | --- |
| 编辑器内 TS 类型、诊断、hover、completion、definition、signature | 已由最终 VSIX 的 TS7.1 Host 覆盖 Oak Render、模板、实体与源码映射；不等于 TypeScript 所有内建语言服务能力完整等价。 |
| Completion resolve / 自动导入 edits | 原生 completion DTO 没有旧 `getCompletionEntryDetails` 的完整细节和导入编辑信息；目前不保证自动导入、完整补全说明等旧行为。 |
| Render 推导规则的全量等价 | 已覆盖实际 fixture 中的多分支 formData、显式 alias、properties/methods、实体 Schema、部分 data/map/spread 和组件复用；没有对旧合同生成器所有历史分支、复杂实体便携化表达式和每个业务组件建立穷尽式 golden 对照。遇到未覆盖组合，TS7 与旧 TS5 的生成结果仍可能有差异。 |
| i18n 规则语义全量一致 | locale 解析/缓存工具共用；TS7 checker 的 key 类型分析和诊断执行是异步适配实现，不是整个诊断算法与 TS5 完全共用。测试覆盖常见字面量、联合类型、缺失 key、hover、跳转和多项目隔离，但未做全部语法形态的逐条 TS5/TS7 differential 验证。 |
| 实体规则语义 | 核心 `analyzeEntitySources` 共用，已比较实体测试 fixture 的诊断；未对任意实际工作区实体全集做 exhaustive 差分。 |
| 依赖包组件源码复用 | 支持追踪发布包声明到 `src/components/**/index.ts` 并重写依赖 import；若包只发布 `.d.ts`、找不到对应源码，当前不会完整降级为纯声明合同。 |
| 请求取消 / 性能 | 有串行队列、快照复用、版本/代际过期检查和诊断 debounce；没有贯穿 SDK 请求的取消 token。缓存失效目前偏保守，文件变化会使多个打开文档重新分析。已记录的 Host latency 是单机小型 fixture 样本，不足以推出大型工作区的 P95 保证。 |
| TS7.0 / 无原生 API 环境 | 不使用隐藏 TS5 服务；TS7.0.2 或缺少匹配 SDK/middleware API 时提示升级，TS7 原生注入能力不可用。 |
| Oak 构建链 | oak-domain `schemaBuilder`/`tscBuilder`、Oak CLI build/declaration emit/watch 并未迁到 TS7；本次仅接入编辑器分析。TS5.9.3 仍作为插件开发/旧编辑器兼容运行时依赖保留。 |

因此，当前结论是“已完成有真实 Host 验证的 TS7.1 编辑器适配”，不是“所有 TS5 语言服务和 Oak 编译链能力已逐项完全等价”。后续若要求清除上表缺口，应针对具体项目/语法增加旧、新路径 differential fixtures，再按使用价值补齐实现。

主要入口：`src/providers/typescript-native.ts`、`src/support/native-typescript-session.ts`、Oak CLI `nativeContract.ts` / `nativeRender.ts` / `nativeI18n.ts` / `nativeVirtualTsx.ts` / `componentReuse/native.ts`。测试入口为 `test/run-ts7-tests.ts`，`OAK_TS7_API_PROBE=1` 为原生 API/规则对照；默认执行正式插件 Host，`OAK_TS7_MULTI_ROOT=1` 验证多根工作区。

## 原始审计结论（2026-10-22；实施状态以本文件顶部 2026-10-23 更新为准）

TypeScript release-7.1 不能作为 Oak 当前 TypeScript 5.9.3 的直接替换版本。它提供了足够覆盖 AST、Program、类型检查、诊断、模块解析、emit 和增量快照的全新 API，但 API 形态已经改变：

- 根 typescript namespace 不再是 TS5 compiler API 的完整兼容入口；能力分布在 typescript/sync、typescript/async、typescript/fs、typescript/ast/* 和 typescript/vscode。
- Project.checker、Program.getSourceFile()、Program.getSemanticDiagnostics() 等高层语义可迁移，但对象是远程/快照对象，调用会经过 API client，必须重新设计缓存和批处理。
- TS7.1 有文件系统回调、Request FileSystem 和 Snapshot overlay，但没有 TS5 那种可以任意覆写 CompilerHost 的同形入口。Oak 当前 Render、组件复用和小程序虚拟文件链不能只替换 import。
- TS7.1 没有在公开 API 中提供 TS5 ts.transform(sourceFile, transformers)、TransformerFactory、TransformationContext 的同形管线。AST factory/visitor/printer 可以重建部分逻辑，但声明注入和路径改写需要新的适配层。
- TS7.1 没有 createWatchCompilerHost、createWatchProgram 和 afterProgramCreate 的同形回调契约。BuildOrchestrator 能承担构建入口，但 Oak 的 watch、增量缓存、诊断映射和 emit 重写必须自行编排。
- TS7.1 的 VS Code 接入是 typescript/vscode 的 content mapper、LSP middleware 和 API connection，不是旧 tsserver plugin 的兼容版本。Oak 当前 ts.server.Project、LanguageService proxy 和自定义请求处理器需要重构。

因此建议：**生产链继续使用 5.9.3；以 TS7 adapter 做隔离原型；先迁移可独立验证的 AST/Checker 和 Snapshot 能力，最后再决定是否迁移 tscBuilder 和编辑器链。**

## 审计范围与证据

| 项目 | 版本/提交 |
| --- | --- |
| oak-cli | 5.0.7，f4fe54f427b8acc66b4badeb1d752906eb5a71de |
| oak-domain | 6.1.1，2906735bce2a2bd3a80e0e426e37128d264428ab |
| Oak 当前 TypeScript | 5.9.3（两个 package.json 均固定） |
| TypeScript 目标 | release-7.1，3e9236361fa97a9e6c685f4833ac457ae2d8c50a |
| TypeScript checkout | C:/Users/pqcmm/AppData/Local/Temp/typescript-release-7.1-oak-api-audit-20261022-http1 |

本报告依据以下内容交叉核对：

1. oak-cli/src、oak-domain/src 的生产 TypeScript 源码静态扫描。
2. TypeScript 7.1 分支 packages/typescript/src/api、src/ast、src/vscode 的公开导出和实现。
3. 已有 Oak 真实编译、Render、WXML、组件复用和 VS Code Host 测试记录。

静态扫描将 ts 和 typescript 两个 namespace 别名归一化，并将 AST 对象实例方法、TypeChecker 方法和普通 JavaScript 方法分开统计。之前的全量清单统计为：

| 仓库 | 使用文件 | Compiler API 调用 | 去重后的调用名 |
| --- | ---: | ---: | ---: |
| oak-cli | 23 | 240 | 75 |
| oak-domain | 16 | 746 | 103 |
| 合计 | 39 | 986 | 134 |

ts.factory.* 另计 91 次、24 个方法名；它们属于 AST 生成子集，不应与顶层 namespace 名称重复计算。

## Oak 的实际调用链

### oak-cli

| 链路 | 主要文件 | 当前作用 | TS API 边界 |
| --- | --- | --- | --- |
| 命令迁移和模板修改 | src/commands/add.ts、migrateContext.ts、migrateTsConfig.ts、src/shared/template.ts | 解析源码、读取 tsconfig、遍历/修改 import、打印代码 | AST parser、guard、factory、printer、config parser |
| 服务端代码生成 | src/server/server-build.ts | 生成 server entry、更新变量/import、打印产物 | factory、SourceFile、printer、config parser |
| Render 类型注入 | src/vscode/renderTypeScript/* | 创建 base/overlay Program，生成合同、诊断、声明、路径映射 | CompilerHost、Program、Checker、emit、LanguageService |
| 组件源码复用 | src/vscode/componentReuse/* | 覆盖虚拟 index.ts、建立派生 Program、保持 rootDir 和 source map | CompilerHost、Program、Checker、module resolution |
| 小程序 WXML/虚拟 TSX | src/vscode/wechatMpTypeScript/* | 生成虚拟 TSX，注入组件/运行时类型，映射诊断和定义 | SourceFile、Program、Checker、LanguageService、Host |
| 小程序组件声明分析 | src/vscode/wechatMpShared/internal/component-properties.ts | 解析 Component/OakComponent/class props 和事件 | AST parser、guards、visitor、factory |
| 编辑器 tsserver 插件 | renderTypeScript/tsserverPlugin.ts、wechatMpTypeScript/tsserverPlugin.ts | 代理 completion/hover/definition/diagnostics，加入虚拟文件 | ts.server.Project、LanguageService proxy |

### oak-domain

| 链路 | 主要文件 | 当前作用 | TS API 边界 |
| --- | --- | --- | --- |
| schemaBuilder | src/compiler/schemaBuilder.ts | 从实体源码做类型解析、关系/动作检查、生成 schema | Program、TypeChecker、CompilerHost、module resolution、factory、printer |
| tscBuilder | src/compiler/tscBuilder.ts | 普通/增量/watch 编译，诊断、emit、路径别名重写 | CompilerHost、Program、builder program、watch host、emit |
| customChecks | src/compiler/customChecks/* | async context、i18n、JSX、忽略注释等自定义诊断 | AST visitor、SourceFile、Checker、module resolution |
| 依赖/源码生成 | dependencyBuilder.ts、entitySource.ts、entityDescEnum.ts、localeBuilder.ts、routerBuilder.ts | 解析依赖、合并实体声明、生成 TS 源文件和路由 | AST parser、guards、factory、printer、Program |
| 配置/依赖分析 | utils/dependency-analyzer.ts | 创建 Program，扫描 import/export 和依赖关系 | config parser、Program、CompilerHost、module resolution |

### 关键调用位置

这些是迁移时必须先处理的高风险调用，不是泛泛的 API 名称：

| 文件 | 位置/调用 | 迁移关注点 |
| --- | --- | --- |
| `oak-domain/src/compiler/tscBuilder.ts` | `createCompilerHost`、`createIncrementalCompilerHost`、`createIncrementalProgram`、`createSemanticDiagnosticsBuilderProgram`、`createEmitAndSemanticDiagnosticsBuilderProgram` | 自定义写文件、alias rewrite、增量 builder 和 watch callback 不能由 TS7 import 替代 |
| `oak-domain/src/compiler/tscBuilder.ts` | `createWatchCompilerHost`、`createWatchProgram`、`getOutputFileNames`、`getPreEmitDiagnostics` | 分别对应 watch 编排、输出文件映射和诊断组合三个重构点 |
| `oak-domain/src/compiler/schemaBuilder.ts` | 多处 `program.getTypeChecker()`、`createCompilerHost()`、`resolveModuleName()` | Checker 查询可迁；CompilerHost 和 resolver 必须进入 Snapshot/adapter |
| `oak-cli/src/vscode/renderTypeScript/compilerPlugin.ts` | 覆写 `fileExists`、`readFile`、`getSourceFile`、`getSourceFileByPath`、`writeFile`，再创建 overlay Program | TS7 应改成 filesystem layer + Snapshot，不能复刻 host monkey patch |
| `oak-cli/src/vscode/componentReuse/compilerPlugin.ts` | 派生 Program、root file 注入、模块解析和 source map | 需要单 Snapshot 多项目/多组件缓存，防止 Node/Type 跨 Snapshot |
| `oak-cli/src/vscode/wechatMpTypeScript/buildDiagnostics.ts` | 覆写 host 并对虚拟文件调用 `getSyntacticDiagnostics`/`getSemanticDiagnostics` | 可由 Snapshot Program 诊断替代，source map 仍由 Oak 自己维护 |
| `oak-cli/src/vscode/renderTypeScript/declarationEmit.ts` | `ts.transform`、visitor、声明输出 | TS7 无同形 TransformerFactory；建议先生成虚拟合同再调用 emit |
| `oak-cli/src/vscode/renderTypeScript/tsserverPlugin.ts` | `ts.server.Project`、`getLanguageService(true)`、LanguageService proxy overrides | 不是 TS7 compiler API import 问题，必须转 mapper/LSP/provider |
| `oak-cli/src/vscode/wechatMpTypeScript/tsserverPlugin.ts` | 同上，并额外维护 WXML/虚拟 TSX 文件 | 要验证 XML 直接打开、父目录多项目、缓存刷新和 server 重启 |

其余 `createSourceFile`、guard、`forEachChild`、factory 和 printer 调用主要是纯 AST 适配工作，风险低于上表的宿主边界。

## TS5 调用到 TS7.1 的逐类映射

### 1. AST 解析、节点守卫与遍历

Oak 使用的顶层守卫包括 isIdentifier、isStringLiteral、isNumericLiteral、isObjectLiteralExpression、isPropertyAssignment、isCallExpression、isImportDeclaration、isExportDeclaration、isTypeReferenceNode、isTypeAliasDeclaration、isInterfaceDeclaration、isEnumDeclaration、isVariableDeclaration、isFunctionDeclaration、isArrowFunction、isFunctionExpression、JSX 节点守卫以及大量 type-node 守卫。

TS7.1 对应入口：

~~~ts
import * as astIs from "typescript/ast/is";
import { visitEachChild, visitNode } from "typescript/ast/visitor";
~~~

对应关系：

| TS5 | TS7.1 | 迁移判断 |
| --- | --- | --- |
| ts.isIdentifier(node) 等 ts.is* | typescript/ast/is 的同名函数 | 高可行；调用名大多保留，但 import 路径和 Node 类型变了 |
| ts.forEachChild(node, cb) | node.forEachChild(cb) 或 typescript/ast/visitor 导出的遍历函数 | 高可行；注意 visitor 签名和 Node ownership |
| ts.visitEachChild(node, visitor, context) | visitEachChild(node, visitor) | 只有 AST 子树重建可直接迁；没有 TS5 TransformationContext 参数 |
| ts.getLeadingCommentRanges / getTrailingCommentRanges | `typescript/ast` 的同名 helper，已用于原生 i18n 忽略注释检查 | 高；源码范围计算可复用，已核验 7.1 Beta 声明与 Host |
| ts.canHaveModifiers / ts.getModifiers | typescript/ast/utils 或 ast/is 的新节点工具或自建兼容 helper | 中；先做语义测试，不要假设参数/返回值完全相同 |

TS7.1 将 AST 节点设计为 API client 可识别的 remote node。节点来自 SourceFile lease 或 Snapshot，不能像 TS5 本地 AST 一样跨 API/Program 随意保存。Oak 的缓存必须绑定 Snapshot 生命周期。

### 2. AST factory、打印和代码生成

Oak 使用 ts.factory 的 24 个不同方法，主要包括：

~~~text
createIdentifier, createStringLiteral, createCallExpression,
createImportDeclaration, createImportClause, createImportSpecifier,
createNamedImports, createNamespaceImport, createPropertyAccessExpression,
createArrayLiteralExpression, createObjectLiteralExpression,
createPropertyAssignment, createKeywordTypeNode, createNodeArray,
updateImportDeclaration, updateImportClause, updateNamedImports,
updateExportAssignment, updateObjectLiteralExpression,
updatePropertyAssignment, updateSourceFile, updateVariableDeclaration,
updateVariableDeclarationList, updateVariableStatement
~~~

TS7.1 对应入口是 typescript/ast/factory，生成/更新函数仍然存在，迁移可行性为中高。差异在于：

- 需要使用 TS7 的 Node/Statement/TypeNode 类型，不能混用 TS5 节点对象。
- createSourceFile 在 API client 中由 api.createSourceFile(fileName, sourceText, options) 创建并保留；AST factory 的 createSourceFile 是更底层的已编码节点入口，不能直接当 TS5 parser 用。
- TS7.1 Printer 位于 typescript/sync 或 typescript/async 的 api.printer，提供 printNode、printFile；Oak 的 printer wrapper 应统一走该入口并处理远程节点。

### 3. Program、SourceFile 和配置

| Oak TS5 调用 | TS7.1 可用入口 | 结论 |
| --- | --- | --- |
| ts.createSourceFile(fileName, text, target, setParentNodes, scriptKind) | api.createSourceFile(fileName, text, options) | 可迁，但 options/lease/生命周期不同；适合独立源码解析 |
| ts.createProgram(rootNames, options) | api.createProgram(rootFiles, compilerOptions, createProgramOptions?) | 可迁；没有任意 CompilerHost 重载 |
| program.getSourceFile(fileName) | program.getSourceFile(file) | 可迁；返回 remote SourceFile，需保持 Snapshot 活跃 |
| program.getSourceFiles() | program.getSourceFileNames() | 语义可迁，但返回文件名后要逐个 getSourceFile，不是同一返回形态 |
| program.getRootFileNames() | TS7 Program 公共表中未发现同名 root-name getter | 从创建参数/项目描述保存，或用 Project.parsedCommandLine 重建 |
| program.getCompilerOptions() | Project.parsedCommandLine.options | 可迁，但入口移到 Project |
| program.getCurrentDirectory() | API 初始化/Project 配置中的 cwd | 需要 adapter 保存，不应依赖 Node 全局 cwd |
| ts.readConfigFile | api.parseConfigFile(file) | 可迁为 API 解析请求 |
| ts.parseJsonConfigFileContent | api.parseJsonConfigFileContent(json, options, basePath, ...) | 有同名 API，参数和 remote path 类型需适配 |
| ts.getParsedCommandLineOfConfigFile | api.parseConfigFile + Project.parsedCommandLine | 没有证据证明同名入口保留，需封装 |
| ts.parseConfigFileTextToJson / parseJsonText | TS7 API 的 config/parser 入口 | 先以 fixture 对齐错误位置；不要直接复用 TS5 返回对象 |

### 4. TypeChecker 与类型对象

TS7.1 不再要求 program.getTypeChecker()；项目公开 program.checker。Oak 当前最常用的查询均有对应方法：

| Oak 当前查询 | TS7.1 入口 | 风险 |
| --- | --- | --- |
| getSymbolAtLocation | program.checker.getSymbolAtLocation | 高可行；节点必须属于同一 Snapshot |
| getTypeAtLocation | program.checker.getTypeAtLocation | 高可行；返回 remote Type |
| getTypeOfSymbolAtLocation | program.checker.getTypeOfSymbolAtLocation | 高可行 |
| getDeclaredTypeOfSymbol | program.checker.getDeclaredTypeOfSymbol | 高可行 |
| getPropertiesOfType / getPropertyOfType | 同名 Checker 方法；Type 也有 getProperties / getProperty | 高可行；可利用 Type 层缓存 |
| getSignaturesOfType / getResolvedSignature | 同名 Checker 方法 | 高可行 |
| getReturnTypeOfSignature | 同名 Checker 方法 | 高可行 |
| getAliasedSymbol / getExportsOfModule | 同名 Checker 方法 | 高可行 |
| getTypeFromTypeNode | 同名 Checker 方法 | 高可行 |
| isTypeAssignableTo | 同名 Checker 方法 | 高可行 |
| typeToString | 同名 Checker 方法 | 高可行；格式化结果要做 golden test |
| type.getText() | 用 checker.typeToString(type) | 不能原样迁 |
| type.isUnion() / isIntersection() | isUnionType(type) / isIntersectionType(type) | 用 typescript/sync 或 async 导出的 type guard |
| type.types、type.flags、type.aliasSymbol | TS7 TypeObject 保留对应只读字段 | 可读，但对象身份/释放和序列化不同 |
| symbol.getDeclarations() | symbol.declarations | 入口改为字段；声明是 NodeHandle，需要 resolve 到 SourceFile |
| symbol.valueDeclaration | 同名字段 | 可迁，但要处理 NodeHandle |
| signature.getReturnType() | Signature.getReturnType() | 同名语义保留 |

TS7 Checker 还提供 getBaseTypes、getApparentType、getReducedType、getIndexInfosOfType、getIndexInfoOfType、getConstraintOfTypeParameter、getDefaultFromTypeParameter、getDocumentationCommentOfSymbol、getJsDocTagsOfSymbol、typeToTypeNode 等 Oak 可复用的查询。主要迁移成本不是“有没有方法”，而是：

1. 每个调用可能是一次 API client/RPC 请求。
2. getPropertiesOfType、getSymbolAtLocation 等结果必须按 Snapshot/Program 缓存。
3. 批量 generator（.gen）和 api.batch(...) 要替代深层循环中的同步往返。
4. 不能把一个 Snapshot 中的 Node、Symbol、Type 带到下一个 Snapshot。

### 5. 诊断、emit 和输出文件

TS7.1 Program 提供独立诊断入口：

~~~text
getSyntacticDiagnostics(file?)
getBindDiagnostics(file?)
getSemanticDiagnostics(file?)
getSuggestionDiagnostics(file?)
getDeclarationDiagnostics(file?)
getProgramDiagnostics()
getGlobalDiagnostics()
getConfigFileParsingDiagnostics()
~~~

因此 Oak 的 ts.getPreEmitDiagnostics(program) 可以重写为显式组合，避免依赖不存在的总入口：

~~~text
program.getConfigFileParsingDiagnostics()
program.getProgramDiagnostics()      // 包含 compiler options diagnostics
program.getSyntacticDiagnostics(file)
program.getBindDiagnostics(file)
program.getSemanticDiagnostics(file)
program.getDeclarationDiagnostics(file)
~~~

当前 release-7.1 分支已确认 getProgramDiagnostics() 的注释明确包含 compiler-options diagnostics；未发现独立的 getOptionsDiagnostics() public 方法。因此 Oak adapter 不应假设存在该方法，应该以 getProgramDiagnostics()、getConfigFileParsingDiagnostics() 和各文件诊断组成 TS5 getPreEmitDiagnostics() 的等价语义。

program.emit() 与 program.emitToString() 有明确入口，结果包含 emitSkipped、diagnostics、output files；这可以承担 Oak 的 --emit-injection-types 输出和 debug 产物收集。

ts.getOutputFileNames(parsedCommandLine, inputFileName, ignoreCase) 在 TS7.1 公开 API 目录中没有找到同形入口。Oak tscBuilder 当前两处依赖它来做声明/runtime 输出映射，迁移方案应改为：

- 首选：调用 TS7 emit()，以 EmitOutput.outputFiles 作为真实结果。
- 需要预测路径时：由 ParsedCommandLine.options、root file 和 TS7 输出规则在 Oak adapter 中实现，并用 .d.ts/.js/source map golden fixtures 对齐。
- 不要通过拼接字符串复制 TS5 内部输出名规则。

### 6. 模块解析

Oak 使用 ts.resolveModuleName 和 ts.createModuleResolutionCache。TS7.1 提供：

~~~ts
const resolver = api.createModuleResolver(compilerOptions, {
    moduleResolutions,
    resolveModuleName: callback,
});
resolver.resolveModuleName(moduleName, containingDirectory, resolutionMode, { snapshot });
~~~

它保留自定义 resolver callback 和 Snapshot 参数，足以覆盖 Oak 的 alias/package/复用分析；但没有 createModuleResolutionCache 的同形 public object。模块 resolver 必须按 compiler options、项目根和 Snapshot 版本缓存，并在文件变化时 dispose/recreate。

### 7. CompilerHost、虚拟文件和 Snapshot

Oak 当前直接覆写：

~~~text
host.fileExists
host.readFile
host.getSourceFile
host.getSourceFileByPath
host.writeFile
~~~

涉及：

- renderTypeScript/compilerPlugin.ts
- componentReuse/compilerPlugin.ts
- wechatMpTypeScript/buildDiagnostics.ts
- schemaBuilder.ts
- tscBuilder.ts

TS7.1 的相关能力是两层：

1. typescript/fs 的 createFileSystem / createFileSystemLayer：用文件条目、目录、symlink、removedPaths 表达完整或叠加文件系统。
2. ClientSpawnOptions.fs 的 FileSystemCallbacks：提供 directoryExists、fileExists、getAccessibleEntries、readFile、realpath、stat、writeFile、removeFile 回调，并可选择回退操作到 server OS filesystem。

它们可以表达虚拟 TSX、LESS/SCSS 类型和 emit overlay，但不等于 TS5 CompilerHost：

- 没有 getSourceFile 回调让 Oak 直接返回已有 TS5 SourceFile。
- 文件内容覆盖应通过 Request FileSystem/Snapshot update 提交，而不是偷偷替换 Program 内的 source file。
- 全量 filesystem 和 layer 的目录列表、symlink、removedPaths 需要 Oak 自己维护。
- Snapshot/Program/Node 是 disposable/lease 资源，必须在缓存淘汰时释放。

这是 Oak 可以迁移但需要明确新边界的地方，不能称为“TS7 已支持 CompilerHost”。

### 8. 增量、watch 和 BuildOrchestrator

Oak tscBuilder.ts 使用：

~~~text
createIncrementalCompilerHost
createIncrementalProgram
createSemanticDiagnosticsBuilderProgram
createEmitAndSemanticDiagnosticsBuilderProgram
createWatchCompilerHost
createWatchProgram
afterProgramCreate / reportDiagnostic / reportWatchStatusChanged
~~~

TS7.1 提供 api.createBuildOrchestrator(rootNames, options)，并在 BuildOrchestrator 上提供：

~~~text
build(project?)
buildReferences(project)
clean(project?)
cleanReferences(project?)
dispose()
~~~

它更接近构建服务而不是 TS5 builder program。可行迁移形态：

1. Oak watcher 负责文件变更，更新 Snapshot 的 openFiles/createPrograms/reconfigurePrograms。
2. 对每次变更按项目调用 BuildOrchestrator.build() 或直接 Program 诊断/emit。
3. Oak 自己实现实体/schema/custom check 的 after-build 阶段。
4. 用 changed file 到 diagnostics/output 的索引模拟 TS5 builder 的增量选择。

不能直接迁移 afterProgramCreate 这类 callback，也不能假设 BuildOrchestrator 会执行 Oak 的自定义 emit alias rewriter。

### 9. ts.transform 和声明注入

Oak 的生产源码中，renderTypeScript/declarationEmit.ts 有旧 transformer 管线使用；其他地方主要是 factory + visitor + printer。对 TS7.1 分支源码搜索没有发现公开的 transform、TransformerFactory、TransformationContext 同形导出。

因此 --emit-injection-types 的迁移优先级如下：

| 方案 | 评价 |
| --- | --- |
| 用 TS7 AST factory/visitor 直接生成合同，再把合同作为 Snapshot 文件参与 declaration emit | 推荐；语义清晰，避免依赖旧 transform |
| 用 TS7 emit() 输出后做文本替换 | 仅作为最后兼容层；容易破坏 source map/import 和命名类型 |
| 保持 Oak 自己的 declaration writer，只把 TypeChecker 查询迁到 TS7 | 中高可行；适合先验证结果稳定性 |
| 期待 TS7 transform 直接兼容现有代码 | 不可行 |

### 10. tsserver / VS Code 编辑器链

Oak 当前插件依赖：

~~~text
ts.server.Project
project.getLanguageService(true)
project.getProgram()
project.addRoot()/updateGraph()
LanguageService proxy overrides
getSyntacticDiagnostics/getSemanticDiagnostics/completions/quickInfo/definition
~~~

TS7.1 typescript/vscode 暴露的是：

~~~text
registerContentMappers(contributorId, contributions)
registerLspMiddleware(method, transformer)
onLanguageServerInitialized
TypeScriptSDK.initializeAPIConnection()
~~~

Content mapper manifest 支持扩展名、inferred project options、执行命令、outputExtensions 和动态配置；适合把 XML/WXML/Render/LESS/SCSS 表达成 TypeScript 内容映射。LSP middleware 可以修改 hover、completion、definition、diagnostics 等 LSP 响应，但它只转换结果，不提供旧 tsserver plugin 那种任意 LanguageService proxy。

编辑器迁移必须重写：

- 虚拟文件注册从 project.addRoot 改为 content mapper 或 Snapshot update。
- source map/definition/diagnostic 映射从虚拟 TS server span 改为 mapper/LSP 响应转换。
- Oak 自定义 completion/hover 的请求边界要迁到 VS Code provider 或 LSP middleware。
- TS7 API connection 与语言服务器初始化、重启、权限处理要有生命周期管理。

TS7 的外部 mapper 需要 runExternalCode，并受 workspace trust/扩展许可约束；生产插件不能无条件假设 mapper 会执行。

## 完整调用名清单

以下是静态扫描得到的顶层 ts/typescript API 名称，去除了普通对象实例方法；ts.factory 单独列在上一节：

~~~text
canHaveModifiers, createCompilerHost, createEmitAndSemanticDiagnosticsBuilderProgram,
createIncrementalCompilerHost, createIncrementalProgram, createModuleResolutionCache,
createPrinter, createProgram, createSemanticDiagnosticsBuilderProgram, createSourceFile,
createWatchCompilerHost, createWatchProgram, findConfigFile, flattenDiagnosticMessageText,
forEachChild, formatDiagnostic, getConfigFileParsingDiagnostics, getLeadingCommentRanges,
getModifiers, getOutputFileNames, getParsedCommandLineOfConfigFile, getPreEmitDiagnostics,
getTrailingCommentRanges, isArrayBindingPattern, isArrayLiteralExpression, isArrayTypeNode,
isArrowFunction, isAsExpression, isAwaitExpression, isBigIntLiteral, isBinaryExpression,
isBindingElement, isBlock, isCallExpression, isClassDeclaration, isClassExpression,
isClassLike, isComputedPropertyName, isConditionalExpression, isConstructorDeclaration,
isConstructorTypeNode, isElementAccessExpression, isEnumDeclaration, isExportAssignment,
isExportDeclaration, isExpression, isExpressionStatement, isExternalModuleReference,
isFunctionDeclaration, isFunctionExpression, isFunctionLike, isFunctionTypeNode,
isGetAccessorDeclaration, isIdentifier, isIfStatement, isImportDeclaration,
isImportEqualsDeclaration, isImportSpecifier, isImportTypeNode, isIndexedAccessTypeNode,
isInterfaceDeclaration, isIntersectionTypeNode, isJsxAttribute, isJsxElement,
isJsxExpression, isJsxFragment, isJsxOpeningElement, isJsxSelfClosingElement, isJsxText,
isLiteralTypeNode, isMethodDeclaration, isMethodSignature, isModifier, isModuleDeclaration,
isNamedExports, isNamedImports, isNamedTupleMember, isNamespaceImport, isNonNullExpression,
isNoSubstitutionTemplateLiteral, isNumericLiteral, isObjectBindingPattern,
isObjectLiteralExpression, isOmittedExpression, isOptionalTypeNode, isParameter,
isParenthesizedExpression, isParenthesizedTypeNode, isPostfixUnaryExpression,
isPrefixUnaryExpression, isPrivateIdentifier, isPropertyAccessExpression, isPropertyAssignment,
isPropertyDeclaration, isPropertyName, isPropertySignature, isQualifiedName,
isRegularExpressionLiteral, isRestTypeNode, isReturnStatement, isSatisfiesExpression,
isSetAccessorDeclaration, isShorthandPropertyAssignment, isSourceFile, isSpreadAssignment,
isSpreadElement, isStringLiteral, isStringLiteralLike, isTemplateExpression, isTupleTypeNode,
isTypeAliasDeclaration, isTypeAssertionExpression, isTypeLiteralNode, isTypeOperatorNode,
isTypeQueryNode, isTypeReferenceNode, isUnionTypeNode, isVariableDeclaration,
isVariableStatement, isVoidExpression, parseConfigFileTextToJson, parseJsonConfigFileContent,
parseJsonText, readConfigFile, resolveModuleName, setTextRange, transform, transpileModule,
visitEachChild, visitNode
~~~

其中 transform、setTextRange 和若干 visit* 只出现在 Oak 当前声明 emit/AST rewrite 路径；TS7.1 公开新 API 不应据此假设它们可直接替换。

## TS Server 注入专项审计

这一节只讨论 Oak 编辑器链，不把 `oak-domain` 的编译器 API 结论直接套到 VS Code 插件上。

### 当前真实注入链

当前插件由两层组成，职责不能混为一谈：

| 层 | 入口 | 实际行为 |
| --- | --- | --- |
| VS Code provider | `oak-assistant-new/src/providers/typescript.ts` | 解析 XML/WXML、生成虚拟 TSX、维护 source map，通过 `typescript.tsserverRequest` 请求 TypeScript Server；负责文档位置和 Oak 自定义结果的最终映射。 |
| tsserver plugin | `oak-assistant-new/typescript-plugin/index.ts` + Oak CLI `src/vscode/*/tsserverPlugin.ts` | 组合 WXML plugin、Render plugin、实体诊断；直接访问 `ts.server.Project`，把虚拟脚本加入项目，并代理 LanguageService。 |

Render plugin 的关键状态是“每个 Project 一份”：

1. 用 `project.getProjectVersion()` 判断缓存是否仍然有效。
2. 通过 `project.projectService.openClientFile()` 创建虚拟 TSX/合同文件。
3. 通过 `ScriptInfo.editContent()`、`markContainingProjectsAsDirty()` 更新内存快照。
4. 通过 `project.addRoot()` 和 `project.updateGraph()` 把虚拟文件放进当前项目图。
5. 调用 `project.getLanguageService(true)`，用 Proxy 覆盖以下方法：

```text
getSyntacticDiagnostics
getSemanticDiagnostics
getSuggestionDiagnostics
getCompletionsAtPosition
getQuickInfoAtPosition
getSignatureHelpItems
getDefinitionAndBoundSpan
getDefinitionAtPosition
```

WXML plugin 还依赖 `session.addProtocolHandler()` 注册 Oak 自定义请求，按 `completion`、`completionDetails`、`hover`、`definition`、`diagnostics` 分发请求，并把虚拟 TSX 的结果映射回 XML/WXML。

这说明当前能力不是“给 TypeScript 增加一个类型声明”，而是同时改变了项目图、虚拟文件、LanguageService 响应和非 TS 文档的请求入口。

### 当前插件 API 与 TS7.1 的逐项对应

| 当前 Oak 调用 | TS7.1 可用入口 | 是否等价 | 迁移判断 |
| --- | --- | --- | --- |
| `Project.getProjectVersion()` | `Snapshot`/`Project` 对象、`Snapshot.update()` 返回的新快照 | 否 | 用 snapshot identity 和文件变更集合替代版本字符串；缓存键必须包含项目句柄、mapper identity 和文件版本。 |
| `Project.getCurrentDirectory()` | `Program.getCurrentDirectory()`、`Project.currentDirectory` | 基本可替代 | 只适合读取项目上下文，不能据此修改当前语言服务器项目。 |
| `Project.getProgram()` | `Snapshot.getProgram(projectId)` 或 `Project.program` | 语义可替代 | 查询变成 API client/RPC 对象；同步 API 不能掩盖请求成本，批量 checker 查询要优先使用 `batch()`/generator。 |
| `Project.getLanguageService(true)` | TS7 `Project.languageService` 或 `LanguageService` | 语义可替代 | 只能查询自己持有的 Snapshot；没有旧插件那种“拿到当前 server service 后任意包一层 Proxy”的公开入口。 |
| `projectService.openClientFile()` | content mapper 对原始文件的 transform；Snapshot `openFiles` | 不等价 | XML/WXML 可由 mapper 自动进入项目；Render 合同不能靠打开一个额外文件改变既有 `.tsx` 项目图。 |
| `ScriptInfo.editContent()` | Snapshot `update()`、`fileNotifications.changed`、`fileSystem` layer | 不等价 | 需要不可变快照和显式释放；不能继续修改 TS Server 内部 ScriptInfo。 |
| `ScriptInfo.markContainingProjectsAsDirty()` | Snapshot update 的 changed/created/deleted 文件集合、`ensurePrograms` | 近似 | 由 Oak 自己管理文件版本和 snapshot 生命周期，不再触碰内部 dirty flag。 |
| `Project.addRoot()` | `createPrograms[].rootFiles` 的 synthetic project | 局部可替代 | 可创建隔离 synthetic program，但不能把合同/LESS 类型直接追加到用户已经打开的 configured project。优先用 mapper 的 supplemental outputs。 |
| `Project.updateGraph()` | `Snapshot.update({ ensurePrograms })` | 近似 | 是新快照替换，不是原地刷新；多项目和 project reference 需要重新验证。 |
| LanguageService Proxy | `registerLspMiddleware()` | 不等价 | middleware 只能变换标准 LSP response，不能改项目图、补一个任意 TS 文件，不能注册自定义 tsserver protocol。 |
| `session.addProtocolHandler()` | 无公开同形 API | 不可替代 | `typescript.tsserverRequest` 不能作为 TS7 公共扩展协议继续依赖；XML/WXML 入口应迁到 content mapper + 标准 LSP，或继续由 Oak provider 独立提供。 |
| `getSemanticDiagnostics` 等 | `textDocument/diagnostic` middleware；TS7 `LanguageService` diagnostics | 可迁，但边界不同 | 基础 TS 诊断可映射；Oak i18n、LESS、WXML 规则仍需 Oak 自己生成并合并。 |
| completion/hover/definition | `textDocument/completion`、`textDocument/hover`、`textDocument/definition` middleware | 可迁，但需重写映射 | 需要维护 `原始 URI + position <-> virtual URI + position`，并按 `SpanMapFeature` 过滤哪些映射允许 hover、completion、definition。 |
| `getExternalFiles()` | mapper supplemental outputs、dynamicConfig `watchedFiles` | 不等价 | 实体诊断的额外 `.ts` 文件没有旧插件 external-files hook；应改为 mapper 输出、独立 Oak diagnostic provider，或 TS7 synthetic program。 |

### Content mapper 对 Oak 虚拟文件链的真实覆盖

TS7.1 content mapper 的协议不是只有一个字符串返回值。一次 transform 可以返回：

- 一个 canonical virtual source，带虚拟扩展名；
- 任意数量的 supplemental virtual source，编译器自动按 `original.0.ts`、`original.1.ts` 等方式关联；
- canonical 和 supplemental 各自的 `SpanMap`；
- 原文件坐标下的 mapper diagnostics；
- diagnostic directives，用于忽略或要求某个虚拟范围的 TypeScript 诊断；
- `positionEncoding`（UTF-8 或 UTF-16）和 mapper-authored diagnostic source。

TS7 编译器会把这些元数据存入 `SourceFile`：`contentMapper`、`virtualFileName`、`spanMap`、`SupplementalSourceFiles()`、`CanonicalSourceFile()`。诊断、定义、hover、completion、formatting、semantic tokens 等内部流程会识别 content-mapped source，并在可映射的位置回到原文件。

因此，下面这些 Oak 需求在“非内置扩展”上有明确迁移面：

| Oak 输入 | TS7 mapper 适配 | 结论 |
| --- | --- | --- |
| `index.xml`/`index.wxml` | canonical `.tsx` + supplemental 合同/组件上下文 `.ts`，输出 span map | 高可行，最适合作为第一阶段原型。 |
| `*.module.less` | 输出一个模块类型 `.ts`，让 `Styles.foo` 走普通 TS module resolution；`@import`、嵌套 scope 在 mapper 内递归处理 | 中等可行，需验证 mapper 的 output extension/module resolution 与 Less 实际作用域。 |
| `*.module.scss` | 与 Less 相同，另写 SCSS 解析器或复用现有样式 AST | 中等可行，解析器和嵌套/继承语义是主要工作。 |
| 实体诊断外部文件 | mapper supplemental `.ts` 或独立 diagnostic provider | 中等可行，但不再有 `getExternalFiles()` 这种旧插件钩子。 |
| `render.web.tsx`、`render.native.tsx`、`web.pc.tsx` | 这些是 TypeScript 内置扩展，不能注册为 content mapper 输入 | **不能直接迁移**。这是当前 Render props/data/methods 注入在 TS7 的硬缺口。 |

### `.tsx` 内置扩展限制是关键阻断点

TS7.1 content mapper registration 会拒绝 `.ts`、`.tsx`、`.js`、`.jsx`、`.json` 以及它们的 module 变体。也就是说，不能声明一个 mapper 直接把用户正在编辑的 `web.pc.tsx` 替换成 Oak 生成的虚拟 TSX。`outputExtensions` 只能描述 mapper 已经注册的非内置输入，不能绕过输入扩展校验。

这直接影响当前最重要的 Render 能力：

- props/data/methods 自动注入；
- `Styles` 模块类型和 JSX 祖先作用域；
- `t()` i18n completion/hover/diagnostics；
- render 文件内的 definition 映射和 TS 崩溃恢复。

它们目前依赖旧 LanguageService Proxy 把 `web.pc.tsx` 请求转到 `.__oak_render.tsx`。TS7 LSP middleware 只能修改 TypeScript 已经对真实 `.tsx` 得到的结果，不能在请求前把真实 `.tsx` 换成另一个 Program 输入。因此，**“TS7 mapper 已存在”不等于 Render tsserver plugin 已经可迁移**。

### TS7 下的早期候选架构（已被 2026-10-23 实施方案替代）

本节及相邻的早期迁移评级记录的是原型之前的方案比较。最终实施没有使用下文所说的独立 checker/sidecar 服务，而是使用本文顶部描述的同一 TS7 编辑器进程和派生 Snapshot。此处关于 content mapper 不能直接替换内置 `.tsx` 输入的 API 限制仍成立；“必须采用独立进程”的建议已作废。

推荐拆成两条路径，不做一套同时兼容所有输入的假适配层：

```text
XML/WXML/LESS/SCSS
  -> registerContentMappers
  -> Oak mapper process
  -> canonical + supplemental TS/TSX + SpanMap
  -> TS7 language server
  -> LSP middleware 合并 Oak 诊断和修正响应

web.pc.tsx/native.tsx/desktop.tsx
  -> TS7 原生 TypeScript language server
  -> Oak VS Code provider/独立 sidecar checker
  -> middleware 或 provider 补充 i18n、LESS、Render contract 结果
```

第一条路径可以使用 TS7 的原生映射语义。第二条路径有三个选择，只有前两个是现实方案：

1. **继续保留 TS5/TS6 tsserver plugin**：在 TypeScript 7/tsgo 下保持当前 fallback，等上游提供允许内置扩展 content mapping 或新的 language-service augmentation API。
2. **Oak sidecar TS7 checker**：扩展通过 `onLanguageServerInitialized` 建立 TS7 API connection，使用独立 Snapshot/Program 查询真实 `.tsx` 加 Oak 生成合同，再由 provider 映射 hover/completion/definition/diagnostics。它能复用 TS7 checker，但不是当前 VS Code TypeScript server 的同一项目，必须自己处理 module resolution、缓存、取消、URI 映射和生命周期。
3. **把真实 Render 文件改名为非内置扩展**：会破坏现有工程和构建约定，不应作为 Oak 的迁移方案。

### LSP middleware 能力边界

TS7 `registerLspMiddleware(method, transformer)` 当前公开支持的重点是：

```text
textDocument/hover
textDocument/completion
textDocument/definition
textDocument/diagnostic
```

回调拿到的是当前请求参数和 TypeScript 已完成的 LSP 结果，注册按顺序执行，异常由 TypeScript 记录并回退原结果。它适合：

- 将 mapper 产生的虚拟范围重新投影到 XML/WXML/LESS/SCSS；
- 在原生 diagnostics 后合并 Oak 自定义诊断；
- 给 hover 增加 i18n/LESS 文本；
- 过滤映射不到原文件的虚拟结果。

它不适合：

- 修改 `rootFiles`、CompilerOptions 或 module resolution host；
- 注入当前 configured project 的额外 ScriptInfo；
- 注册 Oak 自定义 `typescript.tsserverRequest`；
- 让一个 `.tsx` 请求在 TypeScript 计算前改读另一个虚拟 `.tsx`；
- 直接替代实体诊断的 `getExternalFiles()` 生命周期。

### 多项目、缓存和权限影响

TS7 mapper 的项目配置是通过 `openProject` 传入的，动态配置可返回 `configIdentity` 和 `watchedFiles`，编译器会据此重新打开项目。Oak 必须把以下内容纳入 identity/cache key：

```text
最近项目根
tsconfig 路径和 compilerOptions
Oak CLI/mapper 版本
组件 index.ts/config.ts 的文件版本
locale 文件版本和当前 locale
LESS/SCSS 依赖闭包的 mtime/version
当前 mapper options
```

编辑器侧还有两个硬前置条件：

- VS Code 必须使用带 `typescript/vscode` API 的 TypeScript 扩展版本；
- content mapper 运行依赖 workspace trust、`js/ts.contentMappers.enabled` 和 `runExternalCode` 权限。未信任工作区、禁用外部代码或 mapper 进程启动失败时，TS7 会返回 mapper failure stub/诊断，Oak 不能假设虚拟类型仍存在。

### 迁移评级（专门针对插件）

| 插件能力 | 原样迁移 | 重构后可行性 | 备注 |
| --- | ---: | ---: | --- |
| XML/WXML 虚拟 TSX | 否 | 高 | content mapper + supplemental + SpanMap 是官方匹配模型。 |
| XML/WXML 标签/属性基础诊断 | 否 | 高 | mapper diagnostics 或标准 LSP middleware。 |
| XML/WXML hover/completion/definition | 否 | 中高 | 需要验证 TS7 映射特性覆盖和 VS Code 转换行为。 |
| LESS/SCSS 模块类型 | 否 | 中 | 需验证非内置输入、模块解析、嵌套 scope 和依赖 invalidation。 |
| i18n 诊断/hover/completion/definition | 否 | 中高 | 自定义诊断和 locale cache 必须由 Oak 合并，不能只靠 TS。 |
| Render `.tsx` props/data/methods 注入 | 否 | 中低 | `.tsx` 输入不能注册 mapper；sidecar 或保留旧 plugin。 |
| Render `.tsx` definition/hover/completion | 否 | 中低 | native TS 结果可 middleware 修正，但虚拟合同必须另有 checker。 |
| 实体 diagnostics | 否 | 中 | 用 sidecar/synthetic program 或独立 provider；不能直接复刻 external-files hook。 |
| Oak 自定义 tsserver protocol | 否 | 低 | TS7 没有公开任意 protocol handler。 |
| 多项目和编辑刷新 | 否 | 中 | Snapshot identity/watch 可覆盖，但要重写生命周期和缓存。 |
| TS7/tsgo fallback | 已有 | 高 | 当前 fallback 是正确的保守行为，不应声称完整注入已迁移。 |

### 最小真实 Host 原型与验收门槛

不建议先改生产插件。应先建立独立 TS7 Host fixture，分两组：

**A 组：可迁移 mapper 链**

1. 真实 `index.xml`/`index.wxml`，不预打开 sibling `index.ts`。
2. mapper 生成 canonical `.tsx`、合同 supplemental `.ts` 和至少一个组件类型 supplemental。
3. 原始文件内验证 syntax/semantic diagnostics、hover、completion、definition。
4. 编辑 XML 后只更新一个 snapshot，验证增量刷新和缓存失效。
5. 直接打开 Oak 父目录，验证最近项目根、多项目隔离、locale/LESS 依赖刷新。
6. mapper 进程失败、workspace 不信任、禁用 `contentMappers.enabled` 时验证可见 fallback 诊断。

**B 组：不可直接 mapper 的 Render 链**

1. 真实 `web.pc.tsx` 作为普通 TS 文件打开。
2. 用 sidecar Snapshot 生成 Render contract，验证 props/data/methods hover、completion、definition 和 TS2339 映射。
3. 与当前 TS5 plugin 的 golden 结果逐项比较。
4. 统计 cold/warm 查询、编辑失效、并发多项目、server restart 和 sidecar dispose。
5. 未完成前，TS7 仍然只宣布 fallback，不修改当前生产 TS5 plugin 路径。

验收必须断言：原始 URI、UTF-16 range、诊断 code/source、definition target、completion replacementSpan、同名组件/样式/locale 的多项目隔离，以及 mapper/sidecar 失败时 VS Code 不崩溃。

### 专项结论

Oak 的 tsserver 注入能力**不能原样迁移**到 TS7.1。可迁移的不是旧 `ts.server.Project` 和 LanguageService Proxy，而是：

- XML/WXML/LESS/SCSS 等非内置文件的 content mapper；
- TS7 Snapshot/Program/Checker 的查询和增量快照；
- 标准 LSP response 的 middleware 映射与诊断合并。

当前最关键的 Render `.tsx` 注入仍有硬缺口。最稳妥的工程路线是：先用 TS7 mapper 重做 XML/WXML 链，再为 Render 建立独立 sidecar checker；在 TS7/VS Code 提供可修改内置 `.tsx` 项目图的公开扩展点之前，继续保留 TS5/TS6 plugin 和现有 fallback。直接把 oak-cli、oak-domain 或插件依赖升级到 TS7.1，不能解决这些宿主协议差异。

## 迁移分级

| 能力 | 结论 | 建议优先级 |
| --- | --- | ---: |
| AST guards、SourceFile 文本读取、普通 visitor | 高可行 | 1 |
| factory、printer、静态模板生成 | 中高 | 2 |
| Program/Checker 查询 | 中高 | 3 |
| config/module resolution | 中 | 4 |
| Render/组件复用 Snapshot overlay | 中 | 5 |
| schemaBuilder 语义检查 | 中 | 6 |
| tscBuilder 普通单次编译 | 中 | 7 |
| declaration injection/路径重写 | 中低 | 8 |
| watch/incremental/custom diagnostics orchestrator | 中低 | 9 |
| 旧 CompilerHost arbitrary hooks | 低（原样）/中（重构） | 10 |
| 旧 tsserver plugin | 低（原样）/中（mapper+LSP 重写） | 11 |

## 推荐的实施顺序

### 阶段 A：适配层和可逆验证

- 新建 Oak 内部 typescript7-adapter，不改变现有 TS5 对外 API。
- 只封装 createSourceFile、guards、visitor、factory、printer、config、module resolver、Program/checker 基本查询。
- 让 adapter 的每个方法有 TS5 和 TS7 两个实现，业务层不直接 import typescript/sync。
- 选择 schemaBuilder 中最小实体 fixture 做 TS5/TS7 双跑，比较诊断 code、range、生成文本和 import 路径。

### 阶段 B：Render/组件复用 Snapshot 原型

- 用 createFileSystemLayer 表达虚拟 index.__oak_render.tsx、合同和 LESS/SCSS module 类型。
- 一个 Snapshot 共享同一基础 Program，测试多个 Render 并发查询和文件变更刷新。
- 用 API .batch()/generator 合并 getTypeAtLocation、getPropertiesOfType、typeToString 请求，记录 cold/warm latency。
- 只在隔离测试中验证 hover/completion/definition/diagnostic，不接管正式插件。

### 阶段 C：build 和 emit

- 用 Program.emitToString() 先替代 getOutputFileNames 依赖，建立输出文件映射 golden tests。
- 把 Render injection type 生成改为 Snapshot 中的真实虚拟源文件，再由 TS7 emit 产生 .d.ts。
- 重新实现 Oak path alias rewrite、debug source map 和 --emit-injection-types 的边界测试。

### 阶段 D：watch 和编辑器

- 自建文件 watcher + Snapshot update + BuildOrchestrator driver。
- 用 typescript/vscode content mapper 处理 XML/WXML/Render 输入；LSP middleware 只做结果映射和补充诊断。
- 保留 TS5 tsserver plugin fallback，直到 TS7 Host 对多项目、缓存、崩溃恢复和权限场景全部通过。

## 必须补齐的验证矩阵

迁移前不能只跑 tsc。至少需要：

1. schemaBuilder：实体、关系、动作、枚举、i18n、非法类型、重复定义、跨包 import。
2. tscBuilder：普通/增量/watch、noEmit、declaration、sourceMap、path alias、emit-injection-types。
3. 虚拟文件：Render、WXML/XML、LESS/SCSS、组件复用、多项目根、严格 rootDir、依赖包源码跳转。
4. 编辑器操作：首次打开、切换文件、completion、hover、definition、diagnostics、编辑后刷新、缓存淘汰、TS server 重启。
5. 性能：cold start、warm query P50/P95、批量 Checker 查询、Snapshot 更新、多个项目同时打开。
6. 失败路径：snapshot disposed、API server 崩溃、mapper 权限关闭、workspace 不信任、外部进程不可执行、循环 module resolver。

## 最终判断

TS7.1 可以覆盖 Oak 的“语义能力”，但不能覆盖 Oak 当前的“宿主接管方式”。因此：

- **可以迁移**：AST 识别、普通遍历、factory/printer、Program/Checker 查询、诊断、emit、模块解析、Snapshot 文件层。
- **需要重构**：虚拟文件 CompilerHost 注入、Render/component reuse 派生 Program、declaration injection、watch/incremental、path alias emit rewrite。
- **不能原样迁移**：TS5 ts.transform transformer contract、createWatchCompilerHost/createWatchProgram callback 链、ts.server.Project/LanguageService proxy 插件。
- **当前不应做**：直接把 Oak 两个仓库的 TypeScript 版本改成 7.1，或用几个兼容类型声明掩盖 API client、Snapshot 和编辑器协议差异。

TS7.1 stable 且 VS Code 对 typescript/vscode API 的最低版本、权限和发布契约明确后，再依据阶段 A-D 的 golden/Host/性能结果决定是否切换生产链。当前最佳工程决策是保持 TS5.9.3 稳定路径，同时让 TS7 adapter 持续积累可证明的迁移面。

# Oak WeChat MP XML 迭代历史

## 文档范围

本记录描述与 Oak 小程序 XML/WXML 工具链直接相关的演进，包含两条线：

1. Oak CLI 中从 WXML 编译器、资源处理和构建检查演进出来的基础设施。
2. 2026 年从 metadata 提示逐步演进为 TypeScript 驱动的 VS Code 编辑器扩展，并在 2026-07-18 拆分为独立项目 `oak-assistant-new`。

提交号来自同级 `oak-cli` 仓库；独立项目迁移提交来自本仓库。早期编译器提交不一定修改编辑器代码，但它们定义了插件必须理解的 Oak WXML 语义，因此保留在历史中。

## 总览

```text
WXML 解析入口
    -> Oak 编译器 / wxml-loader / 资源与 i18n 注入
    -> metadata、共享 template-checks、native component catalog
    -> VS Code metadata 补全与结构诊断
    -> 虚拟 TSX + source map + tsserver plugin
    -> build diagnostics 与编辑器诊断统一映射
    -> 独立 oak-assistant-new 项目和可安装 VSIX
```

## 阶段一：WXML 编译基础（2022-04 至 2024-10）

这一阶段尚未形成现在的 VS Code 智能插件，但建立了插件依赖的路径、资源、i18n、Oak 注入和 WXML 语义基础。

| 日期 | 提交 | 迭代内容 |
| --- | --- | --- |
| 2022-04-23 | `4e8762e` | 增加 WXML 解析入口，开始把小程序模板纳入 Oak 构建链。 |
| 2022-04-24 | `9cdbbe9` | 修复 WXML loader 引入问题。 |
| 2022-04-25 | `43190b0` | 引入 `wxml-loader`，形成模板处理入口。 |
| 2022-04-25 | `d3413a4` | 支持微信插件和 `node_modules` 引用。 |
| 2022-05-13 | `7249e30` | 支持页面或组件引用 `@oak-general-business`。 |
| 2022-05-18 | `f58fcae` | WXML loader 根据 `src` 依赖建立资源关系。 |
| 2022-05-26 | `ffb573d` | 移除 `oakValue` 向下传递，收敛模板数据处理。 |
| 2022-05-28 | `b68d238` | 完成一轮 XML 编译链调整。 |
| 2022-06-28 | `8dc9618` | 调整 WXML loader 的处理规则。 |
| 2022-06-29 | `0cca6f6` | 修复插件路径处理。 |
| 2022-07-04 | `7ae72d0` | 调整小程序 webpack 的 TypeScript 检查插件。 |
| 2022-07-12 | `5a8fccc` | 根据 app 配置自动注入 `<oak-message />`。 |
| 2022-07-19 | `3d237b4` | 修复 XML 中 `t` 的 namespace 解析。 |
| 2022-07-25 | `15230cd` | 调整 XML loader。 |
| 2022-12-08 | `abeff20` | WXML 进入“不做常规编译”的兼容阶段，保留必要处理。 |
| 2022-12-12 | `f3dbe25` | 统一 WXML 对 i18n、`node_modules`、`lib`、`src` 的支持。 |
| 2023-08-18 | `0435138` | 补充小程序 XML i18n 编译器支持。 |
| 2023-08-19 | `d76abf3` | 修正 WXML 代码段识别正则。 |
| 2023-11-30 | `b9b1d2d` | 增加 WXML loader 语法错误警告。 |
| 2024-05-14 | `185982a` | 修正小程序 XML 中 `t` 的处理，为后续把编译注入名视为全局变量打基础。 |
| 2024-10-31 | `699a3bc` | 在项目模板中加入 TypeScript CSS Modules 插件，为 LESS 解析和跳转提供基础。 |

## 阶段二：metadata 和插件入口（2026-05 至 2026-06）

### 2026-05-15：构建依赖输出

提交 `f891320` 修复小程序 WXML import 依赖输出，使模板依赖关系可以被后续 metadata 和资源导航使用。

### 2026-06-06：全局组件注入

提交 `972339f` 补充前端全局组件自动注入能力，组件解析不再只依赖页面局部声明。

### 2026-06-09：属性 metadata 和安装命令

提交 `5c53ab8` 是现在编辑器插件的第一个完整里程碑：

- Oak CLI 增加 `installMpXmlPlugin` 命令和 VS Code 配置安装逻辑。
- 构建链开始生成微信原生组件属性目录和 Oak 组件 props metadata。
- `tooling/vscode/oak-wechat-mp-xml` 形成可激活的 VS Code 扩展入口。
- 引入 `xml-props` 及其测试，为组件属性补全和悬浮提供数据源。

同日提交 `d69058c` 补充安装小程序 XML 插件时的 VS Code 配置。

## 阶段三：从单体脚本到可测试分析器（2026-06-21 至 2026-07-16）

### 2026-06-21：能力拆分

提交 `c194fa5` 将原本过重的 `extension.js` 拆为分析器、metadata store、provider 和测试 harness：

- `document-analysis` 统一 WXML、LESS、资源和 Oak 脚本分析。
- `wxml-document` 提取标签、属性、表达式、事件和循环信息。
- `oak-linking` 把模板表达式连接到同级 `index.ts`。
- `template-context`、`completion`、`hover`、`definition` 形成可独立验证的编辑器 provider。
- 加入契约测试，开始用可重复断言替代只观察 UI 的调试方式。

### 2026-07-16：诊断稳定性和标签检查

| 提交 | 结果 |
| --- | --- |
| `fbe046a` | 保留 WXML 比较表达式，避免 `circular="{{hotels.length > 1}}"` 等合法表达式被当成标签或语法错误。 |
| `6158b18` | 稳定 WXML 扩展诊断，隔离文件类型和分析失败路径。 |
| `bcc31a9` | 增加真实 VS Code Extension Host 诊断测试。 |
| `49344e6` | 增加标签成对检查：缺失、错配、多余闭合和不完整标签。 |
| `02ec315` | 分析失败发布可见 fallback diagnostic，解决输出通道有错误但编辑器没有红线的问题。 |
| `fd1bf8b` | 将编译器注入的 `t` 识别为合法全局，避免误报未声明变量。 |

## 阶段四：WXML 语义、样式和资源（2026-07-17）

| 提交 | 结果 |
| --- | --- |
| `d263b87` | 检查 XML 中的静态 class 是否在同级 `index.less` 或 import 链中存在，加入 LESS 解析器和类名诊断。 |
| `7fd1074` | Oak CLI 输出模板符号 metadata，包含 `usingComponents`、data、properties、methods、formData 和范围信息。 |
| `218abe6` | 明确区分 native `Component` 与 `OakComponent`，避免给 lin-ui 等原生组件显示 Oak runtime props。 |
| `2aaf51a` | 增加 class 到 LESS 的定义跳转和悬浮。 |
| `8398509` | 增加 Rainbow Tags，按 XML 嵌套深度装饰标签。 |
| `d6812b8` | 将 WXML 结构、原生属性、LESS、资源和模板检查抽到 Oak CLI 共享层，同时让插件消费同一套检查结果。 |
| `a948ccd` | 所有诊断、悬浮、命令和状态信息加入中英文 i18n，并按 VS Code 语言自动选择。 |
| `a57982f` | 增加嵌套 `wx:for` 作用域跳转、默认 `item`/`index`、变量重名检查和 `wx:key` 字段验证。 |

这一阶段解决了几个典型问题：`room.imageUrl` 能跳到 `wx:for-item="room"`，没有声明时默认使用 `item`/`index`，同作用域重名会给出诊断，`class` 匹配 LESS 时保持普通语法颜色并显示可跳转下划线。

## 阶段五：TypeScript 驱动的模板智能（2026-07-17）

### 2026-07-17：虚拟 TSX 和 tsserver plugin

提交 `a5d27d1` 引入完整的 WXML TypeScript intelligence：

- 新增 `virtualTsx`、`sourceMap`、`componentContext`、`protocol` 和 `tsserverPlugin`。
- WXML 表达式转换成带组件类型、循环词法作用域和 source map 的虚拟 TSX。
- VS Code provider 通过 Oak TypeScript plugin 请求补全、悬浮、定义和诊断。
- 同级 `index.ts` 的 data、methods 和 properties 可以直接参与模板提示。

提交 `ceb7d59` 修复并恢复 WXML TypeScript tooling，补齐 Oak component context 和 tsserver 协议。

提交 `548f619` 让虚拟 TSX 根据 TypeScript 推断 Oak/native 组件 props，组件悬浮不再只依赖 metadata 表格。

## 阶段六：编译期 TypeScript 和兼容性（2026-07-17 至 2026-07-18）

### 2026-07-17：build diagnostics

提交 `362bb9a` 把虚拟 TSX 诊断接入 Oak CLI build：

- build 生成虚拟 TSX 并调用 TypeScript diagnostics。
- 通过 source map 将错误映射回原始 XML/WXML。
- 输出样式尽量对齐 Oak `tscBuilder`，不把虚拟文件路径直接暴露给用户。

### 2026-07-18：TypeScript 7 fallback

提交 `52fd869` 检测 TypeScript 7 和 tsgo：

- TypeScript 6 及以下启用 tsserver plugin。
- TypeScript 7 弹出中英文警告，提示切换到 TypeScript 6 或更低版本并重启 VS Code。
- TypeScript 7 下保留 metadata/native component completion、hover、基础 WXML 诊断和格式化。
- fallback 模式不写未经检查的虚拟 debug artifact。

## 阶段七：格式化和调试产物（2026-07-18）

提交 `62864c4` 完成当前编辑器能力闭环：

- XML/WXML 文档格式化 provider。
- 最大行宽配置和长属性列表换行。
- `oak.wechatMpXml.debug.enabled` 配置。
- 在 `node_modules/.cache/oak-mp-debug` 输出保持原始目录结构的虚拟 TSX 和 source map。
- source map 包含标准 mappings、原始 source content 和 `x_oakMappings` 可读映射。
- 增加格式化、debug artifact、TypeScript 映射和 Extension Host 回归测试。

## 阶段八：拆分为独立项目（2026-07-18）

本仓库初始提交：

| 提交 | 结果 |
| --- | --- |
| `caebc20` | 初始化 `oak-assistant-new` Git 仓库和 `main` 分支，迁移 73 个插件源码、测试、语法、语言包、tsserver plugin 和打包脚本。 |

独立项目初次迁移时新增了：

- `scripts/sync-oak-cli-runtime.js`：当时用于同步 Oak CLI 虚拟 TSX 与共享 WXML/LESS 运行时；这一临时方案随后被 peer/workspace dependency 和 `lib/vscode/wechatMpShared` 公共编译产物取代。
- `scripts/package-vsix.js`：在临时 staging 目录中生成可独立安装的 VSIX；后续迁移为 `scripts/package-vsix.ts`，由 `tsc` 编译后执行。
- `OAK_CLI_ROOT`：允许开发环境指定其他 Oak CLI 路径。
- `OAK_VSCODE_EXECUTABLE`：允许测试指定固定 VS Code 可执行文件。
- `OAK_MP_XML_EXTENSION_PATH`：允许 Extension Host 直接加载已安装 VSIX 目录。
- 独立契约测试和真实 Extension Host 测试。

初次迁移后，编辑器项目不再把 Oak CLI 的整个源码树作为运行依赖，但仍保留了 `oak-cli-lib` 最小同步副本。它解决了 VSIX 独立安装问题，同时带来了双源同步和缓存陈旧风险。

## 阶段九：改为 Oak CLI peer/workspace dependency（2026-07-18）

在独立仓库完成后，依赖边界再次收敛：

- Oak CLI 正式导出 `@xuchangzju/oak-cli/wechat-mp/runtime`、`wechat-mp/runtime/*`，以及 `native-components`、`less-classes`、`template-checks`、`wxml-tags` 四个明确的 `wechat-mp/shared/...` 入口。
- 插件通过编译后的 `dist/oak-cli-resolver.js` 优先解析当前工作区的 `node_modules/@xuchangzju/oak-cli`。
- 本地开发支持同级 `../oak-cli`，特殊目录支持 `OAK_CLI_ROOT`。
- 删除 `oak-cli-lib`、`sync-oak-cli-runtime.js`、postinstall 和测试前同步步骤。
- VSIX 不再携带约 39 MB 的完整 Oak CLI runtime/命令行副本，也不会把完整 Oak CLI 发布包打进扩展；当前发布流程只 staging 公开的精简编译 runtime 快照。
- 新增真实 workspace `node_modules` peer dependency 和公开导出契约测试。

这一调整消除了 runtime 双源问题。Oak CLI 继续是编译期 metadata、build diagnostics 和共享分析器的唯一权威来源，插件只消费它的公开包接口。
当前开发环境仍优先读取 workspace/sibling Oak CLI；发布 VSIX 时只 staging 公开的编译 runtime 和共享 WXML/LESS/native 数据快照，不携带完整 Oak CLI。

## 阶段十：生产代码 TypeScript 化（2026-07-18）

在独立项目和 peer/workspace dependency 稳定后，生产代码完成 TypeScript 化：

- `extension.ts`、`oak-cli-resolver.ts`、`src/**/*.ts` 和 `typescript-plugin/index.ts` 成为唯一维护源码。
- VSIX staging 脚本迁移为 `scripts/package-vsix.ts`，由同一套 `tsconfig.json` 编译。
- `npm run build` 先清理 `dist/`，再调用 `tsc`，避免已删除的旧 JavaScript 模块残留。
- VS Code 主入口加载 `dist/extension.js`；tsserver plugin 在开发环境解析编译后的 `dist/typescript-plugin/index.js`，发布包则复制为独立的 `index.js`。
- 契约测试和 Extension Host harness 也迁移为 TypeScript；Node 只执行 `dist/extension.test.js`、`dist/test/**/*.js`，正常和 TypeScript 7 fallback Extension Host 均覆盖编译产物。
- 后续进一步将静态 CommonJS `require()`/`module.exports` 全部改为 ES Module `import`/`export`；`createRequire` 只用于同步动态加载，tsserver plugin 的 `export =` 只用于 VS Code callable module 协议。
- 增加模块风格契约测试，生产 TypeScript 出现静态 CommonJS 写法时直接失败。
- 生产编译配置开启 `strict` 与 `noImplicitAny`，补齐扩展、分析器、provider、Oak resolver、tsserver service 和 VS Code 边界的参数类型；测试 mock 单独使用 `tsconfig.test.json`，不再让动态 harness 降低生产类型检查强度。

## 当前验证基线

截至插件 `0.0.32` 当前工作树：

- 170 个契约/单元测试通过，包含原生组件属性类型/枚举/事件、componentGenerics default/true、ES Module 源码风格、生产 `any` 门禁、Oak CLI workspace dependency 和已安装 VSIX tsserver plugin 布局解析。
- 正常 TypeScript Extension Host 通过。
- TypeScript 7 fallback Extension Host 通过。
- 从真实安装 VSIX 目录加载并通过 Extension Host 测试。
- `tsc` 编译通过，且 VSIX staging 只包含编译后的 `dist` JavaScript 和已编译的 tsserver plugin。
- VSIX 生成、安装和运行时文件包含校验通过。

后续新增能力应继续在 `progress.md` 和 `task_list.md` 更新状态，并为每个用户可见行为增加契约或 Extension Host 回归测试。

## 阶段十一：属性语言服务完善和能力文档化（2026-07-18）

当前 `0.0.31` 迭代补齐了标签属性开发体验：

- metadata 和 TypeScript completion 合并，OakComponent 使用真实 TypeScript 类型，native component 保留官方属性详情。
- 原生属性候选显示类型，枚举属性和 boolean 属性支持值补全，未闭合引号也能工作。
- 注册 `=`、单双引号等触发字符，让属性值候选更接近输入时即时提示。
- 标准 `bindtap`/`catchtap`、冒号自定义事件和原生 `eventhandle` 属性都按函数语义处理。
- 原生专属事件如 `bindgetphonenumber`、`bindchooseavatar`、`bindload`、`binderror` 参与语义 token、事件处理器补全和类型服务。
- `completionDetails` 通过 Oak CLI tsserver plugin 按需取得 TypeScript 候选详情，避免一次性生成庞大属性表。
- 修正 debug 测试对新型 `SourceContextFramework`/`SourceContextCustom` 输出的契约预期。
- 新增 `docs/capabilities.md`，集中记录运行范围、所有编辑器能力、Oak CLI 协作、配置、协议、边界、测试和后续维护规则。

完整能力清单以 [`docs/capabilities.md`](capabilities.md) 为准；本历史文件保留演进背景，`README.md` 保留安装和快速使用说明。

## 阶段十二：componentGenerics/default 抽象节点类型支持（2026-07-18）

当前 `0.0.32` 迭代补齐了微信小程序抽象节点分析：

- `index.config.ts/js` 的 `mp.componentGenerics` 和传统 `index.json.componentGenerics` 进入组件配置解析链路。
- `true` 抽象节点进入当前模板标签作用域，不伪造未知 props。
- `{ default: '...' }` 复用 `usingComponents` 的相对路径、`@project`、Oak 包 alias 和包解析逻辑。
- default 组件进入虚拟 TSX descriptor；OakComponent 直接导入真实 TypeScript 类型，native Component 复用静态属性/事件扫描。
- metadata 的 `usingComponents` 作用域与同级静态配置合并，避免 build metadata 没记录 generic 标签时把它过滤掉。
- Oak CLI build 的 XML 属性检查、metadata 和虚拟 TSX 同步使用 generic default，避免编辑器正确而构建漏检。
- 先新增真实 Extension Host 红灯测试，再实现并验证；便携 fixture 和 `oak-general-business/userEntityGrant/claim/index.xml` 的 `ueg-picker -> ./ubPicker/index.ts` 均通过。
- 契约测试增至 170/170。

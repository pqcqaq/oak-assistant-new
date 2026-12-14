# Oak Assistant (oak-team)

Editor support for the [Oak Framework](https://oak.51mars.com/) in VS Code and Zed.

[中文说明](#中文说明) | [English Overview](#english-overview) | [Zed setup](adapters/zed/README.md) | [Oak 框架文档](https://oak.51mars.com/)

## 中文说明

Oak Assistant 是专为 [Oak 框架](https://oak.51mars.com/) 应用和业务组件库开发的 VS Code 与 Zed 插件。它从 `index.ts` 的 `OakComponent` 推导各平台 Render 的 `props`，并用同一份组件定义检查小程序模板中的数据及方法。它还提供 `src/entities/*.ts` 实体诊断、LESS/SCSS 及 i18n 检查与跳转。普通 XML 或 React 项目无需启用 Oak 服务。

VS Code 扩展市场 ID 为 `oak-team.oak-assistant-new`，显示名为 `Oak Assistant (oak-team)`，源码版本为 `4.2.0`。VSIX 内置与发布时一致的 Oak CLI 编译 runtime；安装后的编辑器不会动态依赖用户机器上的 Oak CLI 版本。

### 当前版本重点

- 支持从业务包发布的 `src/components/**/index.ts` 递归复用 Oak 组件源码，同时保留消费项目自己的 Render、XML/WXML、config、style 和 locales。
- Render 合同虚拟文件始终位于消费组件目录，最终复用源码只用于定义跳转、source map 和诊断，不会因依赖包路径越过消费项目的 `rootDir`。
- 支持 Web/Native Render props 注入并保留 `data/properties` 的显式命名类型，同时提供 LESS/SCSS 类型与作用域、i18n 诊断和 hover、实体 Schema 诊断、WXML `wx:key`/标签/资源检查，以及 `Create OakComponent`。
- TypeScript 6 及以下使用原来的 tsserver plugin；TS7.1 使用编辑器同一进程的异步 SDK 完成 Oak 类型分析，不启动额外的 TS5 或 TS7 服务。

## English Overview

Oak Assistant brings [Oak Framework](https://oak.51mars.com/) support to VS Code and Zed. It reads `OakComponent` in `index.ts` to infer Render props and check Mini Program bindings against the same data and methods. See the [Zed setup guide](adapters/zed/README.md) for project settings and a working example. The Explorer commands below are specific to VS Code.

The VS Code extension ID is `oak-team.oak-assistant-new` and its display name is `Oak Assistant (oak-team)`. The current version in this repository is `4.2.0`. The VSIX bundles the Oak CLI compiler runtime instead of loading it from the workspace.

Current capabilities include recursive source reuse from published `src/components/**/index.ts`, precise Web/Web PC/Native/Desktop Render contracts with explicit `data`/`properties` aliases preserved, LESS and Sass selector scopes, locale diagnostics and JSON navigation, SchemaBuilder-style entity diagnostics, WXML `wx:key` and tag/resource checks, the guided `Create Oak Component` command, and an Explorer migration command that converts legacy page `index.json` files into typed `index.config.ts` files without deleting the source JSON, plus an Explorer command that splits a TypeScript module into web/mp/native/backend platform files under either a barrel directory or a flat-suffix layout while preserving type checking. Reused Render contracts are generated beside the consuming wrapper, while definitions and source maps still target the final reused source.

TypeScript 6 and earlier use the existing tsserver plugin. Native TS7.1 uses the editor's own process and async SDK for Oak Render, template, style, i18n and entity analysis; no TS5 or additional TS7 server is started. See the detailed Chinese sections below for configuration, testing and limitations.

## 安装 / Installation

在 VS Code Marketplace 搜索 `Oak Assistant (oak-team)`，或执行：

Search for `Oak Assistant (oak-team)` in the VS Code Marketplace, or run:

```powershell
code --install-extension oak-team.oak-assistant-new
```

安装或升级后执行 `Developer: Reload Window`。原生适配最低为 TS7.1，并要求扩展提供匹配 SDK 和 middleware API；TS5/TS6 编辑器继续使用原来的注入入口。项目的构建版本不会被自动修改。

After installing or upgrading, run `Developer: Reload Window`. The native integration requires TS7.1 or newer with a matching SDK and middleware API. TS7.0 shows an upgrade notice; project compiler versions are not changed automatically.

## oa 常驻检查服务

在助手仓库中安装依赖并构建相邻的 `../oak-cli` 后，用 Node.js 22.20 或更高版本执行 `npm run build:cli` 和 `npm link`。前者用原生 TS7 编译 CLI，后者将 `oa` 链接到当前源码仓库。也可以直接运行 `node dist/src/cli/oa.js --help`。更新助手后请重新构建并重启已运行的服务。

在 Oak 业务项目根目录执行以下命令。

```sh
oa start .
oa alive .
oa diagnose src/components/login/web.pc.tsx --json
oa diagnose src/components/login/index.xml
oa logs . --tail 20
oa logs . --err --f
oa stop .
```

- 启动时依次检查 `oak.config.ts` 和 `node_modules`。先在业务项目执行 `npm i`。除帮助外，所有操作都要求先启动服务。重复启动会复用同一进程。进程异常退出后再次运行 `oa start .` 即可恢复。
- 每个项目使用一个后台服务和一个原生 TS7 语言服务。Windows 使用命名管道，其他系统使用 Unix 域套接字。`node_modules/.cache/oak-assistant-cli/` 下的 `pid` 和 `service.log` 分别记录进程号和日志。服务通过本地连接确认存活，停止时不会直接杀死 PID 文件指向的进程。多个客户端可以同时连接，文件操作依次执行。日志默认显示最近 100 行，`--err` 筛选错误，`--f` 或 `-f` 持续跟随，按 Ctrl+C 退出跟随。
- 文件命令从目标文件向上查找最近的 `oak.config.ts`。`diagnose` 读取已保存的文件，使用助手的 TS7 和 Oak 语言服务检查 TS/JS、TSX/JSX、实体、Render、XML/WXML/AXML，包含关联的样式和翻译引用。JSON/JSONC、LESS/WXSS/ACSS 提供语法检查，SCSS/Sass/CSS 使用 Sass 编译检查。无法识别的文件会明确报错。不会启动 VS Code、其他编辑器扩展或项目构建。共享的模板解析和多平台转换代码仍使用仓库中的 TypeScript 语法解析库。
- AI 可先执行一次 `oa start .`，每次保存后运行 `oa diagnose <文件> --json`。标准输出包含 `file` 和 `diagnostics`，范围使用 LSP 的从零开始的 UTF-16 行列，普通文本输出从 1 开始。退出码 `0` 表示没有错误（可能有警告），`1` 表示存在错误诊断，`2` 表示命令未成功执行，原因写入标准错误。单文件检查不覆盖未请求的文件。

服务运行期间还可以生成组件和转换多平台文件。`--dry-run` 只列出计划，去掉后写入磁盘。

```sh
oa create src/components/login --platforms webPc,miniProgram --dry-run
oa create src/pages/user/list --entity user --list --platforms webPc,native,desktop
oa transfer src/utils/session.ts --platforms web,mp,native,backend --layout directory --dry-run
```

`create` 默认为虚拟组件和 `webPc,miniProgram` 两端。指定 `--entity` 后默认为 Single，附加 `--list` 切换到 List。`transfer` 默认选择 `web,mp,backend` 和 `directory`，也支持 `--layout flat`。目录模式会将原文件移入同名目录并改写相对导入。两条命令复用编辑器的生成与冲突检查逻辑。

Zed 和 `oa` 首次启动时按需下载 TS7，并共用用户级缓存。可用 `oa ts version` 查看当前默认版本和配置文件路径，或用 `oa ts open` 打开缓存。详见 [TS7 运行时配置与管理命令](docs/ts7-runtime-management.md)。

## 能力边界

插件和 Oak CLI 的职责分成两层：

| 层 | 负责内容 | 运行位置 |
| --- | --- | --- |
| Oak CLI | WXML/XML 与 Render 编译期检查、组件源码复用、props/LESS/SCSS/i18n 类型合同、原生组件数据、metadata、虚拟 TSX 和 source map | `oak-cli` 构建流程及 VSIX 内置 runtime |
| oak-assistant | VS Code 语言服务、实体诊断、补全、悬浮、跳转、格式化、语义着色、Rainbow Tags、组件创建和 tsserver plugin 接入 | VS Code Extension Host |

扩展把构建时选定的 `@xuchangzju/oak-cli` runtime 直接打包进 VSIX，并且运行时只从扩展自身的 `node_modules/@xuchangzju/oak-cli` 读取公开导出；不会读取用户项目、同级 checkout、全局安装或 `OAK_CLI_ROOT`。VSIX 快照包含编辑器所需的 WXML、Render、componentReuse、LESS/Sass、i18n、source map 和原生组件数据，不包含完整 CLI 命令行实现。

## 模板分析范围

扩展只把以下文件当作 Oak 小程序模板处理：

- `src/pages/**/index.xml`
- `src/pages/**/index.wxml`
- `src/components/**/index.xml`
- `src/components/**/index.wxml`
- `src/**/*.wxml`

文件可以被 VS Code 识别为 `xml`、`html` 或 `wxml`。普通 XML 文件仍可使用格式化能力，但不会被当作 Oak 模板进行 TypeScript 语义检查。

## 已实现能力

### 右键创建 Oak 组件

- 在资源管理器的 Oak 项目 `src/components/**` 或 `src/pages/**` 文件夹上右键，选择 `oak-assistant：创建 Oak 组件`。
- 创建流程依次选择相对组件路径、关联实体和一个或多个平台；只有关联真实实体时才继续选择 Single/List，虚拟组件会直接跳过节点类型。组件路径支持 `mobile/upsert` 形式，并生成 `MobileUpsert` 这样的 Render 函数名。
- 实体候选首项为虚拟组件；其余候选来自右键所在项目的 `src/entities`，以及该项目 Oak 业务依赖递归提供的 `src/es/lib entities`。多项目工作区按最近项目根隔离，不会混入相邻项目实体。
- Web PC 生成 `web.pc.tsx` 与 `web.pc.module.less`，小程序生成 `index.xml` 与 `index.less`，Native 生成 `render.native.tsx` 与 `render.native.scss`，Desktop 生成 `render.desktop.tsx` 与 `render.desktop.module.less`。公共 `index.ts`、`index.config.ts` 只生成一次；页面使用 `CreatePageConfig`，组件使用 `CreateComponentConfig`。所有组件和页面都会生成 `locales/zh_CN.json`、`locales/en_US.json`，示例 Render/XML 通过 `t('title')` 使用对应文案。
- 目标路径必须保持在当前 `components/pages` 根内；目标目录已存在时不会覆盖或合并任何文件。

### 迁移旧页面 index.json

- 在 Oak 项目 `src/pages/<namespace>/**/index.json` 文件上右键，选择“转换为config.ts”，插件会在同目录创建 `index.config.ts`，原 `index.json` 保持不变。
- 历史 `path` 转换为 `route.path`，`enablePullDownRefresh` 保留为页面配置的兼容顶层字段，其余 `usingComponents`、导航栏、抽象节点和其他微信页面配置统一放入 `mp`。
- 非页面 JSON、namespace 根配置和 `src/components` 下的组件 JSON 不显示该菜单；同目录已有 `index.config.ts` 时不会覆盖。

### 转换为多平台写法

- 在 Oak 项目 `src` 下的 `.ts`/`.tsx` 文件上右键，选择“转换为多平台写法”，依次多选 Web/小程序/Native/Backend 目标平台并选择“目录结构”或“文件平铺”布局。
- 目录结构生成 `foo/index.ts` 桶文件及 `foo/index.web.ts`、`foo/index.mp.ts`、`foo/index.native.ts`、`foo/index.backend.ts`；`index.ts` 供 TypeScript 检查和 backend 构建使用，选择 Backend 时从 `index.backend` 导出，否则按 Web > 小程序 > Native 顺序从第一个选中平台导出。
- 目录结构会把原文件移入子目录，源文件中的相对导入（`./x`、`../x`）会自动补一级 `../` 以保持可解析；平铺布局和就地转换 `index.ts` 不会改写导入。
- 文件平铺在原文件旁生成 `foo.web.ts`、`foo.mp.ts`、`foo.native.ts`；选择 Backend 时原实现写入 `foo.backend.ts` 并把 `foo.ts` 改写为桶文件，未选择 Backend 时保留原文件。
- 生成前会显示文件清单，生成后可在提示条中撤销；目标文件已存在时只提示错误，不会覆盖。

### WXML/XML 语言体验

- WXML 语言注册、XML/HTML 注入语法和中性的 Mustache 大括号语法。
- 微信原生组件完整目录的标签、属性、属性类型、枚举/布尔值补全、悬浮说明和官方文档链接。
- `wx:if`、`wx:elif`、`wx:else`、`wx:for`、`wx:for-item`、`wx:for-index`、`wx:key` 等指令的补全、悬浮和语义颜色。
- `bind*`、`catch*`、`mut-bind:*`、`capture-bind:*`、`capture-catch:*` 事件属性的补全、函数语义 token 和文档说明。
- 当前模板 `usingComponents` 中 Oak 组件和微信组件的标签补全。
- `componentGenerics` 抽象节点标签补全；存在 `{ default: '...' }` 时，使用默认组件的真实 TypeScript props 提供属性补全、悬浮、诊断和定义跳转。支持 `index.config.ts/js` 与传统 `index.json`。
- 接受标签补全后自动插入对应闭合标签，并把光标放在标签内容区域。
- XML/WXML 嵌套格式化、长属性列表换行、缩进和 CRLF 保留。
- Rainbow Tags：同一嵌套深度使用低饱和度颜色，XML 与 WXML 均支持。

### 结构和资源诊断

- 标签缺失、错配、多余闭合标签和不完整标签检查。
- `wx:else`/`wx:elif` 兄弟节点关系检查。
- `wx:for` 作用域检查，默认变量 `item`/`index`，以及自定义 `wx:for-item`/`wx:for-index` 的词法跳转和重复声明诊断。
- `wx:key` 是否存在、是否为合法字段，以及是否能从循环项类型中访问的字段检查。
- `class="..."` 静态类名检查，解析同目录 `index.less`、相对 `@import`、`node_modules` LESS 和生成的选择器；支持跳转、悬浮和已解析类名的实线链接装饰。
- `<image src="./...">`、`<import src="...">`、`<include src="...">`、`<wxs src="...">` 等相对资源跳转和缺失文件诊断。
- `<template name>`、`<template is>` 及 import/include 模板符号的定义跳转。
- 诊断、日志、状态提示和命令提示均通过 `locales/zh_CN.json` 与 `locales/en_US.json` 本地化；VS Code 中文变体统一使用中文，其他语言回退到英文。

### OakComponent 与 TypeScript 智能能力

- 读取 Oak CLI 生成的 `wechat-mp-component-props.json`，区分 `OakComponent` 和微信原生 `Component`，避免给原生组件错误追加 Oak runtime 属性。
- 优先使用虚拟 TSX 直接导入当前 `usingComponents` 及 `componentGenerics.*.default` 的组件类型；有 metadata 时读取 Oak CLI 生成结果，没有 metadata 时会从同级 `index.config.*` 或 `index.json` 的静态配置解析组件来源，再交给 tsserver；TypeScript 不可用时保留 metadata/config/native fallback。
- 自定义组件静态属性值直接使用真实 TypeScript props 类型补全；字符串字面量联合会在引号内提供候选并精确替换当前输入，同时保留布尔值和数字字符串的类型转换与诊断。
- 对同级 `index.ts`/`index.tsx` 中的 `properties`、`data`、`methods` 提供模板表达式补全、悬浮和定义跳转；`formData` 会参与源映射和未声明数据检查，formData-only 字段不会被无条件当作稳定 data 补全来源。
- `bindchange="onHotelChange"` 等事件处理器会按函数语义处理，不再显示成普通字符串；事件函数和数据字段都映射回原始 TypeScript 范围。
- 虚拟 TSX 保留嵌套 `wx:for` 作用域、默认 `item`/`index`、`wx:key` 字段访问、Oak 注入的 `t` 和模板全局变量。
- 虚拟 TSX 使用源映射将 tsserver 的补全、悬浮、定义和诊断精确映射回 WXML。
- 本地组件可通过 `import OakComponent from '@oak-general-business/components/...'; export default OakComponent;` 复用依赖组件逻辑，并在同目录自定义 Web、Web PC、Native、Desktop Render 或 XML/WXML。插件内置的 Oak CLI runtime 会递归读取依赖包发布的 `src/components/**/index.ts`，展开到最终 `OakComponent({...})`，并重写为稳定的相对或包模块 import；中间复用壳不参与合同，当前组件继续使用自己的 Render、XML、config、style 和 locales。省略类型的 Render `props` 以及 XML/WXML 上下文都能获得精确 hover、补全、诊断和定义跳转。
- 标准 Oak Render 中默认导入的 `*.less` 会注入为精确 CSS Module 类型；递归 `@import` 会按最近 TypeScript 项目的 `baseUrl` / `paths`（含 tsconfig `extends`）解析。`Styles.container` 与静态 `Styles['article-selected']` 共享 TypeScript 原生补全、hover、缺失 class 诊断、JSX 祖先作用域和 Ctrl+点击 LESS 定义，动态索引不伪造 class。虚拟类型保留 compound selector、后代/直接子代/相邻兄弟/普通兄弟、`:is/:where/:not/:local/:global` 和 Fragment/条件 JSX 结构；父 scope 使用 interface 继承，同时条件使用交叉类型，互斥条件使用联合类型。连字符 class 同时提供与 Vite 一致的 camelCase 属性并保持精确 LESS 跳转。
- `render.native.tsx`、`render.ios.tsx` 和 `render.android.tsx` 中默认导入的 `.scss` / `.sass` 会先经 Dart Sass 真实编译，再注入为精确 Native 样式模块；变量、partials、`@use`、imports 和项目路径别名均参与分析。每个可导出的独立 class 返回 `ViewStyle & TextStyle & ImageStyle`，可直接用于 React Native `View`、`Text`、`Image` 的 `style`，并提供 class 补全、声明 hover、缺失诊断、SCSS 定义跳转和依赖变更刷新。
- TypeScript 6 及以下启用原有 Oak tsserver plugin；TS7.1 使用编辑器同一语言服务进程的异步 SDK，TS7.0 仅提示升级，不启动隐藏的旧版服务。

### Entity Schema 即时诊断

- TypeScript 项目会把所属 Oak 项目下直接的 `src/entities/*.ts`/`*.tsx` 加入分析；没有 tsconfig 的文件夹也通过 tsserver `getExternalFiles` 发现实体文件。
- 诊断覆盖 Schema 缺失和继承形式、循环/多继承冲突、属性和反向指针、Action/State/ActionDef、Relation、entityDesc/locale、索引、继承元数据、系统保留名称及反向数组目标。
- 同一实体的独立问题会一次返回为多条 `TS9300`–`TS9327` 诊断，不沿用 schemaBuilder 的“首错即停”；分析器内部异常使用 `TS9399` 显示在文件首部。
- 依赖包的 `Schema as Alias` 继承会通过当前 TypeChecker 继续解析；ActionDef 自动产生的状态属性、Oak 固有索引字段和 diamond 继承均按 schemaBuilder 行为处理。
- 等价继承的 ActionDef 状态字段按枚举值去重；`string[]`、本地值对象数组等 `T[]` 作为普通存储属性，只有元素实际解析到实体 `Schema` 时才作为反向关系。普通反向关系目标不要求声明动态 `entity/entityId` 指针。
- 每条诊断使用 source `oak-assistant`，范围落在实体名、属性、继承项、ActionDef、locale/index 字段等实际节点；中英文消息随插件 locale 切换。
- 每个 tsserver Program 按 Oak 项目根隔离，并按 `Program + projectVersion + locale revision` 缓存。打开父目录或多项目 workspace 时不会把另一个项目的实体、locale 或继承关系混入当前项目。
- 这项能力只读取源码，不调用或修改 schemaBuilder，也不写入生成目录；`make:domain` 仍是最终生成和编译验证。TS7.1 使用同一套 Oak 实体检查规则，通过异步 SDK 获取跨文件符号，不以普通 TypeScript 诊断代替 Oak 实体检查。

### Render i18n 检查

- 对当前打开的 `web.tsx`、`web.pc.tsx`、`web.mobile.tsx`、`render.native.tsx` 等标准 Oak render 检查标识符 `t(...)`；不会把普通对象的 `helper.t(...)` 当作 Oak 翻译调用。
- 对当前打开且可识别为 `OakComponent(...)` 的组件 `index.ts`/`index.tsx` 检查 `this.t(...)`；普通 TypeScript 文件和其他对象的 `.t(...)` 不会误报。
- XML/WXML 也是 render 输入。模板中的 `{{t('key')}}` 会在虚拟 TSX 中以 `ctx.t(...)` 复用同一检查器，诊断范围再精确映射回原模板。
- 支持组件同级 locale、`common::key` 公共 namespace 和 `entity:key` 实体 locale；静态字符串、字符串字面量联合、模板字符串、字符串拼接和 placeholder 参数均会检查。
- 在 `t('...')`、`this.t('...')` 和 XML/WXML 模板翻译调用内提供 key 候选；本地 key 直接补全，共享 locale 与实体 locale 按 `namespace::` / `entity:` 前缀分层加载，未闭合字符串在编写过程中也能继续补全。
- 缺失 key、无法静态确定的 key 或 placeholder 参数问题以 warning 显示；鼠标悬浮 `t(...)` 的静态 key 参数会逐行显示 `zh_CN`、`en_US` 等已有语言值，每行可点击跳转到对应 JSON 字段。
- 静态 key 参数默认显示与 LESS class 相同的实线下划线；`t` 函数本身保持 TypeScript 默认 hover，Ctrl+点击 key 可跳转到各语言 JSON 定义，动态或缺失 key 不显示伪链接。
- 诊断只针对当前打开的 render、template 或 OakComponent 入口计算，并按 tsserver Project、源码版本和 locale 文件签名缓存；在父目录同时打开多个 Oak 项目时不会串用其他项目的 locale。

### Oak CLI 编译期能力

Oak CLI 与插件共享同一套公开编译模型，编辑器和构建检查保持一致：

- 输出组件属性和模板符号 metadata 到 `node_modules/.cache/oak-cli-wechat-mp-props/wechat-mp-component-props.json`。
- 对 XML/WXML 做原生组件属性、标签结构、循环作用域、`wx:key`、LESS 类名、资源引用和模板关系检查。
- 生成虚拟 TSX 并运行 TypeScript diagnostics，将错误按 tscBuilder 风格映射回 XML/WXML。
- 为标准 Web/Web PC/Native/Desktop Render 注入 props、LESS/SCSS 和 i18n 类型检查；`--emit-injection-types` 可将推导后的 Render contract 写入最终声明文件。
- 对 `import OakComponent from '...'; export default OakComponent;` 递归展开依赖包发布的 `src/components/**/index.ts`，并把虚拟合同放在消费 wrapper 目录，避免跨项目 `rootDir` 诊断。
- `oak-cli build ... --check-style-less` 可在 tscBuilder/Vite diagnostics 中启用与编辑器一致的 Render LESS Module class、嵌套 JSX 作用域及 Native SCSS/Sass 检查；本地函数/箭头辅助组件、普通 JSX helper，以及数组字面量/`push` 中先生成再作为 JSX 子节点插入的元素，会沿静态调用链和所有同函数插入点继承 LESS 作用域；任一可达上下文不满足 selector 时仍会诊断；默认构建不新增该诊断。
- 共享 WXML/LESS/Render 源码位于 Oak CLI `src/vscode`，由 TypeScript 编译到 `lib/vscode`；VS Code 和编译器只通过 `@xuchangzju/oak-cli` 的公开 `lib` 导出复用，内部模块不对外导出。

## 配置

在 VS Code `settings.json` 中配置：

```jsonc
{
  // 可以是相对工作区路径、绝对路径或路径数组
  "oak-assistant.metadataPath": "node_modules/.cache/oak-cli-wechat-mp-props/wechat-mp-component-props.json",

  // 是否在组件标签名上显示完整属性悬浮
  "oak-assistant.hoverComponentTags": true,

  // 是否启用 Rainbow Tags
  "oak-assistant.rainbowTags.enabled": true,

  // XML/WXML 格式化的最大行宽
  "oak-assistant.format.maxLineLength": 120,

  // 输出 WXML/render 虚拟代码和 source map 到 node_modules/.cache
  "oak-assistant.debug.enabled": false
}
```

调试模式会按源文件相对最近 Oak 项目根目录的结构输出文件。WXML 写入 `node_modules/.cache/oak-mp-debug`；非小程序 render 写入 `node_modules/.cache/oak-render-debug`，包含虚拟 render TSX、`index.__oak_render_<platform>_types.ts` 合同、`*.__oak_less_module_*.ts` LESS Module 类型和 render/contract source map。复用组件的合同位于消费组件目录，source map 和定义仍指向最终复用源码。调试文件仅用于查看生成结果，不应提交到 Git。

可用命令：

- `oak-assistant: Reload Metadata`：重新读取 metadata 并刷新所有诊断。
- `oak-assistant: Show Status`：查看当前工作区、组件数量和 metadata 路径。
- `oak-assistant: Show Current Props`：查看光标所在组件的属性来源。
- `oak-assistant: Pick Current Prop`：打开当前标签的属性补全。
- `oak-assistant: Toggle Component Tag Hover`：切换组件标签悬浮详情。

## 本地开发

目录结构要求如下：

```text
oak/
├── oak-assistant-new/
└── oak-cli/
```

安装插件项目自身依赖：

```powershell
npm install
```

本地开发时，插件的开发依赖通过 `file:../oak-cli` 安装，打包脚本会把同级 Oak CLI 的编译产物复制为 VSIX 内置 runtime：

```powershell
npm install
npm test
```

修改 Oak CLI 的 TypeScript runtime 后，先在 oak-cli 执行 `npm run build` 生成最新 `lib`；插件打包脚本会把需要的公开 `lib/vscode` runtime staging 到 VSIX，不需要手工复制源码或运行同步脚本。

## 测试和打包

```powershell
# 契约/单元测试
npm run test:contracts

# 两套 VS Code Extension Host：正常 TypeScript + TypeScript 7 fallback
npm run test:vscode

# 真正加载原生 TS7 扩展，测试 TS5 项目及父目录中的多个项目
$env:OAK_TS7_EXTENSION_PATH = '<TypeScriptTeam.native-preview 扩展目录>'
npm run test:vscode:ts7
# 测试具备 7.1 middleware 的扩展时额外要求 API 存在
$env:OAK_TS7_EXPECT_MIDDLEWARE = '1'
# 同一套测试也可使用多根工作区
$env:OAK_TS7_MULTI_ROOT = '1'

# 真实 VS Code 复杂多项目性能测试（P50/P95/max）
npm run test:performance

# 完整验证
npm test

# 生成 VSIX
npm run package:vsix
```

Extension Host 测试默认使用 VS Code `1.129.0`。可以通过 `OAK_VSCODE_EXECUTABLE` 指定本机 Code.exe；如果已经安装了打包后的扩展，可以通过 `OAK_MP_XML_EXTENSION_PATH` 让测试直接加载安装目录：

```powershell
$env:OAK_MP_XML_EXTENSION_PATH = "$env:USERPROFILE\.vscode\extensions\oak-team.oak-assistant-new-4.1.0"
$env:OAK_VSCODE_EXECUTABLE = 'D:\Develop\Projects\oak\oak-cli\.vscode-test\vscode-win32-x64-archive-1.129.0\Code.exe'
npm run test:vscode
```

性能测试会创建 3 个 Oak 项目、72 个额外组件、144 个 Render 文件和一个包含 5000 个字段的复杂类型，并通过真实 VS Code command/provider 链路统计 XML/WXML、Render TSX、多项目切换、补全、hover、跳转、签名、诊断及缓存刷新的耗时。采样和报告规则见 `docs/performance-testing.md`。

打包：

```powershell
npm run package:vsix
code --install-extension .\oak-assistant-new-4.1.0.vsix --force
```

发布到 VS Code Marketplace 前配置 `VSCE_PAT`，然后执行 `npm run publish:marketplace`。该命令复用与本地打包相同的 staging 流程，先生成完整 VSIX，再以 `oak-team.oak-assistant-new` 身份发布。

VSIX 使用临时 staging 目录，包含扩展运行文件、生产依赖、`@xuchangzju/oak-cli` 公共 WXML/Render/componentReuse/LESS/Sass runtime 快照、语法文件和语言包；完整 Oak CLI、测试、`.vscode-test`、`package-lock.json`、构建脚本和项目进度文档不会进入安装包。无论工作区如何组织，运行时都固定使用该 VSIX 内置版本。

## Zed 支持

[Zed 使用说明与示例](adapters/zed/README.md) · [发布前检查](docs/zed-release.md)。以下脚本用于 GitHub 手动安装，不是官方扩展目录的安装步骤。两种渠道共用 `oak-assistant` ID，请勿混用。

关闭 Zed 后，在本仓库根目录运行 [安装脚本](install/)。首次安装与升级使用相同的命令，无需运行 `npm install`。

- Windows PowerShell 使用 `powershell -NoProfile -ExecutionPolicy Bypass -File .\install\install.ps1`。
- macOS 和 Linux 使用 `sh ./install/install.sh`。
- 所有平台也可单独下载 `install/install.cjs`，执行 `node install.cjs`。

脚本需要 Node.js 和 curl。Windows 使用系统自带的 `tar.exe`，macOS 和 Linux 使用 `unzip`。它从 [GitHub 最新发行版](https://github.com/pqcqaq/oak-assistant-new/releases/latest) 选择与 Node.js 平台及架构匹配的完整 ZIP，校验 SHA-256 后安装。`v4.1.2` 仅发布 Windows x64 包。缺少对应 ZIP 时脚本会列出可用平台并退出。

默认安装到当前用户的 Zed 数据目录。使用自定义 `--user-data-dir` 时，将环境变量 `OAK_ZED_DATA_DIR` 设为同一路径。安装或重装成功后，脚本会移除扩展索引缓存 `extensions/index.json`，Zed 下次启动时会重新扫描已安装的扩展。脚本不修改 Zed 设置。重新打开 Zed，按下方示例合并项目配置。

**样式文件高亮**：Oak 负责定位样式定义，跳转后的着色由 Zed 语言扩展提供。在 Zed 的 Extensions 中安装 `LESS`（`less`）和 `SCSS & SASS`（`scss`），或关闭 Zed 后在本仓库运行 `node install/install.cjs --styles`。该命令只补装缺少的样式扩展，从 Zed 扩展目录下载并校验 SHA-256，需要 `tar`。它不会更新 Oak、覆盖已安装的扩展或修改设置。重启后，`.less`（含 `.module.less`）、`.scss` 和缩进式 `.sass` 应分别显示为 LESS、SCSS 和 SASS。若之前把这些后缀强制关联到了 CSS 或纯文本，请移除对应的 `file_types` 覆盖。

Zed 和 VS Code 共用 Oak 的 Render、模板分析及打包时选定的 Oak CLI runtime。Zed 语言服务器使用一个 TypeScript 7.1 子进程提供普通 TypeScript 请求和 Oak 注入。项目可以继续使用原有 TypeScript 编译配置。

`npm run package:editors` 生成 VSIX 和当前系统架构的 Zed 语言服务器归档。Zed 扩展源码在 `adapters/zed`，用 `cargo +stable build --locked --manifest-path adapters/zed/Cargo.toml --target wasm32-wasip2 --release` 构建 WASM。Rust 扩展按版本从发布附件查找语言服务器归档。本地开发时可将归档解包到测试 profile 的 `extensions/work/oak-assistant/oak-language-server-<版本>-<平台>-<架构>`，并在 Zed 中从 `adapters/zed` 加载开发扩展。

在 Oak 项目的 `.zed/settings.json` 中启用 TS/TSX 接入，并为旧命名的模板设置文件关联。

安装后首次打开项目内的 TS/TSX 文件时，轻量配置检查会确认 `.zed/settings.json` 是否启用了 Oak。如果配置不完整，会提供“立即启用”“取消”“此工作区不再提示”三个选项。只有选择“立即启用”才会通过 Zed 的工作区编辑操作修改 `.zed/settings.json`，保留注释和其他配置供用户确认、保存；不会改动 Oak 项目文件或依赖。语言服务配置会排除配置检查服务和竞争的 TS 服务，以免重复分析。

```json
{
  "file_types": {
    "Oak WXML": ["**/src/components/**/index.xml", "**/src/pages/**/index.xml"],
    "Oak AXML": ["**/src/components/**/index.ali.xml", "**/src/pages/**/index.ali.xml"]
  },
  "languages": {
    "TypeScript": { "language_servers": ["oak-assistant", "!vtsls", "!typescript-language-server", "..."] },
    "TSX": { "language_servers": ["oak-assistant", "!vtsls", "!typescript-language-server", "..."] },
    "Oak WXML": { "semantic_tokens": "combined" },
    "Oak AXML": { "semantic_tokens": "combined" }
  }
}
```

`.wxml` 和 `.axml` 由扩展注册，使用 Tree-sitter 做语法着色，Oak 语言服务补充语义 token。Windows Zed 1.32.0 的真实 Host 测试覆盖 WASM 启动、包内语言服务、Render/LESS 和 WXML 类型诊断。补全、悬浮、跳转和 TS/WXML 语义 token 另由真实 TS7 协议测试覆盖。创建组件、转换旧页面配置和平台迁移通过 [终端或 Zed 项目任务](docs/zed-authoring.md) 执行。VS Code 的右键菜单、QuickPick 和专有装饰仍由 VS Code adapter 提供。

Zed 类型检查按打开的文件加载项目。直接打开包含多个项目的父目录时，仅加载已打开文件所属的 TypeScript 项目及其实际依赖、project references。关闭文件后释放其虚拟类型快照，关闭某项目的最后一个文件后卸载无其他引用的项目。一个共享 TS7 进程保持待命，不主动遍历父目录中的所有项目。Windows 和 macOS 使用 TS7 内置的原生文件监听，避免 LSP 递归监听迫使 Zed 索引被忽略的依赖目录。Linux 保留客户端文件监听，尚未验证与 Windows 相同的性能表现。这个范围约束适用于 Oak 类型服务，Zed 自身的文件树、搜索和 Git 索引仍由编辑器管理。

## 故障排查

### 输出 `Invalid argument` 但编辑器没有红线

先执行 `oak-assistant: Show Status`，确认当前文件命中了 Oak 模板路径，并确认 metadata 文件存在。插件会把分析异常写入 `oak-assistant` 输出通道，并发布 `oak-wxml-analysis-failed` 可见诊断；如果仍无红线，请检查 VS Code 是否加载了新 VSIX 而不是旧版本。

### TypeScript 7 警告

TS7 不加载旧式 tsserver plugin。原生适配采用编辑器当前 TS7.1 SDK 的 `typescript/async`，通过 `API.fromLSPConnection` 连接同一语言服务进程，在派生 Snapshot 中覆盖虚拟 TSX。不会启动 TS5 或第二个 TS7 compiler，也不修改源码缓冲区和项目编译配置。

当前源码已接通 Render props/data/methods、组件源码复用、XML/WXML、LESS/Native SCSS、i18n 和实体诊断。已使用官方 release-7.1 扩展与 TypeScript 7.1.0-beta 运行真实 Host，并从 VSIX 解包目录验证多根工作区、XML-only 启动、未保存内容、定义映射、诊断与补全、重启及 debug。实体正反例逐条对照原检查器的诊断代码、范围和文案。

这次只迁移编辑器分析入口，不升级项目 TypeScript、不迁移 oak-domain 的编译/emit/watch 链。发布包仍保留旧 TypeScript 运行时供 TS5/TS6 编辑器及既有静态解析使用，但在 TS7 模式不会启动旧 tsserver 或建立 TS5 语义 Program。TS7.1 当前是 Beta；上游 SDK/扩展接口版本需要匹配，不能把单个裸原生可执行文件视为完整 SDK。原生补全 API 尚不提供旧 `getCompletionEntryDetails` 的全部导入编辑能力，不能承诺所有 TypeScript 内建语言服务功能一比一相同。

已验证范围不代表旧 Render 推导器、i18n 诊断的每一种复杂语法都与 TS7 逐项等价：实体规则主体共用并对测试 fixture 做了诊断差分；i18n 的 locale 查找/缓存共用，但 TS7 类型分析为异步适配实现；Render 合同目前用真实 fixture 验证主要推导场景，尚未对所有历史推导分支做穷尽差分。TS7 请求也没有完整取消 token，文件变动时采用保守缓存失效。实现链路、详细缺口和已废弃的早期 sidecar 方案见 [`docs/typescript-7.1-compiler-api-audit.md`](docs/typescript-7.1-compiler-api-audit.md)。

最低版本为 TS7.1，TS7.0 不启用隐藏辅助服务。同步 API 在当前 7.1 Beta 中不能连接 LSP pipe，因此不能把旧同步规则简单包一层后声称完成迁移。具体证据和验收清单见 `docs/typescript-7.1-compiler-api-audit.md`。

### XML 第一行提示 tsserver 崩溃

这通常表示同级 `index.ts` 的类型递归或展开过深。诊断会列出可执行的处理建议：为 `formData` 显式声明返回值类型，为 `data`、`properties`、`methods` 和复杂泛型补充明确类型，并减少深层交叉、递归或循环引用。修改并保存 `index.ts` 后重新编辑或打开 XML/WXML；原始 tsserver 错误仍保留在 `oak-assistant` 输出通道中。

### 组件属性没有提示

确认：

1. VSIX 内置的 `@xuchangzju/oak-cli` runtime 必须存在并包含 `wechat-mp/runtime` 和 `wechat-mp/shared/*` 导出；用户项目中的同名依赖不会被读取。
2. 没有 metadata 时，组件所在目录应存在静态 `index.config.ts/js` 或 `index.json`，并在 `mp.usingComponents`/`usingComponents` 中声明普通组件，或在 `mp.componentGenerics`/`componentGenerics` 中声明抽象节点；插件会直接解析相对路径、`@project` 和 `@oak-*` 包别名。
3. 当前组件出现在模板 metadata/config 的 `usingComponents` 中，或属于当前 `componentGenerics`；抽象节点有 `default` 时会导入默认组件类型，没有 default 时只保留抽象标签识别和通用 WXML 能力。
4. OakComponent 类型能从同级 `index.ts` 和组件相对路径解析；若组件只有 WeChat `Component` 的 JS 实现，则至少需要可解析的组件来源或构建 metadata 才能显示完整属性表。

### 虚拟 TSX 与源代码不一致

打开 `oak-assistant.debug.enabled` 后触发对应文件的 TypeScript 检查。WXML 产物位于所属 Oak 项目（向上最近的 `package.json`）的 `node_modules/.cache/oak-mp-debug/`；`web.tsx`、`web.pc.tsx`、`render.native.tsx` 等 render 产物位于同一项目的 `node_modules/.cache/oak-render-debug/`。该目录同时包含可读的 `OakLessType_<classPath>` LESS scope 或 `OakNativeScssType` Native Sass 虚拟类型。map 中包含标准 source map、`sourcesContent` 和 `x_oakMappings` 可读映射；render TSX 指向原 render，普通平台合同指向同级 `index.ts`，复用平台合同则继续映射到最终依赖源码。

## 项目结构

```text
extension.ts                          # VS Code 激活入口和 provider 注册
oak-cli-resolver.ts                   # 从 VSIX 内置 runtime 解析 Oak CLI 公开导出
src/analysis/                         # WXML、LESS、资源和 Oak 模板分析（TypeScript）
src/metadata/                         # oak-cli metadata 读取、缓存和作用域筛选
src/providers/                        # 补全、悬浮、跳转、诊断、格式化、Rainbow Tags、TS
src/support/                          # 路径、工作区、常量、i18n 辅助和 debug 输出
typescript-plugin/                    # VS Code tsserver 组合入口、实体诊断器和独立 i18n loader
scripts/package-vsix.ts               # TypeScript staging 打包脚本
dist/                                 # tsc 生成的运行时 JavaScript（不提交）
syntaxes/                             # WXML TextMate grammar 和语言配置
locales/                              # 运行时诊断和提示的中英文资源
test/                                 # TypeScript 契约测试、Extension Host 测试和回退模式测试
```

仓库内维护的扩展、provider、Oak CLI resolver、tsserver plugin、VSIX staging 脚本和测试全部使用 ES Module 风格的 TypeScript `import`/`export`。生产 `tsconfig.json` 开启 `strict` 与 `noImplicitAny`，所有生产函数参数、回调参数和公共动态边界都必须有可验证的类型；测试 mock 使用独立的 `tsconfig.test.json` 编译，避免动态 VS Code 桩污染生产类型门禁。同步动态加载统一通过 `createRequire` 隔离；tsserver plugin 仅在 VS Code 要求的 callable CommonJS 模块边界使用 TypeScript `export =`。`npm run build` 会先清理 `dist/`，再分别用两个 `tsc` 配置编译生产和测试 JavaScript；Node、VS Code 和 VSIX 最终只执行 `dist/**/*.js`。VSIX staging 会排除 `dist/test` 与 `dist/scripts`，不会把测试或打包工具带入安装包。

## 相关文档

- `docs/capabilities.md`：插件全部能力、架构、协议、配置、诊断、测试、边界和新会话维护上下文。
- `progress.md`：当前实现状态、验证结果和已知边界。
- `task_list.md`：已完成能力、维护任务和后续路线图。
- `docs/iteration-history.md`：从 WXML 编译基础到独立插件迁移的完整迭代历史。

## 许可证

GPL-3.0-or-later，详见仓库根目录的 `LICENSE`。

# Oak WeChat MP XML 进度记录

最后更新：2026-07-18
当前扩展版本：`0.0.26`
当前仓库提交：`caebc20 feat: initialize Oak WeChat MP XML extension`

## 当前结论

插件已经从 `oak-cli/tooling/vscode/oak-wechat-mp-xml` 拆分为同级独立项目 `oak-assistant-new`。编辑器代码、TypeScript server plugin、语法文件、语言包、测试和 VSIX 打包流程已迁移；Oak CLI 继续提供编译期检查、metadata、虚拟 TSX 和共享分析器。

当前验证结果：

- `npm install`：通过。
- `npm run test:contracts`：162/162 通过，包含 config 无 metadata 组件发现、ES Module 源码风格、生产 `any` 门禁、工作区 peer dependency、公开导出解析和已安装 VSIX tsserver plugin 布局测试。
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
- [x] OakComponent 与原生 `Component` 的属性来源区分。
- [x] `usingComponents` 标签补全。
- [x] 标签补全后自动插入闭合标签和内容光标。
- [x] XML/WXML 格式化和最大行宽配置。
- [x] Rainbow Tags，按嵌套深度使用低饱和度颜色。

### WXML 结构和语义诊断

- [x] 开始/闭合标签配对、错配、多余闭合和不完整标签诊断。
- [x] `wx:if`、`wx:elif`、`wx:else` 兄弟关系诊断。
- [x] `wx:for`、`wx:for-item`、`wx:for-index` 的默认变量和词法作用域。
- [x] 嵌套循环的 `item`/`index` 定位和同名作用域重复诊断。
- [x] `wx:key` 必填、语法和循环项属性访问检查。
- [x] `<template>`、`<import>`、`<include>`、`<wxs>` 的属性和相对资源检查。
- [x] 注释、CDATA 和 inline WXS 中的类标签文本不会误报。
- [x] 原始 WXML 比较表达式如 `<`、`>` 不会被错误染红或误解析。

### 样式和资源导航

- [x] `class="..."` 静态类名检查。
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

## 当前边界

1. TypeScript 7/tsgo 目前不能加载 VS Code TypeScript server plugin。插件会保留 metadata/native fallback，但无法提供完整虚拟 TSX 类型能力。
2. 动态拼接的 class 名称只能在静态可推断部分进行 LESS 检查；运行时生成的任意字符串不会被错误猜测。
3. WXML 表达式会转换为 TypeScript 可分析的虚拟 TSX 子集，微信运行时独有的非 TypeScript 语义仍以 Oak CLI 专用检查为准。
4. 完整语言能力要求当前 Oak 工作区安装带 `wechat-mp/runtime` 公开导出的 `@xuchangzju/oak-cli`；VSIX 不再内置复制的 runtime。
5. 旧版 oak-cli 中的插件源码暂时保留，用于兼容现有安装命令和构建链；后续编辑器代码的主维护位置是本项目。

## 下一阶段任务

- [ ] 将 VSIX 发布、版本号更新和 release notes 接入自动化流程。
- [ ] 为 Oak CLI runtime 增加版本契约检查，避免插件和编译器使用不兼容的虚拟 TSX 协议。
- [ ] 在不牺牲 source map 可读性的前提下评估扩展 bundling，降低 Extension Host 加载文件数量。
- [ ] 增加跨工作区、多根 workspace、monorepo metadata 路径的 Extension Host 覆盖。
- [ ] 继续补齐微信官方组件属性和文档目录的增量同步测试。
- [ ] 评估 TypeScript 7 官方 plugin API 稳定后的完整启用方案。

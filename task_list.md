# Oak WeChat MP XML 任务清单

这份清单用于区分已经交付的能力、需要持续维护的契约和下一阶段的工程任务。完成项必须有对应测试或可复现的验证命令；不要只根据 UI 现象勾选。

最后核验：2026-07-18
基线：170 个契约/单元测试、正常 Extension Host、TypeScript 7 fallback Extension Host、真实 `oak-general-business` componentGenerics Host 场景和已安装 VSIX 宿主均已按新的 peer dependency 模型通过。

## P0：已交付能力

### 语言和编辑器交互

- [x] 注册 XML、HTML、WXML 模板语言。
- [x] 提供 WXML grammar、指令和事件语义颜色。
- [x] 提供微信原生组件全量标签、属性类型、枚举/布尔值和事件属性提示。
- [x] 原生组件悬浮区分微信官方来源，不追加 Oak runtime props。
- [x] OakComponent 悬浮显示 TypeScript 来源和类型。
- [x] `usingComponents` 标签补全。
- [x] `componentGenerics` 抽象节点补全，并用 `default` 组件提供真实 TypeScript 属性、悬浮和跳转。
- [x] 标签补全接受后插入闭合标签。
- [x] XML/WXML 格式化。
- [x] Rainbow Tags 和配置开关。

### 诊断、跳转和样式

- [x] 标签成对、缺失、错配、多余闭合和不完整标签检查。
- [x] `wx:if`/`wx:elif`/`wx:else` 兄弟关系检查。
- [x] `wx:for` 默认 `item`/`index` 和自定义作用域检查。
- [x] 同一有效作用域内循环变量重名诊断。
- [x] `wx:key` 字段存在性、语法和类型访问检查。
- [x] class 到 LESS 定义跳转、悬浮和匹配/不匹配视觉区分。
- [x] LESS import、node_modules LESS 和生成选择器解析。
- [x] 相对 `src` 资源跳转和缺失目标诊断。
- [x] template/import/include 定义跳转。
- [x] 分析失败发布可见 fallback diagnostic，并写入输出通道。

### TypeScript 和 Oak CLI

- [x] 虚拟 TSX + source map。
- [x] OakComponent `properties`、`data`、`methods` 提示和定义；`formData` 字段检查是否提前声明在 data 中。
- [x] nested `wx:for` 类型和默认循环变量。
- [x] `wx:key` typed completion/hover/diagnostic。
- [x] native/Oak component props 类型检查。
- [x] build diagnostics 映射到 WXML。
- [x] compiler 注入的 `t` 和 Oak template globals。
- [x] TypeScript 6 及以下 tsserver plugin。
- [x] TypeScript 7/tsgo 警告和回退能力。
- [x] Oak CLI metadata 和共享检查复用。

### 工程、测试和分发

- [x] `zh_CN.json`/`en_US.json` runtime i18n。
- [x] package manifest 中英文 i18n。
- [x] `@xuchangzju/oak-cli` peer/workspace dependency 和 `OAK_CLI_ROOT` 覆盖。
- [x] debug TSX/source map 输出。
- [x] 独立 VSIX staging 打包。
- [x] 生产代码和 VSIX staging 脚本使用 TypeScript，打包前由 `tsc` 编译并只加载 `dist` JavaScript。
- [x] 契约测试和 Extension Host harness 使用 TypeScript，测试命令执行 `dist` 编译结果。
- [x] TypeScript 源码使用 ES Module `import`/`export`；动态加载和 tsserver callable module 边界显式隔离。
- [x] 生产 `tsconfig.json` 开启 `strict` 与 `noImplicitAny`，函数参数、回调参数和公共动态边界均使用可验证接口；测试 mock 使用独立 `tsconfig.test.json`。
- [x] 源码契约测试。
- [x] VS Code Extension Host 测试。
- [x] 已安装 VSIX 目录测试。
- [x] Git `main` 分支和初始提交。
- [x] 完整能力文档：为后续会话记录插件能力、架构、配置、协议、边界和验证方式。

## P1：持续维护契约

- [ ] 每次 Oak CLI 修改虚拟 TSX、source map、component context 或 build diagnostics 协议时，同步更新本项目 runtime 和契约测试。
- [ ] 每次 Oak CLI 修改 `src/vscode/wechatMpShared` 时，先构建 `lib`，再从四个明确公开导出运行完整测试，禁止恢复复制型 runtime 缓存或导出内部模块。
- [ ] 微信原生组件目录更新时，同时更新 native component 数据、英文/中文说明和属性枚举测试。
- [ ] 新增用户可见错误、悬浮和状态文本时，必须同时更新 `locales/zh_CN.json` 和 `locales/en_US.json`。
- [ ] 新增 VS Code manifest 配置或命令时，必须同步更新 `package.nls*.json` 和 Extension Host 覆盖。
- [ ] 修改路径筛选、metadata 读取或多根 workspace 行为时，覆盖 Windows drive-case 和父 workspace 场景。
- [ ] 修改 TypeScript 兼容性逻辑时，至少运行正常 TS 与 TS7 fallback 两套宿主测试。
- [ ] 修改 debug artifact 路径或 source map 时，保留目录结构、可读映射和生成/源双向定位测试。

## P2：后续路线图

- [ ] 发布自动化：版本号、VSIX、校验和、release notes、安装验证。
- [ ] Oak CLI runtime 协议版本检查和兼容性错误提示。
- [ ] 评估 Extension Host bundling，降低生产扩展文件数量。
- [ ] 增加 monorepo、多根 workspace、多个 metadataPath 的真实宿主场景。
- [ ] 增加微信原生组件数据同步脚本的差异审计和回归测试。
- [ ] 在 TypeScript 7 plugin API 稳定后恢复完整 tsserver plugin 能力。
- [ ] 评估更完整的 WXML 表达式 AST，以覆盖更多微信运行时表达式而不破坏 TypeScript 映射。

## 验收命令

```powershell
npm run test:contracts
npm run test:vscode
npm run package:vsix
npm test
```

`npm run build` 会清理并重建 `dist/`；VSIX 校验应确认包内存在 `dist/extension.js` 和 `node_modules/oak-wechat-mp-typescript-plugin/index.js`，且不存在 `src/**/*.ts`、`extension.ts` 或 `scripts/**/*.ts`。

发布前还应使用 `OAK_MP_XML_EXTENSION_PATH` 指向实际安装目录，再运行一次 `npm run test:vscode`。

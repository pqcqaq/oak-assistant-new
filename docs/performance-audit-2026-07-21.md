# Oak Assistant 真实 Host 性能审计（2026-07-21）

环境：Windows、VS Code 1.129.0 Extension Host、Node.js 22.19.0。Fixture 为 3 个 Oak 项目、72 个生成组件、144 个 Render 文件和 5000 字段主类型。完整原始样本保存在 `node_modules/.cache/oak-assistant-performance/latest.json`。

## 用户操作耗时

| 操作 | 样本 | P50 (ms) | P95 (ms) | Max (ms) |
| --- | ---: | ---: | ---: | ---: |
| TypeScript 项目/插件预热 | 1 | 467.42 | 467.42 | 467.42 |
| i18n 文件缓存刷新 | 1 | 413.08 | 413.08 | 413.08 |
| WXML 首次诊断就绪 | 1 | 260.11 | 260.11 | 260.11 |
| XML 冷打开 | 1 | 187.29 | 187.29 | 187.29 |
| LESS 缓存刷新 | 1 | 156.53 | 156.53 | 156.53 |
| Render 类型缓存刷新 | 3 | 52.10 | 57.90 | 57.90 |
| 多项目文件切换 | 10 | 37.17 | 51.65 | 51.65 |
| 多项目补全 | 6 | 34.37 | 43.91 | 43.91 |
| XML i18n hover | 5 | 3.12 | 37.18 | 37.18 |
| Render LESS 补全 | 5 | 5.88 | 11.58 | 11.58 |
| Render props hover | 5 | 4.16 | 8.79 | 8.79 |
| Render data 补全 | 5 | 5.26 | 6.38 | 6.38 |
| WXML 联合类型补全 | 5 | 4.75 | 5.75 | 5.75 |
| XML LESS/resource/template 跳转 | 各 5 | 0.89-0.94 | 1.09-1.29 | 1.09-1.29 |

热路径整体健康：常见 completion/hover/definition/signature/formatting/semantic token 基本低于 12ms。`toggleComponentTagHover` 的 157.86ms 离群值来自 workspace 配置持久化，属于低频命令，不是输入卡顿来源。

## 函数级热点

| 内部链路 | 样本 | P50 (ms) | P95 (ms) | Max (ms) | Total (ms) |
| --- | ---: | ---: | ---: | ---: | ---: |
| `I18nLinksController.update()` | 39 | 5.34 | 283.16 | 379.01 | 1999.40 |
| `createI18nLinkRanges()` | 33 | 15.71 | 282.98 | 378.94 | 1997.26 |
| tsserver definition request | 64 | 1.38 | 186.77 | 319.82 | 1417.64 |
| tsserver diagnostics request | 12 | 15.39 | 180.15 | 180.15 | 629.50 |
| tsserver completion request | 30 | 1.58 | 148.44 | 1081.97 | 1283.50 |
| Extension activation | 1 | 314.94 | 314.94 | 314.94 | 314.94 |
| TypeScript compatibility detection | 1 | 158.34 | 158.34 | 158.34 | 158.34 |
| Service/controller construction | 1 | 151.54 | 151.54 | 151.54 | 151.54 |
| `MetadataStore.getAnalysis()` cache miss | 32 | 1.02 | 5.20 | 40.24 | 94.00 |
| Virtual TSX create | 12 | 1.55 | 12.70 | 12.70 | 31.37 |
| Rainbow decoration update | 34 | 0.18 | 0.49 | 1.05 | 7.46 |
| Style link decoration update | 38 | 0.01 | 0.17 | 0.21 | 1.17 |

关键结论：definition 自身的热请求很快，P95 被 i18n 下划线后台扫描放大；39 次 i18n update 累计约 2 秒，是本轮最明确的可优化点。LESS 分析、Rainbow Tags、semantic tokens 和虚拟 TSX 生成不是当前瓶颈。

## 优化优先级

### P0：缓存并合并 i18n link 解析

目标函数：`src/providers/i18n-links.ts` 的 `createI18nLinkRanges()` 与 `I18nLinksController.update()`。

- 按 `document.uri + document.version + locale revision` 缓存范围和 definition；同一 key 在同一文件出现多次时只请求一次。
- 每个文档只保留一个 in-flight update；新版本到来时丢弃旧任务，visible/active/change/locale watcher 事件合并到同一调度键。
- Oak tsserver 协议可增加批量 i18n definition 请求，避免每个 key 都经过一次 `vscode.executeDefinitionProvider` 和所有 definition providers。

预期收益：减少 50% 以上后台 definition 请求，文件切换和复杂 Render 编辑时的扩展负载有机会下降 20-40%，同时消除 280-380ms 的装饰尾延迟。

### P1：降低首次 TypeScript 等待

目标函数：`src/providers/typescript.ts` 的 `request()` 和 `extension.ts` 的 completion provider。

- 在标签名、纯微信原生属性等 metadata 已能完整回答的上下文中，不创建虚拟 TSX、不等待 tsserver 合并结果。
- 在首个 Oak 模板打开后用空闲任务预热当前 TypeScript project；不要把预热同步放进 extension activation。
- 为 request 增加上下文分类计数，确认 1081.97ms 冷 completion 是哪一种编辑位置后再实施短路。

预期收益：热补全基本不变，首次类型补全可降低 30-60%；避免把 0.5-1.1 秒冷启动暴露在第一次输入上。

### P1：诊断任务去重与自适应 debounce

目标函数：`OakTypeScriptTemplateService.scheduleDiagnostics()`、`updateDiagnostics()` 及 LESS watcher refresh。

- 同一 `uri + version` 只允许一个 diagnostics request，新的编辑版本取消/忽略旧排队任务。
- 把固定 debounce 与实际 tsserver 耗时分开：连续输入保持较长延迟，文件打开和显式保存使用更短延迟。
- LESS 端实际 refresh 内部只有约 7ms，156.53ms 主要来自 100ms watcher debounce 和事件传播；可对 active document 使用 40-60ms，后台文件继续 100ms。

预期收益：WXML 诊断与 i18n 刷新等待下降 10-25%，同时不增加连续输入时的 CPU 峰值。

### P2：统一可见编辑器装饰调度器

目标类：`RainbowTagsController`、`StyleLinksController`、`I18nLinksController`。

三个 controller 当前各自订阅 visible/active/text-change 并维护 timer。可重构为一个 document-version scheduler，各 decoration analyzer 注册独立任务；Rainbow/Style 仍同步执行，i18n 异步且可取消。重构重点不是 Rainbow/Style 的计算耗时，而是减少重复事件、timer 和 visible editor 遍历。

### P2：收口 metadata reload 所有权

目标函数：`MetadataStore.reload()`、`safeReloadMetadata()` 和 `oak-assistant.reloadMetadata` command。

当前 command 调用 `reload()` 后，`onDidReload` 已遍历打开模板并刷新诊断，command 又遍历全部文档执行一次静态诊断。应让 reload event 成为唯一刷新入口，并避免每次 reload 把新 watcher 重复加入 `context.subscriptions`。当前 fixture 中 reload 约 10ms，不紧急，但工作区长期运行和更多 roots 时会放大。

### P3：低收益清理

- `src/providers/hover.ts` 在一次 hover 内连续两次调用 `metadataStore.getAnalysis()`；保存局部 analysis 即可。当前命中版本缓存，收益很小。
- activation 的 `detect TypeScript` 与 service/controller construction 各约 150ms。先给每个 controller constructor 增加更细分探针，再决定是否延迟初始化，避免为追求启动数字破坏首个文档的装饰完整性。

## 重构边界

- 不应重写 LESS/WXML parser：其热耗时已经很低。
- 不应取消 source map 或弱化类型诊断换速度。
- 不应把后台诊断改成全工作区扫描；仍只分析打开文档。
- 性能阈值只拦截数量级退化，不能把单台机器的绝对数值当产品 SLA。

本次扩展后的 suite total 为 6922.67ms；因新增了三十余项操作，不能与旧 suite total 直接比较。可比的 Render cache refresh P95 为 57.90ms，多项目 completion P95 为 43.91ms，均没有数量级回退。

以上 P0-P2 优化的实际落地结果见 [同日性能重构结果](performance-optimization-2026-07-21.md)。

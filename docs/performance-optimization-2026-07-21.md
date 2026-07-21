# Oak Assistant 性能重构结果（2026-07-21）

测试环境、fixture、采样顺序与优化前完全一致：真实 VS Code 1.129.0 Extension Host，3 个 Oak 项目、72 个生成组件、144 个 Render 文件、5000 字段主类型。优化前后原始 JSON 分别位于 `node_modules/.cache/oak-assistant-performance/before-optimization.json` 和 `after-optimization.json`。

## 实施内容

- i18n link 按唯一 key 合并 definition 请求；按 `document URI + version + locale revision` 缓存，并合并同版本 in-flight update。
- 标签、微信原生属性和有完整静态候选的枚举/布尔值使用 metadata 直接回答，不再进入虚拟 TSX/tsserver；OakComponent prop、表达式、事件和 `wx:key` 保持原类型链。
- 同文档同版本 diagnostics request 合并；metadata reload 只由 `onDidReload` 负责刷新，不再由 command 重复遍历全部文档。
- hover 复用同一次 `MetadataStore.getAnalysis()` 结果。
- 曾尝试缩短 diagnostics/LESS debounce，但真实复测显示前后台争用上升，因此已撤回，没有把更高 CPU 争用当成性能提升。

## 端到端结果

正数表示耗时下降。P95 适合观察卡顿尾延迟；单样本 cold 指标只表示本机本轮观测。

| 能力 | 优化前 P95 (ms) | 优化后 P95 (ms) | 提升 |
| --- | ---: | ---: | ---: |
| 完整性能套件 | 6922.67 | 6292.61 | 9.1% |
| XML 冷打开 | 187.29 | 153.69 | 17.9% |
| XML 组件 prop 补全 | 8.01 | 5.45 | 32.0% |
| 微信原生属性补全 | 11.03 | 4.25 | 61.5% |
| 微信原生枚举补全 | 6.25 | 2.97 | 52.4% |
| TypeScript project/plugin 预热 | 467.42 | 333.33 | 28.7% |
| WXML 联合类型补全 | 5.75 | 4.30 | 25.2% |
| 诊断并发时前台补全 | 4.76 | 4.47 | 6.1% |
| Render method 补全 | 5.93 | 4.55 | 23.2% |
| Render LESS 补全 | 11.58 | 5.42 | 53.2% |
| Render 类型缓存刷新 | 57.90 | 48.69 | 15.9% |
| 多项目文件切换 | 51.65 | 41.24 | 20.2% |
| 多项目补全 | 43.91 | 41.09 | 6.4% |
| metadata 冷 reload | 10.03 | 8.62 | 14.0% |
| metadata 热 reload | 10.08 | 7.68 | 23.8% |
| LESS 缓存刷新 | 156.53 | 147.02 | 6.1% |

标签补全 P95 从 17.49ms 降到 15.96ms（8.8%），但 P50 有一次运行波动，不能宣称整体吞吐提升。Render props hover P50 基本不变（4.16ms -> 4.15ms），data completion P50 基本不变（5.26ms -> 5.33ms）；这两项没有发现稳定退化。

WXML 首次诊断是单样本，260.11ms -> 291.76ms；内部 diagnostics P95 实际从 180.34ms 降到 124.72ms。外部单次结果受 220ms debounce、Host 调度和轮询边界影响，保留原 debounce 后不把该单次波动归因于生产逻辑。

i18n locale JSON 变化会按设计清空缓存，因此完整 cache refresh 为 413.08ms -> 417.42ms，基本不变。优化目标是普通编辑、切换和重复可见事件，不是绕过 locale 变更后的必要重算。

## 内部负载变化

| 链路 | 优化前 | 优化后 | 变化 |
| --- | ---: | ---: | ---: |
| i18n link resolve 次数 | 33 | 13 | 减少 60.6% |
| i18n link resolve 总耗时 | 1997.26ms | 1038.40ms | 降低 48.0% |
| i18n decoration update P50 | 5.34ms | 0.02ms | 提升 99.7% |
| i18n decoration update 总耗时 | 1999.40ms | 1040.24ms | 降低 48.0% |
| tsserver definition 请求数 | 64 | 48 | 减少 25.0% |
| tsserver definition 总耗时 | 1417.64ms | 885.67ms | 降低 37.5% |
| tsserver definition P95 | 186.77ms | 144.54ms | 提升 22.6% |
| TypeScript completion request 次数 | 55 | 30 | 减少 45.5% |
| completion provider 总耗时 | 1362.67ms | 1108.51ms | 降低 18.7% |
| completion provider P95 | 6.72ms | 6.14ms | 提升 8.6% |
| 静态 diagnostics 执行次数 | 131 | 79 | 减少 39.7% |
| 静态 diagnostics 总耗时 | 101.34ms | 80.27ms | 降低 20.8% |
| metadata reload 总耗时 | 39.33ms | 31.09ms | 降低 20.9% |
| metadata analysis 总耗时 | 94.00ms | 75.00ms | 降低 20.2% |
| 虚拟 TSX create 总耗时 | 31.37ms | 28.06ms | 降低 10.5% |

TypeScript completion request 的 P95 不可直接比较：优化前 55 个样本包含 25 个无需 tsserver 的廉价请求；优化后只剩 30 个真实类型请求，样本组成变重。正确比较是请求数减少 45.5%、完整 completion provider P95 提升 8.6%、总耗时降低 18.7%。

## 结论

本轮达成的是“减少不必要工作”，没有削弱类型检查或导航：

- 高频 metadata 补全尾延迟提升约 32-62%。
- i18n 下划线后台负载降低 48%，definition 请求减少 25%。
- 多项目切换提升 20%，Render 缓存刷新提升 16%。
- 完整复杂 Host 场景总耗时下降 9.1%。
- 原本已经很快的热 Render data/hover、LESS/resource/template 跳转继续保持毫秒级，没有为了跑分改变语义。

下一轮若继续优化，优先级应是 Oak tsserver 提供批量 i18n definition 协议；它能继续压缩剩余 13 次 cold resolve。单纯缩短 debounce 已证实会增加争用，不应继续。

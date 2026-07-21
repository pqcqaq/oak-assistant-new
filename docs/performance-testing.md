# Oak Assistant 性能测试

## 运行

```powershell
npm run test:performance
```

该命令会构建扩展并启动真实 VS Code `1.129.0` Extension Host。端到端测试不调用 provider 内部函数伪造耗时，而是通过 VS Code 的 completion、hover、definition、signature、formatting、semantic token commands，诊断集合、扩展 commands 和真实编辑器切换执行完整链路。

结果同时写入：

```text
node_modules/.cache/oak-assistant-performance/latest.json
```

JSON 保留每个原始样本以及 P50/P95/max/total，方便做版本差异和离群值分析。可用 `OAK_MP_XML_TEST_PERFORMANCE_REPORT` 覆盖输出位置。

## 复杂 fixture

- 3 个互相隔离的 Oak 项目：根项目、`alpha`、`beta`。
- 72 个批量组件、144 个 `web.tsx` / `web.pc.tsx` Render 文件。
- 每个批量组件包含 entity、data、properties、formData 和 methods 类型。
- 主 Render fixture 包含 5000 字段 entity、分支 formData、properties、异步 methods 和 i18n。
- XML 与 WXML 同时包含 Oak/native/generic 组件、循环作用域、静态联合类型和错误诊断。
- fixture 包含递归 LESS import、静态资源、template import、XML/WXML/Render/index.ts i18n 和文件监听缓存失效。

## 能力矩阵

- XML：组件标签/属性、微信原生属性/枚举、表达式补全；组件/prop/data/method/LESS/resource/template/i18n hover 与 definition；格式化、semantic tokens、诊断。
- WXML：静态联合类型、`wx:key`、循环项 hover、i18n、semantic tokens、诊断并发下前台补全。
- Render：props/data/method 补全、resolve、hover、definition、signature；CSS Module LESS completion/hover/definition；i18n；诊断。
- OakComponent `index.ts`：`this.t()` i18n hover 和 definition。
- 工作区：3 项目切换与隔离补全；metadata reload/status/current props/toggle hover commands；LESS、Render 和 i18n 缓存失效。
- 装饰：Rainbow Tags、LESS class link、i18n link 由真实 editor 事件触发，耗时从 Extension Host 内部探针读取。

`pickCurrentProp` 的 QuickPick 等待时间由用户操作决定，不做绝对耗时比较；其上下文计算和 completion provider 已由 XML 属性补全覆盖。

## 统计规则

- 冷打开、诊断首次就绪和整套总耗时按单次场景记录。
- 常用补全、hover、definition、signature help 在预热后采样 5 次。
- 多项目文件切换采样 10 次，多项目补全采样 6 次。
- Render 缓存刷新修改 `index.ts` 后采样 3 次；i18n 缓存刷新执行一次完整文件监听与诊断更新。
- WXML 后台诊断进入低优先级 tsserver 请求后，立即采样前台静态联合类型补全，验证诊断不会阻塞编辑操作。
- 每一项输出样本数、P50、P95、max 和累计耗时。`group=external` 是用户操作端到端耗时，`group=internal` 是同一真实 Host 运行中的函数级拆分：

```text
[oak-perf] suite=oak-assistant group=external operation=editor.render.data-completion samples=5 p50_ms=... p95_ms=... max_ms=... total_ms=...
```

测试中的交互预算故意设置得宽松，只用于拦截卡死或数量级回退，不把开发机绝对耗时当作产品 SLA。功能断言与计时在同一个操作中完成，任何空结果、跨项目类型泄漏或错误跳转都会直接使测试失败。

当前开发机的优化前后结果见 [2026-07-21 性能重构结果](performance-optimization-2026-07-21.md)，函数级热点与后续建议见 [2026-07-21 真实 Host 性能审计](performance-audit-2026-07-21.md)；历史对照见 [2026-07-20 性能基线](performance-baseline-2026-07-20.md)。

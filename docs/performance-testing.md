# Oak Assistant 性能测试

## 运行

```powershell
npm run test:performance
```

该命令会构建扩展并启动真实 VS Code `1.129.0` Extension Host。测试不调用 provider 内部函数伪造耗时，而是通过 `vscode.executeCompletionItemProvider`、`vscode.executeHoverProvider`、`vscode.executeDefinitionProvider`、`vscode.executeSignatureHelpProvider`、诊断集合和真实编辑器切换执行完整链路。

## 复杂 fixture

- 3 个互相隔离的 Oak 项目：根项目、`alpha`、`beta`。
- 72 个批量组件、144 个 `web.tsx` / `web.pc.tsx` Render 文件。
- 每个批量组件包含 entity、data、properties、formData 和 methods 类型。
- 主 Render fixture 包含 5000 字段 entity、分支 formData、properties、异步 methods 和 i18n。
- XML 与 WXML 同时包含 Oak/native/generic 组件、循环作用域、静态联合类型和错误诊断。

## 统计规则

- 冷打开、诊断首次就绪和整套总耗时按单次场景记录。
- 常用补全、hover、definition、signature help 在预热后采样 5 次。
- 多项目文件切换采样 10 次，多项目补全采样 6 次。
- Render 缓存刷新修改 `index.ts` 后采样 3 次；i18n 缓存刷新执行一次完整文件监听与诊断更新。
- WXML 后台诊断进入低优先级 tsserver 请求后，立即采样前台静态联合类型补全，验证诊断不会阻塞编辑操作。
- 每一项输出样本数、P50、P95、max 和累计耗时，格式统一为：

```text
[oak-perf] suite=oak-assistant operation=editor.render.data-completion samples=5 p50_ms=... p95_ms=... max_ms=... total_ms=...
```

测试中的交互预算故意设置得宽松，只用于拦截卡死或数量级回退，不把开发机绝对耗时当作产品 SLA。功能断言与计时在同一个操作中完成，任何空结果、跨项目类型泄漏或错误跳转都会直接使测试失败。

当前开发机的完整结果见 [2026-07-20 性能基线](performance-baseline-2026-07-20.md)。

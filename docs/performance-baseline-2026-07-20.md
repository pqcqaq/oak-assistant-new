# Oak Assistant 性能基线（2026-07-20）

环境：Windows 10.0.26200 x64、VS Code 1.129.0、Node.js 22.19.0、TypeScript 5.9.3、Intel Core Ultra 7 270K Plus（24 逻辑核心）、63.4 GiB 内存。

Fixture：3 个 Oak 项目、72 个批量组件、144 个批量 Render 文件、主类型 5000 字段。命令：`npm run test:performance`。

| 操作 | 样本 | P50 (ms) | P95 (ms) | Max (ms) |
| --- | ---: | ---: | ---: | ---: |
| Extension `activate()` call after Host startup | 1 | 0.02 | 0.02 | 0.02 |
| XML cold open | 1 | 154.40 | 154.40 | 154.40 |
| XML diagnostics ready | 1 | 0.15 | 0.15 | 0.15 |
| XML component prop completion | 5 | 7.50 | 13.43 | 13.43 |
| TypeScript project/plugin warmup | 1 | 456.29 | 456.29 | 456.29 |
| XML expression completion | 5 | 7.11 | 7.69 | 7.69 |
| XML component hover | 5 | 6.65 | 9.73 | 9.73 |
| XML component definition | 5 | 7.10 | 19.72 | 19.72 |
| WXML cold open | 1 | 41.88 | 41.88 | 41.88 |
| WXML diagnostics ready | 1 | 303.59 | 303.59 | 303.59 |
| WXML literal union completion | 5 | 7.93 | 10.24 | 10.24 |
| Render cold open | 1 | 33.38 | 33.38 | 33.38 |
| Render props hover | 5 | 4.21 | 6.49 | 6.49 |
| Render data completion | 5 | 5.26 | 5.60 | 5.60 |
| Render data hover | 5 | 4.10 | 5.68 | 5.68 |
| Render data definition | 5 | 1.26 | 1.61 | 1.61 |
| Render method definition | 5 | 1.28 | 1.31 | 1.31 |
| Render signature help | 5 | 1.34 | 1.95 | 1.95 |
| Render diagnostics ready | 1 | 241.04 | 241.04 | 241.04 |
| Multi-project file switch | 10 | 32.78 | 44.00 | 44.00 |
| Multi-project completion | 6 | 41.94 | 70.56 | 70.56 |
| Render cache refresh | 3 | 68.88 | 93.81 | 93.81 |
| i18n cache refresh | 1 | 461.76 | 461.76 | 461.76 |
| Host suite total | 1 | 6320.18 | 6320.18 | 6320.18 |

`npm run test:performance` 的进程 wall time（包含扩展和测试构建、VS Code 启停）为 20.3 秒；表中的 suite total 只统计 Extension Host 内性能场景。

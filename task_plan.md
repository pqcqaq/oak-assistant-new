# 虚拟 TSX 框架类型重构计划

## 目标

让 WXML 虚拟 TSX 直接复用 Oak/TypeScript 框架类型定义，移除手写的框架运行时类型副本，并保留 XML/WXML 原始表达式、变量、函数和组件属性的 source map 能力。

## 阶段

- [completed] 梳理 Oak CLI 虚拟 TSX、source map、context 类型生成和 oak-frontend-base 类型入口。
- [completed] 设计并实现基于真实框架类型的虚拟模板头部和上下文注入。
- [completed] 修复表达式、事件处理器、循环变量和组件调用的映射覆盖。
- [completed] 同步 Oak CLI 源码与编译产物，更新插件运行时协议/版本契约。
- [completed] 做静态检查并运行 Oak CLI WXML TypeScript 契约测试。
- [completed] 先用真实 VS Code Extension Host 覆盖 componentGenerics/default 场景，确认当前缺失能力和回归基线。
- [completed] 接入 componentGenerics 声明和 default 实现到 metadata/解析链路，并保留 `true` 抽象节点作用域。
- [completed] 将 generic default 实现组件接入补全、悬浮、定义、诊断和虚拟 TSX 类型分析。
- [completed] 将 componentGenerics.default 同步接入 Oak CLI build metadata、属性检查和虚拟 TSX diagnostics。
- [completed] 完成契约测试、真实 fixture 回归、版本递增、能力文档和最终打包验证。
- [in_progress] 先用真实 Extension Host 和虚拟 TSX 契约锁定由组件 tag key 生成的可读组件名。
- [pending] 实现 tag key 到 PascalCase TypeScript 标识符的规范化、冲突处理和编译产物同步。
- [pending] 回归插件、真实工作区、Oak CLI build，递增版本并更新文档/VSIX。

## 遇到的错误

| 错误 | 尝试次数 | 处理 |
| --- | ---: | --- |
| 自定义 CompilerHost 的虚拟文件未正确注册，`getSyntacticDiagnostics` 收到不存在 SourceFile | 1 | 记录为验证脚本错误，改用源码/编译产物静态检查，不将其归因于虚拟模板类型逻辑 |
| 完整 Oak 模板 context 交叉类型触发 TypeScript checker 栈溢出 | 1 | 缩小虚拟文件中的框架类型展开面，改为 TypeChecker 解析后输出按成员的扁平类型 |
| 同步 oak-skills 时遇到本地未提交修改 | 1 | 保留本地修改，不做 stash/reset，以当前本地规则继续 |
| 用 `tail`/`sed` 统计规则文件行数失败 | 2 | Windows 环境未安装对应工具，后续直接用 `bat --line-range` 分段读取 |
| 首次更新计划补丁上下文不匹配 | 1 | 缩小补丁范围并按文件现有内容更新 |
| 首次真实 Host 测试命令超时设置过短 | 1 | 改用 300 秒命令超时，让 Extension Host 正常结束 |
| 修复前真实 Host 缺少 `generic-picker` 标签候选 | 1 | 预期失败，证明 componentGenerics 尚未进入组件作用域；下一阶段实现解析 |
| 首次修复后 Host 找不到 default 组件属性 | 1 | fixture 相对路径多写了一级 `..`；修正为从 `src/pages/diagnostics` 指向 `src/components` 的 `../../components/...` |
| 真实 `ueg-picker` 属性补全测试落在换行后、缩进前 | 1 | 该位置没有属性锚点映射，只得到通用候选；改为实际编辑位置（缩进后的属性起始处） |
| 真实文件属性候选未返回后续已存在的 `entity/relationIds` | 1 | TypeScript 会过滤同一 JSX 标签已存在属性；改为候选验证当前 `disabled`，并用 hover 验证其余属性类型 |
| 真实文件候选也过滤了已存在的 `oakPath` | 1 | 删除对已存在属性的额外断言，只验证当前插入点的 `disabled` 候选 |
| Oak CLI 完整 xml-props 测试仍期待旧 `OakTemplateContext` 名称 | 1 | 实际诊断已按前序类型重构显示 `OakTemplateSourceContextCustom`；更新过期测试断言 |
| Oak CLI generic 测试首次插入到 fixture 模板字符串内部 | 1 | 移出字符串，放到完整 usingComponents 测试之后 |
| VSIX 临时解包目录清理被 Windows 安全策略阻止 | 1 | 已先 Resolve-Path 确认目录为固定 `%TEMP%\\codex-oak-mp-vsix-0032-20260718`；不再重复执行递归删除，保留测试临时目录供系统清理 |
| planning skill 完成检查脚本显示 `0/0 phases` | 1 | 现有 task_plan 沿用旧的中文勾选格式，脚本无法识别；人工核对本文件所有阶段均为 completed |

## 约束

- 不再复制 `t`、导航、分页、OakComponent runtime context 等框架类型。
- 虚拟类型只允许通过真实项目的 `oak-frontend-base`/Oak 类型入口获得。
- 保留现有插件未提交改动，不回滚其他功能。

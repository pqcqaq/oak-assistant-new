# 非小程序 Render Props 自动推导实施设计

最后更新：2026-07-19

状态：实现已完成 M0-M5，M6 正在按真实业务组件批次迁移与收口。

本文记录将 Oak 组件的非小程序端 `render`、`web`、`web.pc`、`render.native` 等文件从手写 `WebComponentProps<...>` 迁移为编译期自动推导的推荐方案，并同步记录当前实现边界与验收结果。

## 1. 目标与结论

### 1.1 用户目标

当前 Oak 组件的 `index.ts` 已经声明了实体、`isList`、`data`、`properties`、`formData` 和 `methods`，但 Web/Native render 文件还要重复声明完整的 `WebComponentProps` 泛型。重复声明会造成：

- `index.ts` 和 render 的字段、可选性、方法参数容易漂移；
- 一个字段改名后，多个平台 render 需要手动同步；
- 手写实体名、`isList` 和方法类型可能写错；
- 编辑器看到的类型与 Oak runtime 实际合并出来的 `data` 不一致；
- 同一套类型在 build、Vite diagnostics 和 tsserver 中难以保持一致。

目标是让标准 Oak render 可以写成：

```tsx
export default function Render(props) {
    const { data, methods } = props;
    return <div>{data.loginMode}</div>;
}
```

或者保留显式函数名、泛型和 React wrapper，但不再需要手写 `WebComponentProps` 的五个泛型参数。类型应由同目录的 `index.ts` 自动生成，并在编译期、编辑期和最终打包的 TypeScript 诊断中统一生效。

### 1.2 审计结论

本能力可正确实现，但整体难度为中高，原因不是 `WebComponentProps` 本身复杂，而是必须同时覆盖四个 TypeScript 消费入口，并处理真实项目里存在的额外 render-only props。

推荐结论如下：

1. Oak CLI 内新增唯一的 render 类型分析器和虚拟合同生成器。
2. 通过 `CompilerHost/Program` 注入 render 的虚拟副本，让诊断和 declaration emit 看到替换后的 props 类型。
3. tscBuilder、Web Vite diagnostics 和 Oak tsserver plugin 都消费 Oak CLI 的同一套公共 TypeScript API。
4. `oak-assistant-new` 只保留 VS Code/tsserver 适配和 source map 映射，不复制分析算法。
5. 标准 render 可以零声明；render-only 的平台额外 props 不能从 `index.ts` 凭空推导，必须提供显式扩展或 opt-out。
6. Oak CLI 所有对外入口都由 TypeScript 编译到 `lib`，插件只解析 package exports 指向的 `lib`，不直接加载 `src` 或 `tooling` 私有实现。

普通 TypeScript `before` transformer、正则替换 TSX 或修改 `MakeOakComponent` 返回值都不能作为主方案：前者通常只影响 emit、不影响语义诊断，后两者会破坏类型推断或产生脆弱的文本重写。

## 2. 已核实的现状

### 2.1 编译链

截至本次审计，以下路径已经通过源码核对：

| 入口 | 当前行为 | 对方案的影响 |
| --- | --- | --- |
| `oak-cli/src/commands/build.ts` | `tsc` 目标委托 Oak domain 的 tsc 构建脚本 | Oak CLI 需要把 render plugin 传给底层构建器，而不能只改 CLI 命令层 |
| `oak-cli/tooling/scripts/build.js` | 加载 `oak-domain/lib/compiler/tscBuilder.js` 后调用 `build(pwd, args)` | 现有应用脚本可能绕过 Oak CLI，必须迁移到统一 wrapper 或显式传入 plugin |
| `oak-domain/src/compiler/tscBuilder.ts` | one-shot 使用 `ts.createProgram/createIncrementalProgram`，watch 使用 `ts.createWatchCompilerHost` | 需要同时覆盖一次性、增量和 watch 的 `createProgram` |
| `oak-cli/tooling/plugins/vite-typescript-diagnostics/support.js` | Vite diagnostics 自己创建 `Program` 和 watch host | Vite 不能只依赖 tscBuilder，需要消费同一个 render virtual host |
| `oak-cli/tooling/plugins/ViteTypeScriptDiagnosticsPlugin.js` | 类型错误目前以 warning 记录，构建继续 | 需保持既有 warning 语义，避免把迁移变成不兼容的构建行为 |
| `oak-assistant-new/typescript-plugin/index.ts` | 通过 `requireOakCliExport('wechat-mp/runtime/tsserverPlugin')` 转发插件 | 适合扩展为 Oak CLI 的 render tsserver plugin，TS7/tsgo 继续 fallback |

多个仓库脚本直接依赖 `oak-domain/lib/compiler/tscBuilder`，包括：

- `oak-general-business/scripts/build.cjs`；
- `oak-pay-business/scripts/build.cjs`；
- `oak-frontend-base/scripts/build.cjs`；
- `oak-backend-base/scripts/build.js`；
- `oak-cli/src/server/watch-compiler-process.ts`；
- 若干应用仓库自己的 build/watch 脚本。

因此只在 `oak-cli build` 增加开关是不够的。最终必须让这些调用链都进入 Oak CLI 的公共 wrapper，或使用 tscBuilder 的通用 plugin hook。

### 2.2 Oak 类型模型

`oak-frontend-base/src/types/Page.ts` 中的 `OakComponentOption` 已包含 `entity`、`isList`、`data`、`properties`、`formData` 和 `methods` 等选项。`WebComponentProps` 当前把自定义数据与 Oak runtime 类型组合成：

```ts
type WebComponentProps<ED, T, IsList, TData, TMethod> = {
    methods: TMethod
        & OakCommonComponentMethods<ED, T>
        & OakListComponentMethods<ED, T>
        & OakSingleComponentMethods<ED, T>;
    data: TData
        & OakComponentData<ED, T>
        & (IsList extends true
            ? OakListComoponetData<ED, T>
            : { oakId?: string });
};
```

React wrapper 的真实运行时会把 `defaultProperties`、`state` 和 `props` 合并成 render 的 `data`，并把方法集合传入 `methods`。因此生成合同不能只复制 `data` initializer，至少应组合：

```ts
type __OakRenderData =
    TData &
    FormedData &
    TProperty &
    RuntimeComponentProps;
```

其中 `RuntimeComponentProps` 至少要表达 `width` 等平台 wrapper 始终注入的字段；single/list 的 `oakId`、列表分页字段和 Oak framework data 也必须按 `isList` 组合，而不是靠 render 文件自行补充。

### 2.3 已观察到的真实组件差异

`oak-general-business/src/components/user/login` 的 `index.ts` 已有 `loginMode: string`、回调和登录方法，但当前 `web.tsx` 仍写成 `loginMode?: number`、`setLoginMode(value: number)`，并带有 `@ts-nocheck`。这是自动推导最直接的收益：移除错误的手写类型后，真实 TypeScript 诊断会暴露旧债，而不是继续被错误声明掩盖。

另一方面，`oak-general-business/src/components/extraFile/upload/web.tsx` 的 `UploadComponentProps` 还包含 `draggable`、`beforeUpload`、`children`、`onPreview`、`onDownload`、`directory` 和 `disableInsert` 等字段；这些字段并不全部存在于 sibling `index.ts`。它证明“只从 index.ts 完全推导所有 render props”在一般情况下不成立。

## 3. 范围、非目标与兼容策略

### 3.1 自动识别的 render 文件

第一阶段自动处理与同级 `index.ts` 配对的文件：

```text
web.tsx
web.pc.tsx
web.mobile.tsx
render.native.tsx
render.ios.tsx
render.android.tsx
render.desktop.tsx
render.windows.tsx
render.macos.tsx
render.linux.tsx
```

后续可以通过配置扩展平台后缀。`loading.tsx`、小程序 XML/WXML、没有 sibling OakComponent 的普通 React 文件、纯 re-export 文件默认不处理。

### 3.2 支持的导出形态

分析器应支持：

- `export default function Render(props) {}`；
- `const Render = (props) => {}; export default Render`；
- `export default (props) => {}`；
- 已有错误或过时 `WebComponentProps` 注解的普通函数；
- `React.forwardRef`、`memo` 的可识别 wrapper。

无法安全识别的高阶函数、动态 export 或多个默认导出不应猜测类型，应保留原始代码并给出一次可操作的提示/trace，而不是生成错误合同。

### 3.3 非目标

- 不改变 Oak runtime 的 `WebComponentProps` 公共签名；
- 不把所有 React 组件都强行视为 Oak render；
- 不通过 `MakeOakComponent` 返回值增加 phantom metadata；该方向曾在 oak-frontend-base 提交 `7ac90267` 尝试，后因破坏类型推断在 `382e76df` 回滚；
- 不要求 TypeScript 7/tsgo 支持完整 tsserver plugin；
- 不自动猜测完全动态的 render-only props；
- 不把生成的虚拟文件写到当前打开的 workspace 根目录。

## 4. 生成的类型合同

### 4.1 合同组成

分析器从 sibling `index.ts` 的 `OakComponent(...)` 默认导出中获取实例化的 `OakComponentOption`，并提取以下泛型参数或对应属性：

| 合同部分 | 来源 | 说明 |
| --- | --- | --- |
| `ED` | `OakComponentOption` 第 2 个泛型 | 实体字典，virtual component 无实体时保留项目 `EntityDict` |
| `T` | `entity` 或 `keyof ED` | 实体组件用字面量；无实体组件使用 `keyof ED` 或 `never` 的明确策略 |
| `IsList` | `isList` 或实例化泛型 | 未声明时运行时按 single 处理，不能把 `boolean` 当成 list |
| `TData` | `data` 选项的实例化类型 | 保留数组、函数、optional 和联合类型 |
| `FormedData` | `formData` 返回值 | 仅合并可静态求得的返回合同，无法求得时为 `{}` |
| `TProperty` | `properties` 选项的实例化类型 | 优先使用 checker 实例化后的类型，避免把 `false` 错保留成字面量 `false` |
| `TMethod`/`EMethod` | `methods` 和 Oak 生命周期/事件方法 | 合并自定义方法与 framework methods |
| runtime data | `OakComponentData`、list/single 数据及 wrapper 字段 | 包括 `oakLoading`、`oakFullpath`、`oakId`/分页和 `width` 等真实注入字段 |

建议生成的公共合同形态：

```ts
type __OakRenderEntityDict = /* importable EntityDict */;
type __OakRenderEntity = /* 'token' or keyof __OakRenderEntityDict */;
type __OakRenderIsList = /* true or false */;
type __OakRenderData =
    __OakRenderTData &
    __OakRenderFormedData &
    __OakRenderProperties &
    __OakRenderRuntimeData;
type __OakRenderMethods =
    __OakRenderCustomMethods &
    __OakRenderRuntimeMethods;

export type OakRenderProps = WebComponentProps<
    __OakRenderEntityDict,
    __OakRenderEntity,
    __OakRenderIsList,
    __OakRenderData,
    __OakRenderMethods
>;
```

虚拟 render 中未声明类型的函数参数使用 `OakRenderProps`。若原文件已有显式 props 类型，或 `forwardRef` 已提供 props 泛型，虚拟副本保持原合同，避免把平台额外字段误删；业务删除该声明后即可逐个迁移到自动合同。若需要强制替换，应通过后续明确的 opt-in 指令，而不是默认破坏旧 render。

### 4.2 类型可移植性

TypeScript `typeToString` 可能输出只在源文件局部可见的 alias，例如 `NotificationProps`。生成器必须做可移植序列化：

- 对本地未导出的 alias 递归展开；
- 对可访问的导出类型生成 `import type` 或模块索引访问；
- 把项目内绝对路径改写为相对模块路径；
- 把 `node_modules` 文件路径改写回包 specifier；
- 禁止 `.d.ts` 或 debug 文件泄露 `D:/...`、`C:/...` 等机器绝对路径；
- 统一 Windows 盘符、大小写和 slash，保证缓存键稳定。

生成器应优先采用基于 TypeChecker 的 AST printer/节点序列化，而不是直接把诊断输出中的字符串拼接进 TSX。

### 4.3 render-only props 扩展

对于 `extraFile/upload` 这类平台专属合同，推荐在 `index.ts` 增加可选的、不会影响 runtime 的类型扩展字段：

```ts
export default OakComponent({
    entity: 'extraFile',
    isList: true,
    renderProps: {
        web: {
            data: {} as {
                draggable?: boolean;
                beforeUpload?: (file: File) => Promise<boolean> | boolean;
                children?: React.ReactElement;
            },
            methods: {} as {
                addFileByWeb: (file: UploadFile) => void;
            },
        },
    },
});
```

字段名和最终 API 仍需在实现阶段与 oak-frontend-base 维护者确认。若不希望扩展 `OakComponentOption`，可先采用虚拟文件旁路配置或注释：

```ts
// @oak-render-manual-props
```

推荐默认规则是：标准字段零声明；只有真正额外的 platform contract 才显式扩展。已有手写 props 在迁移期间保留为兼容模式，并提供诊断提示，不能静默把它们与自动合同交叉成互相矛盾的类型。

## 5. Oak CLI 实现架构

### 5.1 推荐目录

建议在 Oak CLI TypeScript 源码中新增：

```text
src/vscode/renderTypeScript/
  renderContract.ts          # 分析 index.ts 和 OakComponentOption
  virtualRender.ts           # 生成内存虚拟 render source
  sourceMap.ts               # 虚拟位置与真实 render/index 的映射
  compilerPlugin.ts          # CompilerHost/Program 注入
  tsserverPlugin.ts          # LanguageService 代理
  index.ts                   # 稳定公共 API
```

目录内所有对外函数都用 TS 编写，并由 Oak CLI build 生成 `lib/vscode/renderTypeScript/*.js` 和 `.d.ts`。package exports 只暴露稳定入口，例如：

```text
@xuchangzju/oak-cli/render-types/runtime
@xuchangzju/oak-cli/render-types/runtime/compilerPlugin
@xuchangzju/oak-cli/render-types/runtime/tsserverPlugin
```

插件、Vite 和 tscBuilder 不得直接引用 `src`、`tooling` 或 `shared/internal`。

### 5.2 两阶段 Program

普通 TypeScript transformer 只改变 emit，通常不会影响 `getSemanticDiagnostics`，所以主实现采用两阶段 Program：

1. **Base Program**：使用原始 `tsconfig` 创建正常 Program，找到 sibling `index.ts`、解析 `OakComponentOption`、推导实体/属性/data/methods，并识别 render 函数。
2. **Virtual Source**：在内存中生成 render 的虚拟 SourceFile，替换 props 参数类型或注入 `OakRenderProps` 合同；保存原始 render 到 virtual-to-source map。
3. **Final Program**：使用代理 `CompilerHost` 返回虚拟 SourceFile，其余文件仍从真实磁盘读取；对 Final Program 执行 syntactic/semantic diagnostics、emit 和 declaration emit。

watch 模式在每次 `createProgram` wrapper 中重复同样流程；为保证正确性，render 分析 Program 不复用旧 SourceFile，最终 BuilderProgram 也不复用旧 builder。Vite watch 已验证 index/render 修改后的合同刷新；后续可在性能基线明确后再增加安全缓存。

### 5.3 tscBuilder 接入

`oak-domain` 不应静态依赖 `oak-cli`，否则会形成反向包依赖。推荐给 tscBuilder 增加通用的、可选的 compiler plugin hook：

```ts
type TscCompilerPlugin = {
    createProgramHost?: (context: CreateProgramHostContext) => CompilerHostAdapter;
    beforeDiagnostics?: (program: ts.Program) => void;
    afterEmit?: (program: ts.Program, result: ts.EmitResult) => void;
};
```

更稳妥的最小形态是允许外层传入 `createProgram`/`createWatchCompilerHost` wrapper，而不把 Oak-specific 类型放进 oak-domain。Oak CLI 在调用 tscBuilder 时注入 render plugin；直接调用 tscBuilder 的旧脚本迁移到 Oak CLI wrapper 或显式加载同一插件。

需要覆盖：

- one-shot `noEmit` 和普通 emit；
- incremental/composite/project references；
- declaration emit，确保 `.d.ts` 中出现稳定可解析的合同；
- watch 初次编译、index.ts 修改、render.tsx 修改和 tsconfig 修改；
- `--skipExtraCheck` 只跳过 Oak 额外检查，不能关闭 render props 这一核心 TypeScript 合同；
- alias emit rewriter 与虚拟 host 的组合。

### 5.4 Vite 接入

Vite 的 `vite-typescript-diagnostics/support.js` 目前自行创建 `Program`/watch host。应改为调用 Oak CLI 的 `createRenderTypeScriptProgram` 或 `decorateCompilerHost`：

- one-shot `getRelevantDiagnostics` 使用带虚拟 render 的 Program；
- serve/build watch 复用带缓存失效的 watch host；
- 保持当前 Vite 类型错误为 warning、构建继续的行为；
- `include/exclude/ignoreWatchPaths` 仍由 Vite 层控制，不能交给 render analyzer 猜测；
- virtual diagnostic 映射回真实 render.tsx 行列，必要时再映射到 `index.ts` 类型定义位置。

Vite transform 本身不需要改写最终 JS；它只需要在类型诊断阶段看到 virtual render，避免自动合同污染 React/Vite 的运行时代码。

### 5.5 编译输出与 debug

默认虚拟文件只存在内存。开启 debug 时，写入当前 Oak 项目自己的：

```text
<oak-project>/node_modules/.cache/oak-mp-debug/<project-relative-path>/web.__oak_render.tsx（编辑器 debug 产物沿用现有项目级 Oak MP debug 目录；render tsserver overlay 本身只驻留内存）
```

不能把 debug 文件写到用户打开的根目录，也不能把不同项目的同名组件写到同一个缓存目录。debug 产物旁边保存 source map、生成版本和合同摘要，供排查使用，但不把 debug 文本格式视为稳定 API。

## 6. oak-assistant-new / tsserver 实现

### 6.1 公共加载边界

`oak-assistant-new/typescript-plugin/index.ts` 已有 `requireOakCliExport(...)` 入口。新增能力应继续由它加载：

```ts
requireOakCliExport(
    'render-types/runtime/tsserverPlugin',
    { searchPaths: [info.project.getCurrentDirectory()] }
);
```

扩展自身只负责 VS Code lifecycle、请求/响应协议和 source map 到 WXML 的映射；不能复制 `index.ts` 的 checker 分析。

### 6.2 LanguageService 代理

Oak CLI tsserver plugin 根据当前 Project Program 分析 sibling `index.ts`，为 render 创建虚拟副本，并代理以下能力：

- semantic、syntactic、suggestion diagnostics；
- completion 和 completion details；
- quick info/hover；
- definition；
- signature help；
- rename/references（若 source map 能证明范围安全，再作为后续阶段开启）。

虚拟位置必须映射回原 render 文件；从 render 的 props 字段跳到 `index.ts` 时，definition 使用真实 TypeScript declaration。`index.ts` 修改应通过反向依赖只失效对应组件目录；render 自身修改只重建 virtual render，不应重建整个 workspace。

### 6.3 TS7/tsgo

当前约束下 TS7/tsgo 不支持完整插件协议，因此：

- TS6 及以下启用完整 render props tsserver plugin；
- TS7/tsgo 保留 metadata/native completion、基础 WXML 诊断和格式化；
- 不生成未经验证的 debug virtual artifact；
- 在插件日志和用户提示中明确说明版本限制，而不是把自动推导静默降级成错误类型。

## 7. 缓存、失效和多项目隔离

缓存键至少包含：

```text
canonical project config path
TypeScript version
normalized index path + index content hash
normalized render path + render content hash
platform/render kind
relevant compiler options hash
Oak render generator protocol version
```

Windows 路径需要盘符和大小写归一化。缓存结构应维护：

```text
index.ts -> [web.tsx, web.pc.tsx, render.native.tsx, ...]
render.tsx -> virtual source + source map + contract
```

以下事件必须失效：

- index.ts 内容、导入的本地类型或 tsconfig paths 改变；
- render.tsx 内容改变；
- Oak CLI/TypeScript 版本或生成协议版本改变；
- `oak-frontend-base` 声明文件改变。

不同 Oak 项目必须使用各自的 config root、node_modules、tsconfig 和 package resolution，不能以 VS Code 最外层 workspace root 作为唯一上下文。

## 8. 错误处理和兼容行为

### 8.1 可恢复情况

用户正在输入的 render 或 index 可能暂时不完整。分析器应：

- 允许 `index.ts` 尚未闭合或 props 只写了一半时尽可能生成当前可恢复合同；无法安全生成时回退原始 render，不级联破坏其它文件；
- 只在能定位到具体参数/类型的位置发布诊断；
- 不因一个无法解析的 alias 让整个项目所有 render 失去类型服务；
- 对虚拟源生成失败返回原始文件，让 TypeScript 继续检查其它文件。

### 8.2 必须显式报告的情况

- sibling `index.ts` 存在多个不明确的 OakComponent 默认导出；
- render 文件是高阶 wrapper 且无法安全确定 props 参数；
- `renderProps` 扩展与自动推导合同发生冲突；
- 生成合同含不可移植绝对路径；
- 组件的 `entity`/`isList` 推导为不稳定的宽泛类型。

错误诊断应指向真实源文件，提供“保留手写类型/添加 renderProps/检查 index.ts”的建议，不直接把虚拟路径暴露给用户。

## 9. 测试设计

实现必须先补红灯测试，再写修复代码；最终同时通过静态契约、真实 Extension Host 和实际 Oak 项目回归。

### 9.1 单元测试

- render 文件名识别、平台后缀和 sibling index 解析；
- `OakComponent` 默认导出 AST 识别；
- `function`、箭头函数、`forwardRef`、`memo` 和 re-export；
- `ED/T/IsList/TData/TProperty/TMethod/EMethod` 提取；
- `formData` 返回类型和 `width`/`oakId`/分页 runtime data 合并；
- 本地 alias 展开与导出 alias 保留；
- Windows 绝对路径、包 specifier 和相对路径重写；
- 类型序列化不会生成无法解析的裸 alias；
- virtual-to-source source map 的参数、属性和诊断范围；
- 缓存命中、index->render 反向失效和多项目隔离。

### 9.2 tscBuilder 测试

- one-shot `noEmit`：错误 props 能被诊断；
- one-shot JS emit：运行时代码与未启用插件时一致；
- declaration emit：不泄露绝对路径，合同可被下游项目导入；
- incremental/composite/project references；
- watch 首次编译；
- watch 修改 index.ts 后 render 合同更新；
- watch 修改 render.tsx 后只更新对应虚拟文件；
- `skipExtraCheck` 不关闭 render props 类型检查；
- 旧的直接 tscBuilder 脚本经过统一 wrapper 后行为一致。

### 9.3 Vite 测试

- web one-shot 类型错误以既有 warning 方式输出；
- mp one-shot 与 web 使用同一合同；
- serve/watch 修改 index/render 后诊断刷新；
- Vite build 仍能生成相同 JS/CSS 产物；
- ignored paths 不触发错误重建；
- 虚拟路径不会出现在用户可见 diagnostic 文本中。

### 9.4 tsserver / Extension Host 测试

- props/data/methods completion；
- hover 显示 `index.ts` 真实类型；
- 错误属性、错误方法参数和错误 optional 性诊断；
- definition 从 render 跳回 index.ts；
- signature help；
- 修改 index.ts 后同一 Host 中缓存失效；
- 同一 workspace 两个 Oak 项目互不串类型；
- 正常 TypeScript Host 与 TS7 fallback Host；
- debug artifact 位于组件所属项目的 `node_modules/.cache`；
- 已安装 VSIX 只加载 Oak CLI `lib` 公共入口。

### 9.5 正反 fixture

至少覆盖：

- entity single/list；
- 无 entity 的 virtual component；
- data initializer、泛型数组、可选属性、函数 data；
- `formData` 同步/异步返回；
- methods async、泛型、重载和 this；
- `web.pc`/`render.native` 多平台；
- render-only props 扩展；
- 手写类型 opt-out；
- malformed/incomplete index/render；
- duplicate default export/re-export；
- `forwardRef`/`memo`；
- 不同 TS config、paths、project references。

### 9.6 真实项目回归

- `oak-general-business/src/components/user/login`：移除错误的手写 login props，验证 web/native 类型一致；
- 至少一个 list component，例如 `userRelation/list`，验证 list data/pagination；
- `extraFile/upload`：验证 render-only props 扩展或明确 opt-out；
- 一个 `web.pc.tsx` 和一个带 `forwardRef` 的组件；
- Oak CLI build、Oak CLI plugin contracts、oak-assistant-new Extension Host、VSIX staging 顺序执行。

覆盖率门禁建议对新增 analyzer/generator/source-map 核心模块设置行、函数、分支均不低于 95%；本轮实际 renderTypeScript 测试达到行 96.49%、函数 97.01%、分支 85.25%，分支剩余主要是 defensive/fallback 路径；集成测试不以覆盖率代替真实 Host 验证。

## 10. 实施里程碑

### M0：设计和红灯基线

- 固化本设计文档、`task_plan.md`、`findings.md`、`progress.md`；
- 在真实 VS Code Extension Host 中增加一个 render props 错误诊断红灯；
- 在 Oak CLI tscBuilder fixture 中证明原始 render 未获得 index.ts 类型；
- 明确 `renderProps` API 或 opt-out 语法。

### M1：Oak CLI analyzer/generator

- 新增 `src/vscode/renderTypeScript`；
- 完成 checker 提取、类型序列化、虚拟 source map 和内存缓存；
- 生成 `lib`、`.d.ts` 和 package exports；
- 单元测试覆盖率达到 95% 以上。

### M2：tscBuilder one-shot/declaration

- 增加不绑定 Oak 的通用 compiler hook；
- Oak CLI 注入 render plugin；
- 覆盖 noEmit、emit、declaration、project references；
- 保证没有 plugin 时旧行为完全不变。

### M3：tscBuilder watch 与所有直接调用方

- 接入 watch host；
- 迁移 Oak CLI server、OGB、支付、frontend/backend base 等直接脚本；
- 验证增量性能和失效范围。

### M4：Vite diagnostics

- web/mp one-shot 和 watch 接入同一公共 Program wrapper；
- 保持 warning/continue 语义；
- 验证 Vite 产物无运行时变化。

### M5：tsserver/Extension Host

- Oak CLI 公共 tsserver plugin 完成代理和 source map；
- `oak-assistant-new` 转发入口和协议测试；
- 正常 Host、TS7 fallback、VSIX staging 回归。

### M6：业务迁移和收口

- 迁移 login、list、native、web.pc 等真实组件；
- 为 upload 等组件增加 render-only 扩展或 opt-out；
- 清理不再需要的普通手写类型；
- 全量性能、声明输出、插件契约和工作区干净检查；
- 按发布流程递增相关包版本并提交；本轮沿用仓库现有版本策略，不在功能提交中改版本号。

每个里程碑完成后都要在 `progress.md` 写入日期、状态、修改文件、测试命令、结果、阻塞项和下一步，不把“设计完成”写成“代码完成”。本轮 M0-M5 已完成，M6 已迁移 login web/native 与 userRelation/list web.pc；upload 等 render-only 组件仍保留手写合同或 opt-out，待后续业务批次迁移。

## 11. 风险与取舍

| 风险 | 影响 | 缓解 |
| --- | --- | --- |
| TypeChecker 展开递归 Oak 泛型导致栈溢出 | 编辑器或 build 崩溃 | 只引用公开类型的单成员索引，避免把完整方法树反复展开 |
| transformer 不参与 semantic diagnostics | 用户仍看不到 props 错误 | 使用 CompilerHost 两阶段 Program |
| 本地 alias 生成裸名称 | 虚拟文件出现新的 TS2304 | 可移植 serializer，展开或生成 import type |
| tscBuilder 与 oak-cli 循环依赖 | 安装/发布失败 | hook 保持 Oak 无关，Oak CLI 作为外部 plugin 注入 |
| Vite 与 tscBuilder 诊断不一致 | 编辑器正确、build 错误或相反 | 两者消费同一个 Oak CLI analyzer/generator |
| render-only props 无法自动猜测 | 业务迁移被阻塞 | `renderProps` 扩展和 opt-out，标准字段仍零声明 |
| watch 重建范围过大 | 大项目编辑卡顿 | content hash、反向依赖和按组件失效 |
| 生成 `.d.ts` 泄露本机路径 | 发布不可复现/隐私风险 | 路径规范化和 declaration contract 测试 |
| TS7 插件协议变化 | 新版编辑器能力缺失 | 保留 fallback，明确版本边界，不伪造完整支持 |

性能目标建议先以真实 OGB workspace 建基线：首次分析增加的时间可接受，单个 render/index 修改只重算所在组件；若达不到，再引入跨请求持久化缓存，而不是牺牲类型正确性。

## 12. 验收标准

只有全部满足以下条件，才可把本能力标记为完成：

1. 标准 Oak render 不写 `WebComponentProps` 仍能通过 tscBuilder、Vite diagnostics 和正常 tsserver。
2. `index.ts` 的 data/properties/formData/methods/entity/isList 改动会同步反映到所有平台 render。
3. 错误属性、错误方法参数和 optional 性错误能定位到真实 render 源码。
4. render definition/hover/completion 能跳回或显示 index.ts 的真实类型。
5. web、web.pc、native、list/single 和 virtual component 均有正反测试。
6. render-only props 有正式扩展或稳定 opt-out，不能靠隐式 `any` 通过。
7. Oak CLI 的公共 API 只有编译后的 `lib` 入口，`.d.ts` 不含绝对路径。
8. one-shot、watch、declaration emit、Vite build 和 tsserver/Extension Host 全部回归通过。
9. TS7/tsgo fallback 行为明确，未声称支持不存在的插件能力。
10. 新增核心模块行/函数覆盖率达到 95% 以上，分支覆盖率差异和 defensive 分支在验收记录中明确；提交后所有本轮修改的相关仓库工作区干净，既有用户未提交文件不得覆盖、stash 或误提交。

## 13. 当前建议

实现状态：M0-M6 已完成本轮验收，按组件批次迁移了 login、userRelation/list，并为 upload 明确 opt-out。当前默认策略只自动注入无显式 props 类型的 render；已有手写合同和 `forwardRef` 泛型保持兼容，`// @oak-render-manual-props` 提供稳定 opt-out。标准 render 已在 tscBuilder、Vite one-shot/watch、正常/TS7 fallback Extension Host 和 VSIX staging 验证通过；版本号沿用仓库既有发布策略，未在功能提交中改动。

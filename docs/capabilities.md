# oak-assistant 能力说明

本文档是 `oak-assistant-new` 的完整能力和维护上下文。后续会话在修改插件、Oak CLI 的 WXML 共享层或 TypeScript 协议前，应先阅读本文档，再查看对应源码和契约测试。

文档对应的当前版本：`oak-team.oak-assistant-new 3.7.2`。用户显示名为 `Oak Assistant (oak-team)`。当前 Oak CLI 工作区版本：`@xuchangzju/oak-cli 5.0.6`。

## 1. 插件解决什么问题

插件为 Oak 小程序项目中的 XML/WXML 模板提供类似 Vue/TypeScript 语言服务的开发体验：

- 看得懂微信原生组件、OakComponent 和第三方小程序组件。
- 在标签、属性、属性值、表达式和事件处理器位置给出补全、类型和文档。
- 把 WXML 中的数据、方法、循环变量、组件属性和模板声明连接回 TypeScript/LESS 源文件。
- 在编辑器中尽早发现标签、属性、作用域、`wx:key`、LESS class、资源引用和类型错误。
- 在 Oak CLI 编译小程序时复用同一套分析模型，形成编辑期和编译期一致的检查。
- 在编辑 `src/entities/*.ts` 时即时显示接近 schemaBuilder 的 Oak 实体语义错误，不必等到 `make:domain` 才看到首个错误。

插件不是小程序运行时，也不会执行 WXML 表达式；它把可静态分析的模板子集转换为 TypeScript 可理解的虚拟 TSX，并通过 source map 将结果映射回原始文件。

## 2. 支持范围和生效条件

### 2.1 文件范围

下列文件会作为 Oak 小程序模板进行完整分析：

- `src/pages/**/index.xml`
- `src/pages/**/index.wxml`
- `src/components/**/index.xml`
- `src/components/**/index.wxml`
- `src/**/*.wxml`

VS Code 文档语言可以是 `xml`、`html` 或 `wxml`。普通 XML 文件也可以使用格式化和部分语法能力，但不在 Oak 页面/组件路径下时不会启用完整的 Oak TypeScript 模板语义。

### 2.2 激活方式

扩展通过以下事件激活：

- `onLanguage:xml`
- `onLanguage:html`
- `onLanguage:wxml`
- `onStartupFinished`
- 工作区出现 `node_modules/.cache/oak-cli-wechat-mp-props/wechat-mp-component-props.json`

激活后会为 XML/WXML 注册格式化、补全、定义、悬浮、语义 token 和诊断监听器，并监听 metadata、LESS 文件和文档变化。

### 2.3 多项目工作区

插件按当前文档寻找最近的 Oak 项目根目录，而不是只使用 VS Code 的最外层 workspace 根目录。因此以下场景都应独立工作：

- 在 `oak/` 上级目录打开 VS Code，同时编辑 `oak-general-business`、`TripSlayer` 等子项目。
- 一个 workspace 内同时存在多个 Oak 项目。
- 每个项目使用不同的 metadata 文件。
- Windows 盘符大小写不同的路径。

组件、模板符号、LESS、`index.config.*` 和 TypeScript 项目解析都以当前文档所属项目为准，避免项目之间串 metadata。

## 3. 运行时架构和数据流

```text
XML/WXML 文档
    │
    ├─ WXML/LESS/资源/模板分析器 ──► 编辑器诊断、语义 token、跳转、悬浮
    │
    ├─ Oak CLI metadata + usingComponents/componentGenerics ──► 组件/属性/模板符号索引
    │
    └─ virtual TSX generator
          │
          ├─ Oak TypeScript server plugin
          │     └─ TypeChecker / LanguageService
          │
          └─ source map
                └─ 补全、悬浮、定义、诊断映射回 XML/WXML
```

职责边界如下：

| 层 | 主要职责 | 真实来源 |
| --- | --- | --- |
| Oak CLI | 编译期 WXML/XML 检查、原生组件目录、metadata、虚拟 TSX、build diagnostics、共享分析器 | `oak-cli` 编译流程 |
| VS Code 扩展 | 编辑器 provider、状态缓存、交互、i18n、诊断发布、source map 映射 | `oak-assistant-new` |
| tsserver plugin | 组合 WXML/Render child plugin，并基于当前 TypeChecker 为实体项目建立 Schema 语义快照 | `oak-assistant-new/typescript-plugin` + 内置 Oak CLI runtime |
| TypeScript | 真实组件 props、data、methods、循环项、表达式和错误类型推导 | 当前工作区 TypeScript 项目 |

Oak CLI 是 WXML 共享数据和编译期模型的权威来源。插件不应重新复制 native component catalog、虚拟 TSX 协议或 Oak 框架类型。

## 4. 编辑器能力

### 4.1 语法高亮和语义颜色

- 注册 WXML 语言及 XML/HTML 注入语法。
- 识别标签、属性、WXML 指令、事件绑定、Mustache 表达式、注释、CDATA 和 inline WXS。
- `wx:if`、`wx:for`、`wx:key` 等控制属性使用 keyword 语义 token。
- 事件属性名和事件处理器使用 function 语义 token。
- 组件标签使用 type 语义 token。
- WXML Mustache 中的原始比较运算符，如 `length > 1`、`index < items.length`，不会因为 XML 解析器限制被误标红。
- 注释、CDATA、WXS 内容和普通文本中的类标签字符串不会被当成真实标签。

### 4.2 Rainbow Tags

Rainbow Tags 对 XML/WXML 的开始标签和结束标签按 XML 嵌套深度使用低饱和度颜色：

- 同一层级的标签使用同一颜色。
- 开始/结束标签深度一致时保持同色，便于快速配对。
- 自闭合标签、注释、声明、Mustache 和 inline WXS 不会产生错误装饰。
- 支持 XML 和 WXML 文件。
- 可通过 `oak-assistant.rainbowTags.enabled` 关闭。
- 颜色使用 VS Code 主题 token/装饰，不会把属性值重新染色。

### 4.3 标签名称补全和自动闭合

在 `<` 后输入标签前缀时，候选包括：

- 微信原生组件完整标签目录。
- 当前页面/组件 `usingComponents` 中的 OakComponent。
- 当前页面/组件 `usingComponents` 中的微信 `Component`。
- 当前页面/组件 `componentGenerics` 中声明的抽象节点；`true` 声明提供标签识别，`{ default }` 进一步提供默认实现组件的真实类型。
- 可从 `index.config.ts/js`、metadata 或已安装包解析到的组件。

接受标签候选后：

- 普通标签插入 `tag>$0</tag>`。
- 光标放在开始/结束标签之间。
- 已经输入 `>` 时会消费多余的 `>`，避免生成 `>>`。
- 已明确输入 `/>` 时只替换标签名，不强行插入闭合标签。

### 4.4 标签属性补全

标签内部输入空格、属性前缀、`-`、`:`、`=` 或引号时会触发属性服务。属性候选来自多个来源并合并去重：

#### 微信原生组件

- 组件专属属性，如 `button.type`、`image.src`、`swiper.circular`。
- WXML 通用属性，如 `id`、`class`、`style`、`hidden`、`animation`。
- 控制指令，如 `wx:if`、`wx:for`、`wx:for-item`、`wx:for-index`、`wx:key`。
- `<template>`、`<import>`、`<include>`、`<wxs>` 的专属属性。
- 属性候选显示类型、说明、官方微信文档链接和插入 snippet。
- 枚举属性提供值候选，例如 `button type="primary|default|warn"`。
- boolean 属性提供 `true`/`false` 候选，并插入 WXML 兼容表达式。
- 原生组件专属事件属性根据 `eventhandle`/`eventhandler` 类型识别，如 `bindgetphonenumber`、`bindchooseavatar`、`bindload` 和 `binderror`。

#### OakComponent 和第三方组件

- 优先从虚拟 TSX/TypeScript 的真实 props 类型取得候选。
- TypeScript 不可用时，从 Oak CLI metadata 或 `index.config.*` 静态组件来源取得 fallback。
- OakComponent 不会把 metadata 的旧属性表和真实 TypeScript 属性重复显示。
- 原生 `Component` 不会错误追加 Oak runtime props，如 `oakPath`、`oakId`。
- 已声明的 kebab alias 用于属性查找、悬浮和类型映射；补全默认使用声明的 canonical name。

#### 补全结果合并规则

- metadata/native 候选先加入，保证官方类型和文档立即可见。
- TypeScript 候选随后加入，提供真实 OakComponent 属性和其他 TS 成员。
- 相同名称只保留一个候选，metadata 的官方详情优先。
- 独有的 TypeScript 候选通过 `resolveCompletionItem` 延迟请求 `completionDetails`，避免每次打开候选列表都扫描全部类型。

### 4.5 属性值和事件处理器补全

- 在 `type="`、`size="`、`open-type="` 等枚举属性值位置提供候选。
- 引号尚未闭合时也能触发值补全。
- `bindtap="`、`catchtap="`、`bindchange="` 等标准事件值按函数处理。
- `bind:custom="`、`catch:custom="`、`mut-bind:custom="`、`capture-bind:custom="` 和 `capture-catch:custom="` 支持自定义事件。
- 原生 `eventhandle` 属性和静态扫描到的 `triggerEvent('eventName', ...)` 都能生成事件监听属性和方法候选。
- 普通属性名如 `binding`、`catchword` 不会被误判成事件。
- 同级 `index.ts` 的 `methods` 和函数型 data 成员会作为事件处理器候选。

### 4.6 Mustache 表达式补全

在文本或属性值的 `{{ ... }}` 中提供：

- 同级 OakComponent `data` 字段。
- `properties` 字段。
- 明确属于 data 的函数成员。
- 同级方法和 Oak 注入的方法。
- 当前 `wx:for` 作用域中的 item/index 或自定义循环变量。
- WXS module 名称。
- Oak 框架注入的全局字段和方法。

`formData` 仅作为源映射和诊断依据，不会被无条件当成稳定 data 字段补全；只在 `formData` 返回但没有提前在 `data` 声明时给出警告。

### 4.7 悬浮提示

悬浮 provider 按优先级提供：

1. LESS class 定义信息。
2. 相对资源路径存在性和目标文件。
3. TypeScript 虚拟 TSX 的真实 quick info。
4. OakComponent/微信 Component 标签和属性 metadata。
5. 微信原生组件官方属性表和文档链接。
6. WXML 指令、事件、`wx:key` 和模板引用的说明。

组件标签悬浮会明确区分：

- `OakComponent`：来源是 TypeScript 组件文件，显示真实 props 类型。
- `微信 Component`：来源是 JS/metadata，显示原生属性和自定义事件，不追加 Oak runtime props。

`oak-assistant.hoverComponentTags` 或 `Toggle Component Tag Hover` 可以控制组件标签是否显示完整详情。

### 4.8 定义跳转

定义 provider 支持：

- WXML data/properties/methods/formData 字段跳转到同级 `index.ts`。
- 事件处理器跳转到同级方法或函数型 data 成员。
- `wx:for-item`、`wx:for-index`、默认 `item`/`index` 跳转到对应循环声明。
- `wx:key` 使用的循环项字段跳转到 TypeScript 循环项类型。
- `<template is="...">` 跳转到本文件或直接 import 的模板声明。
- `<import src="...">`、`<include src="...">` 和 `<wxs src="...">` 的相对资源跳转。
- `src="./..."`、`src="../..."` 等资源属性跳转到真实文件。
- `class="..."` 跳转到 LESS 选择器定义，包含 import 链和生成选择器。
- 组件标签跳转到组件源文件。
- 抽象节点标签存在 `componentGenerics.*.default` 时跳转到默认组件源文件。
- TypeScript quick info/definition 结果通过 source map 映射回原始 WXML。

### 4.9 XML/WXML 格式化

格式化 provider 支持所有文件型 `.xml` 和 `.wxml`：

- 按标签层级缩进。
- 长属性列表按 `oak-assistant.format.maxLineLength` 换行。
- 支持空格缩进和 tab 缩进。
- 保留 CRLF 行尾。
- 保留 inline WXS、CDATA、混合文本和有意义的行内空白。
- 对标签不完整、标签错配或无法安全构造树的文档拒绝重写，而不是破坏源文件。

### 4.10 多平台写法转换

在 `src` 下的 `.ts`/`.tsx` 文件上右键选择“转换为多平台写法”，插件按 Oak 的多端解析顺序生成平台文件：

- 第一步多选目标平台：Web、小程序、Native，以及可选的 Backend（默认勾选 Web、小程序和 Backend）。
- 第二步单选布局：
  - 目录结构：把 `foo.ts` 转换为 `foo/index.ts` 桶文件，并按平台生成 `foo/index.web.ts`、`foo/index.mp.ts`、`foo/index.native.ts` 和 `foo/index.backend.ts`。选 Backend 时 `index.ts` 从 `index.backend` 导出，否则按 Web > 小程序 > Native 的顺序从第一个选中平台导出。
  - 文件平铺：在原文件旁生成 `foo.web.ts`、`foo.mp.ts`、`foo.native.ts`；选择 Backend 时把原实现写入 `foo.backend.ts`，原 `foo.ts` 改写为桶文件，未选择 Backend 时原文件保持不变。
- 桶文件按原模块导出形态生成：默认导出使用 `export { default } from ...`，具名导出使用 `export * from ...`，无导出时使用 `import ...`；`export =` 模块会给出明确错误。
- 目录结构会移动原文件，因此会把源文件中的相对导入（`./x`、`../x`）自动补一级 `../`；平铺布局和就地转换 `index.ts` 不改写导入。
- 生成前显示确认列表，生成后可在提示条上撤销。任一目标文件或目录已存在时中止并提示，不覆盖已有内容。

## 5. 诊断能力

所有编辑器诊断使用 source `oak-assistant`；分析异常会发布可见的 `oak-wxml-analysis-failed` fallback diagnostic，而不是只写 Output Channel。

常用 diagnostic code：

| code | 含义 |
| --- | --- |
| `wxml-tag-unexpected-close` | 多余或错配的结束标签 |
| `wxml-tag-unclosed` | 开始标签没有对应结束标签 |
| `wxml-tag-incomplete` | 标签缺少最终 `>` |
| `oak-wxml-duplicate-attribute` | 同一标签重复属性，只标记后一个 |
| `oak-wxml-undeclared-method` | 事件处理器没有对应方法/函数 |
| `oak-wxml-undeclared-data` | 表达式字段无法解析到声明 |
| `oak-wxml-formdata-not-declared-in-data` | formData 字段未提前在 data 声明 |
| `oak-mp-xml-unknown-native-attribute` | 原生组件不支持该属性 |
| `oak-mp-xml-invalid-native-boolean` | 原生 boolean 属性值不合法 |
| `oak-mp-xml-invalid-native-number` | 原生 number 属性值不合法 |
| `oak-mp-xml-resource-not-found` | 相对资源不存在 |
| `oak-mp-xml-duplicate-loop-scope-name` | 循环作用域变量重复声明 |
| `oak-wxml-less-missing` / `oak-wxml-less-parse` | LESS 文件缺失或解析失败 |
| `oak-wxml-class-not-found` | class 没有在有效 LESS 选择器中找到 |
| `oak-wxml-analysis-failed` | 分析器异常时发布的可见 fallback |
| `TSxxxx` | 虚拟 TSX/TypeScript LanguageService 映射回来的类型诊断 |
| `TS9300`–`TS9327` | Oak Entity Schema、继承、属性、Action/Relation、locale、索引和元数据诊断 |
| `TS9399` | 实体诊断器内部分析失败的可见 fallback |

Oak CLI template-checks 中的 `OAK_MP_XML_*` code 会转换为小写连字符形式后发布，例如 `OAK_MP_XML_UNKNOWN_NATIVE_ATTRIBUTE` 会显示为 `oak-mp-xml-unknown-native-attribute`。

### 5.1 Entity Schema

实体诊断由独立 tsserver layer 负责，不调用或修改 schemaBuilder：

- 文件范围是每个 Oak 项目直接的 `src/entities/*.ts`/`*.tsx`；`.d.ts` 和更深子目录不作为项目实体入口。
- configured project 完全使用 tsconfig 项目图；没有 tsconfig 的 inferred project 才通过 `getExternalFiles` 补充同一 `src/entities` 下未导入的兄弟实体。依赖包 Schema 只作为继承/属性来源，不向依赖文件发布项目诊断。
- 按真实 schemaBuilder 行为检查 Schema 声明与 `Schema as Alias` 继承、循环和 diamond、多父/本地/ActionDef 属性冲突、`entity/entityId`、反向数组目标、Action/State/ActionDef、Relation、locale、索引、`recursiveDepth`/`localizedContent`/`style` 等元数据及继承冲突。
- ActionDef 生成的 `iState`/`ableState` 等属性会在空实体、索引和 enum locale 检查前加入模型；`id`、`$$createAt$$`、`$$deleteAt$$` 等固有字段可以用于索引。
- 继承链上同名且状态枚举兼容的 ActionDef 生成字段会按 schemaBuilder 去重；`T[]` 只有在 `T` 解析为实体 `Schema` 时才表示反向关系，primitive、本地 type alias 和值对象数组保留为普通存储属性。反向关系目标不需要动态 `entity/entityId` 字段对。
- 同名等价继承索引按 warning 显示；不同定义、同字段同类型索引和多个全文索引按 error 显示。非 `zh_CN` locale 覆盖缺失是 warning，项目已有 `zh_CN` 但某实体缺失时是 error。
- 一次 semantic diagnostics 请求返回当前文件所有可独立判断的问题，并按 source range/code 去重排序；不会因为第一条错误中止其他规则。
- 项目快照以 `Program + projectVersion + locale revision` 缓存；同版本其他实体文件请求只读取已生成的 diagnostics Map，未保存编辑和 locale 切换都会失效。
- TypeScript 7/tsgo 无法加载当前 tsserver plugin API，因此沿用已有兼容警告，不伪造完整 Entity Schema 结果。

后续 XML/WXML 小节编号顺延；以下能力仍保持不变。

### 5.2 XML/WXML 标签结构

- 未闭合开始标签。
- 未闭合结束标签。
- 开始/结束标签名称不一致。
- 多余的结束标签。
- 嵌套层级不正确。
- 不完整的开始/结束标签。
- 同一开始标签内重复属性，只标记第二次出现的属性，并在消息中指出第一次声明的位置。
- `<block>` 只允许 WXML 控制属性。
- 注释、CDATA、inline WXS 和 Mustache 比较表达式不产生误报。

### 5.3 WXML 控制属性和作用域

- `wx:elif` 必须紧跟有 `wx:if` 或 `wx:elif` 的兄弟节点。
- `wx:else` 必须紧跟有 `wx:if`/`wx:elif` 的兄弟节点，且不应带显式值。
- `wx:for-item`、`wx:for-index` 没有 `wx:for` 时给出诊断。
- `wx:for-item`、`wx:for-index` 必须是合法标识符。
- 默认循环变量是 `item` 和 `index`；没有显式声明时仍能补全、跳转和类型检查。
- 同一有效词法作用域中重复声明循环变量会给出精确诊断。
- 嵌套循环支持遮蔽和父级作用域访问，不会把不同层级的同名变量混为一谈。

### 5.4 `wx:key`

- 有 `wx:for` 时检查 `wx:key` 是否存在。
- 允许 `*this` 或合法字段名。
- `wx:key="id"` 会在循环项类型上检查 `id` 是否存在。
- `wx:key` 不在循环作用域或使用不存在字段时给出诊断。
- `wx:key` 的补全、悬浮和定义来自真实循环项类型。

### 5.5 表达式和事件

- WXML 中未在 `data`、`properties`、合法循环作用域或 Oak 注入上下文中声明的字段会警告。
- `formData` 只返回字段但未提前在 `data` 中声明时给出专门警告。
- 事件属性值按函数引用检查，拼写错误的方法名会给出类型诊断。
- 事件属性不再作为普通 string 值处理，因此函数语义颜色、补全、悬浮和跳转一致。
- 编译器会注入的 `t`、分页、加载、导航和 Oak 生命周期成员会被视为合法上下文。

### 5.6 组件属性类型

- OakComponent 属性使用真实 TypeScript props 类型检查。
- 原生微信 Component 属性使用 metadata/JS 扫描到的声明检查。
- 静态值会根据 boolean、number、string 和枚举定义做类型收窄。
- 组件来源无法解析时保留可用的 metadata/native fallback，不会让整个文件 provider 失效。
- OakComponent 和 native Component 的 runtime 属性集合严格分开。

### 5.7 原生组件属性

- 未知属性会根据微信原生组件目录给出诊断。
- 支持微信原生组件的通用属性、组件专属属性和事件属性。
- 原生目录中的官方说明和 URL 可用于悬浮和候选文档。
- 原生 `eventhandle`/`eventhandler` 属性会参与函数语义和事件检查。

### 5.8 LESS class

当模板存在静态 `class="..."` 时，插件会检查同级 `index.less` 的有效选择器集合：

- 解析同级 `index.less`。
- 解析相对 `@import`。
- 解析 `node_modules` 中的 LESS。
- 解析 `@project`、Oak 包别名和 paths 配置。
- 支持 LESS 嵌套选择器、组合选择器和生成后的有效 class。
- 匹配成功的 class 显示实线下划线、悬浮和定义跳转。
- 匹配失败的 class 保持原语法颜色并显示警告下划线。
- LESS 文件缺失、导入失败或语法错误会给出独立诊断。
- LESS 文件变化会刷新所有依赖它的 XML/WXML 诊断和链接装饰。

支持两种 Oak 项目 paths 位置：

- 根目录 `tsconfig.*.paths.json`/相关 paths 配置。
- `tsconfig/` 目录下的 paths 配置。

### 5.9 相对资源和模板关系

对于以 `./` 或 `../` 开头的属性值，插件会解析相对文件：

- `src`、`import`、`include`、`wxs` 等资源。
- 文件存在时提供跳转和悬浮。
- 文件不存在时给出缺失资源诊断。
- `<template>` 定义、使用和跨文件 import/include 关系可跳转。
- 动态表达式资源值不会被错误地当作静态文件路径。

## 6. TypeScript 虚拟 TSX 能力

### 6.1 虚拟文件

每个模板会生成一个内部虚拟 TSX 文件，文件名类似：

```text
src/pages/demo/index.__oak_xml.tsx
src/pages/demo/index.__oak_wxml.tsx
```

虚拟文件使用通用模板类型名，例如 `OakTemplateContext`、`OakTemplateSourceContext` 和 `OakTemplateComponentProps`，不会把业务项目名称、页面路径或 `Trip` 等业务名写进生成类型名。

虚拟 TSX 负责表达：

- `ctx.<name>` 模板上下文访问。
- Mustache 表达式。
- 属性表达式和静态属性值类型。
- `wx:for` 的 item/index 参数和嵌套作用域。
- `wx:key` 字段访问。
- WXS module 声明。
- 当前模板实际使用的 Oak/native 组件 props。

虚拟 TSX 不再手写完整 Oak runtime context，也不声明一个独立的伪造 `t` 函数；上下文由 tsserver plugin 从真实 Oak 类型中提取并组合。

### 6.2 Source map

虚拟 TSX 和源文件之间维护双向 source map：

- WXML 表达式标识符映射到虚拟 TSX 的精确区间。
- TypeScript diagnostic 映射回原始字段，而不是显示虚拟文件路径。
- TypeScript hover 映射回原始 WXML 表达式。
- TypeScript definition 映射回同级 TypeScript/组件源文件。
- source map 包含标准 `mappings`、`sourcesContent` 和 Oak 扩展字段 `x_oakMappings`。

标准 Oak Render 同样使用 Oak CLI 的虚拟 TypeScript 模块。Web Render 的 `*.less` 保留嵌套 selector scope；Native/iOS/Android Render 的 `.scss` / `.sass` 先经 Dart Sass 编译，只暴露 React Native transformer 可导出的独立 class，并将每个值声明为 `ViewStyle & TextStyle & ImageStyle`。变量、partials、`@use`、imports、项目 alias、补全、hover、定义跳转和依赖失效均复用这一链路。

当组件入口以名为 `OakComponent` 的 default import 引入另一个 Oak 组件并直接 default export 时，Oak CLI 会递归读取发布包 `src/components/**/index.ts`，直到最终直接 `OakComponent({...})` 实现，并改写其相对 import；中间 wrapper 不参与合同。Render contract 同时供 tsserver 和 tscBuilder 使用，并按 Program、组件和平台缓存。合同文件和消费 wrapper 保持在同一目录，最终复用源码仅作为 TypeChecker 分析、source map、诊断和定义跳转来源，因此严格 `rootDir` 项目不会把依赖包源码目录中的虚拟合同加入根文件。

### 6.3 OakComponent context 提取

tsserver plugin 收到请求后：

1. 从同级 `index.ts` 的 `OakComponent(...)`/`Component(...)` 导出中找到 options。
2. 使用 TypeChecker 读取真实 `OakComponentOption` 泛型参数。
3. 从真实 `this.state`、`this.props` 和框架方法类型收集上下文成员。
4. 对 data、properties、methods、formData 保留源声明映射。
5. 生成 `SourceContextFramework`、`SourceContextCustom` 和组合的 `SourceContext`。
6. 将上下文片段附加到虚拟 TSX，再调用 TypeScript LanguageService。

这样可以复用 `oak-frontend-base` 的真实类型，而不是复制一份容易过期的手写 runtime interface。

### 6.4 tsserver 请求协议

Oak CLI 暴露 `_oak:wechatMpTemplate` 请求，当前支持：

- `completion`
- `completionDetails`
- `hover`
- `definition`
- `diagnostics`

插件按需请求这些服务，并对虚拟文件、源码文件、请求位置、组件来源和 context 类型名进行缓存。组件和模板变化后会清理对应缓存并重新请求。

### 6.5 TypeScript 版本兼容

- TypeScript 6 及以下：启用 Oak TypeScript server plugin，提供完整虚拟 TSX 能力。
- TypeScript 7/tsgo：VS Code 当前不会加载旧 tsserver plugin API。插件会弹出本地化警告，提示切换到 TypeScript 6 或更低版本并重启 VS Code。
- TypeScript 7 fallback 保留：原生组件目录提示、metadata 属性提示、基础 WXML 诊断、格式化、LESS/资源跳转等，不会让整个插件消失。

## 7. metadata、组件来源和缓存

### 7.1 metadata 文件

默认路径：

```text
node_modules/.cache/oak-cli-wechat-mp-props/wechat-mp-component-props.json
```

metadata 主要包含：

- `version`
- `generatedAt`
- `components[]`
- `templates[]`

组件条目可能包含 `tagName`、`componentKind`、`sourcePath`、`componentPath`、`props`、`events` 和 `externalClasses`。

模板条目可能包含 `templatePath`、`scriptPath`、`scriptMtimeMs`、`usingComponents`、`data`、`properties`、`methods` 和 `formData` 及其源范围。

### 7.2 组件解析优先级

大致优先级为：

1. 当前项目 metadata。
2. 当前模板 metadata 中的 `usingComponents`。
3. 同级 `index.config.ts/js` 的静态 `mp.usingComponents` 与 `mp.componentGenerics`，或传统 `index.json` 的对应字段。
4. `componentGenerics.*.default` 默认实现组件；解析语义与 `usingComponents` 一致。
5. 相对组件路径、`@project`、Oak 包别名和 `node_modules` 包解析。
6. 原生微信组件共享目录。
7. TypeScript/JS 源码属性和 `triggerEvent` 静态扫描。

### 7.3 componentGenerics 抽象节点

插件识别以下两类声明：

```ts
componentGenerics: {
    selectable: true,
    'ueg-picker': {
        default: './ubPicker/index',
    },
}
```

- `true`：抽象标签属于当前模板作用域，可参与标签候选和标签结构分析；因为没有静态实现类型，不猜测 props。
- `{ default }`：解析 default 源文件，并把该组件作为抽象节点的编辑期默认类型。
- default 支持相对路径、`@project`、Oak 包 alias 和 `node_modules` 包路径，与 Oak CLI 构建期重写规则对齐。
- default 为 OakComponent 时，虚拟 TSX 使用 `typeof import(...).default`，因此属性补全、类型错误、悬浮和定义来自真实 TypeScript 类型。
- default 为微信 `Component` 时，继续使用源码 `properties`、`externalClasses` 和 `triggerEvent` 静态扫描结果。
- 当前实现不把 `true` 的抽象节点伪造为任意具体组件；调用方运行时通过 `generic:name="component-tag"` 覆盖实现时，抽象组件模板仍以其静态 default 作为可靠的编辑期基线。
- Oak CLI build 使用同一规则：所有抽象节点都属于合法自定义标签；只有静态 default 进入属性检查、metadata 和虚拟 TSX 类型诊断。

### 7.4 OakComponent 与微信 Component

`componentKind` 是关键边界：

- `oak`：允许从真实 TypeScript props 和 Oak runtime context 推导。
- `native`：只使用微信/第三方 Component 声明和原生属性，不追加 Oak runtime props。

第三方组件如 lin-ui 不能仅根据标签名猜测为 OakComponent；如果来源是 `miniprogram_npm` 或 WeChat `Component`，应显示为微信 Component。

### 7.5 native Component 事件扫描

对可解析的 JS/TS Component 源码，插件会扫描：

```js
this.triggerEvent('lintap', detail, options)
```

扫描到的事件会转换成 `bindlintap`、`bind:lintap`、`catchlintap`、`catch:lintap` 等监听属性候选，并用于悬浮、函数语义和事件处理器检查。

## 8. Oak CLI 编译期协作

Oak CLI 在 `start:mp`/小程序 build 中会使用相同的共享 WXML/LESS/native component 模型：

- 生成组件 props 和模板符号 metadata。
- 检查标签结构、重复属性、原生属性、控制指令、循环作用域、`wx:key`、LESS class、模板和资源关系。
- 生成虚拟 TSX 并运行 TypeScript diagnostics。
- 把错误按照 tscBuilder 风格映射回 XML/WXML。
- 输出统一的诊断 code、文件位置和用户可读消息。

对 tscBuilder/Vite diagnostics 显式传入 `--check-style-less` 时，同一入口还会检查 Web Render LESS Module 和 Native Render SCSS/Sass；未传入时保持默认构建行为。

插件通过 `@xuchangzju/oak-cli` 的公开导出消费这些能力，不应恢复复制完整 `oak-cli-lib` 或运行时同步副本。

扩展运行时始终解析 VSIX 自身 `node_modules/@xuchangzju/oak-cli` 中的内置编译 runtime，不会加载用户项目、同级 checkout、全局安装或 `OAK_CLI_ROOT` 指向的版本。开发和打包阶段可从同级 `../oak-cli` 构建并 staging 公开的 WXML/Render/componentReuse/LESS/Sass runtime，但不会把完整 Oak CLI 命令行、源码或测试打进安装包。

Oak CLI 相关源码和生成产物：

- `oak-cli/src/vscode/wechatMpTypeScript/`
- `oak-cli/lib/vscode/wechatMpTypeScript/`
- `oak-cli/src/vscode/wechatMpShared/`（TypeScript 能力源码）
- `oak-cli/lib/vscode/wechatMpShared/`（对外 JavaScript 和声明编译产物）

修改 CLI 的 TypeScript runtime 后必须先执行 Oak CLI `npm run build`，再验证插件与 VSIX；编辑器只读取 staging 后的 `lib` 公共入口，不直接读取 CLI `src/`。

## 9. 配置项和命令

### 9.1 VS Code 配置

| 配置 | 默认值 | 作用 |
| --- | --- | --- |
| `oak-assistant.metadataPath` | `node_modules/.cache/oak-cli-wechat-mp-props/wechat-mp-component-props.json` | metadata 相对/绝对路径，也支持路径数组 |
| `oak-assistant.hoverComponentTags` | `true` | 是否在组件标签上显示完整属性详情 |
| `oak-assistant.rainbowTags.enabled` | `true` | 是否启用 Rainbow Tags |
| `oak-assistant.format.maxLineLength` | `120` | 格式化时属性列表换行阈值，最小 40 |
| `oak-assistant.debug.enabled` | `false` | 是否写出虚拟 TSX 和 source map |

### 9.2 命令

- `oak-assistant: Create Oak Component`：仅在资源管理器 `src/components/**` / `src/pages/**` 文件夹菜单出现。依次输入相对路径，选择虚拟或当前项目/递归 Oak 依赖实体、Single/List 类型及 Web PC/微信小程序/Native/Desktop 多个平台；按当前目录类型生成 `CreateComponentConfig` 或 `CreatePageConfig`，且不覆盖已有目标。
- `oak-assistant: Convert to Multi-Platform`：仅在资源管理器 `src` 下的 `.ts`/`.tsx` 文件菜单出现。多选 Web/小程序/Native/Backend 平台后选择目录结构或文件平铺布局，按模块导出形态生成平台文件和 `index.ts` 桶文件；生成前显示清单，生成后可撤销，目标已存在时中止。
- `oak-assistant: Reload Metadata`：清理并重新读取 metadata，刷新打开文档诊断。
- `oak-assistant: Show Status`：显示当前文档是否受支持、项目根目录、metadata 路径、组件数量和当前补全上下文。
- `oak-assistant: Show Current Props`：显示光标所在标签的属性来源和属性名。
- `oak-assistant: Pick Current Prop`：通过 Quick Pick 选择当前标签属性。
- `oak-assistant: Toggle Component Tag Hover`：切换标签悬浮详情。

属性选择快捷键由 manifest 提供，包含 `Ctrl+Space`、`Alt+Enter` 和 `Ctrl+Alt+Space` 的 XML/WXML 组合绑定；如果与用户 keybinding 冲突，可以直接使用命令面板。

### 9.3 开发环境变量

- `OAK_CLI_ROOT`：仅供 VSIX 打包/开发工具选择 Oak CLI checkout；已安装扩展的运行时不会读取它。
- `OAK_VSCODE_EXECUTABLE`：指定 Extension Host 使用的 VS Code 可执行文件。
- `OAK_VSCODE_TEST_VERSION`：指定测试下载/使用的 VS Code 版本。
- `OAK_MP_XML_EXTENSION_PATH`：让测试从已安装/已打包的扩展目录加载。

## 10. Debug 模式

打开：

```jsonc
{
  "oak-assistant.debug.enabled": true
}
```

保存模板后，插件会在当前项目生成：

```text
<template-project>/node_modules/.cache/oak-mp-debug/
└── src/pages/demo/index.__oak_xml.tsx
└── src/pages/demo/index.__oak_xml.tsx.map
```

特点：

- 按模板向上最近的 `package.json` 确定所属 Oak 项目，并在该项目下按原始模板相对路径保存；多项目 workspace 不会共用外层根目录的 debug cache。
- `.tsx` 包含虚拟模板和 tsserver 追加的组件 context。
- `.map` 是标准 source map，包含 `sourcesContent` 和 `x_oakMappings`。
- 只在 TypeScript 能力启用并实际收到 diagnostics 请求时写出。
- TypeScript 7 fallback 不写未经检查的虚拟 debug artifact。
- 这些文件只用于排查生成结果，不应提交到 Git。

## 11. i18n

运行时用户可见信息统一从以下文件读取：

- `locales/zh_CN.json`
- `locales/en_US.json`

VS Code manifest 文案使用：

- `package.nls.json`
- `package.nls.zh-cn.json`
- `package.nls.zh-tw.json`

语言选择规则：

- `zh`、`zh-CN`、`zh-TW`、`zh-HK` 等中文 VS Code locale 使用 `zh_CN`。
- 英语和其他未覆盖语言使用 `en_US` fallback。
- 新增诊断、悬浮、命令、日志和状态文本时必须同时补齐中英文 key。
- locale 契约测试要求两套 JSON 的叶子 key 一致，并检查静态 key 都存在。

## 12. 测试和验证

当前插件契约/单元测试基线：`211/211`。

主要命令：

```powershell
npm run build
npm run test:contracts
npm run test:vscode
npm run package:vsix
```

测试覆盖：

- metadata、workspace 根目录和多项目隔离。
- 右键组件生成的精确目录范围、递归依赖实体、路径安全、平台文件组合、禁止覆盖和真实 Host 命令链路。
- native/Oak 组件标签、属性、类型、枚举、布尔值和事件。
- `componentGenerics` 的 default/true 声明、传统 JSON 配置和真实 Extension Host TypeScript 链路。
- WXML 标签、重复属性、控制指令、循环作用域和 `wx:key`。
- LESS class、import、paths、跳转、悬浮和诊断。
- 相对资源、模板 import/include、WXS。
- Oak data/properties/methods/formData 的补全、定义、悬浮和错误映射。
- 虚拟 TSX、source map、tsserver protocol、TypeScript 7 fallback。
- Rainbow Tags、格式化、i18n 和 debug artifact。
- 正常 Extension Host、TypeScript 7 fallback Host 和已安装 VSIX 目录加载。

Oak CLI 侧验证：

```powershell
cd ..\oak-cli
npm run build
node --test tooling/vscode/oak-wechat-mp-xml/test/typescript.contract.test.js
```

## 13. 已知边界

1. TypeScript 7/tsgo 目前无法加载完整 Oak tsserver plugin，只提供 fallback 能力。
2. WXML 表达式是可分析子集；微信运行时独有的动态语义不能全部等价转换为 TypeScript。
3. 动态拼接的 class 只能检查静态可推断片段，运行时任意字符串不会被猜测。
4. 没有 metadata 且没有可解析 `usingComponents` 或 `componentGenerics.default` 来源时，第三方/抽象组件完整 props 无法推导，只能保留通用 WXML 能力。
5. 原生组件自定义事件只有在 metadata、源码 `triggerEvent` 扫描或明确事件类型可见时才能获得完整事件提示；完全动态拼接的事件名无法静态发现。
6. 普通 XML 文件不在 Oak 模板路径时不会获得同级 `index.ts` 的 Oak 模板类型服务。
7. Debug artifact 是实现细节，不保证不同 Oak CLI 版本生成文本完全相同；应依赖 source map 和协议契约而不是字符串格式。
8. VSIX 依赖当前 Oak CLI 的公开 runtime 契约；升级 Oak CLI 的 virtual TSX/protocol 时必须同步插件和测试。

## 14. 新会话维护清单

修改能力时按以下顺序检查：

1. 先确定改动属于插件 provider、共享 WXML/LESS 模型、Oak CLI metadata，还是 tsserver virtual TSX/protocol。
2. 如果改动影响 Oak CLI 公开导出，先修改 CLI `src/`，运行 CLI build 生成 `lib/`，再验证插件。
3. 如果改动影响用户可见信息，同时更新 `locales/zh_CN.json`、`locales/en_US.json` 和 manifest locale（如适用）。
4. 为每个用户可见行为增加或更新契约测试；需要验证注册、缓存和 source map 时补 Extension Host 测试。
5. 更新本文档对应章节、`README.md` 摘要、`progress.md` 完成项和 `task_list.md` 维护清单。
6. 每次发布能力变更递增 `package.json`、`package-lock.json` 版本号，并重新打包 VSIX。
7. 运行 `git diff --check`，确认没有把 `node_modules/.cache/oak-mp-debug`、测试下载目录或真实配置文件提交进去。

## 15. 源码导航

| 目录/文件 | 内容 |
| --- | --- |
| `extension.ts` | 激活、配置、命令和 provider 注册 |
| `src/analysis/` | WXML、LESS、资源、模板和 Oak linking 分析 |
| `src/metadata/` | metadata 读取、组件解析、缓存和作用域 |
| `src/providers/completion.ts` | 标签、属性、值、事件和表达式补全 |
| `src/providers/hover.ts` | 组件、属性、原生目录、TypeScript 悬浮 |
| `src/providers/definition.ts` / `linked-definition.ts` | 资源、模板、循环、TS 符号定义跳转 |
| `src/providers/diagnostics.ts` | 分析结果发布和错误恢复 |
| `src/providers/formatting.ts` | XML/WXML 格式化 |
| `src/providers/rainbow-tags.ts` | Rainbow Tags 装饰 |
| `src/providers/style-navigation.ts` / `style-links.ts` | LESS class 悬浮、跳转和下划线 |
| `src/providers/typescript.ts` | 虚拟 TSX 请求、source map、tsserver completion details |
| `src/support/constants.ts` | WXML/native/Oak 常量和标签目录适配 |
| `src/support/workspace.ts` | workspace、项目根、metadata 路径解析 |
| `src/support/debug-artifacts.ts` | debug TSX/source map 输出 |
| `typescript-plugin/index.ts` | VS Code TypeScript server plugin callable 入口 |
| `scripts/package-vsix.ts` | VSIX staging 和发布包内容控制 |
| `test/` | 契约测试、TypeScript 测试和 Extension Host 测试 |

## 16. 非小程序 Render Props 自动推导

Web、Web PC、Native 和 Desktop render 已能从同级 `index.ts` 自动获得完整 props。直接 `OakComponent({...})` 入口从 formData、data、properties 和 methods 推导；复用组件入口递归读取发布包 `src/components/**/index.ts` 的最终实现，消费组件继续拥有自己的 Render/XML/config/style/locales。编辑器提供 props 展开 hover、data/methods 补全、诊断和定义跳转，编译器默认不改变未声明 props 的 `.d.ts`，显式使用 `--emit-injection-types` 时才输出推导 contract。原始设计、测试矩阵和实现背景见 [`render-props-type-inference-design.md`](render-props-type-inference-design.md)。

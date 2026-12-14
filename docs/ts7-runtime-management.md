# Zed 与 oa 的 TypeScript 7 运行时管理

运行时设计与配置

Zed 和 `oa` 共用当前用户安装的 TS7 SDK 与原生编译器。每个语言服务独立启动编译器，保留各自的工作区、未保存文档和诊断快照。VS Code 继续使用编辑器提供的 SDK 和现有 tsserver 插件，保持现有设置、进程和更新机制。

## 启动与更新

| 场景 | 预期行为 |
| --- | --- |
| Zed 只启动 `oak-workspace-setup` | 不下载、不检查更新、不启动编译器 |
| 首次启动 Oak LSP 或首次在项目中启动 `oa` 服务 | 解析配置，按需下载并校验运行时，初始化成功后才报告就绪 |
| 已有可用缓存 | 立即使用缓存。启用自动更新时，每次新服务启动后在后台查询版本 |
| 检测到新版 | 下载到独立版本目录，通过启动验证后更新默认版本。现有进程继续使用原版本，下一次启动生效 |
| 更新失败或离线 | 已有服务和可用缓存继续工作。首次安装无可用版本时，明确报告失败原因、下载源和手动配置入口 |
| 已指定本地路径 | 只使用指定安装，不联网、不改写。路径无效时报告缺失项和修复方式 |

`oa start .` 继续先检查 `oak.config.ts` 和 `node_modules`。重复调用时复用存活服务。`alive`、`diagnose`、`logs`、`create`、`transfer` 和 `stop` 不触发安装或更新。普通 TS 项目在 Zed 中继续由原生 TS7 提供语言服务，Oak 增强按文件所属项目启用。

## 配置与版本选择

用户级 `config.json` 由两端共享。Zed 的 `lsp.oak-assistant.initialization_options.ts7` 可覆盖 `autoUpdate` 和 `channel`，也可开启 `forceCdn`。缺省值如下。

```json
{
  "ts7": {
    "path": "",
    "autoUpdate": true,
    "channel": "rc",
    "forceCdn": false,
    "cdnUrl": "https://registry.npmmirror.com"
  }
}
```

- `path` 为空时自动管理。手动模式接受包含 `node_modules/typescript` 和对应平台包的安装根目录。仅有 `tsc.exe` 无法提供 Oak 所需的 SDK。
- `autoUpdate` 控制已有版本时的后台检查。关闭后仍允许首次安装和用户主动更新。完全离线部署可指定已准备好的本地目录。
- `channel` 默认 `rc`，在 TS 7.1 及以上的 7.x 正式版和 RC 中从 Registry 的 dist-tags 按语义版本选择最高可用版本。`stable` 仅选正式版，`next` 额外允许开发版。自动更新不降级、不跨到 TS8。找不到符合条件的版本时列明原因。
- `forceCdn` 关闭时优先使用 npm 官方源，源不可用时尝试 `cdnUrl`。首版 CDN 按兼容 npm Registry 的 HTTPS 镜像处理。强制模式下版本查询、两个安装包及重定向均限定在指定镜像，不能因元数据中的绝对地址回到官方源。该选项只影响 TS7 下载，Zed 扩展自身的语言服务器下载仍沿用现有渠道。

可执行路径和下载源只接受用户信任的配置。Zed 初始化参数可能来自工作区，`path` 和 `cdnUrl` 只从用户级 `config.json` 读取。默认镜像允许跳转到 `cdn.npmmirror.com`，自定义镜像使用同源下载。

## 安装与缓存

| 平台 | 配置目录 | 运行时缓存根目录 |
| --- | --- | --- |
| Windows | `%LOCALAPPDATA%/oak-assistant` | 同配置目录 |
| macOS | `~/Library/Application Support/oak-assistant` | `~/Library/Caches/oak-assistant` |
| Linux | `$XDG_CONFIG_HOME/oak-assistant` | `$XDG_CACHE_HOME/oak-assistant` |

Linux 未设置对应变量时分别使用 `~/.config` 和 `~/.cache`。缓存按系统和架构隔离。以下为 Windows x64 示例。

```text
runtimes/typescript/win32-x64/
├── current.json
└── 7.1.1-rc/
    └── node_modules/
        ├── typescript/
        └── @typescript/typescript-win32-x64/
```

1. 解析同一版本的 `typescript` 和 `@typescript/typescript-<platform>-<arch>`。两包必须同时可用。全程不修改业务项目依赖，不调用项目安装脚本。
2. 按平台与架构协调并发安装。获得安装锁后重新检查缓存。首次安装的其他进程等待并复用结果，已有可用版本的进程继续启动。安装进程异常退出后允许恢复。
3. 在缓存所在文件系统的临时目录下载并校验两个包的 `dist.integrity`。限制解压目标在临时目录内，验证包名、版本、可执行权限以及 SDK 导出。用同一套文件验证 LSP 初始化及异步 API 连接，失败时保留原版本。
4. 完成校验后发布版本目录，原子更新 `current.json` 中的当前与上一可用版本。保留安装版本以支持回退及手动切换，自动更新不覆盖运行中的文件。

## 操作入口

在用户级配置中设置 `ts7.path` 可指定目录，将其设为空字符串可恢复自动下载。`oa ts` 是全局管理命令，可从 Zed 的终端或其他终端运行。

| 命令 | 作用 |
| --- | --- |
| `oa ts version` / `oa ts list` | 查看运行时来源、路径、默认版本及已安装版本。运行中项目的实际版本由 `oa alive .` 显示 |
| `oa ts check` / `oa ts update` | 查询可用版本或立即安装更新，下一次启动生效 |
| `oa ts install <version>` | 安装指定版本，不切换默认版本 |
| `oa ts use <version>` / `oa ts rollback` | 选择已安装版本或回退到上一可用版本。需要长期固定时关闭自动更新 |
| `oa ts open` | 打开运行时缓存目录 |

## 仓库接入顺序

1. 在 `src/runtime/` 实现共享的配置解析、下载与版本选择。保留开发依赖用于类型检查和可重复测试。
2. 调整 [Zed 服务入口](../src/adapters/zed/server.ts) 和 [模板高亮](../src/adapters/zed/template-highlighting.ts)，收到初始化配置并确定版本后再加载 `ast`、`async`、`fs`。把同一安装下的编译器路径交给 [TS7 后端](../src/adapters/zed/ts7-backend.ts)。
3. 让 [CLI 检查器](../src/cli/checker.ts) 走相同的初始化流程，在 [oa 入口](../src/cli/oa.ts) 单独处理全局管理命令。
4. 在 [Zed 打包脚本](../scripts/package-zed.ts) 移除 TS7 SDK 和编译器的复制及下载步骤，同步调整 [Rust 启动检查](../adapters/zed/src/lib.rs)、安装脚本、发布测试和说明。其他平台依赖继续按现有方式分发。

## 验收清单

- [ ] 解包检查 Zed 发布物不含 TS7 SDK 或原生编译器。VS Code 无新增下载、设置和编译器进程。
- [ ] 空缓存下同时启动 Zed 和两个 `oa` 项目，每个平台版本只安装一次。中断安装后可恢复。
- [ ] 有缓存时断网或模拟慢源，首个语言请求无需等待更新。更新完成后，运行中版本不变，重启可见新版本。
- [ ] 覆盖指定路径、关闭更新、强制镜像、错误校验值、SDK 与二进制版本不符、版本回退和无缓存离线场景。
- [ ] 验证普通 TS 的补全、诊断和跳转，以及混合工作区的 Oak Render、模板、实体和样式分析。检查 `oa diagnose` 热请求没有版本查询。

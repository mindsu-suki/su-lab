# su-lab

自用的 Agent 插件与实用工具集合（同时支持 **Claude Code** 和 **Pi**）。本仓库**本身就是一个标准的 Claude Code 插件市场（Marketplace）**，同时也是标准的 **Pi Package**（根目录 `package.json` 声明 `pi.extensions`）。

## Claude Code 版一键安装（推荐）

只需一条命令（终端 PowerShell / bash 里执行，或在 Claude Code 会话里输入前面加 `!` 执行）：

```bash
claude plugin install accurate-statusline --marketplace mindsu-suki/su-lab
```

它的作用是：**自动添加市场（如果还没添加）并立即安装插件**，不用分两步。

装好后：
- 新开的 Claude Code 会话自动生效（当前已打开的会话输入 `/reload-plugins` 或重启 Claude Code 生效）。
- **不需要手动改 `settings.json`**：状态栏类插件以原生 Mod 形式直接接管状态栏绘制，卸载即彻底还原。
- 想卸载时执行 `/plugin uninstall accurate-statusline@su-lab` 即可。
- 想自定义显示哪些模块，运行 `/plugin configure accurate-statusline@su-lab` 或 `/config` 找到插件配置项即可勾选开关。

> 提示：如果你之前用脚本方式在 `~/.claude/settings.json` 里手动配置过 `statusLine`，Mod 版默认会尊重并保留旧命令的输出。想切换到 Mod 原生版，删掉 `settings.json` 里的 `statusLine` 字段即可。

### 效果预览

```text
Kimi K3.2 Flash D:/project main* │ Context 32k/400k (8%) │ in 1.06M out 40.8k · Cache 97% │ TTFT 1.2s (avg)
```

- `Context`：当前上下文占用（<50% 绿 / ≥50% 黄 / ≥80% 红）
- `in` / `out`：本场会话真实累计输入/输出 token（按消息 ID 去重）
- `Cache`：输入 token 缓存命中率
- `TTFT (avg)`：最近 20 次模型请求的平均首 Token 等待时间（反映网关与模型响应速度）
- 不显示失真的估算价格

## Pi 版一键安装（accurate-statusline for Pi）

一条命令：

```bash
pi install git:github.com/mindsu-suki/su-lab
```

装好后重启 `pi` 或执行 `/reload` 生效。在 Pi 会话中输入 `/statusline` 可随时在自定义状态栏和 Pi 默认 footer 之间切换。

详见 [plugins/pi-accurate-statusline/README.md](./plugins/pi-accurate-statusline/README.md)。

## 插件清单

| 插件 | 适用 Agent | 简介 | 运行要求 |
| --- | --- | --- | --- |
| [accurate-statusline](./plugins/accurate-statusline/) | Claude Code | 只显示真实数字的状态栏：模型 / 路径 / Git、`Context` 占用、会话去重累计 `in` / `out`、`Cache` 命中率、`TTFT` 平均首 Token 等待时间。默认不显示失真的估算价格。 | 原生 Mod 版需 Claude Code >= 2.1.287；另有 Node >= 18 命令行版兼容旧版 |
| [pi-accurate-statusline](./plugins/pi-accurate-statusline/) | Pi | 同一套指标口径的 Pi 原生扩展（`setFooter` 接管 footer，原生流式事件测真实 TTFT，自动取 `Model.name` 显示名） | Pi（`@earendil-works/pi-coding-agent`） |

## 本地开发调试（不走 GitHub）

想边改代码边测试本地未推送的版本：

```bash
# 在仓库根目录执行，将本地目录作为市场添加
claude plugin marketplace add ./

# 安装后修改了插件代码，在 Claude Code 会话中执行：
# /reload-plugins
```

## 仓库结构

```text
su-lab/
├── .claude-plugin/
│   └── marketplace.json          # 声明本仓库为插件市场（Claude Code 原生格式）
├── package.json                  # 声明本仓库为 Pi Package（pi.extensions 指向 Pi 版入口）
├── plugins/
│   ├── accurate-statusline/      # Claude Code 版（Mod + 命令行脚本）
│   └── pi-accurate-statusline/   # Pi 版扩展
├── CONTRIBUTING.md
├── LICENSE
└── README.md
```

## 新增一个插件

参考 [CONTRIBUTING.md](./CONTRIBUTING.md)：在 `plugins/` 下新建独立目录，在 `.claude-plugin/marketplace.json` 的 `plugins` 数组中注册，补齐 `README.md` 和测试。

## License

[MIT](./LICENSE)

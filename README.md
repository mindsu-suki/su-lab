# su-lab

自用的 Agent / Claude Code 插件与实用工具集合。本仓库**本身就是一个标准的 Claude Code 插件市场（Marketplace）**，支持一行命令一键安装所有插件。

## 一键安装（推荐）

只需要在 Claude Code 会话里依次执行下面两条斜杠命令：

```text
/plugin marketplace add mindsu-suki/su-lab
/plugin install accurate-statusline@su-lab
```

或者在终端（PowerShell / bash）里执行等价命令：

```bash
claude plugin marketplace add mindsu-suki/su-lab
claude plugin install accurate-statusline@su-lab
```

装好后：
- 新开的 Claude Code 会话自动生效（当前已打开的会话输入 `/reload-plugins` 立即生效）。
- **不需要手动改 `settings.json`**：状态栏类插件以原生 Mod 形式直接接管状态栏绘制，卸载即彻底还原。
- 想卸载时，在会话里执行 `/plugin uninstall accurate-statusline@su-lab` 即可。
- 想自定义显示哪些模块，运行 `/plugin configure accurate-statusline@su-lab` 或 `/config` 找到插件配置项即可勾选开关。

> 提示：如果你之前用脚本方式改过 `~/.claude/settings.json` 的 `statusLine`，Mod 版默认会尊重并保留你已有的 `statusLine` 命令输出；想用 Mod 原生版替代它，运行插件目录下的 `node uninstall.mjs` 或手动删掉 `settings.json` 里的 `statusLine` 字段即可。

## 插件清单

| 插件 | 类型 | 简介 | 运行要求 |
| --- | --- | --- | --- |
| [accurate-statusline](./plugins/accurate-statusline/) | Mod / StatusLine | 只显示真实数字的状态栏：模型 / 路径 / Git、`Context` 占用、会话去重累计 `in` / `out`、`Cache` 命中率、`TTFT` 平均首 Token 等待时间。默认不显示失真的估算价格。 | 原生 Mod 版需 Claude Code >= 2.1.287；另有 Node >= 18 命令行版兼容旧版 |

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
├── plugins/
│   └── <plugin-name>/
│       ├── .claude-plugin/
│       │   └── plugin.json       # 插件清单（含 userConfig 可视化配置项）
│       ├── hooks/                # 原生 Mod 代码（若插件采用 Mod 方式）
│       ├── README.md
│       └── ...
├── CONTRIBUTING.md
├── LICENSE
└── README.md
```

## 新增一个插件

参考 [CONTRIBUTING.md](./CONTRIBUTING.md)：在 `plugins/` 下新建独立目录，在 `.claude-plugin/marketplace.json` 的 `plugins` 数组中注册，补齐 `README.md` 和测试。

## License

[MIT](./LICENSE)

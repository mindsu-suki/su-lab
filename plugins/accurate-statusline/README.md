# accurate-statusline

一个**只显示真实数字**的 Claude Code 状态栏。支持两种使用方式：

1. **原生 Mod 插件（推荐）**：通过 Claude Code 官方插件市场一键安装，不改 `settings.json`，内置 `/config` 可视化开关。
2. **命令行脚本版（兼容旧版）**：适用于 Claude Code < 2.1.287 或习惯用 `settings.json` 管理 `statusLine` 的用户。

默认状态栏（或不少常见脚本）会把 Claude Code 按官方刊例价估算的美元数字当成实际扣费显示，或者把「当前上下文里的 token 数」和「最后一小轮的输出 token 数」当成整场会话的累计用量。在第三方网关 / 包月 / 中转模型下，这些数字往往严重失真。

`accurate-statusline` 的原则是：**算不准的就不显示，显示的必须口径明确、能自洽。**

## 效果预览

```text
Kimi K3.2 Flash D:/project main* │ Context 32k/400k (8%) │ in 1.06M out 40.8k · Cache 97% │ TTFT 1.2s (avg)
```

## 各字段口径

| 段落 | 含义与来源 |
| --- | --- |
| `Kimi K3.2 Flash` | 模型显示名（优先匹配 `/model` 菜单里配置的 `label`，自动去掉 `[1m]` 后缀，不再裸显示模型 ID） |
| `D:/project main*` | 当前目录短路径，以及 Git 分支（有未提交改动时带 `*`，非 Git 仓库不显示） |
| `Context 32k/400k (8%)` | 当前上下文窗口占用 / 窗口大小 / 百分比（三者强制自洽，不画粗格子进度条） |
| `in 1.06M out 40.8k` | **本场会话真实累计**输入 / 输出 token。按 `message.id` 去重（同一回复拆成 thinking / text / tool_use 多行不会重复计数），包含 `cache_read` 与 `cache_creation` |
| `Cache 97%` | 输入 token 中缓存读取（`cache_read_input_tokens`）的占比 |
| `TTFT 1.2s (avg)` | 平均首 Token 等待时间（最近 20 次模型请求的滑动平均）。从发起请求到收到第一个内容 token 的真实耗时；<2s 绿、<5s 黄、≥5s 红 |

> **关于价格**：默认**不显示 `$` 金额**。Claude Code 传入的 `total_cost_usd` 是按内置官方价目表估算的等价金额，在使用非官方网关、包月套餐或私有部署时与真实扣费无关，因此默认去掉以免误导。

## 方式一：原生 Mod 插件一键安装（推荐）

要求：Claude Code >= 2.1.287（原生支持 Mod）。

一条命令即可（自动添加市场并安装）：

```bash
claude plugin install accurate-statusline --marketplace mindsu-suki/su-lab
```

也可以直接在 Claude Code 会话输入框里粘贴这一行（前面加上 `!` 让它直接运行）：

```text
! claude plugin install accurate-statusline --marketplace mindsu-suki/su-lab
```

安装后：
- **零配置改动**：不修改 `settings.json` 的 `statusLine` 字段，通过引擎的 `StatusLine` 渲染钩子直接绘制。
- **生效时机**：新开会话立即生效；当前已打开的会话运行 `/reload-plugins` 即可。
- **优先级约定**：如果 `settings.json` 里已经配置了其他 `statusLine` 命令且它已有输出，插件会自动让位、不重复显示。
- **卸载干净**：`/plugin uninstall accurate-statusline@su-lab`，不留下任何配置残留。

### 自定义显示模块（仅 Mod 版）

在会话中运行 `/config`（或在终端运行 `claude plugin configure accurate-statusline@su-lab`）可以勾选以下开关：

| 配置项 | 默认值 | 说明 |
| --- | --- | --- |
| `showModel` | `true` | 显示模型名 |
| `showDir` | `true` | 显示当前目录 |
| `showGit` | `true` | 显示 Git 分支与 `*` 脏标记 |
| `showContext` | `true` | 显示 `Context` 占用与百分比 |
| `showTokens` | `true` | 显示 `in` / `out` 累计 token |
| `showCache` | `true` | 显示 `Cache` 命中率 |
| `showTtft` | `true` | 显示 `TTFT` 平均首 Token 等待时间 |
| `refreshIntervalMs` | `3000` | 后台统计刷新间隔（毫秒） |

## 方式二：命令行脚本版（兼容旧版）

要求：Node.js >= 18（零 npm 第三方依赖），支持 Windows / macOS / Linux。

### 一键安装

```bash
cd plugins/accurate-statusline
node install.mjs
```

安装脚本会自动备份你原来的 `settings.json`，并把 `statusline.js` 复制到 `~/.claude/accurate-statusline.js`。

### 手动安装

将 `statusline.js` 复制到 `~/.claude/accurate-statusline.js`，在 `~/.claude/settings.json` 中加入（Windows 路径用正斜杠）：

```json
{
  "statusLine": {
    "type": "command",
    "command": "node \"C:/Users/<你的用户名>/.claude/accurate-statusline.js\""
  }
}
```

### 环境变量开关（仅命令行版）

默认全部开启。将对应变量设为 `0` / `false` / `off` 即可隐藏该段：

- `STATUSLINE_SHOW_MODEL`、`STATUSLINE_SHOW_DIR`、`STATUSLINE_SHOW_GIT`
- `STATUSLINE_SHOW_CONTEXT`、`STATUSLINE_SHOW_TOKENS`、`STATUSLINE_SHOW_CACHE`、`STATUSLINE_SHOW_API`

命令行版支持 `NO_COLOR=1` 关闭颜色，并会根据 `Context` 占用比例变色（≥50% 黄、≥80% 红）。

### 卸载

```bash
node install.mjs --uninstall
# 或者
node uninstall.mjs
```

> **CLI 版说明**：命令行脚本版（方式二）无法拦截模型的流式响应块，拿不到精确的首 token 时间，因此最后一段保留显示 `API` 累计实际耗时（或设 `STATUSLINE_SHOW_API=0` 隐藏）。想要 `TTFT` 平均首 Token 延迟请使用方式一的 Mod 版。

## 隐私与性能

- **零网络访问**：只读取 Claude Code 自身提供的会话信息和本机会话记录，不访问网络或第三方工具。
- **增量读取**：Mod 版按字节区间增量读取 `transcript` 并妥善处理跨块 UTF-8 字符与未写完的半行；命令行版使用系统临时目录缓存扫描偏移，单次运行约 100–300ms。
- **去重统计**：按 `message.id` 维护有限窗口去重集合（上限 4000 条），精确统计累计 token。

## 运行测试

```bash
# 命令行版单元测试（Node >= 18）
node --test statusline.test.mjs

# Mod 版官方引擎沙盒测试与静态校验
claude plugin validate .
claude plugin test .
```

# accurate-statusline for Pi

Pi（`@earendil-works/pi-coding-agent`）版真实状态栏扩展。

## 效果

```text
Kimi K3.2 Flash  │  su-lab (main)  │  Context 32k/1M (3%)  │  in 1.06M out 40.8k · Cache 95%  │  TTFT 1.2s (avg)
```

- **模型显示名**：直接使用 Pi `Model.name`（如 `Kimi K3.2 Flash`），不是原始 id。
- **目录与分支**：当前目录名 + Git 分支（分支变化由 Pi 原生 `footerData.onBranchChange` 推送，无需自己起 `git` 进程）。
- **Context**：`ctx.getContextUsage()` 的当前上下文占用与窗口比例，`<50%` 绿 / `>=50%` 黄 / `>=80%` 红。
- **in / out**：会话累计输入/输出 token（输入 = `input + cacheRead + cacheWrite`，含缓存，口径清晰不重复）。
- **Cache**：累计缓存命中率 `cacheRead / 总输入`。
- **TTFT (avg)**：最近 20 次模型请求的平均首 Token 等待时间。在 `before_provider_request` 记录起点，收到首个正文/思考/工具增量（`text_delta` / `thinking_delta` / `toolcall_delta`）时结算，排除协议 `start` 空帧。`<2s` 绿 / `<5s` 黄 / `>=5s` 红。
- **不显示**估算价格（第三方网关下常失真）与进程墙钟时间。

## 一行安装

```bash
pi install git:github.com/mindsu-suki/su-lab
```

装好后重启 `pi` 或在会话里执行 `/reload` 即可生效。

本地调试仓库代码时也可以直接安装本地目录（不会复制文件，改完代码 `/reload` 即可）：

```bash
pi install D:/project/su-lab        # 换成你的本地克隆路径
```

## 日常使用

| 命令 | 作用 |
| --- | --- |
| `/statusline` | 在“本插件状态栏”与“Pi 默认 footer”之间切换（重启后仍按配置文件决定） |
| `/statusline on` / `/statusline off` | 强制开启 / 关闭 |

卸载：

```bash
pi remove git:github.com/mindsu-suki/su-lab
```

若是本地路径安装，则执行 `pi remove <你当时安装的本地路径>`。

## 自定义开关

编辑 `~/.pi/agent/accurate-statusline.json`（可选文件，不存在则用默认全开）：

```json
{
  "enabled": true,
  "autoPrioritize": true,
  "indent": 2,
  "showModel": true,
  "showDir": true,
  "showGit": true,
  "showContext": true,
  "showTokens": true,
  "showCache": true,
  "showTtft": true
}
```

改完后执行 `/reload` 生效。`indent` 控制左侧缩进空格数（默认 `2`，设为 `0` 即贴最左）。

`autoPrioritize`（默认 `true`）：Pi 按 `settings.json` 里 `packages` 数组顺序串行加载扩展与执行 `session_start`。插件每次加载会自动检查自己是否排在 `packages` 第一位，不在则自动移到第一位（原子写入，不影响其他包），让下次启动时状态栏最早接管、减少默认 footer 停留。设为 `false` 可关闭此行为。

## 兼容性提示

本扩展通过 `ctx.ui.setFooter` 接管底部 footer。若你同时启用了其他接管 footer 的 UI 扩展，后加载者生效，可用 `/statusline` 随时切回默认 footer。

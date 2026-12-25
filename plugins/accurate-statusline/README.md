# accurate-statusline

一个**只显示真实数字**的 Claude Code 状态栏（StatusLine）。

默认状态栏（或不少常见脚本）会把 Claude Code 按官方刊例价估算的美元数字当成实际扣费显示，或者把「当前上下文里的 token 数」和「最后一小轮的输出 token 数」当成整场会话的累计用量。在第三方网关 / 包月 / 中转模型下，这些数字往往严重失真。

`accurate-statusline` 的原则是：**算不准的就不显示，显示的必须口径明确、能自洽。**

## 效果预览

```text
Kimi K3.2 Flash D:/project main* │ Context 32k/400k (8%) │ in 1.06M out 40.8k · Cache 97% │ API 48s
```

配色以灰白为主，只给关键数值上色：

- 模型名（青色）、当前目录（蓝色）
- Git 分支（紫色，带未提交改动时显示黄色 `*`；非 Git 目录自动省略）
- `Context`：占用 ≥ 50% 变黄，≥ 80% 变红
- 支持 `NO_COLOR=1` 关闭全部颜色

## 各字段口径

| 段落 | 含义与来源 |
| --- | --- |
| `Kimi K3.2 Flash` | 模型显示名（若形如 `auto/xxx` 会自动取最后一段） |
| `D:/project main*` | 当前目录（根下二级目录保留盘符以避免同名混淆）与 Git 分支/脏状态 |
| `Context 32k/400k (8%)` | 当前上下文窗口占用 / 窗口大小 / 百分比。若分母与 Claude Code 给定的百分比不一致会自动校准，保证三者永远对得上；不画容易误导的粗格子进度条 |
| `in 1.06M out 40.8k` | **本场会话真实累计**输入 / 输出 token。从 Claude Code 自身的 `transcript_path` 会话记录中按 `message.id` 去重统计（同一条回复拆成 thinking、text、tool_use 多行也不会重复累加），包含 `cache_read` 与 `cache_creation` |
| `Cache 97%` | 输入 token 中缓存读取（`cache_read_input_tokens`）的占比，能直观看出缓存节省效果 |
| `API 48s` | 模型 API 实际累计耗时（`cost.total_api_duration_ms`），**不包含**挂机等待输入的时间 |

> **关于价格**：默认不显示 `$` 金额。Claude Code 传入的 `total_cost_usd` 是按内置官方价目表估算的等价金额，在使用非官方网关、包月套餐或私有部署时与真实扣费无关，因此默认去掉以免误导。

## 运行要求

- **Node.js >= 18**（无 npm 第三方依赖）
- `git` 可选（装了则显示分支信息，没装不影响其余部分）
- 支持 Windows、macOS、Linux

## 安装

方式一：一键脚本（推荐，自动备份原 `settings.json`）

```bash
cd plugins/accurate-statusline
node install.mjs
```

方式二：手动配置

1. 把 `statusline.js` 复制到 `~/.claude/accurate-statusline.js`（Windows 下为 `C:\Users\<你>\.claude\`）。
2. 在 `~/.claude/settings.json` 中加入或修改：

```json
{
  "statusLine": {
    "type": "command",
    "command": "node \"C:/Users/<你>/.claude/accurate-statusline.js\""
  }
}
```

macOS / Linux 下把路径换成 `/Users/<你>/.claude/accurate-statusline.js`（或 `~/.claude/...` 展开的绝对路径）即可。

## 卸载

```bash
node install.mjs --uninstall
# 或者
node uninstall.mjs
```

卸载只会移除指向 `accurate-statusline.js` 的 `statusLine` 配置并删除该脚本，不会动 `settings.json` 里的其他配置；安装与卸载时均会自动生成 `settings.json.bak-<时间戳>` 备份。

## 实现细节

- **增量读取 + 临时缓存**：transcript 文件可能长到几十 MB，脚本在系统临时目录（`os.tmpdir()`）按文件路径哈希保存上次扫描的字节偏移和统计结果，每次只读新增部分；末尾未写完的半行留到下次再读。
- **性能**：单次执行通常在 100–350ms 内完成，不启动 `jq` / `python`。
- **隐私**：只读取 Claude Code 通过 stdin 传入的 JSON 和它自己写的 `transcript_path` 会话记录，不访问网络，不读取第三方工具数据。

## 运行测试

```bash
node --test statusline.test.mjs
```

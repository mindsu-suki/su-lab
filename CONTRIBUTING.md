# 新增插件规范

为了方便长期维护多个 Agent 插件，新增插件时遵守以下约定：

## 1. 目录位置与命名

- 每个插件放在 `plugins/<plugin-name>/` 下，使用小写短横线命名（kebab-case），例如 `accurate-statusline`。
- 插件之间互不依赖，不引用其他插件目录里的文件。

## 2. 必备文件

为了能通过 `/plugin install <name>@su-lab` 一键安装，每个插件必须具备 Claude Code 标准插件清单：

```text
plugins/<plugin-name>/
├── .claude-plugin/
│   └── plugin.json      # 必须：name / version / description / userConfig 等
├── hooks/
│   ├── hooks.json       # 若为 Mod：{ "modules": ["./register.js"] }
│   └── register.js      # 若为 Mod：导出 register(on, options)
├── README.md            # 必须：功能说明、效果预览、安装/卸载/回滚方式、测试命令
└── *.test.mjs / *.test.ts # 必须：自动化测试（node --test 或 claude plugin test）
```

并在根目录 `.claude-plugin/marketplace.json` 的 `plugins` 数组中登记：

```json
{
  "name": "<plugin-name>",
  "source": "./plugins/<plugin-name>",
  "version": "0.1.0",
  "description": "一句话简介"
}
```

## 3. Mod 代码注意事项

- **沙盒环境无 Node API**：Mod 代码里不能用 `require` / `fs` / `process` / `child_process`，只能用 `$.fs`、`$.process`、`$.session`、`$.clock`、`$.ui` 等官方 API。
- **`$` 只能传给顶层函数**：校验器会静态检查权限来源，辅助函数若要使用 `$`，必须声明在文件顶层（不能是 `register()` 内部的闭包函数），通过参数传入 `$`。
- **先跑官方校验**：
  ```bash
  claude plugin validate plugins/<plugin-name>
  claude plugin test plugins/<plugin-name>
  ```

## 4. 安全与隐私红线

- **禁止提交任何密钥**：API Key、GitHub Token、网关密钥、Cookie、内网地址等一律不得出现在代码或示例中。
- **禁止硬编码个人绝对路径**：不要写死本机用户目录路径；使用官方 API（`$.session.cwd()`、`os.homedir()` 等）或环境变量推导。
- **修改用户配置前先备份**：若安装脚本改动 `settings.json` 等配置，必须先备份，并提供卸载还原方式。
- **只读优先**：默认只读取必要数据，不访问外部网络或第三方服务，除非功能必需且在 `plugin.json` 的 `network.hosts` 与 README 中明确声明。

## 5. 更新根 README

在根目录 [README.md](./README.md) 的「插件清单」表格中新增一行：插件链接、类型、一句话简介、运行要求。

## 6. 提交前自测

```bash
node --test plugins/<plugin-name>/*.test.mjs
claude plugin validate plugins/<plugin-name>
```

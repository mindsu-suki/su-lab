# 新增插件规范

为了方便长期维护多个 Agent 插件，新增插件时遵守以下约定：

## 1. 目录位置与命名

- 每个插件放在 `plugins/<plugin-name>/` 下，使用小写短横线命名（kebab-case），例如 `accurate-statusline`。
- 插件之间互不依赖，不引用其他插件目录里的文件。

## 2. 必备文件

```text
plugins/<plugin-name>/
├── README.md            # 必须：功能说明、效果预览、环境要求、安装/卸载/回滚方式、测试命令
├── ...                  # 插件源码与安装脚本
└── *.test.mjs           # 必须（纯工具类插件）：可用 node --test 直接运行的自动化测试
```

## 3. 安全与隐私红线

- **禁止提交任何密钥**：API Key、GitHub Token、网关密钥、Cookie、内网地址等一律不得出现在代码或示例中。
- **禁止硬编码个人绝对路径**：不要写死 `C:\Users\<用户名>\...` 之类的本机路径；使用 `os.homedir()`、`process.cwd()` 或环境变量推导。
- **修改用户配置前先备份**：如果安装脚本会改动 `~/.claude/settings.json` 等配置文件，必须先创建带时间戳的备份，并提供卸载 / 还原方式。
- **只读优先**：默认只读取必要数据，不连接外部数据库或第三方服务，除非插件功能本身必需且在 README 中明确说明。

## 4. 更新根 README

在根目录 [README.md](./README.md) 的「插件清单」表格中新增一行：插件链接、类型、一句话简介、运行要求。

## 5. 提交前自测

```bash
node --test plugins/<plugin-name>/*.test.mjs
```

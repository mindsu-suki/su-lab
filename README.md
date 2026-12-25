# su_agent_plugin_hub

自用的 Agent / Claude Code 插件与实用工具集合。每个插件独立放在 `plugins/<plugin-name>/` 下，自带说明、安装脚本和测试，不依赖外部付费服务，也不会上传任何本地数据。

## 插件清单

| 插件 | 类型 | 简介 | 运行要求 |
| --- | --- | --- | --- |
| [accurate-statusline](./plugins/accurate-statusline/) | Claude Code StatusLine | 只显示真实数字的状态栏：模型 / 路径 / Git、上下文占用、会话累计 `in` / `out`（按消息 ID 去重）、`Cache` 命中率、API 实际耗时。默认不显示失真的刊例估算价格。 | Node.js >= 18（跨平台，Windows / macOS / Linux 通用） |

## 仓库结构

```text
su_agent_plugin_hub/
├── plugins/
│   └── <plugin-name>/
│       ├── README.md          # 功能说明、预览、安装与卸载方法
│       └── ...
├── CONTRIBUTING.md            # 新增插件规范
├── LICENSE                    # MIT
└── README.md
```

## 新增一个插件

参考 [CONTRIBUTING.md](./CONTRIBUTING.md)：在 `plugins/` 下新建一个独立目录，补齐 `README.md` 和测试，并更新上方清单表。

## License

[MIT](./LICENSE)

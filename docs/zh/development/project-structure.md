# 目录结构

| 目录 | 职责 |
| --- | --- |
| `app/` 和 `i18n/` | 播放器、搜索、曲库、歌词、设置与翻译 |
| `electron/` 和 `shared/` | 桌面集成、本地播放历史与进程间契约 |
| `packages/player` | 播放引擎、队列、串流、缓冲与预取 |
| `packages/providers` | 提供商的接口，以及登录、搜索、曲库访问与串流的实现 |
| `packages/lyrics` | 同步歌词的时间轴与文本分段 |
| `packages/notify`、`packages/log` 和 `packages/updater` | 正在播放通知、诊断日志与脱敏、更新 |
| `packages/plugins` | 插件契约、宿主校验、沙箱与提供商访问 |
| `examples/plugins` | 可打包的插件示例源码 |
| `docs/` | 本 VitePress 文档站 |

`packages/plugins` 提供共享契约：`@quickplay/plugins` 面向插件作者，`@quickplay/plugins/host` 提供宿主使用的描述文件校验、插件存储、扩展沙箱和提供商访问。Electron 负责文件选择、窗口权限和应用音频协议，框架插件通过独立会话里的 WebContentsView 接入界面。

## 相关页面

- [本地开发](./index.md)
- [插件接口](../plugins/index.md)

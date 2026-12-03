# 框架界面插件 API v3

框架插件在 QuickPlay 页面内拥有独立的界面区域。插件可以用 Vue、React、Svelte 或普通 DOM API 管理自己的布局、样式、组件、事件和状态，也可以运行 WebAssembly 和由本地 Blob 创建的 Worker。插件自己的逻辑无需调用 QuickPlay API。

## 挂载点

启用插件后，在相应页面的「插件面板」区点击「打开面板」。页面保留自己的布局，插件在指定区域内渲染组件和处理交互。

| 页面 | 挂载点 |
| --- | --- |
| 设置 | `settings.appearance`、`settings.quality`、`settings.lyrics`、`settings.library`、`settings.notify`、`settings.shortcuts`、`settings.language`、`settings.providers`、`settings.plugins`、`settings.about` |
| 搜索与曲库 | `search`、`library` |

## 描述文件

源码目录包含 `manifest.json` 和 `plugin.ts`。后者在独立页面的 `#app` 节点上挂载应用，可直接导入 CSS。使用 Vue 单文件组件或其他需要预编译的框架时，开发者可以使用自己熟悉的构建工具。

```json
{
  "apiVersion": 3,
  "id": "plugin-my-frame",
  "name": "My Framework Plugin",
  "version": "1.0.0",
  "capabilities": {
    "extension": {
      "surfaces": ["settings.plugins", "search", "library"],
      "permissions": ["appearance.read", "playback.read", "playback.control", "window.open", "storage"],
      "network": true
    }
  }
}
```

申请 `window.open` 后，用户可以在插件设置页或该插件的面板区域点击「打开窗口」。只提供独立窗口的插件可以声明 `"surfaces": []`。面板和窗口执行相同入口，插件通过 `host.surface` 区分界面。每个插件可以同时运行一个页面面板和一个独立窗口。

## 宿主接口

插件可以从 `@quickplay/plugins` 导入 `pluginUiHost()`，也可直接使用框架页面内由宿主定义的 `globalThis.quickplayPlugin`。

| API | 用途 |
| --- | --- |
| `surface` | 当前页面挂载点，或独立窗口中的 `window` |
| `permissions` | 插件启用时授予的应用权限 |
| `ready` | 宿主消息通道连接完成的 Promise |
| `resize(height)` | 调整嵌入面板的高度。设置面板为 120–640 像素，搜索和曲库面板为 120–160 像素 |
| `invoke(effect)` | 执行 [声明式扩展 API](./declarative.md#effect-操作) 中的主题或播放操作。返回宿主是否接受请求 |
| `request(request)` | 查询宿主信息、使用插件私有存储或控制自有窗口。无权限、请求无效或数据不可用时返回 `null` |

### 请求类型

| `request.type` | 所需权限 | 参数与返回值 |
| --- | --- | --- |
| `app.info` | 无 | 返回 `{ version, platform }` |
| `appearance.read` | `appearance.read` | 返回 `{ preference, dark }` |
| `playback.read` | `playback.read` | 返回播放状态、毫秒进度、音量、静音、模式、能否切歌以及当前歌曲的标题、艺人、专辑和时长 |
| `window.open` | `window.open` | 在面板响应用户点击或键盘操作时调用。创建独立窗口或聚焦该插件已打开的窗口 |
| `window.resize` | `window.open` | 在独立窗口中设置内容区，`width` 为 320–1200，`height` 为 240–900。单位是逻辑像素，参数须为整数 |
| `window.close` | `window.open` | 仅在独立窗口中调用，关闭该插件自身的窗口 |
| `storage.get` | `storage` | 按 `key` 读取字符串 |
| `storage.set` | `storage` | 写入 `key` 和字符串 `value` |
| `storage.remove` | `storage` | 删除 `key` |

存储在同一插件的面板和独立窗口间共享，重启和停用后仍保留，卸载时删除。每个插件最多 32 个键，序列化后最多 16 KiB。键为 1–48 个 ASCII 字母、数字、点、下划线或连字符，首字符须为字母或数字。每个值最多 2048 个 UTF-16 代码单元。API 调用受频率和并发限制。

## 示例

```ts
import { pluginUiHost } from '@quickplay/plugins'

const host = pluginUiHost()
const playback = await host.request({ type: 'playback.read' })
await host.request({ type: 'storage.set', key: 'layout', value: 'compact' })
await host.invoke({ type: 'playback.volume', value: 0.5 })

// Call this directly from a click handler in an embedded panel.
export function openToolWindow() {
  return host.request({ type: 'window.open' })
}
```

## 下一步

- 打包成安装包：[打包与验收](./packaging.md)
- 网络访问与进程隔离：[沙箱与网络边界](./security.md)
- 需要宿主渲染的面板：[声明式扩展 API v2](./declarative.md)

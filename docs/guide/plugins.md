# QuickPlay 插件开发

在 QuickPlay 桌面版打开 **设置 → 插件 → 安装插件**，选择以 `.quickplay-plugin.json` 结尾的 UTF-8 文件。插件默认停用。设置页会显示 ID、版本和权限。界面扩展还会列出可显示面板的页面，音乐提供商会列出服务域名。

每个插件保存在 QuickPlay 用户数据目录的 `plugins/<id>/plugin.json`。同一个 ID 只能安装一次。更新插件时，先在设置中卸载旧版本，再安装新的描述文件。

## 框架界面插件 API v3

框架插件在 QuickPlay 页面内拥有独立的界面区域。插件可以用 Vue、React、Svelte 或普通 DOM API 管理自己的布局、样式、组件、事件和状态，也可以运行 WebAssembly 和由本地 Blob 创建的 Worker。插件自己的逻辑无需调用 QuickPlay API。启用插件后，在相应页面的「插件面板」区点击「打开面板」。页面保留自己的布局，插件在指定区域内渲染组件和处理交互。

| 页面 | 挂载点 |
| --- | --- |
| 设置 | `settings.appearance`、`settings.quality`、`settings.lyrics`、`settings.library`、`settings.notify`、`settings.shortcuts`、`settings.language`、`settings.providers`、`settings.plugins`、`settings.about` |
| 搜索与曲库 | `search`、`library` |

申请 `window.open` 后，用户可以在插件设置页或该插件的面板区域点击「打开窗口」。只提供独立窗口的插件可以声明 `"surfaces": []`。面板和窗口执行相同入口，插件通过 `host.surface` 区分界面。每个插件可以同时运行一个页面面板和一个独立窗口。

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

插件可以从 `@quickplay/plugins` 导入 `pluginUiHost()`，也可直接使用框架页面内由宿主定义的 `globalThis.quickplayPlugin`。

| API | 用途 |
| --- | --- |
| `surface` | 当前页面挂载点，或独立窗口中的 `window` |
| `permissions` | 插件启用时授予的应用权限 |
| `ready` | 宿主消息通道连接完成的 Promise |
| `resize(height)` | 调整嵌入面板的高度。设置面板为 120–640 像素，搜索和曲库面板为 120–160 像素 |
| `invoke(effect)` | 执行下表中的主题或播放操作。返回宿主是否接受请求 |
| `request(request)` | 查询宿主信息、使用插件私有存储或控制自有窗口。无权限、请求无效或数据不可用时返回 `null` |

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

```sh
pnpm plugin:pack examples/plugins/vue-panel ./vue-panel.quickplay-plugin.json
```

也可以将生产构建输出为自包含的经典脚本 `dist/plugin.js`，并可选提供 `dist/plugin.css`，然后运行 `pnpm plugin:pack <源码目录> <输出.quickplay-plugin.json> --prebuilt`。包上限为 4 MiB。代码和依赖应合并到一个脚本，图片、字体等资源应内嵌。Vue 单文件组件、JSX 和模板在打包时编译。

### 独立网络与安全边界

启用了 `network` 的插件可以使用普通的 `fetch('https://…')` 请求公开 HTTPS 服务。使用打包命令创建的 v3 包默认声明此项能力，可在项目描述文件设置 `"network": false`。已经安装且未声明此能力的旧包保留原来的联网权限。是否联网与主题、播放等 QuickPlay 权限分开。

支持发送 JSON、表单及二进制请求体，也能通过标准 `Response` 读取结果。网关校验 DNS 与 TLS，拦截本机和非公开 IPv4 地址，并对重定向目标重新校验。网关不发送浏览器 Cookie 或 QuickPlay 凭据。插件可按自己的业务提供授权头。跨来源重定向只转发 `Accept`、`Accept-Language`、`Range`，并仅允许最终方法为 GET 或 HEAD 的无正文请求。插件要提交内容到新来源时，需显式发起新请求。请求体上限 2 MiB，响应体上限 8 MiB；公开 HTTPS 目前使用默认端口。需要显示远端资源时，可先用 `fetch` 获取并在插件里创建 Blob URL。

框架代码在沙箱 WebContentsView 中运行。嵌入面板与独立窗口分别使用独立的非持久会话，宿主在交付插件脚本前确认渲染进程专用于该视图。插件只能访问预加载脚本发布的接口，Electron、Node.js、宿主页面和宿主存储与插件隔离。插件能使用浏览器允许用户主动提交的数据。公开 HTTPS 通过网关访问，直接的跨页面导航、弹窗、下载和设备访问仍受到限制。关闭面板、离开挂载页面或隐藏宿主页面窗口会关闭嵌入视图。独立窗口在离开挂载页面后继续运行。停用或卸载插件会关闭它的面板与窗口，并撤销正在运行的公开网络请求。宿主持续检查插件的心跳，失联时回收独立的插件渲染进程，设置窗口保留。现有网关提供 HTTP 请求和响应，WebSocket 与 WebRTC 需要额外的传输接口。

## 声明式扩展 API v2

扩展在宿主提供的位置添加面板，使用上文列出的页面挂载点。面板由 QuickPlay 渲染，支持文本和按钮。插件通过结构化界面结果更新自己的内容，并通过独立的权限接口修改 QuickPlay 现有状态。

插件源码由 `manifest.json` 和入口 `plugin.ts` 组成。描述文件声明 API 版本、插件身份、面板位置和应用权限。目录名由作者自行选择。

```json
{
  "apiVersion": 2,
  "id": "plugin-my-panel",
  "name": "My Panel",
  "version": "1.0.0",
  "capabilities": {
    "extension": {
      "surfaces": ["settings.plugins"],
      "permissions": []
    }
  }
}
```

入口导出同步函数 `update`。用户点击「打开面板」时，`action` 为 `null`。随后只有面板当前渲染出的按钮 ID 才能触发操作。插件可保留最多 24 个字符串、数字、布尔值或空值组成的状态字段。状态按插件和页面保存在应用进程内，停用插件或重启应用会清除状态。

```ts
import type { ExtensionUpdate } from '@quickplay/plugins'

export const update: ExtensionUpdate = ({ action, state }) => {
  const count = Number(state.count ?? 0) + (action === 'increment' ? 1 : 0)
  return {
    blocks: [
      { type: 'text', text: `Count: ${count}` },
      { type: 'button', label: 'Increment', action: 'increment' },
    ],
    state: { count },
  }
}
```

每次操作最多返回 24 个文本或按钮块，以及一个可选的 `effect`。框架插件也通过 `invoke(effect)` 使用以下操作。插件只能在用户点击按钮后请求修改 QuickPlay，宿主会验证插件是否获得所需权限。

| `effect.type` | 所需权限 | `effect.value` |
| --- | --- | --- |
| `appearance.theme` | `appearance.theme` | `system`、`light`、`dark` |
| `playback.control` | `playback.control` | `play`、`pause`、`toggle`、`next`、`previous`、`stop`、`cycleMode` |
| `playback.seek` | `playback.control` | 从曲目起点起算的毫秒数，须为 0–86400000 的整数 |
| `playback.volume` | `playback.control` | 0–1 的数值 |
| `playback.mode` | `playback.control` | `order`、`all`、`one`、`shuffle` |

在仓库根目录运行以下命令可以打包 [示例扩展](../../examples/plugins/panel/plugin.ts)。然后用桌面应用的插件设置页安装并启用输出文件。

```sh
pnpm plugin:pack examples/plugins/panel ./example-controls.quickplay-plugin.json
```

打包工具把 TypeScript 编译并合并到一个 JSON 安装包，应用安装时只读取该文件。文件上限为 256 KiB，单次扩展输出上限为 16 KiB。应用在独立 Worker 的 QuickJS/WebAssembly 沙箱中执行插件，每次执行均使用新的运行环境，并限制内存、调用栈和运行时间。沙箱没有文件、系统进程、环境变量、网络或浏览器 DOM 接口。宿主只接收有限的 JSON 输出。停用插件会中止正在运行的任务，并撤销其应用权限。

## 歌曲提供商 API v1

启用提供商后，在搜索窗口输入关键词，就可以在下拉菜单中选用它。停用会撤销后续请求、正在进行的请求和已签发的音频地址。播放器已经缓冲的数据由播放器管理。

### 描述文件

文件上限为 16 KiB，最多可同时安装 32 个插件。ID 以 `plugin-` 开头，最长 32 个字符，后续使用小写 ASCII 字母、数字及分段用的连字符。版本使用 `主版本.次版本.修订版本`。宿主会校验 API 版本、能力和各字段，遇到未定义的字段时会拒绝安装。

```json
{
  "apiVersion": 1,
  "id": "plugin-my-catalog",
  "name": "My Catalog",
  "version": "1.0.0",
  "capabilities": {
    "musicProvider": {
      "origin": "https://music.example.com",
      "search": "/quickplay/search",
      "audio": "/quickplay/audio",
      "quality": "standard",
      "lyrics": "/quickplay/lyrics"
    }
  }
}
```

把 `origin` 换成自己的公开 HTTPS 服务。使用 DNS 域名和默认 HTTPS 端口。每条路径由 `/` 分隔的字母、数字、下划线和连字符组成。每个插件使用一个来源域名，支持公开 IPv4 DNS 结果。宿主校验解析出的地址，并对连接到的地址校验域名证书。请求固定为 GET，禁止重定向，发送搜索词、分页参数或歌曲 ID，且不附带 QuickPlay 的登录信息或 Cookie。自建提供商可以在自己的服务端适配上游 API 和鉴权。

### musicProvider 接口

- **歌曲搜索**接收 `q`、`page` 和 `limit`。分页从 1 开始，每页最多 20 首。返回 HTTP 200 和 `application/json`。必填 `items` 与 `hasMore`，可选 `total`。每首歌必填 `id` 与 `title`，可选 `artist`、`album` 和以秒计的 `duration`。ID 由 1–128 个 ASCII 字母或数字组成，同一页内唯一。标题最长 256 个字符，艺人及专辑各最长 128 个字符。
- **音频**接收 `id`。直接返回音频文件，并提供准确的 `Content-Length`。普通请求返回 200，单区间 `Range` 请求返回 206 和匹配的 `Content-Range`。支持 `audio/mpeg`、`audio/mp4`、`audio/aac`、`audio/flac`、`audio/ogg`、`audio/wav` 和 `audio/webm`，单文件最多 256 MiB。音质由描述文件统一声明，可选 `low`、`standard`、`high`、`lossless`、`hires`、`atmos`、`master`。
- **歌词**为可选接口，接收 `id`，返回 HTTP 200 和 `application/json`。返回 `lines` 数组，无歌词时返回空数组。每行必填秒数 `time` 和文本 `text`，可选 `translation`。最多 1000 行，每段文本最长 1024 个字符。

搜索响应示例

```json
{
  "items": [
    {"id": "Song01", "title": "First Track", "artist": "Example Artist", "duration": 180}
  ],
  "hasMore": false,
  "total": 1
}
```

歌词响应示例

```json
{"lines": [{"time": 4.5, "text": "First line", "translation": "第一行"}]}
```

JSON 响应上限为 256 KiB。所有接口使用未经压缩的响应。音频通过专用应用来源代理，远端站点的响应头由宿主过滤。

一起听等功能需要由 QuickPlay 通过新的宿主接口开放其业务能力。

QuickPlay 的内部工作区包 `@quickplay/plugins` 提供共享契约。`@quickplay/plugins/host` 提供宿主使用的描述文件校验、插件存储、扩展沙箱和提供商访问。Electron 负责文件选择、窗口权限和应用音频协议，框架插件通过独立会话里的 WebContentsView 接入界面。


## 桌面发布验收

可运行 `pnpm test tests/plugins` 验证会话策略、进程检查、IPC 授权、心跳回收和网络转发。该组测试对 Electron 生命周期使用模拟对象。在实际打包的应用中，还需验证以下行为。

1. 打开两个框架插件，确认各自正常显示并响应，记录设置窗口和两个插件视图的渲染进程 PID，确认三者不同。
2. 让一个测试插件的页面线程进入死循环。宿主应在约六秒后回收已启动的失联插件，关闭按钮、设置导航、另一插件和播放器仍可运行。重新打开面板应创建可响应的视图。
3. 尝试从插件导航到外站、读取另一个插件的资源、调用未授予的宿主接口，确认这些操作均被拒绝。
4. 在插件有进行中的 HTTPS 请求时分别关闭面板、切换设置页面和停用插件。确认请求取消，旧视图和旧接口均无法继续使用。
5. 滚动、缩放并改变设置窗口大小，确认原生视图保持在插件面板范围内，未遮住标题、导航或其他设置控件。
6. 从设置或插件面板打开独立窗口，确认切换原页面后窗口仍可用，原生关闭和停用插件均会回收窗口。
7. 在搜索、曲库及其他设置页打开测试面板，确认面板滚动时原生视图未遮住页面控件。

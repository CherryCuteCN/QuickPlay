# 歌曲提供商 API v1

启用提供商后，在搜索窗口输入关键词，就可以在下拉菜单中选用它。停用会撤销后续请求、正在进行的请求和已签发的音频地址。播放器已经缓冲的数据由播放器管理。

## 描述文件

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

## musicProvider 接口

### 歌曲搜索

接收 `q`、`page` 和 `limit`。分页从 1 开始，每页最多 20 首。返回 HTTP 200 和 `application/json`。必填 `items` 与 `hasMore`，可选 `total`。

每首歌必填 `id` 与 `title`，可选 `artist`、`album` 和以秒计的 `duration`。ID 由 1–128 个 ASCII 字母或数字组成，同一页内唯一。标题最长 256 个字符，艺人及专辑各最长 128 个字符。

### 音频

接收 `id`。直接返回音频文件，并提供准确的 `Content-Length`。普通请求返回 200，单区间 `Range` 请求返回 206 和匹配的 `Content-Range`。

支持 `audio/mpeg`、`audio/mp4`、`audio/aac`、`audio/flac`、`audio/ogg`、`audio/wav` 和 `audio/webm`，单文件最多 256 MiB。音质由描述文件统一声明，可选 `low`、`standard`、`high`、`lossless`、`hires`、`atmos`、`master`。

### 歌词

可选接口，接收 `id`，返回 HTTP 200 和 `application/json`。返回 `lines` 数组，无歌词时返回空数组。每行必填秒数 `time` 和原文 `text`，可选同一时间戳的翻译 `translation` 和发音注音 `romanization`，两者可独立显示。最多 1000 行，每段文本最长 1024 个字符。

```json
{"lines": [{"time": 4.5, "text": "おやすみ", "translation": "晚安", "romanization": "oyasumi"}]}
```

## 响应示例

```json
{
  "items": [
    {"id": "Song01", "title": "First Track", "artist": "Example Artist", "duration": 180}
  ],
  "hasMore": false,
  "total": 1
}
```

JSON 响应上限为 256 KiB。所有接口使用未经压缩的响应。音频通过专用应用来源代理，远端站点的响应头由宿主过滤。

## 其他说明

一起听等功能需要由 QuickPlay 通过新的宿主接口开放其业务能力。

QuickPlay 的内部工作区包 `@quickplay/plugins` 提供共享契约。`@quickplay/plugins/host` 提供宿主使用的描述文件校验、插件存储、扩展沙箱和提供商访问。Electron 负责文件选择、窗口权限和应用音频协议，框架插件通过独立会话里的 WebContentsView 接入界面。

打包与验收步骤见 [打包与验收](./packaging.md)。

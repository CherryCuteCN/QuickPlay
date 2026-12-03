# 声明式扩展 API v2

声明式扩展在宿主提供的位置添加面板，使用 [框架界面插件](./framework-ui.md#挂载点) 中的页面挂载点。面板由 QuickPlay 渲染，支持文本和按钮。插件通过结构化界面结果更新自己的内容，并通过独立的权限接口修改 QuickPlay 现有状态。

## 描述文件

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

## 入口函数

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

每次操作最多返回 24 个文本或按钮块，以及一个可选的 `effect`。

## Effect 操作

框架插件也通过 `invoke(effect)` 使用以下操作。插件只能在用户点击按钮后请求修改 QuickPlay，宿主会验证插件是否获得所需权限。

| `effect.type` | 所需权限 | `effect.value` |
| --- | --- | --- |
| `appearance.theme` | `appearance.theme` | `system`、`light`、`dark` |
| `playback.control` | `playback.control` | `play`、`pause`、`toggle`、`next`、`previous`、`stop`、`cycleMode` |
| `playback.seek` | `playback.control` | 从曲目起点起算的毫秒数，须为 0–86400000 的整数 |
| `playback.volume` | `playback.control` | 0–1 的数值 |
| `playback.mode` | `playback.control` | `order`、`all`、`one`、`shuffle` |

## 沙箱限制

打包工具把 TypeScript 编译并合并到一个 JSON 安装包，应用安装时只读取该文件。文件上限为 256 KiB，单次扩展输出上限为 16 KiB。

应用在独立 Worker 的 QuickJS/WebAssembly 沙箱中执行插件，每次执行均使用新的运行环境，并限制内存、调用栈和运行时间。沙箱没有文件、系统进程、环境变量、网络或浏览器 DOM 接口。宿主只接收有限的 JSON 输出。停用插件会中止正在运行的任务，并撤销其应用权限。

打包命令见 [打包与验收](./packaging.md)。

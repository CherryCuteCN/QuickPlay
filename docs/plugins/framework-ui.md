# Framework UI plugin API v3

A framework plugin owns an interface region inside a QuickPlay page. It can use Vue, React, Svelte, or plain DOM APIs for layout, styling, components, events, and state, and can run WebAssembly and Workers created from local blobs. The plugin's own logic does not need to call the QuickPlay API.

## Surfaces

Once the plugin is enabled, open the plugin panel area on the relevant page and select **Open panel**. The page keeps its own layout; the plugin renders components and handles interaction inside the assigned region.

| Page | Surface |
| --- | --- |
| Settings | `settings.appearance`, `settings.quality`, `settings.lyrics`, `settings.library`, `settings.notify`, `settings.shortcuts`, `settings.language`, `settings.providers`, `settings.plugins`, `settings.about` |
| Search and library | `search`, `library` |

## Manifest

The source directory contains `manifest.json` and `plugin.ts`. The entry mounts the app on the `#app` node of its own page and can import CSS directly. For Vue single-file components or other frameworks that need a build step, use whatever build tooling you prefer.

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

After requesting `window.open`, users can select **Open window** on the plugin's settings page or in its panel. A plugin that only provides a separate window can declare `"surfaces": []`. Panels and windows share the same entry, and the plugin distinguishes them through `host.surface`. Each plugin can run one page panel and one separate window at the same time.

## Host API

A plugin can import `pluginUiHost()` from `@quickplay/plugins`, or use the `globalThis.quickplayPlugin` object the host defines inside the framework page.

| API | Purpose |
| --- | --- |
| `surface` | The current page surface, or `window` in a separate window |
| `permissions` | App permissions granted when the plugin was enabled |
| `ready` | Promise that resolves once the host message channel is connected |
| `resize(height)` | Sets the embedded panel height. Settings panels accept 120–640 pixels; search and library panels accept 120–160 pixels |
| `invoke(effect)` | Runs a theme or playback effect from the [declarative extension API](./declarative.md#effects). Returns whether the host accepted the request |
| `request(request)` | Reads host information, uses plugin-private storage, or controls the plugin's own window. Returns `null` when a permission is missing, the request is invalid, or the data is unavailable |

### Request types

| `request.type` | Required permission | Parameters and result |
| --- | --- | --- |
| `app.info` | None | Returns `{ version, platform }` |
| `appearance.read` | `appearance.read` | Returns `{ preference, dark }` |
| `playback.read` | `playback.read` | Returns playback state, progress in milliseconds, volume, mute, mode, whether skipping is available, and the current track's title, artist, album, and duration |
| `window.open` | `window.open` | Call from a panel in response to a click or keyboard action. Creates the separate window or focuses the one this plugin already opened |
| `window.resize` | `window.open` | Sets the content area in a separate window. `width` is 320–1200 and `height` is 240–900, in logical pixels, as integers |
| `window.close` | `window.open` | Called only in the separate window, closes that plugin's own window |
| `storage.get` | `storage` | Reads a string by `key` |
| `storage.set` | `storage` | Writes a string `value` under `key` |
| `storage.remove` | `storage` | Removes `key` |

Storage is shared between the plugin's panel and its separate window, survives restarts and disabling, and is removed on uninstall. Each plugin has up to 32 keys and 16 KiB after serialization. Keys are 1–48 ASCII letters, digits, dots, underscores, or hyphens, starting with a letter or digit. Each value holds at most 2048 UTF-16 code units. API calls are rate- and concurrency-limited.

## Example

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

## Next steps

- Ship it: [Packaging and release checks](./packaging.md)
- Network access and process isolation: [Sandbox and network boundaries](./security.md)
- Panels rendered by the host: [Declarative extension API v2](./declarative.md)

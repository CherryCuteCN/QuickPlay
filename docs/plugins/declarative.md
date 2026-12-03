# Declarative extension API v2

A declarative extension adds panels at host-provided locations, using the surfaces listed in the [framework UI plugin API](./framework-ui.md#surfaces). QuickPlay renders the panel, which supports text and buttons. The plugin updates its own content with structured interface results and changes existing QuickPlay state through a separate permission API.

## Manifest

Plugin sources consist of `manifest.json` and an entry file, `plugin.ts`. The descriptor declares the API version, plugin identity, panel locations, and app permissions. The directory name is up to the author.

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

## Entry function

The entry exports a synchronous `update` function. `action` is `null` when the user opens the panel. After that, only the IDs of buttons the panel is currently rendering can trigger an action. A plugin can keep up to 24 state fields made of strings, numbers, booleans, or null. State is stored per plugin and per page in the app process, and is cleared when the plugin is disabled or the app restarts.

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

Each action returns at most 24 text or button blocks plus one optional `effect`.

## Effects

Framework plugins use the same operations through `invoke(effect)`. A plugin can request a change to QuickPlay only after the user clicks a button, and the host verifies that the plugin has the required permission.

| `effect.type` | Required permission | `effect.value` |
| --- | --- | --- |
| `appearance.theme` | `appearance.theme` | `system`, `light`, `dark` |
| `playback.control` | `playback.control` | `play`, `pause`, `toggle`, `next`, `previous`, `stop`, `cycleMode` |
| `playback.seek` | `playback.control` | Milliseconds from the start of the track, as an integer from 0 to 86400000 |
| `playback.volume` | `playback.control` | A number from 0 to 1 |
| `playback.mode` | `playback.control` | `order`, `all`, `one`, `shuffle` |

## Sandbox limits

The packaging tool compiles TypeScript into a single JSON install package, and the app reads only that file on install. Files are limited to 256 KiB, and one extension can output at most 16 KiB.

The app runs plugins in a QuickJS/WebAssembly sandbox inside a dedicated Worker, with a fresh runtime for every run and limits on memory, call stack, and execution time. The sandbox has no file, system process, environment variable, network, or browser DOM interfaces. The host receives only limited JSON output. Disabling a plugin aborts running tasks and revokes its app permissions.

See [Packaging and release checks](./packaging.md) for the packaging command.

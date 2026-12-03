# Project structure

| Directory | Responsibility |
| --- | --- |
| `app/` and `i18n/` | Player, search, library, lyrics, settings, and translations |
| `electron/` and `shared/` | Desktop integration, local play history, and interprocess contracts |
| `packages/player` | Playback engine, queue, streaming, buffering, and prefetching |
| `packages/providers` | Provider interfaces and integrations for sign-in, search, library access, and streaming |
| `packages/lyrics` | Timing and text segmentation for synchronized lyrics |
| `packages/notify`, `packages/log`, and `packages/updater` | Now-playing notifications, diagnostic logging and redaction, and updates |
| `packages/plugins` | Plugin contracts, manifest validation, the sandbox, and provider access |
| `examples/plugins` | Packageable plugin examples |
| `docs/` | This VitePress documentation site |

`packages/plugins` holds the shared contracts: `@quickplay/plugins` is the plugin-author surface, and `@quickplay/plugins/host` provides manifest validation, plugin storage, the extension sandbox, and provider access for the host. Electron handles file selection, window permissions, and the app audio protocol, and framework plugins join the interface through a WebContentsView in a dedicated session.

## Related pages

- [Local development](./index.md)
- [Plugin APIs](../plugins/index.md)

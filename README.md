![QuickPlay — a headphone-wearing bunny beside the desktop music player](brand/readme-hero.webp)

# QuickPlay

QuickPlay is an open-source desktop music player for macOS, Windows, and Linux. It puts playback in a compact capsule, keeps search and your library in separate panels, and displays synchronized lyrics in a floating overlay. QQ Music is the currently supported music provider.

## Download and compatibility

The desktop release targets are listed below. Download packages from [GitHub Releases](https://github.com/CherryCuteCN/QuickPlay/releases).

| Platform | Architecture | Package |
| --- | --- | --- |
| macOS | Universal (Apple Silicon and Intel) | DMG |
| Windows | x64, including Windows on ARM via x64 emulation | NSIS installer (`.exe`) |
| Linux | x64 and ARM64 | AppImage |

QuickPlay uses the menu bar on macOS and the system tray on Windows and Linux. On Linux, system media controls are exposed through MPRIS, and tray visibility depends on the desktop environment.

Use **Search** to find a track, or open **Settings → Providers** and scan the QR code with the QQ Music app to access your liked songs and playlists. Track and audio quality availability depend on the catalog and your QQ Music account.

## Features

- **Playback capsule** — Control your queue, volume, and playback mode from a compact window tinted by the current track's artwork. Jump to the chorus when a marker is available.
- **Catalog search** — Find songs, artists, and playlists, then open artist, album, and playlist details.
- **Library panel** — Browse on-device play history and your QQ Music collections in a panel that docks to either edge of the screen.
- **Floating lyrics** — Follow lyrics in sync with playback. Resize the text, choose a custom font, or lock the overlay so clicks pass through.
- **Audio quality** — Follow the platform's best available quality or select a preferred tier. The player shows the quality actually being streamed.
- **Desktop controls** — Customize global shortcuts, choose a light or dark theme or follow the system, and switch between English and Simplified Chinese.

## Project structure

| Module | Responsibility |
| --- | --- |
| [`app/`](app/) and [`i18n/`](i18n/) | Nuxt and Vue interface for the player, search, library, lyrics, and settings, with English and Simplified Chinese translations. |
| [`electron/`](electron/) and [`shared/`](shared/) | Desktop windows, tray, global shortcuts, system media controls, local play history, and shared contracts for communication between processes. |
| [`packages/player`](packages/player/) | Playback engine, queue and repeat modes, stream loading, buffering, and prefetching. |
| [`packages/providers`](packages/providers/) | Provider interfaces and the QQ Music adapter for sign-in, catalog search, library reads, and stream quality selection. |
| [`packages/lyrics`](packages/lyrics/) | Provider-independent timing and text segmentation for synchronized lyric animations. |
| [`packages/notify`](packages/notify/), [`packages/log`](packages/log/), and [`packages/updater`](packages/updater/) | Now-playing notification rules, diagnostic logging and redaction, and release discovery and updates. |

## Development

Use Node.js 24, which the desktop verification workflow uses, and the pnpm version pinned in [package.json](package.json).

```sh
pnpm install --frozen-lockfile
pnpm lint
pnpm test
```

For local development, run `pnpm dev` in one terminal and `pnpm electron:dev` in another.

To build an installer for the current platform, run `pnpm electron:pack --publish never`. See the [release guide](electron/RELEASING.md) for platform-specific build commands and signing requirements.

## Acknowledgments

- The QQ Music adapter uses Rain120's project as a reference for response formats. [qq-music-api](https://rain120.github.io/qq-music-api/#/?id=qqmusicapi)
- The desktop runtime and packaging come from the Electron ecosystem. [Electron](https://www.electronjs.org/), [electron-builder](https://www.electron.build/)
- The interface draws on these projects for its framework, components, icons, animations, and typeface. [Nuxt](https://nuxt.com/), [Vue](https://vuejs.org/), [Nuxt UI](https://ui.nuxt.com/), [Lucide](https://lucide.dev/), [GSAP](https://gsap.com/), [Alimama FangYuanTi VF](app/assets/fonts/AlimamaFangYuanTiVF.ttf)

## Disclaimer

QuickPlay is an independent project provided as is for learning and technical exchange. QQ Music access is subject to the service's terms and the permissions of your account. Songs, lyrics, cover art, and third-party trademarks belong to their respective rights holders. See Sections 7 and 8 of the [Apache License 2.0](LICENSE) for warranty and liability terms.

## License

QuickPlay's source code is licensed under the [Apache License 2.0](LICENSE).

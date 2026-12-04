<p align="center">
  <img src="brand/readme-hero.webp" alt="QuickPlay — a headphone-wearing bunny beside the desktop music player">
</p>

<h1 align="center">QuickPlay</h1>

<p align="center">
  <strong>English</strong>
  · <a href="README.zh-CN.md">简体中文</a>
</p>

<p align="center">
  QuickPlay is an open-source desktop music player.<br>
  Search built-in music services QQ Music and NetEase Cloud Music, control playback from a compact desktop window, and follow synced lyrics in a separate overlay.
</p>

<p align="center">
  <a href="https://github.com/CherryCuteCN/QuickPlay/releases"><img src="https://img.shields.io/github/v/release/CherryCuteCN/QuickPlay?label=Release&amp;logo=github&amp;style=flat-square" alt="Latest QuickPlay release"></a>
  <a href=".github/workflows/verify.yml"><img src="https://img.shields.io/badge/Node.js-24-339933?logo=nodedotjs&amp;logoColor=white&amp;style=flat-square" alt="Node.js 24"></a>
  <a href="package.json"><img src="https://img.shields.io/badge/pnpm-12.16.1-F69220?logo=pnpm&amp;logoColor=white&amp;style=flat-square" alt="pnpm 12.16.1"></a>
</p>

<p align="center">
  <a href="https://github.com/CherryCuteCN/QuickPlay/releases"><strong>Download QuickPlay</strong></a>
  · <a href="#getting-started">Getting started</a>
  · <a href="#plugins">Plugins</a>
  · <a href="#development">Development</a>
  · <a href="#sponsor">Sponsor</a>
</p>

## Download and install

Choose the installer for your system from GitHub Releases. [QuickPlay releases](https://github.com/CherryCuteCN/QuickPlay/releases)

| Platform | Architecture | Installer filename | Desktop integration |
| --- | --- | --- | --- |
| macOS | Universal (Apple Silicon and Intel) | `QuickPlay-<version>-mac-universal.dmg` | Menu bar |
| Windows | x64, including Windows on ARM via x64 emulation | `QuickPlay-<version>-Setup.exe` | System tray |
| Linux | x64 or ARM64 | `QuickPlay-<version>-linux-x86_64.AppImage` or `QuickPlay-<version>-linux-arm64.AppImage` | System tray where supported, plus MPRIS media controls |

- On macOS, open the DMG and drag QuickPlay into Applications.
- On Windows, run the installer and follow the prompts.
- On Linux, make the AppImage executable in its file properties or with `chmod +x`, then open it.

Check for the latest stable release in **Settings → About → Software updates**. If your build includes the **Mainland China download mirror** option, enable it there to speed up update downloads. QuickPlay verifies mirrored downloads against the official release checksum and falls back to GitHub if verification or download fails.

## Getting started

1. Open **Search** from the menu bar or system tray. Select **QQ Music** or **NetEase Cloud Music** in the **Music service** menu to find songs, artists, and playlists.
2. Select a song to play it. Use the playback capsule to manage the queue and adjust the volume.
3. To access liked songs and playlists, go to **Settings → Music services** and scan the sign-in QR code with the matching mobile app. Open **Library** and select the same service to browse your collections.

Track and audio quality availability depend on the selected service, the song, and your account permissions. [Music provider guide](docs/guide/providers.md)

You can also open Search with the default shortcut, **⌘⇧Space** on macOS or **Ctrl+Shift+Space** on Windows and Linux. View or change the active binding in **Settings → Shortcuts**.

## Features

| Feature | What you can do |
| --- | --- |
| Playback capsule | Control the queue, volume, and playback mode from a compact window tinted by the current track's artwork. Jump to the chorus when a marker is available. |
| Catalog and library | Browse artist, album, and playlist details. Open local play history and account collections in a panel that docks to either edge of the screen. |
| Floating lyrics | Follow lyrics in sync with playback. Toggle translations and pronunciation guides independently when available. Resize the text, choose a custom font, or lock the overlay so clicks pass through. |
| Audio quality | Use the highest available quality automatically or set a preferred tier in **Settings → Audio quality**. The playback capsule shows the current stream quality, available tiers, and known membership requirements for locked tiers. |
| Desktop controls | Customize global shortcuts, select a theme, and switch between English and Simplified Chinese. |

## Plugins

Plugins can add music providers, declarative panels, or custom interfaces built with Vue, React, Svelte, or plain DOM.

In **Settings → Plugins → Install plugin**, select a `.quickplay-plugin.json` file. New plugins start disabled. Review the permissions shown in Settings, then enable the plugin there.

Plugin authors can find the APIs and packaging instructions in the [plugin guide](docs/plugins/index.md) and working source examples in [`examples/plugins/`](examples/plugins/).

## Development

Please follow the [Contributor Code of Conduct](CODE_OF_CONDUCT.md) when participating in QuickPlay.

### Set up the workspace

Use Node.js 24, which the desktop verification workflow uses, and pnpm 12.16.1, which is pinned in [package.json](package.json). Run the commands below from the repository root.

```sh
node --version
pnpm --version
pnpm install --frozen-lockfile
```

The install uses the committed lockfile and prepares Nuxt's generated types for the renderer.

### Run the desktop app locally

**Terminal 1** starts the Nuxt renderer. Keep port 3000 free and leave this terminal running. Electron loads the renderer from `http://localhost:3000`.

```sh
pnpm dev
```

**Terminal 2** compiles the Electron main process and preload script, then launches QuickPlay. Run this after Nuxt reports that it is ready.

```sh
pnpm electron:dev
```

Nuxt reloads interface changes as you edit files in `app/`. After editing the Electron main process or preload script, quit QuickPlay and rerun `pnpm electron:dev` to rebuild and relaunch it.

### Lint and test

```sh
pnpm lint
pnpm test
```

`pnpm lint` runs Oxlint and TypeScript checks across the app, Electron, workspace packages, and tests. `pnpm test` runs the full Vitest suite in Node.js.

To rerun tests as files change, use `pnpm test:watch`. To run a single test file, pass its path to `pnpm test`.

```sh
pnpm test tests/player/queue.test.ts
```

### Build an installer

```sh
pnpm electron:pack --publish never
```

This generates the app icons and static renderer, compiles Electron, and writes the installer for your current platform to `release/`. The `--publish never` flag keeps the build local. See the [release guide](electron/RELEASING.md) for architecture flags and signing requirements.

### Project structure

| Directory | Responsibility |
| --- | --- |
| [`app/`](app/) and [`i18n/`](i18n/) | Player, search, library, lyrics, settings, and translations |
| [`electron/`](electron/) and [`shared/`](shared/) | Desktop integration, local play history, and interprocess contracts |
| [`packages/player`](packages/player/) | Playback engine, queue, streaming, buffering, and prefetching |
| [`packages/providers/`](packages/providers/) | Shared provider interfaces, manifest registry, and desktop bridge contracts |
| [`sources/`](sources/) | Built-in QQ Music and NetEase Cloud Music adapters for sign-in, search, library access, lyrics, and streaming |
| [`packages/lyrics`](packages/lyrics/) | Timing and text segmentation for synchronized lyrics |
| [`packages/plugins`](packages/plugins/) | Plugin APIs, manifest validation, and the plugin runtime |
| [`packages/notify`](packages/notify/), [`packages/log`](packages/log/), and [`packages/updater`](packages/updater/) | Now-playing notifications, diagnostic logging and redaction, and updates |
| [`docs/`](docs/) | User guides, plugin documentation, and development notes |

## Feedback and contributions

For bug reports, include the QuickPlay version, OS and architecture, steps to reproduce, and what you expected to happen. For playback issues, include the provider and affected track if relevant. [GitHub issue templates](https://github.com/CherryCuteCN/QuickPlay/issues/new/choose)

Run `pnpm lint` and `pnpm test` before opening a pull request. Include screenshots or a short recording for visible changes. [Pull request template](.github/PULL_REQUEST_TEMPLATE.md)

## Sponsor

You can support QuickPlay’s development on [Afdian](https://ifdian.net/a/dongguacute).

## Acknowledgments

- Desktop runtime and packaging. [Electron](https://www.electronjs.org/), [electron-builder](https://www.electron.build/)
- Interface framework, components, icons, animations, and typeface. [Nuxt](https://nuxt.com/), [Vue](https://vuejs.org/), [Nuxt UI](https://ui.nuxt.com/), [Lucide](https://lucide.dev/), [GSAP](https://gsap.com/), [Alimama FangYuanTi VF](app/assets/fonts/AlimamaFangYuanTiVF.ttf)

## License and disclaimer

QuickPlay is an independent project provided as is for learning and technical exchange. Use of third-party music services is subject to their terms and your account permissions. Music, lyrics, artwork, and third-party trademarks belong to their respective rights holders.

QuickPlay's source code is licensed under the [Apache License 2.0](LICENSE). Sections 7 and 8 cover warranty and liability.

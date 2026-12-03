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
  Skip tracks and adjust the volume from a small window, with synced lyrics in a separate overlay.
</p>

<p align="center">
  <a href="https://github.com/CherryCuteCN/QuickPlay/releases"><img src="https://img.shields.io/github/v/release/CherryCuteCN/QuickPlay?label=Release&amp;logo=github&amp;style=flat-square" alt="Latest QuickPlay release"></a>
  <a href=".github/workflows/verify.yml"><img src="https://img.shields.io/badge/Node.js-24-339933?logo=nodedotjs&amp;logoColor=white&amp;style=flat-square" alt="Node.js 24"></a>
  <a href="package.json"><img src="https://img.shields.io/badge/pnpm-12.16.1-F69220?logo=pnpm&amp;logoColor=white&amp;style=flat-square" alt="pnpm 12.16.1"></a>
</p>

<p align="center">
  <a href="https://github.com/CherryCuteCN/QuickPlay/releases"><strong>Download QuickPlay</strong></a>
  · <a href="#compatibility">Compatibility</a>
  · <a href="#development">Development</a>
  · <a href="#sponsor">Sponsor</a>
</p>

## Compatibility

### Desktop platforms

| Platform | Architecture | Download | Desktop integration |
| --- | --- | --- | --- |
| macOS | Universal (Apple Silicon and Intel) | DMG | Menu bar |
| Windows | x64, including Windows on ARM via x64 emulation | NSIS installer (`.exe`) | System tray |
| Linux | x64 and ARM64 | AppImage | System tray where supported by the desktop environment, with media controls through MPRIS |

### Music providers

| Provider |
| --- |
| QQ Music |

## Getting started

1. Download and open the package for your desktop platform.
2. Open **Search** to find songs, artists, and playlists.
3. To access liked songs and playlists from your account, open **Settings → Providers** and follow the QR sign-in instructions.

Track and audio quality availability depend on the provider's catalog and your account permissions.

## Features

| Feature | What you can do |
| --- | --- |
| Playback capsule | Control the queue, volume, and playback mode from a compact window tinted by the current track's artwork. Jump to the chorus when a marker is available. |
| Catalog and library | Browse artist, album, and playlist details. Open local play history and account collections in a panel that docks to either edge of the screen. |
| Floating lyrics | Follow lyrics in sync with playback. Resize the text, choose a custom font, or lock the overlay so clicks pass through. |
| Audio quality | Use the best available quality or choose a preferred tier. The player shows the quality actually being streamed. |
| Desktop controls | Customize global shortcuts, select a theme, and switch between English and Simplified Chinese. |

## Plugins

Install third-party music providers or extensions built with Vue and other web frameworks from **Settings → Plugins**. See the [QuickPlay plugin guide](docs/plugins/index.md) for extension surfaces, app permissions, and packaging.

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
| [`packages/providers`](packages/providers/) | Provider interfaces and integrations for sign-in, search, library access, and streaming |
| [`packages/lyrics`](packages/lyrics/) | Timing and text segmentation for synchronized lyrics |
| [`packages/notify`](packages/notify/), [`packages/log`](packages/log/), and [`packages/updater`](packages/updater/) | Now-playing notifications, diagnostic logging and redaction, and updates |

## Sponsor

You can support QuickPlay’s development on [Afdian](https://ifdian.net/a/dongguacute).

## Acknowledgments

- Desktop runtime and packaging. [Electron](https://www.electronjs.org/), [electron-builder](https://www.electron.build/)
- Interface framework, components, icons, animations, and typeface. [Nuxt](https://nuxt.com/), [Vue](https://vuejs.org/), [Nuxt UI](https://ui.nuxt.com/), [Lucide](https://lucide.dev/), [GSAP](https://gsap.com/), [Alimama FangYuanTi VF](app/assets/fonts/AlimamaFangYuanTiVF.ttf)

## License and disclaimer

QuickPlay is an independent project provided as is for learning and technical exchange. Use of third-party music services is subject to their terms and your account permissions. Music, lyrics, artwork, and third-party trademarks belong to their respective rights holders.

QuickPlay's source code is licensed under the [Apache License 2.0](LICENSE). Sections 7 and 8 cover warranty and liability.

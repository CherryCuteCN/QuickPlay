# Plugins

Plugins add interface surfaces, declarative panels, or new music providers to QuickPlay. Install, update, and remove them from **Settings → Plugins**.

## Install a plugin

Open **Settings → Plugins → Install plugin** and choose a UTF-8 file ending in `.quickplay-plugin.json`. Plugins start disabled. The settings page shows the ID, version, and permissions. Interface extensions also list the pages where they can show a panel, and music providers list their service domain.

Each plugin is stored at `plugins/<id>/plugin.json` inside the QuickPlay user data directory. The same ID can only be installed once. To update a plugin, remove the old version in Settings, then install the new descriptor.

## Three plugin APIs

| API | Use it for | How it runs |
| --- | --- | --- |
| [Framework UI plugin API v3](./framework-ui.md) | A full interface built with Vue, React, Svelte, or the DOM | The plugin runs its own app in a page region or a separate window |
| [Declarative extension API v2](./declarative.md) | A panel made of text and buttons | QuickPlay renders the panel and the plugin returns structured output |
| [Music provider API v1](./music-provider.md) | A new music service | The host calls the search, audio, and lyrics endpoints described in the manifest |

These are mutually exclusive plugin kinds: a manifest declares exactly one capability, and `apiVersion` selects the matching API.

## Sandbox and network

Plugin code runs in a sandbox and can only reach the interfaces the preload script exposes. After declaring the `network` capability, a plugin can reach public HTTPS services through a gateway. See [Sandbox and network boundaries](./security.md).

## Package a plugin

`pnpm plugin:pack` turns plugin sources into a single descriptor file. See [Packaging and release checks](./packaging.md) for the commands and the pre-release checklist.

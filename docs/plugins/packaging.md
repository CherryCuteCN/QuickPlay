# Packaging and release checks

Plugin sources are packaged into a single `.quickplay-plugin.json` install file and loaded from **Settings → Plugins → Install plugin**.

## Packaging commands

### Framework UI plugins

```sh
pnpm plugin:pack examples/plugins/vue-panel ./vue-panel.quickplay-plugin.json
```

If you already have a production build, output it as a self-contained classic script at `dist/plugin.js` with an optional `dist/plugin.css`, then add `--prebuilt` so the packer skips compilation:

```sh
pnpm plugin:pack examples/plugins/vue-panel ./vue-panel.quickplay-plugin.json --prebuilt
```

Packages are limited to 4 MiB. Code and dependencies must merge into one script, and images, fonts, and other assets must be inlined. Vue single-file components, JSX, and templates are compiled during packaging.

### Declarative extensions

Run the following from the repository root to package the declarative example (sources under `examples/plugins/panel`), then install and enable the output file from the plugin settings page.

```sh
pnpm plugin:pack examples/plugins/panel ./example-controls.quickplay-plugin.json
```

Files are limited to 256 KiB, and one extension can output at most 16 KiB.

## Desktop release checks

Run the following to verify session policy, process checks, IPC authorization, heartbeat reclaiming, and network forwarding. These tests use mocks for the Electron lifecycle.

```sh
pnpm test tests/plugins
```

In a real packaged app, also verify the following behavior.

1. Open two framework plugins and confirm that each renders and responds. Record the renderer process PIDs of the settings window and the two plugin views, and confirm that all three differ.
2. Put a test plugin's page thread into an infinite loop. The host should reclaim the unresponsive plugin after about six seconds, while the close button, settings navigation, the other plugin, and the player keep working. Reopening the panel should create a responsive view.
3. Try to navigate a plugin to an external site, read another plugin's resources, and call a host interface that was not granted, and confirm that each attempt is rejected.
4. While a plugin has an HTTPS request in flight, close the panel, switch settings pages, and disable the plugin in turn. Confirm that requests are cancelled and that the old view and interfaces can no longer be used.
5. Scroll, zoom, and resize the settings window, and confirm that the native view stays inside the plugin panel without covering the title, navigation, or other settings controls.
6. Open a separate window from settings or the plugin panel, confirm that it keeps working after switching away from the original page, and that both native close and disabling the plugin reclaim the window.
7. Open test panels in search, the library, and other settings pages, and confirm that the native view does not cover page controls while the panel scrolls.

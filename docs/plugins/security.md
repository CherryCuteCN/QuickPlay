# Sandbox and network boundaries

QuickPlay keeps plugin code away from the host page. Before enabling a plugin, review its permissions, especially network access and separate windows.

## Network access

A plugin that enables `network` can call public HTTPS services with ordinary `fetch('https://…')`. Packages created by the packaging command declare this capability by default; set `"network": false` in the project manifest to opt out. Packages already installed without the capability keep their previous network access. Network access is separate from QuickPlay permissions such as theme and playback.

JSON, form, and binary request bodies are supported, and results are read through the standard `Response`. The gateway validates DNS and TLS, rejects loopback and non-public IPv4 addresses, and revalidates redirect targets. It never sends browser cookies or QuickPlay credentials; a plugin can supply its own authorization header for its service. Cross-origin redirects forward only `Accept`, `Accept-Language`, and `Range`, and are allowed only when the final method is GET or HEAD with no body. To submit content to a new origin, a plugin must issue a new request explicitly. Request bodies are limited to 2 MiB and response bodies to 8 MiB; public HTTPS currently uses the default port. To display a remote resource, fetch it first and create a blob URL inside the plugin.

## Process isolation

Framework code runs in a sandboxed WebContentsView. Embedded panels and separate windows each use their own non-persistent session, and the host confirms that a renderer process is dedicated to that view before delivering the plugin script. Plugins can reach only the interfaces the preload script publishes; Electron, Node.js, the host page, and host storage stay isolated from them. Plugins can use data the user actively submits through browser APIs. Public HTTPS goes through the gateway, while direct cross-page navigation, popups, downloads, and device access remain restricted.

## Lifecycle

Closing a panel, leaving the mounted page, or hiding the host page window closes the embedded view. A separate window keeps running after the page that opened it is left. Disabling or uninstalling a plugin closes its panels and windows and cancels running public network requests. The host monitors a plugin heartbeat and reclaims the dedicated plugin renderer process when it stops responding, while the settings window stays open.

The current gateway provides HTTP requests and responses. WebSocket and WebRTC need additional transport interfaces.

## Related pages

- Capabilities and surfaces: [Framework UI plugin API v3](./framework-ui.md)
- Packaging limits: [Packaging and release checks](./packaging.md)

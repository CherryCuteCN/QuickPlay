# Music provider API v1

Once a provider is enabled, type a keyword in the search window and select it from the dropdown. Disabling it cancels later requests, in-flight requests, and audio URLs already issued. Data the player has buffered stays under the player's control.

## Manifest

Files are limited to 16 KiB, and up to 32 plugins can be installed at once. IDs start with `plugin-`, run to 32 characters, and use lowercase ASCII letters, digits, and hyphen separators. Versions use `major.minor.patch`. The host validates the API version, capabilities, and every field, and rejects an install that contains an undefined field.

```json
{
  "apiVersion": 1,
  "id": "plugin-my-catalog",
  "name": "My Catalog",
  "version": "1.0.0",
  "capabilities": {
    "musicProvider": {
      "origin": "https://music.example.com",
      "search": "/quickplay/search",
      "audio": "/quickplay/audio",
      "quality": "standard",
      "lyrics": "/quickplay/lyrics"
    }
  }
}
```

Replace `origin` with your own public HTTPS service, using a DNS domain and the default HTTPS port. Each path is made of letters, digits, underscores, and hyphens separated by `/`. Each plugin uses a single origin domain and supports public IPv4 DNS results. The host validates the resolved address and verifies the certificate of the address it connects to. Requests are always GET, redirects are forbidden, and they carry the search term, pagination parameters, or track ID without any QuickPlay sign-in data or cookies. A self-hosted provider adapts upstream APIs and authentication on its own server.

## The musicProvider interface

### Track search

Receives `q`, `page`, and `limit`. Pages start at 1 and contain at most 20 tracks. Returns HTTP 200 with `application/json`. `items` and `hasMore` are required; `total` is optional.

Each track requires `id` and `title`; `artist`, `album`, and `duration` in seconds are optional. IDs are 1–128 ASCII letters or digits and unique within a page. Titles are at most 256 characters, and artists and albums at most 128 each.

### Audio

Receives `id`. Returns the audio file directly with an accurate `Content-Length`. A normal request returns 200; a single-range `Range` request returns 206 with a matching `Content-Range`.

Supported types are `audio/mpeg`, `audio/mp4`, `audio/aac`, `audio/flac`, `audio/ogg`, `audio/wav`, and `audio/webm`, at most 256 MiB per file. Quality is declared once in the manifest: `low`, `standard`, `high`, `lossless`, `hires`, `atmos`, or `master`.

### Lyrics

An optional endpoint that receives `id` and returns HTTP 200 with `application/json`. It returns a `lines` array, empty when no lyrics exist. Each line requires `time` in seconds and the original `text`. The optional `translation` and `romanization` strings share the same timestamp and can be shown independently. Up to 1000 lines, with at most 1024 characters per text segment.

```json
{"lines": [{"time": 4.5, "text": "おやすみ", "translation": "Good night", "romanization": "oyasumi"}]}
```

## Response example

```json
{
  "items": [
    {"id": "Song01", "title": "First Track", "artist": "Example Artist", "duration": 180}
  ],
  "hasMore": false,
  "total": 1
}
```

JSON responses are limited to 256 KiB, and every endpoint uses uncompressed responses. Audio is proxied through a dedicated app origin, and the host filters headers from the remote site.

## Notes

Features such as listening together need QuickPlay to expose its business capabilities through new host interfaces.

QuickPlay's internal workspace package `@quickplay/plugins` provides the shared contracts. `@quickplay/plugins/host` provides manifest validation, plugin storage, the extension sandbox, and provider access for the host. Electron handles file selection, window permissions, and the app audio protocol, and framework plugins join the interface through a WebContentsView in a dedicated session.

See [Packaging and release checks](./packaging.md) for packaging and validation.

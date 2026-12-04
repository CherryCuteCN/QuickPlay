import { session } from 'electron'
import { PLUGIN_AUDIO_HOST } from '../plugins/contract.js'
import { devServerUrl } from './url.js'

// The static Nuxt output inlines its hydration payload, the color-mode script
// and a style tag, so inline script/style have to stay allowed. Remote hosts are
// limited to the ones artwork, playback, and stream fetching genuinely need.
// Framework extensions use a separate Electron session.
// `unsafe-eval` is deliberately absent — nothing in `.output/public` uses it, and
// allowing it would re-trigger Electron's insecure-CSP warning.
//
// Playback hosts: a signed stream url can point at any of the provider's CDN
// mirrors (`ws.stream.qqmusic.qq.com`, `aqqmusic.tc.qq.com`,
// `isure.stream.qqmusic.qq.com`, ...) and `vkey` may move a listener to another
// one at any time, so the policy allows the provider's domains wholesale instead
// of pinning one host and breaking the day a mirror rotates. Adding a provider
// means adding its domains here — never widening this to bare `https:`.
export const ARTWORK_ORIGINS = ['https://y.gtimg.cn', 'https://y.qq.com', 'https://*.music.126.net', 'https://*.music.163.com']
const QQ_MEDIA = [
  'https://qqmusic.qq.com',
  'https://*.qqmusic.qq.com',
  'https://*.tc.qq.com',
]

const MEDIA_ORIGINS = [...QQ_MEDIA, 'https://*.music.126.net', 'https://*.music.163.com'].join(' ')
const PLUGIN_MEDIA_ORIGIN = `app://${PLUGIN_AUDIO_HOST}`

export const CONTENT_SECURITY_POLICY = [
  'default-src \'self\'',
  'script-src \'self\' \'unsafe-inline\'',
  'style-src \'self\' \'unsafe-inline\'',
  'font-src \'self\' data:',
  `img-src 'self' data: blob: ${ARTWORK_ORIGINS.join(' ')}`,
  // `blob:` is not needed for progressive playback — a Media Source handle would
  // be the only thing that creates a blob url. It stays here so an embedded
  // media element in a future feature does not need a policy change.
  `media-src 'self' blob: ${MEDIA_ORIGINS} ${PLUGIN_MEDIA_ORIGIN}`,
  // `connect-src` covers the media hosts for the same reason: a `<audio src>`
  // download is not a script fetch, but keeping the origins listed means a
  // future MSE/DASH path needs no CSP change.
  `connect-src 'self' ${MEDIA_ORIGINS}`,
  'object-src \'none\'',
  'base-uri \'self\'',
  'form-action \'none\'',
  'frame-ancestors \'none\'',
].join('; ')

// Dev pages come from the Vite server, which serves the app over http and drives
// HMR over a websocket — possibly on another local port — and Nuxt DevTools opens
// its own socket too. So every local origin stays reachable, while `unsafe-eval`
// stays forbidden: nothing in the app evaluates strings as code.
function devContentSecurityPolicy(): string {
  const local = ['http://localhost:*', 'http://127.0.0.1:*']
  const sockets = ['ws://localhost:*', 'ws://127.0.0.1:*']
  return [
    'default-src \'self\'',
    `script-src 'self' 'unsafe-inline' ${local.join(' ')}`,
    `style-src 'self' 'unsafe-inline' ${local.join(' ')}`,
    'font-src \'self\' data:',
    `img-src 'self' data: blob: ${ARTWORK_ORIGINS.join(' ')} ${local.join(' ')}`,
    `media-src 'self' blob: ${MEDIA_ORIGINS} ${PLUGIN_MEDIA_ORIGIN}`,
    `connect-src 'self' ${MEDIA_ORIGINS} ${local.join(' ')} ${sockets.join(' ')}`,
    'object-src \'none\'',
    'base-uri \'self\'',
    'form-action \'none\'',
  ].join('; ')
}

// A dev window talks to the Vite server, so its CSP has to be attached to the
// response headers — otherwise Electron warns about a missing policy on every
// launch. Only the top-level document is touched: Nuxt DevTools renders in a
// same-origin iframe whose own bundle would break under this policy.
export function installDevContentSecurityPolicy(): void {
  const devUrl = devServerUrl()
  if (!devUrl)
    return
  const origin = new URL(devUrl).origin
  const policy = devContentSecurityPolicy()
  session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
    if (details.resourceType !== 'mainFrame' || URL.parse(details.url)?.origin !== origin)
      return callback({})
    const headers = details.responseHeaders ?? {}
    const existing = Object.keys(headers).some(key => key.toLowerCase() === 'content-security-policy')
    if (existing)
      return callback({})
    callback({ responseHeaders: { ...headers, 'Content-Security-Policy': [policy] } })
  })
}

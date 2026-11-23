import { session } from 'electron'
import { devServerUrl } from './url.js'

// The static Nuxt output inlines its hydration payload, the color-mode script
// and a style tag, so inline script/style have to stay allowed. Remote image
// hosts are limited to album art. Everything else stays on the app scheme:
// no remote scripts, no plugins, no framing.
// `unsafe-eval` is deliberately absent — nothing in `.output/public` uses it, and
// allowing it would re-trigger Electron's insecure-CSP warning.
// Search covers are loaded straight from QQ Music's image CDN.
const ARTWORK_ORIGINS = 'https://y.gtimg.cn https://y.qq.com'

export const CONTENT_SECURITY_POLICY = [
  'default-src \'self\'',
  'script-src \'self\' \'unsafe-inline\'',
  'style-src \'self\' \'unsafe-inline\'',
  'font-src \'self\' data:',
  `img-src 'self' data: blob: ${ARTWORK_ORIGINS}`,
  'media-src \'self\'',
  'connect-src \'self\'',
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
    `img-src 'self' data: blob: ${ARTWORK_ORIGINS} ${local.join(' ')}`,
    'media-src \'self\'',
    `connect-src 'self' ${local.join(' ')} ${sockets.join(' ')}`,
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
    if (details.resourceType !== 'mainFrame' || !details.url.startsWith(origin))
      return callback({})
    const headers = details.responseHeaders ?? {}
    const existing = Object.keys(headers).some(key => key.toLowerCase() === 'content-security-policy')
    if (existing)
      return callback({})
    callback({ responseHeaders: { ...headers, 'Content-Security-Policy': [policy] } })
  })
}

import { net, protocol } from 'electron'
import { PLUGIN_AUDIO_HOST } from '../plugins/contract.js'
import { servePluginAudio } from '../plugins/audio.js'
import { pathToFileURL } from 'node:url'
import { CONTENT_SECURITY_POLICY } from './csp.js'
import { resolvePublicFile } from './paths.js'
import { APP_HOST, APP_SCHEME } from './url.js'

export function registerPrivilegedScheme(): void {
  protocol.registerSchemesAsPrivileged([
    {
      scheme: APP_SCHEME,
      privileges: {
        standard: true,
        secure: true,
        supportFetchAPI: true,
        corsEnabled: true,
        stream: true,
      },
    },
  ])
}

async function serveFile(filePath: string): Promise<Response> {
  const file = await net.fetch(pathToFileURL(filePath).href)
  const headers = new Headers(file.headers)
  headers.set('Content-Security-Policy', CONTENT_SECURITY_POLICY)
  return new Response(file.body, { status: file.status, statusText: file.statusText, headers })
}

export function registerAppProtocol(): void {
  protocol.handle(APP_SCHEME, (request) => {
    let url: URL
    try {
      url = new URL(request.url)
    }
    catch {
      return new Response('Bad request', { status: 400 })
    }

    if (url.host === PLUGIN_AUDIO_HOST && !url.username && !url.password)
      return servePluginAudio(request, url)
    if (url.host !== APP_HOST || url.username || url.password)
      return new Response('Forbidden', { status: 403 })

    const filePath = resolvePublicFile(url.pathname)
      ?? (request.headers.get('accept')?.includes('text/html') ? resolvePublicFile('/') : null)
    if (!filePath)
      return new Response('Not found', { status: 404, headers: { 'content-type': 'text/plain; charset=utf-8' } })

    return serveFile(filePath)
  })
}

import { gt, valid } from 'semver'
import type { ClientRequest, ClientRequestConstructorOptions } from 'electron'

const releases = 'https://github.com/CherryCuteCN/QuickPlay/releases'

export interface StableRelease {
  tag: string
  version: string
}

export async function latestStableRelease(request: (options: ClientRequestConstructorOptions) => ClientRequest): Promise<StableRelease | null> {
  const probe = request({
    url: `${releases}/latest`,
    method: 'HEAD',
    redirect: 'manual',
    cache: 'no-store',
  })
  let timeout: ReturnType<typeof setTimeout> | undefined
  const { status, location } = await new Promise<{ status: number, location?: string }>((resolve, reject) => {
    probe.once('redirect', (status, _method, location) => {
      resolve({ status, location })
      probe.abort()
    })
    probe.once('response', ({ statusCode }) => resolve({ status: statusCode }))
    probe.once('error', reject)
    timeout = setTimeout(() => {
      reject(new Error('GitHub release check timed out'))
      probe.abort()
    }, 15_000)
    probe.end()
  }).finally(() => clearTimeout(timeout))

  if (status === 404 || location === releases)
    return null
  if (!location && status !== 200)
    throw new Error(`GitHub release check failed (HTTP ${status})`)

  const tagPrefix = `${releases}/tag/`
  const tag = location?.startsWith(tagPrefix) ? location.slice(tagPrefix.length) : undefined
  const version = tag && /^v?\d+\.\d+\.\d+$/.test(tag) ? valid(tag) : null
  if (!tag || !version)
    throw new Error('The latest GitHub release did not resolve to an official stable version tag')
  return { tag, version }
}

export function isNewerRelease(version: string, current: string): boolean {
  return gt(version, current)
}

export function updateMirrorUrl(value: unknown): URL | null {
  const url = typeof value === 'string' ? URL.parse(value) : null
  if (!url || url.protocol !== 'https:' || url.username || url.password || url.search || url.hash)
    return null
  if (!url.pathname.endsWith('/'))
    url.pathname += '/'
  return url
}

export function releaseAssetBase(tag: string, mirror?: URL): URL {
  return new URL(`${encodeURIComponent(tag)}/`, mirror ?? `${releases}/download/`)
}

export function updateAssetUrl(file: URL, sha512: string, release: StableRelease, mirror?: URL): URL {
  const officialBase = releaseAssetBase(release.tag)
  const name = decodeURIComponent(file.pathname.slice(officialBase.pathname.length))
  if (
    !name || /[/\\]/.test(name)
    || file.href !== new URL(encodeURIComponent(name), officialBase).href
    || !/^[a-zA-Z\d+/]{86}==$/.test(sha512)
  )
    throw new Error('The update package must reference an official release asset with a SHA-512 checksum')

  return mirror
    ? new URL(encodeURIComponent(name), releaseAssetBase(release.tag, mirror))
    : file
}

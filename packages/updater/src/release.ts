import { gt, valid } from 'semver'

const releaseApi = 'https://api.github.com/repos/CherryCuteCN/QuickPlay/releases/latest'
const releases = 'https://github.com/CherryCuteCN/QuickPlay/releases/download/'

export interface StableRelease {
  tag: string
  version: string
  assets: ReadonlySet<string>
}

function readRelease(data: unknown): StableRelease {
  if (
    !data || typeof data !== 'object'
    || !('draft' in data) || data.draft !== false
    || !('prerelease' in data) || data.prerelease !== false
    || !('tag_name' in data) || typeof data.tag_name !== 'string'
    || !('assets' in data) || !Array.isArray(data.assets)
  )
    throw new Error('Invalid GitHub release response')

  const tag = data.tag_name
  const version = valid(tag)
  if (!version || !/^v?\d+\.\d+\.\d+$/.test(tag))
    throw new Error('The latest GitHub release does not have a stable version tag')

  const assets = new Set<string>()
  for (const asset of data.assets) {
    if (typeof asset?.name === 'string' && asset.state === 'uploaded')
      assets.add(asset.name)
  }
  return { tag, version, assets }
}

export async function latestStableRelease(request: (url: string, init: RequestInit) => Promise<Response>): Promise<StableRelease | null> {
  const response = await request(releaseApi, {
    headers: { Accept: 'application/vnd.github+json' },
    cache: 'no-store',
    signal: AbortSignal.timeout(15_000),
  })
  if (response.status === 404)
    return null
  if (!response.ok)
    throw new Error(`GitHub release check failed (HTTP ${response.status})`)
  return readRelease(await response.json())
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
  return new URL(`${encodeURIComponent(tag)}/`, mirror ?? releases)
}

export function updateAssetUrl(file: URL, sha512: string, release: StableRelease, mirror?: URL): URL {
  const officialBase = releaseAssetBase(release.tag)
  const name = decodeURIComponent(file.pathname.slice(officialBase.pathname.length))
  if (
    !release.assets.has(name)
    || file.href !== new URL(encodeURIComponent(name), officialBase).href
    || !/^[a-zA-Z\d+/]{86}==$/.test(sha512)
  )
    throw new Error('The update package does not match the official release assets')

  return mirror
    ? new URL(encodeURIComponent(name), releaseAssetBase(release.tag, mirror))
    : file
}

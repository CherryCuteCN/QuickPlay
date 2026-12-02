import { app } from 'electron'
import { existsSync, statSync } from 'node:fs'
import { join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

// The bundle's `import.meta.url` is dist/main.js, and preload.cjs is emitted beside it.
const moduleDir = fileURLToPath(new URL('.', import.meta.url))

export function unpackPath(bundledPath: string): string {
  if (!app.isPackaged)
    return bundledPath
  const unpacked = bundledPath.replace(`${sep}app.asar${sep}`, `${sep}app.asar.unpacked${sep}`)
  return existsSync(unpacked) ? unpacked : bundledPath
}

export function publicDir(): string {
  return unpackPath(join(app.getAppPath(), '.output', 'public'))
}

export function preloadPath(): string {
  return unpackPath(join(moduleDir, 'preload.cjs'))
}

const publicFileCache = new Map<string, string | null>()

function isFile(target: string): boolean {
  try {
    return statSync(target).isFile()
  }
  catch {
    return false
  }
}

function lookupPublicFile(pathname: string): string | null {
  const root = publicDir()
  let decoded = pathname
  try {
    decoded = decodeURIComponent(pathname)
  }
  catch {
    return null
  }

  const trimmed = decoded.replace(/^\/+/, '')
  const candidates = trimmed
    ? [trimmed, join(trimmed, 'index.html'), `${trimmed}.html`]
    : ['index.html']

  for (const candidate of candidates) {
    const target = resolve(root, candidate)
    const rel = relative(root, target)
    if (rel.startsWith('..') || rel.includes(`..${sep}`) || (rel !== '' && rel.startsWith(sep)))
      continue
    if (!isFile(target))
      continue
    return target
  }

  return null
}

export function resolvePublicFile(pathname: string): string | null {
  const cached = publicFileCache.get(pathname)
  if (cached !== undefined)
    return cached
  const resolved = lookupPublicFile(pathname)
  publicFileCache.set(pathname, resolved)
  return resolved
}

export function staticBuildReady(): boolean {
  // The desktop renderer prerenders named routes and has no home page.
  return existsSync(join(publicDir(), 'settings', 'appearance', 'index.html'))
}

import { app } from 'electron'
import { existsSync, realpathSync } from 'node:fs'
import { join, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { findPublicFile } from './public-file.js'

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

export function pluginPreloadPath(): string {
  return unpackPath(join(moduleDir, 'plugin-preload.cjs'))
}

export function pluginWorkerPath(): string {
  return unpackPath(join(moduleDir, 'plugin-worker.cjs'))
}

const PUBLIC_CACHE_LIMIT = 512
const publicFileCache = new Map<string, string>()
let packagedPublicRoot: string | undefined

export function resolvePublicFile(pathname: string): string | null {
  if (app.isPackaged) {
    const cached = publicFileCache.get(pathname)
    if (cached !== undefined)
      return cached
  }

  let root: string
  try {
    root = packagedPublicRoot ?? realpathSync(publicDir())
  }
  catch {
    return null
  }
  const file = findPublicFile(root, pathname)
  if (app.isPackaged) {
    packagedPublicRoot = root
    if (file) {
      if (publicFileCache.size >= PUBLIC_CACHE_LIMIT)
        publicFileCache.delete(publicFileCache.keys().next().value!)
      publicFileCache.set(pathname, file)
    }
  }
  return file
}

export function staticBuildReady(): boolean {
  // The desktop renderer prerenders named routes and has no home page.
  return existsSync(join(publicDir(), 'settings', 'appearance', 'index.html'))
}

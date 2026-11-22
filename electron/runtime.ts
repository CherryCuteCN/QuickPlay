import { app, shell, type WebContents } from 'electron'
import { existsSync, statSync } from 'node:fs'
import { join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

export const APP_SCHEME = 'app'
export const APP_HOST = 'localhost'
export const SETTINGS_SHELL_ARGUMENT = '--quickplay-shell=settings'

const DEV_SERVER_URL = 'http://127.0.0.1:3000'
const moduleDir = fileURLToPath(new URL('.', import.meta.url))
let preferStaticBuild = false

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

export function resolvePublicFile(pathname: string): string | null {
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
    if (!existsSync(target) || !statSync(target).isFile())
      continue
    return target
  }

  return null
}

export function staticBuildReady(): boolean {
  return existsSync(join(publicDir(), 'index.html'))
}

export function useStaticBuild(): void {
  preferStaticBuild = true
}

export function devServerUrl(): string | null {
  if (preferStaticBuild)
    return null
  if (process.env.ELECTRON_RENDERER_URL)
    return process.env.ELECTRON_RENDERER_URL
  if (!app.isPackaged && !staticBuildReady())
    return DEV_SERVER_URL
  return null
}

export function rendererUrl(pathname: string): string {
  const path = pathname.startsWith('/') ? pathname : `/${pathname}`
  const devUrl = devServerUrl()
  if (devUrl)
    return new URL(path, devUrl.endsWith('/') ? devUrl : `${devUrl}/`).href
  return `${APP_SCHEME}://${APP_HOST}${path}`
}

function isDevUrl(url: string): boolean {
  const devUrl = devServerUrl()
  return devUrl !== null && url.startsWith(devUrl)
}

function isAppUrl(url: string): boolean {
  return url.startsWith(`${APP_SCHEME}://${APP_HOST}`)
}

function isExternalWebUrl(url: string): boolean {
  return url.startsWith('https://') || url.startsWith('http://')
}

export function attachNavigationGuards(contents: WebContents): void {
  contents.setWindowOpenHandler(({ url }) => {
    if (isExternalWebUrl(url))
      void shell.openExternal(url)
    return { action: 'deny' }
  })

  contents.on('will-navigate', (event, url) => {
    if (isAppUrl(url) || isDevUrl(url))
      return
    event.preventDefault()
    if (isExternalWebUrl(url))
      void shell.openExternal(url)
  })
}

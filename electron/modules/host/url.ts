import { app } from 'electron'
import { staticBuildReady } from './paths.js'

export const APP_SCHEME = 'app'
export const APP_HOST = 'localhost'

const DEV_SERVER_URL = 'http://localhost:3000'
let preferStaticBuild = false

export function useStaticBuild(): void {
  preferStaticBuild = true
}

export function devServerUrl(): string | null {
  if (app.isPackaged || preferStaticBuild)
    return null
  const configured = process.env.ELECTRON_RENDERER_URL
  if (configured) {
    const url = URL.parse(configured)
    if (url && ['http:', 'https:'].includes(url.protocol)
      && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
      && !url.username && !url.password)
      return url.href
  }
  if (!staticBuildReady())
    return DEV_SERVER_URL
  return null
}

export function isRendererUrl(value: string): boolean {
  const url = URL.parse(value)
  if (!url || url.username || url.password)
    return false
  if (url.protocol === `${APP_SCHEME}:` && url.host === APP_HOST)
    return true
  if (url.protocol !== 'http:' && url.protocol !== 'https:')
    return false
  const devUrl = devServerUrl()
  return devUrl !== null && url.origin === new URL(devUrl).origin
}

export function rendererUrl(pathname: string): string {
  const path = pathname.startsWith('/') ? pathname : `/${pathname}`
  const devUrl = devServerUrl()
  if (devUrl)
    return new URL(path, devUrl.endsWith('/') ? devUrl : `${devUrl}/`).href
  return `${APP_SCHEME}://${APP_HOST}${path}`
}

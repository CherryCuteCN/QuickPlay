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

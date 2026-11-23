import { shell, type WebContents } from 'electron'
import { APP_HOST, APP_SCHEME, devServerUrl } from './url.js'

function sameOrigin(url: string, base: string): boolean {
  try {
    const actual = new URL(url)
    const expected = new URL(base)
    // Custom schemes such as `app:` have an opaque origin (`null`) in the
    // main process, so protocol + host is the comparison that stays exact.
    return actual.protocol === expected.protocol && actual.host === expected.host
  }
  catch {
    return false
  }
}

function isDevUrl(url: string): boolean {
  const devUrl = devServerUrl()
  return devUrl !== null && sameOrigin(url, devUrl)
}

function isAppUrl(url: string): boolean {
  return sameOrigin(url, `${APP_SCHEME}://${APP_HOST}`)
}

function isExternalWebUrl(url: string): boolean {
  return (url.startsWith('https://') || url.startsWith('http://')) && !isDevUrl(url)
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

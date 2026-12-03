import { shell, type WebContents } from 'electron'
import { isRendererUrl } from './url.js'

function openExternalLink(value: string): void {
  const url = URL.parse(value)
  if (url && (url.protocol === 'https:' || url.protocol === 'http:')
    && !url.username && !url.password && !isRendererUrl(value))
    void shell.openExternal(url.href).catch(() => {})
}

export function attachNavigationGuards(contents: WebContents): void {
  contents.setWindowOpenHandler(({ url }) => {
    openExternalLink(url)
    return { action: 'deny' }
  })

  contents.on('will-navigate', (event) => {
    if (isRendererUrl(event.url))
      return
    event.preventDefault()
    openExternalLink(event.url)
  })
  contents.on('will-redirect', (event) => {
    if (!isRendererUrl(event.url))
      event.preventDefault()
  })
  contents.on('will-attach-webview', event => event.preventDefault())
}

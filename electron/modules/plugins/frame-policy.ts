export const PLUGIN_UI_ORIGIN = 'app://plugin-ui'
const TOKEN = /^[a-f0-9]{48}$/

export interface PluginUiResource {
  token: string
  asset: '' | 'entry.js' | 'style.css' | 'fetch'
}

export function pluginUiResource(value: string): PluginUiResource | null {
  const url = URL.parse(value)
  if (!url || url.protocol !== 'app:' || url.host !== 'plugin-ui' || url.username || url.password || url.search || url.hash)
    return null
  const [token, asset, extra] = url.pathname.slice(1).split('/')
  if (!token || !TOKEN.test(token) || extra !== undefined || (asset !== '' && asset !== 'entry.js' && asset !== 'style.css' && asset !== 'fetch'))
    return null
  return { token, asset }
}

export function pluginUiCsp(nonce: string, network = false): string {
  return [
    "default-src 'none'",
    `script-src 'nonce-${nonce}' blob: 'unsafe-eval'`,
    `style-src 'unsafe-inline' ${PLUGIN_UI_ORIGIN}`,
    'img-src data: blob:',
    'font-src data:',
    'media-src data: blob:',
    'sandbox allow-scripts',
    `connect-src ${network ? `${PLUGIN_UI_ORIGIN} ` : ''}data: blob:`,
    "frame-src 'none'",
    'worker-src blob:',
    "form-action 'none'",
    "base-uri 'none'",
    "frame-ancestors 'none'",
  ].join('; ')
}

export function pluginUiRequestAllowed(
  targetUrl: string,
  frameUrl: string,
  type: string,
  token: string,
): boolean {
  const target = pluginUiResource(targetUrl)
  if (target) {
    if (target.token !== token)
      return false
    if (target.asset === '')
      return type === 'mainFrame'
    if (target.asset === 'entry.js')
      return type === 'script'
    if (target.asset === 'style.css')
      return type === 'stylesheet'
    const source = pluginUiResource(frameUrl.split('#')[0] ?? '')
    return type === 'xhr' && source?.token === token && source.asset === ''
  }
  const protocol = URL.parse(targetUrl)?.protocol
  const inlineAsset = (protocol === 'data:' || protocol === 'blob:') && ['image', 'font', 'media', 'xhr'].includes(type)
  const ownCode = protocol === 'blob:' && (type === 'other' || type === 'script')
  return inlineAsset || ownCode
}

export function isDedicatedPluginProcess(pid: number, ownerPid: number | null, otherPids: Iterable<number>): boolean {
  if (!Number.isInteger(pid) || pid <= 0 || (ownerPid !== null && ownerPid <= 0) || pid === ownerPid)
    return false
  for (const other of otherPids) {
    if (pid === other)
      return false
  }
  return true
}

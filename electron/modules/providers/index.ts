import { app, safeStorage } from 'electron'
import { toDataURL } from 'qrcode'
import { openDesktopProviders } from '@quickplay/providers/desktop'
import { providers } from '@quickplay/providers/registry'
import { AUTO_QUALITY, isAudioQuality } from '@quickplay/providers/quality'
import { handleDesktopRequest } from '../host/ipc.js'
import { providerChannels } from './contract.js'
import { installLyricIpc } from './lyric/ipc.js'

let runtime: ReturnType<typeof openDesktopProviders> | undefined
let installed = false

function desktopProviders() {
  return runtime ??= openDesktopProviders({
    userDataPath: () => app.getPath('userData'),
    encryptionAvailable: () => safeStorage.isEncryptionAvailable(),
    durableEncryptionAvailable: () => safeStorage.isEncryptionAvailable()
      && (process.platform !== 'linux' || safeStorage.getSelectedStorageBackend() !== 'basic_text'),
    encrypt: value => safeStorage.encryptString(value),
    decrypt: value => safeStorage.decryptString(value),
    async qrImage(value) {
      const qr = await toDataURL(value, { width: 240, margin: 2 })
      return { imageBase64: qr.slice(qr.indexOf(',') + 1), mimeType: 'image/png' }
    },
  })
}

export function providerCatalog(scope: 'search' | 'library') {
  return desktopProviders().catalog(scope)
}

export function readProviderAccountDiagnostic() {
  return desktopProviders().accountDiagnostic()
}

export function installProviders(): void {
  if (installed)
    return
  installed = true

  const runtime = desktopProviders()
  installLyricIpc(runtime.lyric)
  for (const provider of providers) {
    const channels = providerChannels(provider)
    const source = runtime.get(provider.id)
    handleDesktopRequest(channels.cachedStatus, () => source.cachedStatus())
    handleDesktopRequest(channels.refreshStatus, () => source.refreshStatus())
    handleDesktopRequest(channels.start, () => source.start())
    handleDesktopRequest(channels.poll, () => source.poll())
    handleDesktopRequest(channels.cancel, () => source.cancel())
    handleDesktopRequest(channels.revoke, () => source.revoke())
    handleDesktopRequest(channels.qualities, (_event, id: unknown) => source.acceptsTrackId(id) ? source.qualities(id) : null)
    handleDesktopRequest(channels.highlight, (_event, id: unknown) => source.acceptsTrackId(id) ? source.highlight(id) : null)
    handleDesktopRequest(channels.play, (_event, id: unknown, quality: unknown) => {
      if (!source.acceptsTrackId(id))
        return null
      return source.play(id, isAudioQuality(quality) ? quality : AUTO_QUALITY)
    })
  }
}

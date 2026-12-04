import { ipcRenderer } from 'electron'
import type { ProviderBridge } from '@quickplay/providers/desktop'
import { mapProviders, type ProviderId } from '@quickplay/providers/registry'
import { providerChannels } from './contract.js'
import { installLyricPreload } from './lyric/preload.js'

export function installProvidersPreload(): Record<ProviderId, ProviderBridge> {
  return mapProviders<ProviderBridge>((provider) => {
    const channels = providerChannels(provider)
    return {
      cachedStatus: () => ipcRenderer.invoke(channels.cachedStatus),
      refreshStatus: () => ipcRenderer.invoke(channels.refreshStatus),
      start: () => ipcRenderer.invoke(channels.start),
      poll: () => ipcRenderer.invoke(channels.poll),
      cancel: () => ipcRenderer.invoke(channels.cancel),
      revoke: () => ipcRenderer.invoke(channels.revoke),
      qualities: songId => ipcRenderer.invoke(channels.qualities, songId),
      highlight: songId => ipcRenderer.invoke(channels.highlight, songId),
      play: (songId, quality = 'auto') => ipcRenderer.invoke(channels.play, songId, quality),
    }
  })
}

export const installLyricBridgePreload = installLyricPreload

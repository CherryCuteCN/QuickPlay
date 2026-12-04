import { createMusicApiForSources } from '../music/api'
import { defaultProviderId, isProviderId, mapProviders, providerIds } from '../registry'
import { openNeteaseDesktop } from '../../../../sources/netease/desktop'
import { openQQMusicDesktop } from '../../../../sources/qqmusic/desktop'
import type { DesktopProvider, ProviderHost } from './contract'
import type { ProviderId } from '../registry'

export type { ProviderBridge, ProviderHost } from './contract'

const modules: Record<ProviderId, (host: ProviderHost) => DesktopProvider> = {
  qqmusic: openQQMusicDesktop,
  netease: openNeteaseDesktop,
}

export function openDesktopProviders(host: ProviderHost) {
  const opened = mapProviders(({ id }) => modules[id](host))

  return {
    get(id: ProviderId): DesktopProvider {
      return opened[id]
    },
    catalog(scope: 'search' | 'library') {
      return createMusicApiForSources(providerIds.map(id => [id, () => opened[id].catalog(scope)]))
    },
    lyric(id: string, songId: string) {
      const provider = isProviderId(id) ? opened[id] : undefined
      return provider?.acceptsTrackId(songId) ? provider.lyric(songId) : Promise.resolve(null)
    },
    accountDiagnostic: () => opened[defaultProviderId].accountDiagnostic?.() ?? Promise.resolve(null),
  }
}

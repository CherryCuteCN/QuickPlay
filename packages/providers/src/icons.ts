import { getProvider, type ProviderIconPath } from './registry'
import qqmusic from '../../../sources/qqmusic/icon.svg?url'
import netease from '../../../sources/netease/icon.png?url'

const icons: Record<ProviderIconPath, string> = {
  'qqmusic/icon.svg': qqmusic,
  'netease/icon.png': netease,
}

export function getProviderIcon(id: string): string | null {
  const provider = getProvider(id)
  return provider ? icons[provider.icon] : null
}

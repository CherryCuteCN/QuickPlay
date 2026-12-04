import type { DesktopProvider, ProviderHost } from '../../../packages/providers/src/desktop/contract'
import { createNeteaseSession } from './session'

export function openNeteaseDesktop(host: ProviderHost): DesktopProvider {
  const session = createNeteaseSession(host)
  const source = session.neteaseSource
  return {
    cachedStatus: session.neteaseCachedStatus,
    refreshStatus: session.neteaseStatus,
    start: session.startNeteaseLogin,
    poll: session.pollNeteaseLogin,
    cancel: session.cancelNeteaseLogin,
    revoke: session.revokeNeteaseLogin,
    acceptsTrackId: (value): value is string => typeof value === 'string' && /^[1-9]\d{0,15}$/.test(value) && Number.isSafeInteger(Number(value)),
    catalog: () => source,
    play: source.play,
    qualities: source.qualities,
    lyric: id => source.lyricSheet(id).catch(() => null),
    highlight: async id => (await source.highlight(id)).highlight,
  }
}

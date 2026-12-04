import type { HighlightPoint } from '../../../packages/providers/src/music/highlight'
import type { QualityOffers } from '../../../packages/providers/src/music/model'
import {
  audioQualities,
  compareAudioQuality,
  qualityShortfall,
  reachableOffers,
  type QualityRequest,
} from '../../../packages/providers/src/music/quality'
import type { ProviderPlayback } from '../../../packages/providers/src/desktop/contract'
import { albumArtwork, qqmusic } from '../manifest'
import { chooseStream, mergeDeclaredSizes, qualityOffers } from '../api/play'
import type { QQMusicClient } from '../client'

export function createQQMusicPlayback(client: () => QQMusicClient) {
  async function probe(songId: string) {
    const api = client()
    const [song, accountMembership, file] = await Promise.all([
      api.getSongInfo(songId).catch(() => null),
      api.getMembership(),
      api.getTrackFile(songId).catch(() => null),
    ])
    const options = await api.getPlayOptions(songId, song?.mediaMid ?? file?.mediaMid ?? undefined).catch(() => [])
    // The track file table supplies sizes for tiers omitted from song detail.
    const offers = qualityOffers(options, mergeDeclaredSizes(song?.sizes, file?.sizes))
      .sort((left, right) => compareAudioQuality(right.quality, left.quality))
    return { song, accountMembership, options, offers }
  }

  return {
    async qualities(songId: string): Promise<QualityOffers> {
      const { song, accountMembership, offers } = await probe(songId)
      return {
        provider: qqmusic.id,
        songId,
        offers,
        membership: song?.membership ?? 'free',
        accountMembership,
        best: reachableOffers(offers)[0]?.quality ?? null,
      }
    },
    async play(songId: string, quality: QualityRequest = 'auto'): Promise<ProviderPlayback | null> {
      const { song, options, offers } = await probe(songId)
      const chosen = chooseStream(offers, options, quality)
      if (!chosen)
        return null

      const playable = new Set(reachableOffers(offers).map(offer => offer.quality))
      return {
        provider: qqmusic.id,
        songId,
        url: chosen.url,
        quality,
        target: chosen.target,
        delivered: chosen.offer.quality,
        shortfall: qualityShortfall(quality, chosen.offer.quality, offers),
        deliveredTierId: chosen.offer.id,
        bitrateKbps: chosen.offer.bitrateKbps,
        format: chosen.offer.format,
        available: audioQualities.filter(rung => playable.has(rung)).reverse(),
        tiers: offers,
        artwork: albumArtwork(song?.album?.mid),
      }
    },
    lyric: (songId: string) => client().getLyric(songId).catch(() => null),
    async highlight(songId: string): Promise<HighlightPoint | null> {
      const result = await client().getHighlight(songId).catch(() => null)
      const point = result?.highlight
      return point ? { at: Math.max(0, point.at), source: point.source } : null
    },
  }
}

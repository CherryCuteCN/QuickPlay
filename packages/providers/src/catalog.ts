import { createMusicApiForSources, type MusicApi } from './music/api'
import type { MusicSource } from './music/source'
import type { ProviderId } from './registry'
import type { NeteaseMusicSource } from '../../../sources/netease/source'
import { QQMusicClient, type QQMusicClientOptions } from '../../../sources/qqmusic/client'
import { createQQMusicSource } from '../../../sources/qqmusic/source'

export interface MusicApiSources {
  /** Open QQ Music. Pass a live client so login state stays with the host. */
  qqmusic?: QQMusicClient | QQMusicClientOptions
  /** Open NetEase Music with a source created in the host. */
  netease?: NeteaseMusicSource
}

export function createMusicApi(sources: MusicApiSources = {}): MusicApi {
  const opened = new Map<ProviderId, () => MusicSource>()
  if (sources.qqmusic) {
    const client = sources.qqmusic instanceof QQMusicClient
      ? sources.qqmusic
      : new QQMusicClient(sources.qqmusic)
    const source = createQQMusicSource(client)
    opened.set('qqmusic', () => source)
  }

  const netease = sources.netease
  if (netease)
    opened.set('netease', () => netease)

  return createMusicApiForSources(opened)
}

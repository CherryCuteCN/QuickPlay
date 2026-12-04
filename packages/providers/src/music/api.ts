/**
 * One call surface for catalog capabilities.
 *
 * The provider id selects the implementation. Song, playlist, and artist ids
 * are only valid for the provider that returned them.
 */

import type { NeteaseMusicSource } from '../netease/source'
import { QQMusicClient, type QQMusicClientOptions } from '../qqmusic/client'
import { createQQMusicSource } from '../qqmusic/source'
import type { MusicRequest, MusicResult, MusicResultMap, ProviderId } from './model'
import type { MusicSource } from './source'

export class MusicApiError extends Error {
  readonly provider: string
  readonly code: 'provider_closed' | 'unsupported'

  constructor(provider: string, code: 'provider_closed' | 'unsupported', message: string) {
    super(message)
    this.name = 'MusicApiError'
    this.provider = provider
    this.code = code
  }
}

export interface MusicApiSources {
  /** Open QQ Music. Pass a live client so login state stays with the host. */
  qqmusic?: QQMusicClient | QQMusicClientOptions
  /** Open NetEase Music with a source created in the host. */
  netease?: NeteaseMusicSource
}

export interface MusicApi {
  /** Providers this instance can call. */
  readonly providers: readonly ProviderId[]
  call<R extends MusicRequest>(provider: ProviderId, request: R): Promise<MusicResult<R>>
}

export function createMusicApi(sources: MusicApiSources = {}): MusicApi {
  const opened = new Map<ProviderId, MusicSource>()
  if (sources.qqmusic) {
    const client = sources.qqmusic instanceof QQMusicClient
      ? sources.qqmusic
      : new QQMusicClient(sources.qqmusic)
    opened.set('qqmusic', createQQMusicSource(client))
  }

  if (sources.netease)
    opened.set('netease', sources.netease)

  return {
    providers: [...opened.keys()],
    call(provider, request) {
      const source = opened.get(provider)
      if (!source) {
        throw new MusicApiError(provider, 'provider_closed', `provider "${provider}" is not open`)
      }
      return dispatch(source, request)
    },
  }
}

function dispatch<R extends MusicRequest>(source: MusicSource, request: R): Promise<MusicResult<R>> {
  return run(source, request) as Promise<MusicResult<R>>
}

function run(source: MusicSource, request: MusicRequest): Promise<MusicResultMap[keyof MusicResultMap]> {
  switch (request.action) {
    case 'search':
      return source.search(request)
    case 'suggest':
      return source.suggest(request.keyword)
    case 'song':
      return source.song(request.id)
    case 'lyric':
      return source.lyric(request.id)
    case 'playlist':
      return source.playlist(request.id, request)
    case 'artist':
      return source.artist(request.id)
    case 'artistSongs':
      return source.artistSongs(request.id, request)
    case 'artistAlbums':
      return source.artistAlbums(request.id, request)
    case 'album':
      return source.album(request.id)
    case 'albumSongs':
      return source.albumSongs(request.id, request)
    case 'highlight':
      return source.highlight(request.id)
    case 'qualities':
      return source.qualities(request.id)
    case 'play':
      return source.play(request.id, request.quality)
    case 'account':
      return source.account()
    case 'library':
      return source.library(request)
    default: {
      const unknown: never = request
      throw new MusicApiError(source.provider, 'unsupported', `unsupported action: ${(unknown as MusicRequest).action}`)
    }
  }
}

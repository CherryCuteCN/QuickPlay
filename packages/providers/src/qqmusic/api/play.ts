/**
 * Playable stream URLs via `vkey.GetVkeyServer.CgiGetVkey`.
 *
 * Standard quality works without login; higher qualities may require a
 * logged-in VIP account. URLs expire, so resolve them again before playing.
 */

import {cgi, type QQRequestContext} from '../http'
import {QUALITY_FILE_FORMAT, type QQMusicPlayInfo, type QQMusicPlayQuality} from '../types'
import {asArray, asNumber, asObject, asString, createGuid} from '../util'

export async function getPlayInfos(
  ctx: QQRequestContext,
  songmids: string[],
  quality: QQMusicPlayQuality = '128',
  /** Optional media_mid per songmid, used to build vkey filenames. */
  mediaMids?: Record<string, string>,
): Promise<QQMusicPlayInfo[]> {
  if (songmids.length === 0) return []
  const guid = createGuid()
  const uin = ctx.credential?.uin ?? '0'
  const format = QUALITY_FILE_FORMAT[quality]
  const filename = songmids.map((mid) => `${format.prefix}${mediaMids?.[mid] ?? mid}${format.ext}`)
  const data = asObject(
    await cgi(ctx, {
      module: 'vkey.GetVkeyServer',
      method: 'CgiGetVkey',
      param: {
        guid,
        songmid: songmids,
        songtype: songmids.map(() => 0),
        uin,
        loginflag: 1,
        platform: '20',
        filename,
      },
    }),
  )
  const sip = asArray(data.sip).map((entry) => asString(entry)).filter((entry): entry is string => entry !== null)
  const fallbackPrefix = sip[0] ?? 'http://ws.stream.qqmusic.qq.com/'
  const infos = new Map<string, QQMusicPlayInfo>()
  for (const entry of asArray(data.midurlinfo)) {
    const record = asObject(entry)
    const mid = asString(record.songmid)
    if (!mid) continue
    const purl = asString(record.purl)
    const sizeKey = sizeKeyForQuality(quality)
    infos.set(mid, {
      songmid: mid,
      url: purl ? (purl.startsWith('http') ? purl : `${fallbackPrefix}${purl}`) : null,
      quality,
      size: sizeKey ? asNumber(record[sizeKey]) : null,
    })
  }
  // Songs missing from the response get an explicit null entry.
  return songmids.map(
    (mid) => infos.get(mid) ?? {songmid: mid, url: null, quality, size: null},
  )
}

/** Resolve a single play URL (null when unavailable). */
export async function getPlayUrl(
  ctx: QQRequestContext,
  songmid: string,
  quality: QQMusicPlayQuality = '128',
): Promise<string | null> {
  const [info] = await getPlayInfos(ctx, [songmid], quality)
  return info.url
}

function sizeKeyForQuality(quality: QQMusicPlayQuality): string | null {
  switch (quality) {
    case 'm4a':
      return 'size_96aac'
    case '128':
      return 'size_128mp3'
    case '320':
      return 'size_320mp3'
    case 'flac':
      return 'size_flac'
    default:
      return null
  }
}

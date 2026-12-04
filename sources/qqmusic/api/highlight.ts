/**
 * The one place QQ's two hook-point sources are ranked.
 *
 * Both the client (for the desktop bridge) and the catalog source answer the
 * same question, and they must answer it identically: the platform's own
 * position when there is one, timed lyrics otherwise. Keeping the priority here
 * means the two entry points cannot drift apart.
 */

import { chorusFromLyrics, type HighlightPoint } from '../../../packages/providers/src/music/highlight'
import type { QQMusicLyric, QQMusicSong } from '../types'

/**
 * Picks the hook position the loaded payloads support.
 *
 * `song.hookAt` is QQ's own `try_begin` — where its preview players start, which
 * practically always opens on the chorus. It is preferred over the lyric guess
 * because the platform already made that call. Lyrics are the fallback for the
 * rare payload with no position, and null is the honest answer when neither has
 * anything to say.
 */
export function hookOf(
  song: QQMusicSong | null,
  lyric: QQMusicLyric | null,
): HighlightPoint | null {
  if (song?.hookAt !== null && song?.hookAt !== undefined)
    return { at: song.hookAt, source: 'platform' }
  if (lyric)
    return chorusFromLyrics(lyric.lines)
  return null
}

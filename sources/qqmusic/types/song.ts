import type { LyricLine, LyricSheet, LyricWord } from '../../../packages/providers/src/music/lyric'
import type { Membership } from '../../../packages/providers/src/music/membership'
import type { QQMusicPlayQuality } from './play'

export interface QQMusicSinger {
  mid: string
  id?: number
  name: string
}

export interface QQMusicAlbum {
  mid: string
  id?: number
  name: string
}

export interface QQMusicSong {
  /** Song mid, the stable identifier used by play/lyric endpoints. */
  mid: string
  /** Numeric song id, when available. */
  id?: number
  name: string
  singers: QQMusicSinger[]
  album: QQMusicAlbum | null
  /** Duration in seconds, when available. */
  interval: number | null
  /** Media mid used to build vkey filenames, when available. */
  mediaMid: string | null
  /** Plan required to play at all. `free` when anyone can stream it. */
  membership: Membership
  /**
   * Declared file size per tier, in bytes.
   *
   * `track_info.file` lists `size_96aac` / `size_128mp3` / `size_320mp3` /
   * `size_flac`. A tier the master lacks has no field or a zero, which is how a
   * quality menu knows the track simply has no lossless version — as opposed to
   * the account not being allowed to stream it.
   */
  sizes: Partial<Record<QQMusicPlayQuality, number | null>>
  /**
   * The moment QQ itself picked as the track's hook, in seconds.
   *
   * This is what the platform's own preview players start at: `try_begin` in
   * `track_info.file`, which practically always opens on the first line of the
   * chorus. Only the start is kept — `try_end` is where the preview *stops*,
   * which is a different question from where the chorus starts, and a marker
   * only needs the latter. Null when the payload carries no usable position,
   * which happens for catalogue entries with no interval.
   */
  hookAt: number | null
  /** Raw pay flags the membership gate was read from. */
  pay?: Record<string, unknown>
}

/** One word of a line, timed by the platform rather than inferred from the text. */
export type QQMusicLyricWord = LyricWord

/** One lyric line, timed from the platform's own sheet and paired with its translation. */
export type QQMusicLyricLine = LyricLine

/**
 * The lyric sheet for one song.
 *
 * The neutral sheet, not a QQ-specific one: the reader in `../lyric` already
 * answers in the shape every view draws, so wrapping it again here would mean
 * two structures that must stay in step.
 */
export type QQMusicLyric = LyricSheet

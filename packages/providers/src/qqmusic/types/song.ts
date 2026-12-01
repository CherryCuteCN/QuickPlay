import type { Membership } from '../../music/membership'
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
export interface QQMusicLyricWord {
  text: string
  /** Start time in seconds. */
  start: number
  /** End time in seconds. Equal to `start` when the platform gave no duration. */
  end: number
}

/** One lyric line, timed from the platform's own sheet and paired with its translation. */
export interface QQMusicLyricLine {
  /** Start time in seconds. */
  time: number
  text: string
  /** Translation that shares this timestamp. Null when the track has no line for it. */
  translation: string | null
  /**
   * End time in seconds, as the word-timed sheet declared it.
   *
   * Null on a line-timed sheet, which says nothing about when a line stops — the
   * view derives its length there, and must be able to tell "the platform said
   * nothing" apart from "the platform said zero".
   */
  end: number | null
  /**
   * Word-level timings, in order.
   *
   * Empty on a line-timed sheet. A non-empty list means the platform shipped the
   * performance itself, so nothing below has to estimate how the line is sung.
   */
  words: QQMusicLyricWord[]
}

export interface QQMusicLyric {
  /** Base64-encoded (utf-8) lyric body, exactly as returned upstream. */
  lyricBase64: string | null
  /** Translated lyric body (base64), when available. */
  translationBase64: string | null
  /** Original sheet text, timestamps included — LRC or QRC, whichever was served. */
  lyric: string | null
  /** Translation LRC text (Chinese for an English song, or the reverse), when upstream has one. */
  translation: string | null
  /**
   * Whether {@link lines} carries word-level timings.
   *
   * False means the platform only shipped line starts and the view has to plan
   * the rhythm from the text. Surfaced rather than inferred from the lines so a
   * debug view can say which sheet a track actually came from.
   */
  wordTimed: boolean
  /** Lines ordered by start time. A line with both languages keeps them on the same `time`. */
  lines: QQMusicLyricLine[]
}

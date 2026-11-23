import type { Membership } from '../../music/membership'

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
  /** Shared membership gate. `required` means a paid membership is needed to play. */
  membership: Membership
  /** Raw pay flags the membership gate was read from. */
  pay?: Record<string, unknown>
}

/** One lyric line, timed from the LRC timestamp and paired with its translation. */
export interface QQMusicLyricLine {
  /** Start time in seconds. LRC tags are centisecond-accurate (`[mm:ss.xx]`). */
  time: number
  text: string
  /** Translation that shares this timestamp. Null when the track has no line for it. */
  translation: string | null
}

export interface QQMusicLyric {
  /** Base64-encoded (utf-8) lyric body, exactly as returned upstream. */
  lyricBase64: string | null
  /** Translated lyric body (base64), when available. */
  translationBase64: string | null
  /** Original LRC text, timestamps included. */
  lyric: string | null
  /** Translation LRC text (Chinese for an English song, or the reverse), when upstream has one. */
  translation: string | null
  /** Lines ordered by start time. A line with both languages keeps them on the same `time`. */
  lines: QQMusicLyricLine[]
}

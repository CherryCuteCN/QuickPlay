export type QQMusicPlayQuality = 'm4a' | '128' | '320' | 'flac'

export interface QQMusicPlayInfo {
  songmid: string
  /** Absolute audio stream URL, null when the vkey request failed for the song. */
  url: string | null
  quality: QQMusicPlayQuality
  /** Declared file size in bytes, when available. */
  size: number | null
}

/** Filename prefix + extension per play quality (used by vkey.GetVkeyServer). */
export const QUALITY_FILE_FORMAT: Record<QQMusicPlayQuality, {prefix: string; ext: string}> = {
  m4a: {prefix: 'C400', ext: '.m4a'},
  '128': {prefix: 'M500', ext: '.mp3'},
  '320': {prefix: 'M800', ext: '.mp3'},
  flac: {prefix: 'F000', ext: '.flac'},
}

import { ipcRenderer } from 'electron'
import {
  QQMUSIC_CACHED_STATUS,
  QQMUSIC_CANCEL,
  QQMUSIC_HIGHLIGHT,
  QQMUSIC_LYRIC,
  QQMUSIC_PLAY,
  QQMUSIC_POLL,
  QQMUSIC_QUALITIES,
  QQMUSIC_REFRESH_STATUS,
  QQMUSIC_REVOKE,
  QQMUSIC_START,
  type QQMusicAuthStatus,
  type QQMusicHighlight,
  type QQMusicLyricSheet,
  type QQMusicPlayback,
  type QQMusicPollResult,
  type QQMusicQrImage,
  type QQMusicQualityMenu,
  type QualityRequest,
} from './contract.js'

export function installQQMusicPreload(): {
  /** The last answer from memory, no network call; null before the first. */
  cachedStatus: () => Promise<QQMusicAuthStatus | null>
  /** Asks upstream now; also refreshes the memory snapshot. */
  refreshStatus: () => Promise<QQMusicAuthStatus>
  start: () => Promise<QQMusicQrImage>
  poll: () => Promise<QQMusicPollResult>
  cancel: () => Promise<void>
  revoke: () => Promise<void>
  qualities: (songId: string) => Promise<QQMusicQualityMenu | null>
  highlight: (songId: string) => Promise<QQMusicHighlight | null>
  /** Timed lines for one song. Null when the lookup failed; empty lines when it has no words. */
  lyric: (songId: string) => Promise<QQMusicLyricSheet | null>
  play: (songId: string, quality?: QualityRequest) => Promise<QQMusicPlayback | null>
} {
  return {
    cachedStatus(): Promise<QQMusicAuthStatus | null> {
      return ipcRenderer.invoke(QQMUSIC_CACHED_STATUS)
    },
    refreshStatus(): Promise<QQMusicAuthStatus> {
      return ipcRenderer.invoke(QQMUSIC_REFRESH_STATUS)
    },
    start(): Promise<QQMusicQrImage> {
      return ipcRenderer.invoke(QQMUSIC_START)
    },
    poll(): Promise<QQMusicPollResult> {
      return ipcRenderer.invoke(QQMUSIC_POLL)
    },
    cancel(): Promise<void> {
      return ipcRenderer.invoke(QQMUSIC_CANCEL)
    },
    revoke(): Promise<void> {
      return ipcRenderer.invoke(QQMUSIC_REVOKE)
    },
    qualities(songId: string): Promise<QQMusicQualityMenu | null> {
      return ipcRenderer.invoke(QQMUSIC_QUALITIES, songId)
    },
    highlight(songId: string): Promise<QQMusicHighlight | null> {
      return ipcRenderer.invoke(QQMUSIC_HIGHLIGHT, songId)
    },
    lyric(songId: string): Promise<QQMusicLyricSheet | null> {
      return ipcRenderer.invoke(QQMUSIC_LYRIC, songId)
    },
    play(songId: string, quality: QualityRequest = 'auto'): Promise<QQMusicPlayback | null> {
      return ipcRenderer.invoke(QQMUSIC_PLAY, songId, quality)
    },
  }
}

import { ipcRenderer } from 'electron'
import {
  QQMUSIC_CANCEL,
  QQMUSIC_HIGHLIGHT,
  QQMUSIC_PLAY,
  QQMUSIC_POLL,
  QQMUSIC_QUALITIES,
  QQMUSIC_REVOKE,
  QQMUSIC_START,
  QQMUSIC_STATUS,
  type QQMusicAuthStatus,
  type QQMusicHighlight,
  type QQMusicPlayback,
  type QQMusicPollResult,
  type QQMusicQrImage,
  type QQMusicQualityMenu,
  type QualityRequest,
} from './contract.js'

export function installQQMusicPreload(): {
  status: () => Promise<QQMusicAuthStatus>
  start: () => Promise<QQMusicQrImage>
  poll: () => Promise<QQMusicPollResult>
  cancel: () => Promise<void>
  revoke: () => Promise<void>
  qualities: (songId: string) => Promise<QQMusicQualityMenu | null>
  highlight: (songId: string) => Promise<QQMusicHighlight | null>
  play: (songId: string, quality?: QualityRequest) => Promise<QQMusicPlayback | null>
} {
  return {
    status(): Promise<QQMusicAuthStatus> {
      return ipcRenderer.invoke(QQMUSIC_STATUS)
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
    play(songId: string, quality: QualityRequest = 'auto'): Promise<QQMusicPlayback | null> {
      return ipcRenderer.invoke(QQMUSIC_PLAY, songId, quality)
    },
  }
}

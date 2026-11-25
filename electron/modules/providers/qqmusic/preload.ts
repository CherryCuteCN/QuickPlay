import { ipcRenderer } from 'electron'
import {
  QQMUSIC_CANCEL,
  QQMUSIC_PLAY,
  QQMUSIC_POLL,
  QQMUSIC_QUALITIES,
  QQMUSIC_REVOKE,
  QQMUSIC_START,
  QQMUSIC_STATUS,
  type AudioQuality,
  type QQMusicAuthStatus,
  type QQMusicPlayback,
  type QQMusicPollResult,
  type QQMusicQrImage,
  type QQMusicQualityMenu,
} from './contract.js'

export function installQQMusicPreload(): {
  status: () => Promise<QQMusicAuthStatus>
  start: () => Promise<QQMusicQrImage>
  poll: () => Promise<QQMusicPollResult>
  cancel: () => Promise<void>
  revoke: () => Promise<void>
  qualities: (songId: string) => Promise<QQMusicQualityMenu | null>
  play: (songId: string, quality?: AudioQuality) => Promise<QQMusicPlayback | null>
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
    play(songId: string, quality: AudioQuality = 'standard'): Promise<QQMusicPlayback | null> {
      return ipcRenderer.invoke(QQMUSIC_PLAY, songId, quality)
    },
  }
}

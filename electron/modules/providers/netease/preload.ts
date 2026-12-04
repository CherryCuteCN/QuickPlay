import { ipcRenderer } from 'electron'
import type { HighlightPoint, Playback, QualityOffers, QualityRequest } from '@quickplay/providers'
import type { QQMusicAuthStatus, QQMusicQrImage } from '../qqmusic/contract.js'
import {
  NETEASE_CACHED_STATUS, NETEASE_CANCEL, NETEASE_HIGHLIGHT, NETEASE_PLAY, NETEASE_POLL,
  NETEASE_QUALITIES, NETEASE_REVOKE, NETEASE_START, NETEASE_STATUS, type NeteasePollResult,
} from './contract.js'

export function installNeteasePreload() {
  return {
    play: (id: string, quality: QualityRequest): Promise<Playback | null> => ipcRenderer.invoke(NETEASE_PLAY, id, quality),
    qualities: (id: string): Promise<QualityOffers | null> => ipcRenderer.invoke(NETEASE_QUALITIES, id),
    highlight: (id: string): Promise<HighlightPoint | null> => ipcRenderer.invoke(NETEASE_HIGHLIGHT, id),
    cachedStatus: (): Promise<QQMusicAuthStatus | null> => ipcRenderer.invoke(NETEASE_CACHED_STATUS),
    refreshStatus: (): Promise<QQMusicAuthStatus> => ipcRenderer.invoke(NETEASE_STATUS),
    start: (): Promise<QQMusicQrImage> => ipcRenderer.invoke(NETEASE_START),
    poll: (): Promise<NeteasePollResult> => ipcRenderer.invoke(NETEASE_POLL),
    cancel: (): Promise<void> => ipcRenderer.invoke(NETEASE_CANCEL),
    revoke: (): Promise<void> => ipcRenderer.invoke(NETEASE_REVOKE),
  }
}

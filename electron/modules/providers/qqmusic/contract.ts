// Shared by the main process and the sandboxed preload. No Electron or Node imports.

export const QQMUSIC_STATUS = 'quickplay:qqmusic:status'
export const QQMUSIC_START = 'quickplay:qqmusic:start'
export const QQMUSIC_POLL = 'quickplay:qqmusic:poll'
export const QQMUSIC_CANCEL = 'quickplay:qqmusic:cancel'
export const QQMUSIC_REVOKE = 'quickplay:qqmusic:revoke'

export interface QQMusicAuthStatus {
  signedIn: boolean
  nickname: string | null
}

export interface QQMusicQrImage {
  imageBase64: string
  mimeType: 'image/png'
}

export type QQMusicQrEvent = 'waiting' | 'scanned' | 'done' | 'expired' | 'refused'

export interface QQMusicPollResult {
  event: QQMusicQrEvent
  nickname: string | null
}

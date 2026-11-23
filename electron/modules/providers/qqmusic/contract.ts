// Shared by the main process and the sandboxed preload. No Electron or Node imports.

export const QQMUSIC_STATUS = 'quickplay:qqmusic:status'
export const QQMUSIC_START = 'quickplay:qqmusic:start'
export const QQMUSIC_POLL = 'quickplay:qqmusic:poll'
export const QQMUSIC_CANCEL = 'quickplay:qqmusic:cancel'
export const QQMUSIC_REVOKE = 'quickplay:qqmusic:revoke'
export const QQMUSIC_PLAY = 'quickplay:qqmusic:play'

/** Mirrors the provider-neutral quality ladder. */
export type QQMusicPlayQuality = 'low' | 'standard' | 'high' | 'lossless'

/**
 * A resolved, time-limited stream.
 *
 * The renderer never sees the credential, only this signed url, which is why
 * playback has to be re-resolved before every retry.
 */
export interface QQMusicPlayback {
  url: string
  quality: QQMusicPlayQuality
  /** Cover the OS media panel and the queue can show, null when unknown. */
  artwork: string | null
}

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

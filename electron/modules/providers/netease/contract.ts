import type { QQMusicQrEvent } from '../qqmusic/contract.js'

export interface NeteasePollResult {
  event: QQMusicQrEvent | 'verification'
  nickname: string | null
}

export const NETEASE_PLAY = 'quickplay:netease:play'
export const NETEASE_QUALITIES = 'quickplay:netease:qualities'
export const NETEASE_HIGHLIGHT = 'quickplay:netease:highlight'
export const NETEASE_CACHED_STATUS = 'quickplay:netease:cached-status'
export const NETEASE_STATUS = 'quickplay:netease:status'
export const NETEASE_START = 'quickplay:netease:start'
export const NETEASE_POLL = 'quickplay:netease:poll'
export const NETEASE_CANCEL = 'quickplay:netease:cancel'
export const NETEASE_REVOKE = 'quickplay:netease:revoke'

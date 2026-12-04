import { handleDesktopRequest } from '../../host/ipc.js'
import { registerLyricProvider } from '../lyric/registry.js'
import { isQualityRequest } from '../qqmusic/contract.js'
import {
  NETEASE_CACHED_STATUS, NETEASE_CANCEL, NETEASE_HIGHLIGHT, NETEASE_PLAY, NETEASE_POLL,
  NETEASE_QUALITIES, NETEASE_REVOKE, NETEASE_START, NETEASE_STATUS,
} from './contract.js'
import {
  cancelNeteaseLogin, neteaseCachedStatus, neteaseSource, neteaseStatus,
  pollNeteaseLogin, revokeNeteaseLogin, startNeteaseLogin,
} from './session.js'

function validId(id: unknown): id is string {
  return typeof id === 'string' && /^[1-9]\d{0,15}$/.test(id) && Number.isSafeInteger(Number(id))
}

let installed = false

export function installNeteaseMusic(): void {
  if (installed)
    return
  installed = true

  registerLyricProvider('netease', id => validId(id) ? neteaseSource.lyricSheet(id).catch(() => null) : Promise.resolve(null))
  handleDesktopRequest(NETEASE_CACHED_STATUS, neteaseCachedStatus)
  handleDesktopRequest(NETEASE_STATUS, neteaseStatus)
  handleDesktopRequest(NETEASE_START, startNeteaseLogin)
  handleDesktopRequest(NETEASE_POLL, pollNeteaseLogin)
  handleDesktopRequest(NETEASE_CANCEL, cancelNeteaseLogin)
  handleDesktopRequest(NETEASE_REVOKE, revokeNeteaseLogin)
  handleDesktopRequest(NETEASE_QUALITIES, (_event, id: unknown) => validId(id) ? neteaseSource.qualities(id) : null)
  handleDesktopRequest(NETEASE_PLAY, (_event, id: unknown, quality: unknown) => {
    if (!validId(id))
      return null
    return neteaseSource.play(id, isQualityRequest(quality) ? quality : 'auto')
  })
  handleDesktopRequest(NETEASE_HIGHLIGHT, async (_event, id: unknown) => {
    if (!validId(id))
      return null
    return (await neteaseSource.highlight(id)).highlight
  })
}

/**
 * QQ Music sign-in and playback for the settings window and the capsule.
 *
 * The renderer cannot call QQ itself: the page CSP only allows `connect-src
 * 'self'`, and the QR endpoints do not send CORS headers. This module owns
 * the QR session, the saved credential, and the playback resolution. The
 * renderer receives a QR image, a public status (signed in, nickname, plan),
 * a signed stream url, and a quality menu — never the session key.
 */

import { handleDesktopRequest } from '../../host/ipc.js'
import {
  isQualityRequest,
  QQMUSIC_CANCEL,
  QQMUSIC_CACHED_STATUS,
  QQMUSIC_HIGHLIGHT,
  QQMUSIC_PLAY,
  QQMUSIC_POLL,
  QQMUSIC_QUALITIES,
  QQMUSIC_REFRESH_STATUS,
  QQMUSIC_REVOKE,
  QQMUSIC_START,
} from './contract.js'
import { resolveHighlight, resolveLyric, resolvePlayback, resolveQualities } from './play.js'
import { registerLyricProvider } from '../lyric/registry.js'
import { cancelLogin, pollLogin, startLogin } from './session.js'
import { cachedStatus, clearSaved, publicStatus } from './store.js'

let installed = false

function revokeLogin(): void {
  cancelLogin()
  clearSaved()
}

export function installQQMusic(): void {
  if (installed)
    return
  installed = true

  // Lyrics go through the provider-neutral registry, so the overlay asks for a
  // sheet by provider id and this module only has to say how QQ answers one.
  registerLyricProvider('qqmusic', resolveLyric)

  // The last answer, without a network call. Lets the settings row paint before
  // the round trip finishes.
  handleDesktopRequest(QQMUSIC_CACHED_STATUS, () => cachedStatus())
  // Forces a trip upstream, for a timer tick or a listener asking for fresh data.
  handleDesktopRequest(QQMUSIC_REFRESH_STATUS, () => publicStatus())
  handleDesktopRequest(QQMUSIC_START, () => startLogin())
  handleDesktopRequest(QQMUSIC_POLL, () => pollLogin())
  handleDesktopRequest(QQMUSIC_CANCEL, () => {
    cancelLogin()
  })
  handleDesktopRequest(QQMUSIC_REVOKE, () => {
    revokeLogin()
  })
  handleDesktopRequest(QQMUSIC_QUALITIES, async (_event, rawId: unknown) => {
    if (typeof rawId !== 'string' || rawId.length === 0 || rawId.length > 128)
      return null
    return resolveQualities(rawId)
  })
  handleDesktopRequest(QQMUSIC_HIGHLIGHT, async (_event, rawId: unknown) => {
    if (typeof rawId !== 'string' || rawId.length === 0 || rawId.length > 128)
      return null
    return resolveHighlight(rawId)
  })
  handleDesktopRequest(QQMUSIC_PLAY, async (_event, rawId: unknown, rawQuality: unknown) => {
    if (typeof rawId !== 'string' || rawId.length === 0 || rawId.length > 128)
      return null
    // Unknown levels fall back to "follow the platform" instead of failing the
    // call: a stale setting from an older build must not stop playback.
    const quality = isQualityRequest(rawQuality) ? rawQuality : 'auto'
    return resolvePlayback(rawId, quality)
  })
}

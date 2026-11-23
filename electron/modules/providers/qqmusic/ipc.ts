/**
 * QQ Music sign-in for the settings window.
 *
 * The renderer cannot call QQ itself: the page CSP only allows `connect-src
 * 'self'`, and the QR endpoints do not send CORS headers. This module owns
 * the QR session and the saved credential. The renderer receives a QR image
 * and a public status (signed in, nickname) — never the session key.
 */

import { ipcMain } from 'electron'
import { QQMUSIC_CANCEL, QQMUSIC_PLAY, QQMUSIC_POLL, QQMUSIC_REVOKE, QQMUSIC_START, QQMUSIC_STATUS, type QQMusicPlayQuality } from './contract.js'
import { resolvePlayback } from './play.js'
import { cancelLogin, pollLogin, startLogin } from './session.js'
import { clearSaved, publicStatus } from './store.js'

let installed = false

function revokeLogin(): void {
  cancelLogin()
  clearSaved()
}

export function installQQMusic(): void {
  if (installed)
    return
  installed = true

  ipcMain.handle(QQMUSIC_STATUS, () => publicStatus())
  ipcMain.handle(QQMUSIC_START, () => startLogin())
  ipcMain.handle(QQMUSIC_POLL, () => pollLogin())
  ipcMain.handle(QQMUSIC_CANCEL, () => {
    cancelLogin()
  })
  ipcMain.handle(QQMUSIC_REVOKE, () => {
    revokeLogin()
  })
  ipcMain.handle(QQMUSIC_PLAY, async (_event, rawId: unknown, rawQuality: unknown) => {
    if (typeof rawId !== 'string' || rawId.length === 0 || rawId.length > 128)
      return null
    const quality = isPlayQuality(rawQuality) ? rawQuality : 'standard'
    return resolvePlayback(rawId, quality)
  })
}

function isPlayQuality(value: unknown): value is QQMusicPlayQuality {
  return value === 'low' || value === 'standard' || value === 'high' || value === 'lossless'
}

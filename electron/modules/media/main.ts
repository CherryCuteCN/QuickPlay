import { ipcMain, type WebContents } from 'electron'
import { MEDIA_COMMAND, MEDIA_SYNC, isMediaRepeat, isMediaStatus } from './contract.js'
import type { MediaCommandEvent, MediaState, MediaTrackState } from './contract.js'
import { destroyMpris, installMpris, listenMpris, syncMpris } from './mpris.js'

let installed = false
/** The renderer that most recently published playback; OS controls go there. */
let owner: WebContents | null = null

function artworkUrl(value: unknown): string | null {
  if (typeof value !== 'string')
    return null
  const trimmed = value.trim()
  if (!/^https:\/\//i.test(trimmed))
    return null
  return trimmed
}

function finite(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0
}

function text(value: unknown): string {
  return typeof value === 'string' ? value.slice(0, 512) : ''
}

function parseTrack(raw: unknown): MediaTrackState | null {
  if (!raw || typeof raw !== 'object')
    return null
  const record = raw as Record<string, unknown>
  const id = text(record.id)
  const title = text(record.title)
  if (!id || !title)
    return null
  return {
    id,
    title,
    artist: text(record.artist),
    album: text(record.album),
    artwork: artworkUrl(record.artwork),
    durationMs: Math.max(0, Math.round(finite(record.durationMs))),
  }
}

function parseState(raw: unknown): MediaState | null {
  if (!raw || typeof raw !== 'object')
    return null
  const record = raw as Record<string, unknown>
  if (!isMediaStatus(record.status) || !isMediaRepeat(record.repeat))
    return null
  return {
    status: record.status,
    positionMs: Math.max(0, Math.round(finite(record.positionMs))),
    volume: Math.min(Math.max(finite(record.volume), 0), 1),
    muted: record.muted === true,
    shuffle: record.shuffle === true,
    repeat: record.repeat,
    canNext: record.canNext === true,
    canPrevious: record.canPrevious === true,
    track: parseTrack(record.track),
  }
}

/**
 * OS media integration for hosts Chromium does not publish to.
 *
 * On macOS and Windows the renderer's `navigator.mediaSession` already reaches
 * Now Playing / SMTC, so there is nothing for the main process to do and the
 * renderer simply never calls this channel. Linux needs a real D-Bus service,
 * which only a Node process can own — that is what `mpris.ts` provides.
 */
export function installMedia(): void {
  if (installed)
    return
  installed = true

  installMpris()

  ipcMain.on(MEDIA_SYNC, (event, raw: unknown) => {
    const state = parseState(raw)
    if (!state)
      return
    owner = event.sender
    syncMpris(state)
  })

  listenMpris((command: MediaCommandEvent) => {
    if (!owner || owner.isDestroyed())
      return
    owner.send(MEDIA_COMMAND, command)
  })
}

export function disposeMedia(): void {
  owner = null
  destroyMpris()
}

import { onDesktopMessage } from '../host/ipc.js'
import { type WebContents } from 'electron'
import { MEDIA_COMMAND, MEDIA_SYNC, isMediaMode, isMediaRepeat, isMediaStatus } from './contract.js'
import type { MediaCommandEvent, MediaState, MediaTrackState } from './contract.js'
import { destroyMpris, installMpris, listenMpris, syncMpris } from './mpris.js'
import { EMPTY_TRANSPORT, sameTransport, transportFrom, type MediaTransport } from './transport.js'

export type { MediaTransport } from './transport.js'

let installed = false
/** The renderer that most recently published playback; OS controls go there. */
let owner: WebContents | null = null
let snapshot: MediaState | null = null

/**
 * The slice of playback the tray menu paints from.
 *
 * A playhead moving four times a second must not touch a native menu, so this
 * only moves when something the menu actually displays does.
 */
let transport: MediaTransport = EMPTY_TRANSPORT
const transportListeners = new Set<() => void>()

/**
 * Everything that wants the whole snapshot, not just the menu's slice.
 *
 * The tray only needs status/title/mode, but a "now playing" banner needs the
 * performer and the cover too. Rather than have every such consumer re-parse the
 * IPC payload, the already-validated snapshot is fanned out from here.
 */
const stateListeners = new Set<(state: MediaState) => void>()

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
  if (!isMediaStatus(record.status) || !isMediaRepeat(record.repeat) || !isMediaMode(record.mode))
    return null
  return {
    status: record.status,
    positionMs: Math.max(0, Math.round(finite(record.positionMs))),
    volume: Math.min(Math.max(finite(record.volume), 0), 1),
    muted: record.muted === true,
    mode: record.mode,
    shuffle: record.shuffle === true,
    repeat: record.repeat,
    canNext: record.canNext === true,
    canPrevious: record.canPrevious === true,
    track: parseTrack(record.track),
  }
}

/**
 * Playback integration owned by the main process.
 *
 * Two consumers share the one channel:
 *
 * - Linux, where Chromium cannot publish to MPRIS under a stable app identity,
 *   so `mpris.ts` runs a real D-Bus service instead.
 * - The tray menu, on every platform: its play / skip rows need the current
 *   status and a way to reach the renderer that owns the audio element.
 *
 * macOS and Windows additionally get `navigator.mediaSession` from the
 * renderer, which is what fills Now Playing and the SMTC flyout. The two paths
 * are independent — this one only carries what the tray needs.
 */
export function installMedia(): void {
  if (installed)
    return
  installed = true

  installMpris()

  onDesktopMessage(MEDIA_SYNC, (event, raw: unknown) => {
    const state = parseState(raw)
    if (!state)
      return
    owner = event.sender
    snapshot = state
    syncMpris(state)
    publishTransport(state)
    publishState(state)
  })

  listenMpris((command: MediaCommandEvent) => {
    sendMediaCommand(command)
  })
}

export function mediaSnapshot(): MediaState | null {
  return owner && !owner.isDestroyed() && owner.getOSProcessId() > 0 ? snapshot : null
}

/** Sends one control to the renderer that last reported playback. */
export function sendMediaCommand(command: MediaCommandEvent): boolean {
  if (!owner || owner.isDestroyed())
    return false
  owner.send(MEDIA_COMMAND, command)
  return true
}

/** The transport state the tray menu paints from, as of the last snapshot. */
export function mediaTransport(): MediaTransport {
  return transport
}

/** Calls `listener` whenever the transport slice changes. Returns an unsubscribe. */
export function onMediaTransport(listener: () => void): () => void {
  transportListeners.add(listener)
  return () => {
    transportListeners.delete(listener)
  }
}

/**
 * Records the menu-visible part of a snapshot.
 *
 * Only a visible change wakes the tray: the renderer republishes on every
 * `timeupdate`, and rebuilding a native menu four times a second would be pure
 * churn — and on macOS, a menu that flickers while it is open.
 */
function publishTransport(state: MediaState): void {
  const next = transportFrom(state)
  if (sameTransport(next, transport))
    return
  transport = next
  for (const listener of transportListeners) listener()
}

/**
 * Calls `listener` with every validated playback snapshot.
 *
 * Deliberately unfiltered: the transport listener above exists so the tray is
 * *not* woken four times a second, while a consumer that has to notice a track
 * change (a now-playing banner) needs each snapshot to decide that for itself.
 * It is one function call per publish, which is cheap next to the IPC that
 * carried it here.
 */
export function onMediaState(listener: (state: MediaState) => void): () => void {
  stateListeners.add(listener)
  return () => {
    stateListeners.delete(listener)
  }
}

function publishState(state: MediaState): void {
  for (const listener of stateListeners) listener(state)
}

export function disposeMedia(): void {
  owner = null
  snapshot = null
  transportListeners.clear()
  stateListeners.clear()
  destroyMpris()
}

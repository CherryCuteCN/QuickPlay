/**
 * Linux media integration (MPRIS).
 *
 * Chromium can publish `navigator.mediaSession` to MPRIS, but it registers under
 * a per-instance bus name, so desktop panels cannot give the app a stable
 * identity and two windows would fight for one name. On Linux the main process
 * therefore owns `org.mpris.MediaPlayer2.quickplay` itself (Chromium's own
 * bridge is turned off in `main.ts`) and forwards every control back to the
 * renderer that owns the audio element.
 *
 * The library is imported lazily: it talks to D-Bus on construction, and a
 * machine without a session bus must simply end up with no media integration
 * instead of a failed launch.
 */

import type { MediaCommandEvent, MediaState, MediaTrackState } from './contract.js'

const SERVICE_NAME = 'quickplay'
const IDENTITY = 'QuickPlay'
const DESKTOP_ENTRY = 'app.quickplay.desktop'
const SUPPORTED_MIME_TYPES = ['audio/mpeg', 'audio/mp4', 'audio/flac', 'audio/aac']

/** Position jumps smaller than this are buffering noise, not a seek. */
const SEEK_SIGNAL_THRESHOLD_MS = 2000

export interface MprisBridge {
  /** Applies a renderer snapshot. */
  sync(state: MediaState): void
  /** Routes OS controls to the given sink (the renderer that published state). */
  listen(sink: (event: MediaCommandEvent) => void): void
  destroy(): void
}

let bridge: MprisBridge | null = null
let loading = false

/** Starts the MPRIS service on Linux. Safe to call once during startup. */
export function installMpris(): void {
  if (process.platform !== 'linux' || bridge || loading)
    return
  loading = true
  void createBridge()
    .then((created) => {
      bridge = created
    })
    .catch(() => {
      // No session bus (headless, or a sandboxed package without the socket):
      // stay silent rather than failing the launch.
      bridge = null
    })
    .finally(() => {
      loading = false
    })
}

export function syncMpris(state: MediaState): void {
  bridge?.sync(state)
}

export function listenMpris(sink: (event: MediaCommandEvent) => void): void {
  bridge?.listen(sink)
}

export function destroyMpris(): void {
  bridge?.destroy()
  bridge = null
}

async function createBridge(): Promise<MprisBridge> {
  const { default: Player } = await import('@jellybrick/mpris-service')
  const player = new Player({
    name: SERVICE_NAME,
    identity: IDENTITY,
    desktopEntry: DESKTOP_ENTRY,
    supportedUriSchemes: ['https'],
    supportedMimeTypes: SUPPORTED_MIME_TYPES,
    supportedInterfaces: ['player'],
  })

  // Position is a read-only MPRIS property: clients fetch it through `Get`, and
  // this override is the only way to answer.
  let positionMs = 0
  player.getPosition = () => Math.round(positionMs * 1000)

  let sink: ((event: MediaCommandEvent) => void) | null = null
  const forward = (event: MediaCommandEvent) => {
    sink?.(event)
  }

  player.on('play', () => forward({ command: 'play' }))
  player.on('pause', () => forward({ command: 'pause' }))
  player.on('playpause', () => forward({ command: 'toggle' }))
  player.on('stop', () => forward({ command: 'stop' }))
  player.on('next', () => forward({ command: 'next' }))
  player.on('previous', () => forward({ command: 'previous' }))
  // A panel's volume slider is the same gain the capsule shows. MPRIS expresses
  // mute as volume 0, but the app keeps them separate, so this only ever moves
  // the level: a listener who mutes in QuickPlay must not have that silently
  // turned into "volume 0" the next time a panel writes 1.0.
  player.on('volume', (value: unknown) => {
    if (typeof value !== 'number' || !Number.isFinite(value))
      return
    forward({ command: 'volume', volume: Math.min(Math.max(value, 0), 1) })
  })
  // `Seek` carries a relative offset in microseconds, per the spec.
  player.on('seek', (offsetMicros) => {
    forward({ command: 'seek', positionMs: Math.max(0, positionMs + offsetMicros / 1000) })
  })
  player.on('position', (position) => {
    const value = (position as { position?: number } | null)?.position
    if (typeof value === 'number')
      forward({ command: 'seek', positionMs: Math.max(0, value / 1000) })
  })
  // The quit button on a media widget means "close the player", not "quit the
  // app": a tray-resident app stops the track and keeps running.
  player.on('quit', () => forward({ command: 'stop' }))

  let lastSignalledMs = 0
  let hasTrack = false

  player.playbackStatus = Player.PLAYBACK_STATUS_STOPPED
  player.canControl = true
  player.canPlay = true
  player.canPause = true
  player.canSeek = true
  player.canGoNext = false
  player.canGoPrevious = false

  function applyTrack(track: MediaTrackState | null): void {
    if (!track) {
      hasTrack = false
      player.metadata = {}
      return
    }
    hasTrack = true
    player.metadata = {
      'mpris:trackid': player.objectPath(`track/${encodeURIComponent(track.id)}`),
      'mpris:length': Math.max(0, Math.round(track.durationMs * 1000)),
      ...(track.artwork ? { 'mpris:artUrl': track.artwork } : {}),
      'xesam:title': track.title,
      ...(track.artist ? { 'xesam:artist': [track.artist] } : {}),
      ...(track.album ? { 'xesam:album': track.album } : {}),
    }
  }

  return {
    sync(state) {
      positionMs = Math.max(0, state.positionMs)
      applyTrack(state.track)
      player.playbackStatus = state.status === 'playing'
        ? Player.PLAYBACK_STATUS_PLAYING
        : state.status === 'paused'
          ? Player.PLAYBACK_STATUS_PAUSED
          : Player.PLAYBACK_STATUS_STOPPED
      player.canGoNext = state.canNext
      player.canGoPrevious = state.canPrevious
      player.shuffle = state.shuffle
      player.loopStatus = state.repeat === 'one'
        ? Player.LOOP_STATUS_TRACK
        : state.repeat === 'all'
          ? Player.LOOP_STATUS_PLAYLIST
          : Player.LOOP_STATUS_NONE
      player.volume = state.muted ? 0 : state.volume
      // Panels follow position through the `Seeked` signal instead of polling
      // the property, so emit one whenever the position really jumped. A
      // timeupdate four times a second must not flood the bus.
      if (hasTrack && Math.abs(positionMs - lastSignalledMs) > SEEK_SIGNAL_THRESHOLD_MS) {
        lastSignalledMs = positionMs
        player.seeked(Math.round(positionMs * 1000))
      }
    },
    listen(next) {
      sink = next
    },
    destroy() {
      sink = null
      // The library has no teardown call; dropping the reference releases the
      // service name once the bus connection is garbage collected.
    },
  }
}

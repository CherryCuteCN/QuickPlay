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

import type { MediaCommandEvent, MediaMode, MediaState, MediaTrackState } from './contract.js'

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
let pendingState: MediaState | null = null
let commandSink: ((event: MediaCommandEvent) => void) | null = null

/** Starts the MPRIS service on Linux. Safe to call once during startup. */
export function installMpris(): void {
  if (process.platform !== 'linux' || bridge || loading)
    return
  loading = true
  void createBridge()
    .then((created) => {
      bridge = created
      if (commandSink)
        created.listen(commandSink)
      if (pendingState)
        created.sync(pendingState)
    })
    .catch(() => {
      // No session bus (headless, or a sandboxed package without the socket):
      // stay silent rather than failing the launch.
      bridge = null
    })
    .finally(() => {
      loading = false
      pendingState = null
    })
}

export function syncMpris(state: MediaState): void {
  if (loading && !bridge)
    pendingState = state
  bridge?.sync(state)
}

export function listenMpris(sink: (event: MediaCommandEvent) => void): void {
  if (process.platform !== 'linux')
    return
  commandSink = sink
  bridge?.listen(sink)
}

export function destroyMpris(): void {
  pendingState = null
  commandSink = null
  bridge?.destroy()
  bridge = null
}

/**
 * The mode a panel's loop pick means.
 *
 * MPRIS has no shuffle-aware loop value, so `Playlist` is read as queue looping
 * rather than as shuffle: a panel that wants random sets its own `Shuffle`
 * property, which is the one channel that unambiguously says so.
 */
function modeFromLoop(status: unknown): MediaMode {
  if (status === 'Track')
    return 'one'
  if (status === 'Playlist')
    return 'all'
  return 'order'
}

/**
 * The mode that results from a panel turning shuffle on or off.
 *
 * Turning it off must land on whatever loop the mode had, not on plain
 * playback: a listener on single-loop who flips shuffle off asked for "not
 * random", not "no loop". `current` is the mode this side last published —
 * the library's own `loopStatus` getter only reflects what a client wrote, so
 * it cannot be used as that record.
 */
function modeFromShuffle(enabled: boolean, current: MediaMode): MediaMode {
  if (enabled)
    return 'shuffle'
  if (current === 'one')
    return 'one'
  return current === 'all' ? 'all' : 'order'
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
  // The library can report missing or disconnected session buses after construction.
  player.on('error', () => {})

  // Position is a read-only MPRIS property: clients fetch it through `Get`, and
  // this override is the only way to answer.
  let positionMs = 0
  player.getPosition = () => Math.round(positionMs * 1000)

  let sink: ((event: MediaCommandEvent) => void) | null = null
  /**
   * Set while this side is writing its own properties.
   *
   * `player.shuffle = …` re-emits the same `'shuffle'` event a panel's write does,
   * so without this every sync would bounce back as a `setMode` command. That is
   * not merely redundant: shuffle is projected onto the loop status as `all`, so
   * the echo would land as "loop the queue" and quietly drop the shuffle the
   * listener chose.
   */
  let writing = false
  /** The mode this side last published, so a panel's shuffle-off can restore it. */
  let published: MediaMode = 'order'
  const forward = (event: MediaCommandEvent) => {
    if (writing)
      return
    sink?.(event)
  }

  player.on('play', () => forward({ command: 'play' }))
  player.on('pause', () => forward({ command: 'pause' }))
  player.on('playpause', () => forward({ command: 'toggle' }))
  player.on('stop', () => forward({ command: 'stop' }))
  player.on('next', () => forward({ command: 'next' }))
  player.on('previous', () => forward({ command: 'previous' }))
  // MPRIS exposes loop and shuffle as two writable properties, while the app
  // holds one four-state mode. Both writes are mapped back onto that single
  // value rather than kept as flags, so a panel can never put playback into a
  // combination the capsule has no glyph for.
  player.on('loopStatus', (status: unknown) => {
    const next = modeFromLoop(status)
    // Under shuffle the published loop status is `Playlist`, so a panel echoing
    // that value back means "unchanged", not "switch to queue looping".
    forward({ command: 'setMode', mode: published === 'shuffle' && next === 'all' ? 'shuffle' : next })
  })
  player.on('shuffle', (enabled: unknown) => forward({ command: 'setMode', mode: modeFromShuffle(enabled === true, published) }))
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

  let lastTrack: MediaTrackState | null = null
  let lastSample: { at: number, playing: boolean } | null = null

  player.playbackStatus = Player.PLAYBACK_STATUS_STOPPED
  player.canControl = true
  player.canPlay = true
  player.canPause = true
  player.canSeek = true
  player.canGoNext = false
  player.canGoPrevious = false

  function applyTrack(track: MediaTrackState | null): void {
    if (track?.id === lastTrack?.id
      && track?.title === lastTrack?.title
      && track?.artist === lastTrack?.artist
      && track?.album === lastTrack?.album
      && track?.artwork === lastTrack?.artwork
      && track?.durationMs === lastTrack?.durationMs)
      return
    lastTrack = track
    if (!track) {
      player.metadata = {}
      return
    }
    player.metadata = {
      'mpris:trackid': player.objectPath(`track/${Buffer.from(track.id, 'utf16le').toString('hex')}`),
      'mpris:length': Math.max(0, Math.round(track.durationMs * 1000)),
      ...(track.artwork ? { 'mpris:artUrl': track.artwork } : {}),
      'xesam:title': track.title,
      ...(track.artist ? { 'xesam:artist': [track.artist] } : {}),
      ...(track.album ? { 'xesam:album': track.album } : {}),
    }
  }

  return {
    sync(state) {
      const at = performance.now()
      const playing = state.status === 'playing'
      const elapsedMs = lastSample?.playing && playing ? at - lastSample.at : 0
      const sameTrack = state.track !== null && state.track.id === lastTrack?.id
      const previousPosition = positionMs
      positionMs = Math.max(0, state.positionMs)
      lastSample = { at, playing }
      published = state.mode
      applyTrack(state.track)
      player.playbackStatus = state.status === 'playing'
        ? Player.PLAYBACK_STATUS_PLAYING
        : state.status === 'paused'
          ? Player.PLAYBACK_STATUS_PAUSED
          : Player.PLAYBACK_STATUS_STOPPED
      player.canGoNext = state.canNext
      player.canGoPrevious = state.canPrevious
      // Both properties are projections of the one mode, so a panel that only
      // knows loop status still sees "shuffle keeps playing".
      writing = true
      try {
        player.shuffle = state.shuffle
        player.loopStatus = state.repeat === 'one'
          ? Player.LOOP_STATUS_TRACK
          : state.repeat === 'all'
            ? Player.LOOP_STATUS_PLAYLIST
            : Player.LOOP_STATUS_NONE
        // MPRIS expresses mute as volume 0; the app keeps them separate, so
        // only the level travels. The guard covers this too: a panel writing
        // its slider is a command, our own write is not.
        player.volume = state.muted ? 0 : state.volume
      }
      finally {
        writing = false
      }
      // Panels follow position through the `Seeked` signal instead of polling
      // the property, so emit one whenever the position really jumped. A
      // timeupdate four times a second must not flood the bus.
      if (sameTrack && Math.abs(positionMs - previousPosition - elapsedMs) > SEEK_SIGNAL_THRESHOLD_MS)
        player.seeked(Math.round(positionMs * 1000))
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

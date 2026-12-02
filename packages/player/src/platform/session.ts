/**
 * System media session bridge.
 *
 * Every desktop host already has a place where "what is playing" belongs: the
 * macOS Now Playing panel, the Windows SMTC flyout, the MPRIS widgets on Linux
 * desktops. Chromium maps `navigator.mediaSession` onto the first two, so the
 * renderer only has to publish metadata and handle the controls it gets back.
 *
 * Linux is different: Chromium's own MPRIS name is per-instance and cannot be
 * given an app identity, so the Electron main process publishes a real
 * `org.mpris.MediaPlayer2.quickplay` service instead. That bridge arrives here
 * as `SystemMediaBridge`, which keeps this package free of Electron imports —
 * anything with that shape (including a test stub) drives the same path.
 *
 * None of the DOM types below are assumed to exist in the TypeScript lib: the
 * session API is still flagged as limited availability, and the shapes used are
 * narrower than the platform's anyway.
 */

import type { PlayMode } from '../model/mode'

export type MediaSessionCommand =
  | 'play'
  | 'pause'
  | 'toggle'
  | 'next'
  | 'previous'
  | 'stop'
  /** `positionMs` carries the requested absolute position. */
  | 'seek'
  /** `volume` carries the level the OS panel asked for, 0..1. */
  | 'volume'
  /** Step the play mode around its cycle. */
  | 'cycleMode'
  /** `mode` carries the mode the OS panel picked outright. */
  | 'setMode'

export interface SystemMediaCommandEvent {
  command: MediaSessionCommand
  positionMs?: number
  volume?: number
  /** Present for `setMode`. */
  mode?: PlayMode
}

/** The shape of the preload bridge an Electron renderer passes in. */
export interface SystemMediaBridge {
  /** Publishes playback state to the OS. Cheap: call it on every snapshot. */
  sync(state: SystemMediaState): void
  /** Subscribes to controls coming from the OS. Returns an unsubscribe function. */
  onCommand(listener: (event: SystemMediaCommandEvent) => void): () => void
}

export type SystemMediaStatus = 'playing' | 'paused' | 'stopped'

export interface SystemMediaTrack {
  id: string
  title: string
  artist: string
  album: string
  /** Absolute https url, null when the provider has no cover. */
  artwork: string | null
  /** 0 when unknown. */
  durationMs: number
}

export interface SystemMediaState {
  status: SystemMediaStatus
  /** Position in milliseconds. */
  positionMs: number
  /** 0..1. */
  volume: number
  muted: boolean
  /** The one play mode; `shuffle` and `repeat` below are its projections. */
  mode: PlayMode
  /** Whether the queue is walking a shuffled order. */
  shuffle: boolean
  repeat: 'off' | 'all' | 'one'
  canNext: boolean
  canPrevious: boolean
  track: SystemMediaTrack | null
}

export interface MediaSessionHandlers {
  play(): void
  pause(): void
  next(): void
  previous(): void
  seek(positionMs: number): void
  stop(): void
  /** The OS panel moved its volume slider. */
  volume?(level: number): void
  /** The OS panel asked for the next play mode in the cycle. */
  cycleMode?(): void
  /** The OS panel picked a play mode outright. */
  setMode?(mode: PlayMode): void
}

export interface MediaSessionOptions {
  handlers: MediaSessionHandlers
  /** OS bridge for hosts Chromium does not cover (Linux). */
  system?: SystemMediaBridge
}

export interface MediaSession {
  /** Mirrors a playback snapshot to the OS. */
  sync(state: SystemMediaState): void
  destroy(): void
}

/** The narrow slice of `navigator.mediaSession` this bridge touches. */
interface MediaSessionLike {
  metadata: unknown
  playbackState: 'none' | 'paused' | 'playing'
  setActionHandler(action: string, handler: ((details: { seekTime?: number }) => void) | null): void
  setPositionState(state?: { duration: number, position: number, playbackRate: number }): void
}

interface MediaMetadataLike {
  new (init: { title?: string, artist?: string, album?: string, artwork?: { src: string }[] }): unknown
}

function mediaSessionApi(): MediaSessionLike | null {
  if (typeof navigator === 'undefined')
    return null
  const session = (navigator as { mediaSession?: MediaSessionLike }).mediaSession
  return session ?? null
}

function metadataApi(): MediaMetadataLike | null {
  if (typeof MediaMetadata === 'undefined')
    return null
  return MediaMetadata as unknown as MediaMetadataLike
}

function bindAction(
  session: MediaSessionLike,
  action: string,
  handlers: MediaSessionHandlers,
  currentStatus: () => SystemMediaStatus,
): () => void {
  const handler = (details: { seekTime?: number }) => {
    switch (action) {
      case 'play':
        handlers.play()
        break
      case 'pause':
        handlers.pause()
        break
      case 'stop':
        handlers.stop()
        break
      case 'nexttrack':
        handlers.next()
        break
      case 'previoustrack':
        handlers.previous()
        break
      case 'seekto':
        if (typeof details.seekTime === 'number')
          handlers.seek(details.seekTime * 1000)
        break
      default:
        break
    }
  }
  try {
    session.setActionHandler(action, handler)
  }
  catch {
    // Unsupported actions throw on some hosts; the button simply stays absent.
    void currentStatus
    return () => {}
  }
  return () => {
    try {
      session.setActionHandler(action, null)
    }
    catch {
      // Losing an action handler on teardown is harmless.
    }
  }
}

const MEDIA_SESSION_ACTIONS = ['play', 'pause', 'stop', 'previoustrack', 'nexttrack', 'seekto'] as const

/**
 * Builds the bridge that keeps the OS in sync with the engine.
 *
 * Both halves are optional and independent: a browser tab gets only the
 * MediaSession half, a Linux desktop additionally gets MPRIS through `system`,
 * and a test gets neither while still exercising the call sites.
 */
export function createMediaSession(options: MediaSessionOptions): MediaSession {
  const session = mediaSessionApi()
  const Metadata = metadataApi()
  const { handlers, system } = options
  let lastMetadataKey = ''
  let lastStatus: SystemMediaStatus | null = null
  let lastPosition: { ms: number, duration: number } | null = null

  const detach: Array<() => void> = []
  const currentStatus = (): SystemMediaStatus => lastStatus ?? 'stopped'

  if (session) {
    for (const action of MEDIA_SESSION_ACTIONS)
      detach.push(bindAction(session, action, handlers, currentStatus))
  }

  if (system) {
    detach.push(system.onCommand((event) => {
      switch (event.command) {
        case 'play':
          handlers.play()
          break
        case 'pause':
          handlers.pause()
          break
        case 'toggle':
          // The OS sends one "flip it" button; the engine knows which way.
          if (lastStatus === 'playing')
            handlers.pause()
          else
            handlers.play()
          break
        case 'next':
          handlers.next()
          break
        case 'previous':
          handlers.previous()
          break
        case 'seek':
          if (typeof event.positionMs === 'number')
            handlers.seek(event.positionMs)
          break
        case 'volume':
          if (typeof event.volume === 'number')
            handlers.volume?.(event.volume)
          break
        case 'cycleMode':
          handlers.cycleMode?.()
          break
        case 'setMode':
          if (event.mode)
            handlers.setMode?.(event.mode)
          break
        case 'stop':
          handlers.stop()
          break
      }
    }))
  }

  function sync(state: SystemMediaState) {
    if (session) {
      applyMetadata(state)
      applyPlaybackState(state.status)
      applyPositionState(state)
    }
    try {
      system?.sync(state)
    }
    catch {
      // A dead OS bridge must never break playback.
    }
    lastStatus = state.status
  }

  function applyMetadata(state: SystemMediaState) {
    if (!session)
      return
    const track = state.track
    // Rebuilding MediaMetadata makes the OS refetch artwork, so only do it
    // when the track actually changed.
    const key = track ? `${track.id}|${track.title}|${track.artwork ?? ''}` : ''
    if (key === lastMetadataKey)
      return
    lastMetadataKey = key
    if (!track || !Metadata) {
      session.metadata = null
      return
    }
    session.metadata = new Metadata({
      title: track.title,
      artist: track.artist,
      album: track.album,
      artwork: track.artwork ? [{ src: track.artwork }] : [],
    })
  }

  function applyPlaybackState(status: SystemMediaStatus) {
    if (!session || status === lastStatus)
      return
    session.playbackState = status === 'stopped' ? 'none' : status
  }

  function applyPositionState(state: SystemMediaState) {
    if (!session || state.status === 'stopped')
      return
    const durationSeconds = state.track ? state.track.durationMs / 1000 : 0
    // setPositionState throws on any out-of-range value, and a null duration
    // (a stream, or a provider that reported nothing) breaks it as well.
    if (!(durationSeconds > 0))
      return
    const positionSeconds = Math.min(Math.max(state.positionMs / 1000, 0), durationSeconds)
    if (
      lastPosition
      && Math.abs(lastPosition.ms - state.positionMs) < 250
      && lastPosition.duration === durationSeconds
    ) {
      return
    }
    try {
      session.setPositionState({ duration: durationSeconds, position: positionSeconds, playbackRate: 1 })
      lastPosition = { ms: state.positionMs, duration: durationSeconds }
    }
    catch {
      // Frames mid-seek can land outside the duration for one tick.
    }
  }

  return {
    sync,
    destroy() {
      for (const off of detach) off()
      detach.length = 0
      if (!session)
        return
      session.metadata = null
      session.playbackState = 'none'
    },
  }
}

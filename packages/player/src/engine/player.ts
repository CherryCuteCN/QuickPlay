/**
 * Playback engine.
 *
 * Owns the audio element, the queue, and one immutable snapshot that subscribers
 * read. No framework imports: the renderer passes in the audio element factory
 * (usually `() => new Audio()`), so the same code runs in tests with a stub.
 */

import type { AudioQuality, QualityOffer, QualityRequest, QualityShortfall } from '@quickplay/providers/quality'
import {
  audioQualities,
  compareAudioQuality,
  cycleAudioQuality,
  qualityShortfall,
} from '@quickplay/providers/quality'
import {
  createQualityPreference,
  selectableQualities,
  type QualityOutcome,
  type QualityPreference,
} from '../model/quality'
import {
  createModePreference,
  type ModePreference,
  type PlayMode,
} from '../model/mode'
import type { BufferedRange, PlayerListener, PlayerSnapshot, PlayerStatus, PlayerTrack } from '../model/state'
import { loopStatusOf, loops } from '../model/mode'
import { bufferedAhead, readBuffered, sameBuffered } from '../model/buffered'
import {
  createVolumePreference,
  type VolumePreference,
  type VolumeState,
} from '../model/volume'
import type { AudioElementLike } from '../platform/audio'
import { HAVE_FUTURE_DATA } from '../platform/audio'
import {
  createMediaSession,
  type MediaSession,
  type SystemMediaBridge,
  type SystemMediaStatus,
} from '../platform/session'
import { createQueue, type PlayerQueue, type QueueOptions } from './queue'
import { createPrefetcher, type Prefetcher } from './prefetch'
import { openStream, type StreamHandle } from './stream'

/** A resolved stream plus what the provider actually served. */
export interface ResolvedStream {
  url: string
  /** The rung the request resolved to; `auto` is resolved by the host. */
  target?: AudioQuality
  /** Level actually delivered. Defaults to the requested level. */
  delivered?: AudioQuality
  /** Why the stream landed below `target`, null when nothing was lost. */
  shortfall?: QualityShortfall | null
  /** Platform tier id of the delivered stream (e.g. `hires`), when known. */
  deliveredTierId?: string | null
  bitrateKbps?: number | null
  format?: string | null
  /** Levels reachable for this track, best first. */
  available?: AudioQuality[]
  /**
   * The platform's full tier menu for this track, best first.
   *
   * Carries the platform's own tier names and the plan each one needs, so the
   * capsule can label the current stream and a picker can show locked rows with
   * their plan instead of hiding them.
   */
  tiers?: QualityOffer[]
}

/**
 * Resolves a stream for a track at a level.
 *
 * Lives in the host because the credential does: the renderer only ever holds a
 * signed url. Called on every start, every retry, and every quality change.
 */
export type StreamResolver = (track: PlayerTrack, quality: QualityRequest) => Promise<ResolvedStream | null>

export interface PlayerOptions extends Omit<QueueOptions, 'mode'> {
  /** Builds the audio element. Defaults to `new Audio()` when a DOM exists. */
  createAudio?: () => AudioElementLike
  /**
   * The listener's own playback level. Pass a shared `VolumePreference` to keep
   * one level across surfaces (settings, capsule, OS panel), or a bare level to
   * start from.
   *
   * This is a gain on our stream, independent of the machine's output volume:
   * the system mixer can be changed at any time without moving this, and it in
   * turn never touches the system mixer.
   */
  volume?: VolumePreference | Partial<VolumeState> | number
  /** Called when a track finishes and the queue has no next track. */
  onEnded?: (track: PlayerTrack) => void
  /**
   * Re-resolves a track's media url at the selected level. Provider urls are
   * signed and expire, so a long pause or a network drop needs a fresh one.
   */
  resolve?: StreamResolver
  /**
   * The listener's chosen level. Pass a shared `QualityPreference` to keep one
   * setting across surfaces, or a bare level to start from.
   */
  quality?: QualityPreference | QualityRequest
  /**
   * How playback continues when a track ends. Pass a shared `ModePreference`
   * to keep one choice across surfaces, or a bare mode to start from.
   *
   * Any mode other than `order` also seeds the queue, so the first track
   * already follows the choice instead of waiting for the next `setMode`.
   */
  mode?: ModePreference | PlayMode
  /**
   * OS media integration for hosts Chromium does not publish to (Linux MPRIS).
   * The renderer passes `window.quickplay.media`; omit it on other platforms.
   */
  systemMedia?: SystemMediaBridge
  /**
   * Warm the next queue entry while the current one plays. On by default.
   *
   * Costs one background download of the following track and saves the
   * resolve-plus-first-byte gap on auto-advance, which is the one moment a
   * player feels its own plumbing.
   */
  prefetch?: boolean
  /**
   * How long a stalled stream may sit waiting before the engine re-signs it.
   *
   * A stream that already started and then ran dry is usually an expired or
   * throttled url; waiting forever leaves the pill on "buffering" with no way
   * out. Milliseconds, `0` disables the watchdog.
   */
  stallTimeoutMs?: number
}

export interface Player {
  readonly queue: PlayerQueue
  /** Current snapshot. Never mutated in place. */
  getSnapshot(): PlayerSnapshot
  /** Subscribes to snapshot changes. Returns an unsubscribe function. */
  subscribe(listener: PlayerListener): () => void
  /** Loads and plays a single track, replacing the queue. */
  play(track: PlayerTrack): Promise<void>
  /** Plays the current queue entry, or the given index. */
  playIndex(index?: number): Promise<void>
  pause(): void
  /** Resumes a paused track. */
  resume(): Promise<void>
  toggle(): Promise<void>
  /** Moves to the next queue entry, stopping at the end unless the mode loops. */
  next(): Promise<void>
  previous(): Promise<void>
  /** Jumps to a position in seconds, clamped to the known duration. */
  seek(position: number): void
  /**
   * Ranges of the current track already downloaded, in seconds.
   *
   * Mirrors `getSnapshot().buffered`; provided as a call for surfaces that want
   * the value once (a bar measuring itself) without subscribing.
   */
  getBuffered(): readonly BufferedRange[]
  /** Sets the stream gain, 0..1. Persists and notifies other surfaces. */
  setVolume(volume: number): void
  setMuted(muted: boolean): void
  /** Flips mute without losing the level. */
  toggleMuted(): void
  /** Moves the level by `step` (default {@link VOLUME_STEP}), clamped to 0..1. */
  nudgeVolume(step?: number): void
  /** The level preference object shared with the settings surface. */
  readonly volume: VolumePreference
  /**
   * Sets how playback continues when a track ends.
   *
   * One value rather than two switches, so every surface — the capsule button,
   * the OS panel, the settings row — reads the same four-state answer.
   */
  setMode(mode: PlayMode): void
  /**
   * Steps the play mode around its cycle and returns where it landed.
   *
   * This is what the capsule's one-button control drives: order → all → one →
   * shuffle → order, so the glyph can walk the modes without a menu.
   */
  cycleMode(step?: number): PlayMode
  /** The mode preference object shared with any other surface. */
  readonly mode: ModePreference
  /** The listener's selected level, and what the current stream actually is. */
  getQuality(): QualityOutcome | null
  /** The level preference object shared with the settings surface. */
  readonly quality: QualityPreference
  /**
   * Changes the level for **the track that is playing now**.
   *
   * Deliberately not a preference write: picking "SQ 无损" in a song's own tier
   * sheet is a statement about that song, and globalising it made every other
   * track that has no such master report a permanent downgrade. The settings
   * page changes the shared preference instead, which every track without an
   * override follows.
   *
   * Pass `auto` to hand the track back to the platform's own ceiling.
   */
  setQuality(quality: QualityRequest): Promise<void>
  /**
   * Steps to the next level this track can actually play, in a direction.
   *
   * This is what a compact control uses: one button walks the track's reachable
   * ladder instead of opening a menu, and it never lands on a rung the account
   * cannot stream. Returns the level it settled on.
   */
  cycleQuality(step?: number): Promise<AudioQuality>
  /**
   * The platform's quality menu for the current track, best first.
   *
   * Empty before the first resolution or when the provider describes no tiers.
   * A picker renders this so locked rows can name the plan they need.
   */
  getTiers(): QualityOffer[]
  /** Stops playback and clears the queue. */
  stop(): void
  /** Releases the audio element. The player is unusable afterwards. */
  destroy(): void
}

/** How many times a freshly signed url may be tried before giving up on a track. */
const MAX_RETRIES = 1
/**
 * How many rungs playback may step down before it gives up on a track.
 *
 * A failed stream is usually an expired signature, but sometimes the platform
 * signed a tier its master has no file behind — QQ's vkey answers the account's
 * entitlement, not the file table — and then the only way to play the song at all
 * is to walk down to a rung that exists. The bound is the ladder's own length, so
 * the walk is exhaustive without being unbounded.
 */
const MAX_DESCENTS = 6
/**
 * How long a track has to keep playing before its retry budget refills.
 *
 * Provider urls expire on a fixed clock, so a long session hits one expiry per
 * track even when nothing is wrong. Without a refill the first expired signature
 * would exhaust the budget for the rest of the session.
 */
const RETRY_COOLDOWN_MS = 10_000
/**
 * How long a stream that already started may stay dry before it is re-signed.
 *
 * Long enough that a slow mobile link is not punished for one stalled range,
 * short enough that a dead url does not leave the pill spinning forever.
 */
const DEFAULT_STALL_TIMEOUT_MS = 15_000
/**
 * How much downloaded runway makes a `waiting` event not a stall.
 *
 * A seek inside already-buffered track still makes some hosts report `waiting`
 * for one frame; a second of runway behind the playhead is proof the element has
 * data and is only re-decoding.
 */
const MIN_STALL_RUNWAY_SECONDS = 1
/**
 * How many unplayable entries an advance may step over.
 *
 * A queue is a whole shelf or a page of results, and entries in it can be
 * VIP-only, withdrawn, or signed at a tier with no file behind it. Skipping one
 * is the whole point of an advance; skipping forever would turn a dead list into
 * a busy loop against the provider, so the walk is bounded like the descent.
 */
const MAX_ADVANCE_SKIPS = 6

/**
 * What {@link startTrack} managed to do, as far as the queue is concerned.
 *
 * `superseded` is not a failure: a newer pick, a quality change, or a skip took
 * the element while this start was resolving, and the advance that asked for it
 * must stop rather than fight for the playhead.
 */
type StartOutcome = 'played' | 'failed' | 'superseded'

export function createPlayer(options: PlayerOptions = {}): Player {
  const audio = options.createAudio
    ? options.createAudio()
    : (new Audio() as unknown as AudioElementLike)

  // The queue is seeded from the same choice the preference holds: a listener
  // who left shuffle on must get it on the very first lap, not after the first
  // press of the button.
  const queue = createQueue({
    mode: isModePreference(options.mode)
      ? options.mode.get()
      : (typeof options.mode === 'string' ? options.mode : undefined),
  })
  const listeners = new Set<PlayerListener>()
  const quality = typeof options.quality === 'object' && options.quality !== null
    ? options.quality
    : createQualityPreference({ initial: options.quality })
  /**
   * One level for the whole app.
   *
   * A caller can hand in its own preference so settings, the capsule, and the
   * OS panel share it; passing a bare number or `{ volume, muted }` only seeds
   * a private one. Either way the engine never keeps a second copy of the gain
   * — the preference is the single source, which is what stops a settings slider
   * and a capsule slider from drifting apart.
   */
  const volumePreference: VolumePreference = isVolumePreference(options.volume)
    ? options.volume
    : createVolumePreference({
        initial: typeof options.volume === 'number'
          ? { volume: options.volume }
          : options.volume,
      })
  const level: VolumeState = volumePreference.get()

  /**
   * One play mode for the whole app.
   *
   * A preference rather than engine state, for the same reason as the level:
   * "shuffle" is a listening decision that outlives the song, the queue, and
   * the launch. Passing a shared instance lets a settings surface and the
   * capsule drive the same choice; a bare mode only seeds a private one.
   */
  const modePreference: ModePreference = isModePreference(options.mode)
    ? options.mode
    : createModePreference({ initial: typeof options.mode === 'string' ? options.mode : undefined })

  let status: PlayerStatus = 'idle'
  let track: PlayerTrack | null = null
  let position = 0
  let duration = 0
  let error: string | null = null
  let outcome: QualityOutcome | null = null
  /**
   * A level chosen for the current track only.
   *
   * Cleared on every track change. Without it, picking "SQ 无损" from one song's
   * tier sheet would be written to the shared preference and every later track
   * without a lossless master would report a downgrade the listener never asked
   * for.
   */
  let trackQualityOverride: QualityRequest | null = null
  /**
   * The rung playback has been forced down to, null while nothing has failed.
   *
   * A signed url only proves the account is *entitled* to a tier — not that the
   * master carries a file at all. QQ's vkey answers the entitlement question, so
   * it will sign Hi-Res for a track that has no hi-res file, and that url then
   * 404s at the CDN. Without a descent, the retry re-signed the same dead rung
   * and the track failed instead of playing the SQ it does have.
   */
  let descent: AudioQuality | null = null
  /**
   * The level the listener actually asked for, and the rung it first resolved
   * to.
   *
   * Kept apart from the request in force because a descent changes what is
   * *played*, never what was *asked*: the snapshot has to keep naming the level
   * the listener chose, or a catalogue gap would read as their own pick.
   */
  let askRequest: QualityRequest | null = null
  let askTarget: AudioQuality | null = null
  /**
   * A level chosen while nothing was playing.
   *
   * The catalog resolves a stream at a specific level *before* it hands the
   * track over, so the choice has to survive the gap until `start` can attribute
   * it to the song it was made for. Consumed once, then forgotten.
   */
  let pendingQuality: QualityRequest | null = null
  let destroyed = false
  let retries = 0
  let stream: StreamHandle | null = null
  /** Set while the element is being detached, so its own error event is not read as a stream failure. */
  let detaching = false
  /** Guards against several failure reports racing into one retry. */
  let recovering = false
  /** Guards against a slow `openStream` overwriting a newer track. */
  let generation = 0
  /**
   * Number of in-flight source swaps.
   *
   * Detaching and re-attaching makes the element emit `pause` (some hosts do it
   * synchronously, others from a later task) in the middle of an operation that
   * is still going to play. Treating that as a user pause would freeze a
   * quality change or a retry in `paused` while audio is actually running, so
   * the pause handler stays out of the way for the whole swap.
   */
  let swapping = 0
  /** Refills the retry budget once the current track has played for a while. */
  let retryRefill: ReturnType<typeof setTimeout> | null = null
  /** Downloaded ranges of the current stream, republished only when they move. */
  let buffered: readonly BufferedRange[] = []
  /** Fires when a stalled stream has waited long enough to be re-signed. */
  let stallTimer: ReturnType<typeof setTimeout> | null = null
  /**
   * Whether playback is *meant* to be running.
   *
   * A stalled stream leaves the element's own pause flag unreliable for the
   * moment it recovers, so the intent is remembered here: a stall that ends
   * while the song was meant to play resumes, and one that ends under a pause
   * stays paused.
   */
  let wantsPlay = false
  let snapshot: PlayerSnapshot = build()

  /**
   * Builds a second element for background warm-ups.
   *
   * A host with no factory has no way to hand one over, which simply turns
   * prefetching off — it is an optimisation, never a requirement. The element
   * is built lazily by the prefetcher, so an engine that never warms (an empty
   * queue, or `prefetch: false`) never pays for one; the identity check catches
   * a factory that returns the playback element itself.
   */
  const spawnAudio: (() => AudioElementLike) | null = options.createAudio
    ?? (typeof Audio === 'function' ? () => new Audio() as unknown as AudioElementLike : null)
  const prefetcher: Prefetcher | null = options.prefetch === false || !spawnAudio
    ? null
    : createPrefetcher({
        createAudio: spawnAudio,
        reject: candidate => candidate === audio,
      })
  /** How long a dry stream may wait before it is re-signed; 0 disables it. */
  const stallTimeoutMs = options.stallTimeoutMs ?? DEFAULT_STALL_TIMEOUT_MS

  audio.volume = level.volume
  audio.muted = level.muted
  audio.preload = 'auto'

  /**
   * Applies a level change to the element and the snapshot.
   *
   * Subscribed rather than pushed from each setter: the preference is shared, so
   * the change can originate anywhere — this engine, a settings window, or the
   * OS media panel — and every one of them has to reach the same element.
   */
  const stopWatchingVolume = volumePreference.subscribe((next) => {
    if (destroyed)
      return
    audio.volume = next.volume
    audio.muted = next.muted
    emit()
  })

  /**
   * Keeps the queue on the same mode as the preference.
   *
   * The queue owns the rule ("what comes next"), the preference owns the
   * choice ("what the listener asked for"). Fanning the preference into the
   * queue means a change from anywhere — the capsule, a future settings row,
   * the OS panel — reaches the `ended` handler without a second code path.
   */
  queue.setMode(modePreference.get())
  const stopWatchingMode = modePreference.subscribe((next) => {
    if (destroyed)
      return
    queue.setMode(next)
    emit()
  })

  /**
   * Follows a preference change from another surface (the settings page).
   *
   * Without this, changing the preferred level there only affected the *next*
   * track, which made the settings row look broken while something was already
   * playing. A track that carries its own override keeps it — that pick was a
   * statement about that song, and clobbering it would undo the listener's
   * explicit choice.
   */
  const stopWatchingQuality = quality.subscribe(() => {
    if (destroyed || !track || trackQualityOverride !== null)
      return
    void applyQuality()
  })

  const session: MediaSession = createMediaSession({
    system: options.systemMedia,
    handlers: {
      play: () => {
        void resume()
      },
      pause,
      next: () => {
        void nextTrack()
      },
      previous: () => {
        void previousTrack()
      },
      stop,
      seek: (positionMs) => {
        seek(positionMs / 1000)
      },
      volume: requested => volumePreference.setExternal(requested),
      cycleMode: () => {
        modePreference.next()
      },
      setMode: (next) => {
        modePreference.set(next)
      },
    },
  })

  function build(): PlayerSnapshot {
    const current = volumePreference.get()
    return {
      status,
      track,
      position,
      duration,
      volume: current.volume,
      muted: current.muted,
      activeId: track?.id ?? null,
      error,
      quality: outcome,
      mode: queue.mode,
      buffered,
    }
  }

  function emit() {
    snapshot = build()
    for (const listener of listeners) listener(snapshot)
    publish()
  }

  /** Mirrors the snapshot onto the OS media panel. */
  function publish() {
    if (destroyed)
      return
    const current = volumePreference.get()
    session.sync({
      status: sessionStatus(),
      positionMs: Math.max(0, Math.round(position * 1000)),
      volume: current.volume,
      muted: current.muted,
      mode: queue.mode,
      shuffle: queue.shuffle,
      repeat: loopStatusOf(queue.mode),
      canNext: hasNext(),
      canPrevious: queue.index > 0 || loops(queue.mode),
      track: track
        ? {
            id: track.id,
            title: track.name,
            artist: track.artist,
            album: track.album,
            artwork: track.artwork,
            durationMs: Math.max(0, Math.round((duration || track.duration || 0) * 1000)),
          }
        : null,
    })
  }

  function sessionStatus(): SystemMediaStatus {
    if (status === 'playing')
      return 'playing'
    // A stalled stream is still "playing" as far as the OS panel is concerned:
    // the song has not been paused, it is just waiting on bytes, and flipping
    // the panel to paused there would show a pause the listener never pressed.
    if (status === 'buffering')
      return 'playing'
    if (status === 'paused' || status === 'loading')
      return 'paused'
    return 'stopped'
  }

  function hasNext(): boolean {
    if (queue.tracks.length === 0 || !track)
      return false
    if (loops(queue.mode) || queue.mode === 'one')
      return true
    return queue.index < queue.tracks.length - 1
  }

  function setStatus(next: PlayerStatus) {
    if (status === next) return
    status = next
    // A stream that reaches a resting state can no longer be "waiting on bytes",
    // so the watchdog is armed only for `buffering` and disarmed everywhere else.
    if (next === 'buffering')
      armStallWatchdog()
    else
      clearStallWatchdog()
    emit()
  }

  /**
   * Republishes the downloaded ranges, if they actually moved.
   *
   * `progress` fires often and `buffered` is a live object on the element, so
   * comparing against the last publish is what keeps a bar from repainting four
   * times a second for no visible change.
   */
  function syncBuffered(force = false): boolean {
    const next = readBuffered(audio.buffered)
    if (!force && sameBuffered(buffered, next))
      return false
    buffered = next
    return true
  }

  /**
   * Arms the recovery path for a stream that has run dry.
   *
   * A stalled stream is not the same failure as a rejected `play()`: the element
   * believes it is playing, it simply has no bytes. A stall that outlives the
   * timeout is usually an expired url, so it is handed to the same recovery —
   * but only after the element has been given its chance, because a transient
   * hiccup clears itself and re-signing mid-song restarts the buffer for nothing.
   */
  function armStallWatchdog(): void {
    if (stallTimeoutMs <= 0 || destroyed)
      return
    clearStallWatchdog()
    stallTimer = setTimeout(() => {
      stallTimer = null
      // A stall that cleared while the timer ran is a stale alarm; the element's
      // own ready state is the authority, not the timer.
      if (destroyed || status !== 'buffering')
        return
      if (typeof audio.readyState === 'number' && audio.readyState >= HAVE_FUTURE_DATA)
        return
      void recover()
    }, stallTimeoutMs)
  }

  function clearStallWatchdog(): void {
    if (stallTimer === null)
      return
    clearTimeout(stallTimer)
    stallTimer = null
  }

  /**
   * Warms the track auto-advance would play next.
   *
   * Resolving is the host's job and it is cheap (a signed url, no bytes), so
   * this asks for the url and hands it to the prefetcher; a failure here is
   * silently ignored because the real start will resolve again anyway.
   */
  function warmNext(): void {
    if (!prefetcher || destroyed || !options.resolve)
      return
    const upcoming = queue.peekNext()
    // A single-entry queue under single-loop repeats the same file, which is
    // already in the cache.
    if (!upcoming || upcoming.id === track?.id)
      return
    const subject = upcoming
    void options.resolve(subject, quality.get()).then((resolved) => {
      // Only a still-current prediction is worth warming: the listener may have
      // skipped ahead in the meantime, and a warm url for the wrong song is
      // wasted bandwidth.
      if (destroyed || queue.peekNext()?.id !== subject.id)
        return
      if (resolved?.url)
        prefetcher?.warm(resolved.url)
    }).catch(() => {})
  }

  function fail(reason: unknown) {
    error = reason instanceof Error ? reason.message : String(reason)
    setStatus('error')
  }

  /**
   * Resets the descent for a track that is about to start.
   *
   * A descent is a fact about one stream, so it must not survive into the next
   * song — otherwise the rest of the queue would quietly play below the level the
   * listener picked because one track's master lacked a file.
   */
  function resetDescent(): void {
    descent = null
    askRequest = null
    askTarget = null
  }

  async function start(next: PlayerTrack): Promise<StartOutcome> {
    generation += 1
    const current = generation
    error = null
    retries = 0
    cancelRefill()
    resetDescent()
    track = next
    // A level picked for the previous song does not follow into the next one:
    // it was a statement about that track, not a preference. One picked before
    // anything was playing belongs to this track and is consumed here.
    trackQualityOverride = pendingQuality
    pendingQuality = null
    position = 0
    duration = next.duration ?? 0
    outcome = null
    // The previous song's downloaded ranges describe a different file.
    buffered = []
    wantsPlay = true
    // The warm-up for this very track has done its job: keeping it running
    // while the real element fetches the same bytes would pay for the file
    // twice. Aborting it leaves whatever already landed in the media cache,
    // which is exactly the head start the warm-up was for.
    prefetcher?.clear()
    setStatus('loading')

    // Everything goes through the resolver: it is the only thing that knows the
    // selected level, and it also hands back what the provider really served.
    const resolved = options.resolve
      ? await resolveTrack(next, requestFor(trackQualityOverride))
      : { url: next.url }
    if (current !== generation)
      return 'superseded'
    if (!resolved?.url) {
      fail('stream url unavailable')
      return 'failed'
    }
    try {
      await swapSource(resolved.url, current, 0)
      if (status === 'loading') setStatus('playing')
      scheduleRefill()
      warmNext()
      return 'played'
    }
    catch (reason) {
      if (current !== generation)
        return 'superseded'
      // A rejected play is usually an expired signature rather than a broken
      // element, so give the host one chance to resolve a fresh url.
      if (!options.resolve) {
        fail(reason)
        return 'failed'
      }
      return await recover() ? 'played' : 'failed'
    }
  }

  /**
   * Ends the playthrough on the last entry.
   *
   * Only reached when the queue has nothing left to give — under a looping mode
   * the queue answers with another lap instead, so this is the honest "order"
   * ending every other mode deliberately does not have.
   *
   * `notify` is what separates a song that ran out from a skip past the tail: the
   * `onEnded` hook is a statement that a track finished, and a listener pressing
   * next on the last row has not earned it.
   */
  function finishQueue(notify: boolean): void {
    position = duration
    setStatus('ended')
    if (notify && track) options.onEnded?.(track)
  }

  /**
   * Walks the queue forward, stepping over entries that cannot play.
   *
   * A queue is a whole shelf or a page of results now, and one VIP-only or
   * withdrawn entry in it must not end the listening session: the walk keeps
   * moving until something plays, and only reports failure once it has given up.
   * `auto` marks a finished song, which single-loop repeats instead of leaving.
   */
  async function advance(auto: boolean): Promise<void> {
    for (let step = 0; step < MAX_ADVANCE_SKIPS; step += 1) {
      const upcoming = auto ? queue.next() : queue.skip()
      if (!upcoming) {
        // A queue that ran out with nothing skipped is a normal end. One that ran
        // out *because* every remaining entry was unplayable is not: reporting a
        // clean "ended" there would hide several songs failing silently.
        if (step > 0)
          fail('stream failed')
        else if (!auto && queue.mode === 'one' && track)
          restartCurrent()
        else
          finishQueue(auto)
        return
      }
      const outcome = await start(upcoming)
      // Another operation (a pick, a quality change) took the element while this
      // advance was resolving; continuing would fight it for the playhead.
      if (outcome === 'superseded' || destroyed)
        return
      if (outcome === 'played')
        return
    }
    fail('stream failed')
  }

  /**
   * What to ask the host for: this track's override, else the shared preference.
   *
   * Resolution order matters. A per-track pick wins for that song only; the
   * preference is the standing answer for every track that has none, which is
   * how the settings page governs playback without stamping one song's choice
   * onto the rest of the queue.
   */
  function requestFor(override: QualityRequest | null): QualityRequest {
    return override ?? quality.get()
  }

  /**
   * Resolves a stream and records the outcome.
   *
   * The snapshot must carry both the request and what was delivered: a provider
   * that capped the request is exactly the case a quality badge exists to show,
   * so this never assumes they match. `auto` is resolved by the host into a
   * concrete `target`, which is the rung a "asked for X" message must name.
   */
  async function resolveTrack(target: PlayerTrack, request: QualityRequest): Promise<ResolvedStream | null> {
    if (!options.resolve)
      return { url: target.url }
    const resolved = await options.resolve(target, request).catch(() => null)
    if (!resolved?.url) {
      outcome = null
      return null
    }
    const delivered = resolved.delivered ?? (request === 'auto' ? 'standard' : request)
    const rung = resolved.target ?? delivered
    // The ask is remembered at the top of the descent: it is what the badge must
    // keep naming when a rung below it turns out to have no file.
    askRequest = request
    askTarget = rung
    remember(resolved, request, rung)
    return resolved
  }

  /**
   * Writes a resolution onto the snapshot.
   *
   * `requested` and `target` are passed in rather than read off the reply because
   * a forced descent asks the host for a *lower* rung than the listener chose.
   * The badge has to keep naming the level that was asked for, or a catalogue
   * gap would read as the listener's own pick.
   */
  function remember(
    resolved: ResolvedStream,
    requested: QualityRequest,
    target: AudioQuality,
    /** Re-derive the shortfall from this track's menu instead of trusting the reply. */
    reassess = false,
  ): void {
    const delivered = resolved.delivered ?? target
    outcome = {
      requested,
      target,
      delivered,
      shortfall: reassess
        // The host answered for the rung it was asked for, so its shortfall is
        // about that pair. After a descent the honest reason comes from the
        // ladder: this master has no file for the rung the listener wanted.
        ? qualityShortfall(requested, delivered, resolved.tiers ?? [])
        : (resolved.shortfall ?? null),
      deliveredTierId: resolved.deliveredTierId ?? null,
      bitrateKbps: resolved.bitrateKbps ?? null,
      format: resolved.format ?? null,
      available: resolved.available ?? [],
      tiers: resolved.tiers ?? [],
    }
  }

  function cancelRefill() {
    if (retryRefill !== null) {
      clearTimeout(retryRefill)
      retryRefill = null
    }
  }

  /** Restores the retry budget after sustained playback, not on the first success. */
  function scheduleRefill() {
    cancelRefill()
    retryRefill = setTimeout(() => {
      retryRefill = null
      retries = 0
    }, RETRY_COOLDOWN_MS)
  }

  /**
   * Replaces the element source, optionally starting it.
   *
   * The whole swap runs inside the `swapping` window so the `pause` that
   * teardown provokes is not read as the listener stopping playback. The
   * playhead is restored before `play()` so a retry or a level change resumes
   * exactly where it was, and `play: false` keeps a paused track paused across
   * the swap.
   */
  async function swapSource(url: string, current: number, resumeAt: number, play = true): Promise<void> {
    swapping += 1
    try {
      releaseStream()
      attach(url, current)
      if (resumeAt > 0)
        audio.currentTime = resumeAt
      if (play)
        await audio.play()
    }
    finally {
      swapping -= 1
    }
  }

  /** Opens `url` and starts reading it, tolerating a stream swap mid-flight. */
  function attach(url: string, current: number): void {
    const handle = openStream(audio, url)
    if (current !== generation) {
      handle.destroy()
      return
    }
    stream = handle
  }

  function releaseStream(): void {
    // Clearing `src` makes the element fire `error`; without this flag the
    // handler below would treat a deliberate teardown as a dead stream and
    // start a retry for the track we are about to replace.
    detaching = true
    stream?.destroy()
    stream = null
    audio.src = ''
    detaching = false
    // Whatever was downloaded belongs to the file that just left.
    buffered = []
    clearStallWatchdog()
  }

  /**
   * Re-signs the current track and continues from where it stopped.
   *
   * `descentTo` is a rung to force instead of the request in force. The snapshot
   * keeps reporting the level the listener *asked* for — only the stream moves
   * down — and the shortfall is re-derived from the track's menu, because the
   * host's own answer is about the lower rung it was asked for.
   *
   * Returns the rung that started playing, or null when the attempt did not get
   * that far. Never fails the track itself; the caller decides when to give up.
   */
  async function retryStream(descentTo: AudioQuality | null, resumeAt: number): Promise<AudioQuality | null> {
    if (!track || !options.resolve)
      return null
    const request = descentTo ?? requestFor(trackQualityOverride)
    generation += 1
    const current = generation
    const fresh = await options.resolve(track, request).catch(() => null)
    if (current !== generation || destroyed)
      return null
    if (!fresh?.url)
      return null
    const delivered = fresh.delivered ?? descentTo ?? (request === 'auto' ? 'standard' : request)
    try {
      await swapSource(fresh.url, current, resumeAt)
    }
    catch {
      return null
    }
    if (current !== generation || destroyed)
      return null
    // Recorded only once the rung actually plays: a resolution that 404s at the
    // element must not overwrite the badge with a level nothing is playing.
    if (descentTo === null)
      remember(fresh, request, fresh.target ?? delivered)
    else
      remember(fresh, askRequest ?? request, askTarget ?? descentTo, true)
    // A retry can start from a stall as well as from a failure, so both resting
    // states settle back onto "playing" — anything else would leave the pill
    // saying "buffering" over a stream that is already running.
    if (status === 'loading' || status === 'buffering') setStatus('playing')
    scheduleRefill()
    return delivered
  }

  /**
   * What to play below a rung that has no file behind it.
   *
   * Only rungs the host said this account can stream are candidates. A provider
   * that describes no menu cannot be second-guessed: trying rungs it never
   * mentioned would guess at entitlement and, on a genuinely expired url, walk
   * the whole ladder for nothing.
   *
   * The spatial mix is filtered out for the same reason `auto` skips it: it is a
   * different mix, and switching a stereo listener into surround to keep a
   * master's badge honest is not a downgrade anyone asked for.
   */
  function descentCandidates(from: AudioQuality | null): AudioQuality[] {
    const start = from ?? audioQualities[audioQualities.length - 1]!
    return (outcome?.available ?? [])
      .filter(rung => rung !== 'atmos' && compareAudioQuality(rung, start) < 0)
      .sort((left, right) => compareAudioQuality(right, left))
  }

  /**
   * Recovers from a dead stream.
   *
   * Two genuinely different failures look identical at the element: an expired
   * signature and a file the vendor never had. The first is fixed by signing the
   * same rung again, so it gets exactly one free try. If that also fails the url
   * was not the problem — the platform signed a tier its master has no file for
   * (QQ's vkey answers entitlement, not the file table) — and the only honest
   * recovery is to walk down the ladder until a rung actually plays.
   *
   * That walk is what keeps a super-member request from dying at Hi-Res: the
   * listener asked for the best, this track tops out lower, so it plays lower.
   *
   * Returns whether the track ended up playing, so an auto-advance can tell a
   * recovered stream from a song this account simply cannot have.
   */
  async function recover(): Promise<boolean> {
    if (destroyed || !track || !options.resolve || recovering)
      return false
    recovering = true
    const resumeAt = position
    const subject = track
    try {
      // An expired signature is the ordinary failure and costs one round trip to
      // rule out, so it is tried before anything is given up on.
      if (retries < MAX_RETRIES) {
        retries += 1
        if (await retryStream(null, resumeAt))
          return true
      }
      // A rung is only skipped when the host said this account can play it and
      // the element disagreed. Each gets one signature try of its own, so the
      // failure of the rung above never spends the budget of the rung below.
      let from = descent ?? outcome?.delivered ?? null
      for (let step = 0; step < MAX_DESCENTS; step += 1) {
        if (destroyed || track !== subject)
          return false
        const next = descentCandidates(from)[0]
        if (!next)
          break
        descent = next
        from = next
        retries = 0
        if (await retryStream(next, resumeAt))
          return true
      }
      if (destroyed || track !== subject)
        return false
      fail('stream failed')
      return false
    }
    finally {
      recovering = false
    }
  }

  /**
   * Switches level mid-track.
   *
   * The pick applies to *this* track only: it is stored as an override rather
   * than written into the shared preference, so the next song plays at whatever
   * the settings page says instead of inheriting a choice made for another
   * master.
   */
  async function changeQuality(next: QualityRequest): Promise<void> {
    if (track === null) {
      // Nothing is playing: remember the pick for the track about to start.
      pendingQuality = next
      return
    }
    // Compare against what the playing track actually asked for rather than the
    // shared preference: the preference may already have moved, and reading it
    // here would mistake a real change for a no-op.
    // Selecting a fixed level again can retry a request that fell back.
    if (next === outcome?.requested && (next === 'auto' || next === outcome.delivered))
      return
    trackQualityOverride = next
    await applyQuality()
  }

  /**
   * Re-resolves the current track at the request in force.
   *
   * The stream is re-resolved rather than re-buffered at the same url, because
   * a different level is a different file on the provider's side. Playback
   * resumes at the same position and the paused/playing state is preserved, so
   * a listener switching quality does not lose their place or their pause.
   */
  async function applyQuality(): Promise<void> {
    if (!track || !options.resolve)
      return
    const resumeAt = position
    const wasPlaying = status === 'playing' || status === 'loading'
    generation += 1
    const current = generation
    cancelRefill()
    // A new level is a new question, so a descent forced by the previous one is
    // spent: the listener is asking for this rung on its own merits.
    resetDescent()
    error = null
    setStatus('loading')
    const resolved = await resolveTrack(track, requestFor(trackQualityOverride))
    if (current !== generation || destroyed)
      return
    if (!resolved?.url) {
      // Keeping the previous stream would mean silently ignoring the request,
      // so this surfaces as an error the caller can react to.
      fail('quality unavailable')
      return
    }
    if (current !== generation)
      return
    position = resumeAt
    if (!wasPlaying) {
      // A paused listener keeps their pause; only the source moves under them.
      await swapSource(resolved.url, current, resumeAt, false)
      if (current !== generation)
        return
      setStatus('paused')
      emit()
      return
    }
    try {
      await swapSource(resolved.url, current, resumeAt)
      if (status === 'loading' || status === 'buffering') setStatus('playing')
      scheduleRefill()
      warmNext()
    }
    catch (reason) {
      fail(reason)
    }
  }

  function pause() {
    wantsPlay = false
    audio.pause()
    if (status === 'playing' || status === 'loading' || status === 'buffering')
      setStatus('paused')
  }

  async function resume() {
    if (!track) return
    wantsPlay = true
    // The url may have expired while paused; a failing play is the signal.
    await audio.play().then(() => {
      // A stream that was waiting on bytes resumes through `buffering`, not
      // straight to `playing`; the element's own events settle that.
      if (status === 'paused') setStatus('playing')
    }).catch(() => {
      void recover()
    })
  }

  function stop() {
    generation += 1
    wantsPlay = false
    cancelRefill()
    clearStallWatchdog()
    prefetcher?.clear()
    releaseStream()
    queue.clear()
    track = null
    trackQualityOverride = null
    position = 0
    duration = 0
    buffered = []
    error = null
    outcome = null
    setStatus('idle')
    emit()
  }

  async function nextTrack() {
    // A skip, not an auto-advance: pressing "next" under single-loop must move
    // on rather than dead-end on the song that is already playing.
    await advance(false)
  }

  /** Replays the current song from its start without re-resolving the stream. */
  function restartCurrent() {
    seek(0)
    wantsPlay = true
    void audio.play().then(() => setStatus('playing')).catch(fail)
  }

  async function previousTrack() {
    // Same reasoning as the forward walk: going back must not dead-end on an
    // entry the account cannot stream. At the head of the queue the rule is the
    // original one — a looping queue wraps, an ordered one just rewinds.
    for (let step = 0; step < MAX_ADVANCE_SKIPS; step += 1) {
      const upcoming = queue.previous()
      if (!upcoming) {
        audio.currentTime = 0
        return
      }
      const outcome = await start(upcoming)
      if (outcome === 'superseded' || destroyed)
        return
      if (outcome === 'played')
        return
    }
    fail('stream failed')
  }

  function seek(target: number) {
    const limit = duration || track?.duration || 0
    position = limit > 0 ? clamp(target, 0, limit) : Math.max(target, 0)
    audio.currentTime = position
    // Seeking into a hole in the download is exactly when a listener should see
    // "buffering" and the bar should show where the buffered range stops, so the
    // ranges are refreshed before the first `progress` after the seek arrives.
    syncBuffered()
    emit()
  }

  const onTimeUpdate = () => {
    if (destroyed) return
    position = audio.currentTime
    // A seek into unbuffered track changes what is downloaded just as much as a
    // new range does, and `timeupdate` is the event that always fires, so the
    // ranges are re-read here rather than only on `progress`.
    syncBuffered()
    emit()
  }

  const onLoadedMetadata = () => {
    if (destroyed) return
    duration = Number.isFinite(audio.duration) ? audio.duration : (track?.duration ?? 0)
    syncBuffered(true)
    emit()
  }

  /**
   * New bytes landed.
   *
   * `progress` is the only event that means "the download moved", and it fires
   * several times a second during a healthy fetch. Emitting for it is what makes
   * the bar's buffered segment fill in as the file arrives instead of snapping
   * once at the end.
   */
  const onProgress = () => {
    if (destroyed) return
    if (syncBuffered())
      emit()
  }

  const onPlaying = () => {
    if (destroyed) return
    if (status !== 'playing')
      setStatus('playing')
  }

  /**
   * The element ran out of data mid-song.
   *
   * `waiting` also fires while a fresh source is being attached, which the
   * `loading` status already covers — only a stream that was actually playing
   * (or resuming from a pause) becomes `buffering`. The guard on `readyState`
   * keeps a spurious `waiting` from a host that still has data from painting a
   * stall.
   */
  const onWaiting = () => {
    if (destroyed || swapping > 0) return
    // Only a stream the listener believes is running can stall. A paused
    // element that reports `waiting` is just refilling its buffer ahead of the
    // next play, and calling that "buffering" would show a spinner over a
    // pause the listener chose.
    if (status !== 'playing' && status !== 'buffering') return
    if (typeof audio.readyState === 'number' && audio.readyState >= HAVE_FUTURE_DATA)
      return
    // Some hosts fire `waiting` on a seek into already-downloaded track. If the
    // playhead still has a runway behind it there is nothing to warn about.
    if (bufferedAhead(buffered, audio.currentTime) >= MIN_STALL_RUNWAY_SECONDS)
      return
    setStatus('buffering')
  }

  /** Bytes are flowing again after a stall — back to playing if that is what was asked for. */
  const onCanPlay = () => {
    if (destroyed) return
    if (status === 'buffering')
      setStatus(wantsPlay ? 'playing' : 'paused')
  }

  const onPause = () => {
    // Swapping a source pauses the element, so a `pause` event while `swapping`
    // is the engine's own teardown rather than the listener stopping playback.
    // Reading it as a pause would leave a quality change or a retry stuck in
    // `paused` even though `play()` succeeded right after.
    if (destroyed || swapping > 0) return
    if (status === 'buffering') {
      setStatus('paused')
      return
    }
    if (status === 'playing' || status === 'loading') setStatus('paused')
  }

  const onEnded = () => {
    if (destroyed) return
    if (queue.mode === 'one') {
      // Single-loop repeats *this file*, so the stream stays attached: a fresh
      // resolve would spend a round trip to arrive at the same bytes.
      audio.currentTime = 0
      void audio.play().catch(fail)
      return
    }
    // Everything else walks the queue. The walk is what makes the modes real:
    // the queue owns which song comes next, and `advance` is the only path that
    // asks it.
    void advance(true)
  }

  const onError = () => {
    if (destroyed || detaching) return
    void recover()
  }

  audio.addEventListener('timeupdate', onTimeUpdate)
  audio.addEventListener('loadedmetadata', onLoadedMetadata)
  audio.addEventListener('progress', onProgress)
  audio.addEventListener('playing', onPlaying)
  audio.addEventListener('waiting', onWaiting)
  audio.addEventListener('canplay', onCanPlay)
  audio.addEventListener('pause', onPause)
  audio.addEventListener('ended', onEnded)
  audio.addEventListener('error', onError)

  return {
    queue,
    getSnapshot: () => snapshot,
    getBuffered: () => buffered,
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    async play(next) {
      queue.replace([next])
      await start(next)
    },
    async playIndex(index) {
      const next = index === undefined ? queue.current() : queue.jump(index)
      if (next) await start(next)
    },
    pause,
    resume,
    async toggle() {
      // A stalled stream is still "on its way to playing", so the button keeps
      // meaning pause; treating it as paused would start a play() on top of a
      // download that is already in flight.
      if (status === 'playing' || status === 'buffering') pause()
      else await resume()
    },
    next: nextTrack,
    previous: previousTrack,
    seek,
    // The element and the snapshot follow from the subscription above, so these
    // only move the shared level and let it fan out. Setting a level clears mute:
    // a control that shows 60% while nothing is heard reads as broken, so any
    // surface that raises the level is asking for sound.
    setVolume(next) {
      volumePreference.setExternal(next)
    },
    setMuted(next) {
      volumePreference.setMuted(next)
    },
    toggleMuted() {
      volumePreference.toggleMuted()
    },
    nudgeVolume(step) {
      volumePreference.nudge(step)
    },
    volume: volumePreference,
    setMode(next) {
      modePreference.set(next)
    },
    cycleMode(step = 1) {
      return modePreference.next(step)
    },
    mode: modePreference,
    getQuality: () => outcome,
    quality,
    setQuality: changeQuality,
    async cycleQuality(step = 1) {
      // Before the first resolution there is no menu yet, so walk the whole
      // ladder; afterwards only the rungs this track can actually play.
      const rungs = resolveCandidates(outcome)
      const current = outcome?.target ?? rungs[0]!
      const next = cycleAudioQuality(rungs, current, step)
      await changeQuality(next)
      return next
    },
    getTiers: () => outcome?.tiers ?? [],
    stop,
    destroy() {
      destroyed = true
      generation += 1
      cancelRefill()
      clearStallWatchdog()
      prefetcher?.destroy()
      stopWatchingVolume()
      stopWatchingMode()
      stopWatchingQuality()
      audio.removeEventListener('timeupdate', onTimeUpdate)
      audio.removeEventListener('loadedmetadata', onLoadedMetadata)
      audio.removeEventListener('progress', onProgress)
      audio.removeEventListener('playing', onPlaying)
      audio.removeEventListener('waiting', onWaiting)
      audio.removeEventListener('canplay', onCanPlay)
      audio.removeEventListener('pause', onPause)
      audio.removeEventListener('ended', onEnded)
      audio.removeEventListener('error', onError)
      session.destroy()
      releaseStream()
      listeners.clear()
    },
  }
}

function clamp(value: number, min = 0, max = 1): number {
  return Math.min(Math.max(value, min), max)
}

/**
 * Whether a `volume` option is a live preference rather than a seed value.
 *
 * Structural rather than `instanceof`, because the preference can cross a
 * package boundary (the renderer builds one and hands it to the engine) and an
 * object that answers these four calls is interchangeable regardless of where it
 * was constructed.
 */
function isVolumePreference(value: PlayerOptions['volume']): value is VolumePreference {
  if (typeof value !== 'object' || value === null)
    return false
  const candidate = value as Partial<VolumePreference>
  return typeof candidate.get === 'function'
    && typeof candidate.set === 'function'
    && typeof candidate.subscribe === 'function'
}

/**
 * Whether a `mode` option is a live preference rather than a seed mode.
 *
 * Same structural test as {@link isVolumePreference}: the preference crosses
 * the package boundary from the renderer, so duck-typing is what keeps the two
 * layers independent.
 */
function isModePreference(value: PlayerOptions['mode']): value is ModePreference {
  if (typeof value !== 'object' || value === null)
    return false
  const candidate = value as Partial<ModePreference>
  return typeof candidate.get === 'function'
    && typeof candidate.set === 'function'
    && typeof candidate.subscribe === 'function'
}

/**
 * The ladder a quality control may step through.
 *
 * Before the first resolution there is no menu, so the whole ladder is offered;
 * afterwards only what this track can stream, which keeps the control from
 * stepping onto a rung the account can never play.
 */
function resolveCandidates(outcome: QualityOutcome | null): AudioQuality[] {
  if (outcome && outcome.tiers.length > 0)
    return selectableQualities(outcome.tiers)
  return [...audioQualities].reverse()
}

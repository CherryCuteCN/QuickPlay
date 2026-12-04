/**
 * The app's single playback surface.
 *
 * Owns one player instance for the renderer, resolves stream urls through the
 * provider bridge in the main process, and hands the OS media panel either the
 * Chromium MediaSession API (macOS / Windows) or the Linux MPRIS bridge.
 *
 * Quality lives here too: the selected level is shared across windows through
 * `localStorage`, the engine re-resolves through it on every start and retry,
 * and the snapshot reports what the provider actually delivered — including the
 * platform's own tier menu, which is what the capsule's picker renders.
 */

import {
  artworkUrl,
  createPlayer,
  deliveredLabel,
  selectableQualities,
  type Player,
  type PlayerSnapshot,
  type PlayerTrack,
  type PlayMode,
  type ResolvedStream,
  type SystemMediaBridge,
  type VolumeState,
  toTrack,
  volumeTier,
} from '@quickplay/player'
import type { AudioQuality, HighlightPoint, Membership, QualityOffer, QualityRequest, Song } from '@quickplay/providers'
import type { PlayPayload } from '#shared/player'
import { qualityPreference as sharedQualityPreference } from '~/utils/quality-preference'
import { modePreference as sharedModePreference } from '~/utils/mode-preference'
import { volumePreference as sharedVolumePreference } from '~/utils/volume-preference'

export interface PlayRequest {
  song: Song
  /** Cover from the catalog hit; QQ's song payload does not carry one. */
  artwork?: string | null
  /** Overrides the saved level for this one request. */
  quality?: AudioQuality
  /**
   * The list the song was picked from, in display order.
   *
   * Playback modes describe what happens *after* a song, so a pick that carries
   * only itself makes all four of them behave like "repeat one". Passing the
   * list is what gives the queue something to walk.
   */
  queue?: ReadonlyArray<Song & { artwork?: string | null }>
  /** Where `song` sits in `queue`. */
  index?: number
}

/**
 * A hook point in the shape every surface can draw from.
 *
 * Re-stated as an alias rather than a new interface: the provider model already
 * says exactly what a marker needs (a position plus its provenance), and a
 * second copy here would be one more place for the two to drift.
 */
export type { HighlightPoint }

let player: Player | null = null

/**
 * One preference instance for the whole renderer, so the settings page and the
 * engine never diverge — changing the level in settings has to affect the
 * stream that is already playing.
 */
const qualityPreference = sharedQualityPreference()

/**
 * One playback level for the whole renderer.
 *
 * Deliberately ours rather than the system mixer: the capsule is a small pill
 * that sits over other apps, so a listener has to be able to trim QuickPlay
 * without changing what the machine is doing. `localStorage` keeps it across
 * restarts, mute included.
 */
const volumePreference = sharedVolumePreference()

/**
 * One play mode for the whole renderer.
 *
 * The engine fans this into the queue, so the capsule only ever moves the
 * preference — the mode that ends a track and the mode the button paints cannot
 * disagree.
 */
const modePreferenceShared = sharedModePreference()

/**
 * The desktop bridge, present in Electron and absent in a plain browser tab.
 *
 * Handed over on every platform, not just Linux: the tray menu's play / skip
 * rows travel the same channel. On macOS and Windows this bridge only ever
 * receives what the tray sends — the OS itself still reaches playback through
 * `navigator.mediaSession` — so the two never overlap.
 */
function systemMediaBridge(): SystemMediaBridge | undefined {
  const desktop = window.quickplay
  if (!desktop?.media)
    return undefined
  // Linux MPRIS follows the position (its `Seeked` signal), so nothing there
  // may be dropped. Everywhere else the snapshot is only worth an IPC hop when
  // something a main-process surface paints has moved: the tray's status row and
  // the now-playing banner. The engine publishes on every `timeupdate`, four
  // times a second, and none of those is news.
  const needsPosition = desktop.platform === 'linux'
  let lastStatus: string | null = null
  let lastTrack: string | null = null
  return {
    sync: (state) => {
      if (!needsPosition) {
        // The track's identity, not just its title: two songs can share a name,
        // and a change that were filtered out here would leave the banner and
        // the tray naming the previous track.
        const track = state.track ? `${state.track.id}\u0000${state.track.title}` : ''
        if (state.status === lastStatus && track === lastTrack)
          return
        lastStatus = state.status
        lastTrack = track
      }
      desktop.media.sync(state)
    },
    onCommand: listener => desktop.media.onCommand(listener),
  }
}

/**
 * Resolves a stream for a track at the selected level.
 *
 * The engine calls this on every start, retry, and quality change, because
 * signed urls expire. The main process owns the credential and the provider's
 * quality ladder; this only adapts the reply to the engine's shape.
 *
 * `auto` travels through untouched: the host is the only side that can see this
 * song's tier menu, so it is the only side that can say what "the platform's
 * ceiling" means for this track.
 */
async function resolveStream(track: PlayerTrack, quality: QualityRequest): Promise<ResolvedStream | null> {
  const bridge = window.quickplay
  if (track.provider !== 'qqmusic' && track.provider !== 'netease')
    return await bridge?.resolvePluginStream?.(track.provider, track.id) ?? null
  const playback = await bridge?.providers[track.provider].play(track.id, quality)
  if (!playback)
    return null
  return {
    url: playback.url,
    target: playback.target,
    delivered: playback.delivered,
    shortfall: playback.shortfall,
    deliveredTierId: playback.deliveredTierId ?? null,
    bitrateKbps: playback.bitrateKbps,
    format: playback.format,
    available: playback.available,
    tiers: playback.tiers,
  }
}

export function engine(): Player {
  player ??= createPlayer({
    volume: volumePreference,
    resolve: resolveStream,
    quality: qualityPreference,
    mode: modePreferenceShared,
    systemMedia: systemMediaBridge(),
  })
  return player
}

/**
 * Starts playback for a catalog song.
 *
 * The stream is resolved up front so a VIP-only track fails here, where the UI
 * can say why, instead of surfacing as an opaque media element error.
 */
export async function playSong(request: PlayRequest): Promise<boolean> {
  const bridge = window.quickplay
  if (!bridge)
    return false
  const quality = request.quality ?? qualityPreference.get()
  const playback = await bridge.providers[request.song.provider].play(request.song.id, quality)
  if (!playback)
    return false
  const instance = engine()
  // A per-request override belongs to that request, not to every later track:
  // the engine keeps it as a track-scoped pick and clears it on the next song.
  if (request.quality && request.quality !== qualityPreference.get())
    await instance.setQuality(request.quality)
  const track = toTrack(
    { ...request.song, artwork: request.artwork ?? request.song.album?.cover ?? ('artwork' in playback ? playback.artwork : null) },
    playback.url,
  )
  // The pick is the queue when the caller named one: every row becomes an
  // engine track, and the cursor is put on the one whose stream is ready. The
  // other rows carry no url yet — the engine resolves each as it reaches it.
  const list = listFor(request, track)
  if (list.length > 1 && request.index !== undefined && request.index >= 0) {
    instance.queue.replace(list, request.index)
    await instance.playIndex()
    return true
  }
  await instance.play(track)
  return true
}

/**
 * The queue a pick implies, with the playing track in its place.
 *
 * Falls back to just the picked track whenever the caller named no list, or the
 * list does not contain the pick — a queue that does not hold the song playing
 * would advance away from it on the very first skip.
 */
function listFor(request: PlayRequest, track: PlayerTrack): PlayerTrack[] {
  const queue = request.queue
  const index = request.index
  if (!queue || queue.length === 0 || index === undefined || index < 0 || index >= queue.length)
    return [track]
  if (queue[index]!.id !== request.song.id)
    return [track]
  // Catalog rows carry no stream url; the engine resolves each on arrival, so an
  // empty url here means "sign this when you get there", not "play nothing".
  return queue.map((song, position) => (position === index
    ? track
    : toTrack({ ...song, artwork: song.artwork ?? song.album?.cover ?? null }, '')))
}

/**
 * Starts playback for a track handed over by another window.
 *
 * The capsule never sees the catalog `Song`, so this builds the engine track
 * straight from the flat payload. The stream is resolved up front for the same
 * reason as `playSong`: a VIP-only track should fail where the pill can say so.
 */
export async function playTrackPayload(request: PlayPayload): Promise<boolean> {
  const bridge = window.quickplay
  if (!bridge)
    return false
  const playback = request.provider === 'qqmusic' || request.provider === 'netease'
    ? await bridge.providers[request.provider].play(request.id, qualityPreference.get())
    : await bridge.resolvePluginStream?.(request.provider, request.id)
  if (!playback)
    return false
  const track: PlayerTrack = {
    id: request.id,
    provider: request.provider,
    name: request.name,
    artist: request.artist,
    album: request.album,
    duration: request.duration,
    url: playback.url,
    artwork: artworkUrl(request.artwork ?? ('artwork' in playback ? playback.artwork : null)),
  }
  const instance = engine()
  // A pick that named the list it came from becomes the queue, so "loop the
  // queue" and "shuffle" have something to walk. Rows other than this one carry
  // no url: the engine signs each as it reaches it.
  const queue = request.queue
  const index = request.index
  if (queue && queue.length > 1 && index !== undefined && index >= 0 && index < queue.length && queue[index]!.id === request.id) {
    const list = queue.map((row, position) => (position === index
      ? track
      : payloadTrack(row)))
    instance.queue.replace(list, index)
    await instance.playIndex()
    return true
  }
  await instance.play(track)
  return true
}

/** A not-yet-resolved queue row, in the engine's track shape. */
function payloadTrack(row: PlayPayload): PlayerTrack {
  return {
    id: row.id,
    provider: row.provider,
    name: row.name,
    artist: row.artist,
    album: row.album,
    duration: row.duration,
    url: '',
    artwork: artworkUrl(row.artwork),
  }
}


/**
 * The platform's tier menu for one song, before playback starts.
 *
 * The capsule asks this as soon as a track arrives so the picker can show every
 * tier — including the ones this account cannot stream, with the plan each one
 * costs — instead of only revealing the menu after the first resolution.
 *
 * The plan behind the signed-in account comes back with it, because a locked
 * row has to name the plan it needs and the renderer has no other way to know
 * which plan the account already holds.
 */
export async function loadQualities(songId: string, provider: 'qqmusic' | 'netease' = 'qqmusic'): Promise<{ tiers: QualityOffer[], membership: Membership }> {
  const bridge = window.quickplay
  if (!bridge)
    return { tiers: [], membership: 'free' }
  if (provider === 'netease') {
    const menu = await bridge.providers.netease.qualities(songId)
    return { tiers: menu?.offers ?? [], membership: menu?.accountMembership ?? 'free' }
  }
  const menu = await bridge.providers.qqmusic.qualities(songId)
  return { tiers: menu?.tiers ?? [], membership: menu?.accountMembership ?? 'free' }
}

/**
 * Where a track's chorus starts, for any provider.
 *
 * This is the one entry point a progress bar calls, and it is provider-neutral on
 * purpose: the caller passes the id it already holds, gets a position in seconds,
 * and never learns which platform answered or how. The per-provider ranking (a
 * declared excerpt before a lyric guess) lives behind the bridge, so adding a
 * platform means adding a branch here — not editing every surface that draws a
 * marker.
 *
 * Null is a valid answer and means "no hook point": the bar then draws nothing.
 */
export async function loadHighlight(provider: string, songId: string): Promise<HighlightPoint | null> {
  const bridge = window.quickplay
  if (!bridge || !songId)
    return null
  if (provider === 'netease')
    return bridge.providers.netease.highlight(songId)
  if (provider === 'qqmusic') {
    const found = await bridge.providers.qqmusic.highlight(songId)
    if (!found)
      return null
    return { at: found.at, source: found.source }
  }
  return null
}

export function usePlayer() {
  if (!import.meta.client)
    return inertPlayer()
  const instance = engine()
  const state = shallowRef<PlayerSnapshot>(instance.getSnapshot())

  instance.subscribe((next) => {
    state.value = next
  })

  /**
   * The listener's own level, mirrored into a ref.
   *
   * The snapshot carries it too, but the snapshot also changes four times a
   * second for the playhead; binding a slider to it would repaint the control
   * on every timeupdate. This follows the preference instead, which only moves
   * when the level does.
   */
  const volumeState = shallowRef<VolumeState>(volumePreference.get())
  volumePreference.subscribe((next) => {
    volumeState.value = next
  })

  /** Tiers for the current song: the resolution's menu, else the last probe. */
  const tiers = ref<QualityOffer[]>(state.value.quality?.tiers ?? [])
  /** Plan the signed-in account holds; a locked row names what it needs. */
  const accountMembership = ref<Membership>('free')
  /**
   * The request in force for the track that is playing.
   *
   * Mirrored from the engine's outcome rather than the shared preference: a
   * level picked in the tier sheet applies to that song only, so reading the
   * preference here would paint a global choice over a per-track decision.
   */
  const request = computed<QualityRequest>(() => state.value.quality?.requested ?? qualityPreference.get())
  let tierTicket = 0

  async function refreshTiers(songId: string | null, provider = 'qqmusic'): Promise<void> {
    const ticket = ++tierTicket
    if (!songId || (provider !== 'qqmusic' && provider !== 'netease')) {
      tiers.value = []
      accountMembership.value = 'free'
      return
    }
    // The engine already has a menu once it has resolved; it is authoritative
    // because it reflects what the provider really served.
    const track = state.value.track
    const current = track?.id === songId && track.provider === provider ? instance.getQuality() : null
    const resolved = current?.tiers ?? []
    if (resolved.length > 0) {
      tiers.value = resolved
      if (provider === 'qqmusic')
        return
    }
    const probed = await loadQualities(songId, provider).catch(() => ({ tiers: [], membership: 'free' as const }))
    if (ticket !== tierTicket)
      return
    const latestTrack = state.value.track
    if (latestTrack && (latestTrack.id !== songId || latestTrack.provider !== provider))
      return
    const latestQuality = latestTrack ? instance.getQuality() : null
    if (probed.tiers.length > 0) {
      const delivered = latestQuality?.tiers.find(tier => tier.id === latestQuality.deliveredTierId)
      tiers.value = delivered
        ? [...probed.tiers.filter(tier => tier.id !== delivered.id), delivered]
        : probed.tiers
    }
    else if (!latestQuality?.tiers.length) {
      tiers.value = []
    }
    accountMembership.value = probed.membership
  }

  let previousQuality = state.value.quality
  instance.subscribe((next) => {
    if (next.quality !== previousQuality) {
      previousQuality = next.quality
      const resolved = next.quality?.tiers
      if (resolved?.length)
        tiers.value = resolved
    }
    if (next.activeId === null) {
      tierTicket += 1
      tiers.value = []
    }
  })

  return {
    state: readonly(state),
    /**
     * The standing preference, as the settings page edits it.
     *
     * Playback only falls back to this when the current track has no override
     * of its own — see {@link request}.
     */
    quality: qualityPreference,
    /** The request in force for the current track (`auto` or a fixed rung). */
    request,
    /** Every tier for the current song, platform names and plans included. */
    tiers: readonly(tiers),
    /** Plan the signed-in account holds, so the picker can label locked rows. */
    accountMembership: readonly(accountMembership),
    /** Re-probes the platform menu for a song (on track change). */
    refreshTiers,
    /** Levels a picker may offer, best first. */
    selectable: computed(() => selectableQualities(tiers.value)),
    /** The platform's own name for what is playing ("SQ 无损"). */
    deliveredLabel: computed(() => deliveredLabel(instance.getQuality())),
    play: playSong,
    /** Applies to the current track only; the standing preference is untouched. */
    setQuality: (quality: QualityRequest) => instance.setQuality(quality),
    cycleQuality: (step = 1) => instance.cycleQuality(step),
    toggle: () => instance.toggle(),
    pause: () => instance.pause(),
    resume: () => instance.resume(),
    next: () => instance.next(),
    previous: () => instance.previous(),
    seek: (seconds: number) => instance.seek(seconds),
    /** The listener's own level, 0..1, plus its mute flag. */
    volume: readonly(volumeState),
    /** Icon tier for the level, so every surface picks the same glyph. */
    volumeTier: computed(() => volumeTier(volumeState.value)),
    setVolume: (value: number) => instance.setVolume(value),
    setMuted: (value: boolean) => instance.setMuted(value),
    toggleMuted: () => instance.toggleMuted(),
    nudgeVolume: (step?: number) => instance.nudgeVolume(step),
    /**
     * How playback continues when the track ends.
     *
     * Read off the snapshot rather than a second ref: the engine emits on every
     * mode change, so the control and the `ended` handler always report the same
     * value.
     */
    mode: computed(() => state.value.mode),
    /** Steps order → all → one → shuffle → order and returns where it landed. */
    cycleMode: (step = 1) => instance.cycleMode(step),
    setMode: (mode: PlayMode) => instance.setMode(mode),
    stop: () => instance.stop(),
  }
}

/**
 * The idle shape the prerendered capsule paints before the engine exists.
 *
 * The player route is prerendered, so its setup runs on Node where there is no
 * audio element. Returning the same idle snapshot the engine starts from keeps
 * the server HTML and the first client render identical, and every control is a
 * no-op until hydration binds the real engine.
 */
function idleSnapshot(): PlayerSnapshot {
  const level = volumePreference.get()
  return {
    status: 'idle',
    track: null,
    position: 0,
    duration: 0,
    buffered: [],
    volume: level.volume,
    muted: level.muted,
    activeId: null,
    error: null,
    quality: null,
    // Read from the shared preference so a prerendered pill already paints the
    // mode the session is in, instead of flashing "order" on hydration.
    mode: modePreferenceShared.get(),
  }
}

function inertPlayer() {
  const level = volumePreference.get()
  return {
    state: readonly(shallowRef<PlayerSnapshot>(idleSnapshot())),
    quality: qualityPreference,
    request: computed<QualityRequest>(() => qualityPreference.get()),
    tiers: readonly(ref<QualityOffer[]>([])),
    accountMembership: readonly(ref<Membership>('free')),
    refreshTiers: async () => {},
    selectable: computed(() => [] as AudioQuality[]),
    deliveredLabel: computed(() => null),
    play: async () => false,
    setQuality: async () => {},
    cycleQuality: async () => 'standard' as AudioQuality,
    toggle: async () => {},
    pause: () => {},
    resume: async () => {},
    next: async () => {},
    previous: async () => {},
    seek: () => {},
    volume: readonly(shallowRef<VolumeState>(level)),
    volumeTier: computed(() => volumeTier(level)),
    setVolume: () => {},
    setMuted: () => {},
    toggleMuted: () => {},
    nudgeVolume: () => {},
    mode: computed(() => modePreferenceShared.get()),
    cycleMode: () => modePreferenceShared.get(),
    setMode: () => {},
    stop: () => {},
  }
}

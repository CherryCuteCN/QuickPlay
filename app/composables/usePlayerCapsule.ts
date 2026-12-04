/**
 * The capsule's playback session.
 *
 * Owns the track the pill is showing, the bridge subscriptions that feed it, the
 * chorus lookup, the lyrics toggle, and the copy the pill paints. Deliberately
 * free of layout: nothing here measures an element or moves a window, so the
 * component can be changed without touching playback.
 *
 * The two properties worth stating because they are easy to lose:
 *
 * - A reloaded page arrives with `PLAYER_TRACK` for a song that may already be
 *   playing, and that has to resume rather than restart from its first second.
 * - The hook lookup is fire-and-forget against playback, ticketed so a slow
 *   answer for the previous song never lands on the new one.
 */

import { defaultProviderId, isProviderId } from '@quickplay/providers/registry'
import type { HighlightPoint } from '~/composables/usePlayer'
import type { PlayPayload } from '#shared/player'
import { loadHighlight, playTrackPayload, usePlayer } from '~/composables/usePlayer'
import { findQualityTier, isActionableShortfall } from '~/utils/quality'

export interface PlayerCapsuleOptions {
  /** The pill is on screen; the entrance animation belongs to the component. */
  onShown: () => void
  /** The pill is going away; the exit animation belongs to the component. */
  onHidden: () => void
}

export function usePlayerCapsule(options: PlayerCapsuleOptions) {
  const { t } = useI18n()

  const {
    state,
    resume,
    toggle,
    next,
    previous,
    seek,
    tiers,
    accountMembership,
    refreshTiers,
    request,
    setQuality,
    volume,
    volumeTier,
    setVolume,
    toggleMuted,
    nudgeVolume,
    mode,
    cycleMode,
  } = usePlayer()

  const payload = shallowRef<PlayPayload | null>(null)
  const failure = ref(false)
  const busy = ref(false)
  const coverFailed = ref(false)

  /**
   * The track the engine is actually on.
   *
   * Read from the snapshot rather than from the payload that opened the pill:
   * the queue advances on its own when a song ends, and a payload captured at
   * hand-off would keep painting the first song's title over the second one.
   */
  const currentTrack = computed(() => state.value.track)

  /** The current track's hook point, null while unknown or when there is none. */
  const highlight = shallowRef<HighlightPoint | null>(null)
  /** Guards against a slow answer for the previous song landing on the new one. */
  let highlightTicket = 0

  /**
   * Asks the provider where a track's chorus starts.
   *
   * Deliberately fire-and-forget relative to playback: the hook is a nicety on the
   * seek bar, and a track must start even if this never answers. A failed lookup
   * leaves no marker rather than an error, and a late answer for a song that is no
   * longer playing is dropped — the bar has a single marker and it must belong to
   * the track under it.
   */
  async function refreshHighlight(providerId: string, songId: string): Promise<void> {
    const ticket = ++highlightTicket
    const found = await loadHighlight(providerId, songId).catch(() => null)
    if (ticket !== highlightTicket)
      return
    // Asked before playback starts, so the engine may still name the previous
    // song; the payload is what the pill is about to paint. The marker is only
    // dropped when neither of them is the song it was fetched for.
    const showing = currentTrack.value?.id ?? payload.value?.id ?? null
    if (showing !== songId)
      return
    highlight.value = found
  }

  /* ---- what the pill paints --------------------------------------------- */

  const hasTrack = computed(() => currentTrack.value !== null || payload.value !== null)
  const title = computed(() => currentTrack.value?.name ?? payload.value?.name ?? t('player.empty'))
  const artist = computed(() => currentTrack.value?.artist ?? payload.value?.artist ?? '')
  const provider = computed(() => currentTrack.value?.provider ?? payload.value?.provider ?? defaultProviderId)

  const duration = computed(() => {
    const liveSeconds = state.value.duration
    if (liveSeconds > 0)
      return liveSeconds
    return currentTrack.value?.duration ?? payload.value?.duration ?? 0
  })

  const position = computed(() => Math.min(state.value.position, duration.value || state.value.position))

  /**
   * Whether the transport should be showing "pause".
   *
   * Buffering counts as playing: the listener asked for sound and has not
   * paused, so flipping the button to "play" mid-stall would be a lie they
   * would try to correct by pressing it.
   */
  const playing = computed(() => (
    state.value.status === 'playing'
    || state.value.status === 'loading'
    || state.value.status === 'buffering'
  ))

  /** The current stream is waiting on bytes that have not arrived yet. */
  const buffering = computed(() => state.value.status === 'buffering')

  const outcome = computed(() => state.value.quality)

  /**
   * The badge beside the clock.
   *
   * A stream is described by what *arrived*, not by what was asked for. The badge
   * only turns amber when the account was the reason: a song that simply has no
   * tape master is the normal case across most of a catalogue, and flagging it
   * would teach the listener to ignore the one warning they can act on.
   */
  const qualityBadge = computed(() => {
    const stream = outcome.value
    if (!stream)
      return null
    return {
      label: findQualityTier(stream.tiers, stream.delivered, stream.deliveredTierId)?.label
        ?? t(`player.quality.levels.${stream.delivered}`),
      // Only a plan shortfall is worth a warning; the tier sheet states the other
      // two plainly, because the catalogue decided them, not the listener.
      degraded: isActionableShortfall(stream.shortfall),
    }
  })

  const statusText = computed(() => {
    if (failure.value)
      return t('player.failed')
    if (!hasTrack.value)
      return t('player.hint')
    // "Buffering" says the stream stalled mid-song, which is a different thing
    // from "loading" (nothing has started yet) and worth its own word.
    if (state.value.status === 'buffering')
      return t('player.buffering')
    if (busy.value || state.value.status === 'loading')
      return t('player.loading')
    if (state.value.status === 'error')
      return t('player.failed')
    return artist.value || t('player.unknownArtist')
  })

  const cover = computed(() => {
    if (coverFailed.value)
      return undefined
    return currentTrack.value?.artwork ?? payload.value?.artwork ?? undefined
  })

  /** Source label for the provider the song came from; empty when there is none. */
  const providerLabel = computed(() => {
    if (!hasTrack.value)
      return ''
    return isProviderId(provider.value) ? t(`musicProviders.${provider.value}.name`) : provider.value
  })

  /**
   * Where this track's chorus starts, as a fraction of its duration.
   *
   * A provider reports the hook as an absolute position in seconds — that is the
   * one thing every platform can agree on — while a seek bar works in ratios. The
   * conversion happens here, once, so the bar never divides by a duration that
   * might still be 0 while the stream is loading.
   */
  const hookRatio = computed(() => {
    if (!highlight.value || duration.value <= 0)
      return null
    return Math.min(Math.max(highlight.value.at / duration.value, 0), 1)
  })

  /* ---- controls --------------------------------------------------------- */

  function togglePlayback(): void {
    if (!hasTrack.value || failure.value)
      return
    // A finished track resumes as a replay rather than a no-op pause of silence.
    if (state.value.status === 'ended') {
      seek(0)
      void resume()
      return
    }
    void toggle()
  }

  /**
   * The clock sample the overlay interpolates from.
   *
   * The audio element stays in this window; only a timestamp, a duration, and a
   * play flag cross to the lyrics renderer.
   */
  function publishClock(): void {
    if (!import.meta.client)
      return
    const track = currentTrack.value ?? payload.value
    if (!track)
      return
    window.quickplay?.lyrics.clock({
      provider: track.provider,
      id: track.id,
      name: track.name,
      position: state.value.position,
      duration: state.value.duration > 0 ? state.value.duration : Math.max(track.duration ?? 0, 0),
      playing: state.value.status === 'playing',
      at: Date.now(),
    })
  }

  watch(
    () => [state.value.activeId, state.value.status, state.value.position, state.value.duration] as const,
    () => publishClock(),
  )

  /* ---- lyrics ----------------------------------------------------------- */

  /** Whether the lyrics card is on screen, so this button can read as a switch. */
  const lyricsOpen = ref(false)
  /** A locked card cannot be clicked, so the capsule button is what unlocks it. */
  const lyricsLocked = ref(false)

  const lyricsLabel = computed(() => {
    if (lyricsOpen.value && lyricsLocked.value)
      return t('player.lyrics.unlock')
    if (lyricsOpen.value)
      return t('player.lyrics.close')
    return t('player.lyrics.open')
  })

  /**
   * Opens the lyrics card, closes it, or unlocks it.
   *
   * A locked card can unlock itself when the pointer is on its own control. This
   * button does the same, and a second press, once it is unlocked, closes it.
   */
  function onLyrics(): void {
    const lyrics = window.quickplay?.lyrics
    if (!lyrics)
      return
    if (lyricsOpen.value && lyricsLocked.value) {
      lyrics.lock(false)
      return
    }
    lyrics.toggle()
  }

  /* ---- loading a track -------------------------------------------------- */

  async function load(next: PlayPayload): Promise<void> {
    const current = currentTrack.value
    const same = (payload.value !== null
      && payload.value.id === next.id
      && payload.value.provider === next.provider)
      || (current !== null && current.id === next.id && current.provider === next.provider)

    // `PLAYER_TRACK` also arrives after a page reload, so an already-live song
    // must not restart from the top of its stream. Picking it again in search is
    // a resume — the listener asked for that song, not for its first second. The
    // hook point still has to be fetched: a reloaded page has no marker yet.
    if (same && (state.value.status === 'playing' || state.value.status === 'loading')) {
      if (!highlight.value)
        void refreshHighlight(next.provider, next.id)
      return
    }
    if (same && state.value.status === 'paused') {
      await resume()
      return
    }

    payload.value = next
    coverFailed.value = false
    failure.value = false
    busy.value = true
    // The previous song's hook must not be drawn over the new one's bar while the
    // platform is still answering; a stale marker is worse than none.
    highlight.value = null
    try {
      const ok = await playTrackPayload(next)
      failure.value = !ok
      // Ask the platform what this track can stream at, so the picker can show
      // every tier (locks and plans included) before anything is switched. The
      // hook point rides along: it needs a lyric/detail round trip of its own, so
      // it must never hold up playback.
      if (ok) {
        await Promise.all([
          refreshTiers(next.id, next.provider),
          refreshHighlight(next.provider, next.id),
        ])
      }
    }
    catch {
      failure.value = true
    }
    finally {
      busy.value = false
    }
  }

  /**
   * Follows the queue when it moves on its own.
   *
   * Auto-advance happens inside the engine, so nothing here runs at the moment a
   * song ends. The snapshot names the track now playing, which is the trigger:
   * everything the pill paints per song — the hook, the tier menu, the payload a
   * reload is answered from — has to move to it, or the second song would be
   * drawn with the first one's title and chorus mark.
   */
  watch(() => state.value.activeId, (id) => {
    const track = currentTrack.value
    if (!track || id === null)
      return
    if (payload.value !== null && payload.value.id === track.id && payload.value.provider === track.provider)
      return
    // The list the session started with is kept: it is what the play mode walks,
    // so a reload answered from this payload must not shrink the queue back to
    // the one song that happens to be playing.
    const queue = payload.value?.queue
    const position = queue?.findIndex(row => row.id === track.id && row.provider === track.provider) ?? -1
    payload.value = {
      provider: track.provider,
      id: track.id,
      name: track.name,
      artist: track.artist,
      album: track.album,
      duration: track.duration,
      artwork: track.artwork,
      ...(queue && position >= 0 ? { queue, index: position } : {}),
    }
    coverFailed.value = false
    failure.value = false
    highlight.value = null
    void refreshHighlight(track.provider, track.id)
    void refreshTiers(track.id, track.provider)
    // The host replays `PLAYER_TRACK` on a reload or a re-show; without this it
    // would still answer with the song that was picked, and the capsule would
    // restart from the top of the queue.
    bridge?.follow(payload.value)
  })

  /* ---- bridge ----------------------------------------------------------- */

  const bridge = import.meta.client ? window.quickplay?.player : undefined
  const lyricsBridge = import.meta.client ? window.quickplay?.lyrics : undefined

  const offLyricsState = lyricsBridge?.onState((incoming) => {
    lyricsOpen.value = incoming.open
    lyricsLocked.value = incoming.locked
  })

  // Handlers are registered before `ready()` is called below, so nothing the main
  // process sends in reply can be dropped. Without that ordering a shortcut
  // pressed while the page was hydrating would show an empty pill.
  const offTrack = bridge?.onTrack((incoming) => {
    void load(incoming)
  })

  const offShown = bridge?.onShown(() => options.onShown())

  const offHidden = bridge?.onHidden(() => options.onHidden())

  onMounted(() => {
    // Handlers exist from here on, so announcing readiness cannot lose a reply.
    bridge?.ready()
    // The overlay may already be up from its own shortcut. Ask for that state,
    // and push a clock so a paused song is not a blank card.
    lyricsBridge?.sync()
    publishClock()
  })

  onScopeDispose(() => {
    offTrack?.()
    offShown?.()
    offHidden?.()
    offLyricsState?.()
  })

  /**
   * The downloaded part of the track, as ratios of its duration.
   *
   * Converted here rather than in the bar for the same reason as the hook: the
   * engine speaks seconds, a bar paints fractions, and the division needs the
   * one duration the capsule already agrees on. Segments outside the known
   * duration are clamped, because a provider that under-reported its length
   * would otherwise draw a fill wider than the rail.
   */
  const bufferedSegments = computed(() => {
    const total = duration.value
    if (total <= 0)
      return []
    return state.value.buffered.map((range) => {
      const start = Math.min(Math.max(range.start / total, 0), 1)
      const end = Math.min(Math.max(range.end / total, start), 1)
      return { start, width: end - start }
    }).filter(segment => segment.width > 0.001)
  })

  return {
    payload,
    hasTrack,
    title,
    artist,
    provider,
    providerLabel,
    statusText,
    duration,
    position,
    buffering,
    bufferedSegments,
    playing,
    failure,
    busy,
    cover,
    coverFailed,
    hookRatio,
    qualityBadge,
    lyricsOpen,
    lyricsLocked,
    lyricsLabel,
    onLyrics,
    togglePlayback,
    /* transport, straight through to the engine */
    state,
    seekTo: seek,
    next,
    previous,
    resume,
    /* quality */
    tiers,
    accountMembership,
    refreshTiers,
    request,
    setQuality,
    /* volume */
    volume,
    volumeTier,
    setVolume,
    toggleMuted,
    nudgeVolume,
    /* play mode */
    mode,
    cycleMode,
  }
}

export type PlayerCapsuleSession = ReturnType<typeof usePlayerCapsule>

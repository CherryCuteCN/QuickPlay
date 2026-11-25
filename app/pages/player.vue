<script setup lang="ts">
import gsap from 'gsap'
import { VOLUME_STEP } from '@quickplay/player'
import { compareAudioQuality, type AudioQuality } from '@quickplay/providers'
import type { PlayPayload } from '#shared/player'
import { motionReduced } from '~/utils/motion'
import { lockedReasonKey, sortTiers, tierDetail } from '~/utils/quality'
import { playTrackPayload, usePlayer } from '~/composables/usePlayer'

definePageMeta({ layout: 'player' })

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
  quality,
  setQuality,
  volume: level,
  volumeTier,
  setVolume,
  toggleMuted,
  nudgeVolume,
} = usePlayer()

const payload = shallowRef<PlayPayload | null>(null)
const failure = ref(false)
const busy = ref(false)

const pill = ref<HTMLElement | null>(null)
const rail = ref<HTMLElement | null>(null)

/** While the pointer is on the rail the bar previews the target, not the playhead. */
const scrubbing = ref(false)
const scrubRatio = ref(0)

const coverFailed = ref(false)

const title = computed(() => payload.value?.name || t('player.empty'))
const artist = computed(() => payload.value?.artist ?? '')
const provider = computed(() => payload.value?.provider ?? 'qqmusic')
const hasTrack = computed(() => payload.value !== null)

const duration = computed(() => {
  const live = state.value.duration
  if (live > 0)
    return live
  return payload.value?.duration ?? 0
})

const position = computed(() => Math.min(state.value.position, duration.value || state.value.position))

const ratio = computed(() => {
  if (scrubbing.value)
    return scrubRatio.value
  if (duration.value <= 0)
    return 0
  return Math.min(Math.max(position.value / duration.value, 0), 1)
})

const playing = computed(() => state.value.status === 'playing' || state.value.status === 'loading')

const outcome = computed(() => state.value.quality)

/**
 * The badge beside the clock.
 *
 * A stream is described by what *arrived*, not by what was asked for: a free
 * account that selected lossless is hearing 320 kbps, and the badge has to say
 * so. When the delivered rung is below the request the badge carries a warning
 * tone instead of pretending the setting took effect.
 *
 * The capsule names the canonical rung ("Lossless"), not the platform's own tier
 * string ("SQ 无损 FLAC"): that string belongs in the sheet, where there is room
 * to list every tier beside its bitrate and plan. On the pill the chip sits
 * beside the source tag, so it stays as short as the level allows.
 */
const qualityBadge = computed(() => {
  const live = outcome.value
  if (!live)
    return null
  return {
    label: t(`player.quality.levels.${live.delivered}`),
    degraded: compareAudioQuality(live.delivered, live.requested) < 0,
  }
})

const statusText = computed(() => {
  if (failure.value)
    return t('player.failed')
  if (!hasTrack.value)
    return t('player.hint')
  if (busy.value || state.value.status === 'loading')
    return t('player.loading')
  if (state.value.status === 'error')
    return t('player.failed')
  return artist.value || t('player.unknownArtist')
})

const elapsed = computed(() => formatTime(scrubbing.value ? scrubRatio.value * duration.value : position.value))
const total = computed(() => (duration.value > 0 ? formatTime(duration.value) : ''))

const cover = computed(() => {
  if (coverFailed.value)
    return undefined
  return payload.value?.artwork ?? undefined
})

/** Source label for the provider the song came from; empty when there is none. */
const providerLabel = computed(() => {
  if (!hasTrack.value)
    return ''
  return provider.value === 'qqmusic' ? t('search.providers.qqmusic') : provider.value
})

/* ---- panels ------------------------------------------------------------- */

/**
 * Which panel is expanded under the row, if any.
 *
 * One slot for both panels on purpose: the window only grows by the height of
 * whatever is open, and allowing two at once would either clip the second or
 * demand a taller cap for a menu nobody looks at together. Opening one closes
 * the other.
 */
const panel = ref<'quality' | 'volume' | null>(null)
const sheetEl = ref<HTMLElement | null>(null)
/** Every tier this track has, best first, each with its plan and lock state. */
const sheetTiers = computed(() => sortTiers(tiers.value))

/**
 * The selected preference, mirrored into a ref.
 *
 * `quality.get()` is a plain getter, so a level picked from the sheet (or from
 * another window) would not repaint the button until the next resolution. This
 * subscription keeps the label honest in between.
 */
const selectedLevel = ref<AudioQuality>(quality.get())
quality.subscribe((next) => {
  selectedLevel.value = next
})

/** The label the button shows before anything has resolved. */
const currentLabel = computed(() => qualityBadge.value?.label ?? t(`player.quality.levels.${selectedLevel.value}`))

/** Percentage for the slider and the level readout beside it. */
const volumePercent = computed(() => Math.round(level.value.volume * 100))

/** Icon for the current level; mute swaps in the crossed speaker. */
const VOLUME_ICONS = {
  muted: 'i-lucide-volume-x',
  low: 'i-lucide-volume-1',
  medium: 'i-lucide-volume-2',
  high: 'i-lucide-volume-2',
} as const
const volumeIcon = computed(() => VOLUME_ICONS[volumeTier.value])

/** The collapsed pill height; must match `CAPSULE_HEIGHT` in the host. */
const PILL_HEIGHT = 84

/**
 * The range's value, 0..100.
 *
 * A computed rather than a plain ref so the slider always reads the shared
 * level: dragging writes back through `setVolume`, while a change from another
 * window or the OS panel flows in the other direction.
 */
const volumeInput = computed({
  get: () => volumePercent.value,
  set(value: number) {
    if (!Number.isFinite(value))
      return
    setVolume(value / 100)
  },
})

function togglePanel(next: 'quality' | 'volume'): void {
  if (!hasTrack.value)
    return
  if (panel.value === next) {
    panel.value = null
    return
  }
  panel.value = next
  // The tier menu is per song, so the first open for a track still has to fetch
  // it; volume needs nothing.
  if (next === 'quality' && sheetTiers.value.length === 0 && payload.value)
    void refreshTiers(payload.value.id)
}

function closeSheet(): void {
  panel.value = null
}

/**
 * Tells the host how tall the capsule needs to be.
 *
 * The window is the pill, so a panel cannot overflow it — the window has to
 * grow. Measured after paint because the tier list only exists once rendered;
 * the host clamps the result to the display, so a long list cannot push the pill
 * off screen.
 */
async function syncHeight(): Promise<void> {
  const bridge = window.quickplay?.player
  if (!bridge)
    return
  await nextTick()
  const sheet = sheetEl.value
  bridge.resize(panel.value !== null && sheet ? PILL_HEIGHT + sheet.scrollHeight : PILL_HEIGHT)
}

watch(panel, () => {
  if (import.meta.client)
    void syncHeight()
})

watch(sheetTiers, () => {
  if (import.meta.client && panel.value === 'quality')
    void syncHeight()
})

async function pick(entry: { quality: AudioQuality, reachable: boolean }): Promise<void> {
  if (!entry.reachable)
    return
  panel.value = null
  await setQuality(entry.quality)
}

/** Label for a locked row: why it is locked, or nothing when it is playable. */
function lockText(entry: Parameters<typeof lockedReasonKey>[0]): string | null {
  const key = lockedReasonKey(entry, accountMembership.value)
  return key ? t(key) : null
}

function planText(entry: Parameters<typeof sortTiers>[0][number]): string | null {
  return entry.membership === 'free' ? null : t(`player.quality.plans.${entry.membership}`)
}

/**
 * Whether a row is the stream that is playing right now.
 *
 * Compares the platform tier id, not the shared rung: QQ ships several masters
 * on one rung (SQ and Hi-Res both read as lossless-ish), and matching by rung
 * would light up two rows at once.
 */
function isCurrent(entry: Parameters<typeof sortTiers>[0][number]): boolean {
  const delivered = outcome.value?.deliveredTierId
  if (delivered)
    return entry.id === delivered
  return entry.quality === outcome.value?.delivered
}

/* ---- playback ----------------------------------------------------------- */

function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0)
    return '0:00'
  const whole = Math.floor(seconds)
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`
}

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

function onKey(event: KeyboardEvent): void {
  if (event.key === 'Escape') {
    event.preventDefault()
    if (panel.value !== null) {
      closeSheet()
      return
    }
    window.quickplay?.player.hide()
    return
  }
  if (event.key === ' ' && event.target === document.body) {
    event.preventDefault()
    togglePlayback()
  }
  // Up/Down trim the level the way they do in any media app. Scoped to the
  // document body so they never fight a focused slider: the seek bar and the
  // volume slider both own the arrow keys while they have focus.
  if ((event.key === 'ArrowUp' || event.key === 'ArrowDown') && event.target === document.body) {
    if (!hasTrack.value)
      return
    event.preventDefault()
    nudgeVolume(event.key === 'ArrowUp' ? VOLUME_STEP : -VOLUME_STEP)
  }
}

/** Maps a pointer position on the rail to 0..1, clamped to the track. */
function ratioAt(clientX: number): number {
  const el = rail.value
  if (!el)
    return 0
  const box = el.getBoundingClientRect()
  if (box.width <= 0)
    return 0
  return Math.min(Math.max((clientX - box.left) / box.width, 0), 1)
}

function beginScrub(event: PointerEvent): void {
  if (!hasTrack.value || duration.value <= 0)
    return
  ;(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId)
  scrubbing.value = true
  scrubRatio.value = ratioAt(event.clientX)
}

function moveScrub(event: PointerEvent): void {
  if (!scrubbing.value)
    return
  scrubRatio.value = ratioAt(event.clientX)
}

function endScrub(event: PointerEvent): void {
  if (!scrubbing.value)
    return
  const target = ratioAt(event.clientX) * duration.value
  scrubbing.value = false
  seek(Math.max(target, 0))
}

function nudge(delta: number): void {
  if (duration.value <= 0)
    return
  seek(Math.min(Math.max(position.value + delta, 0), duration.value))
}

function hide(): void {
  window.quickplay?.player.hide()
}

function entrance(): void {
  const el = pill.value
  if (!el)
    return
  if (motionReduced()) {
    gsap.set(el, { autoAlpha: 1, scale: 1 })
    return
  }
  gsap.killTweensOf(el)
  // The pill grows out of the Dock edge. It only scales (origin at the bottom),
  // never translates: the window is exactly the capsule, so anything pushed past
  // its bounds would be clipped mid-tween.
  gsap.fromTo(el, {
    autoAlpha: 0,
    scale: 0.9,
  }, {
    autoAlpha: 1,
    scale: 1,
    duration: 0.34,
    ease: 'power3.out',
    force3D: false,
    clearProps: 'transform',
  })
}

function departure(): void {
  // A hidden window stops painting, so any open panel has to be gone before the
  // exit plays; otherwise the next open would start as a tall window with no
  // content.
  panel.value = null
  const el = pill.value
  if (!el)
    return
  if (motionReduced()) {
    gsap.set(el, { autoAlpha: 0 })
    return
  }
  gsap.killTweensOf(el)
  gsap.to(el, { autoAlpha: 0, scale: 0.94, duration: 0.16, ease: 'power2.in', force3D: false })
}

async function load(next: PlayPayload): Promise<void> {
  const same = payload.value !== null
    && payload.value.id === next.id
    && payload.value.provider === next.provider

  // `PLAYER_TRACK` also arrives after a page reload, so an already-live song
  // must not restart from the top of its stream. Picking it again in search is
  // a resume — the listener asked for that song, not for its first second.
  if (same && (state.value.status === 'playing' || state.value.status === 'loading'))
    return
  if (same && state.value.status === 'paused') {
    await resume()
    return
  }

  payload.value = next
  coverFailed.value = false
  failure.value = false
  busy.value = true
  panel.value = null
  try {
    const ok = await playTrackPayload(next)
    failure.value = !ok
    // Ask the platform what this track can stream at, so the picker can show
    // every tier (locks and plans included) before anything is switched.
    if (ok)
      await refreshTiers(next.id)
  }
  catch {
    failure.value = true
  }
  finally {
    busy.value = false
  }
}

const bridge = import.meta.client ? window.quickplay?.player : undefined

// Handlers are registered before this point, so announcing readiness here means
// nothing sent in reply can be dropped. Without it a shortcut pressed while the
// page was hydrating would show an empty pill.
const offTrack = bridge?.onTrack((incoming) => {
  void load(incoming)
})

const offShown = bridge?.onShown(() => {
  entrance()
})

const offHidden = bridge?.onHidden(() => {
  departure()
})

onMounted(() => {
  window.addEventListener('keydown', onKey, true)
  const el = pill.value
  // Hide before the first paint so the window never flashes the pill at full
  // opacity for a frame; the entrance runs when the main process says it is up.
  // Reduced motion skips it, or a missed cue would leave the capsule invisible.
  if (el)
    gsap.set(el, motionReduced() ? { autoAlpha: 1 } : { autoAlpha: 0, scale: 0.9 })
  // Handlers exist from here on, so announcing readiness cannot lose a reply.
  bridge?.ready()
})

onScopeDispose(() => {
  offTrack?.()
  offShown?.()
  offHidden?.()
  window.removeEventListener('keydown', onKey, true)
  if (pill.value)
    gsap.killTweensOf(pill.value)
})
</script>

<template>
  <div class="qp-player-stage">
    <div
      ref="pill"
      class="qp-capsule"
      :class="[playing ? 'is-playing' : '', hasTrack ? 'has-track' : 'is-empty', panel !== null ? 'is-sheeting' : '']"
    >
      <div class="qp-capsule-tint" aria-hidden="true">
        <img v-if="cover" :src="cover" alt="" draggable="false" decoding="async">
      </div>

      <div class="qp-capsule-row">
        <span class="qp-capsule-cover">
          <img
            v-if="cover"
            :src="cover"
            alt=""
            draggable="false"
            decoding="async"
            @error="coverFailed = true"
          >
          <UIcon v-else name="i-lucide-music" class="qp-capsule-cover-icon" aria-hidden="true" />
        </span>

        <span class="qp-capsule-copy">
          <span class="qp-capsule-headline">
            <span class="qp-capsule-title">{{ title }}</span>
            <!-- Source and level are one cluster, hugging the title. Pushing
                 either of them toward the transport made a short title look
                 stranded and turned the level chip into a stray button. -->
            <span v-if="hasTrack" class="qp-capsule-tags">
              <span v-if="providerLabel" class="qp-capsule-badge">
                <span class="qp-capsule-mark" aria-hidden="true">
                  <QQIcon v-if="provider === 'qqmusic'" />
                </span>
                <span>{{ providerLabel }}</span>
              </span>
              <button
                type="button"
                class="qp-capsule-quality"
                :class="qualityBadge?.degraded ? 'is-degraded' : ''"
                :aria-label="t('player.quality.open')"
                :aria-expanded="panel === 'quality'"
                @click="togglePanel('quality')"
              >
                {{ currentLabel }}
              </button>
            </span>
          </span>
          <span class="qp-capsule-meta">
            <span class="qp-capsule-artist">{{ statusText }}</span>
            <!-- The clock belongs with the track text: the seek bar stays a bare
                 line so it can hug the bottom edge without a row of its own. -->
            <template v-if="hasTrack && total">
              <span class="qp-capsule-sep" aria-hidden="true">·</span>
              <span class="qp-capsule-clock">{{ elapsed }} / {{ total }}</span>
            </template>
          </span>
        </span>

        <span class="qp-capsule-controls">
          <button
            type="button"
            class="qp-capsule-button"
            :aria-label="t('player.previous')"
            :disabled="!hasTrack"
            @click="previous()"
          >
            <UIcon name="i-lucide-skip-back" class="qp-capsule-icon" />
          </button>
          <button
            type="button"
            class="qp-capsule-button is-primary"
            :aria-label="playing ? t('player.pause') : t('player.play')"
            :disabled="!hasTrack || failure"
            @click="togglePlayback"
          >
            <UIcon
              :name="playing ? 'i-lucide-pause' : 'i-lucide-play'"
              class="qp-capsule-icon"
              :class="playing ? '' : 'is-play'"
            />
          </button>
          <button
            type="button"
            class="qp-capsule-button"
            :aria-label="t('player.next')"
            :disabled="!hasTrack"
            @click="next()"
          >
            <UIcon name="i-lucide-skip-forward" class="qp-capsule-icon" />
          </button>
          <!-- Only once a track exists: the icon is derived from the saved level,
               which the prerendered HTML cannot know — rendering it before
               hydration would mismatch. An empty pill has nothing to trim
               anyway. -->
          <button
            v-if="hasTrack"
            type="button"
            class="qp-capsule-button"
            :aria-label="t('player.volume.open')"
            :aria-expanded="panel === 'volume'"
            @click="togglePanel('volume')"
          >
            <UIcon :name="volumeIcon" class="qp-capsule-icon" />
          </button>
          <button
            type="button"
            class="qp-capsule-button is-quiet"
            :aria-label="t('player.close')"
            @click="hide"
          >
            <UIcon name="i-lucide-x" class="qp-capsule-icon" />
          </button>
        </span>
      </div>

      <div
        ref="rail"
        class="qp-capsule-seek"
        :class="scrubbing ? 'is-scrubbing' : ''"
        role="slider"
        :aria-label="t('player.progress')"
        :aria-valuemin="0"
        :aria-valuemax="Math.round(duration)"
        :aria-valuenow="Math.round(scrubbing ? scrubRatio * duration : position)"
        :aria-valuetext="`${elapsed} / ${total || '0:00'}`"
        :aria-disabled="hasTrack ? undefined : 'true'"
        :tabindex="hasTrack ? 0 : -1"
        @pointerdown="beginScrub"
        @pointermove="moveScrub"
        @pointerup="endScrub"
        @pointercancel="endScrub"
        @keydown.left.prevent="nudge(-5)"
        @keydown.right.prevent="nudge(5)"
      >
        <span class="qp-capsule-track" aria-hidden="true">
          <span class="qp-capsule-fill" :style="{ transform: `scaleX(${ratio})` }" />
        </span>
        <span class="qp-capsule-thumb" :style="{ left: `${ratio * 100}%` }" aria-hidden="true" />
        <span v-if="scrubbing" class="qp-capsule-bubble" :style="{ left: `${ratio * 100}%` }" aria-hidden="true">
          {{ elapsed }}
        </span>
      </div>

      <!-- The tier menu. Every platform tier is listed, including the ones this
           account cannot stream: a locked row with its plan beside it explains
           the limit, while a hidden row just looks like the platform is broken. -->
      <div
        v-if="panel === 'quality'"
        ref="sheetEl"
        class="qp-capsule-sheet"
        role="dialog"
        :aria-label="t('player.quality.title')"
        @click.self="closeSheet"
      >
        <div class="qp-capsule-sheet-head">
          <span class="qp-capsule-sheet-title">{{ t('player.quality.title') }}</span>
          <button
            type="button"
            class="qp-capsule-sheet-close"
            :aria-label="t('player.quality.close')"
            @click="closeSheet"
          >
            <UIcon name="i-lucide-x" class="qp-capsule-icon" />
          </button>
        </div>

        <ul v-if="sheetTiers.length > 0" class="qp-capsule-tiers" role="listbox">
          <li v-for="entry in sheetTiers" :key="entry.id" role="presentation">
            <button
              type="button"
              role="option"
              class="qp-capsule-tier"
              :class="[entry.reachable ? '' : 'is-locked', isCurrent(entry) ? 'is-current' : '']"
              :aria-selected="isCurrent(entry)"
              :aria-disabled="entry.reachable ? undefined : 'true'"
              @click="pick(entry)"
            >
              <span class="qp-capsule-tier-copy">
                <span class="qp-capsule-tier-name">{{ entry.label }}</span>
                <span class="qp-capsule-tier-detail">
                  {{ tierDetail(entry) }}
                  <template v-if="lockText(entry)">
                    · {{ lockText(entry) }}
                  </template>
                </span>
              </span>
              <span
                v-if="planText(entry)"
                class="qp-capsule-tier-plan"
                :data-plan="entry.membership"
              >
                <UIcon
                  :name="entry.reachable ? 'i-lucide-crown' : 'i-lucide-lock'"
                  class="qp-capsule-tier-plan-icon"
                  aria-hidden="true"
                />
                {{ planText(entry) }}
              </span>
              <UIcon
                v-else-if="isCurrent(entry)"
                name="i-lucide-check"
                class="qp-capsule-tier-check"
                aria-hidden="true"
              />
            </button>
          </li>
        </ul>
        <p v-else class="qp-capsule-sheet-note">
          {{ t('player.quality.empty') }}
        </p>

        <p v-if="qualityBadge?.degraded" class="qp-capsule-sheet-note">
          {{ t('player.quality.degraded', {
            requested: t(`player.quality.levels.${outcome?.requested}`),
            delivered: t(`player.quality.levels.${outcome?.delivered}`),
          }) }}
        </p>
      </div>

      <!-- The level slider. It trims QuickPlay's own stream, so the machine's
           output volume stays where the room needs it — that separation is the
           whole point of this control. -->
      <div
        v-else-if="panel === 'volume'"
        ref="sheetEl"
        class="qp-capsule-sheet"
        role="group"
        :aria-label="t('player.volume.title')"
        @click.self="closeSheet"
      >
        <div class="qp-capsule-sheet-head">
          <span class="qp-capsule-sheet-title">{{ t('player.volume.title') }}</span>
          <button
            type="button"
            class="qp-capsule-sheet-close"
            :aria-label="t('player.volume.close')"
            @click="closeSheet"
          >
            <UIcon name="i-lucide-x" class="qp-capsule-icon" />
          </button>
        </div>

        <div class="qp-capsule-volume">
          <button
            type="button"
            class="qp-capsule-volume-mute"
            :class="level.muted ? 'is-muted' : ''"
            :aria-label="level.muted ? t('player.volume.unmute') : t('player.volume.mute')"
            :aria-pressed="level.muted"
            @click="toggleMuted()"
          >
            <UIcon :name="volumeIcon" class="qp-capsule-icon" />
          </button>

          <!-- A native range: it already handles drag, click-to-jump, and every
               keyboard and assistive-technology contract, which a painted track
               would have to reimplement badly. Styling is in `player.css`. -->
          <input
            v-model.number="volumeInput"
            type="range"
            class="qp-capsule-volume-range"
            min="0"
            max="100"
            step="1"
            :aria-label="t('player.volume.level')"
            :aria-valuetext="`${volumePercent}%`"
            :style="{ '--qp-level': `${volumePercent}%` }"
          >
          <span class="qp-capsule-volume-value">{{ volumePercent }}%</span>
        </div>

        <p class="qp-capsule-sheet-note">
          {{ t('player.volume.hint') }}
        </p>
      </div>
    </div>
  </div>
</template>

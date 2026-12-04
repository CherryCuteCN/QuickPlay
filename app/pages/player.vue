<script setup lang="ts">
/**
 * The player capsule.
 *
 * Composition only. The playback session (track, bridge, chorus hook, lyrics
 * toggle) comes from `usePlayerCapsule`; the drawer's window resizing from
 * `useCapsuleDrawer`; the seek bar's three positions from `useCapsuleSeek`; the tier
 * sheet's honesty rules from `useQualitySheet`. What stays here is what genuinely
 * belongs to *this* window: the entrance and exit tweens, the keys, and the layout.
 */

import gsap from 'gsap'
import { VOLUME_STEP } from '@quickplay/player'
import type { QualityOffer } from '@quickplay/providers'
import { motionReduced } from '~/utils/motion'
import { usePlayerCapsule } from '~/composables/usePlayerCapsule'
import { useCapsuleDrawer } from '~/composables/useCapsuleDrawer'
import { useCapsuleSeek } from '~/composables/useCapsuleSeek'
import { useQualitySheet } from '~/composables/useQualitySheet'

definePageMeta({ layout: 'player' })

const { t } = useI18n()

/** Glyph per play mode. The four modes are one cycle and the glyph is the whole
 *  state readout: an arrow into a wall means "play in order, then stop", a bare
 *  repeat arrow means "loop the queue", the same arrow with a `1` means "loop this
 *  song", and the crossed arrows mean "shuffle". That cycle order is what makes it
 *  readable without a menu. */
const MODE_ICONS = {
  order: 'i-lucide-list-ordered',
  all: 'i-lucide-repeat',
  one: 'i-lucide-repeat-1',
  shuffle: 'i-lucide-shuffle',
} as const

const pill = ref<HTMLElement | null>(null)

const session = usePlayerCapsule({
  onShown: () => entrance(),
  onHidden: () => departure(),
})

const {
  state,
  hasTrack,
  title,
  provider,
  providerLabel,
  statusText,
  duration,
  position,
  playing,
  buffering,
  bufferedSegments,
  failure,
  cover,
  coverFailed,
  hookRatio,
  lyricsOpen,
  lyricsLocked,
  lyricsLabel,
  onLyrics,
  togglePlayback,
  next,
  previous,
  seekTo,
  volume,
  volumeTier,
  setVolume,
  toggleMuted,
  nudgeVolume,
  mode,
  cycleMode,
  accountMembership,
  refreshTiers,
  payload,
  tiers,
} = session

/* ---- drawer -------------------------------------------------------------- */

const seek = useCapsuleSeek({
  duration: () => duration.value,
  position: () => position.value,
  hasTrack: () => hasTrack.value,
  seek: seekTo,
})

const drawer = useCapsuleDrawer({
  enabled: () => hasTrack.value,
  onCover: () => seek.clearPreview(),
  onOpen: (which) => {
    // The tier menu is per song, so the first open for a track still has to fetch
    // it; volume needs nothing.
    if (which === 'quality' && tiers.value.length === 0 && payload.value)
      void refreshTiers(payload.value.id, payload.value.provider)
  },
})

const {
  panel,
  drawerOpen,
  toggle: togglePanel,
  close: closeSheet,
  onSheetEnter,
  onSheetLeave,
  remeasure,
  collapseNow,
  reopen,
} = drawer

/* ---- quality sheet ------------------------------------------------------- */

const quality = useQualitySheet(session)

/* ---- derived copy -------------------------------------------------------- */

function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0)
    return '0:00'
  const whole = Math.floor(seconds)
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`
}

const elapsed = computed(() => formatTime(
  seek.scrubbing.value ? seek.previewRatio.value * duration.value : position.value,
))
const total = computed(() => (duration.value > 0 ? formatTime(duration.value) : ''))
const previewTime = computed(() => formatTime(seek.previewRatio.value * duration.value))

/**
 * Whether the pointer is close enough to the chorus mark that the bubble can name
 * it.
 *
 * The window is a fraction of the bar rather than a time: the mark is 2px wide, and
 * requiring a pixel-exact hover would make it undiscoverable. Two percent of the
 * rail is roughly a thumb's width on the pill.
 */
const nearHook = computed(() => {
  if (hookRatio.value === null)
    return false
  return Math.abs(seek.previewRatio.value - hookRatio.value) <= 0.02
})

const modeIcon = computed(() => MODE_ICONS[mode.value])
/** Spoken label, so the button announces the mode it is in. */
const modeLabel = computed(() => t(`player.mode.modes.${mode.value}`))
/** Whether the control should sit forward: any mode but plain order was chosen. */
const modeActive = computed(() => mode.value !== 'order')

/** Percentage for the slider and the level readout beside it. */
const volumePercent = computed(() => Math.round(volume.value.volume * 100))

/* ---- entrance and exit --------------------------------------------------- */

function entrance(): void {
  // A fresh entrance (including the replay after a page reload) can no longer be
  // mid-departure.
  reopen()
  const el = pill.value
  if (!el)
    return
  if (motionReduced()) {
    gsap.set(el, { autoAlpha: 1, scale: 1 })
    return
  }
  gsap.killTweensOf(el)
  // The pill grows out of the Dock edge. It only scales (origin at the bottom),
  // never translates: the window is exactly the capsule, so anything pushed past its
  // bounds would be clipped mid-tween.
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
  collapseNow()
  // A hidden window stops receiving pointer events, so the hover it was tracking
  // would otherwise be frozen and reappear under a fresh pill.
  seek.clearPreview()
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

/** Hides the capsule; playback keeps running. */
function hide(): void {
  window.quickplay?.player.hide()
}

/* ---- pickers ------------------------------------------------------------- */

/** A tier pick is a statement about this song, so the sheet closes first. */
async function pick(entry: QualityOffer): Promise<void> {
  closeSheet()
  await quality.pick(entry)
}

async function followPlatform(): Promise<void> {
  closeSheet()
  await quality.followPlatform()
}

/* ---- keys ---------------------------------------------------------------- */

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
  // Up/Down trim the level the way they do in any media app. Scoped to the document
  // body so they never fight a focused slider: the seek bar and the volume slider
  // both own the arrow keys while they have focus.
  if ((event.key === 'ArrowUp' || event.key === 'ArrowDown') && event.target === document.body) {
    if (!hasTrack.value)
      return
    event.preventDefault()
    nudgeVolume(event.key === 'ArrowUp' ? VOLUME_STEP : -VOLUME_STEP)
  }
}

/* ---- lifecycle ----------------------------------------------------------- */

// The rows only exist once the platform answers, so the drawer has to grow a second
// time when the list lands under an already-open shell.
watch(quality.sheetTiers, () => {
  remeasure()
})

onMounted(() => {
  window.addEventListener('keydown', onKey, true)
  const el = pill.value
  // Hide before the first paint so the window never flashes the pill at full
  // opacity for a frame; the entrance runs when the main process says it is up.
  // Reduced motion skips it, or a missed cue would leave the capsule invisible.
  if (el)
    gsap.set(el, motionReduced() ? { autoAlpha: 1 } : { autoAlpha: 0, scale: 0.9 })
})

onScopeDispose(() => {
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
      :data-provider="hasTrack ? provider : undefined"
      :class="[playing ? 'is-playing' : '', hasTrack ? 'has-track' : 'is-empty', drawerOpen ? 'is-sheeting' : '']"
    >
      <div class="qp-capsule-tint" aria-hidden="true">
        <!-- Cross-faded, not swapped: the halo is the track's colour, so a hard cut
             between two covers flashes the whole pill. -->
        <Transition name="qp-tint">
          <img v-if="cover" :key="cover" :src="cover" alt="" draggable="false" decoding="async">
        </Transition>
      </div>

      <div class="qp-capsule-row">
        <CapsuleTrack
          :cover="cover"
          :title="title"
          :has-track="hasTrack"
          :provider="provider"
          :provider-label="providerLabel"
          :quality-label="quality.currentLabel.value"
          :quality-degraded="quality.badgeDegraded.value"
          :quality-open="panel === 'quality'"
          :status-text="statusText"
          :elapsed="elapsed"
          :total="total"
          @cover-error="coverFailed = true"
          @open-quality="togglePanel('quality')"
        />

        <CapsuleControls
          :has-track="hasTrack"
          :playing="playing"
          :failure="failure"
          :volume-tier="volumeTier"
          :mode-icon="modeIcon"
          :mode-label="modeLabel"
          :mode-active="modeActive"
          :volume-open="panel === 'volume'"
          :lyrics-open="lyricsOpen"
          :lyrics-locked="lyricsLocked"
          :lyrics-label="lyricsLabel"
          @previous="previous()"
          @toggle-playback="togglePlayback"
          @next="next()"
          @cycle-mode="cycleMode()"
          @open-volume="togglePanel('volume')"
          @lyrics="onLyrics"
          @hide="hide"
        />
      </div>

      <CapsuleSeek
        :ratio="seek.ratio.value"
        :buffered="bufferedSegments"
        :buffering="buffering"
        :scrubbing="seek.scrubbing.value"
        :hook-ratio="hookRatio"
        :previewing="seek.previewing.value"
        :preview-ratio="seek.previewRatio.value"
        :near-hook="nearHook"
        :preview-time="previewTime"
        :elapsed="elapsed"
        :total="total"
        :duration="duration"
        :position="position"
        :has-track="hasTrack"
        @begin="seek.begin"
        @move="seek.move"
        @hover="seek.hover"
        @leave="seek.leave"
        @end="seek.end"
        @nudge="seek.nudge"
      />

      <!-- One drawer, two faces. The tier menu and the level slider never coexist: a
           single window slot means the pill grows by exactly the open panel's height.
           Swapping them cross-fades in place (the leaving face is taken out of the flow
           by `qp-sheet-leave-active`), so a switch never splits the pill between two
           half-height panels and never leaves a blank gap either. -->
      <Transition name="qp-sheet" @enter="onSheetEnter" @leave="onSheetLeave">
        <CapsuleQualitySheet
          v-if="panel === 'quality'"
          key="quality"
          :entries="quality.sheetTiers.value"
          :provider="payload?.provider ?? 'qqmusic'"
          :following="quality.followingPlatform.value"
          :delivered-tier-id="state.quality?.deliveredTierId ?? null"
          :delivered-quality="state.quality?.delivered"
          :held="accountMembership"
          :shortfall="quality.shortfallText.value"
          @pick="pick"
          @follow="followPlatform"
          @close="closeSheet"
        />
        <CapsuleVolumeSheet
          v-else-if="panel === 'volume'"
          key="volume"
          :percent="volumePercent"
          :muted="volume.value.muted"
          :tier="volumeTier"
          @update:percent="percent => setVolume(percent / 100)"
          @toggle-mute="toggleMuted()"
          @close="closeSheet"
        />
      </Transition>
    </div>
  </div>
</template>

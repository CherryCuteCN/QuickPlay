<script setup lang="ts">
/**
 * The lyric overlay.
 *
 * Composition only, after the split: the host bridge (clock samples, sheet loading,
 * type size, lock) from `useLyricOverlay`; what the card is showing from
 * `useLyricCard`; the playhead's own clock from `useLyricClock`; and the per-frame
 * rendering from `useLyricMotion`. This file keeps the things that are true only of
 * *this* window: the entrance and exit tweens, the keys, the dots pulse, and the
 * layout.
 *
 * The frame loop is the one part that stays hand-ordered, because the order is the
 * behaviour: paint the playhead, advance the sweep, let the pan follow it, ease the
 * rows, then draw the arc and the breath.
 */

import gsap from 'gsap'
import type { LyricPlayhead } from '@quickplay/lyrics'
import { timelineFromLyrics } from '@quickplay/lyrics'
import { motionReduced } from '~/utils/motion'
import { hasGap, wheelDelta, type LyricRows } from '~/utils/lyrics-motion'
import { useLyricOverlay } from '~/composables/useLyricOverlay'
import { useLyricCard } from '~/composables/useLyricCard'
import { useLyricClock } from '~/composables/useLyricClock'
import { useLyricMotion } from '~/composables/useLyricMotion'
import { ensureLyricFace } from '~/utils/lyric-face-file'

definePageMeta({ layout: 'lyrics' })

const { t } = useI18n()

const card = ref<HTMLElement | null>(null)
const viewport = ref<HTMLElement | null>(null)
const hero = ref<HTMLElement | null>(null)
const dots = ref<HTMLElement | null>(null)

/** The rows the frame loop writes to, registered by `LyricsLine`. */
const rows: LyricRows = { line: null, translation: null, romanization: null }

const overlay = useLyricOverlay({
  fetchSheet: (provider, songId) => {
    const fetchSheet = window.quickplay?.lyric?.sheet
    if (!fetchSheet)
      return Promise.resolve(null)
    return fetchSheet(provider, songId).then(sheet => sheet ?? null)
  },
  onShown: () => entrance(),
  onHidden: () => {
    // A hidden card has no pointer on it, so the next entrance starts cold rather than
    // flashing its chrome for a frame.
    hot.value = false
    departure()
  },
})

const { clock, lines, status, fontSize, display, faceStack, locked, hot, duration, stepFont, setLocked, hide } = overlay

/* ---- what the card shows ------------------------------------------------- */

/** The playhead the template renders. Only written when the structure changes. */
const playhead = shallowRef<LyricPlayhead>(timelineFromLyrics([]).stateAt(0))

const lyricCard = useLyricCard({ clock, lines, status, duration, playhead, display })

/* ---- the overlay's own clock --------------------------------------------- */

const lyricClock = useLyricClock({ clock, status, timeline: lyricCard.timeline, playhead })

/* ---- per-frame rendering ------------------------------------------------- */

const motion = useLyricMotion({
  mode: () => lyricCard.mode.value,
  fontSize: () => fontSize.value,
  frameDelta: lyricClock.delta,
  seconds: lyricClock.seconds,
  head: lyricClock.head,
  paint: lyricClock.paint,
  rows,
  hero: () => hero.value,
})

/** Whether a space belongs between each token and the next. */
const gaps = computed(() => lyricCard.tokens.value.map((_, index) => hasGap(lyricCard.tokens.value, index)))

/* ---- frame loop ---------------------------------------------------------- */

let frame = 0

function tick(stamp: number): void {
  lyricClock.beginFrame(stamp)
  motion.tick()
  frame = requestAnimationFrame(tick)
}

/* ---- the dots pulse ------------------------------------------------------ */

let dotsTween: gsap.core.Tween | undefined
/** Set while the card is leaving, so an unmount does not restart the pulse. */
let leaving = false

function startDots(): void {
  const el = dots.value
  if (!el || leaving)
    return
  const marks = el.querySelectorAll('span')
  gsap.killTweensOf(marks)
  if (motionReduced() || marks.length === 0) {
    gsap.set(marks, { autoAlpha: 1, y: 0 })
    return
  }
  dotsTween = gsap.to(Array.from(marks), {
    keyframes: [
      { autoAlpha: 0.28, y: -3, duration: 0.42 },
      { autoAlpha: 1, y: 0, duration: 0.42 },
    ],
    stagger: 0.14,
    repeat: -1,
    ease: 'sine.inOut',
    force3D: false,
  })
}

function stopDots(): void {
  dotsTween?.kill()
  dotsTween = undefined
  const el = dots.value
  if (el)
    gsap.killTweensOf(el.querySelectorAll('span'))
}

/* ---- entrance and exit --------------------------------------------------- */

function entrance(): void {
  leaving = false
  const el = card.value
  if (!el)
    return
  if (motionReduced()) {
    gsap.set(el, { autoAlpha: 1, scale: 1, y: 0 })
    return
  }
  gsap.killTweensOf(el)
  gsap.fromTo(el, { autoAlpha: 0, scale: 0.96, y: 8 }, {
    autoAlpha: 1,
    scale: 1,
    y: 0,
    duration: 0.34,
    ease: 'power3.out',
    force3D: false,
    clearProps: 'transform',
  })
}

function departure(): void {
  leaving = true
  stopDots()
  const el = card.value
  if (!el)
    return
  if (motionReduced()) {
    gsap.set(el, { autoAlpha: 0 })
    return
  }
  gsap.killTweensOf(el)
  gsap.to(el, { autoAlpha: 0, scale: 0.98, y: 6, duration: 0.16, ease: 'power2.in', force3D: false })
}

/* ---- keys and panning ---------------------------------------------------- */

function onKey(event: KeyboardEvent): void {
  if (event.key !== 'Escape')
    return
  event.preventDefault()
  hide()
}

function onWheel(event: WheelEvent): void {
  const delta = wheelDelta(event, rows.line?.clientWidth ?? 0)
  if (!motion.overflow.value || delta === 0)
    return
  event.preventDefault()
  motion.panBy(delta)
}

/* ---- reactivity ---------------------------------------------------------- */

// A new sheet changes the timeline under an unchanged playhead, and the status flip to
// `ready` is what lets the clock publish at all. Both have to land, so the watcher covers
// the pair: `lines` is assigned a statement before `status`, so watching only the lines
// would see a clock that is still `loading` and publish nothing.
watch([lines, status], () => {
  lyricClock.invalidate()
  lyricClock.paint()
})

// A new line: clear the pan and the arc before it paints, then measure and place it
// once the words are actually in the DOM.
watch(lyricCard.frameIndex, () => {
  motion.resetForLine()
  void nextTick(() => {
    motion.seat()
  })
})

watch([() => display.value.showTranslation, () => display.value.showRomanization], () => {
  void nextTick(motion.reseat)
})

// A new type size or face changes every glyph's advance and the row's viewport width,
// so the cache is rebuilt and the rows are re-placed rather than eased into place. The
// window is resized with the type by the main process, so the follow picks the new pair
// up here rather than waiting for a resize it will not get.
//
// A face the app has not painted before may still be loading when this runs, and the
// measurement would then be taken against the fallback's metrics. Waiting for the
// *specific* face is what makes the re-seat land on the real one: `document.fonts.ready`
// only settles the loads already queued, so a file registered a moment later would
// still be missing from that promise's reckoning.
watch([fontSize, faceStack], () => {
  void nextTick(async () => {
    await ensureLyricFace()
    motion.reseat()
    await document.fonts?.ready
    motion.measure()
    motion.follow()
  })
})

// Phase can already be `dots` when the sheet arrives (an intro), so watching the phase
// alone would miss the first indicator. The mode is what is mounted.
watch(lyricCard.mode, (next) => {
  if (next !== 'dots')
    stopDots()
  void nextTick(() => {
    if (next === 'dots')
      startDots()
  })
})

/**
 * Re-measure whenever the card's own size changes.
 *
 * The follow reads cached widths, so anything that resizes the card without changing
 * the line — the main process growing the window with the type size, a display change,
 * a user drag — would leave the cache stale and the follow pointing at the wrong place.
 * A resize observer is the only reliable signal for all three, and it fires rarely
 * enough to re-measure inline.
 */
let resizeWatch: ResizeObserver | undefined

onMounted(() => {
  window.addEventListener('keydown', onKey, true)
  const el = card.value
  if (el)
    gsap.set(el, motionReduced() ? { autoAlpha: 1 } : { autoAlpha: 0, y: 8, scale: 0.96 })
  // A late font load changes every glyph's advance without changing the line, so the
  // first measurement after a line arrives can be a frame early. The installed font file
  // is registered first and then waited for, so the measurement lands on the real face
  // rather than on whatever the family list fell back to for that first frame.
  void ensureLyricFace().then(() => document.fonts?.ready).then(() => {
    motion.measure()
    motion.follow()
  })
  if (el && typeof ResizeObserver !== 'undefined') {
    resizeWatch = new ResizeObserver(() => {
      motion.measure()
      motion.follow()
    })
    resizeWatch.observe(el)
    if (viewport.value)
      resizeWatch.observe(viewport.value)
  }
  frame = requestAnimationFrame(tick)
  overlay.ready()
})

onScopeDispose(() => {
  resizeWatch?.disconnect()
  resizeWatch = undefined
  if (!import.meta.client)
    return
  window.removeEventListener('keydown', onKey, true)
  cancelAnimationFrame(frame)
  stopDots()
  if (card.value)
    gsap.killTweensOf(card.value)
})
</script>

<template>
  <div class="qp-lyrics-stage">
    <article
      ref="card"
      class="qp-lyrics-card"
      :class="{ 'is-locked': locked, 'is-hot': hot }"
    >
      <button
        v-if="locked"
        type="button"
        class="qp-lyrics-button qp-lyrics-unlock"
        :aria-label="t('lyrics.unlock')"
        @click="setLocked(false)"
      >
        <UIcon name="i-lucide-lock-open" class="qp-lyrics-icon" />
      </button>

      <LyricsChrome
        :song-name="lyricCard.songName.value"
        :font-size="fontSize"
        @step="stepFont"
        @lock="setLocked(true)"
        @close="hide"
      />

      <div
        class="qp-lyrics-copy"
        :style="{ fontSize: `${fontSize}px`, fontFamily: faceStack || undefined }"
      >
        <div
          ref="viewport"
          class="qp-lyrics-viewport"
          :class="{ 'is-overflow': motion.overflow.value, 'is-dragging': motion.dragging.value }"
          @pointerdown="motion.onPanDown($event, viewport)"
          @pointermove="motion.onPanMove"
          @pointerup="motion.onPanUp($event, viewport)"
          @pointercancel="motion.onPanUp($event, viewport)"
          @wheel="onWheel"
        >
          <div ref="hero" class="qp-lyrics-hero">
            <Transition name="qp-lyrics-swap">
              <LyricsLine
                v-if="lyricCard.mode.value === 'line'"
                :key="lyricCard.frameIndex.value"
                :frame-index="lyricCard.frameIndex.value"
                :tokens="lyricCard.tokens.value"
                :glyphs="lyricCard.glyphs.value"
                :gaps="gaps"
                :translation="lyricCard.translation.value"
                :romanization="lyricCard.romanization.value"
                :rows="rows"
              />
              <div
                v-else-if="lyricCard.mode.value === 'dots'"
                key="dots"
                ref="dots"
                class="qp-lyrics-dots"
                aria-hidden="true"
              >
                <span /><span /><span />
              </div>
              <p v-else key="message" class="qp-lyrics-message">
                {{ lyricCard.message.value }}
              </p>
            </Transition>
          </div>
        </div>
      </div>

      <p class="qp-lyrics-sr" aria-live="polite">
        {{ lyricCard.spoken.value }}
      </p>
    </article>
  </div>
</template>

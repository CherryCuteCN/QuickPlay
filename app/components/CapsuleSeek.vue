<script setup lang="ts">
/**
 * The capsule's seek bar.
 *
 * A rail with the played fill, the chorus mark, a ghost of the pointer's target,
 * the thumb, and a time bubble. The rail measures itself, because pointer geometry
 * belongs with the element; which position means what lives in `useCapsuleSeek`,
 * because three of them (playing, scrubbing, hovering) have to stay distinguishable
 * and mixing them is the bug this bar exists to avoid.
 */

const props = defineProps<{
  /** What is playing, 0..1. */
  ratio: number
  /**
   * The downloaded part of the track, as `{ start, width }` fractions of 0..1.
   *
   * A list rather than one value because a seek into unbuffered track leaves a
   * second stretch: the bar has to show both the stretch behind the playhead and
   * the one ahead of it, with the hole between them visible.
   */
  buffered: readonly { start: number, width: number }[]
  /** The stream is waiting on bytes; the buffered edge gets a pulse. */
  buffering: boolean
  scrubbing: boolean
  /** Where the chorus starts, or null when the platform declares none. */
  hookRatio: number | null
  previewing: boolean
  /** What the pointer is over, 0..1 — never the playhead. */
  previewRatio: number
  /** True when the pointer is close enough to the chorus mark to name it. */
  nearHook: boolean
  previewTime: string
  elapsed: string
  total: string
  duration: number
  position: number
  hasTrack: boolean
}>()

const emit = defineEmits<{
  begin: [ratio: number]
  move: [ratio: number]
  hover: [ratio: number]
  leave: []
  end: [ratio: number, stillOver: boolean]
  nudge: [delta: number]
}>()

const { t } = useI18n()

const rail = ref<HTMLElement | null>(null)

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

/** Whether a client position is still over the rail, used when a drag ends. */
function overRail(clientX: number): boolean {
  const el = rail.value
  if (!el)
    return false
  const box = el.getBoundingClientRect()
  return clientX >= box.left && clientX <= box.right
}

function canSeek(): boolean {
  return props.hasTrack && props.duration > 0
}

function onDown(event: PointerEvent): void {
  if (!canSeek())
    return
  ;(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId)
  emit('begin', ratioAt(event.clientX))
}

function onMove(event: PointerEvent): void {
  if (!canSeek())
    return
  // The idle pointer previews its own target too, so the bubble follows the cursor
  // across the bar whether or not a button is down.
  emit('move', ratioAt(event.clientX))
}

/** Touch has no hover: the bubble belongs to the drag only, and leaves with it. */
function onEnter(event: PointerEvent): void {
  if (event.pointerType === 'touch')
    return
  emit('hover', ratioAt(event.clientX))
}

function onEnd(event: PointerEvent): void {
  if (!props.scrubbing)
    return
  // A drag can end anywhere on screen. Pointer capture suppresses the boundary
  // events for its duration, so hover is re-derived here: released past the bar's
  // end the bubble has nothing left to point at. Touch has no hover to come back
  // to, so lifting the finger dismisses it for good.
  const stillOver = event.pointerType !== 'touch' && overRail(event.clientX)
  // Seek to where the pointer is, not to the last recorded ratio: a release that
  // never moved still has a position, and it may not be the one the drag started on.
  emit('end', ratioAt(event.clientX), stillOver)
}
</script>

<template>
  <div
    ref="rail"
    class="qp-capsule-seek"
    :class="[scrubbing ? 'is-scrubbing' : '', buffering ? 'is-buffering' : '']"
    role="slider"
    :aria-label="t('player.progress')"
    :aria-valuemin="0"
    :aria-valuemax="Math.round(duration)"
    :aria-valuenow="Math.round(ratio * duration)"
    :aria-valuetext="`${elapsed} / ${total || '0:00'}`"
    :aria-disabled="hasTrack ? undefined : 'true'"
    :tabindex="hasTrack ? 0 : -1"
    @pointerdown="onDown"
    @pointerenter="onEnter"
    @pointermove="onMove"
    @pointerleave="emit('leave')"
    @pointerup="onEnd"
    @pointercancel="onEnd"
    @keydown.left.prevent="emit('nudge', -5)"
    @keydown.right.prevent="emit('nudge', 5)"
  >
    <span class="qp-capsule-track" aria-hidden="true">
      <!-- Downloaded but not yet played. Drawn under the fill so the two never
           compete: the fill names the playhead, this names how much runway is
           left, and the gap between them is exactly what "buffering" means. -->
      <span
        v-for="(segment, index) in buffered"
        :key="index"
        class="qp-capsule-buffered"
        :style="{ left: `${segment.start * 100}%`, width: `${segment.width * 100}%` }"
      />
      <span class="qp-capsule-fill" :style="{ transform: `scaleX(${ratio})` }" />
    </span>
    <!-- The chorus start: one dot on the bar, which is the whole feature. A circle
         rather than a line — a line on a 3px track reads as a seam in the bar, a dot
         reads as a landmark to aim at. It has no hit area of its own: clicking it
         seeks like any other point on the rail. -->
    <span
      v-if="hookRatio !== null"
      class="qp-capsule-hook"
      :style="{ left: `${hookRatio * 100}%` }"
      aria-hidden="true"
    />
    <!-- A quiet ghost of the target under the pointer, so the bar answers before the
         click. It never moves the playhead: the fill and the thumb keep showing what
         is actually playing. -->
    <span
      class="qp-capsule-hover"
      :style="{ left: `${previewRatio * 100}%`, opacity: previewing && !scrubbing ? 1 : 0 }"
      aria-hidden="true"
    />
    <span class="qp-capsule-thumb" :style="{ left: `${ratio * 100}%` }" aria-hidden="true" />
    <!-- The time bubble rides the pointer, so it fades in place instead of appearing
         above the bar out of nowhere. Clamped to the rail's own ends: a bubble half
         outside the capsule would be clipped by the window, so near either edge it
         stops and reads fully instead of hanging off the bar. Hovering the chorus
         mark trades the bare time for the time *and* its name, so the mark explains
         itself on the one surface that has room. -->
    <Transition name="qp-bubble">
      <span
        v-if="previewing"
        class="qp-capsule-bubble"
        :class="nearHook ? 'is-hook' : ''"
        :style="{ left: `clamp(24px, ${previewRatio * 100}%, calc(100% - 24px))` }"
        aria-hidden="true"
      >
        <template v-if="nearHook">
          <span class="qp-capsule-bubble-label">{{ t('player.highlight') }}</span>
          <span class="qp-capsule-bubble-time">{{ previewTime }}</span>
        </template>
        <template v-else>
          {{ previewTime }}
        </template>
      </span>
    </Transition>
  </div>
</template>

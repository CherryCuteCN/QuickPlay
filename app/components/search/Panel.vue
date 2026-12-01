<script setup lang="ts">
/**
 * The collapsible shell the search sheet opens inside.
 *
 * A height transition rather than `max-height` or a transform: the pill is its own
 * window, and the host measures the page to size it, so the panel has to occupy
 * real height for the window to grow. `max-height` on a fixed cap would make the
 * easing run at the wrong speed on a tall sheet; animating the measured height
 * keeps the motion the same regardless of how much content there is.
 *
 * Closing snaps instead of tweening. The palette is hidden immediately after a
 * reset and a hidden renderer stops running animation frames, so a tween would
 * be cut off mid-flight and the next open would start from whatever height it
 * froze at.
 */

const props = defineProps<{
  open: boolean
}>()

/** Matched to the CSS transition duration below. */
const PANEL_MS = 260

const panel = ref<HTMLElement | null>(null)
let frame = 0
let timer: ReturnType<typeof setTimeout> | undefined

function clearTimers(): void {
  cancelAnimationFrame(frame)
  if (timer !== undefined) {
    clearTimeout(timer)
    timer = undefined
  }
}

function settle(el: HTMLElement): void {
  el.style.transition = ''
  el.style.height = 'auto'
}

function expand(el: HTMLElement, from: number): void {
  if (motionReduced()) {
    settle(el)
    return
  }
  const to = el.scrollHeight
  if (Math.abs(to - from) < 1) {
    settle(el)
    return
  }
  el.style.transition = 'none'
  el.style.height = `${from}px`
  // Force the start height to be committed, or the two writes collapse into one
  // style recalculation and no transition runs at all.
  void el.offsetHeight
  frame = requestAnimationFrame(() => {
    frame = requestAnimationFrame(() => {
      el.style.transition = ''
      el.style.height = `${to}px`
      timer = setTimeout(() => {
        timer = undefined
        if (panel.value === el)
          settle(el)
      }, PANEL_MS + 40)
    })
  })
}

function collapse(el: HTMLElement): void {
  clearTimers()
  el.style.transition = 'none'
  el.style.height = '0px'
}

watch(() => props.open, (open) => {
  if (!import.meta.client)
    return
  const el = panel.value
  if (!el)
    return
  if (!open) {
    collapse(el)
    return
  }
  const from = el.getBoundingClientRect().height
  void nextTick(() => {
    if (panel.value === el)
      expand(el, from)
  })
})

onScopeDispose(clearTimers)
</script>

<template>
  <div ref="panel" class="qp-search-panel">
    <div v-if="open" class="qp-search-sheet">
      <slot />
    </div>
  </div>
</template>

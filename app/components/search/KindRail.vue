<script setup lang="ts">
/**
 * The kind rail: three tabs on a sliding indicator.
 *
 * The indicator is an absolutely positioned bar moved with GSAP rather than a
 * border on the current tab, so switching kinds slides one control instead of
 * repainting two. Its first placement is a jump (nothing should slide in from the
 * left edge) and every hop after that animates, unless motion is reduced.
 */

import gsap from 'gsap'
import type { SearchKind } from '#shared/search'
import { searchKindTabs } from '~/utils/search-icons'
import { motionReduced } from '~/utils/motion'

const props = defineProps<{
  kind: SearchKind
  /** Count shown on the current tab while the first batch is loading. */
  badge: string
}>()

const emit = defineEmits<{ select: [kind: SearchKind] }>()

const { kindLabel } = useSearchDisplay()

const track = ref<HTMLElement | null>(null)
const indicator = ref<HTMLElement | null>(null)
/** False until the indicator has been placed once, so its first move is a jump. */
let placed = false

function moveIndicator(animate: boolean): void {
  const marker = indicator.value
  const trackEl = track.value
  if (!marker || !trackEl)
    return
  const current = trackEl.querySelector<HTMLElement>('[aria-selected="true"]')
  if (!current)
    return
  current.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  const trackBox = trackEl.getBoundingClientRect()
  const box = current.getBoundingClientRect()
  const next = {
    x: box.left - trackBox.left,
    y: box.top - trackBox.top,
    width: box.width,
    height: box.height,
  }
  const tween = animate && placed && !motionReduced()
  placed = true
  if (!tween) {
    gsap.killTweensOf(marker)
    gsap.set(marker, { ...next, autoAlpha: 1 })
    return
  }
  gsap.to(marker, {
    ...next,
    autoAlpha: 1,
    duration: 0.32,
    ease: 'power3.out',
    overwrite: 'auto',
    force3D: false,
  })
}

// A badge arriving grows the current tab, so the indicator has to re-measure.
watch([() => props.kind, () => props.badge], () => {
  // Drop the remembered placement when the rail remounts through a reset, so the
  // next open starts with a jump rather than a slide from the old position.
  void nextTick(() => moveIndicator(true))
})

watch(track, (el, _, onCleanup) => {
  if (!el)
    return
  const observer = new ResizeObserver(() => {
    moveIndicator(true)
  })
  observer.observe(el)
  onCleanup(() => {
    observer.disconnect()
  })
})

onMounted(() => {
  // A late font load changes the tab widths, so the first placement waits for it.
  void document.fonts.ready.then(() => moveIndicator(false))
})

onScopeDispose(() => {
  placed = false
  if (indicator.value)
    gsap.killTweensOf(indicator.value)
})
</script>

<template>
  <div class="qp-search-rail" role="tablist" :aria-label="$t('search.kindsLabel')">
    <div ref="track" class="qp-search-track">
      <span ref="indicator" class="qp-search-rail-indicator" />
      <button
        v-for="tab in searchKindTabs"
        :key="tab.id"
        type="button"
        role="tab"
        class="qp-search-kind"
        :class="kind === tab.id ? 'is-current' : ''"
        :aria-selected="kind === tab.id"
        @mousedown.prevent
        @click="emit('select', tab.id)"
      >
        <UIcon :name="tab.icon" class="qp-search-kind-icon" />
        <span>{{ kindLabel(tab.id) }}</span>
        <span v-if="kind === tab.id && badge" class="qp-search-kind-count">{{ badge }}</span>
      </button>
    </div>
  </div>
</template>

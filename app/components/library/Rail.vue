<script setup lang="ts">
/**
 * The shelf rail: three tabs on a sliding indicator.
 *
 * The same shape as the search palette's rail, and for the same reason — one
 * moving control reads as "same list, different filter" in a way three repainted
 * tabs never do. The first placement jumps; every hop after it animates.
 *
 * A playlist opened on top of the shelves disables the rail rather than hiding
 * it: the tabs stay where they were, so closing the playlist puts the listener
 * back exactly where they were browsing.
 */

import gsap from 'gsap'
import type { LibrarySection } from '#shared/library'
import { libraryShelves } from '~/utils/library-icons'
import { motionReduced } from '~/utils/motion'

const props = defineProps<{
  shelf: LibrarySection
  disabled: boolean
}>()

const emit = defineEmits<{ select: [section: LibrarySection] }>()

const { t } = useI18n()

const track = ref<HTMLElement | null>(null)
const indicator = ref<HTMLElement | null>(null)
let placed = false

function moveIndicator(animate: boolean): void {
  const marker = indicator.value
  const trackEl = track.value
  if (!marker || !trackEl)
    return
  const current = trackEl.querySelector<HTMLElement>('[aria-selected="true"]')
  if (!current)
    return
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
    duration: 0.3,
    ease: 'power3.out',
    overwrite: 'auto',
    force3D: false,
  })
}

watch(() => props.shelf, () => {
  void nextTick(() => moveIndicator(true))
})

watch(track, (el, _, onCleanup) => {
  if (!el)
    return
  const observer = new ResizeObserver(() => moveIndicator(true))
  observer.observe(el)
  onCleanup(() => observer.disconnect())
})

onMounted(() => {
  void document.fonts.ready.then(() => moveIndicator(false))
})

onScopeDispose(() => {
  placed = false
  if (indicator.value)
    gsap.killTweensOf(indicator.value)
})
</script>

<template>
  <div class="qp-lib-rail" role="tablist" :aria-label="t('library.shelvesLabel')">
    <div ref="track" class="qp-lib-track">
      <span ref="indicator" class="qp-lib-rail-indicator" aria-hidden="true" />
      <button
        v-for="item in libraryShelves"
        :key="item.id"
        type="button"
        role="tab"
        class="qp-lib-tab"
        :class="shelf === item.id ? 'is-current' : ''"
        :aria-selected="shelf === item.id"
        :disabled="disabled"
        @mousedown.prevent
        @click="emit('select', item.id)"
      >
        <UIcon :name="item.icon" class="qp-lib-tab-icon" />
        <span>{{ t(item.labelKey) }}</span>
      </button>
    </div>
  </div>
</template>

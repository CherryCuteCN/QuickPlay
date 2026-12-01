<script setup lang="ts">
/**
 * The result well: the rows, the empty/loading note, and the footer.
 *
 * Owns the two scroll behaviours, because both are about this element:
 * the `IntersectionObserver` that asks for the next batch as the sentinel comes
 * into view, and the "keep filling" check that runs after a batch lands so a
 * short list does not leave the well half empty with more pages available.
 */

import type { SearchHit } from '#shared/search'
import type { SearchStatus } from '~/composables/useSearchPalette'

const props = defineProps<{
  hits: SearchHit[]
  status: SearchStatus
  active: number
  pending: boolean
  paging: boolean
  hasMore: boolean
  total: number
}>()

const emit = defineEmits<{
  accept: [index: number]
  hover: [index: number]
  more: []
}>()

const { t } = useI18n()
const { formatCount } = useSearchDisplay()

const list = ref<HTMLElement | null>(null)
const sentinel = ref<HTMLElement | null>(null)

const showList = computed(() => props.hits.length > 0)

const progressLabel = computed(() => {
  if (!showList.value || props.pending || props.total <= 0)
    return ''
  return t('search.progress', {
    shown: formatCount(props.hits.length, 'standard'),
    total: formatCount(props.total, 'standard'),
  })
})

const note = computed(() => {
  if (props.status === 'error')
    return t('search.failed')
  if (props.status === 'empty')
    return t('search.empty')
  return t('search.loading')
})

const noteIcon = computed(() => {
  if (props.status === 'error')
    return 'i-lucide-wifi-off'
  if (props.status === 'empty')
    return 'i-lucide-search-x'
  return ''
})

/** Asks for the next batch when the well still has room for one. */
function continueBatch(): void {
  const root = list.value
  const el = sentinel.value
  if (!root || !el || !props.hasMore || props.paging || props.status === 'loading')
    return
  const rootBox = root.getBoundingClientRect()
  const box = el.getBoundingClientRect()
  if (box.top <= rootBox.bottom + 96)
    emit('more')
}

let moreObserver: IntersectionObserver | undefined

watch(sentinel, (el) => {
  moreObserver?.disconnect()
  moreObserver = undefined
  const root = list.value
  if (!el || !root)
    return
  moreObserver = new IntersectionObserver((entries) => {
    if (entries.some(entry => entry.isIntersecting))
      emit('more')
  }, { root, rootMargin: '96px' })
  moreObserver.observe(el)
})

// A batch landing can still leave the sentinel below the fold; fill once more so
// an ordinary window never shows a wall of empty space before its first scroll.
watch(() => props.hits.length, () => {
  void nextTick(() => continueBatch())
})

// Arrow keys and PageDown move the cursor without a pointer, so the row it lands
// on has to be brought into view by hand.
watch(() => props.active, (index) => {
  if (!import.meta.client)
    return
  document.getElementById(`qp-hit-${index}`)?.scrollIntoView({ block: 'nearest' })
})

onScopeDispose(() => {
  moreObserver?.disconnect()
  moreObserver = undefined
})
</script>

<template>
  <div class="qp-search-well">
    <div v-if="!showList" class="qp-search-note">
      <span v-if="!noteIcon" class="qp-search-spin qp-search-spin-lg" />
      <UIcon v-else :name="noteIcon" class="qp-search-note-icon" />
      <p>{{ note }}</p>
    </div>
    <ul
      v-else
      id="qp-search-list"
      ref="list"
      role="listbox"
      class="qp-search-list"
      :class="pending ? 'is-pending' : ''"
      :aria-label="t('search.label')"
    >
      <SearchResultRow
        v-for="(hit, index) in hits"
        :key="hit.id"
        :hit="hit"
        :index="index"
        :order="index"
        :active="index === active"
        @accept="emit('accept', $event)"
        @hover="emit('hover', $event)"
      />
      <li v-if="hasMore" ref="sentinel" class="qp-search-sentinel" aria-hidden="true" />
    </ul>
    <div v-if="showList" class="qp-search-foot">
      <span class="qp-search-hint">{{ t('search.hint') }}</span>
      <span v-if="progressLabel" class="qp-search-count">{{ progressLabel }}</span>
      <button
        v-if="hasMore"
        type="button"
        class="qp-search-more"
        :disabled="paging"
        @mousedown.prevent
        @click="emit('more')"
      >
        <span v-if="paging" class="qp-search-spin" />
        <span>{{ paging ? t('search.loadingMore') : t('search.more') }}</span>
      </button>
    </div>
  </div>
</template>

<script setup lang="ts">
/**
 * The list well: rows, the empty/loading/error note, and the footer.
 *
 * Owns the two scroll behaviours, both of which are about this element: the
 * `IntersectionObserver` that asks for the next page as the sentinel comes into
 * view, and the "keep filling" check that runs after a page lands so a short
 * list does not sit half empty with more pages available.
 *
 * Two lists share it — the shelf and an opened playlist — because both are the
 * same shape of problem. Which one is painting is the parent's business.
 */

import type { LibraryPlaylistRow, LibrarySong } from '#shared/library'
import type { LibraryStatus } from '~/composables/useLibraryPanel'

const props = defineProps<{
  songs: LibrarySong[]
  playlists: LibraryPlaylistRow[]
  status: LibraryStatus
  active: number
  pending: boolean
  paging: boolean
  hasMore: boolean
  total: number
  /** False when the platform needs a session; the note then says "sign in". */
  signedIn: boolean
  /** Whether the shelf is this device's own history rather than the platform's. */
  journal: boolean
}>()

const emit = defineEmits<{
  accept: [index: number]
  hover: [index: number]
  open: [row: LibraryPlaylistRow]
  catalog: [song: LibrarySong, kind: 'artist' | 'album', name: string, id?: string]
  more: []
}>()

const { t, locale } = useI18n()

const list = ref<HTMLElement | null>(null)
const sentinel = ref<HTMLElement | null>(null)

const hasRows = computed(() => props.songs.length > 0 || props.playlists.length > 0)
const rowCount = computed(() => props.songs.length + props.playlists.length)

const note = computed(() => {
  if (!props.signedIn)
    return { icon: 'i-lucide-log-in', text: t('library.signIn') }
  if (props.status === 'error')
    return { icon: 'i-lucide-wifi-off', text: t('library.failed') }
  if (props.status === 'empty')
    return { icon: 'i-lucide-list-x', text: t('library.empty') }
  return { icon: '', text: t('library.loading') }
})

const progress = computed(() => {
  if (!hasRows.value || props.pending || props.total <= 0)
    return ''
  const format = new Intl.NumberFormat(locale.value, { maximumFractionDigits: 0 })
  return t('library.progress', { shown: format.format(rowCount.value), total: format.format(props.total) })
})

/**
 * The row at `index`, whichever list it belongs to.
 *
 * Songs and playlists never mix in one answer — a shelf carries one or the
 * other — so the index is unambiguous, and the cursor can move over both with a
 * single counter.
 */
function songAt(index: number): LibrarySong | undefined {
  return props.songs[index]
}

function playlistAt(index: number): LibraryPlaylistRow | undefined {
  return props.playlists[index - props.songs.length]
}

function acceptRow(index: number): void {
  const playlist = playlistAt(index)
  if (playlist) {
    emit('open', playlist)
    return
  }
  emit('accept', index)
}

function continuePage(): void {
  const root = list.value
  const el = sentinel.value
  if (!root || !el || !props.hasMore || props.paging || props.status === 'loading')
    return
  const rootBox = root.getBoundingClientRect()
  const box = el.getBoundingClientRect()
  if (box.top <= rootBox.bottom + 120)
    emit('more')
}

let observer: IntersectionObserver | undefined

watch(sentinel, (el) => {
  observer?.disconnect()
  observer = undefined
  const root = list.value
  if (!el || !root)
    return
  observer = new IntersectionObserver((entries) => {
    if (entries.some(entry => entry.isIntersecting))
      emit('more')
  }, { root, rootMargin: '120px' })
  observer.observe(el)
})

watch(rowCount, () => {
  void nextTick(() => continuePage())
})

watch(() => props.active, (index) => {
  if (!import.meta.client)
    return
  document.getElementById(`qp-lib-${index}`)?.scrollIntoView({ block: 'nearest' })
})

onScopeDispose(() => {
  observer?.disconnect()
  observer = undefined
})
</script>

<template>
  <div class="qp-lib-well">
    <div v-if="!hasRows" class="qp-lib-note" :data-state="status">
      <span v-if="!note.icon" class="qp-lib-spin qp-lib-spin-lg" />
      <UIcon v-else :name="note.icon" class="qp-lib-note-icon" />
      <p>{{ note.text }}</p>
      <p v-if="!signedIn" class="qp-lib-note-hint">{{ t('library.signInHint') }}</p>
    </div>

    <ul
      v-else
      id="qp-lib-list"
      ref="list"
      class="qp-lib-list"
      :class="pending ? 'is-pending' : ''"
      :aria-label="t('library.listLabel')"
    >
      <LibraryRow
        v-for="(song, index) in songs"
        :key="`s-${song.provider}-${song.id}`"
        :song="song"
        :index="index"
        :order="index"
        :active="index === active"
        @accept="acceptRow"
        @hover="emit('hover', $event)"
        @catalog="(song, kind, name, id) => emit('catalog', song, kind, name, id)"
      />
      <LibraryRow
        v-for="(row, offset) in playlists"
        :key="`p-${row.provider}-${row.id}`"
        :playlist="row"
        :index="songs.length + offset"
        :order="songs.length + offset"
        :active="songs.length + offset === active"
        @accept="acceptRow"
        @hover="emit('hover', $event)"
      />
      <li v-if="hasMore" ref="sentinel" class="qp-lib-sentinel" aria-hidden="true" />
    </ul>

    <div v-if="hasRows" class="qp-lib-foot">
      <span class="qp-lib-source" :data-source="journal ? 'journal' : 'platform'">
        {{ journal ? t('library.sourceJournal') : t('library.sourcePlatform') }}
      </span>
      <span v-if="progress" class="qp-lib-count">{{ progress }}</span>
      <button
        v-if="hasMore"
        type="button"
        class="qp-lib-more"
        :disabled="paging"
        @mousedown.prevent
        @click="emit('more')"
      >
        <span v-if="paging" class="qp-lib-spin" />
        <span>{{ paging ? t('library.loadingMore') : t('library.more') }}</span>
      </button>
    </div>
  </div>
</template>

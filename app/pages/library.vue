<script setup lang="ts">
/**
 * The library sheet.
 *
 * Wiring only: the session lives in `useLibraryPanel`, the rail and the rows are
 * their own components, and the window owns its own height. What stays here is
 * what belongs to *this* window — the reveal, the exit, the side handle, and the
 * keys.
 *
 * The side handle is the one thing worth explaining: the panel's edge is a saved
 * setting owned by the host, so the button only records the new edge and lets the
 * window carry itself across. The page never tries to animate the move itself — a
 * transform here would be clipped by the window the moment it slid.
 */

import type { LibrarySection, LibrarySettings, LibrarySong } from '#shared/library'
import { libraryShelves } from '~/utils/library-icons'
import { useLibraryPanel } from '~/composables/useLibraryPanel'

definePageMeta({ layout: 'library' })

const { t } = useI18n()

const session = useLibraryPanel({
  play: openPlayer,
  dismiss: () => window.quickplay?.library.hide(),
})

const {
  shelf,
  status,
  songs,
  playlists,
  signedIn,
  source,
  active,
  total,
  hasMore,
  paging,
  pending,
  rows,
  opened,
  detailStatus,
  detailActive,
  detailPaging,
  inPlaylist,
  select,
  open,
  openMore,
  close,
  loadMore,
  accept,
  reveal,
  onKey,
} = session

const bridge = import.meta.client ? window.quickplay?.library : undefined

/** The saved edge, mirrored so the handle paints the opposite of where it sits. */
const side = ref<LibrarySettings['side']>('right')

/**
 * Hands the pick to the capsule.
 *
 * A row is already the flat shape the capsule wants, so nothing is reshaped
 * here — the panel's job ends at naming the song.
 */
function openPlayer(song: LibrarySong): void {
  const player = window.quickplay?.player
  if (!player)
    return
  player.play({
    provider: song.provider,
    id: song.id,
    name: song.name,
    artist: song.artist,
    album: song.album,
    duration: song.duration,
    artwork: song.artwork,
    membership: song.membership,
  })
}

/** Moves the sheet to the other edge. The host slides the window over; the page follows. */
async function flipSide(): Promise<void> {
  const api = window.quickplay?.library
  if (!api)
    return
  const next = side.value === 'left' ? 'right' : 'left'
  // Optimistic, so the glyph and the label flip with the press instead of after
  // the round trip; the host's reply stays the authority.
  side.value = next
  try {
    const saved = await api.setSide(next)
    side.value = saved.side
  }
  catch {
    side.value = side.value === 'left' ? 'right' : 'left'
  }
}

/** The shelf's own title, so the header names where the listener is. */
const heading = computed(() => {
  if (opened.value)
    return opened.value.row.name || t('library.title')
  return t('library.title')
})

const shelved = computed(() => libraryShelves.find(item => item.id === shelf.value))

/** Playlist view's own list, in the shape the rows component expects. */
const detailSongs = computed(() => opened.value?.songs ?? [])

function onSideState(incoming: LibrarySettings): void {
  side.value = incoming.side
}

const offShown = bridge?.onShown(() => reveal())
const offHidden = bridge?.onHidden(() => {
  // A hidden sheet keeps its scroll so reopening is instant; the active row is
  // dropped, or a stale highlight would land under the pointer on the next open.
  active.value = 0
  detailActive.value = 0
})
const offState = bridge?.onState(onSideState)

onMounted(() => {
  window.addEventListener('keydown', onKey, true)
  void bridge?.settings().then(onSideState).catch(() => {})
  bridge?.ready()
})

onScopeDispose(() => {
  offShown?.()
  offHidden?.()
  offState?.()
  if (import.meta.client)
    window.removeEventListener('keydown', onKey, true)
})
</script>

<template>
  <article class="qp-lib-sheet" :data-side="side">
    <header class="qp-lib-head">
      <div class="qp-lib-head-copy">
        <button
          v-if="inPlaylist"
          type="button"
          class="qp-lib-back"
          :aria-label="t('library.back')"
          @click="close"
        >
          <UIcon name="i-lucide-arrow-left" class="qp-lib-back-icon" />
        </button>
        <div class="qp-lib-head-text">
          <h1 class="qp-lib-heading">{{ heading }}</h1>
          <p v-if="inPlaylist && opened?.total" class="qp-lib-subhead">
            {{ t('library.songCount', { count: opened.total }) }}
          </p>
          <p v-else-if="!inPlaylist" class="qp-lib-subhead">
            {{ t(shelved?.labelKey ?? 'library.title') }}
          </p>
        </div>
      </div>

      <div class="qp-lib-head-actions">
        <button
          type="button"
          class="qp-lib-icon-button"
          :aria-label="side === 'left' ? t('library.moveRight') : t('library.moveLeft')"
          :title="side === 'left' ? t('library.moveRight') : t('library.moveLeft')"
          @click="flipSide"
        >
          <UIcon
            :name="side === 'left' ? 'i-lucide-panel-right' : 'i-lucide-panel-left'"
            class="qp-lib-icon"
          />
        </button>
        <button
          type="button"
          class="qp-lib-icon-button"
          :aria-label="t('library.close')"
          :title="t('library.close')"
          @click="bridge?.hide()"
        >
          <UIcon name="i-lucide-x" class="qp-lib-icon" />
        </button>
      </div>
    </header>

    <LibraryRail
      v-if="!inPlaylist"
      :shelf="shelf as LibrarySection"
      :disabled="inPlaylist"
      @select="select"
    />

    <LibraryList
      v-if="!inPlaylist"
      :songs="songs"
      :playlists="playlists"
      :status="status"
      :active="active"
      :pending="pending"
      :paging="paging"
      :has-more="hasMore"
      :total="total"
      :signed-in="signedIn"
      :journal="source === 'journal'"
      @accept="accept"
      @hover="active = $event"
      @open="open"
      @more="loadMore"
    />

    <LibraryList
      v-else
      :songs="detailSongs"
      :playlists="[]"
      :status="detailStatus"
      :active="detailActive"
      :pending="detailStatus === 'loading'"
      :paging="detailPaging"
      :has-more="opened?.hasMore ?? false"
      :total="opened?.total ?? 0"
      :signed-in="signedIn"
      :journal="false"
      @accept="accept"
      @hover="detailActive = $event"
      @open="() => {}"
      @more="openMore"
    />
  </article>
</template>

<script setup lang="ts">
import { getProvider } from '@quickplay/providers/registry'
/**
 * The library sheet.
 *
 * Wiring only: the session lives in `useLibraryPanel`, the rail and the rows are
 * their own components, and the window owns its own height. What stays here is
 * what belongs to *this* window — the reveal, the exit, the side handle, the
 * platform chip, and the keys.
 *
 * Two things are worth explaining:
 *
 * - The side handle: the panel's edge is a saved setting owned by the host, so
 *   the button only records the new edge and lets the window carry itself across.
 *   The page never tries to animate the move itself — a transform here would be
 *   clipped by the window the moment it slid.
 * - The platform chip: the sheet reads one platform's shelves at a time, and the
 *   header always names which. It is a saved setting too, which is why the switch
 *   goes through the host and waits for its answer instead of only repainting.
 */

import { isLibraryProviderId, LIBRARY_ID_PATTERN, type LibraryProviderId, type LibrarySection, type LibrarySettings, type LibrarySong, type LibraryView } from '#shared/library'
import type { CatalogTarget } from '#shared/search'
import { libraryShelves } from '~/utils/library-icons'
import { useLibraryPanel } from '~/composables/useLibraryPanel'

definePageMeta({ layout: 'library' })

const { t } = useI18n()

const bridge = import.meta.client ? window.quickplay?.library : undefined

const session = useLibraryPanel({
  play: openPlayer,
  dismiss: () => window.quickplay?.library.hide(),
  chooseProvider: async (provider: LibraryProviderId) => {
    const api = window.quickplay?.library
    if (!api)
      return provider
    const saved = await api.setProvider(provider)
    return saved.provider
  },
  rememberView: (view: LibraryView) => {
    const api = window.quickplay?.library
    if (!api)
      return
    // Best-effort: the sheet has already moved, and a failed write only means
    // the next open starts where the previous one did.
    void api.setView(view).catch(() => {})
  },
})

const {
  shelf,
  provider,
  status,
  songs,
  playlists,
  signedIn,
  source,
  active,
  total,
  hasMore,
  loadedPage,
  paging,
  pending,
  opened,
  detailStatus,
  detailActive,
  detailPaging,
  inPlaylist,
  select,
  switchProvider,
  adoptProvider,
  adoptView,
  open,
  openMore,
  close,
  loadMore,
  accept,
  reveal,
  onKey,
} = session

/** The saved edge, mirrored so the handle paints the opposite of where it sits. */
const side = ref<LibrarySettings['side']>('right')

const platformMenuOpen = ref(false)

const catalogTrail = shallowRef<{ target: CatalogTarget, returnFocus: HTMLElement | null }[]>([])
const catalogStatus = ref<'idle' | 'loading' | 'error'>('idle')
let catalogRequest = 0

function cancelCatalogLookup(): void {
  catalogRequest += 1
  catalogStatus.value = 'idle'
}

function openCatalog(target: CatalogTarget): void {
  cancelCatalogLookup()
  const returnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null
  catalogTrail.value = [...catalogTrail.value, { target, returnFocus }]
}

function backFromCatalog(): void {
  const entry = catalogTrail.value.at(-1)
  catalogTrail.value = catalogTrail.value.slice(0, -1)
  void nextTick(() => entry?.returnFocus?.focus({ preventScroll: true }))
}

async function openSongCatalog(song: LibrarySong, kind: CatalogTarget['kind'], name: string, id?: string): Promise<void> {
  const { provider } = song
  if (!isLibraryProviderId(provider))
    return

  const cover = kind === 'album' ? song.artwork : null
  if (id && LIBRARY_ID_PATTERN.test(id)) {
    openCatalog({ kind, provider, id, name, cover })
    return
  }

  const request = ++catalogRequest
  catalogStatus.value = 'loading'
  try {
    const detail = await window.quickplay.search.catalog(provider, { action: 'song', id: song.id })
    if (request !== catalogRequest)
      return

    const artistName = name.trim().normalize()
    const entry = kind === 'album'
      ? detail?.album
      : detail?.artists.find(artist => artist.name.trim().normalize() === artistName)
    if (entry && LIBRARY_ID_PATTERN.test(entry.id)) {
      openCatalog({ kind, provider: entry.provider, id: entry.id, name: entry.name, cover })
      return
    }
  }
  catch {
    // A later click can retry once the catalog is available.
  }
  if (request === catalogRequest)
    catalogStatus.value = 'error'
}

watch([provider, shelf, () => opened.value?.row.id], () => {
  cancelCatalogLookup()
  catalogTrail.value = []
}, { flush: 'sync' })

/**
 * Hands the pick to the capsule.
 *
 * A row is already the flat shape the capsule wants, so nothing is reshaped
 * here — the panel's job ends at naming the song. The shelf it came from
 * travels with it: the play mode decides what plays *after* a song, so a pick
 * without its list would leave the four modes walking a one-track queue.
 */
function openPlayer(song: LibrarySong, queue: readonly LibrarySong[], index: number): void {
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
    queue: queue.map(row => ({
      provider: row.provider,
      id: row.id,
      name: row.name,
      artist: row.artist,
      album: row.album,
      duration: row.duration,
      artwork: row.artwork,
      membership: row.membership,
    })),
    index,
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

/**
 * The line beside the platform chip: the shelf's name, or the open playlist's
 * song count.
 *
 * One computed rather than two template branches, because it also decides
 * whether the separator dot is painted — a dot with nothing after it is a
 * dangling mark, which is exactly what an empty playlist used to produce.
 */
const subhead = computed(() => {
  if (inPlaylist.value)
    return opened.value?.total ? t('library.songCount', { count: opened.value.total }) : ''
  return t(shelved.value?.labelKey ?? 'library.title')
})

/** Playlist view's own list, in the shape the rows component expects. */
const detailSongs = computed(() => opened.value?.songs ?? [])
const shelfScrollKey = computed(() => `shelf:${provider.value}:${shelf.value}`)
const playlistScrollKey = computed(() => `playlist:${opened.value?.row.provider}:${opened.value?.row.id}`)

/**
 * Whether a settings answer has been applied yet.
 *
 * The reveal must not run before the saved view has arrived, or the sheet would
 * open on the first shelf and then be corrected a moment later — the exact jump
 * this remembers to avoid. The window's ready handshake is sent at mount, so a
 * show can reach the page first; the reveal is then held until the answer lands
 * and replayed once, from the saved place.
 */
let seeded = false
/** A show that arrived before the settings answer. */
let pendingReveal = false

/**
 * Applies a saved setting.
 *
 * The provider is adopted unconditionally — the chip must name the platform the
 * sheet will read from — and the reload is left to the session, which skips it
 * while nothing is on screen (a fresh sheet loads on its own `reveal`). Any
 * later change is live: the settings page can switch the platform while this
 * sheet stays mounted behind it, and the rows on screen then belong to the
 * platform that just went away.
 *
 * The saved view is handled differently: only the first answer seeds the place
 * to resume at. This sheet is the only writer of that value afterwards, so a
 * later broadcast carries a copy of something it already knows — or, with a
 * write still in flight, a slightly older one — and adopting either could send
 * the next open somewhere the listener has already left.
 */
function onState(incoming: LibrarySettings): void {
  side.value = incoming.side
  adoptProvider(incoming.provider)
  // Only the first answer seeds the place to resume at; see the note above.
  if (!seeded)
    adoptView(incoming.view)
  seeded = true
  if (pendingReveal) {
    pendingReveal = false
    reveal()
  }
}

function onKeydown(event: KeyboardEvent): void {
  // The platform select owns Escape and arrow navigation while its menu is open.
  if (event.isComposing || platformMenuOpen.value)
    return
  if (event.key !== 'Escape' && event.target instanceof HTMLElement && event.target.closest('.qp-lib-platform-chip'))
    return
  if (catalogTrail.value.length || (catalogStatus.value === 'loading' && event.key === 'Escape')) {
    if (event.key === 'Escape' || event.key === 'Backspace') {
      event.preventDefault()
      if (catalogTrail.value.length)
        backFromCatalog()
      else
        cancelCatalogLookup()
    }
    return
  }
  if (event.key === 'Enter' && event.target instanceof HTMLButtonElement)
    return
  onKey(event)
  if (event.defaultPrevented && ['ArrowDown', 'ArrowUp', 'PageDown', 'PageUp'].includes(event.key)) {
    const index = inPlaylist.value ? detailActive.value : active.value
    const row = document.getElementById(`qp-lib-${index}`)
    row?.querySelector('button')?.focus({ preventScroll: true })
    row?.scrollIntoView({ block: 'nearest' })
  }
}

const offShown = bridge?.onShown(() => {
  // A menu left open under a hidden window would be waiting for a click that
  // went to whatever the listener opened the sheet over.
  platformMenuOpen.value = false
  if (!seeded) {
    pendingReveal = true
    return
  }
  reveal()
})
const offHidden = bridge?.onHidden(() => {
  platformMenuOpen.value = false
  cancelCatalogLookup()
  // Drop any stale highlight without moving the list.
  active.value = 0
  detailActive.value = 0
})
const offState = bridge?.onState(onState)

onMounted(() => {
  window.addEventListener('keydown', onKeydown, true)
  void bridge?.settings().then(onState).catch(() => {})
  bridge?.ready()
})

onScopeDispose(() => {
  offShown?.()
  offHidden?.()
  offState?.()
  if (import.meta.client)
    window.removeEventListener('keydown', onKeydown, true)
})
</script>

<template>
  <article
    class="qp-lib-sheet"
    :data-side="side"
    :data-provider="provider"
    :data-provider-theme="getProvider(provider)?.theme"
  >
    <header class="qp-lib-head">
      <div class="qp-lib-head-copy">
        <button
          v-if="inPlaylist && !catalogTrail.length"
          type="button"
          class="qp-lib-back"
          :aria-label="t('library.back')"
          @click="close"
        >
          <UIcon name="i-lucide-arrow-left" class="qp-lib-back-icon" />
        </button>
        <div class="qp-lib-head-text">
          <h1 class="qp-lib-heading">{{ heading }}</h1>
          <div class="qp-lib-head-meta">
            <LibraryProviderSwitch
              v-model:open="platformMenuOpen"
              :provider="provider"
              @select="switchProvider"
            />
            <template v-if="subhead">
              <span class="qp-lib-meta-dot" aria-hidden="true" />
              <p class="qp-lib-subhead">{{ subhead }}</p>
            </template>
          </div>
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
    <PluginExtensionSurface surface="library" compact />

    <LibraryRail
      v-if="!inPlaylist && !catalogTrail.length"
      :shelf="shelf as LibrarySection"
      :disabled="false"
      @select="select"
    />

    <p v-if="catalogStatus !== 'idle'" class="qp-lib-catalog-status" role="status">
      {{ t(catalogStatus === 'loading' ? 'library.catalogLoading' : 'library.catalogFailed') }}
    </p>

    <LibraryList
      v-if="!inPlaylist"
      v-show="!catalogTrail.length"
      :key="shelfScrollKey"
      :scroll-key="shelfScrollKey"
      :visible="!catalogTrail.length"
      :page="loadedPage"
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
      @catalog="openSongCatalog"
      @hover="active = $event"
      @open="open"
      @more="loadMore"
    />

    <LibraryList
      v-else
      v-show="!catalogTrail.length"
      :key="playlistScrollKey"
      :scroll-key="playlistScrollKey"
      :visible="!catalogTrail.length"
      :page="opened?.page ?? 0"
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
      @catalog="openSongCatalog"
      @hover="detailActive = $event"
      @open="() => {}"
      @more="openMore"
    />
    <SearchCatalogDetail
      v-for="(entry, index) in catalogTrail"
      v-show="index === catalogTrail.length - 1"
      :key="index"
      :target="entry.target"
      :back-label="t('library.catalogBack')"
      embedded
      @back="backFromCatalog"
      @album="album => openCatalog({ ...album, kind: 'album', cover: album.cover ?? null })"
      @artist="artist => openCatalog({ ...artist, kind: 'artist', cover: null })"
    />
  </article>
</template>

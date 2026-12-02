<script setup lang="ts">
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

import type { LibraryProviderId, LibrarySection, LibrarySettings, LibrarySong, LibraryView } from '#shared/library'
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
  paging,
  pending,
  rows,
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

/** The platform chip, so Escape can close its menu before dismissing the sheet. */
const platformSwitch = ref<{ close: () => boolean } | null>(null)

/**
 * Takes focus back off any control the sheet is holding unasked.
 *
 * No control here is meant to keep the keyboard: Tab steps the shelves and Enter
 * plays the row under the cursor, both captured on the window, and every tab and
 * row prevents its own mousedown so a press cannot leave focus behind either. The
 * one way focus can still land is the browser's own placement — the sheet is
 * presented without taking the keyboard (`showInactive`), so the press that makes
 * the window key also gives focus to the first control in the document, the
 * platform chip in the header. The chip then draws its `:focus-visible` ring, and
 * because every later press on a shelf is answered by a tab whose default was
 * prevented, nothing ever takes the focus back: a switch nobody touched kept a
 * selection ring beside whichever shelf was actually being read.
 *
 * Declining the focus as it arrives clears the ring before the frame paints and
 * costs the keys nothing, since they never needed an owner. `focusin` bubbles, so
 * one listener on the sheet covers every control inside it, whichever route the
 * focus took — the window becoming key, or a click on one of the few controls that
 * does not prevent its own mousedown.
 */
function dropControlFocus(event: FocusEvent): void {
  const focused = event.target
  if (focused instanceof HTMLElement)
    focused.blur()
}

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

/**
 * Escape closes the platform menu first.
 *
 * A menu is the topmost thing on screen, so dismissing the whole sheet while one
 * is open would answer a different question than the press asked. The menu's
 * close is consumed here rather than in the session, which knows nothing about
 * the chip.
 */
function onKeydown(event: KeyboardEvent): void {
  if (event.key === 'Escape' && platformSwitch.value?.close()) {
    event.preventDefault()
    event.stopImmediatePropagation()
    return
  }
  onKey(event)
}

const offShown = bridge?.onShown(() => {
  // A menu left open under a hidden window would be waiting for a click that
  // went to whatever the listener opened the sheet over.
  platformSwitch.value?.close()
  if (!seeded) {
    pendingReveal = true
    return
  }
  reveal()
})
const offHidden = bridge?.onHidden(() => {
  platformSwitch.value?.close()
  // A hidden sheet keeps its scroll so reopening is instant; the active row is
  // dropped, or a stale highlight would land under the pointer on the next open.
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
    @focusin="dropControlFocus"
  >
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
          <div class="qp-lib-head-meta">
            <LibraryProviderSwitch
              ref="platformSwitch"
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

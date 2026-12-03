/**
 * The library panel's session: which shelf is open, what it holds, and what a
 * pick does.
 *
 * Two properties are load-bearing and easy to lose:
 *
 * - **Every answer is ticketed.** The listener switches shelves freely while a
 *   request is in flight, so a slow page for the previous shelf must never paint
 *   over the current one. A single counter guards all of them.
 * - **Drill-down is a second, independent state.** Opening a playlist keeps the
 *   shelf list behind it (so Back is instant and keeps the scroll), which means
 *   its own loading flag and its own ticket — one shared flag would let a shelf
 *   refresh knock the open playlist out of the view.
 *
 * Nothing here touches the DOM: the page owns the layout and the window sizing.
 */

import type {
  LibraryPlaylistRow,
  LibraryProviderId,
  LibrarySection,
  LibrarySong,
  LibraryView,
} from '#shared/library'
import { DEFAULT_LIBRARY_VIEW, isLibraryProviderId } from '#shared/library'

export type LibraryStatus = 'idle' | 'loading' | 'ready' | 'empty' | 'error'

/** The capsule's payload shape, which a row already satisfies apart from the copy. */
export interface LibraryPickOptions {
  /**
   * Hands a song to the capsule.
   *
   * The whole list travels with it, not just the row: a playback mode says what
   * happens *after* a song, so a pick that arrives alone turns "loop the queue"
   * and "shuffle" into "repeat one".
   */
  play: (song: LibrarySong, queue: readonly LibrarySong[], index: number) => void
  /** Hides the panel. */
  dismiss: () => void
  /**
   * Records which platform the sheet should read from.
   *
   * Saved through the host rather than kept here: the setting outlives the
   * window, and the settings page paints the same value.
   */
  chooseProvider: (provider: LibraryProviderId) => Promise<LibraryProviderId>
  /**
   * Records the place the listener left off at.
   *
   * Fire-and-forget: the sheet moves on immediately, and the saved copy only has
   * to be right by the next open. It is written on every move rather than on
   * dismissal because a window can be taken away by quitting without any
   * dismissal ever running.
   */
  rememberView: (view: LibraryView) => void
}

/** How many rows a PageDown/PageUp jump covers. */
const PAGE_STEP = 8

export function useLibraryPanel(options: LibraryPickOptions) {
  const shelf = ref<LibrarySection>('recent')
  /** The platform the shelves are read from; every request carries it. */
  const provider = ref<LibraryProviderId>('qqmusic')
  const status = ref<LibraryStatus>('idle')
  const songs = ref<LibrarySong[]>([])
  const playlists = ref<LibraryPlaylistRow[]>([])
  /** True when the shelf is empty because the platform needs a session. */
  const signedIn = ref(true)
  /** Where the rows came from, so the panel can say it is this device's history. */
  const source = ref<'platform' | 'journal'>('platform')
  const active = ref(0)
  const total = ref(0)
  const hasMore = ref(false)
  const loadedPage = ref(0)
  const paging = ref(false)
  const pending = ref(false)

  /** The playlist opened on top of the shelf list, null while browsing shelves. */
  const opened = ref<{ row: LibraryPlaylistRow, songs: LibrarySong[], total: number, hasMore: boolean, page: number } | null>(null)
  const detailStatus = ref<LibraryStatus>('idle')
  const detailActive = ref(0)
  const detailPaging = ref(false)

  const busy = computed(() => status.value === 'loading' || paging.value || pending.value)
  const inPlaylist = computed(() => opened.value !== null)

  let ticket = 0
  let detailTicket = 0

  /**
   * Where the sheet should reopen.
   *
   * Adopted from the host's saved settings rather than read from the file here:
   * the window is a renderer, and the saved position outlives it. It only ever
   * *seeds* a reveal — what is already on screen always wins, because reopening
   * a sheet that was never closed must not disturb the list under it.
   */
  let resume: LibraryView = DEFAULT_LIBRARY_VIEW

  /** Rows the current view paints, whichever one that is. */
  const rows = computed<LibrarySong[]>(() => (opened.value ? opened.value.songs : songs.value))
  const cursor = computed(() => (opened.value ? detailActive.value : active.value))

  function bridge() {
    return import.meta.client ? window.quickplay?.library : undefined
  }

  /** The place the sheet is at now, in the shape that gets saved. */
  function currentView(): LibraryView {
    const row = opened.value?.row
    const playlist = row && isLibraryProviderId(row.provider)
      ? { provider: row.provider, id: row.id, name: row.name }
      : null
    return { section: shelf.value, playlist }
  }

  /**
   * Saves the place the sheet is at now.
   *
   * Every move writes, not just the dismissal: the window can be taken away by
   * quitting with no dismissal ever running, and a position remembered only on
   * exit would then be the position from the open *before* the last one. The
   * write itself is skipped when nothing moved, so a reveal that lands on the
   * saved screen does not touch the file.
   */
  function remember(): void {
    const next = currentView()
    if (sameView(next, resume) && (next.playlist?.name ?? '') === (resume.playlist?.name ?? ''))
      return
    resume = next
    options.rememberView(next)
  }

  /**
   * Seeds the place to reopen at from the host's saved settings.
   *
   * Only ever called with a saved value, never with what is on screen: the sheet
   * is the writer of this value, so adopting its own echo would just be the
   * page talking to itself. What it must not do is *act* — a sheet that was only
   * told where it left off has not been shown yet, and the next `reveal` is what
   * takes the listener there.
   *
   * A playlist is restricted to the platform on screen. The platform and the
   * view are written by different controls, so a file can name a playlist on the
   * platform the settings page just switched away from; resuming that would
   * paint an error card where the shelf belongs, so the shelf is kept and the
   * playlist is dropped.
   */
  function adoptView(next: LibraryView): void {
    resume = next.playlist && next.playlist.provider !== provider.value
      ? { section: next.section, playlist: null }
      : next
  }

  /** Whether two saved places name the same screen. */
  function sameView(a: LibraryView, b: LibraryView): boolean {
    if (a.section !== b.section)
      return false
    if (!a.playlist || !b.playlist)
      return !a.playlist && !b.playlist
    return a.playlist.provider === b.playlist.provider && a.playlist.id === b.playlist.id
  }

  function resetShelf(): void {
    songs.value = []
    playlists.value = []
    total.value = 0
    hasMore.value = false
    loadedPage.value = 0
    active.value = 0
    pending.value = false
    paging.value = false
  }

  /**
   * Loads one page of the current shelf.
   *
   * `replace` resets the list first; `append` merges by identity and keeps the
   * cursor where it was unless it was already on the last row, which is what
   * makes keyboard paging feel continuous.
   */
  async function load(section: LibrarySection, page: number, mode: 'replace' | 'append'): Promise<void> {
    const api = bridge()
    if (!api)
      return
    if (mode === 'append' && (paging.value || !hasMore.value || status.value === 'loading'))
      return
    const token = mode === 'replace' ? ++ticket : ticket
    const asking = provider.value
    if (mode === 'replace') {
      resetShelf()
      pending.value = true
      status.value = 'loading'
    }
    else {
      paging.value = true
    }
    try {
      const result = await api.page({ provider: asking, section, page, limit: 50 })
      if (token !== ticket || shelf.value !== section || provider.value !== asking)
        return
      if (!result) {
        status.value = 'error'
        return
      }
      signedIn.value = result.signedIn
      source.value = result.source
      total.value = result.total
      hasMore.value = result.hasMore
      loadedPage.value = result.page
      const previous = songs.value.length
      if (mode === 'append') {
        const seen = new Set(songs.value.map(song => `${song.provider}:${song.id}`))
        for (const song of result.songs) {
          const id = `${song.provider}:${song.id}`
          if (seen.has(id))
            continue
          seen.add(id)
          songs.value.push(song)
        }
        playlists.value = [...playlists.value, ...result.playlists]
        if (active.value >= previous - 1 && songs.value.length > previous)
          active.value = previous
      }
      else {
        songs.value = result.songs
        playlists.value = result.playlists
        active.value = 0
      }
      const hasRows = songs.value.length > 0 || playlists.value.length > 0
      status.value = hasRows ? 'ready' : 'empty'
    }
    catch {
      if (token === ticket)
        status.value = 'error'
    }
    finally {
      if (token === ticket) {
        pending.value = false
        paging.value = false
      }
    }
  }

  /** Switches shelves, closing any open playlist. */
  function select(section: LibrarySection): void {
    if (shelf.value === section && !inPlaylist.value)
      return
    // The shelf moves first so the close that follows saves the shelf that is
    // actually about to be read, not the one being left.
    shelf.value = section
    close()
    void load(section, 1, 'replace')
  }

  /** Steps the shelf rail with the left and right arrow keys. */
  function step(backward: boolean): void {
    const order: LibrarySection[] = ['recent', 'liked', 'playlists']
    const index = order.indexOf(shelf.value)
    const next = order[(index + (backward ? -1 : 1) + order.length) % order.length]
    if (next)
      select(next)
  }

  /**
   * Switches the platform the sheet reads from.
   *
   * The saved value is the authority, so the switch paints optimistically and
   * then adopts the host's reply — a refused change leaves the previous
   * platform on screen instead of a list that no longer matches its label. The
   * shelf reloads through the ordinary path, which resets the list and the
   * cursor: another platform's rows are not this one's rows.
   */
  async function switchProvider(next: LibraryProviderId): Promise<void> {
    if (provider.value === next)
      return
    const previous = provider.value
    provider.value = next
    // A playlist belongs to one platform, so switching closes it — and the
    // close is not saved, because the place being left is another platform's
    // screen. The shelf is what carries over, and it is saved below.
    close(false)
    remember()
    try {
      const saved = await options.chooseProvider(next)
      provider.value = saved
    }
    catch {
      provider.value = previous
    }
    void load(shelf.value, 1, 'replace')
  }

  /**
   * Adopts a platform chosen elsewhere — the settings page, or this host's own
   * broadcast — and reloads only when the change is visible.
   *
   * Two things are skipped on purpose. The same value is a no-op, because the
   * settings page writes what this sheet already saved. An untouched shelf is
   * also a no-op: the sheet is mounted before it is shown, so the settings
   * answer that arrives first must not start a request; the reveal that follows
   * loads the right platform on its own.
   */
  function adoptProvider(next: LibraryProviderId): void {
    if (provider.value === next)
      return
    provider.value = next
    // Not remembered: this path is the *settings* answer, and the view that
    // belongs with the new platform is adopted separately by `adoptView`. Saving
    // here would overwrite it with whatever this sheet happens to show.
    close(false)
    if (status.value === 'idle')
      return
    void load(shelf.value, 1, 'replace')
  }

  /** Opens a playlist row, loading its first page of songs. */
  async function open(row: LibraryPlaylistRow, save = true): Promise<boolean> {
    const api = bridge()
    if (!api)
      return false
    const token = ++detailTicket
    opened.value = { row, songs: [], total: 0, hasMore: false, page: 1 }
    detailStatus.value = 'loading'
    detailActive.value = 0
    // Saved before the page arrives: quitting mid-load must still bring the
    // listener back here, and that is exactly the state that has no visible
    // evidence of where they were.
    if (save)
      remember()
    try {
      const result = await api.playlist(row.provider, row.id, 1)
      if (token !== detailTicket || !opened.value)
        return false
      if (!result) {
        detailStatus.value = 'error'
        return false
      }
      opened.value = {
        // The detail carries the real name and count; the row was a placeholder
        // until this arrived, and a shelf row is often truncated.
        row: { ...row, name: result.name || row.name, cover: result.cover ?? row.cover, songCount: result.songCount ?? row.songCount },
        songs: result.songs,
        total: result.total,
        hasMore: result.hasMore,
        page: 1,
      }
      detailStatus.value = result.songs.length > 0 ? 'ready' : 'empty'
      // The real name replaces whatever the saved view carried, so the next open
      // paints the playlist's own title instead of a truncated shelf label.
      if (save)
        remember()
      return true
    }
    catch {
      if (token === detailTicket)
        detailStatus.value = 'error'
      return false
    }
  }

  /** Loads the next page of the open playlist. */
  async function openMore(): Promise<void> {
    const current = opened.value
    const api = bridge()
    if (!current || !api || detailPaging.value || !current.hasMore)
      return
    const token = detailTicket
    detailPaging.value = true
    try {
      const page = current.page + 1
      const result = await api.playlist(current.row.provider, current.row.id, page)
      if (token !== detailTicket || !opened.value || !result)
        return
      const seen = new Set(opened.value.songs.map(song => `${song.provider}:${song.id}`))
      const merged = opened.value.songs.slice()
      for (const song of result.songs) {
        const id = `${song.provider}:${song.id}`
        if (seen.has(id))
          continue
        seen.add(id)
        merged.push(song)
      }
      opened.value = { ...opened.value, songs: merged, hasMore: result.hasMore, page }
    }
    catch {
      // The rows already on screen stay; the button simply does not advance.
    }
    finally {
      detailPaging.value = false
    }
  }

  /** Closes the open playlist and drops its ticket, so a late page is discarded. */
  function close(save = true): void {
    detailTicket += 1
    opened.value = null
    detailStatus.value = 'idle'
    detailActive.value = 0
    detailPaging.value = false
    if (save)
      remember()
  }

  function loadMore(): void {
    if (inPlaylist.value) {
      void openMore()
      return
    }
    void load(shelf.value, loadedPage.value + 1, 'append')
  }

  /**
   * Plays one row.
   *
   * The row's own list goes with it, because that list is what the play mode
   * walks; passing the row alone is what made every mode act like "repeat one".
   *
   * Recording is deliberately not done here: every playback in the app goes
   * through the capsule's `play` bridge, which is where the host's journal
   * writes. A second report from this surface would be the same play twice.
   */
  function play(song: LibrarySong): void {
    const list = rows.value
    const index = list.findIndex(row => row.provider === song.provider && row.id === song.id)
    options.play(song, list, index === -1 ? 0 : index)
  }

  /** Plays the row under the cursor. */
  function accept(index = cursor.value): void {
    const song = rows.value[index]
    if (!song)
      return
    play(song)
  }

  /**
   * Prepares a reveal: the shelf, and the playlist, the listener left off at.
   *
   * This is the whole point of saving the view. The sheet used to open on the
   * first shelf every time, so a listener reading their playlists came back to
   * "最近播放" — the content changed under them for no reason other than having
   * closed the panel.
   *
   * The shelf is still re-read, which is deliberate: the recent shelf reflects
   * plays made while the sheet was hidden, and a stale list is a different kind
   * of wrong. What survives is *which* shelf, and the playlist opened on top of
   * it — a playlist already on screen is left exactly as it is, pages and scroll
   * included, because reloading it would throw away everything that was paged in.
   */
  function reveal(): void {
    const saved = resume
    shelf.value = saved.section
    void load(saved.section, 1, 'replace')
    const playlist = saved.playlist
    // Already guarded when adopted; repeated here because the platform can
    // change between that adoption and this reveal.
    if (!playlist || playlist.provider !== provider.value)
      return
    if (opened.value?.row.provider === playlist.provider && opened.value.row.id === playlist.id)
      return
    void open({ provider: playlist.provider, id: playlist.id, name: playlist.name, cover: null, owner: null, songCount: null, system: null }, false)
      .then((restored) => {
        if (restored) {
          // The full name the detail reported replaces the possibly truncated one
          // the saved view carried, so the next open paints the real title.
          remember()
          return
        }
        // A playlist that no longer reads — deleted, or the session went away —
        // must not trap the listener behind an error card with nothing else on
        // screen: the shelf behind it is the honest answer, and the next open
        // starts there instead of retrying a dead id forever.
        close(false)
        remember()
      })
  }

  /** Keyboard handling; the page installs it while the sheet is up. */
  function onKey(event: KeyboardEvent): void {
    if (event.isComposing)
      return
    if (event.key === 'Escape') {
      event.preventDefault()
      if (inPlaylist.value)
        close()
      else
        options.dismiss()
      return
    }
    if (!inPlaylist.value && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) {
      event.preventDefault()
      step(event.key === 'ArrowLeft')
      return
    }
    if (event.key === 'Backspace' && inPlaylist.value) {
      event.preventDefault()
      close()
      return
    }
    const view = inPlaylist.value ? detailActive : active
    const list = rows.value
    if (list.length === 0)
      return
    const last = list.length - 1
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      if (view.value < last)
        view.value += 1
      else
        loadMore()
      return
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault()
      view.value = Math.max(view.value - 1, 0)
      return
    }
    if (event.key === 'PageDown') {
      event.preventDefault()
      const next = Math.min(view.value + PAGE_STEP, last)
      view.value = next
      if (next === last)
        loadMore()
      return
    }
    if (event.key === 'PageUp') {
      event.preventDefault()
      view.value = Math.max(view.value - PAGE_STEP, 0)
      return
    }
    if (event.key === 'Enter') {
      event.preventDefault()
      accept()
    }
  }

  return {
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
    busy,
    rows,
    cursor,
    opened,
    detailStatus,
    detailActive,
    detailPaging,
    inPlaylist,
    select,
    step,
    switchProvider,
    adoptProvider,
    adoptView,
    open,
    openMore,
    close,
    loadMore,
    play,
    accept,
    reveal,
    onKey,
  }
}

export type LibrarySession = ReturnType<typeof useLibraryPanel>

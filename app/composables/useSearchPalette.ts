/**
 * The palette's search session: query, kind, paging, selection, and keys.
 *
 * Everything about *what* the palette is asking and showing lives here; the page
 * only wires the bridge and lays out components. Two properties matter and are
 * easy to break, so they are stated once here:
 *
 * - One `ticket` guards every answer. A slow page for an older keyword must not
 *   paint over the batch that replaced it, so a reply is dropped whenever the
 *   ticket moved or the keyword/kind it was asked for no longer match.
 * - Replacement and appending are separate paths. Appending merges by id and
 *   keeps the cursor near where it was; replacing resets everything, because a
 *   new keyword means the old rows are simply not the answer any more.
 */

import { defaultProviderId, getProvider, isProviderId } from '@quickplay/providers/registry'
import type { SearchHit, SearchKind, SearchProvider } from '#shared/search'
import { searchKindTabs } from '~/utils/search-icons'

export type SearchStatus = 'idle' | 'loading' | 'ready' | 'empty' | 'error'

export interface SearchPaletteOptions {
  /** Asks the host to close the palette window. */
  dismiss: () => void
  /** Hands a picked song to the player capsule (any other kind is ignored). */
  play: (hit: SearchHit) => void
  openCatalog: (hit: SearchHit) => void
}

/** Order the Tab key walks; also the order the rail paints. */
const KIND_ORDER: SearchKind[] = searchKindTabs.map(tab => tab.id)
/** How long typing settles before a request goes out. */
const DEBOUNCE_MS = 180
/** Rows a PageDown/PageUp jump covers. */
const PAGE_STEP = 7

export function useSearchPalette(options: SearchPaletteOptions) {
  const query = ref('')
  const kind = ref<SearchKind>('song')
  const provider = ref<SearchProvider>(defaultProviderId)
  const hits = ref<SearchHit[]>([])
  const status = ref<SearchStatus>('idle')
  const active = ref(0)
  const total = ref(0)
  const hasMore = ref(false)
  const loadedPage = ref(0)
  const paging = ref(false)
  const pending = ref(false)
  const composing = ref(false)

  const keyword = computed(() => query.value.trim())
  const open = computed(() => keyword.value.length > 0)
  const busy = computed(() => status.value === 'loading' || paging.value || pending.value)
  const showList = computed(() => hits.value.length > 0)
  const activeId = computed(() => (showList.value ? `qp-hit-${active.value}` : undefined))

  let ticket = 0
  let timer: ReturnType<typeof setTimeout> | undefined

  function cancelPending(): void {
    if (timer !== undefined)
      clearTimeout(timer)
    timer = undefined
  }

  function mergeHits(current: SearchHit[], incoming: SearchHit[]): SearchHit[] {
    const seen = new Set(current.map(hit => hit.id))
    const next = current.slice()
    for (const hit of incoming) {
      if (seen.has(hit.id))
        continue
      seen.add(hit.id)
      next.push(hit)
    }
    return next
  }

  function reset(): void {
    ticket += 1
    cancelPending()
    paging.value = false
    pending.value = false
    query.value = ''
    kind.value = 'song'
    hits.value = []
    status.value = 'idle'
    active.value = 0
    total.value = 0
    hasMore.value = false
    loadedPage.value = 0
    composing.value = false
  }

  /** Drops the answer for an emptied field without touching the text. */
  function clearAnswer(): void {
    ticket += 1
    paging.value = false
    pending.value = false
    hits.value = []
    status.value = 'idle'
    active.value = 0
    total.value = 0
    hasMore.value = false
    loadedPage.value = 0
  }

  async function runSearch(
    nextKeyword: string,
    nextKind: SearchKind,
    page: number,
    mode: 'replace' | 'append',
  ): Promise<void> {
    const api = window.quickplay?.search
    if (!api) {
      if (mode === 'replace') {
        ticket += 1
        hits.value = []
        hasMore.value = false
        total.value = 0
        status.value = 'error'
      }
      return
    }
    if (mode === 'append') {
      if (paging.value || !hasMore.value || status.value === 'loading')
        return
      paging.value = true
    }
    const source = provider.value
    const token = mode === 'replace' ? ++ticket : ticket
    if (mode === 'replace') {
      paging.value = false
      pending.value = true
      hasMore.value = false
      const switching = hits.value.some(hit => hit.kind !== nextKind)
      if (switching || hits.value.length === 0) {
        hits.value = []
        total.value = 0
        loadedPage.value = 0
        active.value = 0
        status.value = 'loading'
      }
    }
    const finish = (): void => {
      if (token !== ticket)
        return
      paging.value = false
      if (mode === 'replace' && keyword.value === nextKeyword && kind.value === nextKind)
        pending.value = false
    }
    try {
      const result = await api.query({ keyword: nextKeyword, kind: nextKind, page, provider: source })
      if (token !== ticket || keyword.value !== nextKeyword || kind.value !== nextKind || provider.value !== source) {
        finish()
        return
      }
      const previous = hits.value.length
      const follow = mode === 'append' && active.value >= previous - 1
      loadedPage.value = result.page
      total.value = result.total
      hasMore.value = result.hasMore
      const merged = mode === 'append' ? mergeHits(hits.value, result.items) : result.items
      if (mode === 'append' && merged.length === previous) {
        hasMore.value = false
        status.value = previous > 0 ? 'ready' : 'empty'
        finish()
        return
      }
      hits.value = merged
      if (mode === 'replace')
        active.value = 0
      else if (follow)
        active.value = Math.min(previous, hits.value.length - 1)
      status.value = hits.value.length > 0 ? 'ready' : 'empty'
      finish()
    }
    catch {
      if (token === ticket && mode === 'replace') {
        hits.value = []
        hasMore.value = false
        status.value = 'error'
      }
      finish()
    }
  }

  function schedule(value: string): void {
    cancelPending()
    if (composing.value)
      return
    const next = value.trim()
    if (!next) {
      clearAnswer()
      return
    }
    timer = setTimeout(() => {
      timer = undefined
      void runSearch(next, kind.value, 1, 'replace')
    }, DEBOUNCE_MS)
  }

  function loadMore(): void {
    const next = keyword.value
    if (!next || paging.value || !hasMore.value || status.value === 'loading')
      return
    void runSearch(next, kind.value, loadedPage.value + 1, 'append')
  }

  function selectKind(next: SearchKind): void {
    if (isProviderId(provider.value))
      kind.value = next
  }

  function selectProvider(next: SearchProvider): void {
    if (next === provider.value)
      return
    clearAnswer()
    kind.value = 'song'
    provider.value = next
  }

  function stepKind(backward: boolean): void {
    const index = KIND_ORDER.indexOf(kind.value)
    const step = backward ? -1 : 1
    const next = KIND_ORDER[(index + step + KIND_ORDER.length) % KIND_ORDER.length]
    if (next)
      selectKind(next)
  }

  function setComposing(value: boolean): void {
    composing.value = value
    if (!value)
      schedule(query.value)
  }

  function accept(index: number): void {
    const hit = hits.value[index]
    if (!hit)
      return
    if (hit.kind === 'artist' || (hit.kind === 'playlist' && getProvider(hit.provider)?.searchPlaylistDetails)) {
      options.openCatalog(hit)
      return
    }
    if (hit.kind === 'song')
      options.play(hit)
    options.dismiss()
  }

  function onKey(event: KeyboardEvent): void {
    if (event.isComposing || composing.value)
      return
    if (event.key === 'Escape') {
      event.preventDefault()
      options.dismiss()
      return
    }
    if (event.key === 'Tab') {
      event.preventDefault()
      stepKind(event.shiftKey)
      return
    }
    if (!showList.value)
      return
    const last = hits.value.length - 1
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      if (active.value < last)
        active.value += 1
      else
        loadMore()
      return
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault()
      active.value = Math.max(active.value - 1, 0)
      return
    }
    if (event.key === 'PageDown') {
      event.preventDefault()
      const next = Math.min(active.value + PAGE_STEP, last)
      active.value = next
      if (next === last)
        loadMore()
      return
    }
    if (event.key === 'PageUp') {
      event.preventDefault()
      active.value = Math.max(active.value - PAGE_STEP, 0)
      return
    }
    if (event.key === 'Enter') {
      event.preventDefault()
      accept(active.value)
    }
  }

  watch(query, value => schedule(value))

  watch([kind, provider], ([next]) => {
    if (!import.meta.client || composing.value)
      return
    const value = keyword.value
    if (!value)
      return
    cancelPending()
    void runSearch(value, next, 1, 'replace')
  })

  watch(composing, (value) => {
    if (!import.meta.client)
      return
    window.quickplay?.search.setComposing(value)
  })

  onScopeDispose(() => {
    cancelPending()
  })

  return {
    query,
    kind,
    provider,
    hits,
    status,
    active,
    total,
    hasMore,
    paging,
    pending,
    busy,
    open,
    showList,
    activeId,
    keyword,
    loadedPage,
    composing,
    accept,
    loadMore,
    selectKind,
    selectProvider,
    setComposing,
    reset,
    onKey,
  }
}

export type SearchPalette = ReturnType<typeof useSearchPalette>

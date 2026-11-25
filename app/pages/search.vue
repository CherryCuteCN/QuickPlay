<script setup lang="ts">
import gsap from 'gsap'
import type { SearchHit, SearchKind } from '#shared/search'
import { readLocaleChoice } from '~/utils/i18n'
import { searchKindTabs } from '~/utils/search-icons'
import { motionReduced } from '~/utils/motion'

definePageMeta({ layout: 'search' })

const { t, locale, setLocale } = useI18n()

async function applyLocale(): Promise<void> {
  const next = readLocaleChoice()
  if (!next || next === locale.value)
    return
  await setLocale(next)
}

type Status = 'idle' | 'loading' | 'ready' | 'empty' | 'error'

const kindOrder: SearchKind[] = searchKindTabs.map(tab => tab.id)
const PAGE_STEP = 7
const PANEL_MS = 260

const query = ref('')
const kind = ref<SearchKind>('song')
const hits = ref<SearchHit[]>([])
const status = ref<Status>('idle')
const active = ref(0)
const total = ref(0)
const hasMore = ref(false)
const loadedPage = ref(0)
const paging = ref(false)
const pending = ref(false)
const composing = ref(false)
const field = ref<HTMLInputElement | null>(null)
const panel = ref<HTMLElement | null>(null)
const track = ref<HTMLElement | null>(null)
const indicator = ref<HTMLElement | null>(null)
const list = ref<HTMLElement | null>(null)
const sentinel = ref<HTMLElement | null>(null)
const coverTry = ref<Record<string, number>>({})

const keyword = computed(() => query.value.trim())
const open = computed(() => keyword.value.length > 0)
const busy = computed(() => status.value === 'loading' || paging.value || pending.value)
const showList = computed(() => hits.value.length > 0)
const panelSignature = computed(() => (open.value ? 'open' : 'closed'))
const activeId = computed(() => (showList.value ? `qp-hit-${active.value}` : undefined))
const badgeText = computed(() => (
  status.value === 'ready' && !pending.value && total.value > 0
    ? formatCount(total.value, 'compact')
    : ''
))
const progressLabel = computed(() => {
  if (!showList.value || pending.value || total.value <= 0)
    return ''
  return t('search.progress', {
    shown: formatCount(hits.value.length, 'standard'),
    total: formatCount(total.value, 'standard'),
  })
})
const note = computed(() => {
  if (status.value === 'error')
    return t('search.failed')
  if (status.value === 'empty')
    return t('search.empty')
  return t('search.loading')
})
const noteIcon = computed(() => {
  if (status.value === 'error')
    return 'i-lucide-wifi-off'
  if (status.value === 'empty')
    return 'i-lucide-search-x'
  return ''
})

let ticket = 0
let timer: ReturnType<typeof setTimeout> | undefined
let heightFrame = 0
let heightTimer: ReturnType<typeof setTimeout> | undefined
let moreObserver: IntersectionObserver | undefined
let indicatorReady = false
let wantsFocus = false

function formatCount(value: number, notation: 'standard' | 'compact'): string {
  return new Intl.NumberFormat(locale.value, {
    notation,
    maximumFractionDigits: notation === 'compact' ? 1 : 0,
  }).format(value)
}

function kindLabel(id: SearchKind): string {
  switch (id) {
    case 'song':
      return t('search.kinds.song')
    case 'artist':
      return t('search.kinds.artist')
    case 'playlist':
      return t('search.kinds.playlist')
  }
}

function coverIcon(hit: SearchHit): string {
  return searchKindTabs.find(tab => tab.id === hit.kind)?.icon ?? 'i-lucide-music'
}

function coverClass(hit: SearchHit): string {
  return hit.kind === 'artist' ? 'is-round' : ''
}

function meta(hit: SearchHit): string | null {
  const parts: string[] = []
  if (hit.subtitle)
    parts.push(hit.subtitle)
  if (hit.kind === 'artist') {
    if (hit.songCount !== null)
      parts.push(t('search.counts.songs', { count: formatCount(hit.songCount, 'standard') }))
    if (hit.albumCount !== null)
      parts.push(t('search.counts.albums', { count: formatCount(hit.albumCount, 'standard') }))
  }
  else if (hit.kind === 'playlist' && hit.songCount !== null) {
    parts.push(t('search.counts.songs', { count: formatCount(hit.songCount, 'standard') }))
  }
  return parts.length > 0 ? parts.join(' · ') : null
}

function trailing(hit: SearchHit): string | null {
  if (hit.kind === 'song' && hit.duration !== null)
    return formatDuration(hit.duration)
  if (hit.kind === 'playlist' && hit.playCount !== null)
    return t('search.counts.plays', { count: formatCount(hit.playCount, 'compact') })
  return null
}

/**
 * Plan badge text for a song row.
 *
 * The level is named, not just flagged: a track only a super member can play
 * must not read the same as one a green diamond already covers, because that
 * difference is the whole reason a listener would subscribe.
 */
function membershipBadge(level: NonNullable<SearchHit['membership']>): string {
  if (level === 'svip')
    return t('search.memberships.svip')
  if (level === 'vip')
    return t('search.memberships.vip')
  return t('search.membership')
}

function coverSrc(hit: SearchHit): string | undefined {
  if (!hit.cover)
    return undefined
  const attempt = coverTry.value[hit.id] ?? 0
  if (attempt <= 0)
    return hit.cover
  if (attempt > 1)
    return undefined
  const alternate = hit.cover.replace('://y.gtimg.cn/', '://y.qq.com/')
  return alternate === hit.cover ? undefined : alternate
}

function onCoverError(id: string): void {
  const attempt = coverTry.value[id] ?? 0
  coverTry.value = { ...coverTry.value, [id]: attempt + 1 }
}

function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0)
    return ''
  const whole = Math.round(seconds)
  const minutes = Math.floor(whole / 60)
  const rest = whole % 60
  return `${minutes}:${rest.toString().padStart(2, '0')}`
}

function animatePanel(from: number): void {
  const el = panel.value
  if (!el)
    return
  cancelAnimationFrame(heightFrame)
  if (heightTimer !== undefined)
    clearTimeout(heightTimer)
  if (motionReduced()) {
    el.style.transition = ''
    el.style.height = 'auto'
    return
  }
  const to = el.scrollHeight
  if (Math.abs(to - from) < 1) {
    el.style.transition = ''
    el.style.height = 'auto'
    return
  }
  el.style.transition = 'none'
  el.style.height = `${from}px`
  void el.offsetHeight
  heightFrame = requestAnimationFrame(() => {
    heightFrame = requestAnimationFrame(() => {
      el.style.transition = ''
      el.style.height = `${to}px`
      heightTimer = setTimeout(() => {
        heightTimer = undefined
        if (panel.value === el)
          el.style.height = 'auto'
      }, PANEL_MS + 40)
    })
  })
}

function collapsePanel(): void {
  cancelAnimationFrame(heightFrame)
  if (heightTimer !== undefined) {
    clearTimeout(heightTimer)
    heightTimer = undefined
  }
  const el = panel.value
  if (!el)
    return
  // The palette is hidden right after a reset, and a hidden renderer stops
  // running frames: a 260ms height transition would be cut off and the next
  // open would start from whatever height it froze at. Snap it shut instead.
  el.style.transition = 'none'
  el.style.height = '0px'
}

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
  const tween = animate && indicatorReady && !motionReduced()
  indicatorReady = true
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

function cancelPending(): void {
  if (timer !== undefined)
    clearTimeout(timer)
  timer = undefined
}

function resetState(): void {
  ticket += 1
  cancelPending()
  collapsePanel()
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
  coverTry.value = {}
  indicatorReady = false
}

function focusField(select = false): void {
  const input = field.value
  if (!input)
    return
  input.focus()
  if (select)
    input.select()
}

function reveal(): void {
  resetState()
  wantsFocus = true
  void nextTick(() => {
    focusField(true)
  })
}

function clearQuery(): void {
  query.value = ''
  focusField(false)
}

function selectKind(next: SearchKind): void {
  kind.value = next
}

function schedule(value: string): void {
  cancelPending()
  if (composing.value)
    return
  const next = value.trim()
  if (!next) {
    ticket += 1
    paging.value = false
    pending.value = false
    hits.value = []
    status.value = 'idle'
    active.value = 0
    total.value = 0
    hasMore.value = false
    loadedPage.value = 0
    return
  }
  timer = setTimeout(() => {
    timer = undefined
    void runSearch(next, kind.value, 1, 'replace')
  }, 180)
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

function continueBatch(): void {
  const root = list.value
  const el = sentinel.value
  if (!root || !el || !hasMore.value || paging.value || status.value === 'loading')
    return
  const rootBox = root.getBoundingClientRect()
  const box = el.getBoundingClientRect()
  if (box.top <= rootBox.bottom + 96)
    loadMore()
}

function loadMore(): void {
  const next = keyword.value
  if (!next || paging.value || !hasMore.value || status.value === 'loading')
    return
  void runSearch(next, kind.value, loadedPage.value + 1, 'append')
}

async function runSearch(nextKeyword: string, nextKind: SearchKind, page: number, mode: 'replace' | 'append'): Promise<void> {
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
      coverTry.value = {}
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
    const result = await api.query({ keyword: nextKeyword, kind: nextKind, page })
    if (token !== ticket || keyword.value !== nextKeyword || kind.value !== nextKind) {
      finish()
      return
    }
    const previous = hits.value.length
    const follow = mode === 'append' && active.value >= previous - 1
    loadedPage.value = result.page
    total.value = result.total
    hasMore.value = result.hasMore
    if (mode === 'replace')
      coverTry.value = {}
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
    void nextTick(() => {
      if (token === ticket)
        continueBatch()
    })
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

function onCompositionEnd(): void {
  composing.value = false
  schedule(query.value)
}

function stepKind(backward: boolean): void {
  const index = kindOrder.indexOf(kind.value)
  const step = backward ? -1 : 1
  const next = kindOrder[(index + step + kindOrder.length) % kindOrder.length]
  if (next)
    kind.value = next
}

function onKey(event: KeyboardEvent): void {
  if (event.isComposing || composing.value)
    return
  if (event.key === 'Escape') {
    event.preventDefault()
    window.quickplay?.search.dismiss()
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

function accept(index: number): void {
  const hit = hits.value[index]
  if (!hit)
    return
  if (hit.kind === 'song')
    openPlayer(hit)
  window.quickplay?.search.dismiss()
}

/**
 * Hands the pick to the player capsule.
 *
 * The capsule is a separate renderer, so it only gets the flat copy it can
 * render and re-resolve — never the palette's own state. `subtitle` is the
 * catalog's "artists · album" line, which is the only place the album name
 * survives the search hit shape.
 */
function openPlayer(hit: SearchHit): void {
  const player = window.quickplay?.player
  if (!player)
    return
  const [artists, ...album] = (hit.subtitle ?? '').split(' · ')
  player.play({
    provider: hit.provider,
    id: hit.id,
    name: hit.title,
    artist: artists ?? '',
    album: album.join(' · '),
    duration: hit.duration,
    artwork: hit.cover,
  })
}

watch(query, value => {
  schedule(value)
})

watch(kind, (next) => {
  if (!import.meta.client || composing.value)
    return
  const value = keyword.value
  if (!value)
    return
  cancelPending()
  void runSearch(value, next, 1, 'replace')
})

watch([kind, total, status, open], () => {
  if (!import.meta.client)
    return
  if (!open.value) {
    indicatorReady = false
    return
  }
  void nextTick(() => {
    moveIndicator(true)
  })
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

watch(sentinel, (el) => {
  moreObserver?.disconnect()
  moreObserver = undefined
  const root = list.value
  if (!el || !root)
    return
  moreObserver = new IntersectionObserver((entries) => {
    if (entries.some(entry => entry.isIntersecting))
      loadMore()
  }, { root, rootMargin: '96px' })
  moreObserver.observe(el)
})

watch(panelSignature, () => {
  if (!import.meta.client)
    return
  const from = panel.value?.getBoundingClientRect().height ?? 0
  void nextTick(() => {
    animatePanel(from)
  })
})

watch(composing, (value) => {
  if (!import.meta.client)
    return
  window.quickplay?.search.setComposing(value)
})

watch(active, () => {
  if (!import.meta.client)
    return
  document.getElementById(`qp-hit-${active.value}`)?.scrollIntoView({ block: 'nearest' })
})

const offShown = import.meta.client
  ? window.quickplay?.search.onShown(() => {
      void applyLocale()
      reveal()
    })
  : undefined
const offReset = import.meta.client
  ? window.quickplay?.search.onReset(() => {
      resetState()
    })
  : undefined

onScopeDispose(() => {
  offShown?.()
  offReset?.()
  cancelPending()
  if (heightTimer !== undefined)
    clearTimeout(heightTimer)
  cancelAnimationFrame(heightFrame)
  moreObserver?.disconnect()
  if (indicator.value)
    gsap.killTweensOf(indicator.value)
  if (import.meta.client)
    window.removeEventListener('keydown', onKey, true)
})

onMounted(() => {
  window.addEventListener('keydown', onKey, true)
  if (wantsFocus)
    focusField(true)
  void document.fonts.ready.then(() => {
    moveIndicator(false)
  })
})
</script>

<template>
  <div class="qp-search-body">
    <div class="qp-search-card" :class="open ? 'is-open' : ''">
      <div class="qp-search-field" :class="busy ? 'is-busy' : ''">
        <span class="qp-search-glyph">
          <UIcon name="i-lucide-search" class="qp-search-glyph-icon" :class="busy ? 'is-hidden' : ''" />
          <span v-if="busy" class="qp-search-spin" />
        </span>
        <input
          ref="field"
          v-model="query"
          type="text"
          enterkeyhint="search"
          autocomplete="off"
          spellcheck="false"
          autocapitalize="off"
          role="combobox"
          aria-autocomplete="list"
          :aria-label="t('search.label')"
          :aria-expanded="open"
          :aria-controls="showList ? 'qp-search-list' : undefined"
          :aria-activedescendant="activeId"
          :placeholder="t('search.placeholder')"
          class="qp-search-input"
          @compositionstart="composing = true"
          @compositionend="onCompositionEnd"
        >
        <button
          v-if="query.length > 0"
          type="button"
          class="qp-search-clear"
          :aria-label="t('search.clear')"
          @mousedown.prevent
          @click="clearQuery"
        >
          <UIcon name="i-lucide-x" class="qp-search-clear-icon" />
        </button>
        <UKbd value="escape" color="neutral" variant="subtle" size="sm" class="shrink-0" />
        <span class="qp-search-progress" aria-hidden="true"><span /></span>
      </div>

      <div ref="panel" class="qp-search-panel">
        <div v-if="open" class="qp-search-sheet">
          <div class="qp-search-rail" role="tablist" :aria-label="t('search.kindsLabel')">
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
                @click="selectKind(tab.id)"
              >
                <UIcon :name="tab.icon" class="qp-search-kind-icon" />
                <span>{{ kindLabel(tab.id) }}</span>
                <span v-if="kind === tab.id && badgeText" class="qp-search-kind-count">{{ badgeText }}</span>
              </button>
            </div>
          </div>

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
              <li
                v-for="(hit, index) in hits"
                :key="hit.id"
                role="presentation"
                class="qp-search-row"
                :style="{ '--i': String(index % 8) }"
              >
                <button
                  :id="`qp-hit-${index}`"
                  type="button"
                  role="option"
                  :aria-selected="index === active"
                  class="qp-search-hit"
                  :class="index === active ? 'is-active' : ''"
                  @mouseenter="active = index"
                  @mousedown.prevent
                  @click="accept(index)"
                >
                  <span class="qp-search-cover" :class="coverClass(hit)">
                    <img
                      v-if="coverSrc(hit)"
                      :key="coverSrc(hit)"
                      :src="coverSrc(hit)"
                      alt=""
                      draggable="false"
                      decoding="async"
                      @error="onCoverError(hit.id)"
                    >
                    <UIcon v-else :name="coverIcon(hit)" class="qp-search-cover-icon" />
                    <span class="qp-search-play" aria-hidden="true">
                      <svg class="qp-search-play-icon" viewBox="0 0 12 12">
                        <path d="M3.2 1.6v8.8l7.2-4.4-7.2-4.4z" />
                      </svg>
                    </span>
                  </span>
                  <span class="qp-search-copy">
                    <span class="qp-search-title-row">
                      <span class="qp-search-title">{{ hit.title }}</span>
                      <span v-if="hit.membership && hit.membership !== 'free'" class="qp-search-member" :data-plan="hit.membership">{{ membershipBadge(hit.membership) }}</span>
                    </span>
                    <span class="qp-search-meta">
                      <span v-if="meta(hit)" class="qp-search-sub">{{ meta(hit) }}</span>
                      <span class="qp-search-source">
                        <span v-if="hit.provider === 'qqmusic'" class="qp-search-mark" aria-hidden="true">
                          <QQIcon />
                        </span>
                        <span>{{ t('search.providers.qqmusic') }}</span>
                      </span>
                    </span>
                  </span>
                  <span v-if="trailing(hit)" class="qp-search-time">{{ trailing(hit) }}</span>
                </button>
              </li>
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
                @click="loadMore"
              >
                <span v-if="paging" class="qp-search-spin" />
                <span>{{ paging ? t('search.loadingMore') : t('search.more') }}</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

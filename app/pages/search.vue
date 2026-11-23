<script setup lang="ts">
import type { SearchHit } from '#shared/search'

definePageMeta({ layout: 'search' })

const { t } = useI18n()

type Status = 'idle' | 'loading' | 'ready' | 'empty' | 'error'

const query = ref('')
const hits = ref<SearchHit[]>([])
const status = ref<Status>('idle')
const active = ref(0)
const composing = ref(false)
const field = ref<HTMLInputElement | null>(null)
const panel = ref<HTMLElement | null>(null)
const coverTry = ref<Record<string, number>>({})

let generation = 0
let timer: ReturnType<typeof setTimeout> | undefined
let heightFrame = 0
let heightTimer: ReturnType<typeof setTimeout> | undefined
let wantsFocus = false

const PANEL_MS = 280

const activeId = computed(() => (hits.value.length > 0 ? `qp-hit-${active.value}` : undefined))
const showBody = computed(() => hits.value.length > 0 || status.value === 'empty' || status.value === 'error')
const panelSignature = computed(() => {
  if (!showBody.value)
    return 'closed'
  if (hits.value.length === 0)
    return status.value
  return hits.value.map(hit => hit.id).join('|')
})

function subtitle(hit: SearchHit): string {
  return [hit.artists, hit.album].filter((part): part is string => Boolean(part)).join(' · ')
}

function providerLabel(provider: SearchHit['provider'] | undefined): string {
  if (provider === 'qqmusic' || provider === undefined)
    return t('search.providers.qqmusic')
  return provider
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
  const total = Math.round(seconds)
  const minutes = Math.floor(total / 60)
  const rest = total % 60
  return `${minutes}:${rest.toString().padStart(2, '0')}`
}

function motionReduced(): boolean {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches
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

function resetState(): void {
  generation += 1
  if (timer !== undefined)
    clearTimeout(timer)
  timer = undefined
  query.value = ''
  hits.value = []
  status.value = 'idle'
  active.value = 0
  composing.value = false
  coverTry.value = {}
}

function focusField(): void {
  const input = field.value
  if (!input)
    return
  input.focus()
  input.select()
}

function reveal(): void {
  resetState()
  wantsFocus = true
  void nextTick(() => {
    focusField()
  })
}

function schedule(value: string): void {
  if (timer !== undefined)
    clearTimeout(timer)
  timer = undefined
  if (composing.value)
    return
  const keyword = value.trim()
  if (!keyword) {
    generation += 1
    hits.value = []
    status.value = 'idle'
    active.value = 0
    return
  }
  timer = setTimeout(() => {
    timer = undefined
    void runSearch(keyword)
  }, 180)
}

async function runSearch(keyword: string): Promise<void> {
  const api = window.quickplay?.search
  if (!api) {
    status.value = 'error'
    hits.value = []
    return
  }
  const token = ++generation
  active.value = 0
  status.value = 'loading'
  try {
    const found = await api.query(keyword)
    if (token !== generation)
      return
    hits.value = found
    active.value = 0
    status.value = found.length > 0 ? 'ready' : 'empty'
  }
  catch {
    if (token !== generation)
      return
    hits.value = []
    status.value = 'error'
  }
}

function accept(index: number): void {
  if (!hits.value[index])
    return
  window.quickplay?.search.dismiss()
}

function onCompositionEnd(): void {
  composing.value = false
  schedule(query.value)
}

function onKey(event: KeyboardEvent): void {
  if (event.isComposing || composing.value)
    return
  if (event.key === 'Escape') {
    event.preventDefault()
    window.quickplay?.search.dismiss()
    return
  }
  if (hits.value.length === 0)
    return
  if (event.key === 'ArrowDown') {
    event.preventDefault()
    active.value = Math.min(active.value + 1, hits.value.length - 1)
    return
  }
  if (event.key === 'ArrowUp') {
    event.preventDefault()
    active.value = Math.max(active.value - 1, 0)
    return
  }
  if (event.key === 'Enter') {
    event.preventDefault()
    accept(active.value)
  }
}

watch(query, value => {
  schedule(value)
})

watch(panelSignature, () => {
  if (!import.meta.client)
    return
  const from = panel.value?.getBoundingClientRect().height ?? 0
  void nextTick(() => {
    animatePanel(from)
  })
})

watch(composing, (active) => {
  if (!import.meta.client)
    return
  window.quickplay?.search.setComposing(active)
})

watch(active, () => {
  if (!import.meta.client)
    return
  document.getElementById(`qp-hit-${active.value}`)?.scrollIntoView({ block: 'nearest' })
})

const offShown = import.meta.client
  ? window.quickplay?.search.onShown(() => {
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
  if (timer !== undefined)
    clearTimeout(timer)
  if (heightTimer !== undefined)
    clearTimeout(heightTimer)
  cancelAnimationFrame(heightFrame)
  if (import.meta.client)
    window.removeEventListener('keydown', onKey, true)
})

onMounted(() => {
  window.addEventListener('keydown', onKey, true)
  if (wantsFocus)
    focusField()
})
</script>

<template>
  <div class="qp-search-body">
    <div class="qp-search-field" :class="status === 'loading' ? 'is-busy' : ''">
      <span class="qp-search-glyph">
        <UIcon name="i-lucide-search" :class="status === 'loading' ? 'qp-search-glyph-icon is-hidden' : 'qp-search-glyph-icon'" />
        <span v-if="status === 'loading'" class="qp-search-spin" />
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
        :aria-expanded="hits.length > 0"
        :aria-controls="hits.length ? 'qp-search-list' : undefined"
        :aria-activedescendant="activeId"
        :placeholder="t('search.placeholder')"
        class="qp-search-input"
        @compositionstart="composing = true"
        @compositionend="onCompositionEnd"
      >
      <UKbd value="escape" color="neutral" variant="subtle" size="sm" class="shrink-0" />
    </div>

    <div ref="panel" class="qp-search-panel">
    <div
      v-if="showBody"
      :key="panelSignature"
      class="qp-search-results"
    >
      <p v-if="hits.length === 0" class="qp-search-note">
        {{ status === 'error' ? t('search.failed') : t('search.empty') }}
      </p>
      <ul
        v-else
        id="qp-search-list"
        role="listbox"
        class="qp-search-list"
        :aria-label="t('search.label')"
      >
        <li v-for="(hit, index) in hits" :key="hit.id" role="presentation">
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
            <span class="qp-search-cover">
              <img
                v-if="coverSrc(hit)"
                :key="coverSrc(hit)"
                :src="coverSrc(hit)"
                alt=""
                draggable="false"
                decoding="async"
                @error="onCoverError(hit.id)"
              >
              <UIcon v-else name="i-lucide-music" class="size-4 text-muted" />
            </span>
            <span class="qp-search-copy">
              <span class="qp-search-title">{{ hit.title }}</span>
              <span class="qp-search-meta">
                <span v-if="subtitle(hit)" class="qp-search-sub">{{ subtitle(hit) }}</span>
                <span class="qp-search-source">
                  <span v-if="!hit.provider || hit.provider === 'qqmusic'" class="qp-search-mark" aria-hidden="true">
                    <QQIcon />
                  </span>
                  <span>{{ providerLabel(hit.provider) }}</span>
                </span>
              </span>
            </span>
            <span v-if="hit.duration !== null" class="qp-search-time">
              {{ formatDuration(hit.duration) }}
            </span>
          </button>
        </li>
      </ul>
    </div>
    </div>
  </div>
</template>

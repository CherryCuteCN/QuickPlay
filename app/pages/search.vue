<script setup lang="ts">
/**
 * The search palette.
 *
 * This file is wiring only: it builds the session ({@link useSearchPalette}), hands a
 * pick to the capsule, and puts the four pieces — field, panel, rail, results — on
 * screen. Query state, paging, and keys live in the composable; the height
 * transition, the rail indicator, and the rows live in their components.
 */

import type { AlbumRef } from '@quickplay/providers'
import { defaultProviderId, isProviderId, providerIds } from '@quickplay/providers/registry'
import type { PluginProviderSource } from '@quickplay/plugins'
import type { CatalogTarget, SearchHit, SearchProvider } from '#shared/search'
import { readLocaleChoice } from '~/utils/i18n'

definePageMeta({ layout: 'search' })

const { t, locale, setLocale } = useI18n()
const catalogTarget = shallowRef<CatalogTarget | null>(null)
const album = shallowRef<CatalogTarget | null>(null)
const artistDetail = ref<{ focus: () => void } | null>(null)

function openCatalog(hit: SearchHit): void {
  if (!isProviderId(hit.provider) || hit.kind === 'song')
    return
  catalogTarget.value = { kind: hit.kind, provider: hit.provider, id: hit.id, name: hit.title, cover: hit.cover }
}

function openAlbum(entry: AlbumRef & { cover?: string | null }): void {
  album.value = { kind: 'album', provider: entry.provider, id: entry.id, name: entry.name, cover: entry.cover ?? null }
}

function backFromDetail(): void {
  if (album.value) {
    album.value = null
    void nextTick(() => artistDetail.value?.focus())
    return
  }
  catalogTarget.value = null
  void nextTick(() => focusField())
}

async function applyLocale(): Promise<void> {
  const next = readLocaleChoice()
  if (!next || next === locale.value)
    return
  await setLocale(next)
}

/**
 * Hands the pick to the capsule.
 *
 * The capsule is a separate renderer, so it only gets the flat copy it can render and
 * re-resolve — never the palette's own state. `subtitle` is the catalog's
 * "artists · album" line, which is the only place the album name survives the search
 * hit shape. The plan badge rides along so the host's play journal can keep it,
 * which is what lets a "recently played" row still say why a track needs VIP.
 *
 * The visible song rows travel too, and the pick's position among them: the play
 * mode decides what plays after a song, so the queue is the result page the
 * listener picked from, not a one-track hand-off.
 *
 * Starting a song deliberately does not surface the pill: the capsule is a manual
 * surface, brought up by its shortcut or the tray, so picking a track here must not
 * drop a panel over whatever the listener is doing.
 */
function openPlayer(hit: SearchHit): void {
  const player = window.quickplay?.player
  if (!player)
    return
  const songs = hits.value.filter(row => row.kind === 'song')
  const index = songs.findIndex(row => row.id === hit.id && row.provider === hit.provider)
  player.play({
    provider: hit.provider,
    id: hit.id,
    name: hit.title,
    artist: hitArtist(hit),
    album: hitAlbum(hit),
    duration: hit.duration,
    artwork: hit.cover,
    membership: hit.membership ?? 'free',
    queue: songs.map(row => ({
      provider: row.provider,
      id: row.id,
      name: row.title,
      artist: hitArtist(row),
      album: hitAlbum(row),
      duration: row.duration,
      artwork: row.cover,
      membership: row.membership ?? 'free',
    })),
    index: index === -1 ? 0 : index,
  })
}

/** The catalog's "artists · album" subtitle, split into the two halves it joins. */
function hitArtist(hit: SearchHit): string {
  if (hit.songArtist !== undefined)
    return hit.songArtist
  const [artists] = (hit.subtitle ?? '').split(' · ')
  return artists ?? ''
}

/** The album half of the subtitle; empty when the catalog reported only artists. */
function hitAlbum(hit: SearchHit): string {
  if (hit.songAlbum !== undefined)
    return hit.songAlbum
  const [, ...album] = (hit.subtitle ?? '').split(' · ')
  return album.join(' · ')
}

const {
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
  accept,
  loadMore,
  selectKind,
  selectProvider,
  setComposing,
  reset,
  onKey: onPaletteKey,
} = useSearchPalette({
  dismiss: () => window.quickplay?.search.dismiss(),
  play: openPlayer,
  openCatalog,
})

const sources = ref<PluginProviderSource[]>([])
const sourceMenuOpen = ref(false)
const sourceItems = computed(() => [
  ...providerIds.map(value => ({ value, label: t(`musicProviders.${value}.name`) })),
  ...sources.value.map(source => ({ value: source.id, label: source.name })),
] satisfies { value: SearchProvider; label: string }[])
const sourceMenuContent = computed(() => ({
  position: 'popper' as const,
  align: 'start' as const,
  sideOffset: 6,
  'aria-label': t('search.source'),
}))

async function refreshSources(): Promise<void> {
  sources.value = await window.quickplay?.pluginSources?.().catch(() => []) ?? []
  if (!isProviderId(provider.value) && !sources.value.some(source => source.id === provider.value))
    selectProvider(defaultProviderId)
}

function changeSource(id: SearchProvider): void {
  selectProvider(id)
  void nextTick(() => focusField())
}

function onKey(event: KeyboardEvent): void {
  if (sourceMenuOpen.value)
    return
  if (event.key !== 'Escape' && event.target instanceof HTMLButtonElement)
    return
  if (event.key === 'Tab' && !catalogTarget.value && open.value)
    return
  if (!catalogTarget.value) {
    onPaletteKey(event)
    return
  }
  if (event.key === 'Escape' && !event.isComposing) {
    event.preventDefault()
    backFromDetail()
  }
}

const { formatCount } = useSearchDisplay()

/** Total hits, shown on the current rail tab once the first batch settles. */
const badgeText = computed(() => (
  status.value === 'ready' && !pending.value && total.value > 0
    ? formatCount(total.value, 'compact')
    : ''
))

/** The field's own focus, so a keyboard reveal can aim at it. */
const fieldApi = ref<{ focus: (select?: boolean) => void } | null>(null)

/** Whether the palette should focus and select its field on the next mount. */
let wantsFocus = false

function focusField(select = false): void {
  fieldApi.value?.focus(select)
}

/**
 * Resets for a fresh reveal and requests focus.
 *
 * The focus lands on the next tick rather than now: the reveal arrives while the
 * window is being shown, and a `focus()` on a field that has not been laid out yet
 * is dropped by the browser.
 */
function reveal(): void {
  resetView()
  wantsFocus = true
  void nextTick(() => {
    focusField(true)
  })
}

function resetView(): void {
  sourceMenuOpen.value = false
  catalogTarget.value = null
  album.value = null
  reset()
}

function clearQuery(): void {
  query.value = ''
  focusField(false)
}

const offShown = import.meta.client
  ? window.quickplay?.search.onShown(() => {
      void applyLocale()
      void refreshSources()
      reveal()
    })
  : undefined
const offReset = import.meta.client
  ? window.quickplay?.search.onReset(resetView)
  : undefined

onScopeDispose(() => {
  offShown?.()
  offReset?.()
  if (import.meta.client)
    window.removeEventListener('keydown', onKey, true)
})

onMounted(() => {
  window.addEventListener('keydown', onKey, true)
  void refreshSources()
  if (wantsFocus)
    focusField(true)
})
</script>

<template>
  <div class="qp-search-body" :data-provider="provider">
    <div v-show="!catalogTarget" class="qp-search-card" :class="open ? 'is-open' : ''">
      <SearchField
        ref="fieldApi"
        :model-value="query"
        :busy="busy"
        :open="open"
        :show-list="showList"
        :active-id="activeId"
        @update:model-value="query = $event"
        @clear="clearQuery"
        @composition-start="setComposing(true)"
        @composition-end="setComposing(false)"
      />

      <PluginExtensionSurface v-if="!catalogTarget" surface="search" compact />

      <SearchPanel :open="open">
        <div class="px-4 pt-2">
          <USelect
            v-model:open="sourceMenuOpen"
            :model-value="provider"
            :items="sourceItems"
            :aria-label="t('search.source')"
            :content="sourceMenuContent"
            color="neutral"
            variant="soft"
            size="sm"
            class="qp-search-source-select h-8 max-w-full cursor-pointer rounded-full font-semibold"
            :ui="{
              content: 'qp-search-source-menu rounded-xl shadow-lg',
              viewport: 'p-1.5',
              item: 'cursor-pointer rounded-lg',
              itemTrailingIcon: 'size-4',
              trailingIcon: 'size-3.5',
            }"
            @update:model-value="changeSource"
          >
            <template #leading>
              <UIcon v-if="provider.startsWith('plugin-')" name="i-lucide-puzzle" class="size-4 shrink-0" />
              <ProviderIcon v-else :provider="provider" class="size-4 shrink-0" />
            </template>
            <template #item-leading="{ item }">
              <span class="qp-search-source-icon">
                <UIcon v-if="item.value.startsWith('plugin-')" name="i-lucide-puzzle" class="size-4" />
                <ProviderIcon v-else :provider="item.value" class="size-4" />
              </span>
            </template>
          </USelect>
        </div>
        <SearchKindRail v-if="isProviderId(provider)" :kind="kind" :badge="badgeText" @select="selectKind" />
        <SearchResults
          :hits="hits"
          :status="status"
          :active="active"
          :pending="pending"
          :paging="paging"
          :has-more="hasMore"
          :total="total"
          @accept="accept"
          @hover="active = $event"
          @more="loadMore"
        />
      </SearchPanel>
    </div>
    <SearchCatalogDetail
      v-if="catalogTarget"
      v-show="!album"
      ref="artistDetail"
      :target="catalogTarget"
      @back="backFromDetail"
      @album="openAlbum"
    />
    <SearchCatalogDetail v-if="album" :target="album" @back="backFromDetail" />
  </div>
</template>

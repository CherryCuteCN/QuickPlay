<script setup lang="ts">
import type { Album, AlbumRef, Artist, ArtistRef, Song } from '@quickplay/providers'
import { QUEUE_LIMIT, type PlayPayload } from '#shared/player'
import type { CatalogTarget } from '#shared/search'

const props = defineProps<{
  target: CatalogTarget
  embedded?: boolean
  backLabel?: string
}>()

const emit = defineEmits<{
  back: []
  album: [album: AlbumRef & { cover?: string | null }]
  artist: [artist: ArtistRef]
}>()

const { t } = useI18n()
const { formatCount, formatDuration, membershipBadge } = useSearchDisplay()
const isArtist = computed(() => props.target.kind === 'artist')
const detail = shallowRef<Artist | Album | null>(null)
const detailLoading = ref(false)
const detailFailed = ref(false)
const tab = ref<'songs' | 'albums'>('songs')
const backButton = ref<HTMLButtonElement | null>(null)
const maxHeight = ref(560)

const cover = computed(() => {
  const entry = detail.value
  return (entry && ('avatar' in entry ? entry.avatar : entry.cover)) || props.target.cover
})
const description = computed(() => {
  const entry = detail.value
  return entry && ('introduction' in entry ? entry.introduction : entry.description)
})
const albumInfo = computed(() => {
  const entry = detail.value
  return entry && 'artists' in entry ? entry : null
})
const artistNames = computed(() => albumInfo.value?.artists.map(artist => artist.name).join(' / '))

async function loadDetail(): Promise<void> {
  const { provider, id, kind } = props.target
  if (detailLoading.value || kind === 'playlist')
    return
  detailLoading.value = true
  detailFailed.value = false
  try {
    detail.value = await window.quickplay.search.catalog(provider, { action: kind, id })
  }
  catch {
    detailFailed.value = true
  }
  finally {
    detailLoading.value = false
  }
}

function usePages<T extends { id: string }>(fetchPage: (page: number) => Promise<{ items: T[], total: number, hasMore: boolean }>) {
  const state = shallowReactive({ items: [] as T[], total: 0, hasMore: true, loading: false, failed: false })
  let nextPage = 1

  async function load(): Promise<void> {
    if (state.loading || !state.hasMore)
      return
    state.loading = true
    state.failed = false
    try {
      const result = await fetchPage(nextPage)
      state.items = [...state.items, ...result.items]
      state.total = result.total
      state.hasMore = result.hasMore
      nextPage += 1
    }
    catch {
      state.failed = true
    }
    finally {
      state.loading = false
    }
  }

  return { state, load }
}

const songs = usePages<Song>(async (page) => {
  const { provider, id, kind } = props.target
  const action = kind === 'playlist' ? 'playlist' : kind === 'artist' ? 'artistSongs' : 'albumSongs'
  const result = await window.quickplay.search.catalog(provider, { action, id, page })
  return { items: result.songs, total: result.total, hasMore: result.hasMore }
})
const albums = usePages<Album>(async (page) => {
  const { provider, id } = props.target
  const result = await window.quickplay.search.catalog(provider, { action: 'artistAlbums', id, page })
  return { items: result.albums, total: result.total, hasMore: result.hasMore }
})
const list = computed(() => tab.value === 'albums' ? albums : songs)
const hasRequestedAlbums = ref(false)

function selectTab(next: 'songs' | 'albums'): void {
  tab.value = next
  if (next === 'albums' && !hasRequestedAlbums.value) {
    hasRequestedAlbums.value = true
    void albums.load()
  }
}

function play(index: number): void {
  const start = Math.min(index, Math.max(0, songs.state.items.length - QUEUE_LIMIT))
  const queue = songs.state.items.slice(start, start + QUEUE_LIMIT).map((song): PlayPayload => ({
    provider: song.provider,
    id: song.id,
    name: song.name,
    artist: song.artists.map(artist => artist.name).join(' / '),
    album: song.album?.name ?? '',
    duration: song.duration,
    artwork: song.album?.cover ?? (isArtist.value ? null : cover.value),
    membership: song.membership,
  }))
  const current = queue[index - start]
  if (current)
    window.quickplay.player.play({ ...current, queue, index: index - start })
}

function focus(): void {
  backButton.value?.focus({ preventScroll: true })
}

defineExpose({ focus })

onMounted(() => {
  maxHeight.value = Math.max(300, Math.min(560, window.screen.availHeight - 24))
  focus()
  void loadDetail()
  void songs.load()
})
</script>

<template>
  <section
    class="qp-catalog"
    :data-provider="target.provider"
    :class="{ 'qp-catalog-embedded': embedded }"
    :style="embedded ? undefined : { maxHeight: `${maxHeight}px` }"
    :aria-label="detail?.name || target.name"
  >
    <div class="qp-catalog-toolbar">
      <button ref="backButton" type="button" class="qp-catalog-button" @click="emit('back')">
        <UIcon name="i-lucide-arrow-left" aria-hidden="true" />
        {{ backLabel ?? t(target.kind === 'album' ? 'search.catalog.backToArtist' : 'search.catalog.backToSearch') }}
      </button>
    </div>
    <div class="qp-catalog-scroll">
      <header class="qp-catalog-hero">
        <SearchCatalogArtwork :cover="cover" :artist="isArtist" />
        <div class="qp-catalog-copy">
          <h1>{{ detail?.name || target.name }}</h1>
          <div class="qp-catalog-meta">
            <span class="qp-catalog-provider">
              <ProviderIcon :provider="target.provider" class="qp-catalog-mark" />
              {{ t('search.catalog.platform', { name: t(`musicProviders.${target.provider}.name`) }) }}
            </span>
            <span v-if="embedded && albumInfo?.artists.length" class="qp-catalog-artists">
              <template v-for="(artist, index) in albumInfo.artists" :key="index">
                <span v-if="index" aria-hidden="true"> / </span>
                <button v-if="artist.id" type="button" class="qp-lib-catalog-link" @click="emit('artist', artist)">{{ artist.name }}</button>
                <span v-else>{{ artist.name }}</span>
              </template>
            </span>
            <span v-else-if="artistNames">{{ artistNames }}</span>
            <time v-if="albumInfo?.releaseDate" :datetime="albumInfo.releaseDate">{{ albumInfo.releaseDate }}</time>
          </div>
        </div>
      </header>

      <UCollapsible v-if="description" class="qp-catalog-description">
        <template #default="{ open }">
          <UButton
            :label="t('search.catalog.description')"
            trailing-icon="i-lucide-chevron-down"
            :ui="{ trailingIcon: open ? 'rotate-180' : '' }"
            color="neutral"
            variant="ghost"
            size="xs"
          />
        </template>
        <template #content>
          <p>{{ description }}</p>
        </template>
      </UCollapsible>
      <div v-if="detailFailed" class="qp-catalog-status" role="status">
        {{ t('search.catalog.detailsFailed') }}
        <button type="button" class="qp-catalog-button" @click="loadDetail">{{ t('search.catalog.retry') }}</button>
      </div>

      <div v-if="isArtist" class="qp-catalog-tabs" role="group" :aria-label="t('search.kindsLabel')">
        <button
          type="button"
          class="qp-catalog-button"
          :aria-pressed="tab === 'songs'"
          @click="selectTab('songs')"
        >{{ t('search.catalog.songs') }}</button>
        <button
          type="button"
          class="qp-catalog-button"
          :aria-pressed="tab === 'albums'"
          @click="selectTab('albums')"
        >{{ t('search.catalog.albums') }}</button>
      </div>
      <h2 v-else class="qp-catalog-list-title">{{ t('search.catalog.songs') }}</h2>

      <ul v-if="tab === 'albums'" class="qp-catalog-albums">
        <li v-for="(album, index) in albums.state.items" :key="`${album.id}-${index}`">
          <button type="button" class="qp-catalog-album" @click="emit('album', album)">
            <SearchCatalogArtwork :cover="album.cover" />
            <span class="qp-catalog-copy">
              <span class="qp-catalog-name">{{ album.name }}</span>
              <time v-if="album.releaseDate" :datetime="album.releaseDate">{{ album.releaseDate }}</time>
            </span>
            <UIcon name="i-lucide-chevron-right" aria-hidden="true" />
          </button>
        </li>
      </ul>
      <ol v-else class="qp-catalog-songs">
        <li v-for="(song, index) in songs.state.items" :key="`${song.id}-${index}`" class="qp-catalog-track">
          <button type="button" class="qp-catalog-song" @click="play(index)">
            <span class="qp-catalog-track-number" aria-hidden="true">
              <span>{{ index + 1 }}</span>
              <UIcon name="i-lucide-play" />
            </span>
            <span class="qp-catalog-copy">
              <span class="qp-catalog-track-title">
                <span class="qp-catalog-name">{{ song.name }}</span>
                <span v-if="song.membership !== 'free'" class="qp-search-member" :data-plan="song.membership">
                  {{ membershipBadge(song.membership, song.provider) }}
                </span>
              </span>
              <span v-if="!embedded">{{ song.artists.map(artist => artist.name).join(' / ') }}</span>
            </span>
            <span v-if="song.duration !== null">{{ formatDuration(song.duration) }}</span>
          </button>
          <span v-if="embedded && song.artists.length" class="qp-catalog-artists qp-catalog-track-artists">
            <template v-for="(artist, offset) in song.artists" :key="offset">
              <span v-if="offset" aria-hidden="true"> / </span>
              <span v-if="!artist.id || (isArtist && artist.id === target.id)">{{ artist.name }}</span>
              <button v-else type="button" class="qp-lib-catalog-link" @click="emit('artist', artist)">{{ artist.name }}</button>
            </template>
          </span>
          <button
            v-if="isArtist && song.album"
            type="button"
            class="qp-catalog-button qp-catalog-track-album"
            :title="song.album.name"
            @click="emit('album', song.album)"
          >{{ song.album.name }}</button>
        </li>
      </ol>

      <div class="qp-catalog-status" role="status">
        <span v-if="list.state.loading">{{ t('search.loadingMore') }}</span>
        <span v-else-if="list.state.failed">{{ t('search.catalog.listFailed') }}</span>
        <span v-else-if="!list.state.items.length">{{ t(tab === 'albums' ? 'search.catalog.noAlbums' : 'search.catalog.noSongs') }}</span>
        <span v-else-if="list.state.total > 0">{{ t('search.progress', {
          shown: formatCount(list.state.items.length, 'standard'),
          total: formatCount(list.state.total, 'standard'),
        }) }}</span>
        <button
          v-if="list.state.hasMore"
          type="button"
          class="qp-catalog-button"
          :disabled="list.state.loading"
          @click="list.load"
        >{{ t(list.state.failed ? 'search.catalog.retry' : 'search.catalog.loadMore') }}</button>
      </div>
    </div>
  </section>
</template>

<style src="~/assets/css/catalog.css"></style>

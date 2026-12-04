<script setup lang="ts">
/**
 * One row of the library sheet.
 *
 * A song and a playlist read differently but occupy one grid: a cover, two lines
 * of copy, and a trailing fact. The plan badge lives on the title line because it
 * is the reason a row can fail to play. The play button sits behind the separate
 * artist and album buttons so each action has its own hit target.
 */

import { isProviderId } from '@quickplay/providers/registry'
import type { LibraryPlaylistRow, LibrarySong } from '#shared/library'

const props = defineProps<{
  /** Either a song or a playlist; exactly one is set. */
  song?: LibrarySong
  playlist?: LibraryPlaylistRow
  index: number
  order: number
  active: boolean
}>()

const emit = defineEmits<{
  hover: [index: number]
  accept: [index: number]
  catalog: [song: LibrarySong, kind: 'artist' | 'album', name: string, id?: string]
}>()

const { t, locale } = useI18n()

/** One alternate CDN to fall back to, the same rule the search rows follow. */
const attempt = ref(0)

const cover = computed(() => {
  const raw = props.song?.artwork ?? props.playlist?.cover ?? null
  if (!raw)
    return undefined
  if (attempt.value <= 0)
    return raw
  if (attempt.value > 1)
    return undefined
  const alternate = raw.replace('://y.gtimg.cn/', '://y.qq.com/')
  return alternate === raw ? undefined : alternate
})

const title = computed(() => props.song?.name ?? props.playlist?.name ?? '')

const artists = computed(() => props.song?.artists
  ?? props.song?.artist.split(' / ').filter(Boolean).map(name => ({ name, id: undefined })) ?? [])

/** The playlist's meta line: owner · count. */
const meta = computed(() => {
  const row = props.playlist
  if (!row)
    return null
  const parts: string[] = []
  if (row.system === 'liked')
    parts.push(t('library.systemLiked'))
  else if (row.owner)
    parts.push(row.owner)
  if (row.songCount !== null)
    parts.push(t('library.songCount', { count: formatCount(row.songCount) }))
  return parts.length > 0 ? parts.join(' · ') : null
})

const trailing = computed(() => {
  if (props.song)
    return formatDuration(props.song.duration)
  if (props.playlist && props.playlist.songCount !== null)
    return formatCount(props.playlist.songCount)
  return ''
})

const membership = computed(() => props.song?.membership ?? 'free')

function formatCount(value: number): string {
  return new Intl.NumberFormat(locale.value, { notation: 'compact', maximumFractionDigits: 1 }).format(value)
}

function formatDuration(seconds: number | null): string {
  if (seconds === null || !Number.isFinite(seconds) || seconds < 0)
    return ''
  const whole = Math.round(seconds)
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`
}
</script>

<template>
  <li
    :id="`qp-lib-${index}`"
    class="qp-lib-row qp-lib-hit"
    :class="active ? 'is-active' : ''"
    :style="{ '--i': String(order % 10) }"
    @mouseenter="emit('hover', index)"
    @focusin="emit('hover', index)"
  >
    <button
      type="button"
      class="qp-lib-row-action"
      :aria-label="song ? t('library.playSong', { name: title }) : title"
      @mousedown.prevent
      @click="emit('accept', index)"
    />
    <span class="qp-lib-cover" :class="playlist ? 'is-list' : ''">
      <img
        v-if="cover"
        :key="cover"
        :src="cover"
        alt=""
        draggable="false"
        decoding="async"
        @error="attempt += 1"
      >
      <UIcon
        v-else
        :name="playlist ? (playlist.system === 'liked' ? 'i-lucide-heart' : 'i-lucide-list-music') : 'i-lucide-music'"
        class="qp-lib-cover-icon"
      />
      <span v-if="song" class="qp-lib-play" aria-hidden="true">
        <svg class="qp-lib-play-icon" viewBox="0 0 12 12">
          <path d="M3.2 1.6v8.8l7.2-4.4-7.2-4.4z" />
        </svg>
      </span>
      <span v-else class="qp-lib-open" aria-hidden="true">
        <UIcon name="i-lucide-chevron-right" class="qp-lib-open-icon" />
      </span>
    </span>

    <span class="qp-lib-copy">
      <span class="qp-lib-title-row">
        <span class="qp-lib-title">{{ title }}</span>
        <span
          v-if="membership !== 'free'"
          class="qp-lib-member"
          :data-plan="membership"
        >{{ t(isProviderId(song?.provider) ? `musicProviders.${song.provider}.plans.${membership}` : `settings.quality.platformPlans.${membership}`) }}</span>
      </span>
      <span v-if="song && (artists.length || song.album)" class="qp-lib-meta">
        <template v-for="(artist, offset) in artists" :key="offset">
          <span v-if="offset" aria-hidden="true"> / </span>
          <button
            type="button"
            class="qp-lib-catalog-link"
            :title="artist.name"
            @click="emit('catalog', song, 'artist', artist.name, artist.id)"
          >{{ artist.name }}</button>
        </template>
        <span v-if="artists.length && song.album" aria-hidden="true"> · </span>
        <button
          v-if="song.album"
          type="button"
          class="qp-lib-catalog-link"
          :title="song.album"
          @click="emit('catalog', song, 'album', song.album, song.albumRef?.id)"
        >{{ song.album }}</button>
      </span>
      <span v-else-if="meta" class="qp-lib-meta">{{ meta }}</span>
    </span>

    <span v-if="trailing" class="qp-lib-trailing">{{ trailing }}</span>
  </li>
</template>

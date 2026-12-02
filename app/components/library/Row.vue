<script setup lang="ts">
/**
 * One row of the library sheet.
 *
 * A song and a playlist read differently but occupy one grid: a cover, two lines
 * of copy, and a trailing fact. The plan badge lives on the title line because it
 * is the reason a row can fail to play, and the row as a whole is one button so
 * the pointer and the keyboard agree on what a "row" is.
 */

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

/** The meta line: artists · album for a song, owner · count for a playlist. */
const meta = computed(() => {
  if (props.song) {
    const parts = [props.song.artist, props.song.album].filter(part => part.length > 0)
    return parts.length > 0 ? parts.join(' · ') : null
  }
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
  <li role="presentation" class="qp-lib-row" :style="{ '--i': String(order % 10) }">
    <button
      :id="`qp-lib-${index}`"
      type="button"
      role="option"
      :aria-selected="active"
      class="qp-lib-hit"
      :class="active ? 'is-active' : ''"
      @mouseenter="emit('hover', index)"
      @mousedown.prevent
      @click="emit('accept', index)"
    >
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
          >{{ t(`library.memberships.${membership}`) }}</span>
        </span>
        <span v-if="meta" class="qp-lib-meta">{{ meta }}</span>
      </span>

      <span v-if="trailing" class="qp-lib-trailing">{{ trailing }}</span>
    </button>
  </li>
</template>

<script setup lang="ts">
/**
 * One result row.
 *
 * A cover with exactly one alternate CDN to fall back to, the title with its plan
 * badge, a "artists · album" meta line, and either a duration or a play count.
 * The row is a `role="option"` button so the whole hit is one click target and
 * one keyboard stop; the listbox above owns arrow-key movement.
 */

import { getProvider, isProviderId } from '@quickplay/providers/registry'
import type { SearchHit } from '#shared/search'

const props = defineProps<{
  hit: SearchHit
  /** Position in the list, which is what the option id and ARIA cursor use. */
  index: number
  active: boolean
  /** Stagger slot, so the entrance wave stays under a screen's worth. */
  order: number
}>()

const emit = defineEmits<{
  accept: [index: number]
  hover: [index: number]
}>()

const { t } = useI18n()
const { coverIcon, coverClass, coverSrc, meta, trailing, membershipBadge } = useSearchDisplay()

/**
 * How many CDN attempts this row's cover has burnt.
 *
 * Local to the row rather than a map keyed by id in the parent: a row is
 * remounted when its id changes, so the counter's lifetime is exactly the row's,
 * and the parent never has to garbage-collect stale keys.
 */
const attempt = ref(0)
const src = computed(() => coverSrc(props.hit.cover, attempt.value))
const opensCatalog = computed(() => props.hit.kind === 'artist' || (props.hit.kind === 'playlist' && getProvider(props.hit.provider)?.searchPlaylistDetails))
</script>

<template>
  <li role="presentation" class="qp-search-row" :style="{ '--i': String(order % 8) }">
    <button
      :id="`qp-hit-${index}`"
      type="button"
      role="option"
      :aria-selected="active"
      class="qp-search-hit"
      :class="active ? 'is-active' : ''"
      @mouseenter="emit('hover', index)"
      @mousedown.prevent
      @click="emit('accept', index)"
    >
      <span class="qp-search-cover" :class="coverClass(hit)">
        <img
          v-if="src"
          :key="src"
          :src="src"
          alt=""
          draggable="false"
          decoding="async"
          @error="attempt += 1"
        >
        <UIcon v-else :name="coverIcon(hit)" class="qp-search-cover-icon" />
        <span v-if="!opensCatalog" class="qp-search-play" aria-hidden="true">
          <svg class="qp-search-play-icon" viewBox="0 0 12 12">
            <path d="M3.2 1.6v8.8l7.2-4.4-7.2-4.4z" />
          </svg>
        </span>
      </span>
      <span class="qp-search-copy">
        <span class="qp-search-title-row">
          <span class="qp-search-title">{{ hit.title }}</span>
          <span
            v-if="hit.membership && hit.membership !== 'free'"
            class="qp-search-member"
            :data-plan="hit.membership"
          >{{ membershipBadge(hit.membership, hit.provider) }}</span>
        </span>
        <span class="qp-search-meta">
          <span v-if="meta(hit)" class="qp-search-sub">{{ meta(hit) }}</span>
          <span class="qp-search-source">
            <span v-if="hit.provider === 'qqmusic' || hit.provider === 'netease'" class="qp-search-mark" aria-hidden="true">
              <ProviderIcon :provider="hit.provider" />
            </span>
            <span>{{ hit.providerName ?? (isProviderId(hit.provider) ? t(`musicProviders.${hit.provider}.name`) : hit.provider) }}</span>
          </span>
        </span>
      </span>
      <span v-if="trailing(hit)" class="qp-search-time">{{ trailing(hit) }}</span>
      <UIcon v-else-if="opensCatalog" name="i-lucide-chevron-right" class="qp-search-time" aria-hidden="true" />
    </button>
  </li>
</template>

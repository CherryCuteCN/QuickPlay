<script setup lang="ts">
/**
 * The line itself, cut into tokens and glyphs.
 *
 * The split exists because the animation moves *glyphs* while the sweep measures
 * *tokens*: a word is crossed at a constant pixels-per-second rate regardless of how
 * many letters it has, and each letter inside it leans on its own spring. Splitting
 * once into `span`s means the frame loop only ever writes styles onto nodes that
 * already exist.
 *
 * The frames that drive those writes need the row elements directly. They are
 * handed to the parent through a stable `rows` object rather than through a template
 * ref: while a line swaps, both the leaving and the entering block are briefly in the
 * DOM, and a single `ref` would be cleared by the departing copy — losing the element
 * that is actually on screen. This component clears only what it owns.
 */

import type { LyricGlyph } from '@quickplay/lyrics'
import type { LyricRows } from '~/utils/lyrics-motion'

const props = defineProps<{
  /** The current line, so the block remounts on change and the cache is rebuilt. */
  frameIndex: number
  /** Every token on the line, in order. */
  tokens: readonly { script: string }[]
  /** Each token's glyphs, in the same order. */
  glyphs: readonly LyricGlyph[][]
  /** True where a space belongs between this token and the next. */
  gaps: readonly boolean[]
  translation: string
  romanization: string
  /** Written on mount and cleared on unmount, for the frame loop's measurements. */
  rows: LyricRows
}>()

const lineEl = ref<HTMLElement | null>(null)
const translationEl = ref<HTMLElement | null>(null)
const romanizationEl = ref<HTMLElement | null>(null)

onMounted(() => {
  props.rows.line = lineEl.value
  registerSupplements()
})

function registerSupplements(): void {
  if (props.rows.line === lineEl.value) {
    props.rows.translation = translationEl.value
    props.rows.romanization = romanizationEl.value
  }
}

watch([translationEl, romanizationEl], registerSupplements, { flush: 'post' })

// A new line mounts before the old one unmounts with a keyed transition, so this
// clears only the elements it still owns — otherwise the leaving copy would blank the
// node the entering copy just registered.
onBeforeUnmount(() => {
  if (props.rows.line === lineEl.value) {
    props.rows.line = null
    props.rows.translation = null
    props.rows.romanization = null
  }
})
</script>

<template>
  <div class="qp-lyrics-block">
    <p ref="lineEl" class="qp-lyrics-line">
      <span class="qp-lyrics-run">
        <span
          v-for="(token, index) in tokens"
          :key="`${frameIndex}-${index}`"
          class="qp-lyrics-token"
          :class="gaps[index] ? 'has-gap' : ''"
        >
          <span
            v-for="(glyph, place) in glyphs[index]"
            :key="`${frameIndex}-${index}-${place}`"
            class="qp-lyrics-glyph"
          >{{ glyph.text }}</span>
        </span>
      </span>
    </p>
    <p v-if="romanization" ref="romanizationEl" class="qp-lyrics-supplement">
      <span class="qp-lyrics-run">{{ romanization }}</span>
    </p>
    <p v-if="translation" ref="translationEl" class="qp-lyrics-supplement">
      <span class="qp-lyrics-run">{{ translation }}</span>
    </p>
  </div>
</template>

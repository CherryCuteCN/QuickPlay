<script setup lang="ts">
/**
 * The palette's field: search glyph, input, clear button, and progress hairline.
 *
 * A presentational wrapper — the query itself belongs to the palette session, so
 * this component only reports what was typed and what keys were pressed, and
 * exposes `focus` for the page to aim at when the window opens.
 */

const props = defineProps<{
  modelValue: string
  /** A request is in flight: spinner in place of the glyph, hairline running. */
  busy: boolean
  open: boolean
  showList: boolean
  activeId: string | undefined
}>()

const emit = defineEmits<{
  'update:modelValue': [value: string]
  clear: []
  compositionStart: []
  compositionEnd: []
}>()

const { t } = useI18n()

const field = ref<HTMLInputElement | null>(null)

function focus(select = false): void {
  const input = field.value
  if (!input)
    return
  input.focus()
  if (select)
    input.select()
}

defineExpose({ focus })
</script>

<template>
  <div class="qp-search-field" :class="busy ? 'is-busy' : ''">
    <span class="qp-search-glyph">
      <UIcon name="i-lucide-search" class="qp-search-glyph-icon" :class="busy ? 'is-hidden' : ''" />
      <span v-if="busy" class="qp-search-spin" />
    </span>
    <input
      ref="field"
      :value="modelValue"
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
      @input="emit('update:modelValue', ($event.target as HTMLInputElement).value)"
      @compositionstart="emit('compositionStart')"
      @compositionend="emit('compositionEnd')"
    >
    <button
      v-if="props.modelValue.length > 0"
      type="button"
      class="qp-search-clear"
      :aria-label="t('search.clear')"
      @mousedown.prevent
      @click="emit('clear')"
    >
      <UIcon name="i-lucide-x" class="qp-search-clear-icon" />
    </button>
    <UKbd value="escape" color="neutral" variant="subtle" size="sm" class="shrink-0" />
    <span class="qp-search-progress" aria-hidden="true"><span /></span>
  </div>
</template>

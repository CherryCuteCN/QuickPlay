<script setup lang="ts">
/**
 * The platform chip: which provider the shelves are being read from, and the
 * switch that changes it.
 *
 * The sheet is one list over several platforms — "my playlists" means whatever
 * the signed-in platform says it means — so the header has to name the platform
 * every row came from. Naming it in a chip that also opens the list keeps the
 * two halves of that fact in one control: the answer is always on screen, and
 * the way to change it is the same place.
 *
 * The menu is deliberately a popover rather than a select: each row carries the
 * platform's own mark, which is what makes two platforms distinguishable before
 * the label is read.
 */

import { libraryProviderIds, type LibraryProviderId } from '#shared/library'

const props = defineProps<{
  /** The platform currently on screen. */
  provider: LibraryProviderId
}>()

const emit = defineEmits<{ select: [provider: LibraryProviderId] }>()

const { t } = useI18n()

const open = ref(false)
const root = ref<HTMLElement | null>(null)

/** The platforms a listener may pick from, in catalog order. */
const options = libraryProviderIds

function labelOf(id: LibraryProviderId): string {
  return t(`library.providers.${id}`)
}

function toggle(): void {
  open.value = !open.value
}

function choose(next: LibraryProviderId): void {
  open.value = false
  if (next !== props.provider)
    emit('select', next)
}

/** Closes the menu when the click landed anywhere else — the list, the rail. */
function onPointerDown(event: PointerEvent): void {
  if (!open.value)
    return
  const target = event.target
  if (target instanceof Node && root.value?.contains(target))
    return
  open.value = false
}

/**
 * The page owns Escape, because the same key dismisses the sheet. Exposing the
 * close lets the header shut the menu first — a menu that swallowed the whole
 * panel to be dismissed would be a worse trade than one that closes on the
 * second press.
 */
function close(): boolean {
  if (!open.value)
    return false
  open.value = false
  return true
}

defineExpose({ close })

watch(open, (value) => {
  if (!import.meta.client)
    return
  if (value)
    document.addEventListener('pointerdown', onPointerDown, true)
  else
    document.removeEventListener('pointerdown', onPointerDown, true)
})

onScopeDispose(() => {
  if (!import.meta.client)
    return
  document.removeEventListener('pointerdown', onPointerDown, true)
})
</script>

<template>
  <div ref="root" class="qp-lib-platform">
    <button
      type="button"
      class="qp-lib-platform-chip"
      :class="open ? 'is-open' : ''"
      aria-haspopup="listbox"
      :aria-expanded="open"
      :aria-label="t('library.switchPlatform', { provider: labelOf(provider) })"
      :title="t('library.switchPlatform', { provider: labelOf(provider) })"
      @mousedown.prevent
      @click="toggle"
    >
      <QQIcon v-if="provider === 'qqmusic'" class="qp-lib-platform-mark" />
      <UIcon v-else name="i-lucide-radio" class="qp-lib-platform-mark" />
      <span class="qp-lib-platform-name">{{ labelOf(provider) }}</span>
      <UIcon name="i-lucide-chevron-down" class="qp-lib-platform-caret" />
    </button>

    <ul v-if="open" class="qp-lib-platform-menu" role="listbox" :aria-label="t('library.platformGroup')">
      <li v-for="id in options" :key="id" role="presentation">
        <button
          type="button"
          role="option"
          class="qp-lib-platform-option"
          :class="id === provider ? 'is-current' : ''"
          :aria-selected="id === provider"
          @mousedown.prevent
          @click="choose(id)"
        >
          <QQIcon v-if="id === 'qqmusic'" class="qp-lib-platform-mark" />
          <UIcon v-else name="i-lucide-radio" class="qp-lib-platform-mark" />
          <span class="qp-lib-platform-option-name">{{ labelOf(id) }}</span>
          <UIcon v-if="id === provider" name="i-lucide-check" class="qp-lib-platform-check" />
        </button>
      </li>
    </ul>
  </div>
</template>

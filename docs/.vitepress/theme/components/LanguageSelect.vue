<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useData, withBase } from 'vitepress'

defineProps<{
  /** Accessible name for the language picker, e.g. "Language". */
  label: string
}>()

const { site, localeIndex, page } = useData()

const options = computed(() =>
  Object.entries(site.value.locales).map(([key, locale]) => ({
    key,
    label: locale.label,
  })),
)

const currentLink = computed(
  () =>
    site.value.locales[localeIndex.value]?.link
    || (localeIndex.value === 'root' ? '/' : `/${localeIndex.value}/`),
)

/**
 * Mirrors the current page into another locale, the same way the default
 * theme's navigation-bar menu does: strip the active locale prefix off the
 * source path, then prepend the target locale link.
 */
function linkTo(key: string, link: string | undefined) {
  const root = (link || (key === 'root' ? '/' : `/${key}/`)).replace(/\/$/, '')
  const path = page.value.relativePath
    .slice(currentLink.value.length - 1)
    .replace(/(^|\/)index\.md$/, '$1')
    .replace(/\.md$/, site.value.cleanUrls ? '' : '.html')
  return `${root}${path.startsWith('/') ? path : `/${path}`}`
}

const currentIndex = computed(() =>
  options.value.findIndex(option => option.key === localeIndex.value),
)
const currentLabel = computed(() => options.value[currentIndex.value]?.label ?? '')

const open = ref(false)
const activeIndex = ref(0)
const rootEl = ref<HTMLElement | null>(null)
const triggerEl = ref<HTMLButtonElement | null>(null)
const listEl = ref<HTMLElement | null>(null)

function optionId(key: string) {
  return `language-option-${key}`
}

const activeOptionId = computed(() => {
  const option = options.value[activeIndex.value]
  return option ? optionId(option.key) : undefined
})

function openMenu() {
  open.value = true
  activeIndex.value = Math.max(currentIndex.value, 0)
  nextTick(() => listEl.value?.focus())
}

function closeMenu(restoreFocus = true) {
  if (!open.value) {
    return
  }
  open.value = false
  if (restoreFocus) {
    triggerEl.value?.focus()
  }
}

function choose(key: string) {
  open.value = false
  if (key === localeIndex.value) {
    triggerEl.value?.focus()
    return
  }
  // A full navigation keeps every locale-dependent surface (nav, sidebar,
  // footer) in sync, matching the default theme's locale links.
  window.location.assign(withBase(linkTo(key, site.value.locales[key]?.link)))
}

function moveActive(step: number) {
  const total = options.value.length
  if (total === 0) {
    return
  }
  activeIndex.value = (activeIndex.value + step + total) % total
}

function onTriggerKeydown(event: KeyboardEvent) {
  if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(event.key)) {
    event.preventDefault()
    openMenu()
  }
}

function onListKeydown(event: KeyboardEvent) {
  switch (event.key) {
    case 'ArrowDown':
      event.preventDefault()
      moveActive(1)
      break
    case 'ArrowUp':
      event.preventDefault()
      moveActive(-1)
      break
    case 'Home':
      event.preventDefault()
      activeIndex.value = 0
      break
    case 'End':
      event.preventDefault()
      activeIndex.value = options.value.length - 1
      break
    case 'Enter':
    case ' ': {
      event.preventDefault()
      const option = options.value[activeIndex.value]
      if (option) {
        choose(option.key)
      }
      break
    }
    case 'Escape':
      event.preventDefault()
      closeMenu()
      break
    case 'Tab':
      closeMenu(false)
      break
  }
}

// Keep the highlighted row visible while moving with the keyboard.
watch(activeIndex, (index) => {
  if (!open.value) {
    return
  }
  const item = listEl.value?.children[index] as HTMLElement | undefined
  item?.scrollIntoView({ block: 'nearest' })
})

function onPointerDown(event: PointerEvent) {
  if (open.value && !rootEl.value?.contains(event.target as Node)) {
    closeMenu(false)
  }
}

onMounted(() => document.addEventListener('pointerdown', onPointerDown))
onBeforeUnmount(() => document.removeEventListener('pointerdown', onPointerDown))
</script>

<template>
  <div ref="rootEl" class="relative w-full max-w-[17rem]">
    <button
      ref="triggerEl"
      type="button"
      class="flex h-11 w-full items-center justify-between gap-3 rounded-full border border-zinc-300 bg-transparent px-5 text-sm text-zinc-700 transition-colors hover:border-zinc-400 hover:text-zinc-900 focus:border-zinc-500 focus:outline-none dark:border-zinc-700 dark:text-zinc-300 dark:hover:border-zinc-500 dark:hover:text-zinc-50 dark:focus:border-zinc-400"
      :aria-label="label"
      aria-haspopup="listbox"
      aria-controls="language-options"
      :aria-expanded="open"
      @click="open ? closeMenu() : openMenu()"
      @keydown="onTriggerKeydown"
    >
      <span class="truncate text-left whitespace-nowrap">{{ currentLabel }}</span>
      <svg
        class="h-4 w-4 shrink-0 text-zinc-400 transition-transform duration-200 dark:text-zinc-500"
        :class="open ? 'rotate-180' : ''"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        stroke-width="2"
        stroke-linecap="round"
        stroke-linejoin="round"
        aria-hidden="true"
      >
        <path d="m6 9 6 6 6-6" />
      </svg>
    </button>

    <Transition name="language-menu">
      <ul
        v-if="open"
        id="language-options"
        ref="listEl"
        role="listbox"
        tabindex="-1"
        :aria-label="label"
        :aria-activedescendant="activeOptionId"
        class="absolute top-full left-0 z-30 mt-2 max-h-72 w-max min-w-full overflow-y-auto rounded-xl border border-zinc-200 bg-white p-1.5 shadow-lg shadow-zinc-900/10 focus:outline-none dark:border-zinc-700 dark:bg-zinc-900 dark:shadow-black/40"
        @keydown="onListKeydown"
      >
        <li
          v-for="(option, index) in options"
          :id="optionId(option.key)"
          :key="option.key"
          role="option"
          :aria-selected="option.key === localeIndex"
          class="flex cursor-pointer items-center gap-2.5 rounded-lg px-3 py-2 text-sm transition-colors"
          :class="
            index === activeIndex
              ? 'bg-zinc-100 text-zinc-900 dark:bg-zinc-800 dark:text-zinc-50'
              : 'text-zinc-600 dark:text-zinc-300'
          "
          @click="choose(option.key)"
          @pointermove="activeIndex = index"
        >
          <span class="flex-1 whitespace-nowrap">{{ option.label }}</span>
          <svg
            v-if="option.key === localeIndex"
            class="h-4 w-4 shrink-0 text-emerald-500 dark:text-emerald-400"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2.5"
            stroke-linecap="round"
            stroke-linejoin="round"
            aria-hidden="true"
          >
            <path d="m5 12 5 5L20 7" />
          </svg>
        </li>
      </ul>
    </Transition>
  </div>
</template>

<style scoped>
.language-menu-enter-active,
.language-menu-leave-active {
  transition: opacity 0.15s ease, transform 0.15s ease;
}

.language-menu-enter-from,
.language-menu-leave-to {
  opacity: 0;
  transform: translateY(-4px) scale(0.98);
}

@media (prefers-reduced-motion: reduce) {
  .language-menu-enter-active,
  .language-menu-leave-active {
    transition: none;
  }
}
</style>

<script setup lang="ts">
import { computed } from 'vue'
import { useData, withBase } from 'vitepress'

defineProps<{
  /** Accessible name for the select, e.g. "Language". */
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

function onChange(event: Event) {
  const key = (event.target as HTMLSelectElement).value
  if (key === localeIndex.value) {
    return
  }
  // A full navigation keeps every locale-dependent surface (nav, sidebar,
  // footer) in sync, matching the default theme's locale links.
  window.location.assign(withBase(linkTo(key, site.value.locales[key]?.link)))
}
</script>

<template>
  <div class="relative w-full max-w-[15rem]">
    <select
      :value="localeIndex"
      :aria-label="label"
      class="h-11 w-full cursor-pointer appearance-none rounded-full border border-zinc-300 bg-transparent py-0 pr-10 pl-5 text-sm text-zinc-700 transition-colors hover:border-zinc-400 focus:border-zinc-500 focus:outline-none dark:border-zinc-700 dark:text-zinc-200 dark:hover:border-zinc-500 dark:focus:border-zinc-400"
      @change="onChange"
    >
      <option
        v-for="option in options"
        :key="option.key"
        :value="option.key"
        :selected="option.key === localeIndex"
      >
        {{ option.label }}
      </option>
    </select>
    <svg
      class="pointer-events-none absolute top-1/2 right-4 h-4 w-4 -translate-y-1/2 text-zinc-500 dark:text-zinc-400"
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
  </div>
</template>

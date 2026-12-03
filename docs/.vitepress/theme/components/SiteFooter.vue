<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useData, withBase } from 'vitepress'

import { useFooterStrings } from '../i18n'
import LanguageSelect from './LanguageSelect.vue'

const { frontmatter, isDark, localeIndex, site } = useData()
const strings = useFooterStrings()

// Render the build year first, then refresh it on the client so the footer
// shows the reader's own year instead of the deploy date.
const year = ref(new Date().getFullYear())
onMounted(() => {
  year.value = new Date().getFullYear()
})

// Active locale root (`''` for the default locale, `'/zh'` for Chinese), used
// to keep footer links inside the locale the reader is browsing.
const localeRoot = computed(() => {
  const link = site.value.locales[localeIndex.value]?.link
  if (link) {
    return link.replace(/\/$/, '')
  }
  return localeIndex.value === 'root' ? '' : `/${localeIndex.value}`
})

function localeHref(path: string) {
  return withBase(`${localeRoot.value}${path}`)
}

const themeLabel = computed(() =>
  isDark.value ? strings.value.switchToLight : strings.value.switchToDark,
)
const themeText = computed(() => (isDark.value ? strings.value.dark : strings.value.light))

const copyrightText = computed(() =>
  strings.value.copyright.replace('{year}', String(year.value)),
)

// The footer belongs to landing pages only. Article pages end with the
// previous/next navigation, so they skip it unless a page opts in with
// `footer: true`; `footer: false` still forces it off anywhere.
const showFooter = computed(() => {
  if (frontmatter.value.footer === false) {
    return false
  }
  return frontmatter.value.footer === true || frontmatter.value.layout === 'home'
})

const linkClass = '-ml-2 w-fit self-start rounded-md px-2 py-1.5 text-sm text-zinc-600 transition-colors hover:text-zinc-900 hover:underline active:bg-zinc-100 dark:text-zinc-400 dark:hover:text-zinc-100 dark:active:bg-zinc-800'
const legalClass = '-my-2 inline-block w-fit py-2 text-[0.8125rem] text-zinc-500 transition-colors hover:text-zinc-900 sm:text-sm sm:text-zinc-600 dark:text-zinc-400 dark:hover:text-zinc-100'
</script>

<template>
  <footer
    v-if="showFooter"
    class="w-full mt-16 border-t border-zinc-200/80 dark:border-zinc-800"
  >
    <div class="mx-auto w-full px-4 py-14 sm:px-8 sm:py-16 lg:px-10 lg:py-20">
      <div class="grid grid-cols-2 gap-x-8 gap-y-12 sm:grid-cols-3 lg:grid-cols-12">
        <!-- Language -->
        <div
          class="col-span-2 flex flex-col gap-4 sm:col-span-3 lg:col-span-4"
          role="group"
          aria-labelledby="footer-language"
        >
          <p id="footer-language" class="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
            {{ strings.language }}
          </p>
          <LanguageSelect :label="strings.language" />
        </div>

        <!-- Site -->
        <nav
          class="flex flex-col gap-4 lg:col-span-3 lg:col-start-6"
          aria-labelledby="footer-site"
        >
          <p id="footer-site" class="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
            {{ strings.site }}
          </p>
          <div class="flex flex-col gap-1">
            <a
              v-for="item in strings.siteLinks"
              :key="item.path"
              :href="localeHref(item.path)"
              :class="linkClass"
            >
              {{ item.label }}
            </a>
          </div>
        </nav>

        <!-- Social -->
        <nav
          class="flex flex-col gap-4 lg:col-span-3 lg:col-start-10"
          aria-labelledby="footer-social"
        >
          <p id="footer-social" class="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
            {{ strings.social }}
          </p>
          <div class="flex flex-col gap-1">
            <a
              v-for="item in strings.socialLinks"
              :key="item.href"
              :href="item.href"
              :class="linkClass"
              target="_blank"
              rel="noopener noreferrer"
            >
              {{ item.label }}
            </a>
          </div>
        </nav>
      </div>
    </div>

    <!-- Bottom bar: narrow screens put the logo and theme toggle on one row,
         from `sm` up the logo/toggle row fills the free space so the legal
         block is pushed to the right edge. -->
    <div>
      <div
        class="mx-auto flex w-full flex-col gap-3 px-4 pt-8 pb-[max(2rem,env(safe-area-inset-bottom))] sm:flex-row sm:flex-wrap sm:items-center sm:gap-4 sm:px-8 sm:py-12 lg:px-10"
      >
        <div class="flex w-full items-center justify-between gap-3 sm:w-auto sm:flex-1">
          <div class="flex shrink-0 items-center gap-3">
            <!-- Author brand mark links out to the umbrella site. -->
            <a
              href="https://home.dgct.cc"
              target="_blank"
              rel="noopener noreferrer"
              class="flex items-center transition-opacity hover:opacity-80"
              :aria-label="strings.authorHomeLabel"
            >
              <img
                :src="withBase('/brand/cherryzzz-logo-white.webp')"
                alt=""
                width="1455"
                height="286"
                class="h-7 w-auto object-contain sm:h-8 dark:hidden"
              >
              <img
                :src="withBase('/brand/cherryzzz-logo-dark.webp')"
                alt=""
                width="1455"
                height="286"
                class="hidden h-7 w-auto object-contain sm:h-8 dark:block"
              >
            </a>
            <span
              class="inline-block h-6 w-[3px] shrink-0 rounded-full bg-zinc-300 sm:h-7 dark:bg-zinc-700"
              aria-hidden="true"
            ></span>
            <!-- Product logo stays on this site. -->
            <a
              :href="localeHref('/')"
              class="flex items-center transition-opacity hover:opacity-80"
              :aria-label="strings.productHomeLabel"
            >
              <img
                :src="withBase('/brand/logo.png')"
                alt=""
                width="1200"
                height="353"
                class="h-7 w-auto object-contain sm:h-8 dark:invert dark:grayscale dark:brightness-110"
              >
            </a>
          </div>

          <button
            type="button"
            :aria-label="themeLabel"
            :title="themeLabel"
            :aria-pressed="isDark"
            class="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full px-3 text-[0.8125rem] font-medium text-zinc-600 transition-colors hover:bg-white hover:text-zinc-900 active:bg-zinc-100 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
            @click="isDark = !isDark"
          >
            <svg
              v-if="isDark"
              class="h-4 w-4"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
              stroke-linejoin="round"
              aria-hidden="true"
            >
              <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
            </svg>
            <svg
              v-else
              class="h-4 w-4"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
              stroke-linejoin="round"
              aria-hidden="true"
            >
              <circle cx="12" cy="12" r="4" />
              <path d="M12 2v2" />
              <path d="M12 20v2" />
              <path d="m4.93 4.93 1.41 1.41" />
              <path d="m17.66 17.66 1.41 1.41" />
              <path d="M2 12h2" />
              <path d="M20 12h2" />
              <path d="m6.34 17.66-1.41 1.41" />
              <path d="m19.07 4.93-1.41 1.41" />
            </svg>
            <span>{{ themeText }}</span>
          </button>
        </div>

        <!-- License link + copyright share one line. -->
        <div class="flex w-fit items-center gap-3">
          <a
            href="https://github.com/CherryCuteCN/QuickPlay/blob/main/LICENSE"
            target="_blank"
            rel="noopener noreferrer"
            :class="legalClass"
          >
            {{ strings.license }}
          </a>
          <span class="text-[0.8125rem] text-zinc-300 sm:text-sm dark:text-zinc-600" aria-hidden="true">·</span>
          <span class="text-[0.8125rem] text-zinc-500 sm:text-sm sm:text-zinc-600 dark:text-zinc-400">
            {{ copyrightText }}
          </span>
        </div>
      </div>
    </div>
  </footer>
</template>

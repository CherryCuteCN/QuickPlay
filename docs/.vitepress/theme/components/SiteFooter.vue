<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useData, withBase } from 'vitepress'

const { frontmatter, isDark } = useData()

// Render the build year first, then refresh it on the client so the footer
// shows the reader's own year instead of the deploy date.
const year = ref(new Date().getFullYear())
onMounted(() => {
  year.value = new Date().getFullYear()
})

const siteLinks = [
  { label: 'Home', href: withBase('/') },
  { label: 'Markdown Examples', href: withBase('/guide/markdown-examples') },
  { label: 'API Examples', href: withBase('/guide/api-examples') },
]

const socialLinks = [
  { label: 'GitHub', href: 'https://github.com/CherryCuteCN/QuickPlay' },
  { label: 'Bilibili', href: 'https://space.bilibili.com/1486590453' },
]

const themeLabel = computed(() =>
  isDark.value ? 'Switch to light theme' : 'Switch to dark theme',
)
const themeText = computed(() => (isDark.value ? 'Dark' : 'Light'))

const linkClass = '-ml-2 w-fit self-start rounded-md px-2 py-1.5 text-sm text-zinc-600 transition-colors hover:text-zinc-900 hover:underline active:bg-zinc-100 dark:text-zinc-400 dark:hover:text-zinc-100 dark:active:bg-zinc-800'
const legalClass = '-my-2 inline-block w-fit py-2 text-xs text-zinc-500 transition-colors hover:text-zinc-900 sm:text-sm sm:text-zinc-600 dark:text-zinc-400 dark:hover:text-zinc-100'
</script>

<template>
  <footer
    v-if="frontmatter.footer !== false"
    class="w-full mt-16 border-t border-zinc-200/80 dark:border-zinc-800"
  >
    <div class="mx-auto w-full px-4 py-10 sm:px-8 sm:py-12 lg:px-10 lg:py-14">
      <div class="grid grid-cols-2 gap-x-8 gap-y-10 sm:grid-cols-3 lg:grid-cols-12">
        <!-- Site -->
        <nav
          class="flex flex-col gap-4 lg:col-span-3"
          aria-labelledby="footer-site"
        >
          <p id="footer-site" class="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
            Site
          </p>
          <div class="flex flex-col gap-1">
            <a
              v-for="item in siteLinks"
              :key="item.href"
              :href="item.href"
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
            Social
          </p>
          <div class="flex flex-col gap-1">
            <a
              v-for="item in socialLinks"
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
        class="mx-auto flex w-full flex-col gap-3 px-4 pt-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:flex-row sm:flex-wrap sm:items-center sm:gap-4 sm:px-8 sm:py-8 lg:px-10"
      >
        <div class="flex w-full items-center justify-between gap-3 sm:w-auto sm:flex-1">
          <div class="flex shrink-0 items-center gap-3">
            <!-- Author brand mark links out to the umbrella site. -->
            <a
              href="https://home.dgct.cc"
              target="_blank"
              rel="noopener noreferrer"
              class="flex items-center transition-opacity hover:opacity-80"
              aria-label="CherryCuteCN home"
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
              :href="withBase('/')"
              class="flex items-center transition-opacity hover:opacity-80"
              aria-label="QuickPlay home"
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
            class="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border border-zinc-200/80 px-3 text-xs font-medium text-zinc-600 transition-colors hover:border-zinc-300 hover:bg-white hover:text-zinc-900 active:bg-zinc-100 dark:border-zinc-800 dark:text-zinc-400 dark:hover:border-zinc-700 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
            @click="isDark = !isDark"
          >
            <svg
              v-if="isDark"
              class="h-3.5 w-3.5"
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
              class="h-3.5 w-3.5"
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
            Apache-2.0 License
          </a>
          <span class="text-xs text-zinc-300 sm:text-sm dark:text-zinc-600" aria-hidden="true">·</span>
          <span class="text-xs text-zinc-500 sm:text-sm sm:text-zinc-600 dark:text-zinc-400">
            &copy; {{ year }} Cherry Fu and contributors
          </span>
        </div>
      </div>
    </div>
  </footer>
</template>

<script setup lang="ts">
import { DEFAULT_LOCALE, LANGUAGE_OPTIONS, rememberLocaleChoice, type LocaleCode } from '~/utils/i18n'

definePageMeta({ layout: 'settings' })

const { t, locale, setLocale } = useI18n()

const options = LANGUAGE_OPTIONS
const order = options.map(option => option.code)
const group = ref<HTMLElement | null>(null)

// The chosen locale lives in a cookie, which the prerendered HTML can never
// know: the server always renders the configured default. Binding the
// selection straight to `locale` would make hydration compare two different
// selections, so render the default on the first pass — server and client
// agree — and apply the real one after mount. A tab stop always exists, so
// the group stays keyboard reachable.
const ready = ref(false)
const selected = computed(() => (ready.value ? locale.value : DEFAULT_LOCALE))

onMounted(() => {
  ready.value = true
})

async function selectLanguage(code: LocaleCode, focus = false) {
  if (locale.value !== code)
    await setLocale(code)
  rememberLocaleChoice(code)
  if (focus)
    group.value?.querySelector<HTMLElement>(`[data-locale="${code}"]`)?.focus()
}

function onLanguageKey(event: KeyboardEvent) {
  const index = order.indexOf(locale.value)
  let next: LocaleCode | undefined
  if (event.key === 'ArrowDown' || event.key === 'ArrowRight') {
    event.preventDefault()
    next = order[(index + 1) % order.length]
  }
  else if (event.key === 'ArrowUp' || event.key === 'ArrowLeft') {
    event.preventDefault()
    next = order[(index - 1 + order.length) % order.length]
  }
  if (next)
    void selectLanguage(next, true)
}
</script>

<template>
  <SettingsPanel :title="t('settings.language.title')">
    <SettingsSection>
      <div
        ref="group"
        role="radiogroup"
        :aria-label="t('settings.language.group')"
        @keydown="onLanguageKey"
      >
        <button
          v-for="option in options"
          :key="option.code"
          type="button"
          role="radio"
          class="qp-language-row"
          :data-locale="option.code"
          :aria-checked="selected === option.code"
          :tabindex="selected === option.code ? 0 : -1"
          @click="selectLanguage(option.code)"
        >
          <span class="text-[15px]">{{ option.name }}</span>
          <UIcon
            v-if="selected === option.code"
            name="i-lucide-check"
            class="size-4 text-primary"
            aria-hidden="true"
          />
        </button>
      </div>
    </SettingsSection>
  </SettingsPanel>
</template>

<style scoped>
.qp-language-row {
  display: flex;
  width: 100%;
  align-items: center;
  justify-content: space-between;
  gap: 32px;
  padding: 16px 20px;
  border: 0;
  border-bottom: 1px solid var(--ui-border);
  background: transparent;
  color: var(--ui-text-muted);
  font: inherit;
  text-align: start;
  cursor: pointer;
  user-select: none;
  transition:
    background-color 0.2s ease,
    color 0.2s ease;
}

.qp-language-row:last-child {
  border-bottom: 0;
}

.qp-language-row:hover {
  background: var(--ui-bg-elevated);
}

.qp-language-row[aria-checked='true'] {
  color: var(--ui-text-highlighted);
}

.qp-language-row:focus-visible {
  outline: 2px solid var(--ui-primary);
  outline-offset: -2px;
}
</style>

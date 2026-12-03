<script setup lang="ts">
import { THEME_OPTIONS, toThemePreference, type ThemePreference } from '~/utils/theme'

definePageMeta({ layout: 'settings' })

const { t } = useI18n()

type PreviewSide = 'light' | 'dark'

const colorMode = useColorMode()

const preference = computed({
  get(): ThemePreference {
    return toThemePreference(colorMode.preference)
  },
  set(value: ThemePreference) {
    colorMode.preference = value
  },
})

const themes = THEME_OPTIONS
const order: ThemePreference[] = THEME_OPTIONS.map(option => option.value)
const group = ref<HTMLElement | null>(null)

function previewSides(value: ThemePreference): PreviewSide[] {
  if (value === 'system')
    return ['light', 'dark']
  return [value]
}

function selectTheme(value: ThemePreference, focus = false) {
  if (preference.value !== value)
    preference.value = value
  if (focus)
    group.value?.querySelector<HTMLElement>(`[data-theme="${value}"]`)?.focus()
}

function onThemeKey(event: KeyboardEvent) {
  const index = order.indexOf(preference.value)
  let next: ThemePreference | undefined
  if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
    event.preventDefault()
    next = order[(index + 1) % order.length]
  }
  else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
    event.preventDefault()
    next = order[(index - 1 + order.length) % order.length]
  }
  if (next)
    selectTheme(next, true)
}
</script>

<template>
  <SettingsPanel :title="t('settings.appearance.title')">
    <div
      ref="group"
      class="qp-themes"
      role="radiogroup"
      :aria-label="t('settings.appearance.colorGroup')"
      @keydown="onThemeKey"
    >
      <button
        v-for="theme in themes"
        :key="theme.value"
        type="button"
        class="qp-choice"
        role="radio"
        :data-theme="theme.value"
        :aria-checked="preference === theme.value"
        :tabindex="preference === theme.value ? 0 : -1"
        @click="selectTheme(theme.value)"
      >
        <span class="qp-preview" aria-hidden="true">
          <span
            v-for="side in previewSides(theme.value)"
            :key="side"
            class="qp-face"
            :data-side="side"
          >
            <span class="qp-face-side">
              <span class="qp-face-nav is-on">
                <span class="qp-face-mark" />
                <span class="qp-face-tick" />
              </span>
              <span class="qp-face-nav">
                <span class="qp-face-mark" />
                <span class="qp-face-tick" />
              </span>
              <span class="qp-face-nav">
                <span class="qp-face-mark" />
                <span class="qp-face-tick is-short" />
              </span>
            </span>
            <span class="qp-face-main">
              <span class="qp-face-title" />
              <span class="qp-face-card">
                <span class="qp-face-row">
                  <span class="qp-face-line" />
                  <span class="qp-face-pill" />
                </span>
                <span class="qp-face-row">
                  <span class="qp-face-line is-short" />
                  <span class="qp-face-pill" />
                </span>
              </span>
            </span>
          </span>
        </span>
        <span class="qp-choice-label">
          <UIcon :name="theme.icon" class="qp-choice-icon size-4" aria-hidden="true" />
          {{ t(theme.labelKey) }}
        </span>
      </button>
    </div>
    <PluginExtensionSurface surface="settings.appearance" />
  </SettingsPanel>
</template>

<style src="~/assets/css/settings/appearance.css"></style>

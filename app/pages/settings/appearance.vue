<script setup lang="ts">
definePageMeta({ layout: 'settings' })

type ThemePreference = 'system' | 'light' | 'dark'
type PreviewSide = 'light' | 'dark'

const colorMode = useColorMode()

const preference = computed({
  get(): ThemePreference {
    if (colorMode.preference === 'light' || colorMode.preference === 'dark')
      return colorMode.preference
    return 'system'
  },
  set(value: ThemePreference) {
    colorMode.preference = value
  },
})

const themes: { label: string, value: ThemePreference }[] = [
  { label: '浅色', value: 'light' },
  { label: '深色', value: 'dark' },
  { label: '跟随系统', value: 'system' },
]

const order: ThemePreference[] = ['light', 'dark', 'system']

function previewSides(value: ThemePreference): PreviewSide[] {
  if (value === 'system')
    return ['light', 'dark']
  return [value]
}

function onThemeKey(event: KeyboardEvent) {
  const index = order.indexOf(preference.value)
  if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
    event.preventDefault()
    const next = order[(index + 1) % order.length]
    if (next)
      preference.value = next
  }
  if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
    event.preventDefault()
    const next = order[(index - 1 + order.length) % order.length]
    if (next)
      preference.value = next
  }
}
</script>

<template>
  <SettingsPanel title="外观">
    <div
      class="grid w-full max-w-4xl grid-cols-3 gap-8"
      role="radiogroup"
      aria-label="界面颜色"
      @keydown="onThemeKey"
    >
      <button
        v-for="theme in themes"
        :key="theme.value"
        type="button"
        class="qp-choice"
        role="radio"
        :aria-checked="preference === theme.value"
        @click="preference = theme.value"
      >
        <span class="qp-swatch" aria-hidden="true">
          <span
            v-for="side in previewSides(theme.value)"
            :key="side"
            class="qp-swatch-pane"
            :data-side="side"
          />
        </span>
        <span class="qp-choice-label">{{ theme.label }}</span>
      </button>
    </div>
  </SettingsPanel>
</template>

<style src="~/assets/css/settings/appearance.css"></style>

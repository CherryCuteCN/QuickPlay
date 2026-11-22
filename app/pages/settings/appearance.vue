<script setup lang="ts">
import gsap from 'gsap'
import { motionReduced } from '~/utils/motion'
import { toThemePreference, type ThemePreference } from '~/utils/theme'

definePageMeta({ layout: 'settings' })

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

const themes: { label: string, value: ThemePreference }[] = [
  { label: '浅色', value: 'light' },
  { label: '深色', value: 'dark' },
  { label: '跟随系统', value: 'system' },
]

const order: ThemePreference[] = ['light', 'dark', 'system']
const group = ref<HTMLElement | null>(null)

function previewSides(value: ThemePreference): PreviewSide[] {
  if (value === 'system')
    return ['light', 'dark']
  return [value]
}

function settleChoice(value: ThemePreference) {
  if (motionReduced())
    return
  const swatch = group.value?.querySelector<HTMLElement>(`[data-theme="${value}"] .qp-swatch`)
  if (!swatch)
    return
  gsap.fromTo(swatch, { scale: 0.965 }, {
    scale: 1,
    duration: 0.42,
    ease: 'power3.out',
    overwrite: 'auto',
    transformOrigin: '50% 50%',
    clearProps: 'transform',
  })
}

function selectTheme(value: ThemePreference, focus = false) {
  if (preference.value !== value) {
    preference.value = value
    settleChoice(value)
  }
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

onBeforeUnmount(() => {
  const swatches = group.value?.querySelectorAll('.qp-swatch')
  if (swatches?.length)
    gsap.killTweensOf(swatches)
})
</script>

<template>
  <SettingsPanel title="外观">
    <div
      ref="group"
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
        :data-theme="theme.value"
        :aria-checked="preference === theme.value"
        :tabindex="preference === theme.value ? 0 : -1"
        @click="selectTheme(theme.value)"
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

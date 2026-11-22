<script setup lang="ts">
definePageMeta({ layout: 'settings' })

type ThemePreference = 'system' | 'light' | 'dark'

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

const themes: { label: string, hint: string, value: ThemePreference, icon: string }[] = [
  { label: '浅色', hint: '明亮通透', value: 'light', icon: 'i-lucide-sun' },
  { label: '深色', hint: '低光柔和', value: 'dark', icon: 'i-lucide-moon' },
  { label: '跟随系统', hint: '自动切换', value: 'system', icon: 'i-lucide-monitor' },
]
</script>

<template>
  <SettingsPanel
    title="外观"
    subtitle="调整界面配色。选择跟随系统时，界面会随操作系统的浅色或深色模式切换。"
  >
    <section class="qp-glass-surface qp-card">
      <header class="qp-card-head">
        <h2 class="qp-section-title">
          界面颜色
        </h2>
        <p class="qp-section-hint">
          立即生效，并保存在本机。
        </p>
      </header>

      <fieldset class="qp-theme-grid">
        <legend class="qp-visually-hidden">
          界面颜色
        </legend>
        <label
          v-for="theme in themes"
          :key="theme.value"
          class="qp-theme-tile"
          :class="{ 'qp-theme-tile-active': preference === theme.value }"
        >
          <input
            v-model="preference"
            type="radio"
            name="quickplay-theme"
            :value="theme.value"
            class="qp-visually-hidden"
          >
          <span class="qp-theme-icon qp-chip">
            <UIcon :name="theme.icon" />
          </span>
          <span class="qp-theme-label">{{ theme.label }}</span>
          <span class="qp-theme-hint">{{ theme.hint }}</span>
          <span class="qp-theme-check">
            <UIcon name="i-lucide-check" />
          </span>
        </label>
      </fieldset>
    </section>
  </SettingsPanel>
</template>

<style scoped>
.qp-card {
  padding: 22px;
}

.qp-card-head {
  padding: 0 4px 18px;
}

.qp-theme-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 12px;
  padding: 0;
  margin: 0;
  border: 0;
}

.qp-theme-tile {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 0.15rem;
  min-height: 140px;
  padding: 16px;
  border: 1px solid var(--qp-glass-border);
  border-radius: var(--qp-radius-card);
  background: var(--qp-inset-bg);
  box-shadow: inset 0 1px 0 var(--qp-chip-highlight);
  text-align: start;
  cursor: pointer;
  transition: background-color 0.16s ease, border-color 0.16s ease, transform 0.16s ease;
}

.qp-theme-tile:hover {
  background: var(--qp-row-hover);
  transform: translateY(-1px);
}

.qp-theme-tile:has(input:focus-visible) {
  outline: 2px solid var(--ui-primary);
  outline-offset: 2px;
}

.qp-theme-tile-active {
  border-color: color-mix(in srgb, var(--ui-primary) 65%, transparent);
  background: color-mix(in srgb, var(--ui-primary) 12%, transparent);
}

.qp-theme-icon {
  display: grid;
  place-items: center;
  width: 2.1rem;
  height: 2.1rem;
  margin-bottom: auto;
  border-radius: 12px;
  font-size: 1.05rem;
  color: var(--ui-text-highlighted);
}

.qp-theme-label {
  font-size: 0.9375rem;
  font-weight: 600;
  color: var(--ui-text-highlighted);
}

.qp-theme-hint {
  font-size: 0.75rem;
  color: var(--ui-text-muted);
}

.qp-theme-check {
  position: absolute;
  inset-block-start: 14px;
  inset-inline-end: 14px;
  display: grid;
  place-items: center;
  width: 1.25rem;
  height: 1.25rem;
  border-radius: 999px;
  font-size: 0.7rem;
  color: #fff;
  background: var(--ui-primary);
  opacity: 0;
  transform: scale(0.7);
  transition: opacity 0.16s ease, transform 0.16s ease;
}

.qp-theme-tile-active .qp-theme-check {
  opacity: 1;
  transform: scale(1);
}

.qp-visually-hidden {
  position: absolute;
  width: 1px;
  height: 1px;
  margin: -1px;
  padding: 0;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
  border: 0;
}
</style>

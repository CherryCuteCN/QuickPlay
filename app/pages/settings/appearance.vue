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

const themes = [
  { label: '浅色', value: 'light', icon: 'i-lucide-sun' },
  { label: '深色', value: 'dark', icon: 'i-lucide-moon' },
  { label: '跟随系统', value: 'system', icon: 'i-lucide-monitor' },
]
</script>

<template>
  <SettingsPanel title="外观">
    <section class="flex flex-col gap-4">
      <div class="flex flex-col gap-1">
        <h2 class="text-sm font-medium text-highlighted">
          界面颜色
        </h2>
        <p class="text-sm leading-relaxed text-muted">
          选择界面颜色。跟随系统时，会随操作系统的浅色或深色模式切换。
        </p>
      </div>
      <URadioGroup
        v-model="preference"
        :items="themes"
        variant="card"
        orientation="horizontal"
        indicator="hidden"
        size="xl"
        color="primary"
        class="w-full"
        :ui="{ fieldset: 'theme-choices', item: 'qp-glass-surface h-full min-h-40 justify-center' }"
      />
    </section>
  </SettingsPanel>
</template>

<style scoped>
:deep(.theme-choices) {
  display: grid !important;
  width: 100%;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 1rem;
}
</style>

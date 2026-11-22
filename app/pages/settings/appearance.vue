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
  <UDashboardPanel>
    <template #header>
      <UDashboardNavbar title="外观" :toggle="false" />
    </template>

    <template #body>
      <div class="mx-auto flex w-full max-w-2xl flex-col gap-4">
        <p class="text-sm text-muted">
          选择界面颜色。跟随系统时，会随操作系统的浅色或深色模式切换。
        </p>
        <URadioGroup
          v-model="preference"
          :items="themes"
          variant="card"
          orientation="horizontal"
          indicator="hidden"
        />
      </div>
    </template>
  </UDashboardPanel>
</template>

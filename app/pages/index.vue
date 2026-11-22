<script setup lang="ts">
useHead({ title: 'QuickPlay' })

const hint = ref('')

onMounted(() => {
  const platform = window.quickplay?.platform
  if (platform === 'win32')
    hint.value = '悬停任务栏按钮，或右键任务栏图标，打开设置。'
  else if (platform === 'darwin')
    hint.value = '从屏幕顶部菜单栏的「设置…」打开设置。'
  else
    hint.value = '从应用菜单打开设置。'
})
</script>

<template>
  <main class="grid h-dvh place-items-center px-6">
    <div class="text-center">
      <h1 class="text-2xl font-bold">
        QuickPlay
      </h1>
      <p class="mt-2 text-sm text-muted">
        {{ hint }}
      </p>
    </div>
  </main>
</template>

<script setup lang="ts">
useHead({ title: 'QuickPlay' })

const hint = computed(() => {
  if (!import.meta.client)
    return ''
  if (navigator.userAgent.includes('Windows'))
    return '悬停任务栏按钮，或右键任务栏图标，打开设置。'
  if (navigator.userAgent.includes('Mac'))
    return '从屏幕顶部菜单栏的「设置…」打开设置。'
  return '从应用菜单打开设置。'
})
</script>

<template>
  <main class="grid h-dvh place-items-center px-6">
    <div class="text-center">
      <h1 class="text-2xl font-semibold tracking-tight">
        QuickPlay
      </h1>
      <p class="mt-2 text-sm text-muted">
        {{ hint }}
      </p>
    </div>
  </main>
</template>

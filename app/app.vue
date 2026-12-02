<script setup lang="ts">
import { settingsDirection } from '~/utils/settings-nav'
import { createSettingsTransition } from '~/utils/motion'

const route = useRoute()
const router = useRouter()
const slide = ref(1)

if (import.meta.client && window.quickplay?.shell === 'settings') {
  const removeGuard = router.beforeEach((to, from) => {
    slide.value = settingsDirection(from.path, to.path)
  })
  onScopeDispose(removeGuard)
}

const settingsTransition = createSettingsTransition(() => slide.value)

const transition = computed(() =>
  route.path.startsWith('/settings/') ? settingsTransition : false,
)
</script>

<template>
  <UApp :toaster="{ position: 'bottom-center', max: 2 }">
    <NuxtLayout>
      <NuxtPage :transition="transition" />
    </NuxtLayout>
  </UApp>
</template>

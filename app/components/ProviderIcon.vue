<script setup lang="ts">
import { getProviderIcon } from '@quickplay/providers/icons'

const props = defineProps<{ provider: string }>()
const icon = computed(() => getProviderIcon(props.provider))
</script>

<template>
  <img v-if="icon" :src="icon" alt="" aria-hidden="true" draggable="false" width="32" height="32">
</template>

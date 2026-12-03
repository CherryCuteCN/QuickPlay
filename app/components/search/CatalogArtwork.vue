<script setup lang="ts">
const props = defineProps<{
  cover: string | null
  artist?: boolean
}>()

const { coverSrc } = useSearchDisplay()
const attempt = ref(0)
const src = computed(() => coverSrc(props.cover, attempt.value))

watch(() => props.cover, () => {
  attempt.value = 0
})
</script>

<template>
  <span class="qp-catalog-artwork" :class="{ 'is-artist': artist }" aria-hidden="true">
    <img
      v-if="src"
      :key="src"
      :src="src"
      alt=""
      loading="lazy"
      decoding="async"
      draggable="false"
      @error="attempt += 1"
    >
    <UIcon v-else :name="artist ? 'i-lucide-user' : 'i-lucide-disc-3'" />
  </span>
</template>

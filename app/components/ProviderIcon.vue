<script setup lang="ts">
defineProps<{ provider: string }>()

// NetEase Cloud Music favicon from s1.music.126.net/style/favicon.ico.
</script>

<template>
  <QQIcon v-if="provider === 'qqmusic'" />
  <img
    v-else-if="provider === 'netease'"
    src="/brand/netease-music.png"
    alt=""
    aria-hidden="true"
    draggable="false"
    width="32"
    height="32"
  >
</template>

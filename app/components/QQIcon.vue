<script setup lang="ts">
// QQ Music mark from y.qq.com: a yellow disc and the green eighth note.
const gradientId = `qqmusic-note-${useId()}`
</script>

<template>
  <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 45 45" aria-hidden="true">
    <circle cx="22.5" cy="22.5" r="22.5" fill="#FFDC00" />
    <defs>
      <linearGradient :id="gradientId" x1="18" y1="0" x2="24" y2="45" gradientUnits="userSpaceOnUse">
        <stop offset="0" stop-color="#3AD8C8" />
        <stop offset="0.4" stop-color="#1ECA9C" />
        <stop offset="1" stop-color="#10B56C" />
      </linearGradient>
    </defs>
    <path
      :fill="`url(#${gradientId})`"
      d="M13 32L14 32L14 30L15 30L15 29L16 29L16 28L17 28L17 27L20 27L20 26L25 26L25 24L24 24L24 22L23 22L23 20L22 20L22 19L21 19L21 17L20 17L20 15L19 15L19 13L18 13L18 12L17 12L17 10L16 10L16 8L15 8L15 5L25 5L25 4L28 4L28 3L31 3L31 2L32 2L32 1L34 1L34 3L33 3L33 4L32 4L32 6L31 6L31 7L30 7L30 8L29 8L29 9L28 9L28 10L27 10L27 11L26 11L26 12L24 12L24 13L23 13L23 14L22 14L22 15L23 15L23 17L24 17L24 18L25 18L25 20L26 20L26 22L27 22L27 23L28 23L28 25L29 25L29 27L30 27L30 29L31 29L31 30L32 30L32 33L33 33L33 35L32 35L32 38L31 38L31 39L30 39L30 40L29 40L29 41L28 41L28 42L25 42L25 43L20 43L20 42L17 42L17 41L16 41L16 40L15 40L15 39L14 39L14 38L13 38L13 33Z"
    />
  </svg>
</template>

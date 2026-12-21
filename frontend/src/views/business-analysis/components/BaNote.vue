<script setup lang="ts">
defineProps<{
  text?: string
}>()
</script>

<template>
  <div class="yfn-note">
    <slot>{{ text }}</slot>
  </div>
</template>

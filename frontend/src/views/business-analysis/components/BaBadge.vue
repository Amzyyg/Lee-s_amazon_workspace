<script setup lang="ts">
import type { BaTone } from '../baColors'

defineProps<{
  text?: string
  tone?: BaTone
}>()
</script>

<template>
  <span class="yfn-badge" :class="tone ? `yfn-badge--${tone}` : ''">
    <slot>{{ text }}</slot>
  </span>
</template>

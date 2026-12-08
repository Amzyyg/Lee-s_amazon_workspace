<script setup lang="ts">
// Real product image of one ASIN (http/https only, lazy, no referrer). Missing, unsafe or failing URLs show a quiet
// placeholder; the failed state resets when the URL changes. Never a mock image.
import { computed, ref, watch } from 'vue'
import { safeImage } from './diagnosticsFormat'

const props = withDefaults(defineProps<{ url: string | null; asin: string; size?: 'sm' | 'lg' }>(), { size: 'sm' })
const failed = ref(false)
watch(() => props.url, () => {
  failed.value = false
})
const src = computed(() => safeImage(props.url))
</script>

<template>
  <img
    v-if="src !== null && !failed"
    class="bd-thumb"
    :class="`bd-thumb--${size}`"
    :src="src"
    :alt="asin"
    loading="lazy"
    referrerpolicy="no-referrer"
    @error="failed = true"
  />
  <span v-else class="bd-thumb bd-thumb--empty" :class="`bd-thumb--${size}`" aria-hidden="true">{{ asin.slice(0, 2) }}</span>
</template>

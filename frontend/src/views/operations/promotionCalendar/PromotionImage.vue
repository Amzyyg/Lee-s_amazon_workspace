<script setup lang="ts">
import { computed, ref, watch } from 'vue'
const props = defineProps<{ src: string | null; asin: string | null }>()
const failed = ref(false)
watch(() => props.src, () => { failed.value = false })
const url = computed(() => props.src && /^https?:\/\//i.test(props.src) ? props.src : null)
</script>
<template>
  <img v-if="url && !failed" class="pc-thumb" :src="url" :alt="asin ?? ''" loading="lazy" referrerpolicy="no-referrer" @error="failed = true" />
  <span v-else class="pc-thumb pc-thumb--empty" aria-hidden="true">—</span>
</template>
<style scoped>
.pc-thumb { display: inline-flex; flex: 0 0 28px; width: 28px; height: 28px; object-fit: contain; border: 1px solid var(--yfn-border); border-radius: var(--yfn-radius-sm); background: var(--yfn-surface-panel); }
.pc-thumb--empty { align-items: center; justify-content: center; font-size: var(--yfn-fs-xs); color: var(--yfn-text-muted); background: var(--yfn-surface-subtle); }
</style>

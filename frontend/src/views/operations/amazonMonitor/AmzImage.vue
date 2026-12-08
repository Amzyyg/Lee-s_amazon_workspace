<script setup lang="ts">
// Product / result thumbnail. Only http(s) image URLs are loaded; a missing, unsafe or broken image shows a neutral placeholder.
import { computed, ref, watch } from 'vue'
import { t } from '../../../i18n'
import { safeHttpUrl } from './amazonMonitorModel'

const props = withDefaults(defineProps<{ src: string | null; alt?: string; size?: number }>(), { alt: '', size: 44 })
const failed = ref(false)
const url = computed(() => safeHttpUrl(props.src))
watch(() => props.src, () => { failed.value = false })
</script>

<template>
  <span class="amz-img" :style="{ width: `${size}px`, height: `${size}px` }">
    <img v-if="url && !failed" :src="url" :alt="alt" loading="lazy" decoding="async" referrerpolicy="no-referrer" @error="failed = true" />
    <span v-else class="amz-img__none" role="img" :aria-label="t('amz.image.none')" :title="t('amz.image.none')">—</span>
  </span>
</template>

<style scoped>
.amz-img { display: inline-flex; flex: 0 0 auto; align-items: center; justify-content: center; overflow: hidden; border: 1px solid var(--yfn-border); border-radius: var(--yfn-radius-sm); background: var(--yfn-surface-subtle); }
.amz-img img { width: 100%; height: 100%; object-fit: contain; }
.amz-img__none { color: var(--yfn-text-muted); font-size: var(--yfn-fs-sm); }
</style>

<script setup lang="ts">
// Compact real product thumbnail of one ASIN (http/https only, lazy, no referrer). When the URL is absent, unsafe or fails to
// load, a quiet placeholder is drawn instead; the failed state resets whenever the URL changes. Never a mock image.
import { computed, ref, watch } from 'vue'
import { t } from '../../i18n'
import './anomalies.css'

const props = defineProps<{ url: string | null; asin: string | null; title?: string | null }>()
const failed = ref(false)
watch(() => props.url, () => { failed.value = false })

const src = computed(() => (props.url !== null && /^https?:\/\//i.test(props.url) ? props.url : null))
</script>

<template>
  <img
    v-if="src !== null && !failed"
    class="an-thumb"
    :src="src"
    :alt="asin ?? ''"
    :title="title ?? undefined"
    loading="lazy"
    referrerpolicy="no-referrer"
    @error="failed = true"
  />
  <span v-else class="an-thumb an-thumb--empty" :title="t('anomalies.asin.noImage')" aria-hidden="true">&mdash;</span>
</template>

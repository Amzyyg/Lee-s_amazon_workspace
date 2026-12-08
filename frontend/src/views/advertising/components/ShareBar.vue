<script setup lang="ts">
// Contribution of one campaign / section to the WHOLE filtered scope (server-supplied denominators).
// A missing or unknown share is a dash with the reason in the tooltip, never 0%.
import { computed } from 'vue'
import { t } from '../../../i18n'
import type { MetricValue } from '../../../types/common'
import { formatDecimal } from '../../../utils/format'

const props = withDefaults(defineProps<{ metric: MetricValue | undefined; tone: 'cost' | 'clicks' | 'orders'; title?: string }>(), { title: undefined })

const value = computed(() => (props.metric?.value != null && Number.isFinite(Number(props.metric.value)) ? Number(props.metric.value) : null))
const width = computed(() => `${Math.min(Math.max(value.value ?? 0, 0), 1) * 100}%`)
</script>

<template>
  <span v-if="value === null" class="ads-dash" :title="title ?? (metric?.state === 'unknown' ? t('ads.share.unknown') : t('value.missing'))">&mdash;</span>
  <span v-else class="ads-share yfn-num" :class="`ads-share--${tone}`">
    <span>{{ formatDecimal(String(metric?.value), 'percent') }}</span>
    <span class="ads-share__track" aria-hidden="true"><span class="ads-share__fill" :style="{ width }" /></span>
  </span>
</template>

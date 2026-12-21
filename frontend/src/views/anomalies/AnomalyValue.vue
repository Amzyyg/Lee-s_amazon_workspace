<script setup lang="ts">
// One decimal-string cell. null is "no data" (a dash with an accessible label, never 0); an observed zero is shown as a
// muted value with its own title, so "no record" and "zero" can never be confused. Formatting is display-only.
import { computed } from 'vue'
import type { MetricFormat } from '../../config/metrics'
import { t } from '../../i18n'
import { cellView } from './anomalyFormat'
import './anomalies.css'

const props = defineProps<{ value: string | null; format: MetricFormat; signed?: boolean }>()
const view = computed(() => cellView(props.value, props.format))
</script>

<template>
  <span v-if="view.kind === 'missing'" class="an-v an-v--missing" :title="t('anomalies.value.missingTitle')">
    <span aria-hidden="true">&mdash;</span><span class="yfn-sr-only">{{ t('anomalies.value.missing') }}</span>
  </span>
  <span v-else-if="view.kind === 'zero'" class="an-v an-v--zero yfn-num" :title="t('anomalies.value.zeroTitle')">{{ view.text }}</span>
  <span v-else class="an-v yfn-num" :class="{ 'an-v--neg': signed && view.negative }"><span v-if="signed && view.negative" aria-hidden="true" class="an-v__glyph">▼</span>{{ view.text }}</span>
</template>

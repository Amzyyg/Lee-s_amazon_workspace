<script setup lang="ts">
// Zero-sales streak: the OBSERVED number of consecutive known zero-unit days ending at the end date, inspected over at most
// 14 days. It is not the rule threshold (noSales4d triggers at 4 or more). Reaching 14 is shown as "14+" with an explanation
// (earlier history is not inferred); null is "no data", not "0 days".
import { computed } from 'vue'
import { t } from '../../i18n'
import { streakText, streakView } from './anomalyFormat'
import './anomalies.css'

const props = defineProps<{ days: number | null }>()
const view = computed(() => streakView(props.days))
</script>

<template>
  <span v-if="view.kind === 'missing'" class="an-v an-v--missing" :title="t('anomalies.value.missingTitle')">
    <span aria-hidden="true">&mdash;</span><span class="yfn-sr-only">{{ t('anomalies.value.missing') }}</span>
  </span>
  <span v-else class="yfn-num" :class="{ 'an-v--inf': view.capped }" :title="view.capped ? t('anomalies.streak.cappedTitle') : t('anomalies.streak.observedTitle')">{{ streakText(view) }}</span>
</template>

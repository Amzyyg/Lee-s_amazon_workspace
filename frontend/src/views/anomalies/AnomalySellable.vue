<script setup lang="ts">
// Sellable days: a finite number, "infinite" (stock on hand but no weighted sales) or "not computable" (missing). Infinite
// and missing are different states and neither is ever drawn as a number.
import { computed } from 'vue'
import { t } from '../../i18n'
import type { AnomalyRow } from '../../types/anomalies'
import { sellableView } from './anomalyFormat'
import './anomalies.css'

const props = defineProps<{ row: Pick<AnomalyRow, 'sellableDays' | 'sellableDaysState'> }>()
const view = computed(() => sellableView(props.row))
</script>

<template>
  <span v-if="view.kind === 'finite'" class="yfn-num">{{ view.text }}</span>
  <span v-else-if="view.kind === 'infinite'" class="an-v an-v--inf" :title="t('anomalies.sellable.infiniteTitle')">
    <span aria-hidden="true">{{ t('anomalies.sellable.infinite') }}</span><span class="yfn-sr-only">{{ t('anomalies.sellable.infiniteTitle') }}</span>
  </span>
  <span v-else class="an-v an-v--missing" :title="t('anomalies.sellable.missing')">
    <span aria-hidden="true">&mdash;</span><span class="yfn-sr-only">{{ t('anomalies.sellable.missing') }}</span>
  </span>
</template>

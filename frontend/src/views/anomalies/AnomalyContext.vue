<script setup lang="ts">
// Echoed observation windows for the active anomaly cutoff.
import { t } from '../../i18n'
import type { AnomalyResponse } from '../../types/anomalies'
import './anomalies.css'

defineProps<{ response: AnomalyResponse | null; loading: boolean }>()
</script>

<template>
  <div class="an-ctx" role="group" :aria-label="t('anomalies.ws.scope')">
    <span v-if="response === null" class="an-ctx__pending">{{ t(loading ? 'anomalies.ctx.endDatePending' : 'anomalies.ws.noCutoff') }}</span>
    <template v-else>
      <span class="an-ctx__k">{{ t('anomalies.ctx.endDate', { date: response.endDate }) }}</span>
      <span class="an-ctx__k">{{ t('anomalies.ctx.d7', { ...response.windows.d7 }) }}</span>
      <span class="an-ctx__k">{{ t('anomalies.ctx.d14', { ...response.windows.d14 }) }}</span>
      <span class="an-ctx__k">{{ response.stockAsOf ? t('anomalies.ctx.stockAsOf', { time: response.stockAsOf }) : t('anomalies.ctx.stockUnknown') }}</span>
    </template>
  </div>
</template>

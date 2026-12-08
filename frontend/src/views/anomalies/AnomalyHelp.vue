<script setup lang="ts">
// Concise expandable help (native <details>, keyboard accessible, collapsed by default): the formulas, thresholds and
// sources of the selected tab. Texts only describe the backend's rules; no threshold is evaluated in the browser.
import { computed } from 'vue'
import { t, type MessageKey } from '../../i18n'
import type { AnomalySection } from '../../types/anomalies'
import './anomalies.css'

const props = defineProps<{ section: AnomalySection }>()

const keys = computed<MessageKey[]>(() => {
  const common: MessageKey[] = ['anomalies.help.scope', 'anomalies.help.source']
  if (props.section === 'turnover') {
    return [
      'anomalies.help.turnover.weighted',
      'anomalies.help.turnover.sellable',
      'anomalies.help.turnover.rules',
      'anomalies.help.turnover.stock',
      'anomalies.help.turnover.days',
      ...common,
    ]
  }
  if (props.section === 'profit') return ['anomalies.help.profit.rules', 'anomalies.help.profit.net', 'anomalies.help.profit.fx', ...common]
  return ['anomalies.help.advertising.campaign', 'anomalies.help.advertising.tacos', 'anomalies.help.advertising.fx', ...common]
})
</script>

<template>
  <details class="an-help">
    <summary>{{ t('anomalies.help.title') }}</summary>
    <ul class="an-help__body">
      <li v-for="key in keys" :key="key">{{ t(key) }}</li>
    </ul>
  </details>
</template>

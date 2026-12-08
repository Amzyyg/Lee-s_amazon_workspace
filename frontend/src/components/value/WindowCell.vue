<script setup lang="ts">
// v1.2 window value (DESIGN_APPROVAL_V1_2 4.2): present -> MetricValue; noRecord and uncovered are their own
// visible states and are never rendered as zero or as the missing em-dash.
import type { MetricFormat } from '../../config/metrics'
import { t } from '../../i18n'
import type { WindowState } from '../../types/adsParity'
import type { MetricValue as MetricValueType } from '../../types/common'
import MetricValue from './MetricValue.vue'

defineProps<{
  /** null/undefined = the window was not provided for this row (rendered as "Not provided"). */
  state?: WindowState | null
  metric?: MetricValueType
  format: MetricFormat
}>()
</script>

<template>
  <MetricValue v-if="state === 'present'" :metric="metric" :format="format" />
  <span v-else-if="state === 'noRecord'" class="wc wc--norecord" :title="t('window.noRecordHint')">
    {{ t('window.noRecord') }}<span class="yfn-sr-only">. {{ t('window.noRecordHint') }}</span>
  </span>
  <span v-else-if="state === 'uncovered'" class="wc wc--uncovered" :title="t('window.uncoveredHint')">
    {{ t('window.uncovered') }}<span class="yfn-sr-only">. {{ t('window.uncoveredHint') }}</span>
  </span>
  <MetricValue v-else :metric="undefined" :format="format" />
</template>

<style scoped>
.wc {
  display: inline-flex;
  align-items: center;
  height: 18px;
  padding: 0 4px;
  border-radius: var(--yfn-radius-sm);
  font-size: var(--yfn-fs-xs);
  white-space: nowrap;
  cursor: help;
}

.wc--norecord {
  border: 1px dashed var(--yfn-vs-norecord-border);
  color: var(--yfn-vs-norecord-fg);
}

.wc--uncovered {
  background: var(--yfn-vs-uncovered-bg);
  color: var(--yfn-vs-uncovered-fg);
  font-style: italic;
}
</style>

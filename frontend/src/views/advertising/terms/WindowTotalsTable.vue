<script setup lang="ts">
// v1.2 Full-scope totals by period (DESIGN_APPROVAL_V1_2 4.2). Sits directly below TotalsStrip when windows are on.
// Rendered from envelope `windowTotals` only, never summed from rows. One row per period and currency.
// A window without records or without coverage shows its state across the row; it is never shown as zero.
import { computed } from 'vue'
import { CAMPAIGN_METRICS, metricDef } from '../../../config/metrics'
import WindowCell from '../../../components/value/WindowCell.vue'
import { t, type MessageKey } from '../../../i18n'
import type { CampaignMetricKey, TermWindowKey } from '../../../types/advertising'
import { TERM_WINDOW_KEYS, type WindowState, type WindowTotals } from '../../../types/adsParity'
import type { MetricMap } from '../../../types/common'

const props = defineProps<{ totals: WindowTotals | null; metrics: CampaignMetricKey[] }>()

interface PeriodRow {
  key: string
  periodLabel: string
  currency: string | null
  /** null = present but no totals object (parser inconsistency): rendered as "Not provided". */
  state: WindowState | null
  metrics: MetricMap<CampaignMetricKey> | null
  withRecords: string | null
}

const defs = computed(() => props.metrics.map((key) => metricDef(CAMPAIGN_METRICS, key)))

function windowLabel(key: TermWindowKey): string {
  return t(`window.${key}` as MessageKey)
}

const rows = computed<PeriodRow[]>(() => {
  const totals = props.totals
  if (totals === null) return []
  const out: PeriodRow[] = totals.selected.map((line, index): PeriodRow => ({
    key: `selected:${index}`,
    periodLabel: t('window.selected'),
    currency: line.currency,
    state: 'present',
    metrics: line.metrics,
    withRecords: null,
  }))
  for (const key of TERM_WINDOW_KEYS) {
    const entry = totals[key]
    if (!entry) continue
    const withRecords =
      entry.withRecordCount === null
        ? null
        : t('window.withRecordsValue', { with: entry.withRecordCount, total: entry.populationCount ?? '?' })
    if (entry.state !== 'present' || entry.totals === null) {
      out.push({ key: `${key}:state`, periodLabel: windowLabel(key), currency: null, state: entry.state === 'present' ? null : entry.state, metrics: null, withRecords })
      continue
    }
    entry.totals.forEach((line, index) => {
      out.push({ key: `${key}:${index}`, periodLabel: windowLabel(key), currency: line.currency, state: 'present', metrics: line.metrics, withRecords })
    })
  }
  return out
})
</script>

<template>
  <p v-if="totals === null" class="wt__absent" role="status">
    <span class="wt__title">{{ t('window.totalsTitle') }}:</span> {{ t('window.totalsNotProvided') }}
  </p>
  <div v-else class="wt__scroll">
    <table class="wt">
      <caption class="wt__title">{{ t('window.totalsTitle') }}</caption>
      <thead>
        <tr>
          <th scope="col">{{ t('window.period') }}</th>
          <th scope="col">{{ t('window.currency') }}</th>
          <th scope="col">{{ t('window.withRecords') }}</th>
          <th v-for="def in defs" :key="def.key" scope="col" class="wt__num">{{ t(def.labelKey) }}</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="row in rows" :key="row.key">
          <th scope="row">{{ row.periodLabel }}</th>
          <td>{{ row.currency ?? t('value.unknown') }}</td>
          <td class="yfn-num">{{ row.withRecords ?? '' }}</td>
          <td v-for="def in defs" :key="def.key" class="wt__num">
            <WindowCell :state="row.state" :metric="row.metrics?.[def.key]" :format="def.format" />
          </td>
        </tr>
      </tbody>
    </table>
  </div>
</template>

<style scoped>
.wt__scroll {
  overflow-x: auto;
  border: 1px solid var(--yfn-border);
  border-radius: var(--yfn-radius-md);
  background: var(--yfn-surface-panel);
}

.wt {
  width: 100%;
  border-collapse: collapse;
  font-size: var(--yfn-fs-sm);
}

.wt caption {
  padding: var(--yfn-space-1) var(--yfn-space-2);
  text-align: left;
  background: var(--yfn-period-head-bg);
  color: var(--yfn-period-head-fg);
}

.wt th,
.wt td {
  padding: 4px var(--yfn-space-2);
  border-top: 1px solid var(--yfn-border);
  text-align: left;
  white-space: nowrap;
}

.wt thead th {
  font-weight: var(--yfn-fw-semibold);
  color: var(--yfn-text-secondary);
}

.wt__num {
  text-align: right !important;
}

.wt__title {
  font-weight: var(--yfn-fw-semibold);
}

.wt__absent {
  margin: 0;
  padding: var(--yfn-space-1) var(--yfn-space-3);
  border: 1px dashed var(--yfn-border-strong);
  border-radius: var(--yfn-radius-md);
  background: var(--yfn-surface-sunken);
  font-size: var(--yfn-fs-sm);
  color: var(--yfn-text-secondary);
}
</style>

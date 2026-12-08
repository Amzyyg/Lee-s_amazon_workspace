<script setup lang="ts">
// Current-month MCP usage summary (contract B2): three provider cards for the Asia/Shanghai natural month through today,
// across every project/site/module/interface. It takes NO filter, so the detail filters below never narrow it. Units of a
// provider stay side by side (never added), there is no cross-provider total and no balance, and an unknown quantity is
// "unknown", never 0. A failed read (e.g. 503) is an error with retry, never empty cards.
import { computed, onMounted } from 'vue'
import { fetchMonthlyUsageSummary } from '../../api/sharedServices'
import DataState from '../../components/state/DataState.vue'
import { useRequest } from '../../composables/useRequest'
import { t } from '../../i18n'
import type { MonthlyProviderSummary, MonthlyUnitSummary, MonthlyUsageSummary } from '../../types/sharedServices'
import { formatTimestamp } from '../../utils/format'
import { formatVolume } from '../operations/operationsFormat'

const request = useRequest<{ at: number }, MonthlyUsageSummary>((_params, signal) => fetchMonthlyUsageSummary(signal))
onMounted(() => void request.run({ at: Date.now() }))
const data = computed(() => request.data.value)

function quantity(value: string | null, provider: MonthlyProviderSummary): string {
  if (value !== null) return formatVolume(value)
  return provider.attempts === 0 ? t('mcpsvc.month.noUsage') : t('mcpsvc.month.unknown')
}
function unitKey(unit: MonthlyUnitSummary): string {
  return unit.unit
}
const asOfText = computed(() => (data.value?.asOf ? (formatTimestamp(data.value.asOf) ?? data.value.asOf) : t('mcpsvc.month.asOfUnknown')))
</script>

<template>
  <section class="mms" :aria-label="t('mcpsvc.month.title')">
    <header class="mms__head">
      <div class="mms__head-left">
        <h2 class="mms__title">{{ t('mcpsvc.month.title') }}</h2>
        <span v-if="data" class="mms__range yfn-num">
          {{ t('mcpsvc.month.range', { from: data.from, to: data.to, tz: data.businessTimeZone }) }} · {{ t('mcpsvc.month.asOf', { time: asOfText }) }}
        </span>
      </div>
      <div class="mms__head-right">
        <span class="yfn-muted mms__note">{{ t('mcpsvc.month.note') }}</span>
        <el-button size="small" :loading="request.phase.value === 'loading'" @click="request.run({ at: Date.now() })">{{ t('mcpsvc.month.refresh') }}</el-button>
      </div>
    </header>
    <div class="mms__body">
      <DataState
        :phase="request.phase.value"
        :error="request.error.value"
        :has-data="data !== null"
        :is-empty="false"
        :skeleton-rows="2"
        @retry="request.run({ at: Date.now() })"
      >
        <div v-if="data" class="mms__cards">
          <article v-for="provider in data.providers" :key="provider.providerId" class="mms__card" :data-provider="provider.providerId">
            <div class="mms__card-head">
              <h3 class="mms__name">{{ provider.name }}</h3>
              <span class="mms__pid yfn-mono">{{ provider.providerId }}</span>
            </div>
            <dl class="mms__counts">
              <div class="mms__kpi"><dt>{{ t('mcpsvc.usage.col.attempts') }}</dt><dd class="yfn-num">{{ provider.attempts }}</dd></div>
              <div class="mms__kpi"><dt>{{ t('mcpsvc.usage.col.sent') }}</dt><dd class="yfn-num">{{ provider.sentRequests }}</dd></div>
              <div class="mms__kpi"><dt>{{ t('mcpsvc.usage.col.failed') }}</dt><dd class="yfn-num" :class="{ 'is-bad': provider.failedSends > 0 }">{{ provider.failedSends }}</dd></div>
              <div class="mms__kpi"><dt>{{ t('mcpsvc.usage.col.notSent') }}</dt><dd class="yfn-num">{{ provider.notSentAttempts }}</dd></div>
            </dl>
            <p v-if="provider.units.length === 0" class="yfn-muted mms__empty">{{ t('mcpsvc.month.noUsage') }}</p>
            <div v-else class="mms__units-wrap">
              <table class="mms__units">
                <thead>
                  <tr>
                    <th scope="col">{{ t('mcpsvc.month.unit') }}</th>
                    <th scope="col" class="mms__num">{{ t('mcpsvc.month.confirmed') }}</th>
                    <th scope="col" class="mms__num">{{ t('mcpsvc.month.estimated') }}</th>
                    <th scope="col" class="mms__num">{{ t('mcpsvc.month.unknownAttempts') }}</th>
                    <th scope="col" class="mms__num">{{ t('mcpsvc.month.notCharged') }}</th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="unit in provider.units" :key="unitKey(unit)">
                    <th scope="row">{{ unit.unitLabel }}</th>
                    <td class="mms__num yfn-num" :class="{ 'yfn-muted': unit.confirmedQuantity === null }">{{ quantity(unit.confirmedQuantity, provider) }}</td>
                    <td class="mms__num yfn-num" :class="{ 'yfn-muted': unit.estimatedQuantity === null }">{{ quantity(unit.estimatedQuantity, provider) }}</td>
                    <td class="mms__num yfn-num">{{ unit.unknownAttempts }}</td>
                    <td class="mms__num yfn-num">{{ unit.notChargedAttempts }}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </article>
        </div>
      </DataState>
    </div>
  </section>
</template>

<style scoped>
.mms {
  display: flex;
  flex-direction: column;
  min-width: 0;
  border: 1px solid var(--yfn-border);
  border-radius: var(--yfn-radius-panel);
  background: var(--yfn-surface-panel);
  box-shadow: var(--yfn-shadow-panel);
  overflow: hidden;
}

.mms__head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 6px 12px;
  min-height: var(--yfn-bar-h);
  padding: 5px var(--yfn-bar-px);
  background: var(--yfn-surface-head);
  border-bottom: 1px solid var(--yfn-border-subtle);
}

.mms__head-left,
.mms__head-right {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 10px;
  min-width: 0;
}

.mms__title {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  margin: 0;
  font-size: var(--yfn-panel-title-fs);
  font-weight: var(--yfn-fw-bold);
  color: var(--yfn-text-primary);
}

.mms__title::before {
  content: '';
  width: 3px;
  height: 12px;
  border-radius: 2px;
  background: var(--yfn-brand-600);
  flex-shrink: 0;
}

.mms__range {
  padding: 1px 7px;
  border: 1px solid var(--yfn-border);
  border-radius: var(--yfn-radius-sm);
  background: var(--yfn-surface-panel);
  font-size: var(--yfn-fs-xs);
  color: var(--yfn-text-secondary);
}

.mms__note {
  font-size: var(--yfn-fs-xs);
}

.mms__body {
  padding: var(--yfn-panel-pad);
}

.mms__cards {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 300px), 1fr));
  gap: 8px;
}

.mms__card {
  display: flex;
  flex-direction: column;
  min-width: 0;
  border: 1px solid var(--yfn-border);
  border-radius: var(--yfn-radius-md);
  background: var(--yfn-surface-subtle);
  overflow: hidden;
}

.mms__card-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  padding: 6px 10px;
  background: var(--yfn-surface-panel);
  border-bottom: 1px solid var(--yfn-border-subtle);
}

.mms__name {
  margin: 0;
  font-size: var(--yfn-fs-sm);
  font-weight: var(--yfn-fw-bold);
  color: var(--yfn-text-primary);
}

.mms__pid {
  font-size: var(--yfn-fs-xs);
  color: var(--yfn-text-muted);
}

.mms__counts {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  margin: 0;
  border-bottom: 1px solid var(--yfn-border-subtle);
}

.mms__kpi {
  display: flex;
  flex-direction: column;
  gap: 1px;
  padding: 6px 8px;
  border-right: 1px solid var(--yfn-border-subtle);
  background: var(--yfn-surface-panel);
}

.mms__kpi:last-child {
  border-right: 0;
}

.mms__counts dt {
  font-size: var(--yfn-fs-xs);
  color: var(--yfn-text-muted);
}

.mms__counts dd {
  margin: 0;
  font-size: var(--yfn-fs-md);
  font-weight: var(--yfn-fw-bold);
  color: var(--yfn-text-primary);
}

.mms__counts dd.is-bad {
  color: var(--yfn-danger-600);
}

.mms__units-wrap {
  overflow-x: auto;
}

.mms__units {
  width: 100%;
  border-collapse: collapse;
  font-size: var(--yfn-fs-xs);
  background: var(--yfn-surface-panel);
}

.mms__units th,
.mms__units td {
  padding: 4px 8px;
  border-top: 1px solid var(--yfn-table-border);
  text-align: left;
}

.mms__units thead th {
  border-top: 0;
  background: var(--yfn-table-head-bg);
  color: var(--yfn-table-head-fg);
  font-weight: var(--yfn-fw-bold);
}

.mms__units tbody th {
  font-weight: var(--yfn-fw-semibold);
  color: var(--yfn-text-primary);
}

.mms__units .mms__num {
  text-align: right;
  white-space: nowrap;
}

.mms__empty {
  margin: 0;
  padding: 8px 10px;
  font-size: var(--yfn-fs-xs);
}
</style>

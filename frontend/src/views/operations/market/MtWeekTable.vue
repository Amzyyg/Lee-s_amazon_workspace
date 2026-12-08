<script setup lang="ts">
// Exact weekly values (DESIGN.md 6.4): every active keyword, columns = exact source periods, newest right.
// Missing is a gap, never 0; values follow the selected volume/rank metric.
import { t } from '../../../i18n'
import type { SourceWeek } from '../../../types/operations'
import { formatVolume, periodFull, periodShort, weekKey } from '../operationsFormat'
import type { WeekTableRow } from '../viewTypes'
import type { TrafficMetric } from '../operationsChart'

defineProps<{ axis: SourceWeek[]; rows: WeekTableRow[]; metric: TrafficMetric }>()
</script>

<template>
  <section class="mwt">
    <div class="od-panel__head">
      <h3 class="od-panel__title">{{ t('ops.mt.table.title') }} · {{ t(metric === 'rank' ? 'ops.mt.chart.rank' : 'ops.mt.chart.axis') }}</h3>
      <div class="od-panel__meta">
        <span class="od-pill yfn-num">{{ rows.length }} × {{ axis.length }}</span>
        <span>{{ t('ops.mt.table.legend') }}</span>
      </div>
    </div>
    <div class="od-table-wrap">
      <table class="od-table mwt__table">
        <thead>
          <tr>
            <th scope="col" class="mwt__sticky">{{ t('ops.mt.table.keyword') }}</th>
            <th v-for="week in axis" :key="weekKey(week)" scope="col" class="od-num" :title="periodFull(week)">{{ periodShort(week) }}</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="row in rows" :key="row.keywordId">
            <th scope="row" class="mwt__sticky od-keyword">{{ row.keyword }}</th>
            <td v-for="(cell, index) in row.cells" :key="weekKey(axis[index])" class="od-num">
              <span v-if="cell.state === 'missing'" class="od-missing" :title="t('ops.mt.table.missingTitle')">—</span>
              <span v-else class="mwt__val">{{ cell.state === 'zero' ? '0' : formatVolume(cell.value ?? '') }}</span>
              <span v-if="metric === 'searchVolume' && cell.rank" class="mwt__rank">{{ t('ops.mt.table.rank', { rank: formatVolume(cell.rank) }) }}</span>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  </section>
</template>

<style scoped>
.mwt {
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-width: 0;
}

.mwt__sticky {
  position: sticky;
  left: 0;
  z-index: 1;
  max-width: 240px;
  background: inherit;
  box-shadow: var(--yfn-table-pin-edge);
  white-space: pre-wrap;
}

thead .mwt__sticky {
  z-index: 2;
  background: var(--yfn-table-head-bg);
}

.mwt__val {
  font-weight: var(--yfn-fw-medium);
  color: var(--yfn-text-primary);
}

.mwt__rank {
  display: block;
  color: var(--yfn-text-muted);
  font-size: var(--yfn-fs-xs);
}
</style>

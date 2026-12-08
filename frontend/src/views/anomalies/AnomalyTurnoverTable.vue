<script setup lang="ts">
// Turnover alerts: one row per regional ASIN. Stock and days (available, weighted units/day, sellable days incl. infinite vs
// not computable, zero-sales streak capped at 14), the seven individually dated unit sales (zero red; non-zero green / orange /
// neutral against the previous calendar day), seven-day advertising evidence and seven-day sales / NET profit / NET margin
// (the profit evidence is shown for every row, especially low stock). The Evidence column leads with the proof of the triggered rules.
import { computed } from 'vue'
import { t } from '../../i18n'
import type { AnomalyRow } from '../../types/anomalies'
import AnomalyDayCell from './AnomalyDayCell.vue'
import AnomalyEvidence from './AnomalyEvidence.vue'
import AnomalyCurrency from './AnomalyCurrency.vue'
import AnomalyProduct from './AnomalyProduct.vue'
import AnomalyRules from './AnomalyRules.vue'
import AnomalySellable from './AnomalySellable.vue'
import AnomalyStreak from './AnomalyStreak.vue'
import AnomalyValue from './AnomalyValue.vue'
import { dayTrends, sevenDates, shortDate, unitsOn } from './anomalyFormat'
import './anomalies.css'

const props = defineProps<{ rows: AnomalyRow[]; endDate: string }>()
const dates = computed(() => sevenDates(props.endDate))
</script>

<template>
  <div class="an-scroll" tabindex="0" role="region" :aria-label="t('anomalies.table.turnover')">
    <table class="an-table an-table--turnover">
      <colgroup>
        <col class="an-c-prod" /><col class="an-c-rules" />
        <col class="an-c-ev" />
        <col class="an-c-md" /><col class="an-c-md" /><col class="an-c-md" /><col class="an-c-md" />
        <col v-for="date in dates" :key="date" class="an-c-day" />
        <col class="an-c-cur" />
        <col class="an-c-lg" /><col class="an-c-sm" /><col class="an-c-sm" /><col class="an-c-sm" /><col class="an-c-sm" /><col class="an-c-money" />
        <col class="an-c-money" /><col class="an-c-money" /><col class="an-c-md" />
      </colgroup>
      <caption class="yfn-sr-only">{{ t('anomalies.table.turnover') }}</caption>
      <thead>
        <tr>
          <th class="an-pin" rowspan="2" scope="col">{{ t('anomalies.col.product') }}</th>
          <th rowspan="2" scope="col">{{ t('anomalies.col.rules') }}</th>
          <th rowspan="2" class="an-gl" scope="col">{{ t('anomalies.col.evidence') }}</th>
          <th class="an-grp" colspan="4" scope="colgroup">{{ t('anomalies.col.stock') }}</th>
          <th class="an-grp" colspan="7" scope="colgroup">{{ t('anomalies.col.daily') }}</th>
          <th rowspan="2" class="an-gl" scope="col">{{ t('anomalies.col.currency') }}</th>
          <th class="an-grp" colspan="6" scope="colgroup">{{ t('anomalies.col.ads7') }}</th>
          <th class="an-grp" colspan="3" scope="colgroup">{{ t('anomalies.col.profit7') }}</th>
        </tr>
        <tr>
          <th class="an-num an-gl" scope="col">{{ t('anomalies.k.available') }}</th>
          <th class="an-num" scope="col">{{ t('anomalies.k.weighted') }}</th>
          <th class="an-num" scope="col">{{ t('anomalies.k.sellable') }}</th>
          <th class="an-num" scope="col">{{ t('anomalies.k.streak') }}</th>
          <th v-for="(date, index) in dates" :key="date" class="an-num an-day-h" :class="{ 'an-gl': index === 0 }" scope="col" :title="date">{{ shortDate(date) }}</th>
          <th class="an-num an-gl" scope="col">{{ t('anomalies.col.impressions') }}</th>
          <th class="an-num" scope="col">{{ t('anomalies.col.clicks') }}</th>
          <th class="an-num" scope="col">{{ t('anomalies.col.ctr') }}</th>
          <th class="an-num" scope="col">{{ t('anomalies.col.adOrders') }}</th>
          <th class="an-num" scope="col">{{ t('anomalies.col.cvr') }}</th>
          <th class="an-num" scope="col">{{ t('anomalies.col.spend') }}</th>
          <th class="an-num an-gl" scope="col">{{ t('anomalies.col.sales') }}</th>
          <th class="an-num" scope="col">{{ t('anomalies.col.netProfit') }}</th>
          <th class="an-num" scope="col">{{ t('anomalies.col.netMargin') }}</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="row in rows" :key="row.key">
          <th class="an-pin" scope="row"><AnomalyProduct :row="row" /></th>
          <td><AnomalyRules :codes="row.ruleCodes" /></td>
          <td class="an-gl"><AnomalyEvidence :row="row" :end-date="endDate" turnover /></td>
          <td class="an-num an-gl"><AnomalyValue :value="row.available" format="decimal" /></td>
          <td class="an-num"><AnomalyValue :value="row.weightedDailyUnits" format="ratio" /></td>
          <td class="an-num"><AnomalySellable :row="row" /></td>
          <td class="an-num"><AnomalyStreak :days="row.zeroSalesDays" /></td>
          <td v-for="(date, index) in dates" :key="date" class="an-num" :class="{ 'an-gl': index === 0 }" :title="date">
            <AnomalyDayCell :value="unitsOn(row, date)" :trend="dayTrends(row, dates)[index]!" />
          </td>
          <td class="an-gl"><AnomalyCurrency :code="row.currency" /></td>
          <td class="an-num an-gl"><AnomalyValue :value="row.metrics.impressions" format="integer" /></td>
          <td class="an-num"><AnomalyValue :value="row.metrics.clicks" format="integer" /></td>
          <td class="an-num"><AnomalyValue :value="row.metrics.ctr" format="percent" /></td>
          <td class="an-num"><AnomalyValue :value="row.metrics.adOrders" format="integer" /></td>
          <td class="an-num"><AnomalyValue :value="row.metrics.cvr" format="percent" /></td>
          <td class="an-num"><AnomalyValue :value="row.metrics.adSpend" format="currency" /></td>
          <td class="an-num an-gl"><AnomalyValue :value="row.metrics.sales" format="currency" /></td>
          <td class="an-num"><AnomalyValue :value="row.metrics.netProfit" format="currency" signed /></td>
          <td class="an-num"><AnomalyValue :value="row.metrics.netMargin" format="percent" signed /></td>
        </tr>
      </tbody>
    </table>
  </div>
</template>

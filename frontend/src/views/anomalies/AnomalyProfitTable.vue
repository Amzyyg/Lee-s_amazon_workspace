<script setup lang="ts">
// Net profit alerts: one row per regional ASIN and window (7 or 14 days, with the server's dates). Shows sales, NET profit
// and NET margin (never gross profit), the prior seven-day margin where the margin-drop rule applies, and advertising
// spend / TACOS as context only. Amounts are in the regional currency named in the Currency column.
import { t } from '../../i18n'
import type { AnomalyResponse, AnomalyRow } from '../../types/anomalies'
import AnomalyEvidence from './AnomalyEvidence.vue'
import AnomalyCurrency from './AnomalyCurrency.vue'
import AnomalyProduct from './AnomalyProduct.vue'
import AnomalyRules from './AnomalyRules.vue'
import AnomalyValue from './AnomalyValue.vue'
import AnomalyWindowCell from './AnomalyWindowCell.vue'
import { windowsTitle } from './anomalyFormat'
import './anomalies.css'

defineProps<{ rows: AnomalyRow[]; windows: AnomalyResponse['windows'] }>()
</script>

<template>
  <div class="an-scroll" tabindex="0" role="region" :aria-label="t('anomalies.table.profit')">
    <table class="an-table an-table--profit">
      <colgroup>
        <col class="an-c-prod" /><col class="an-c-win" /><col class="an-c-rules" />
        <col class="an-c-ev" />
        <col class="an-c-money" /><col class="an-c-money" /><col class="an-c-md" /><col class="an-c-md" />
        <col class="an-c-money" /><col class="an-c-md" /><col class="an-c-cur" />
      </colgroup>
      <caption class="yfn-sr-only">{{ t('anomalies.table.profit') }}</caption>
      <thead>
        <tr>
          <th class="an-pin" scope="col">{{ t('anomalies.col.product') }}</th>
          <th scope="col" :title="windowsTitle(windows)">{{ t('anomalies.col.window') }}</th>
          <th scope="col">{{ t('anomalies.col.rules') }}</th>
          <th class="an-gl" scope="col">{{ t('anomalies.col.evidence') }}</th>
          <th class="an-num an-gl" scope="col">{{ t('anomalies.col.sales') }}</th>
          <th class="an-num" scope="col">{{ t('anomalies.col.netProfit') }}</th>
          <th class="an-num" scope="col">{{ t('anomalies.col.netMargin') }}</th>
          <th class="an-num" scope="col">{{ t('anomalies.col.prevMargin') }}</th>
          <th class="an-num an-gl" scope="col">{{ t('anomalies.col.adSpend') }}</th>
          <th class="an-num" scope="col">{{ t('anomalies.col.tacos') }}</th>
          <th class="an-gl" scope="col">{{ t('anomalies.col.currency') }}</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="row in rows" :key="row.key">
          <th class="an-pin" scope="row"><AnomalyProduct :row="row" /></th>
          <td><AnomalyWindowCell :period-days="row.periodDays" /></td>
          <td><AnomalyRules :codes="row.ruleCodes" /></td>
          <td class="an-gl"><AnomalyEvidence :row="row" :end-date="windows.d7.end" /></td>
          <td class="an-num an-gl"><AnomalyValue :value="row.metrics.sales" format="currency" /></td>
          <td class="an-num"><AnomalyValue :value="row.metrics.netProfit" format="currency" signed /></td>
          <td class="an-num"><AnomalyValue :value="row.metrics.netMargin" format="percent" signed /></td>
          <td class="an-num"><AnomalyValue :value="row.previousNetMargin" format="percent" signed /></td>
          <td class="an-num an-gl"><AnomalyValue :value="row.metrics.adSpend" format="currency" /></td>
          <td class="an-num"><AnomalyValue :value="row.metrics.tacos" format="percent" /></td>
          <td class="an-gl"><AnomalyCurrency :code="row.currency" /></td>
        </tr>
      </tbody>
    </table>
  </div>
</template>

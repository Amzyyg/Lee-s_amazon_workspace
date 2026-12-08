<script setup lang="ts">
// Regional-ASIN TACOS alerts (advertising tab): ad spend divided by TOTAL ASIN sales (not advertising-attributed sales, which
// would be ACOS), per window with the server's dates. Amounts are in the regional currency (GBP / EUR). An unknown or zero
// denominator shows a dash instead of a fabricated percentage.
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
  <div class="an-scroll" tabindex="0" role="region" :aria-label="t('anomalies.ws.asinRegister')">
    <table class="an-table an-table--tacos">
      <colgroup>
        <col class="an-c-prod" /><col class="an-c-win" /><col class="an-c-rules" />
        <col class="an-c-ev" /><col class="an-c-money" /><col class="an-c-money" /><col class="an-c-md" /><col class="an-c-cur" />
      </colgroup>
      <caption class="yfn-sr-only">{{ t('anomalies.ws.asinRegister') }}</caption>
      <thead>
        <tr>
          <th class="an-pin" scope="col">{{ t('anomalies.col.product') }}</th>
          <th scope="col" :title="windowsTitle(windows)">{{ t('anomalies.col.window') }}</th>
          <th scope="col">{{ t('anomalies.col.rules') }}</th>
          <th class="an-gl" scope="col">{{ t('anomalies.col.evidence') }}</th>
          <th class="an-num an-gl" scope="col">{{ t('anomalies.col.sales') }}</th>
          <th class="an-num" scope="col">{{ t('anomalies.col.adSpend') }}</th>
          <th class="an-num" scope="col">{{ t('anomalies.col.tacos') }}</th>
          <th class="an-gl" scope="col" :title="t('anomalies.currency.regional')">{{ t('anomalies.col.currency') }}</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="row in rows" :key="row.key">
          <th class="an-pin" scope="row"><AnomalyProduct :row="row" /></th>
          <td><AnomalyWindowCell :period-days="row.periodDays" /></td>
          <td><AnomalyRules :codes="row.ruleCodes" /></td>
          <td class="an-gl"><AnomalyEvidence :row="row" :end-date="windows.d7.end" /></td>
          <td class="an-num an-gl"><AnomalyValue :value="row.metrics.sales" format="currency" /></td>
          <td class="an-num"><AnomalyValue :value="row.metrics.adSpend" format="currency" /></td>
          <td class="an-num"><AnomalyValue :value="row.metrics.tacos" format="percent" /></td>
          <td class="an-gl"><AnomalyCurrency :code="row.currency" /></td>
        </tr>
      </tbody>
    </table>
  </div>
</template>

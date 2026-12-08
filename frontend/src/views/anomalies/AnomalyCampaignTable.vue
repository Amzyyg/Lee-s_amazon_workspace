<script setup lang="ts">
// Campaign alerts (advertising tab): one row per campaign identity and window (7 or 14 days; the server's dates are in the
// Window header title and the toolbar context, not repeated per row). Same-window impressions / clicks / CTR / ad orders /
// CVR / spend / CPA, ALL in the campaign's ORIGINAL currency (shown per row, never converted). CPA is undefined (a dash), not
// 0, when there are no orders. The campaign identity shows its name (or "unnamed"), ad type and the shop / site LABELS the
// backend looked up by exact account + market; technical IDs and the source account are never displayed. Only the first two
// ASINs of a campaign are built with the row; the others are built when their native disclosure is opened (AnomalyAsinRest).
import { t } from '../../i18n'
import type { AnomalyCampaign, AnomalyCampaignProduct, AnomalyResponse, AnomalyRow } from '../../types/anomalies'
import TagBadge from '../../components/value/TagBadge.vue'
import AnomalyEvidence from './AnomalyEvidence.vue'
import AnomalyCurrency from './AnomalyCurrency.vue'
import AnomalyRules from './AnomalyRules.vue'
import AnomalyValue from './AnomalyValue.vue'
import AnomalyWindowCell from './AnomalyWindowCell.vue'
import { campaignPlace, campaignPlaceText, windowsTitle } from './anomalyFormat'
import AnomalyAsinRest from './AnomalyAsinRest.vue'
import AnomalyCampaignAsin from './AnomalyCampaignAsin.vue'
import './anomalies.css'

defineProps<{ rows: AnomalyRow[]; windows: AnomalyResponse['windows'] }>()

/** ASINs shown inline per campaign; the rest sit in a collapsed list so a many-ASIN campaign cannot make a giant row. */
const ASIN_VISIBLE = 2

function placeOf(campaign: AnomalyCampaign): { text: string; title: string } {
  const place = campaignPlace(campaign)
  return { text: campaignPlaceText(place), title: place.details.join(' · ') }
}

/** Product details are matched by the exact ASIN within this campaign only (no other row, no shop join). */
function productOf(campaign: AnomalyCampaign, asin: string): AnomalyCampaignProduct | null {
  return campaign.products.find((product) => product.asin === asin) ?? null
}
</script>

<template>
  <div class="an-scroll" tabindex="0" role="region" :aria-label="t('anomalies.ws.campaignRegister')">
    <table class="an-table an-table--campaign">
      <colgroup>
        <col class="an-c-camp" /><col class="an-c-win" /><col class="an-c-rules" /><col class="an-c-ev" /><col class="an-c-asins" />
        <col class="an-c-lg" /><col class="an-c-sm" /><col class="an-c-sm" /><col class="an-c-sm" /><col class="an-c-sm" />
        <col class="an-c-money" /><col class="an-c-md" /><col class="an-c-cur" />
      </colgroup>
      <caption class="yfn-sr-only">{{ t('anomalies.ws.campaignRegister') }}</caption>
      <thead>
        <tr>
          <th class="an-pin" scope="col">{{ t('anomalies.col.campaign') }}</th>
          <th scope="col" :title="windowsTitle(windows)">{{ t('anomalies.col.window') }}</th>
          <th scope="col">{{ t('anomalies.col.rules') }}</th>
          <th class="an-gl" scope="col">{{ t('anomalies.col.evidence') }}</th>
          <th scope="col">{{ t('anomalies.col.asins') }}</th>
          <th class="an-num an-gl" scope="col">{{ t('anomalies.col.impressions') }}</th>
          <th class="an-num" scope="col">{{ t('anomalies.col.clicks') }}</th>
          <th class="an-num" scope="col">{{ t('anomalies.col.ctr') }}</th>
          <th class="an-num" scope="col">{{ t('anomalies.col.adOrders') }}</th>
          <th class="an-num" scope="col">{{ t('anomalies.col.cvr') }}</th>
          <th class="an-num" scope="col">{{ t('anomalies.col.spend') }}</th>
          <th class="an-num" scope="col">{{ t('anomalies.col.cpa') }}</th>
          <th class="an-gl" scope="col" :title="t('anomalies.currency.original')">{{ t('anomalies.col.currency') }}</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="row in rows" :key="row.key">
          <th class="an-pin" scope="row">
            <span v-if="row.campaign" class="an-camp">
              <span class="an-camp__name" :class="{ 'an-camp__name--none': row.campaign.name === null }" :title="row.campaign.name ?? undefined">{{ row.campaign.name ?? t('anomalies.row.unnamedCampaign') }}</span>
              <span class="an-camp__meta" :title="placeOf(row.campaign).title || undefined">
                <TagBadge :label="t(row.region === 'UK' ? 'anomalies.region.UK' : 'anomalies.region.EU')" :tone="row.region === 'UK' ? 'brand' : 'info'" />
                {{ row.campaign.adType }} · {{ placeOf(row.campaign).text }}
              </span>
            </span>
          </th>
          <td><AnomalyWindowCell :period-days="row.periodDays" /></td>
          <td><AnomalyRules :codes="row.ruleCodes" /></td>
          <td class="an-gl"><AnomalyEvidence :row="row" :end-date="windows.d7.end" /></td>
          <td>
            <ul v-if="row.campaign && row.campaign.asins.length > 0" class="an-asins">
              <li v-for="asin in row.campaign.asins.slice(0, ASIN_VISIBLE)" :key="asin">
                <AnomalyCampaignAsin :asin="asin" :product="productOf(row.campaign, asin)" />
              </li>
              <li v-if="row.campaign.asins.length > ASIN_VISIBLE" class="an-asins__more">
                <AnomalyAsinRest :asins="row.campaign.asins.slice(ASIN_VISIBLE)" :products="row.campaign.products" />
              </li>
            </ul>
            <span v-else class="an-v an-v--missing" :title="t('anomalies.row.noAsins')">
              <span aria-hidden="true">&mdash;</span><span class="yfn-sr-only">{{ t('anomalies.row.noAsins') }}</span>
            </span>
          </td>
          <td class="an-num an-gl"><AnomalyValue :value="row.metrics.impressions" format="integer" /></td>
          <td class="an-num"><AnomalyValue :value="row.metrics.clicks" format="integer" /></td>
          <td class="an-num"><AnomalyValue :value="row.metrics.ctr" format="percent" /></td>
          <td class="an-num"><AnomalyValue :value="row.metrics.adOrders" format="integer" /></td>
          <td class="an-num"><AnomalyValue :value="row.metrics.cvr" format="percent" /></td>
          <td class="an-num"><AnomalyValue :value="row.metrics.adSpend" format="currency" /></td>
          <td class="an-num"><AnomalyValue :value="row.metrics.cpa" format="currency" /></td>
          <td class="an-gl"><AnomalyCurrency :code="row.currency" /></td>
        </tr>
      </tbody>
    </table>
  </div>
</template>

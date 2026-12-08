<script setup lang="ts">
// Contributing records of a global row. 'match': same-text keyword records of related campaigns;
// 'term': records that produced a search term. State/delivery are latest collected evidence, not live configuration.
import { t } from '../../../i18n'
import type { GlobalDetail } from '../../../types/adsWorkflow'
import { REPORT_METRICS } from '../../../types/adsWorkflow'
import { formatDecimal } from '../../../utils/format'
import { hasText } from '../adsFormat'
import CodeTag from '../components/CodeTag.vue'
import DeliveryPill from '../components/DeliveryPill.vue'
import MatchChip from '../components/MatchChip.vue'
import MetricCell from '../components/MetricCell.vue'
import { CAMPAIGN_METRICS, metricDef } from '../../../config/metrics'

defineProps<{ details: GlobalDetail[]; mode: 'match' | 'term'; today: string | null }>()
const label = (field: (typeof REPORT_METRICS)[number]): string => t(metricDef(CAMPAIGN_METRICS, field).labelKey)
</script>

<template>
  <p v-if="details.length === 0" class="ads-empty">{{ t('ads.global.noDetails') }}</p>
  <div v-else class="ads-scroll gd__scroll">
    <table class="ads-table">
      <thead>
        <tr>
          <th scope="col">{{ t('campaign.name') }}</th>
          <th scope="col">{{ t('ads.global.campaignState') }}</th>
          <th scope="col">{{ t('ads.col.adGroup') }}</th>
          <th scope="col">{{ mode === 'match' ? t('ads.col.target') : t('ads.global.sourceTarget') }}</th>
          <th scope="col">{{ t('ads.col.matchType') }}</th>
          <th v-if="mode === 'match'" scope="col" class="ads-num">{{ t('ads.col.bid') }}</th>
          <th v-else scope="col">{{ t('ads.col.searchTerm') }}</th>
          <th v-for="field in REPORT_METRICS" :key="field" scope="col" class="ads-num">{{ label(field) }}</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="d in details" :key="d.rowId" :class="{ 'is-scope': d.currentSource }">
          <td>
            <span class="ads-wrap" :title="d.campaign.name ?? undefined">{{ d.campaign.name ?? `ID ${d.campaign.campaignId}` }}</span>
            <code v-if="d.campaign.name" class="ads-sub">ID {{ d.campaign.campaignId }}</code>
            <span v-if="d.campaign.multiAsin" class="ads-chip ads-chip--warn" :title="t('ads.global.multiAsinHint')">{{ t('ads.global.multiAsin') }}</span>
            <span v-if="d.currentSource" class="ads-chip ads-chip--on">{{ t('ads.global.currentCampaign') }}</span>
          </td>
          <td>
            <CodeTag kind="state" :value="d.campaign.stateCode" />
            <span v-if="d.campaign.metadataDate" class="ads-sub" :class="{ 'gd__old': today !== null && d.campaign.metadataDate < today }">{{ d.campaign.metadataDate }}</span>
          </td>
          <td>{{ d.adGroupName ?? d.adGroupId ?? '—' }} <DeliveryPill :delivery="d.groupDelivery" quiet-unknown /></td>
          <td>{{ hasText(d.text) ? d.text : '—' }} <DeliveryPill :delivery="d.delivery" quiet-unknown /></td>
          <td><MatchChip :kind="d.matchKind" :label="d.matchLabel" :raw="d.matchType" /></td>
          <td v-if="mode === 'match'" class="ads-num">{{ hasText(d.bid) ? formatDecimal(d.bid, 'currency') : '—' }}</td>
          <td v-else>{{ hasText(d.searchTerm) ? d.searchTerm : '—' }}</td>
          <td v-for="field in REPORT_METRICS" :key="field" class="ads-num"><MetricCell :field="field" :metric="d.metrics[field]" /></td>
        </tr>
      </tbody>
    </table>
  </div>
</template>

<style scoped>
.gd__scroll {
  max-height: 40vh;
}

.gd__old {
  color: var(--yfn-warning-600);
}
</style>

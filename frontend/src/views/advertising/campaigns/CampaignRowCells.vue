<script setup lang="ts">
// The cells of one campaign row (rendered inside a <tr> owned by the parent so flat and classified views stay aligned).
// The campaign name opens the detail in a NEW tab carrying the dates of the displayed result.
import { computed } from 'vue'
import { useRouter } from 'vue-router'
import { useDisplayCurrency } from '../../../composables/useDisplayCurrency'
import { t } from '../../../i18n'
import { DEFAULT_DISPLAY_CURRENCY } from '../../../types/currency'
import type { CampaignRow } from '../../../types/advertising'
import type { CampaignAddress } from '../../../types/adsWorkflow'
import { formatShopSite } from '../../../utils/format'
import BudgetUsageCell from '../components/BudgetUsageCell.vue'
import CodeTag from '../components/CodeTag.vue'
import MetricCell from '../components/MetricCell.vue'
import ShareBar from '../components/ShareBar.vue'
import { LEDGER_METRICS, LEDGER_SHARES } from './ledgerColumns'

const props = defineProps<{
  row: CampaignRow
  number: number
  compare: boolean
  startDate: string
  endDate: string
  showMarket: boolean
  costShareReason?: string
}>()

const router = useRouter()
const currency = useDisplayCurrency()
const identity = computed(() => props.row.identity)
const href = computed(
  () =>
    router.resolve({
      name: 'adv-campaign-detail',
      params: { marketId: identity.value.marketId, campaignId: identity.value.campaignId },
      query: { from: props.startDate, to: props.endDate, cur: currency.value === DEFAULT_DISPLAY_CURRENCY ? undefined : currency.value },
    }).href,
)
const address = computed<CampaignAddress>(() => ({
  marketId: identity.value.marketId,
  campaignId: identity.value.campaignId,
  startDate: props.startDate,
  endDate: props.endDate,
  displayCurrency: currency.value,
}))
const market = computed(() => formatShopSite(identity.value.shopName, identity.value.siteName) ?? '')
// Shop/site stays reachable in every row: visible in the line when several markets are listed, otherwise in the row tooltip.
// Portfolio is no longer a standing part of the identity line; it stays in this tooltip and in the detail context band.
const lineTitle = computed(() => {
  const parts = [market.value ? `${market.value} (${identity.value.currency})` : '', identity.value.portfolioName ? `${t('campaign.portfolio')}: ${identity.value.portfolioName}` : '']
  const text = parts.filter((part) => part !== '').join('\n')
  return text === '' ? undefined : text
})
// Budget settings date is evidence only (hover), not standing text.
const budgetTitle = computed(() => (identity.value.metadataDate ? t('ads.campaign.asOf', { date: identity.value.metadataDate }) : undefined))
</script>

<template>
  <td class="ads-num ads-pin">{{ number }}</td>
  <td class="ads-pin-2 cr__id" :title="lineTitle">
    <div class="cr__line">
      <span class="cr__type" :class="`cr__type--${identity.adType.toLowerCase()}`">{{ identity.adType }}-{{ t(`targeting.${identity.targetingMode}`) }}</span>
      <a :href="href" target="_blank" rel="noopener noreferrer" class="cr__name" :title="`${identity.name} - ${t('ads.campaign.openNewTab')}`" @click.stop>
        {{ identity.name }}<span class="yfn-sr-only"> ({{ t('ads.campaign.newTab') }})</span>
      </a>
      <span v-if="showMarket && market" class="cr__market" :title="identity.currency">{{ market }}</span>
    </div>
  </td>
  <td><CodeTag kind="state" :value="identity.status.stateCode" /></td>
  <td><CodeTag kind="serving" :value="identity.status.deliveryStatus" /></td>
  <td v-for="field in LEDGER_METRICS" :key="field" class="ads-num" :title="field === 'dailyBudget' ? budgetTitle : undefined">
    <span v-if="field === 'cost'" class="ads-cost">
      <MetricCell :field="field" :metric="row.metrics[field]" :comparison="row.comparison?.[field]" :compare="compare" />
      <BudgetUsageCell v-if="row.usage" :usage="row.usage.current" :address="address" period="current" />
      <BudgetUsageCell v-if="compare && row.usage?.previous" mini :usage="row.usage.previous" :address="address" period="previous" />
    </span>
    <MetricCell v-else :field="field" :metric="row.metrics[field]" :comparison="row.comparison?.[field]" :compare="compare" />
  </td>
  <td v-for="share in LEDGER_SHARES" :key="share.field" class="ads-num">
    <ShareBar :metric="row.metrics[share.field]" :tone="share.tone" :title="share.field === 'costShare' ? costShareReason : undefined" />
  </td>
</template>

<style scoped>
/* One compact line: "SP-Automatic  name | shop/site". Portfolio is not repeated here (detail context keeps it; the row tooltip
   still carries it). The name shrinks first and ellipsizes; its link title carries the full name. */
.cr__id {
  width: 380px;
  min-width: 300px;
  max-width: 380px;
}

.cr__line {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  white-space: nowrap;
}

.cr__type {
  flex: 0 0 auto;
  padding: 0 5px;
  border: 1px solid var(--yfn-brand-200);
  border-radius: var(--yfn-radius-sm);
  background: var(--yfn-brand-50);
  font-size: var(--yfn-fs-xs);
  font-weight: var(--yfn-fw-bold);
  line-height: 17px;
  color: var(--yfn-brand-700);
}

.cr__type--sb {
  border-color: var(--yfn-info-border);
  background: var(--yfn-info-50);
  color: var(--yfn-info-600);
}

.cr__type--sd {
  border-color: var(--yfn-warning-border);
  background: var(--yfn-warning-50);
  color: var(--yfn-warning-600);
}

.cr__name {
  flex: 1 1 auto;
  min-width: 6ch;
  overflow: hidden;
  text-overflow: ellipsis;
  font-weight: var(--yfn-fw-semibold);
}

.cr__market {
  flex: 0 1 auto;
  min-width: 0;
  max-width: 26%;
  overflow: hidden;
  text-overflow: ellipsis;
  font-size: var(--yfn-fs-xs);
  color: var(--yfn-text-muted);
}

.cr__market::before {
  content: '| ';
}
</style>

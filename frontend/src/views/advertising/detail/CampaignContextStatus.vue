<script setup lang="ts">
import { computed } from 'vue'
import MetricValue from '../../../components/value/MetricValue.vue'
import { t } from '../../../i18n'
import type { CampaignDetail } from '../../../types/advertising'
import { formatShopSite } from '../../../utils/format'
import { hasText } from '../adsFormat'
import CodeTag from '../components/CodeTag.vue'

const props = defineProps<{ detail: CampaignDetail | null; appliedEnd: string }>()
const identity = computed(() => props.detail?.identity ?? null)
const budget = computed(() => props.detail?.overview?.totals?.[0]?.metrics.dailyBudget)
const asOfOld = computed(() => identity.value?.metadataDate != null && identity.value.metadataDate < props.appliedEnd)
const site = computed(() => {
  const value = identity.value
  return value === null ? '—' : formatShopSite(value.shopName ?? value.shopId, value.siteName ?? value.siteId) ?? value.marketId
})
const asOfText = computed(() => identity.value?.metadataDate ? `${t('ads.detail.asOf')} ${identity.value.metadataDate}. ${t('ads.detail.asOfHint')}` : null)
</script>

<template>
  <dl v-if="identity" class="ccs" :aria-label="t('ads.detail.context')">
    <div><dt>{{ t('filter.site') }}</dt><dd>{{ site }}</dd></div>
    <div><dt>{{ t('ads.col.state') }}</dt><dd><CodeTag kind="state" :value="identity.status.stateCode" /></dd></div>
    <div><dt>{{ t('ads.col.serving') }}</dt><dd><CodeTag kind="serving" :value="identity.status.deliveryStatus" /></dd></div>
    <div>
      <dt :class="{ 'ccs__old': asOfOld }">{{ t('metric.dailyBudget') }}</dt>
      <dd class="yfn-num">
        <MetricValue :metric="budget" format="currency" /><span v-if="identity.currency" class="ads-sub">{{ identity.currency }}</span>
        <el-tooltip v-if="asOfText" :content="asOfText" placement="bottom"><span class="ads-sub ccs__help" :class="{ 'ccs__old': asOfOld }" tabindex="0" :aria-label="asOfText">?</span></el-tooltip>
      </dd>
    </div>
    <div><dt>{{ t('campaign.adType') }}</dt><dd><span class="ads-chip ads-chip--on">{{ identity.adType }}</span><span class="ads-chip">{{ t(`targeting.${identity.targetingMode}`) }}</span></dd></div>
    <div><dt>{{ t('campaign.portfolio') }}</dt><dd><span class="ccs__portfolio" :title="identity.portfolioName ?? undefined">{{ hasText(identity.portfolioName) ? identity.portfolioName : '—' }}</span></dd></div>
  </dl>
</template>

<style scoped>
/* Header fact strip: label/value cells separated by hairlines (precision ERP header context). */
.ccs { display: flex; flex-wrap: wrap; align-items: center; gap: 2px 0; min-width: 0; margin: 0; }
.ccs > div { display: inline-flex; align-items: center; gap: 6px; min-width: 0; min-height: 22px; padding: 0 10px; }
.ccs > div:first-child { padding-left: 0; }
.ccs > div + div { border-left: 1px solid var(--yfn-border); }
.ccs dt { font-size: var(--yfn-fs-xs); font-weight: var(--yfn-fw-semibold); color: var(--yfn-text-muted); white-space: nowrap; }
.ccs dd { display: inline-flex; align-items: center; gap: 4px; min-width: 0; margin: 0; font-size: var(--yfn-fs-sm); color: var(--yfn-text-body); white-space: nowrap; }
.ccs__portfolio { max-width: 220px; white-space: normal; overflow-wrap: anywhere; }
.ccs__old { color: var(--yfn-warning-600); }
.ccs__help { cursor: help; }
.ccs__help:focus-visible { outline: none; box-shadow: var(--yfn-focus-ring); }
</style>

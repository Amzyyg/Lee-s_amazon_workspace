<script setup lang="ts">
// Legacy Overview workspaces kept reachable beside the Operations Overview: the campaign advertising desk and the
// current FBA/domestic stock positions. One instance owns the old shared query (URL keys preset/from/to/today/cur/sites),
// the ad type and the three old reads; it is mounted on the first visit and kept afterwards (draft and presentation
// state survive switching). Reads are lazy and visibility-gated:
//   advertising: POST /api/ads/overview/query (+ GET /api/sales/options once) only while the ads desk is shown;
//   stock:       POST /api/overview/query only while the stock desk is shown (inventory ignores period/site scope).
// A hidden desk never starts a request; on return it reads only when its query key changed since its last read.
import { computed, ref, watch } from 'vue'
import { adsScopeFor, fetchOverview, fetchOverviewAds } from '../../api/overview'
import { fetchSalesOptions } from '../../api/sales'
import AppliedScope from '../../components/layout/AppliedScope.vue'
import DataState from '../../components/state/DataState.vue'
import { useQueryState } from '../../composables/useQueryState'
import { useRequest } from '../../composables/useRequest'
import { t } from '../../i18n'
import type { AdTypeFilter } from '../../types/advertising'
import { isResultStale, sameQuery } from '../../utils/stale'
import OvAdsPanel from './OvAdsPanel.vue'
import OvFilterBar from './OvFilterBar.vue'
import OvStockPanel from './OvStockPanel.vue'
import { overviewCodec } from './overviewCodec'
import { DOMESTIC_BALANCES, FBA_BALANCES, reasonText } from './overviewMetrics'

const props = defineProps<{ active: 'ads' | 'stock' | null }>()

const qs = useQueryState(overviewCodec)
const options = useRequest(fetchSalesOptions)
const overview = useRequest(fetchOverview)
const ads = useRequest(fetchOverviewAds)
const adType = ref<AdTypeFilter>('all')

const applied = computed(() => qs.applied.value)
const invalidIssues = computed(() => overviewCodec.validate(applied.value).map((issue) => t(issue.messageKey)))

let adsKey: string | null = null
let stockKey: string | null = null

watch(
  [() => props.active, () => JSON.stringify(applied.value), adType, qs.revision],
  () => {
    const invalid = overviewCodec.validate(applied.value).length > 0
    if (props.active === 'ads') {
      if (options.phase.value === 'idle') void options.run(null)
      const key = JSON.stringify([applied.value, adType.value, qs.revision.value])
      if (key === adsKey) return
      adsKey = key
      if (invalid) { ads.reset(); return }
      void ads.run({ query: applied.value, adType: adType.value })
    } else if (props.active === 'stock') {
      const key = JSON.stringify([applied.value, qs.revision.value])
      if (key === stockKey) return
      stockKey = key
      if (invalid) { overview.reset(); return }
      void overview.run(applied.value)
    }
  },
  { immediate: true },
)

const adsQuery = computed(() => ({ query: applied.value, adType: adType.value }))
const adsStale = computed(() => qs.isDirty.value || isResultStale(ads.phase.value, ads.dataParams.value, adsQuery.value))
const adEcho = computed(() => (sameQuery(ads.dataParams.value, adsQuery.value) ? ads.data.value?.queryEcho ?? null : null))
const adScope = computed(() => adEcho.value ?? adsScopeFor(adsQuery.value))
const adsRequestedCurrency = computed(() => ads.dataParams.value?.query.displayCurrency ?? applied.value.displayCurrency)
const adChips = computed(() => {
  const scope = adScope.value
  return [
    { label: t('filter.dateRange'), value: `${scope.startDate} - ${scope.endDate}` },
    { label: t('overview.filter.marketplaces'), value: scope.siteIds.length ? t('scope.selectedCount', { count: scope.siteIds.length }) : t('options.all') },
    { label: t('sales.currency'), value: scope.displayCurrency === 'original' ? t('sales.currency.original') : scope.displayCurrency },
    { label: t('overview.ads.adType'), value: scope.adType === 'all' ? t('options.all') : scope.adType },
  ]
})

const item = computed(() => overview.data.value?.item ?? null)
const stockReason = computed(() => reasonText(item.value?.inventory.scopeReasonCode ?? null))
const stockWarnings = computed(() => overview.data.value?.warnings ?? [])
</script>

<template>
  <section v-show="active === 'ads'" id="ov-ads-desk" class="ov-workspace" aria-labelledby="ov-ads-title">
    <header class="ov-desk-head">
      <div>
        <span class="ov-kicker">{{ t('overview.ws.adsDesk') }}</span>
        <h2 id="ov-ads-title">{{ t('overview.band.ads') }}</h2>
      </div>
    </header>
    <div class="ov-legacy-query">
      <OvFilterBar :draft="qs.draft.value" :options="options.data.value" :options-loading="options.phase.value === 'loading'"
        :options-failed="options.phase.value === 'error'" :dirty="qs.isDirty.value" :issues="qs.issues.value"
        :loading="ads.phase.value === 'loading'"
        @apply="qs.apply" @discard="qs.discard" @reset="qs.reset" @retry-options="options.run(null)" />
      <AppliedScope :chips="adChips" :provisional="adEcho === null" />
    </div>
    <OvAdsPanel heading-id="ov-ads-title" :phase="ads.phase.value" :error="ads.error.value" :data="ads.data.value" :stale="adsStale"
      :invalid="invalidIssues" :requested-currency="adsRequestedCurrency" :ad-type="adType" :scope="adScope"
      @update:ad-type="adType = $event" @retry="ads.retry" />
  </section>

  <section v-show="active === 'stock'" id="ov-stock" class="ov-positions" aria-labelledby="ov-stock-title">
    <header class="ov-position-head">
      <div>
        <span class="ov-kicker">{{ t('overview.stock.sourceLabel') }}</span>
        <h2 id="ov-stock-title">{{ t('overview.ws.snapshot') }}</h2>
      </div>
      <el-button size="small" :loading="overview.phase.value === 'loading'" :disabled="invalidIssues.length > 0" @click="overview.retry">{{ t('query.rerun') }}</el-button>
    </header>
    <DataState :phase="overview.phase.value" :error="overview.error.value" :has-data="overview.data.value !== null" :is-empty="false"
      :invalid="invalidIssues" @retry="overview.retry">
      <template v-if="item">
        <p v-if="stockReason" class="ov-scope-note" role="note">{{ stockReason }}</p>
        <details v-if="stockWarnings.length" class="ov-warns">
          <summary>{{ t('overview.warnings.summary', { count: stockWarnings.length }) }}</summary>
          <ul><li v-for="(warning, index) in stockWarnings" :key="index">{{ warning }}</li></ul>
        </details>
        <div class="ov-stockgrid">
          <OvStockPanel heading-id="ov-fba-title" kind="fba" :title="t('overview.stock.fba.title')" :hint="t('overview.stock.fba.hint')"
            :position="item.inventory.fba" :balances="FBA_BALANCES" color-token="--ov-c-fba" />
          <OvStockPanel heading-id="ov-domestic-title" kind="domestic" :title="t('overview.stock.domestic.title')" :hint="t('overview.stock.domestic.hint')"
            :position="item.inventory.domestic" :balances="DOMESTIC_BALANCES" color-token="--ov-c-domestic" />
        </div>
      </template>
    </DataState>
  </section>
</template>

<style scoped>
.ov-legacy-query { display: flex; flex-direction: column; gap: 6px; padding: 8px 12px; border-bottom: 1px solid var(--yfn-border-subtle); background: var(--yfn-surface-toolbar); }
</style>

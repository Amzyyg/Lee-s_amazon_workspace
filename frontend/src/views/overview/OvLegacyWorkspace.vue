<script setup lang="ts">
// Legacy Overview workspaces kept reachable beside the Operations Overview: the campaign advertising desk and the
// current FBA/domestic stock positions. One instance owns the old shared query (URL keys preset/from/to/today/cur/sites),
// the ad type and the three old reads; it is mounted on the first visit and kept afterwards (draft and presentation
// state survive switching). Reads are lazy and visibility-gated:
//   advertising: POST /api/ads/overview/query (+ GET /api/sales/options once) only while the ads desk is shown;
//   stock:       POST /api/overview/query only while the stock desk is shown (inventory ignores period/site scope).
// A hidden desk never starts a request; on return it reads only when its query key changed since its last read.
import { computed, reactive, ref, watch } from 'vue'
import { useRouter, type RouteLocationRaw } from 'vue-router'
import { fetchReconciliation } from '../../api/inventoryReconciliation'
import { adsScopeFor, fetchOverview, fetchOverviewAds } from '../../api/overview'
import { fetchSalesOptions } from '../../api/sales'
import AppliedScope from '../../components/layout/AppliedScope.vue'
import DataState from '../../components/state/DataState.vue'
import { useQueryState } from '../../composables/useQueryState'
import { useRequest } from '../../composables/useRequest'
import { t } from '../../i18n'
import type { AdTypeFilter } from '../../types/advertising'
import { formatCount } from '../../utils/format'
import { isResultStale, sameQuery } from '../../utils/stale'
import OvAdsPanel from './OvAdsPanel.vue'
import OvFilterBar from './OvFilterBar.vue'
import OvStockPanel from './OvStockPanel.vue'
import OvStockReconciliation, { type ReconTableFilter } from './OvStockReconciliation.vue'
import { overviewCodec } from './overviewCodec'
import {
  collectUnitOptions,
  DOMESTIC_BALANCES,
  FBA_BALANCES,
  formatShanghaiTime,
  parseUnitKey,
  reasonText,
  UNIT_KEY_ALL,
} from './overviewMetrics'

const props = defineProps<{ active: 'ads' | 'stock' | null }>()

const router = useRouter()
const qs = useQueryState(overviewCodec)
const options = useRequest(fetchSalesOptions)
const overview = useRequest(fetchOverview)
const ads = useRequest(fetchOverviewAds)
const domRecon = useRequest(fetchReconciliation)
const fbaRecon = useRequest(fetchReconciliation)
const adType = ref<AdTypeFilter>('all')
const userUnitKey = ref<string>('')

const domFilter = reactive<ReconTableFilter>({ gapsOnly: true, page: 1, pageSize: 25, sku: '', sourceAccount: '' })
const fbaFilter = reactive<ReconTableFilter>({ gapsOnly: true, page: 1, pageSize: 25, sku: '', sourceAccount: '', warehouseId: '' })

const domReconQuery = computed(() => ({
  kind: 'domestic' as const,
  groupBy: 'sku' as const,
  gapsOnly: domFilter.gapsOnly,
  page: domFilter.page,
  pageSize: domFilter.pageSize,
  ...(domFilter.sku ? { sku: domFilter.sku } : {}),
  ...(domFilter.sourceAccount ? { sourceAccount: domFilter.sourceAccount } : {}),
}))

const fbaReconQuery = computed(() => ({
  kind: 'fba' as const,
  groupBy: 'warehouse' as const,
  gapsOnly: fbaFilter.gapsOnly,
  page: fbaFilter.page,
  pageSize: fbaFilter.pageSize,
  ...(fbaFilter.warehouseId ? { warehouseId: fbaFilter.warehouseId } : {}),
  ...(fbaFilter.sku ? { sku: fbaFilter.sku } : {}),
  ...(fbaFilter.sourceAccount ? { sourceAccount: fbaFilter.sourceAccount } : {}),
}))

const applied = computed(() => qs.applied.value)
const invalidIssues = computed(() => overviewCodec.validate(applied.value).map((issue) => t(issue.messageKey)))

let adsKey: string | null = null
let stockKey: string | null = null
let domReconKey: string | null = null
let fbaReconKey: string | null = null

watch(
  [
    () => props.active,
    () => JSON.stringify(applied.value),
    adType,
    qs.revision,
    () => JSON.stringify(domReconQuery.value),
    () => JSON.stringify(fbaReconQuery.value),
  ],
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
      if (key !== stockKey) {
        stockKey = key
        if (invalid) overview.reset()
        else void overview.run(applied.value)
      }
      const nextDomKey = JSON.stringify(domReconQuery.value)
      if (nextDomKey !== domReconKey) {
        domReconKey = nextDomKey
        void domRecon.run(domReconQuery.value)
      }
      const nextFbaKey = JSON.stringify(fbaReconQuery.value)
      if (nextFbaKey !== fbaReconKey) {
        fbaReconKey = nextFbaKey
        void fbaRecon.run(fbaReconQuery.value)
      }
    }
  },
  { immediate: true },
)

function rerunStock(): void {
  if (invalidIssues.value.length === 0) void overview.run(applied.value)
  void domRecon.run(domReconQuery.value)
  void fbaRecon.run(fbaReconQuery.value)
}

function onChangeDomFilter(patch: Partial<ReconTableFilter>): void {
  Object.assign(domFilter, patch)
}

function onChangeFbaFilter(patch: Partial<ReconTableFilter>): void {
  Object.assign(fbaFilter, patch)
}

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

const unitOptions = computed(() =>
  collectUnitOptions(
    [...(item.value?.inventory.domestic.byUnit ?? []), ...(domRecon.data.value?.summary.byUnit ?? [])],
    [...(item.value?.inventory.fba.byUnit ?? []), ...(fbaRecon.data.value?.summary.byUnit ?? [])],
  ),
)

const effectiveUnitKey = computed(() => {
  if (userUnitKey.value === UNIT_KEY_ALL) return UNIT_KEY_ALL
  if (userUnitKey.value !== '' && unitOptions.value.some((opt) => opt.key === userUnitKey.value)) return userUnitKey.value
  return unitOptions.value[0]?.key ?? UNIT_KEY_ALL
})

const domReconUnit = computed(() => {
  const p = parseUnitKey(effectiveUnitKey.value)
  if (p.kind !== 'unit') return null
  return domRecon.data.value?.summary.byUnit.find((u) => u.unit === p.unit && u.unitState === 'single') ?? null
})

const fbaReconUnit = computed(() => {
  const p = parseUnitKey(effectiveUnitKey.value)
  if (p.kind !== 'unit') return null
  return fbaRecon.data.value?.summary.byUnit.find((u) => u.unit === p.unit && u.unitState === 'single') ?? null
})

const domStockAt = computed(() => item.value?.inventory.domestic.asOf ?? domRecon.data.value?.summary.stockAt ?? null)
const fbaStockAt = computed(() => item.value?.inventory.fba.asOf ?? fbaRecon.data.value?.summary.stockAt ?? null)
const domMissingUnitRows = computed(() => item.value?.inventory.domestic.byUnit.find((b) => b.unit === null)?.rows ?? null)

const domesticLinks = computed<ReadonlyArray<{ label: string; to: RouteLocationRaw }>>(() => {
  const has = router.hasRoute('domestic-inventory')
  return [
    { label: t('overview.stock.goDomesticSku'), to: has ? { name: 'domestic-inventory', params: { view: 'sku' } } : '/inventory/domestic/sku' },
    { label: t('overview.stock.goDomesticWh'), to: has ? { name: 'domestic-inventory', params: { view: 'warehouse' } } : '/inventory/domestic/warehouse' },
  ]
})

const fbaLinks = computed<ReadonlyArray<{ label: string; to: RouteLocationRaw }>>(() => {
  const list: Array<{ label: string; to: RouteLocationRaw }> = [
    { label: t('overview.stock.goFbaCurrent'), to: router.hasRoute('fba-inventory') ? { name: 'fba-inventory', params: { mode: 'current' } } : '/inventory/fba/current' },
  ]
  if (router.hasRoute('fba-transit')) list.push({ label: t('overview.stock.goFbaTransit'), to: { name: 'fba-transit' } })
  return list
})

const stockReloading = computed(
  () => overview.phase.value === 'loading' || domRecon.phase.value === 'loading' || fbaRecon.phase.value === 'loading',
)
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
      <div class="ov-position-head__actions">
        <div v-if="unitOptions.length > 0" class="ov-unit-bar">
          <span class="ov-field__l">{{ t('overview.stock.unitBarLabel') }}：</span>
          <div class="ov-unit-pills" role="group" :aria-label="t('overview.stock.unitBarLabel')">
            <button
              v-for="opt in unitOptions"
              :key="opt.key"
              type="button"
              class="ov-unit-pill"
              :class="{ 'is-missing': opt.unit === null }"
              :data-ov-unit="opt.key"
              :aria-pressed="effectiveUnitKey === opt.key"
              @click="userUnitKey = opt.key"
            >
              {{ opt.unit ?? t('overview.stock.unitMissing') }}
            </button>
            <button
              type="button"
              class="ov-unit-pill"
              :data-ov-unit="UNIT_KEY_ALL"
              :aria-pressed="effectiveUnitKey === UNIT_KEY_ALL"
              @click="userUnitKey = UNIT_KEY_ALL"
            >
              {{ t('overview.stock.unitAll') }}
            </button>
          </div>
        </div>
        <el-button size="small" :loading="stockReloading" :disabled="invalidIssues.length > 0" @click="rerunStock">{{ t('query.rerun') }}</el-button>
      </div>
    </header>

    <div class="ov-time-grid" role="region" aria-label="全局库存快照与单据观察范围">
      <div class="ov-time-card">
        <strong>全局当前快照范围</strong>
        <span class="ov-mono">不受期间与站点筛选限制</span>
        <small v-if="stockReason">{{ stockReason }}</small>
      </div>
      <div class="ov-time-card">
        <strong>国内库存与采购单据</strong>
        <span class="ov-mono">快照 {{ formatShanghaiTime(domStockAt) }} · 单据 {{ formatShanghaiTime(domRecon.data.value?.summary.evidenceAt) }}</span>
        <small>
          <template v-if="item?.inventory.domestic.unitVariants !== null && item?.inventory.domestic.unitVariants !== undefined">
            {{ formatCount(item.inventory.domestic.unitVariants) }} 种原单位
          </template>
          <template v-if="domMissingUnitRows !== null && domMissingUnitRows > 0"> · 缺单位 {{ formatCount(domMissingUnitRows) }} 行单列</template>
          <template v-else> · 按原单位分别汇总</template>
        </small>
      </div>
      <div class="ov-time-card">
        <strong>FBA 库存与活动货件</strong>
        <span class="ov-mono">快照 {{ formatShanghaiTime(fbaStockAt) }} · 货件 {{ formatShanghaiTime(fbaRecon.data.value?.summary.evidenceAt) }}</span>
        <small>
          <template v-if="item?.inventory.fba.unitVariants !== null && item?.inventory.fba.unitVariants !== undefined">
            {{ formatCount(item.inventory.fba.unitVariants) }} 种原单位 ·
          </template>
          对账限授权仓 21 / 22 / 37 / 38，库存与货件分列
        </small>
      </div>
      <div class="ov-time-card">
        <strong>单据核对覆盖口径</strong>
        <span>仅按已采集的单据核对，单据与库存的更新时间可能不同。</span>
        <small>缺单据、缺库存记录或数量未知时，保留空值。</small>
      </div>
    </div>

    <DataState :phase="overview.phase.value" :error="overview.error.value" :has-data="overview.data.value !== null" :is-empty="false"
      :invalid="invalidIssues" @retry="overview.retry">
      <template v-if="item">
        <details v-if="stockWarnings.length" class="ov-warns">
          <summary>{{ t('overview.warnings.summary', { count: stockWarnings.length }) }}</summary>
          <ul><li v-for="(warning, index) in stockWarnings" :key="index">{{ warning }}</li></ul>
        </details>
        <div class="ov-stockgrid">
          <OvStockPanel
            heading-id="ov-domestic-title"
            kind="domestic"
            :title="t('overview.stock.domestic.title')"
            :hint="t('overview.stock.domestic.hint')"
            :position="item.inventory.domestic"
            :balances="DOMESTIC_BALANCES"
            color-token="--ov-c-domestic"
            :selected-unit-key="effectiveUnitKey"
            :reconciliation-unit="domReconUnit"
            :inventory-links="domesticLinks"
            @update:selected-unit-key="userUnitKey = $event"
          />
          <OvStockPanel
            heading-id="ov-fba-title"
            kind="fba"
            :title="t('overview.stock.fba.title')"
            hint=""
            :position="item.inventory.fba"
            :balances="FBA_BALANCES"
            color-token="--ov-c-fba"
            :selected-unit-key="effectiveUnitKey"
            :reconciliation-unit="fbaReconUnit"
            :inventory-links="fbaLinks"
            @update:selected-unit-key="userUnitKey = $event"
          />
        </div>
      </template>
    </DataState>

    <OvStockReconciliation
      :dom-phase="domRecon.phase.value"
      :dom-data="domRecon.data.value"
      :dom-error="domRecon.error.value"
      :dom-filter="domFilter"
      :fba-phase="fbaRecon.phase.value"
      :fba-data="fbaRecon.data.value"
      :fba-error="fbaRecon.error.value"
      :fba-filter="fbaFilter"
      :selected-unit-key="effectiveUnitKey"
      @update:selected-unit-key="userUnitKey = $event"
      @change-dom-filter="onChangeDomFilter"
      @change-fba-filter="onChangeFbaFilter"
      @retry-dom="domRecon.retry"
      @retry-fba="fbaRecon.retry"
    />
  </section>
</template>

<style scoped>
.ov-legacy-query { display: flex; flex-direction: column; gap: 6px; padding: 8px 12px; border-bottom: 1px solid var(--yfn-border-subtle); background: var(--yfn-surface-toolbar); }
</style>

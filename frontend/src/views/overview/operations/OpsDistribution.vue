<script setup lang="ts">
// Unified full-width distribution card: switch between Site ranking, Category ranking, and Net Margin tier matrix.
// Rows preserve their returned identity; drill into /sales checks site/shop/category ID mapping and discloses scope.
import { computed, ref } from 'vue'
import { t } from '../../../i18n'
import type { OpsCategory, OpsDistributionMetrics, OpsOwner, OpsPeriodResponse, OpsShop } from '../../../types/operationsOverview'
import { categoryDisplayName } from '../../../utils/categoryLabel'
import OpsMatrixTable from './OpsMatrixTable.vue'
import {
  describeSalesDrill,
  exact,
  geometry,
  marginTier,
  money,
  negative,
  nextSort,
  opsLocalText,
  percent,
  units,
  type OpsDatePreset,
  type OpsDistTab,
  type OpsMarginTier,
  type OpsMatrixRow,
  type OpsPeriodStatus,
  type OpsRankingMetric,
  type OpsSalesDrillPlan,
  type OpsSortState,
} from './opsModel'

const props = defineProps<{
  status: OpsPeriodStatus
  data: OpsPeriodResponse | null
  errorText: string | null
  distTab: OpsDistTab
  preset: OpsDatePreset
  today: string
  activeCategory: OpsCategory
  activeShop: OpsShop
  siteSort: OpsSortState
  categorySort: OpsSortState
  owner: string
  owners: OpsOwner[]
}>()

const emit = defineEmits<{
  'update:distTab': [value: OpsDistTab]
  'update:siteSort': [value: OpsSortState]
  'update:categorySort': [value: OpsSortState]
  'update:owner': [value: string]
  drillSales: [payload: { kind: 'site' | 'category'; rowId: string }]
  retry: []
}>()

const isLoading = computed(() => props.status === 'loading' || props.status === 'idle')
const matrixTabLabel = computed(() => opsLocalText('利润率分布', 'Margin distribution'))
const pickedPrefix = computed(() => opsLocalText('已选：', 'Selected: '))
const clearPickText = computed(() => opsLocalText('取消选中', 'Clear'))
const allOwnersLabel = computed(() => opsLocalText('全部运营', 'All operators'))
const ownerSelectLabel = computed(() => opsLocalText('选择运营', 'Operator'))

const siteRows = computed<OpsMatrixRow[]>(() =>
  (props.data?.sites ?? []).map((row) => ({
    id: row.id,
    kind: 'site',
    tag: t(row.shop === '01' ? 'opov.shop.tag01' : 'opov.shop.tag12'),
    tagClass: 'is-shop',
    primary: row.siteName,
    rawPrimary: row.siteName,
    secondary: row.siteCode,
    metrics: row.metrics,
  })),
)
const categoryRows = computed<OpsMatrixRow[]>(() =>
  (props.data?.categories ?? []).map((row) => ({
    id: row.id,
    kind: 'category',
    tag: t(row.group === 'hose' ? 'opov.group.hose' : 'opov.group.tools'),
    tagClass: row.group === 'hose' ? 'is-hose' : 'is-tools',
    primary: categoryDisplayName(row.label),
    rawPrimary: row.label,
    secondary: null,
    metrics: row.metrics,
  })),
)

function buildPlans(kind: 'site' | 'category', rows: readonly OpsMatrixRow[], sort: OpsSortState): Record<string, OpsSalesDrillPlan> {
  const out: Record<string, OpsSalesDrillPlan> = {}
  const startDate = props.data?.filters.startDate ?? props.today
  const endDate = props.data?.filters.endDate ?? props.today
  const activeCategory = props.data?.filters.category ?? props.activeCategory
  const activeShop = props.data?.filters.shop ?? props.activeShop
  const allSites = props.data?.sites ?? []
  for (const row of rows) {
    out[row.id] = describeSalesDrill({
      preset: props.preset, startDate, endDate, today: props.today,
      activeCategory, activeShop, allSites, kind, rowId: row.id, sort, owner: props.owner,
    })
  }
  return out
}

const sitePlans = computed(() => buildPlans('site', siteRows.value, props.siteSort))
const categoryPlans = computed(() => buildPlans('category', categoryRows.value, props.categorySort))

const pickedSiteId = ref<string | null>(null)
const pickedCategoryId = ref<string | null>(null)
const toggleSitePick = (id: string): void => { pickedSiteId.value = pickedSiteId.value === id ? null : id }
const toggleCategoryPick = (id: string): void => { pickedCategoryId.value = pickedCategoryId.value === id ? null : id }
const clearActivePick = (): void => {
  if (props.distTab === 'sites') pickedSiteId.value = null
  else if (props.distTab === 'categories') pickedCategoryId.value = null
}

const activePickedKind = computed<'site' | 'category'>(() => (props.distTab === 'categories' ? 'category' : 'site'))
const activePickedRow = computed<OpsMatrixRow | null>(() => {
  if (props.distTab === 'sites') return siteRows.value.find((r) => r.id === pickedSiteId.value) ?? null
  if (props.distTab === 'categories') return categoryRows.value.find((r) => r.id === pickedCategoryId.value) ?? null
  return null
})
const activePickedPlan = computed<OpsSalesDrillPlan | null>(() => {
  const row = activePickedRow.value
  if (row === null) return null
  return (activePickedKind.value === 'site' ? sitePlans.value[row.id] : categoryPlans.value[row.id]) ?? null
})

const onSite = (metric: OpsRankingMetric): void => emit('update:siteSort', nextSort(props.siteSort, metric))
const onCategory = (metric: OpsRankingMetric): void => emit('update:categorySort', nextSort(props.categorySort, metric))

type HeatMode = 'sales' | 'units' | 'tacos'
interface HeatCell {
  key: string
  kind: 'site' | 'category'
  rowId: string
  tag: string
  code: string | null
  name: string
  rawName: string
  metrics: OpsDistributionMetrics
  tier: OpsMarginTier
  rateNum: number | null
}

const hmMode = ref<HeatMode>('sales')
const pickedCellKey = ref<string | null>(null)
const HM_LEGEND = [
  { cls: 'is-hi', text: '▲ ≥17%' },
  { cls: 'is-mid', text: '12~17%' },
  { cls: 'is-low', text: '▾ <12%' },
  { cls: 'is-neg', text: '⚠ <0%' },
] as const

const siteCells = computed<HeatCell[]>(() =>
  (props.data?.sites ?? []).map((row) => {
    const rawName = row.siteName || row.siteCode || row.id
    return {
      key: `site:${row.id}`,
      kind: 'site',
      rowId: row.id,
      tag: t(row.shop === '01' ? 'opov.shop.tag01' : 'opov.shop.tag12'),
      code: row.siteCode || null,
      name: rawName,
      rawName,
      metrics: row.metrics,
      tier: marginTier(row.metrics.netProfitRate),
      rateNum: geometry(row.metrics.netProfitRate),
    }
  }),
)

const categoryCells = computed<HeatCell[]>(() =>
  (props.data?.categories ?? []).map((row) => ({
    key: `cat:${row.id}`,
    kind: 'category',
    rowId: row.id,
    tag: t(row.group === 'hose' ? 'opov.group.hose' : 'opov.group.tools'),
    code: null,
    name: categoryDisplayName(row.label),
    rawName: row.label,
    metrics: row.metrics,
    tier: marginTier(row.metrics.netProfitRate),
    rateNum: geometry(row.metrics.netProfitRate),
  })),
)

const allCells = computed<HeatCell[]>(() => [...siteCells.value, ...categoryCells.value])
const selectedCell = computed<HeatCell | null>(() => {
  const list = allCells.value
  if (list.length === 0) return null
  if (pickedCellKey.value !== null) {
    const hit = list.find((c) => c.key === pickedCellKey.value)
    if (hit !== undefined) return hit
  }
  const ranked = [...list].sort((a, b) => {
    if (a.rateNum === null && b.rateNum === null) return 0
    if (a.rateNum === null) return 1
    if (b.rateNum === null) return -1
    return a.rateNum - b.rateNum
  })
  return ranked[0] ?? list[0] ?? null
})

const selectedCellPlan = computed<OpsSalesDrillPlan | null>(() => {
  const cell = selectedCell.value
  if (cell === null) return null
  return (cell.kind === 'site' ? sitePlans.value[cell.rowId] : categoryPlans.value[cell.rowId]) ?? null
})

const summaryTier = computed(() => marginTier(props.data?.summary.netProfitRate ?? null))

function cellPrimary(metrics: OpsDistributionMetrics): string {
  if (hmMode.value === 'units') return `${units(metrics.units)} ${t('opov.unit.pieces')}`
  if (hmMode.value === 'tacos') return `T ${percent(metrics.tacos)}`
  return money(metrics.sales)
}

function tierText(rateText: string | null, tier: OpsMarginTier): string {
  const formatted = percent(rateText)
  return tier.sign ? `${tier.sign} ${formatted}` : formatted
}
</script>

<template>
  <section class="ops-panel ops-dist-card" aria-labelledby="ops-dist-title">
    <div class="ops-panel__head">
      <div class="ops-panel__head-l">
        <h2 id="ops-dist-title" class="ops-panel__title"><span class="ops-panel__bar" aria-hidden="true" />{{ t('opov.dist.label') }}</h2>
        <div class="ops-seg" role="group" :aria-label="t('opov.dist.label')">
          <button type="button" class="ops-seg__btn" :class="{ 'is-on': distTab === 'sites' }" :aria-pressed="distTab === 'sites'"
            data-dist-tab="sites" @click="emit('update:distTab', 'sites')">{{ t('opov.dist.sites') }}</button>
          <button type="button" class="ops-seg__btn" :class="{ 'is-on': distTab === 'categories' }" :aria-pressed="distTab === 'categories'"
            data-dist-tab="categories" @click="emit('update:distTab', 'categories')">{{ t('opov.dist.categories') }}</button>
          <button type="button" class="ops-seg__btn" :class="{ 'is-on': distTab === 'matrix' }" :aria-pressed="distTab === 'matrix'"
            data-dist-tab="matrix" @click="emit('update:distTab', 'matrix')">{{ matrixTabLabel }}</button>
        </div>
        <el-select
          class="ops-dist-owner"
          size="small"
          filterable
          :model-value="owner"
          :aria-label="ownerSelectLabel"
          data-owner-select
          style="width: 112px"
          @update:model-value="(value: string) => emit('update:owner', value)"
        >
          <el-option :label="allOwnersLabel" value="" />
          <el-option v-for="item in owners" :key="item.name" :label="item.name" :value="item.name" />
        </el-select>
      </div>

      <div v-if="distTab === 'matrix'" class="ops-panel__head-l">
        <div class="ops-hm-legend" aria-hidden="true">
          <span v-for="item in HM_LEGEND" :key="item.cls" class="ops-hm-key" :class="item.cls">{{ item.text }}</span>
        </div>
        <div class="ops-seg" role="group" :aria-label="matrixTabLabel">
          <button type="button" class="ops-seg__btn" :class="{ 'is-on': hmMode === 'sales' }" :aria-pressed="hmMode === 'sales'" @click="hmMode = 'sales'">{{ t('opov.metric.sales') }}</button>
          <button type="button" class="ops-seg__btn" :class="{ 'is-on': hmMode === 'units' }" :aria-pressed="hmMode === 'units'" @click="hmMode = 'units'">{{ t('opov.metric.units') }}</button>
          <button type="button" class="ops-seg__btn" :class="{ 'is-on': hmMode === 'tacos' }" :aria-pressed="hmMode === 'tacos'" @click="hmMode = 'tacos'">TACOS</button>
        </div>
      </div>
      <span v-else class="ops-sub">CNY · {{ t('opov.unit.pieces') }}</span>
    </div>

    <div v-show="distTab === 'sites'" data-dist-pane="sites">
      <OpsMatrixTable embedded :title="t('opov.dist.sites')" :identity-header="t('opov.dist.siteIdentity')" :rows="siteRows"
        :summary="data?.summary ?? null" :sort="siteSort" :status="status" :error-text="errorText"
        :selected-id="pickedSiteId" :drill-plans="sitePlans"
        @sort="onSite" @select-row="toggleSitePick" @drill-sales="(rowId) => emit('drillSales', { kind: 'site', rowId })"
        @retry="emit('retry')" />
    </div>

    <div v-show="distTab === 'categories'" data-dist-pane="categories">
      <OpsMatrixTable embedded :title="t('opov.dist.categories')" :identity-header="t('opov.dist.categoryIdentity')" :rows="categoryRows"
        :summary="data?.summary ?? null" :sort="categorySort" :status="status" :error-text="errorText"
        :selected-id="pickedCategoryId" :drill-plans="categoryPlans"
        @sort="onCategory" @select-row="toggleCategoryPick" @drill-sales="(rowId) => emit('drillSales', { kind: 'category', rowId })"
        @retry="emit('retry')" />
    </div>

    <div v-if="distTab !== 'matrix' && activePickedRow && activePickedPlan" class="ops-row-banner">
      <div class="ops-row-banner__info">
        <span>
          {{ pickedPrefix }}<strong>{{ activePickedRow.tag }} · {{ activePickedRow.primary }}{{ activePickedRow.secondary ? ` (${activePickedRow.secondary})` : '' }}</strong>
          · {{ t('opov.metric.sales') }} <strong class="ops-mono">{{ money(activePickedRow.metrics.sales) }}</strong>
          · {{ t('opov.metric.netProfitRate') }} <strong class="ops-mono">{{ tierText(activePickedRow.metrics.netProfitRate, marginTier(activePickedRow.metrics.netProfitRate)) }}</strong>
        </span>
      </div>
      <div class="ops-row-banner__actions">
        <button type="button" class="ops-btn ops-btn--primary"
          :class="{ 'is-broader': activePickedPlan.supported && !activePickedPlan.exactRowScope }"
          :disabled="!activePickedPlan.supported" :title="activePickedPlan.disclosure"
          @click="emit('drillSales', { kind: activePickedKind, rowId: activePickedRow.id })">{{ activePickedPlan.buttonLabel }}</button>
        <RouterLink :to="{ name: 'adv-campaigns' }" class="ops-hud__btn">{{ t('nav.campaigns') }} ↗</RouterLink>
        <button type="button" class="ops-btn" @click="clearActivePick">{{ clearPickText }}</button>
      </div>
    </div>

    <div v-show="distTab === 'matrix'" data-dist-pane="matrix" class="ops-hm">
      <div v-if="status === 'invalid'" class="ops-frame"><span class="ops-badge ops-badge--warn">{{ t('opov.state.fixDate') }}</span></div>
      <div v-else-if="isLoading" class="ops-skel ops-skel--hm" :aria-label="t('opov.state.loading')">
        <div class="ops-skel__top"><span class="ops-skel__pill">{{ t('opov.state.loading') }}</span></div>
        <div class="ops-skel-grid"><div v-for="idx in 6" :key="idx" class="ops-skel-bar ops-skel-bar--cell" /></div>
      </div>
      <div v-else-if="status === 'error'" class="ops-frame">
        <span class="ops-badge ops-badge--danger" role="alert">{{ errorText }}</span>
        <button type="button" class="ops-btn" @click="emit('retry')">{{ t('opov.action.retry') }}</button>
      </div>
      <div v-else-if="!data || data.dataStatus === 'empty' || allCells.length === 0" class="ops-frame"><span class="ops-badge">{{ t('opov.state.empty') }}</span></div>
      <template v-else>
        <div v-if="selectedCell" class="ops-hud" :class="{ 'is-normal': !selectedCell.tier.bad }">
          <div class="ops-hud__main">
            <span class="ops-hud__badge ops-mono">{{ tierText(selectedCell.metrics.netProfitRate, selectedCell.tier) }}</span>
            <strong class="ops-hud__title" :title="selectedCell.rawName" :aria-label="selectedCell.rawName">{{ selectedCell.tag }} · {{ selectedCell.code ? `${selectedCell.code} ` : '' }}{{ selectedCell.name }}</strong>
            <span class="ops-hud__stats ops-mono">
              {{ t('opov.metric.sales') }} <strong>{{ money(selectedCell.metrics.sales) }}</strong> ·
              {{ t('opov.metric.netProfit') }} <strong :class="{ 'is-neg': negative(selectedCell.metrics.netProfit) }">{{ money(selectedCell.metrics.netProfit) }}</strong> ·
              TACOS <strong>{{ percent(selectedCell.metrics.tacos) }}</strong>
            </span>
          </div>
          <div class="ops-hud__actions">
            <button v-if="selectedCellPlan" type="button" class="ops-hud__btn ops-hud__btn--primary"
              :class="{ 'is-broader': selectedCellPlan.supported && !selectedCellPlan.exactRowScope }"
              :disabled="!selectedCellPlan.supported" :title="selectedCellPlan.disclosure"
              @click="emit('drillSales', { kind: selectedCell.kind, rowId: selectedCell.rowId })">{{ selectedCellPlan.buttonLabel }}</button>
            <RouterLink :to="{ name: 'adv-campaigns' }" class="ops-hud__btn">{{ t('nav.campaigns') }} ↗</RouterLink>
            <RouterLink :to="{ name: 'overview-anomalies' }" class="ops-hud__btn">{{ t('overview.ws.reviewAnomalies') }} ↗</RouterLink>
          </div>
        </div>

        <div class="ops-hm__body">
          <div v-if="siteCells.length" class="ops-hm__band">
            <div class="ops-hm__axis">{{ t('opov.dist.sites') }}</div>
            <div class="ops-hm__cells">
              <button v-for="cell in siteCells" :key="cell.key" type="button" class="ops-hm__cell"
                :title="cell.rawName" :aria-label="`${cell.tag} ${cell.rawName}`"
                :class="[`is-${cell.tier.tier}`, { 'is-selected': selectedCell?.key === cell.key }]" @click="pickedCellKey = cell.key">
                <span class="ops-hm__cell-top">
                  <span class="ops-hm__code ops-mono">{{ cell.code ?? cell.tag }}</span>
                  <strong class="ops-hm__name" :title="cell.rawName">{{ cell.name }}</strong>
                  <span class="ops-hm__share ops-mono">{{ percent(cell.metrics.salesShare) }}</span>
                </span>
                <span class="ops-hm__cell-val ops-mono" :title="exact(cell.metrics.sales)">{{ cellPrimary(cell.metrics) }}</span>
                <span class="ops-hm__cell-rate ops-mono" :class="`r-${cell.tier.tier}`">{{ t('opov.metric.netProfitRate') }} {{ tierText(cell.metrics.netProfitRate, cell.tier) }}</span>
              </button>
            </div>
          </div>

          <div v-if="categoryCells.length" class="ops-hm__band">
            <div class="ops-hm__axis">{{ t('opov.dist.categories') }}</div>
            <div class="ops-hm__cells">
              <button v-for="cell in categoryCells" :key="cell.key" type="button" class="ops-hm__cell"
                :title="cell.rawName" :aria-label="`${cell.tag} ${cell.rawName}`"
                :class="[`is-${cell.tier.tier}`, { 'is-selected': selectedCell?.key === cell.key }]" @click="pickedCellKey = cell.key">
                <span class="ops-hm__cell-top">
                  <span class="ops-hm__code">{{ cell.tag }}</span>
                  <strong class="ops-hm__name" :title="cell.rawName">{{ cell.name }}</strong>
                  <span class="ops-hm__share ops-mono">{{ percent(cell.metrics.salesShare) }}</span>
                </span>
                <span class="ops-hm__cell-val ops-mono" :title="exact(cell.metrics.sales)">{{ cellPrimary(cell.metrics) }}</span>
                <span class="ops-hm__cell-rate ops-mono" :class="`r-${cell.tier.tier}`">{{ t('opov.metric.netProfitRate') }} {{ tierText(cell.metrics.netProfitRate, cell.tier) }}</span>
              </button>
            </div>
          </div>

          <div class="ops-hm__foot ops-mono">
            <span>CNY</span>
            <span>{{ t('opov.metric.sales') }} <strong>{{ money(data.summary.sales) }}</strong></span>
            <span>{{ t('opov.metric.netProfit') }} <strong :class="{ 'is-neg': negative(data.summary.netProfit) }">{{ money(data.summary.netProfit) }}</strong> ({{ tierText(data.summary.netProfitRate, summaryTier) }})</span>
            <span>{{ t('opov.metric.units') }} <strong>{{ units(data.summary.units) }}</strong></span>
            <span>TACOS <strong>{{ percent(data.summary.tacos) }}</strong></span>
          </div>
        </div>
      </template>
    </div>
  </section>
</template>

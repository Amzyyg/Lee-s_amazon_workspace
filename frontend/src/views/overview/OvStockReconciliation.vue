<script setup lang="ts">
// Overview stock reconciliation section: consumes GET /api/inventory/reconciliation (domestic by SKU,
// FBA by authorized warehouse) without cross-unit math, cross-table addition or hardcoded examples,
// and drills down into the shared InventoryEvidenceDrawer or filtered real inventory routes.
import { computed, ref, watch } from 'vue'
import { useRouter, type RouteLocationRaw } from 'vue-router'
import type { ApiError } from '../../api/http'
import type { InventoryEvidenceKind } from '../../api/inventoryEvidence'
import type {
  ReconciliationGroup,
  ReconciliationKind,
  ReconciliationResponse,
  ReconciliationRow,
} from '../../api/inventoryReconciliation'
import type { RequestPhase } from '../../composables/useRequest'
import { formatCount } from '../../utils/format'
import InventoryEvidenceDrawer from '../inventory/InventoryEvidenceDrawer.vue'
import {
  formatReconQty,
  formatShanghaiTime,
  isPositiveQty,
  isZeroQty,
  reconGapLabel,
  unitKeyOf,
} from './overviewMetrics'

export interface ReconTableFilter {
  gapsOnly: boolean
  page: number
  pageSize: number
  sku: string
  sourceAccount: string
  warehouseId?: string
}

type DrawerFilter = 'all' | 'active' | 'pending' | 'verify' | 'excess' | 'closed' | 'missing'

interface DrawerState {
  row: ReconciliationRow
  evidenceKind: InventoryEvidenceKind
  groupBy: ReconciliationGroup
  initialFilter: DrawerFilter
}

const props = defineProps<{
  domPhase: RequestPhase
  domData: ReconciliationResponse | null
  domError: ApiError | null
  domFilter: ReconTableFilter
  fbaPhase: RequestPhase
  fbaData: ReconciliationResponse | null
  fbaError: ApiError | null
  fbaFilter: ReconTableFilter
  selectedUnitKey: string
}>()

const emit = defineEmits<{
  'update:selectedUnitKey': [value: string]
  changeDomFilter: [patch: Partial<ReconTableFilter>]
  changeFbaFilter: [patch: Partial<ReconTableFilter>]
  retryDom: []
  retryFba: []
}>()

const router = useRouter()
const PAGE_SIZE_OPTIONS = [10, 25, 50, 100] as const
const FBA_WAREHOUSES = ['21', '22', '37', '38'] as const

const activeKind = ref<ReconciliationKind>('domestic')
const skuDraft = ref('')
const accountDraft = ref('')
const drawer = ref<DrawerState | null>(null)

watch(
  activeKind,
  (kind) => {
    const f = kind === 'domestic' ? props.domFilter : props.fbaFilter
    skuDraft.value = f.sku
    accountDraft.value = f.sourceAccount
  },
  { immediate: true },
)

const activeFilter = computed(() => (activeKind.value === 'domestic' ? props.domFilter : props.fbaFilter))
const activePhase = computed(() => (activeKind.value === 'domestic' ? props.domPhase : props.fbaPhase))
const activeData = computed(() => (activeKind.value === 'domestic' ? props.domData : props.fbaData))
const activeError = computed(() => (activeKind.value === 'domestic' ? props.domError : props.fbaError))

const totalPages = computed(() => {
  const data = activeData.value
  if (!data || data.total <= 0) return 1
  return Math.max(1, Math.ceil(data.total / data.pageSize))
})

function domesticRoute(view: 'sku' | 'warehouse', sku?: string, warehouseId?: string | null): RouteLocationRaw {
  const query: Record<string, string> = {}
  if (sku && sku.trim() !== '') query['t.q'] = sku.trim()
  if (warehouseId && warehouseId.trim() !== '') query['t.wh'] = warehouseId.trim()
  if (router.hasRoute('domestic-inventory')) {
    return { name: 'domestic-inventory', params: { view }, query }
  }
  return { path: `/inventory/domestic/${view}`, query }
}

function fbaRoute(sku?: string, warehouseId?: string | null): RouteLocationRaw {
  const query: Record<string, string> = {}
  if (sku && sku.trim() !== '') query['c.q'] = sku.trim()
  if (warehouseId && warehouseId.trim() !== '') query['c.wh'] = warehouseId.trim()
  if (router.hasRoute('fba-inventory')) {
    return { name: 'fba-inventory', params: { mode: 'current' }, query }
  }
  return { path: '/inventory/fba/current', query }
}

function updateActiveFilter(patch: Partial<ReconTableFilter>): void {
  if (activeKind.value === 'domestic') emit('changeDomFilter', patch)
  else emit('changeFbaFilter', patch)
}

function applyTextFilter(): void {
  updateActiveFilter({ sku: skuDraft.value.trim(), sourceAccount: accountDraft.value.trim(), page: 1 })
}

function clearTextFilter(): void {
  skuDraft.value = ''
  accountDraft.value = ''
  updateActiveFilter({ sku: '', sourceAccount: '', ...(activeKind.value === 'fba' ? { warehouseId: '' } : {}), page: 1 })
}

function setGapsOnly(gapsOnly: boolean): void {
  if (activeFilter.value.gapsOnly === gapsOnly) return
  updateActiveFilter({ gapsOnly, page: 1 })
}

function onWarehouseChange(event: Event): void {
  const val = (event.target as HTMLSelectElement).value
  emit('changeFbaFilter', { warehouseId: val, page: 1 })
}

function onPageSizeChange(event: Event): void {
  const next = Number((event.target as HTMLSelectElement).value)
  if (!Number.isInteger(next) || next < 1 || next > 100) return
  updateActiveFilter({ pageSize: next, page: 1 })
}

function setPage(next: number): void {
  if (next < 1 || next > totalPages.value || next === activeFilter.value.page) return
  updateActiveFilter({ page: next })
}

function focusTable(kind: ReconciliationKind, gapsOnly = true): void {
  activeKind.value = kind
  if (kind === 'domestic') emit('changeDomFilter', { gapsOnly, page: 1 })
  else emit('changeFbaFilter', { gapsOnly, page: 1 })
}

function openDomesticDrawer(row: ReconciliationRow, evidenceKind: 'order' | 'plan' | 'delivery' = 'order'): void {
  drawer.value = { row, evidenceKind, groupBy: 'sku', initialFilter: 'all' }
}

function openFbaDrawer(row: ReconciliationRow, initialFilter: DrawerFilter = 'all'): void {
  drawer.value = { row, evidenceKind: 'shipment', groupBy: 'warehouse', initialFilter }
}

function isRowSelected(row: ReconciliationRow): boolean {
  const d = drawer.value
  if (!d) return false
  return d.row.sourceAccount === row.sourceAccount && d.row.warehouseId === row.warehouseId && d.row.sku === row.sku
}

function errorText(err: ApiError | null): string {
  if (!err) return '对账数据读取失败，请稍后重试。'
  if (err.status === 503 || err.kind === 'unavailable') return '对账数据暂不可用（上方库存表数值不受影响），可稍后重试。'
  return err.reason ? `对账读取失败：${err.reason}` : `对账读取失败（HTTP ${err.status ?? '异常'}）`
}

const PLAIN_GAP_LABELS: Readonly<Record<string, string>> = {
  missingWarehouse: '单据未注明仓库',
  missingStatus: '缺少单据状态',
  unstableLineId: '明细行号不固定',
  missingPlanQuantity: '缺少计划数量',
  unconvertedQuantityUnknown: '计划未下单数量未知',
  unresolved129Link: '仅有采购单号、缺订单明细',
  unknownStatus: '单据状态未明',
  ambiguousDelivery: '对应多张发货单',
  missingDelivery: '未找到对应发货单',
  conflictingDates: '发货与到仓日期矛盾',
  unknownStage: '运输进度未明',
}

function plainGapLabel(code: string): string {
  return PLAIN_GAP_LABELS[code] ?? reconGapLabel(code)
}
</script>

<template>
  <section class="ov-recon-wrap" aria-label="库存分段与单据对账">
    <div class="ov-recon-summaries">
      <!-- Domestic SKU Reconciliation Summary -->
      <article class="ov-recon-panel">
        <header class="ov-recon-head">
          <div class="ov-recon-head__left">
            <h3>国内采购单据分单位对账</h3>
          </div>
          <div class="ov-recon-head__right">
            <RouterLink :to="domesticRoute('sku')" class="ov-link">国内库存（按SKU） →</RouterLink>
            <RouterLink :to="domesticRoute('warehouse')" class="ov-link">按仓明细 →</RouterLink>
          </div>
        </header>

        <div v-if="domPhase === 'loading' && !domData" class="ov-recon-state" role="status">正在读取国内采购对账汇总…</div>
        <div v-else-if="domPhase === 'error'" class="ov-recon-state ov-recon-state--err" role="alert">
          <span>{{ errorText(domError) }}</span>
          <button type="button" class="ov-btn" @click="emit('retryDom')">重试</button>
        </div>
        <div v-else-if="domData" class="ov-recon-body">
          <div class="ov-recon-meta">
            <span>库存表时间：<strong class="ov-mono">{{ formatShanghaiTime(domData.summary.stockAt) }}</strong></span>
            <span>单据采集时间：<strong class="ov-mono">{{ formatShanghaiTime(domData.summary.evidenceAt) }}</strong></span>
            <span>账号与 SKU 组合：<strong class="ov-mono">{{ formatCount(domData.summary.stockKeys) }}</strong> 组（未查到单据 <strong class="ov-mono">{{ formatCount(domData.summary.unmatchedKeys) }}</strong> 组）</span>
            <button
              type="button"
              class="ov-tag-btn"
              :class="domData.summary.documentOnlyKeys > 0 ? 'ov-tag--warn' : 'ov-tag--muted'"
              title="切换至下方国内差额与缺项列表（包含所有差额项及有单据但库存表缺失的记录）"
              @click="focusTable('domestic', true)"
            >
              仅单据无库存：{{ formatCount(domData.summary.documentOnlyKeys) }} 组（{{ formatCount(domData.summary.documentOnlyRows) }} 行 · 跳至差额列表）
            </button>
            <span v-if="domData.summary.missingHeaderRows > 0" class="ov-tag ov-tag--warn">缺订单主表 {{ formatCount(domData.summary.missingHeaderRows) }} 行</span>
            <span v-if="domData.summary.unknownStatusRows > 0" class="ov-tag ov-tag--warn">状态未明 {{ formatCount(domData.summary.unknownStatusRows) }} 行</span>
            <span v-if="domData.summary.cancelledRows > 0" class="ov-tag ov-tag--muted">已取消/作废 {{ formatCount(domData.summary.cancelledRows) }} 行</span>
            <span v-if="domData.summary.unmappedRows > 0" class="ov-tag ov-tag--info">未注明仓库 {{ formatCount(domData.summary.unmappedRows) }} 行</span>
          </div>
          <div v-if="domData.summary.gaps.length > 0" class="ov-recon-gaps">
            <span class="ov-note">资料缺失说明：</span>
            <span v-for="g in domData.summary.gaps" :key="g" class="ov-tag ov-tag--unknown">{{ plainGapLabel(g) }}</span>
          </div>
          <div class="ov-recon-scroll">
            <table class="ov-register ov-recon-unit-tbl">
              <thead>
                <tr>
                  <th>国内原单位</th>
                  <th class="ov-col-num">账号与 SKU 组合（无单据）</th>
                  <th class="ov-col-num">ERP采购订单</th>
                  <th class="ov-col-num">已有单据未交</th>
                  <th class="ov-col-num">已交未入库 / 已入库</th>
                  <th class="ov-col-num">ERP多出差额</th>
                  <th class="ov-col-num">单据多出</th>
                </tr>
              </thead>
              <tbody>
                <tr v-if="domData.summary.byUnit.length === 0">
                  <td colspan="7" class="ov-empty-cell">当前国内库存快照暂无已发布记录</td>
                </tr>
                <tr
                  v-for="u in domData.summary.byUnit"
                  :key="`${u.unit ?? '__null__'}:${u.unitState}`"
                  class="ov-row-click"
                  :class="{ 'ov-balances__selected': selectedUnitKey === unitKeyOf(u.unit) }"
                  @click="emit('update:selectedUnitKey', unitKeyOf(u.unit))"
                >
                  <td>
                    <span v-if="u.unit !== null" class="ov-tag ov-tag--info">{{ u.unit }}</span>
                    <span v-else class="ov-tag ov-tag--unknown">缺单位</span>
                  </td>
                  <td class="ov-col-num">{{ formatCount(u.stockKeys) }}（{{ formatCount(u.unmatchedKeys) }}）</td>
                  <td class="ov-col-num">
                    <strong v-if="u.unit !== null && formatReconQty(u.erpQuantity) !== null">{{ formatReconQty(u.erpQuantity) }}</strong>
                    <span v-else class="ov-tag ov-tag--unknown">未知</span>
                  </td>
                  <td class="ov-col-num">
                    <span v-if="u.unit === null || u.observedQuantity === null" class="ov-tag ov-tag--unknown">未知</span>
                    <span v-else-if="isZeroQty(u.observedQuantity) && u.evidenceRows > 0" class="ov-tag ov-tag--zero">0（确认为 0）</span>
                    <span v-else>{{ formatReconQty(u.observedQuantity) }}</span>
                  </td>
                  <td class="ov-col-num">
                    <template v-if="u.unit !== null">{{ formatReconQty(u.deliveredNotReceivedQuantity) ?? '未知' }} / {{ formatReconQty(u.receivedQuantity) ?? '未知' }}</template>
                    <span v-else class="ov-tag ov-tag--unknown">缺单位不合计</span>
                  </td>
                  <td class="ov-col-num">
                    <strong v-if="u.unit !== null && formatReconQty(u.positiveGap) !== null" :class="{ 'ov-txt-danger': isPositiveQty(u.positiveGap) }">{{ formatReconQty(u.positiveGap) }}</strong>
                    <span v-else class="ov-tag ov-tag--unknown">未知</span>
                  </td>
                  <td class="ov-col-num">
                    <strong v-if="u.unit !== null && formatReconQty(u.excess) !== null" :class="{ 'ov-txt-purple': isPositiveQty(u.excess) }">{{ isPositiveQty(u.excess) ? `+${formatReconQty(u.excess)}` : formatReconQty(u.excess) }}</strong>
                    <span v-else class="ov-tag ov-tag--unknown">未知</span>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
          <p class="ov-recon-foot">各原单位严格分列，不换算、不显示跨单位合计；已入库为历史累计流量，不加回当前在库。</p>
        </div>
      </article>

      <!-- FBA Authorized Warehouse Reconciliation Summary -->
      <article class="ov-recon-panel">
        <header class="ov-recon-head">
          <div class="ov-recon-head__left">
            <h3>FBA 在途与货件分单位对账</h3>
            <span class="ov-tag ov-tag--info">仓库与 SKU 组合（仓 21/22/37/38） · 仅按已有单据核对</span>
          </div>
          <div class="ov-recon-head__right">
            <RouterLink :to="fbaRoute()" class="ov-link">FBA当前库存 →</RouterLink>
            <RouterLink v-if="router.hasRoute('fba-transit')" :to="{ name: 'fba-transit' }" class="ov-link">FBA在途时效 →</RouterLink>
          </div>
        </header>

        <div v-if="fbaPhase === 'loading' && !fbaData" class="ov-recon-state" role="status">正在读取 FBA 货件对账汇总…</div>
        <div v-else-if="fbaPhase === 'error'" class="ov-recon-state ov-recon-state--err" role="alert">
          <span>{{ errorText(fbaError) }}</span>
          <button type="button" class="ov-btn" @click="emit('retryFba')">重试</button>
        </div>
        <div v-else-if="fbaData" class="ov-recon-body">
          <div class="ov-recon-meta">
            <span>库存表时间：<strong class="ov-mono">{{ formatShanghaiTime(fbaData.summary.stockAt) }}</strong></span>
            <span>货件采集时间：<strong class="ov-mono">{{ formatShanghaiTime(fbaData.summary.evidenceAt) }}</strong></span>
            <span>仓库与 SKU 组合：<strong class="ov-mono">{{ formatCount(fbaData.summary.stockKeys) }}</strong> 组（未查到货件 <strong class="ov-mono">{{ formatCount(fbaData.summary.unmatchedKeys) }}</strong> 组）</span>
            <button
              type="button"
              class="ov-tag-btn"
              :class="fbaData.summary.documentOnlyKeys > 0 ? 'ov-tag--warn' : 'ov-tag--muted'"
              title="切换至下方 FBA 差额与缺项列表（包含所有差额项及有货件但库存表缺失的记录）"
              @click="focusTable('fba', true)"
            >
              仅货件无库存：{{ formatCount(fbaData.summary.documentOnlyKeys) }} 组（{{ formatCount(fbaData.summary.documentOnlyRows) }} 行 · 跳至差额列表）
            </button>
            <span v-if="fbaData.summary.incompleteRows > 0" class="ov-tag ov-tag--warn">资料不全 {{ formatCount(fbaData.summary.incompleteRows) }} 行</span>
            <span v-if="fbaData.summary.unknownStatusRows > 0" class="ov-tag ov-tag--warn">状态未明 {{ formatCount(fbaData.summary.unknownStatusRows) }} 行</span>
            <span v-if="fbaData.summary.unmappedRows > 0" class="ov-tag ov-tag--info">未注明仓库 {{ formatCount(fbaData.summary.unmappedRows) }} 行</span>
          </div>
          <div v-if="fbaData.summary.gaps.length > 0" class="ov-recon-gaps">
            <span class="ov-note">资料缺失说明：</span>
            <span v-for="g in fbaData.summary.gaps" :key="g" class="ov-tag ov-tag--unknown">{{ plainGapLabel(g) }}</span>
          </div>
          <div class="ov-recon-scroll">
            <table class="ov-register ov-recon-unit-tbl">
              <thead>
                <tr>
                  <th>FBA原单位</th>
                  <th class="ov-col-num">仓库与 SKU 组合（无货件）</th>
                  <th class="ov-col-num">ERP在途(已发+入库)</th>
                  <th class="ov-col-num">活动货件未收</th>
                  <th class="ov-col-num">待发 / 进度未明 / 超收</th>
                  <th class="ov-col-num">ERP多出差额</th>
                  <th class="ov-col-num">货件多出</th>
                </tr>
              </thead>
              <tbody>
                <tr v-if="fbaData.summary.byUnit.length === 0">
                  <td colspan="7" class="ov-empty-cell">当前 FBA 授权仓快照暂无已发布记录</td>
                </tr>
                <tr
                  v-for="u in fbaData.summary.byUnit"
                  :key="`${u.unit ?? '__null__'}:${u.unitState}`"
                  class="ov-row-click"
                  :class="{ 'ov-balances__selected': selectedUnitKey === unitKeyOf(u.unit) }"
                  @click="emit('update:selectedUnitKey', unitKeyOf(u.unit))"
                >
                  <td>
                    <span v-if="u.unit !== null" class="ov-tag ov-tag--info">{{ u.unit }}</span>
                    <span v-else class="ov-tag ov-tag--unknown">缺单位</span>
                  </td>
                  <td class="ov-col-num">{{ formatCount(u.stockKeys) }}（{{ formatCount(u.unmatchedKeys) }}）</td>
                  <td class="ov-col-num">
                    <strong v-if="u.unit !== null && formatReconQty(u.erpQuantity) !== null">{{ formatReconQty(u.erpQuantity) }}</strong>
                    <span v-else class="ov-tag ov-tag--unknown">未知</span>
                  </td>
                  <td class="ov-col-num">
                    <span v-if="u.unit === null || u.observedQuantity === null" class="ov-tag ov-tag--unknown">未知</span>
                    <span v-else-if="isZeroQty(u.observedQuantity) && u.evidenceRows > 0" class="ov-tag ov-tag--zero">0（确认为 0）</span>
                    <span v-else>{{ formatReconQty(u.observedQuantity) }}</span>
                  </td>
                  <td class="ov-col-num">
                    <template v-if="u.unit !== null">
                      {{ formatReconQty(u.pendingShipment) ?? '未知' }} / {{ formatReconQty(u.unknownStage) ?? '未知' }} /
                      <span :class="{ 'ov-txt-purple': isPositiveQty(u.overReceived) }">{{ isPositiveQty(u.overReceived) ? `+${formatReconQty(u.overReceived)}` : (formatReconQty(u.overReceived) ?? '未知') }}</span>
                    </template>
                    <span v-else class="ov-tag ov-tag--unknown">缺单位不合计</span>
                  </td>
                  <td class="ov-col-num">
                    <strong v-if="u.unit !== null && formatReconQty(u.positiveGap) !== null" :class="{ 'ov-txt-danger': isPositiveQty(u.positiveGap) }">{{ formatReconQty(u.positiveGap) }}</strong>
                    <span v-else class="ov-tag ov-tag--unknown">未知</span>
                  </td>
                  <td class="ov-col-num">
                    <strong v-if="u.unit !== null && formatReconQty(u.excess) !== null" :class="{ 'ov-txt-purple': isPositiveQty(u.excess) }">{{ isPositiveQty(u.excess) ? `+${formatReconQty(u.excess)}` : formatReconQty(u.excess) }}</strong>
                    <span v-else class="ov-tag ov-tag--unknown">未知</span>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
          <p class="ov-recon-foot">ERP 在途与活动货件未收为两套独立数据，覆盖范围与国内按 SKU 核对不同，绝不合并相加或逐行相减认定损失。</p>
        </div>
      </article>
    </div>

    <!-- Paged Gap & Document-Only Inspection Table + Shared Drawer Drilldown -->
    <article class="ov-recon-panel ov-recon-detail">
      <header class="ov-recon-head">
        <div class="ov-recon-head__left">
          <h3>差额与库存表缺项核对明细</h3>
          <div class="ov-display" role="tablist" aria-label="选择核对来源">
            <button
              type="button"
              role="tab"
              :aria-selected="activeKind === 'domestic'"
              :aria-pressed="activeKind === 'domestic'"
              data-recon-tab="domestic"
              @click="activeKind = 'domestic'"
            >
              国内采购对账（账号与 SKU 组合）<template v-if="domData"> · {{ formatCount(domData.total) }}</template>
            </button>
            <button
              type="button"
              role="tab"
              :aria-selected="activeKind === 'fba'"
              :aria-pressed="activeKind === 'fba'"
              data-recon-tab="fba"
              @click="activeKind = 'fba'"
            >
              FBA 货件对账（仓库与 SKU 组合）<template v-if="fbaData"> · {{ formatCount(fbaData.total) }}</template>
            </button>
          </div>
        </div>
        <span class="ov-note">点击任意行或蓝色数字查看原始单据明细</span>
      </header>

      <div class="ov-recon-toolbar">
        <div class="ov-recon-toolbar__group">
          <div class="ov-display" role="group" aria-label="核对行范围">
            <button type="button" :aria-pressed="activeFilter.gapsOnly" @click="setGapsOnly(true)">有差额或库存表无此项</button>
            <button type="button" :aria-pressed="!activeFilter.gapsOnly" @click="setGapsOnly(false)">全部记录</button>
          </div>
          <select
            v-if="activeKind === 'fba'"
            class="ov-ctl-select"
            aria-label="按 FBA 授权仓筛选"
            :value="fbaFilter.warehouseId ?? ''"
            @change="onWarehouseChange"
          >
            <option value="">全部授权仓（21/22/37/38）</option>
            <option v-for="wh in FBA_WAREHOUSES" :key="wh" :value="wh">授权仓 {{ wh }}</option>
          </select>
          <input
            v-model="skuDraft"
            type="search"
            class="ov-ctl-input"
            placeholder="精确筛选 SKU…"
            aria-label="精确筛选 SKU"
            @keydown.enter.prevent="applyTextFilter"
          />
          <input
            v-model="accountDraft"
            type="search"
            class="ov-ctl-input ov-ctl-input--sm"
            placeholder="来源账号…"
            aria-label="精确筛选来源账号"
            @keydown.enter.prevent="applyTextFilter"
          />
          <button type="button" class="ov-btn" @click="applyTextFilter">筛选</button>
          <button
            v-if="activeFilter.sku || activeFilter.sourceAccount || (activeKind === 'fba' && fbaFilter.warehouseId)"
            type="button"
            class="ov-btn"
            @click="clearTextFilter"
          >
            清空
          </button>
        </div>
        <div class="ov-recon-toolbar__group">
          <button
            type="button"
            class="ov-btn"
            :disabled="activePhase === 'loading'"
            @click="activeKind === 'domestic' ? emit('retryDom') : emit('retryFba')"
          >
            {{ activePhase === 'loading' ? '读取中…' : '刷新明细' }}
          </button>
        </div>
      </div>

      <div v-if="activePhase === 'loading' && !activeData" class="ov-recon-state" role="status">正在按页加载对账明细…</div>
      <div v-else-if="activePhase === 'error'" class="ov-recon-state ov-recon-state--err" role="alert">
        <span>{{ errorText(activeError) }}</span>
        <button type="button" class="ov-btn" @click="activeKind === 'domestic' ? emit('retryDom') : emit('retryFba')">重试</button>
      </div>
      <template v-else-if="activeData">
        <div class="ov-recon-scroll">
          <table v-if="activeKind === 'domestic'" class="ov-register ov-recon-rows-tbl">
            <thead>
              <tr>
                <th>账号与 SKU 组合</th>
                <th>原单位</th>
                <th class="ov-col-num">ERP采购订单</th>
                <th class="ov-col-num">已有单据未交</th>
                <th class="ov-col-num">单据订购 / 已交</th>
                <th class="ov-col-num">已交未入库 / 已入库</th>
                <th class="ov-col-num">ERP多出差额</th>
                <th class="ov-col-num">单据多出</th>
                <th>缺失说明与操作</th>
              </tr>
            </thead>
            <tbody>
              <tr v-if="activeData.rows.length === 0">
                <td colspan="9" class="ov-empty-cell">当前筛选条件下没有数量差额或库存表缺失的记录</td>
              </tr>
              <tr
                v-for="row in activeData.rows"
                :key="`dom:${row.sourceAccount}:${row.sku}`"
                class="ov-row-click"
                :class="{ 'ov-balances__selected': isRowSelected(row) }"
                @click="openDomesticDrawer(row, 'order')"
              >
                <td>
                  <div class="ov-cell-main">
                    <strong class="ov-mono">{{ row.sku }}</strong>
                    <span v-if="row.stockMissing" class="ov-tag ov-tag--warn">有单据、库存表无此项</span>
                    <span v-else-if="row.evidenceRows === 0" class="ov-tag ov-tag--unknown">未查到采购单据</span>
                  </div>
                  <div class="ov-cell-sub">
                    <span>合并各仓（{{ row.evidenceRows }} 行单据）</span>
                    <span v-if="row.missingHeaderRows > 0" class="ov-tag ov-tag--warn">缺订单主表 {{ row.missingHeaderRows }}</span>
                    <span v-if="row.unknownStatusRows > 0" class="ov-tag ov-tag--warn">状态未明 {{ row.unknownStatusRows }}</span>
                    <span v-if="row.cancelledRows > 0" class="ov-tag ov-tag--muted">已取消 {{ row.cancelledRows }}</span>
                  </div>
                </td>
                <td>
                  <span v-if="row.unit !== null" class="ov-tag ov-tag--info">{{ row.unit }}</span>
                  <span v-else class="ov-tag ov-tag--unknown">缺单位</span>
                </td>
                <td class="ov-col-num">
                  <span v-if="row.stockMissing" class="ov-tag ov-tag--warn">库存表无此项</span>
                  <span v-else-if="formatReconQty(row.erpQuantity) === null" class="ov-tag ov-tag--unknown">未知</span>
                  <button v-else type="button" class="ov-cell-btn" @click.stop="openDomesticDrawer(row, 'order')">{{ formatReconQty(row.erpQuantity) }}</button>
                </td>
                <td class="ov-col-num">
                  <span v-if="row.observedQuantity === null" class="ov-tag ov-tag--unknown">未知（无单据）</span>
                  <button v-else-if="isZeroQty(row.observedQuantity) && row.evidenceRows > 0" type="button" class="ov-cell-btn" @click.stop="openDomesticDrawer(row, 'order')">
                    <span class="ov-tag ov-tag--zero">0（确认为 0）</span>
                  </button>
                  <button v-else type="button" class="ov-cell-btn" @click.stop="openDomesticDrawer(row, 'order')">{{ formatReconQty(row.observedQuantity) }}</button>
                </td>
                <td class="ov-col-num">
                  <button type="button" class="ov-cell-btn" @click.stop="openDomesticDrawer(row, 'order')">
                    {{ formatReconQty(row.orderedQuantity) ?? '未知' }} / {{ formatReconQty(row.deliveredQuantity) ?? '未知' }}
                  </button>
                </td>
                <td class="ov-col-num">
                  <button type="button" class="ov-cell-btn" :class="{ 'ov-txt-danger': isPositiveQty(row.deliveredNotReceivedQuantity) }" @click.stop="openDomesticDrawer(row, 'delivery')">
                    {{ formatReconQty(row.deliveredNotReceivedQuantity) ?? '未知' }} / {{ formatReconQty(row.receivedQuantity) ?? '未知' }}
                  </button>
                </td>
                <td class="ov-col-num">
                  <strong v-if="formatReconQty(row.positiveGap) !== null" :class="{ 'ov-txt-danger': isPositiveQty(row.positiveGap) }">{{ formatReconQty(row.positiveGap) }}</strong>
                  <span v-else class="ov-tag ov-tag--unknown">未知</span>
                </td>
                <td class="ov-col-num">
                  <strong v-if="formatReconQty(row.excess) !== null" :class="{ 'ov-txt-purple': isPositiveQty(row.excess) }">{{ isPositiveQty(row.excess) ? `+${formatReconQty(row.excess)}` : formatReconQty(row.excess) }}</strong>
                  <span v-else class="ov-tag ov-tag--unknown">未知</span>
                </td>
                <td @click.stop>
                  <div class="ov-cell-actions">
                    <span v-for="g in row.gaps.slice(0, 2)" :key="g" class="ov-tag ov-tag--unknown">{{ plainGapLabel(g) }}</span>
                    <button type="button" class="ov-btn ov-btn--xs" @click="openDomesticDrawer(row, 'order')">查看单据</button>
                    <RouterLink :to="domesticRoute('sku', row.sku)" class="ov-link">去库存页 ↗</RouterLink>
                  </div>
                </td>
              </tr>
            </tbody>
          </table>

          <table v-else class="ov-register ov-recon-rows-tbl">
            <thead>
              <tr>
                <th>仓库与 SKU 组合</th>
                <th>原单位</th>
                <th class="ov-col-num">ERP在途</th>
                <th class="ov-col-num">活动货件未收</th>
                <th class="ov-col-num">待发(不计未收)</th>
                <th class="ov-col-num">已发未到 / 到仓待收</th>
                <th class="ov-col-num">进度未明 / 超收</th>
                <th class="ov-col-num">ERP多出 / 货件多出</th>
                <th>缺失说明与操作</th>
              </tr>
            </thead>
            <tbody>
              <tr v-if="activeData.rows.length === 0">
                <td colspan="9" class="ov-empty-cell">当前筛选条件下没有数量差额或库存表缺失的记录</td>
              </tr>
              <tr
                v-for="row in activeData.rows"
                :key="`fba:${row.sourceAccount}:${row.warehouseId ?? ''}:${row.sku}`"
                class="ov-row-click"
                :class="{ 'ov-balances__selected': isRowSelected(row) }"
                @click="openFbaDrawer(row, 'all')"
              >
                <td>
                  <div class="ov-cell-main">
                    <strong class="ov-mono">{{ row.sku }}</strong>
                    <span class="ov-tag ov-tag--info">仓 {{ row.warehouseId ?? '未注明仓库' }}</span>
                    <span v-if="row.stockMissing" class="ov-tag ov-tag--warn">有货件、库存表无此项</span>
                    <span v-else-if="row.evidenceRows === 0" class="ov-tag ov-tag--unknown">未查到货件</span>
                  </div>
                  <div class="ov-cell-sub">
                    <span>{{ row.evidenceRows }} 行货件</span>
                    <span v-if="row.incompleteRows > 0" class="ov-tag ov-tag--warn">资料不全 {{ row.incompleteRows }}</span>
                    <span v-if="row.unknownStatusRows > 0" class="ov-tag ov-tag--warn">状态未明 {{ row.unknownStatusRows }}</span>
                  </div>
                </td>
                <td>
                  <span v-if="row.unit !== null" class="ov-tag ov-tag--info">{{ row.unit }}</span>
                  <span v-else class="ov-tag ov-tag--unknown">缺单位</span>
                </td>
                <td class="ov-col-num">
                  <span v-if="row.stockMissing" class="ov-tag ov-tag--warn">库存表无此项</span>
                  <span v-else-if="formatReconQty(row.erpQuantity) === null" class="ov-tag ov-tag--unknown">未知</span>
                  <button v-else type="button" class="ov-cell-btn" @click.stop="openFbaDrawer(row, 'all')">{{ formatReconQty(row.erpQuantity) }}</button>
                </td>
                <td class="ov-col-num">
                  <span v-if="row.observedQuantity === null" class="ov-tag ov-tag--unknown">未知（无货件）</span>
                  <button v-else-if="isZeroQty(row.observedQuantity) && row.evidenceRows > 0" type="button" class="ov-cell-btn" @click.stop="openFbaDrawer(row, 'active')">
                    <span class="ov-tag ov-tag--zero">0（确认为 0）</span>
                  </button>
                  <button v-else type="button" class="ov-cell-btn" @click.stop="openFbaDrawer(row, 'active')">{{ formatReconQty(row.observedQuantity) }}</button>
                </td>
                <td class="ov-col-num">
                  <button type="button" class="ov-cell-btn" @click.stop="openFbaDrawer(row, 'pending')">{{ formatReconQty(row.pendingShipment) ?? '未知' }}</button>
                </td>
                <td class="ov-col-num">
                  <button type="button" class="ov-cell-btn" @click.stop="openFbaDrawer(row, 'active')">
                    {{ formatReconQty(row.shippedNotArrived) ?? '未知' }} / {{ formatReconQty(row.arrivedNotReceived) ?? '未知' }}
                  </button>
                </td>
                <td class="ov-col-num">
                  <button type="button" class="ov-cell-btn" :class="{ 'ov-txt-danger': isPositiveQty(row.unknownStage) }" @click.stop="openFbaDrawer(row, 'verify')">
                    {{ formatReconQty(row.unknownStage) ?? '未知' }}
                  </button>
                  /
                  <button type="button" class="ov-cell-btn" :class="{ 'ov-txt-purple': isPositiveQty(row.overReceived) }" @click.stop="openFbaDrawer(row, 'excess')">
                    {{ isPositiveQty(row.overReceived) ? `+${formatReconQty(row.overReceived)}` : (formatReconQty(row.overReceived) ?? '未知') }}
                  </button>
                  <div v-if="isPositiveQty(row.closedShortage) || isPositiveQty(row.closedOverReceived)" class="ov-cell-sub">
                    <button type="button" class="ov-cell-btn" @click.stop="openFbaDrawer(row, 'closed')">
                      已关闭短收 {{ formatReconQty(row.closedShortage) ?? '0' }} / 超收 {{ formatReconQty(row.closedOverReceived) ?? '0' }}
                    </button>
                  </div>
                </td>
                <td class="ov-col-num">
                  <strong v-if="formatReconQty(row.positiveGap) !== null" :class="{ 'ov-txt-danger': isPositiveQty(row.positiveGap) }">{{ formatReconQty(row.positiveGap) }}</strong>
                  <span v-else class="ov-tag ov-tag--unknown">未知</span>
                  /
                  <strong v-if="formatReconQty(row.excess) !== null" :class="{ 'ov-txt-purple': isPositiveQty(row.excess) }">{{ isPositiveQty(row.excess) ? `+${formatReconQty(row.excess)}` : formatReconQty(row.excess) }}</strong>
                  <span v-else class="ov-tag ov-tag--unknown">未知</span>
                </td>
                <td @click.stop>
                  <div class="ov-cell-actions">
                    <span v-for="g in row.gaps.slice(0, 2)" :key="g" class="ov-tag ov-tag--unknown">{{ plainGapLabel(g) }}</span>
                    <button type="button" class="ov-btn ov-btn--xs" @click="openFbaDrawer(row, 'all')">查看货件</button>
                    <RouterLink :to="fbaRoute(row.sku, row.warehouseId)" class="ov-link">去库存页 ↗</RouterLink>
                  </div>
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        <div class="ov-recon-pager">
          <span class="ov-note">共 <strong class="ov-mono">{{ formatCount(activeData.total) }}</strong> 条记录 · 第 <strong class="ov-mono">{{ activeData.page }}</strong> / <strong class="ov-mono">{{ totalPages }}</strong> 页</span>
          <div class="ov-recon-pager__ctls">
            <select class="ov-ctl-select" aria-label="每页条数" :value="activeFilter.pageSize" @change="onPageSizeChange">
              <option v-for="sz in PAGE_SIZE_OPTIONS" :key="sz" :value="sz">{{ sz }} 条/页</option>
            </select>
            <button type="button" class="ov-btn" :disabled="activePhase === 'loading' || activeFilter.page <= 1" @click="setPage(activeFilter.page - 1)">上一页</button>
            <button type="button" class="ov-btn" :disabled="activePhase === 'loading' || activeFilter.page >= totalPages" @click="setPage(activeFilter.page + 1)">下一页</button>
          </div>
        </div>
      </template>

      <div class="ov-legend-grid">
        <div class="ov-legend-item">
          <span class="ov-tag ov-tag--zero">0（确认为 0）</span>
          <div><strong>确认为 0</strong><p>仅用于已有采购单据或货件明细直接证实为 0 的项目（如已交货数等于已入库数时，未交与已交未入库为 0）。</p></div>
        </div>
        <div class="ov-legend-item">
          <span class="ov-tag ov-tag--unknown">未知（缺资料）</span>
          <div><strong>未知（缺资料）</strong><p>缺少对应单据、缺订单主表、缺单位、计划未下单数量或缺少明细数量时显示为未知，绝不用 0 冒充。</p></div>
        </div>
        <div class="ov-legend-item">
          <span class="ov-tag ov-tag--warn">库存表无此项</span>
          <div><strong>有单据但库存表无此项</strong><p>已有采购单据或货件记录，但当前库存表里没有这一项；单独列出，不按库存为 0 处理。</p></div>
        </div>
      </div>
    </article>

    <InventoryEvidenceDrawer
      v-if="drawer"
      :source-account="drawer.row.sourceAccount"
      :warehouse-id="drawer.row.warehouseId"
      :sku="drawer.row.sku"
      :kind="drawer.evidenceKind"
      :original-quantity="drawer.row.stockMissing ? null : drawer.row.erpQuantity"
      :group-by="drawer.groupBy"
      :unit="drawer.row.unit"
      :reconciliation="drawer.row"
      :initial-filter="drawer.initialFilter"
      @close="drawer = null"
    />
  </section>
</template>

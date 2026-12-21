<script setup lang="ts">
// Current FBA stock: one row per product and warehouse at the latest published snapshot.
// Rows are never summed across snapshots or sources, and region (EU/UK) is never a ledger country.
import { computed, ref, shallowRef, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ElTreeSelect as epTreeSelect } from 'element-plus/es/components/tree-select/index'
import { fetchFbaRows, parseCurrentRow } from '../../api/inventory'
import { isValidReconciliationKey, type ReconciliationKey, type ReconciliationRow } from '../../api/inventoryReconciliation'
import { registerLocalElementPlus } from '../../plugins/elementPlus'
import OptionSelect from '../../components/form/OptionSelect.vue'
import DataState from '../../components/state/DataState.vue'
import StateNotice from '../../components/state/StateNotice.vue'
import TablePager from '../../components/table/TablePager.vue'
import { vTableViewport } from '../../components/table/tableViewport'
import { useBreakpoint } from '../../composables/useBreakpoint'
import { useQueryState } from '../../composables/useQueryState'
import { useRequest } from '../../composables/useRequest'
import { t, type MessageKey } from '../../i18n'
import type { OptionSet } from '../../types/common'
import type { FbaCategoryOption, FbaCurrentOptions, FbaCurrentRow, FbaListResponse } from '../../types/inventory'
import { formatDecimal } from '../../utils/format'
import { isResultStale } from '../../utils/stale'
import { categoryDisplayName } from '../../utils/categoryLabel'
import './fba.css'
import './fbaWorkspace.css'
import FbaField from './FbaField.vue'
import FbaScopeDesk from './FbaScopeDesk.vue'
import FbaPublicationHeader from './FbaPublicationHeader.vue'
import FbaColumnFocus from './FbaColumnFocus.vue'
import FbaSheetColumn from './FbaSheetColumn.vue'
import {
  currentBody,
  currentChips,
  currentCodec,
  FBA_STOCK_PRESENCE,
  rowKeyOf,
  scopeKey,
  nextSort,
} from './fbaCodec'
import { defaultGroupKeys, FBA_COLUMNS, FBA_GROUPS, groupOfColumn, isTextualColumn, sortFieldOf, type FbaColumnDef } from './fbaColumns'
import InventoryEvidenceDrawer from './InventoryEvidenceDrawer.vue'
import StockRowInspector from './StockRowInspector.vue'
import { useInventoryReconciliation } from './useInventoryReconciliation'
import 'element-plus/theme-chalk/el-text.css'
import 'element-plus/theme-chalk/el-tree.css'
import 'element-plus/theme-chalk/el-tree-select.css'

registerLocalElementPlus(epTreeSelect)

const props = defineProps<{ options: FbaCurrentOptions }>()

const route = useRoute()
const router = useRouter()
const bp = useBreakpoint()
const fixed = computed(() => bp.atLeast('md'))

const qs = useQueryState(currentCodec(props.options.paging.defaultSize, props.options.modes.current.sortableFields))
const applied = computed(() => qs.applied.value)
const rows = useRequest(fetchFbaRows('current', parseCurrentRow))

/**
 * The table only ever shows one response. A response for the same non-pagination scope but a different
 * publication is held back: pages of two publications are never mixed, and only an explicit reload from
 * page 1 accepts the new version.
 */
const displayed = shallowRef<FbaListResponse<FbaCurrentRow> | null>(null)
const displayedScope = ref('')
const displayedVersion = ref('')
const versionConflict = ref(false)
let acceptNext = false

watch(rows.data, (next) => {
  const params = rows.dataParams.value
  if (next === null || params === null) return
  const scope = scopeKey(params.body)
  const sameScope = scope === displayedScope.value
  if (acceptNext || !sameScope || next.dataVersion === displayedVersion.value) {
    displayed.value = next
    displayedScope.value = scope
    displayedVersion.value = next.dataVersion
    versionConflict.value = false
    acceptNext = false
    return
  }
  versionConflict.value = true
})

watch(
  [() => JSON.stringify(applied.value), qs.revision],
  () => {
    void rows.run({ body: currentBody(applied.value) })
  },
  { immediate: true },
)

const modeOptions = computed(() => props.options.modes.current)
const publication = computed(() => rows.phase.value === 'success' ? displayed.value : null)

const CURRENT_GRP_LABELS: Partial<Record<string, MessageKey>> = {
  stock: 'fbw.grp.stock',
  stockDetail: 'fbw.grp.stockDetail',
  erp: 'fbw.grp.erp',
  shipment: 'fbw.grp.shipment',
}

const CURRENT_COL_LABELS: Partial<Record<string, MessageKey>> = {
  unit: 'fbw.col.unit',
  onHand: 'fbw.col.onHand',
  available: 'fbw.col.available',
  goodAvailable: 'fbw.col.goodAvailable',
  fcProcessing: 'fbw.col.fcProcessing',
  fcTransfer: 'fbw.col.fcTransfer',
  unsellable: 'fbw.col.unsellable',
  reserved: 'fbw.col.reserved',
  customerOrders: 'fbw.col.customerOrders',
  erpAwaitingOut: 'fbw.col.erpAwaitingOut',
  erpAwaitingShipment: 'fbw.col.erpAwaitingShipment',
  erpInboundShipped: 'fbw.col.erpInboundShipped',
  erpInboundReceiving: 'fbw.col.erpInboundReceiving',
  inbound: 'fbw.col.inbound',
  pendingShipment: 'fbw.col.pendingShipment',
  shippedNotArrived: 'fbw.col.shippedNotArrived',
  arrivedNotReceived: 'fbw.col.arrivedNotReceived',
  unknownStage: 'fbw.col.unknownStage',
  discrepancy: 'fbw.col.discrepancy',
}

const selectedGroups = ref<string[]>(defaultGroupKeys('current'))
const serverColumns = computed<ReadonlySet<string>>(() => new Set(displayed.value?.columns ?? []))
const availableColumns = computed<FbaColumnDef[]>(() =>
  FBA_COLUMNS.current
    .filter((column) => Boolean(column.alwaysPresent) || serverColumns.value.has(column.key))
    .map((column) => ({ ...column, labelKey: CURRENT_COL_LABELS[column.key] ?? column.labelKey })),
)
const groups = computed(() => FBA_GROUPS.current
  .filter(({ key }) => availableColumns.value.some((column) => groupOfColumn('current', column) === key))
  .map((group) => ({ ...group, labelKey: CURRENT_GRP_LABELS[group.key] ?? group.labelKey })))
// Put the active measures next to the position they describe. All exact ID columns remain in the sheet.
const visibleColumns = computed(() => {
  const fields = availableColumns.value
  const lead = ['image', 'productName', 'sku', 'unit', 'region', 'warehouse']
  const leadSet = new Set(lead)
  return [
    ...lead.map((key) => fields.find((column) => column.key === key)).filter((column): column is FbaColumnDef => column !== undefined),
    ...fields.filter((column) => selectedGroups.value.includes(groupOfColumn('current', column))),
    ...fields.filter((column) => groupOfColumn('current', column) === 'identity' && !leadSet.has(column.key)),
  ]
})

const chips = computed(() => currentChips(applied.value, props.options))
const provisionalChips = computed(() => displayed.value === null || displayedScope.value !== scopeKey(currentBody(applied.value)))
const stale = computed(() => qs.isDirty.value || isResultStale(rows.phase.value, rows.dataParams.value, { body: currentBody(applied.value) }))

function reason(set: OptionSet | undefined): string | null {
  return set?.state === 'unavailable' ? (set.unavailableReason ?? t('options.unavailable')) : null
}

/** Cost values carry no currency in this source, so the page states the limitation instead of showing numbers. */
const costsNote = computed<string | null>(() => {
  const capability = modeOptions.value.capabilities.find((entry) => entry.key === 'costs')
  return capability && !capability.available ? (capability.unavailableReason ?? t('fba.costs.notShown')) : null
})

/** The mode note and the source limitations are static, so they live in the "scope & source" popover. */
const notes = computed<string[]>(() => [t('fba.note.current'), costsNote.value].filter((entry): entry is string => entry !== null))

const categorySet = computed(() => modeOptions.value.categories)
const categoryReason = computed<string | null>(() => {
  const capability = modeOptions.value.capabilities.find((entry) => entry.key === 'category')
  if (capability && !capability.available) return capability.unavailableReason ?? t('fba.category.unavailable')
  if (categorySet.value?.state !== 'available') return categorySet.value?.unavailableReason ?? t('fba.category.unavailable')
  return null
})

interface CategoryNode {
  value: string
  label: string
  rawLabel: string
  children: CategoryNode[]
}

/** Display strips numeric code prefixes via categoryDisplayName; raw `code-name` stays in title/aria-label. */
function categoryLabel(option: FbaCategoryOption): string {
  const name = categoryDisplayName(option.label)
  if (!option.state || option.state === 'Active') return name
  const state = option.state.toLowerCase() === 'inactive' ? t('fba.category.inactive') : option.state
  return `${name} · ${state}`
}

const categoryTree = computed<CategoryNode[]>(() => {
  const options = categorySet.value?.options ?? []
  const nodes = new Map<string, CategoryNode>()
  for (const option of options) nodes.set(option.id, { value: option.id, label: categoryLabel(option), rawLabel: option.label, children: [] })
  const roots: CategoryNode[] = []
  for (const option of options) {
    const node = nodes.get(option.id)
    if (!node) continue
    const parent = option.parentCode ? nodes.get(option.parentCode) : undefined
    if (parent) parent.children.push(node)
    else roots.push(node)
  }
  return roots
})

function onCategory(value: unknown): void {
  qs.draft.value.categoryIds = Array.isArray(value) ? value.map(String) : []
}

function setPresence(value: string | number | boolean): void {
  qs.draft.value.stockPresence = String(value) as typeof qs.draft.value.stockPresence
}

const allowedSort = computed<ReadonlySet<string>>(() => new Set(modeOptions.value.sortableFields))

/** A header sorts only when the server declares the field as sortable for this mode. */
function sortFieldFor(column: FbaColumnDef): string | null {
  const field = sortFieldOf(column)
  return field !== null && allowedSort.value.has(field) ? field : null
}

function sortArrow(column: FbaColumnDef): string {
  const field = sortFieldFor(column)
  const sort = applied.value.sort
  if (field === null || sort === null || sort.field !== field) return '\u2195'
  return sort.direction === 'asc' ? '\u2191' : '\u2193'
}

function sortTitle(column: FbaColumnDef): string {
  const field = sortFieldFor(column)
  if (field === null) return t(column.labelKey)
  const next = nextSort(applied.value.sort, field, isTextualColumn(column))
  if (next === null) return t(column.labelKey)
  return t('ads.sort.title', { label: t(column.labelKey), direction: next.direction === 'asc' ? t('ads.sort.asc') : t('ads.sort.desc') })
}

/** Sorting is server-side only; changing it starts again at page 1. */
function toggleSort(column: FbaColumnDef): void {
  const field = sortFieldFor(column)
  if (field === null || versionConflict.value) return
  qs.patchApplied({ sort: nextSort(applied.value.sort, field, isTextualColumn(column)), page: 1 })
}

const inspectedKey = computed(() => {
  const value = route.query[rowKeyOf('current')]
  const single = Array.isArray(value) ? value[0] : value
  return typeof single === 'string' && single.length > 0 ? single : null
})

const inspectedRow = computed<FbaCurrentRow | null>(
  () => displayed.value?.rows.find((row) => row.rowKey === inspectedKey.value) ?? null,
)

function inspect(row: FbaCurrentRow): void {
  if (versionConflict.value) return
  void router.push({ query: { ...route.query, [rowKeyOf('current')]: row.rowKey } })
}

function closeInspector(): void {
  const query = { ...route.query }
  delete query[rowKeyOf('current')]
  void router.push({ query })
}

type ShipmentFilterKey = 'all' | 'active' | 'pending' | 'verify' | 'excess' | 'closed' | 'missing'

interface ShipmentEvidenceTarget {
  sourceAccount: string
  warehouseId: string
  sku: string
  originalQuantity: string | null
  unit: string | null
  initialFilter: ShipmentFilterKey
}

const SHIPMENT_WAREHOUSES: ReadonlySet<string> = new Set(['21', '22', '37', '38'])
const MISSING_UNIT_KEY = '__MISSING_UNIT__'
const evidenceTarget = ref<ShipmentEvidenceTarget | null>(null)

function canOpenShipment(row: FbaCurrentRow): boolean {
  const { sourceAccount, warehouseId, sku } = row.identity
  return Boolean(
    sourceAccount && warehouseId && sku
    && SHIPMENT_WAREHOUSES.has(warehouseId)
    && isValidReconciliationKey('fba', 'warehouse', { sourceAccount, warehouseId, sku }),
  )
}

const pageReconKeys = computed<ReconciliationKey[]>(() => {
  const pageRows = displayed.value?.rows ?? []
  const seen = new Set<string>()
  const out: ReconciliationKey[] = []
  for (const row of pageRows) {
    if (!canOpenShipment(row)) continue
    const { sourceAccount, warehouseId, sku } = row.identity
    if (!sourceAccount || !warehouseId || !sku) continue
    const token = `${sourceAccount}\0${warehouseId}\0${sku}`
    if (seen.has(token)) continue
    seen.add(token)
    out.push({ sourceAccount, warehouseId, sku })
  }
  return out
})

const recon = useInventoryReconciliation('fba', () => 'warehouse', () => pageReconKeys.value)

function findRowRecon(row: FbaCurrentRow): ReconciliationRow | undefined {
  if (!canOpenShipment(row)) return undefined
  const { sourceAccount, warehouseId, sku } = row.identity
  if (!sourceAccount || !warehouseId || !sku) return undefined
  return recon.find({ sourceAccount, warehouseId, sku })
}

const inspectedRecon = computed<ReconciliationRow | undefined>(() =>
  inspectedRow.value ? findRowRecon(inspectedRow.value) : undefined,
)

const targetRecon = computed<ReconciliationRow | undefined>(() => {
  const tgt = evidenceTarget.value
  if (!tgt) return undefined
  return recon.find({ sourceAccount: tgt.sourceAccount, warehouseId: tgt.warehouseId, sku: tgt.sku })
})

function openShipmentEvidence(row: FbaCurrentRow, filter: ShipmentFilterKey = 'all'): void {
  if (!canOpenShipment(row)) return
  const { sourceAccount, warehouseId, sku, unit } = row.identity
  if (!sourceAccount || !warehouseId || !sku) return
  evidenceTarget.value = {
    sourceAccount,
    warehouseId,
    sku,
    originalQuantity: row.quantities.inbound,
    unit,
    initialFilter: filter,
  }
}

const DEC_SCALE = 6
const DEC_FACTOR = 1000000n

interface DecimalSum {
  sum: string | null
  knownCount: number
  nullCount: number
}

function toScaledBigInt(raw: string): bigint | null {
  const m = /^(-?)(\d+)(?:\.(\d+))?$/.exec(raw.trim())
  if (!m) return null
  const whole = BigInt(m[2]!)
  const fracStr = (m[3] ?? '').slice(0, DEC_SCALE).padEnd(DEC_SCALE, '0')
  const scaled = whole * DEC_FACTOR + BigInt(fracStr)
  return m[1] === '-' ? -scaled : scaled
}

function formatScaledBigInt(val: bigint): string {
  const neg = val < 0n
  const abs = neg ? -val : val
  const whole = abs / DEC_FACTOR
  const frac = abs % DEC_FACTOR
  const sign = neg && abs > 0n ? '-' : ''
  if (frac === 0n) return `${sign}${whole.toString()}`
  const fracText = frac.toString().padStart(DEC_SCALE, '0').replace(/0+$/, '')
  return `${sign}${whole.toString()}.${fracText}`
}

function sumDecimals(values: ReadonlyArray<string | null | undefined>): DecimalSum {
  let acc = 0n
  let knownCount = 0
  let nullCount = 0
  for (const v of values) {
    if (v === null || v === undefined) { nullCount += 1; continue }
    const parsed = toScaledBigInt(v)
    if (parsed === null) { nullCount += 1; continue }
    acc += parsed
    knownCount += 1
  }
  return { sum: knownCount > 0 ? formatScaledBigInt(acc) : null, knownCount, nullCount }
}

function fmtSum(s: DecimalSum): string {
  return s.sum === null ? '—' : formatDecimal(s.sum, 'decimal')
}

function unitKeyOf(row: FbaCurrentRow): string {
  const u = row.identity.unit?.trim()
  return u && u.length > 0 ? u : MISSING_UNIT_KEY
}

const pageUnits = computed(() => {
  const pageRows = displayed.value?.rows ?? []
  const counts = new Map<string, number>()
  let missingCount = 0
  for (const row of pageRows) {
    const k = unitKeyOf(row)
    if (k === MISSING_UNIT_KEY) missingCount += 1
    else counts.set(k, (counts.get(k) ?? 0) + 1)
  }
  const items = [...counts.entries()].map(([key, rowCount]) => ({ key, label: key, isMissing: false, rowCount }))
  if (missingCount > 0) items.push({ key: MISSING_UNIT_KEY, label: t('fbw.unit.missing'), isMissing: true, rowCount: missingCount })
  return items
})

const selectedUnitKey = ref('')
const activeUnitKey = computed(() =>
  pageUnits.value.some((u) => u.key === selectedUnitKey.value)
    ? selectedUnitKey.value
    : (pageUnits.value[0]?.key ?? ''),
)
const activeUnitMeta = computed(() => pageUnits.value.find((u) => u.key === activeUnitKey.value) ?? null)

const unitSummary = computed(() => {
  const meta = activeUnitMeta.value
  if (!meta) return null
  const unitRows = (displayed.value?.rows ?? []).filter((r) => unitKeyOf(r) === meta.key)
  let unsupportedRows = 0
  const seenKeys = new Set<string>()
  const recs: ReconciliationRow[] = []
  let unmatchedKeys = 0
  let partialKeys = 0
  for (const row of unitRows) {
    if (!canOpenShipment(row)) { unsupportedRows += 1; continue }
    const { sourceAccount, warehouseId, sku } = row.identity
    if (!sourceAccount || !warehouseId || !sku) continue
    const token = `${sourceAccount}\0${warehouseId}\0${sku}`
    if (seenKeys.has(token)) continue
    seenKeys.add(token)
    const rec = recon.find({ sourceAccount, warehouseId, sku })
    if (!rec) continue
    recs.push(rec)
    if (rec.evidenceRows === 0) unmatchedKeys += 1
    if (rec.incompleteRows > 0) partialKeys += 1
  }
  return {
    meta,
    rowCount: unitRows.length,
    unsupportedRows,
    unmatchedKeys,
    partialKeys,
    onHand: sumDecimals(unitRows.map((r) => r.quantities.onHand)),
    goodAvailable: sumDecimals(unitRows.map((r) => r.quantities.goodAvailable)),
    available: sumDecimals(unitRows.map((r) => r.quantities.available)),
    fcProcessing: sumDecimals(unitRows.map((r) => r.quantities.fcProcessing)),
    fcTransfer: sumDecimals(unitRows.map((r) => r.quantities.fcTransfer)),
    unsellable: sumDecimals(unitRows.map((r) => r.quantities.unsellable)),
    reserved: sumDecimals(unitRows.map((r) => r.quantities.reserved)),
    customerOrders: sumDecimals(unitRows.map((r) => r.quantities.customerOrders)),
    erpAwaitingOut: sumDecimals(unitRows.map((r) => r.quantities.erpAwaitingOut)),
    erpAwaitingShipment: sumDecimals(unitRows.map((r) => r.quantities.erpAwaitingShipment)),
    erpInboundShipped: sumDecimals(unitRows.map((r) => r.quantities.erpInboundShipped)),
    erpInboundReceiving: sumDecimals(unitRows.map((r) => r.quantities.erpInboundReceiving)),
    inbound: sumDecimals(unitRows.map((r) => r.quantities.inbound)),
    observedQuantity: sumDecimals(recs.map((r) => r.observedQuantity)),
    pendingShipment: sumDecimals(recs.map((r) => r.pendingShipment)),
    shippedNotArrived: sumDecimals(recs.map((r) => r.shippedNotArrived)),
    arrivedNotReceived: sumDecimals(recs.map((r) => r.arrivedNotReceived)),
    unknownStage: sumDecimals(recs.map((r) => r.unknownStage)),
    overReceived: sumDecimals(recs.map((r) => r.overReceived)),
    closedOverReceived: sumDecimals(recs.map((r) => r.closedOverReceived)),
    closedShortage: sumDecimals(recs.map((r) => r.closedShortage)),
  }
})

function setPage(value: number): void {
  if (versionConflict.value) return
  qs.patchApplied({ page: value })
}

function setPageSize(value: number): void {
  if (versionConflict.value) return
  qs.patchApplied({ pageSize: value, page: 1 })
}

function reloadFromPageOne(): void {
  acceptNext = true
  qs.patchApplied({ page: 1 })
  void rows.run({ body: currentBody({ ...applied.value, page: 1 }) })
}

function reload(): void {
  // An explicit refresh on page 1 accepts a newly published version; deeper pages keep the held page.
  if (applied.value.page <= 1) acceptNext = true
  void rows.run({ body: currentBody(applied.value) })
}
</script>

<template>
  <div class="fbw-work">
    <FbaScopeDesk :title="t('fbw.scope.stock')" :dirty="qs.isDirty.value" :issues="qs.issues.value" :loading="rows.phase.value === 'loading'"
      @apply="qs.apply" @discard="qs.discard" @reset="qs.reset">
      <section class="fbw-fieldset">
        <h3>{{ t('fbw.scope.location') }}</h3>
        <FbaField :label="t('fba.filter.region')" :hint="t('fba.region.tooltip')" :reason="reason(modeOptions.regions)">
          <template #default="{ id }"><OptionSelect :id="id" v-model="qs.draft.value.regionIds" :option-set="modeOptions.regions ?? null" /></template>
        </FbaField>
        <FbaField :label="t('fba.filter.warehouse')" :reason="reason(modeOptions.warehouses)">
          <template #default="{ id }"><OptionSelect :id="id" v-model="qs.draft.value.warehouseIds" :option-set="modeOptions.warehouses" /></template>
        </FbaField>
        <FbaField :label="t('fba.filter.stockPresence')">
          <template #default="{ id }">
            <el-select :id="id" :model-value="qs.draft.value.stockPresence" @update:model-value="setPresence">
              <el-option v-for="presence in FBA_STOCK_PRESENCE" :key="presence" :value="presence" :label="t(`fba.stock.${presence}`)" />
            </el-select>
          </template>
        </FbaField>
      </section>
      <section class="fbw-fieldset">
        <h3>{{ t('fbw.scope.product') }}</h3>
        <FbaField :label="t('filter.text')">
          <template #default="{ id }"><el-input :id="id" v-model="qs.draft.value.text" clearable :placeholder="t('fba.text.placeholder')" /></template>
        </FbaField>
        <FbaField :label="t('fba.filter.category')" :reason="categoryReason" :hint="t('fba.category.treeHint')">
          <template #default="{ id }">
            <el-tree-select :id="id" :model-value="qs.draft.value.categoryIds" :data="categoryTree" :props="{ label: 'label', children: 'children' }"
              node-key="value" multiple show-checkbox check-strictly filterable clearable collapse-tags collapse-tags-tooltip
              :render-after-expand="false" :disabled="categoryReason !== null" :placeholder="t('fba.category.placeholder')" @update:model-value="onCategory">
              <template #default="{ data }"><span :title="data.rawLabel" :aria-label="data.rawLabel">{{ data.label }}</span></template>
            </el-tree-select>
          </template>
        </FbaField>
        <FbaField :label="t('fba.filter.productManager')" :reason="reason(modeOptions.owners)">
          <template #default="{ id }"><OptionSelect :id="id" v-model="qs.draft.value.ownerIds" :option-set="modeOptions.owners ?? null" /></template>
        </FbaField>
      </section>
    </FbaScopeDesk>

    <section v-if="displayed && displayed.rows.length > 0 && unitSummary" class="fbw-stages" :aria-label="t('fbw.sum.title')">
      <div class="fbw-stage-bar">
        <div class="fbw-stage-bar__left">
          <h2 class="fbw-stage-bar__title">{{ t('fbw.sum.title') }}</h2>
          <div class="fbw-units" role="group" :aria-label="t('fbw.unit.selector')">
            <button v-for="u in pageUnits" :key="u.key" type="button" class="fbw-unit-btn" :aria-pressed="u.key === activeUnitKey" @click="selectedUnitKey = u.key">
              {{ u.isMissing ? t('fbw.unit.missingItem', { count: u.rowCount }) : t('fbw.unit.item', { unit: u.label, count: u.rowCount }) }}
            </button>
          </div>
          <span class="fbw-stage-bar__scope">{{ t('fbw.sum.pageScope', { page: displayed.page, rows: displayed.rows.length }) }}</span>
        </div>
        <div class="fbw-stage-bar__right">
          <span v-if="stale" class="fbw-tag fbw-tag--warn">{{ t('fbw.sum.stale') }}</span>
          <span v-if="recon.loading.value" class="fbw-tag fbw-tag--info">{{ t('fbw.sum.reconLoading') }}</span>
          <template v-else-if="recon.error.value">
            <span class="fbw-tag fbw-tag--danger">{{ t('fbw.sum.reconError', { error: recon.error.value }) }}</span>
            <el-button size="small" @click="recon.retry()">{{ t('fbw.sum.reconRetry') }}</el-button>
          </template>
          <span class="fbw-tag fbw-tag--brand">{{ t('fbw.sum.unitCount', { count: pageUnits.length }) }}</span>
          <span v-if="unitSummary.unsupportedRows > 0" class="fbw-tag">{{ t('fbw.sum.unsupportedCount', { count: unitSummary.unsupportedRows }) }}</span>
          <span v-if="unitSummary.unmatchedKeys > 0" class="fbw-tag fbw-tag--warn">{{ t('fbw.sum.unmatchedCount', { count: unitSummary.unmatchedKeys }) }}</span>
          <span v-if="unitSummary.partialKeys > 0" class="fbw-tag fbw-tag--warn">{{ t('fbw.sum.partialCount', { count: unitSummary.partialKeys }) }}</span>
        </div>
      </div>

      <div v-if="unitSummary.meta.isMissing" class="fbw-formula">
        {{ t('fbw.sum.missingUnitNote', { count: unitSummary.rowCount }) }}
      </div>
      <div v-else class="fbw-stage-split">
        <article class="fbw-stage-card">
          <header class="fbw-stage-head">
            <h3>{{ t('fbw.sum.stockPanel', { unit: unitSummary.meta.label }) }}</h3>
            <span class="fbw-tag fbw-tag--info">{{ unitSummary.rowCount }}</span>
          </header>
          <div class="fbw-stage-body">
            <div class="fbw-kpi-grid">
              <div class="fbw-kpi fbw-kpi--brand">
                <div class="fbw-kpi__label"><span>{{ t('fbw.col.onHand') }}</span><span v-if="unitSummary.onHand.nullCount > 0 && unitSummary.onHand.knownCount > 0" class="fbw-tag fbw-tag--warn">{{ t('fbw.sum.partialField', { count: unitSummary.onHand.nullCount }) }}</span></div>
                <div class="fbw-kpi__val"><span>{{ fmtSum(unitSummary.onHand) }}</span><span class="fbw-kpi__unit">{{ unitSummary.meta.label }}</span></div>
                <div class="fbw-kpi__sub">{{ t('fbw.sum.onHandSub', { good: fmtSum(unitSummary.goodAvailable), defective: fmtSum(unitSummary.unsellable) }) }}</div>
              </div>
              <div class="fbw-kpi">
                <div class="fbw-kpi__label"><span>{{ t('fbw.col.available') }}</span></div>
                <div class="fbw-kpi__val"><span>{{ fmtSum(unitSummary.available) }}</span><span class="fbw-kpi__unit">{{ unitSummary.meta.label }}</span></div>
                <div class="fbw-kpi__sub">{{ t('fbw.sum.availableSub') }}</div>
              </div>
              <div class="fbw-kpi">
                <div class="fbw-kpi__label"><span>{{ t('fbw.sum.procTransLabel') }}</span></div>
                <div class="fbw-kpi__val"><span>{{ fmtSum(unitSummary.fcProcessing) }} / {{ fmtSum(unitSummary.fcTransfer) }}</span><span class="fbw-kpi__unit">{{ unitSummary.meta.label }}</span></div>
                <div class="fbw-kpi__sub">{{ t('fbw.sum.procTransSub') }}</div>
              </div>
              <div class="fbw-kpi fbw-kpi--warn">
                <div class="fbw-kpi__label"><span>{{ t('fbw.col.reserved') }}</span></div>
                <div class="fbw-kpi__val"><span>{{ fmtSum(unitSummary.reserved) }}</span><span class="fbw-kpi__unit">{{ unitSummary.meta.label }}</span></div>
                <div class="fbw-kpi__sub">{{ t('fbw.sum.reservedSub', { buyer: fmtSum(unitSummary.customerOrders) }) }}</div>
              </div>
            </div>
            <div class="fbw-formula">{{ t('fbw.sum.stockFormula') }}</div>
          </div>
        </article>

        <article class="fbw-stage-card">
          <header class="fbw-stage-head">
            <h3>{{ t('fbw.sum.transitPanel') }}</h3>
            <span class="fbw-tag fbw-tag--purple">{{ unitSummary.meta.label }}</span>
          </header>
          <div class="fbw-stage-body">
            <div class="fbw-kpi-grid">
              <div class="fbw-kpi">
                <div class="fbw-kpi__label"><span>{{ t('fbw.sum.erpAwaitLabel') }}</span></div>
                <div class="fbw-kpi__val"><span>{{ fmtSum(unitSummary.erpAwaitingOut) }} / {{ fmtSum(unitSummary.erpAwaitingShipment) }}</span><span class="fbw-kpi__unit">{{ unitSummary.meta.label }}</span></div>
                <div class="fbw-kpi__sub">{{ t('fbw.sum.erpAwaitSub') }}</div>
              </div>
              <div class="fbw-kpi fbw-kpi--brand">
                <div class="fbw-kpi__label"><span>{{ t('fbw.sum.erpInboundLabel') }}</span><span v-if="unitSummary.inbound.nullCount > 0 && unitSummary.inbound.knownCount > 0" class="fbw-tag fbw-tag--warn">{{ t('fbw.sum.partialField', { count: unitSummary.inbound.nullCount }) }}</span></div>
                <div class="fbw-kpi__val"><span>{{ fmtSum(unitSummary.inbound) }}</span><span class="fbw-kpi__unit">{{ unitSummary.meta.label }}</span></div>
                <div class="fbw-kpi__sub">{{ t('fbw.sum.erpInboundSub', { shipped: fmtSum(unitSummary.erpInboundShipped), receiving: fmtSum(unitSummary.erpInboundReceiving) }) }}</div>
              </div>
              <div class="fbw-kpi fbw-kpi--danger">
                <div class="fbw-kpi__label"><span>{{ t('fbw.sum.activeUnrecLabel') }}</span></div>
                <div class="fbw-kpi__val"><span>{{ fmtSum(unitSummary.observedQuantity) }}</span><span class="fbw-kpi__unit">{{ unitSummary.meta.label }}</span></div>
                <div class="fbw-kpi__sub">{{ t('fbw.sum.activeUnrecSub', { shipped: fmtSum(unitSummary.shippedNotArrived), arrived: fmtSum(unitSummary.arrivedNotReceived), unknown: fmtSum(unitSummary.unknownStage) }) }}</div>
              </div>
              <div class="fbw-kpi fbw-kpi--ref">
                <div class="fbw-kpi__label"><span>{{ t('fbw.sum.pendingDiscLabel') }}</span></div>
                <div class="fbw-kpi__val">
                  <span>{{ fmtSum(unitSummary.pendingShipment) }}</span>
                  <span class="fbw-tag fbw-tag--purple">{{ t('fbw.stage.over') }} {{ fmtSum(unitSummary.overReceived) }}</span>
                  <span v-if="unitSummary.closedShortage.sum !== null" class="fbw-tag fbw-tag--danger">{{ t('fbw.stage.shortage') }} {{ fmtSum(unitSummary.closedShortage) }}</span>
                </div>
                <div class="fbw-kpi__sub">{{ t('fbw.sum.pendingDiscSub') }}</div>
              </div>
            </div>
            <div class="fbw-formula">{{ t('fbw.sum.transitFormula') }}</div>
          </div>
        </article>
      </div>
    </section>

    <section v-table-viewport class="fbw-sheet" :aria-label="t('fbw.result.stock')">
      <FbaPublicationHeader :title="t('fbw.result.stock')" :description="t('fbw.read.stock')"
        :meta="publication" :count="publication?.count ?? null" :chips="chips" :provisional="!publication || provisionalChips"
        :notes="notes" :loading="rows.phase.value === 'loading'" @reload="reload" />
      <FbaColumnFocus mode="current" v-model="selectedGroups" :groups="groups">
        <span class="fbw-band-legend">{{ t('fbw.legend.bands') }}</span>
      </FbaColumnFocus>

      <StateNotice v-if="versionConflict && rows.phase.value === 'success'" kind="stale" variant="banner" :title="t('fba.version.changed')" :detail="t('fba.version.detail')">
        <template #actions><el-button size="small" @click="reloadFromPageOne">{{ t('fba.version.reload') }}</el-button></template>
      </StateNotice>

      <DataState
        :phase="rows.phase.value"
        :error="rows.error.value"
        :has-data="displayed !== null"
        :is-empty="(displayed?.rows.length ?? 0) === 0"
        :meta="displayed"
        :stale="stale"
        :empty-title="t('fba.empty.current')"
        @retry="rows.retry"
      >
        <el-table class="fb-table" :data="displayed?.rows ?? []" row-key="rowKey" size="small" border highlight-current-row max-height="var(--yfn-table-max-h)">
          <FbaSheetColumn v-for="column in visibleColumns" :key="column.key" :column="column" :brand-published="serverColumns.has('brand')"
            :customer-orders-published="serverColumns.has('customerOrders')" :shipment-evidence="true"
            :reconciliation-of="findRowRecon" :recon-loading="recon.loading.value" :recon-error="recon.error.value"
            :pinned="fixed && column.pinned" :sortable="sortFieldFor(column) !== null" :arrow="sortArrow(column)"
            :title="sortTitle(column)" :blocked="versionConflict" @sort="toggleSort" @open-shipment="openShipmentEvidence" />
          <el-table-column :label="t('table.actions')" width="104" :fixed="fixed ? 'right' : false">
            <template #default="{ row }">
              <div class="fb-row-actions">
                <el-button link size="small" :disabled="versionConflict" @click="inspect(row)">{{ t('common.inspect') }}</el-button>
                <button
                  v-if="canOpenShipment(row)"
                  type="button"
                  class="fb-ship-link"
                  :disabled="versionConflict"
                  title="查看逐票在途货件明细"
                  @click.stop="openShipmentEvidence(row, 'all')"
                >货件</button>
              </div>
            </template>
          </el-table-column>
        </el-table>
      </DataState>

      <div v-if="publication && publication.completeness !== 'unavailable'" class="fb-foot">
        <TablePager
          :page="publication.page"
          :page-size="publication.pageSize"
          :count="publication.count"
          :rows-on-page="publication.rows.length"
          :disabled="rows.phase.value === 'loading' || versionConflict"
          @update:page="setPage"
          @update:page-size="setPageSize"
        />
      </div>
    </section>

    <StockRowInspector
      mode="current"
      :row-key="inspectedKey"
      :from-row="inspectedRow"
      :data-version="displayed?.dataVersion ?? null"
      :columns="displayed?.columns ?? []"
      :actions-disabled="versionConflict"
      :reconciliation="inspectedRecon"
      :recon-loading="recon.loading.value"
      :recon-error="recon.error.value"
      @close="closeInspector"
      @open-shipment="(row) => openShipmentEvidence(row, 'all')"
    />

    <InventoryEvidenceDrawer
      v-if="evidenceTarget"
      :key="`${evidenceTarget.sourceAccount}:${evidenceTarget.warehouseId}:${evidenceTarget.sku}:${evidenceTarget.initialFilter}`"
      :source-account="evidenceTarget.sourceAccount"
      :warehouse-id="evidenceTarget.warehouseId"
      :sku="evidenceTarget.sku"
      kind="shipment"
      group-by="warehouse"
      :original-quantity="evidenceTarget.originalQuantity"
      :unit="evidenceTarget.unit"
      :reconciliation="targetRecon"
      :initial-filter="evidenceTarget.initialFilter"
      @close="evidenceTarget = null"
    />
  </div>
</template>

<style scoped>
.fb-row-actions {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  white-space: nowrap;
}

.fb-ship-link {
  padding: 1px 6px;
  border: 1px solid var(--yfn-brand-200);
  border-radius: var(--yfn-radius-sm);
  background: var(--yfn-brand-50);
  color: var(--yfn-brand-600);
  font: inherit;
  font-size: var(--yfn-fs-xs);
  font-weight: var(--yfn-fw-semibold);
  line-height: 17px;
  cursor: pointer;
  transition: var(--yfn-transition-colors);
}

.fb-ship-link:hover:not(:disabled) {
  background: var(--yfn-primary-fill);
  border-color: var(--yfn-primary-fill);
  color: var(--yfn-text-inverse);
}

.fb-ship-link:disabled {
  color: var(--yfn-text-disabled);
  border-color: var(--yfn-disabled-border);
  background: var(--yfn-disabled-bg);
  cursor: not-allowed;
}

.fb-ship-link:focus-visible {
  outline: none;
  box-shadow: var(--yfn-focus-ring);
}

@media (max-width: 767px) {
  .fb-ship-link {
    min-height: 32px;
    padding: 4px 8px;
  }
}
</style>

<script setup lang="ts">
// Shared responsive & accessible inventory evidence drawer (ERP Domestic / FBA Inventory & Standalone Business Agent).
// Consumes GET /api/inventory/evidence (InventoryEvidenceQueries.cs) and exact 0049 / 0051 detail keys.
import './inventoryEvidence.css'
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, shallowRef, watch } from 'vue'
import { LOGIN_REQUIRED, toApiError, type ApiError } from '../../api/http'
import {
  DEFAULT_EVIDENCE_PAGE_SIZE,
  EVIDENCE_PAGE_SIZES,
  fetchInventoryEvidence,
  hasStableOrderLineKey,
  matchesOrderDeliveryLine,
  type InventoryEvidenceKind,
  type InventoryEvidenceResponse,
  type PurchaseEvidenceKind,
  type PurchaseEvidenceRow,
  type ShipmentBucket,
  type ShipmentEvidenceRow,
  type ShipmentEvidenceSummary,
} from '../../api/inventoryEvidence'
import type { ReconciliationGroup, ReconciliationRow } from '../../api/inventoryReconciliation'
import { onSessionExpired } from '../../auth/authEvents'

type ShipmentFilterKey = 'all' | 'active' | 'pending' | 'verify' | 'excess' | 'closed' | 'missing'

let instanceCounter = 0

const props = defineProps<{
  sourceAccount: string
  warehouseId: string | null
  sku: string
  kind: InventoryEvidenceKind
  originalQuantity?: string | null
  documentCode?: string | null
  groupBy?: ReconciliationGroup
  unit?: string | null
  reconciliation?: ReconciliationRow | null
  initialFilter?: ShipmentFilterKey
}>()

const emit = defineEmits<{
  close: []
}>()

const uid = ++instanceCounter
const titleId = `ie-drawer-title-${uid}`
const canTeleport = typeof document !== 'undefined' && Boolean(document.body)

const PURCHASE_TABS: ReadonlyArray<{ key: PurchaseEvidenceKind; label: string }> = [
  { key: 'order', label: '采购订单' },
  { key: 'plan', label: '采购计划' },
  { key: 'delivery', label: '分批交货' },
]

const SHIPMENT_FILTERS: ReadonlyArray<{ key: ShipmentFilterKey; label: string }> = [
  { key: 'all', label: '全部' },
  { key: 'active', label: '在途有效' },
  { key: 'pending', label: '待发' },
  { key: 'verify', label: '阶段待核' },
  { key: 'excess', label: '超收' },
  { key: 'closed', label: '已关闭' },
  { key: 'missing', label: '缺数 / 状态未知' },
]

const GAP_LABELS: Readonly<Record<string, string>> = {
  missingHeader: '缺列表表头',
  missingWarehouse: '缺仓库映射',
  missingStatus: '状态缺失',
  missingCreatedAt: '缺创建日期',
  contradictoryQuantities: '数量关系矛盾',
  unstableLineId: '行号未固定',
  missingPlanQuantity: '缺计划数量',
  convertedQuantityUnknown: '已转单量未知',
  unconvertedQuantityUnknown: '待转单量未知',
  missingOrderedQuantity: '缺订购数量',
  missingDeliveredQuantity: '缺交货数量',
  missingReceivedQuantity: '缺入库数量',
  missingReceiptDate: '缺入库日期',
  unresolved129Link: '仅计划关联单号',
  unknownStatus: '状态未识别',
  missingQuantityShipped: '缺申报数量',
  missingQuantityReceived: '缺实收数量',
  ambiguousDelivery: '关联发货单冲突',
  missingDelivery: '未关联发货单',
  conflictingDates: '发货单日期冲突',
  missingConfirmShipmentDate: '缺出运日',
  missingExpectArrivalDate: '缺预计到仓日',
  missingActualArrivalDate: '缺实际到仓日',
  missingReceivingAt: '缺开始收货日',
  unknownStage: '阶段待核',
}

const sheetRef = ref<HTMLElement | null>(null)
const closeBtnRef = ref<HTMLButtonElement | null>(null)
const tabBtnRefs = ref<Array<HTMLButtonElement | null>>([])

const isShipment = computed(() => props.kind === 'shipment')
const activeTab = ref<PurchaseEvidenceKind>(props.kind === 'shipment' ? 'order' : props.kind)
const shipmentFilter = ref<ShipmentFilterKey>(props.initialFilter ?? 'all')
const page = ref(1)
const pageSize = ref<number>(DEFAULT_EVIDENCE_PAGE_SIZE)

const phase = ref<'loading' | 'success' | 'error'>('loading')
const error = shallowRef<ApiError | null>(null)
const sessionExpired = ref(false)
const currentData = shallowRef<InventoryEvidenceResponse | null>(null)

const tabTotals = reactive<Record<PurchaseEvidenceKind, number | null>>({
  order: null,
  plan: null,
  delivery: null,
})

const deliveryLookup = shallowRef<InventoryEvidenceResponse<PurchaseEvidenceRow> | null>(null)
const orderLookup = shallowRef<InventoryEvidenceResponse<PurchaseEvidenceRow> | null>(null)

const focusedDocumentCode = ref<string | null>(props.documentCode?.trim() ? props.documentCode.trim() : null)
const focusedOrderLine = ref<{ poCode: string; poItemId: string } | null>(null)

const copiedKey = ref<string | null>(null)
const copyNotice = ref('')

const qtyFormatter = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 6 })
const shanghaiFormatter = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
})

function formatQty(value: string | null | undefined): string | null {
  if (value === null || value === undefined) return null
  const trimmed = value.trim()
  if (trimmed.length === 0) return null
  if (/^-?\d{1,15}(\.\d{1,6})?$/.test(trimmed)) {
    const n = Number(trimmed)
    if (Number.isFinite(n)) return qtyFormatter.format(n)
  }
  return trimmed
}

function isPositiveDec(value: string | null | undefined): boolean {
  if (value === null || value === undefined || value.trim().length === 0) return false
  const n = Number(value)
  return Number.isFinite(n) && n > 0
}

function isZeroDec(value: string | null | undefined): boolean {
  if (value === null || value === undefined || value.trim().length === 0) return false
  const n = Number(value)
  return Number.isFinite(n) && n === 0
}

function formatDateText(value: string | null | undefined): string {
  if (value === null || value === undefined) return '—'
  const trimmed = value.trim()
  if (trimmed.length === 0) return '—'
  return trimmed.length >= 10 && /^\d{4}-\d{2}-\d{2}/.test(trimmed) ? trimmed.slice(0, 10) : trimmed
}

function formatObserved(value: string | null | undefined): string {
  if (value === null || value === undefined || value.trim().length === 0) return '—'
  const d = new Date(value)
  if (Number.isNaN(d.getTime())) return value
  return shanghaiFormatter.format(d).replace(/\//g, '-')
}

const effectiveGroupBy = computed<ReconciliationGroup>(() => {
  if (isShipment.value) return 'warehouse'
  if (props.groupBy === 'sku' || props.groupBy === 'warehouse') return props.groupBy
  return props.warehouseId === null || props.warehouseId.trim().length === 0 ? 'sku' : 'warehouse'
})

const isSkuScope = computed(() => !isShipment.value && effectiveGroupBy.value === 'sku')

const recon = computed<ReconciliationRow | null>(() => props.reconciliation ?? null)
const hasUnitContext = computed(() => props.unit !== undefined || recon.value !== null)
const resolvedUnit = computed<string | null>(() => {
  const direct = props.unit?.trim()
  if (direct) return direct
  const fromRecon = recon.value?.unit?.trim()
  return fromRecon ? fromRecon : null
})
const isStockMissing = computed(() => Boolean(recon.value?.stockMissing))
const hasUnitCaution = computed(
  () => !isShipment.value && hasUnitContext.value && resolvedUnit.value === null && !isStockMissing.value,
)
const unitBadgeText = computed<string | null>(() => {
  if (resolvedUnit.value !== null) return `单位：${resolvedUnit.value}`
  if (isStockMissing.value) return '无库存行 · 单据无独立单位'
  if (hasUnitCaution.value) return isSkuScope.value ? '多仓混合单位或缺单位' : '缺单位'
  return null
})

function formatQtyWithUnit(value: string | null | undefined): string | null {
  const formatted = formatQty(value)
  if (formatted === null) return null
  return resolvedUnit.value !== null ? `${formatted} ${resolvedUnit.value}` : formatted
}

const PARTIAL_QTY_GAPS = new Set([
  'unresolved129Link',
  'missingOrderedQuantity',
  'missingDeliveredQuantity',
  'missingReceivedQuantity',
  'contradictoryQuantities',
  'missingQuantityShipped',
  'missingQuantityReceived',
])

const hasPartialRecon = computed(() => {
  const r = recon.value
  if (!r || r.observedQuantity === null) return false
  if (r.erpQuantity !== null && r.difference === null) return true
  return r.gaps.some((g) => PARTIAL_QTY_GAPS.has(g))
})

const hasIncompleteRecon = computed(() => {
  const r = recon.value
  if (!r) return false
  return r.incompleteRows > 0 || r.missingHeaderRows > 0 || r.unknownStatusRows > 0 || r.gaps.length > 0
})

const reconStatusBadge = computed<{ text: string; cls: string }>(() => {
  const r = recon.value
  if (!r) return { text: '仅已观察记录', cls: 'ie-badge--slate' }
  if (r.stockMissing) return { text: '仅见单据 · 无对应库存行', cls: 'ie-badge--amber' }
  if (r.unit === null) {
    return {
      text: isSkuScope.value ? '多仓混合/缺单位 · 不汇总数值' : '缺单位 · 不汇总对账',
      cls: 'ie-badge--amber',
    }
  }
  if (r.evidenceRows === 0) return { text: '缺单据观察依据 · ERP 待核', cls: 'ie-badge--amber' }
  if (hasPartialRecon.value) return { text: '部分观察（含缺数行 · 差额未定）', cls: 'ie-badge--amber' }
  if (isPositiveDec(r.positiveGap)) return { text: '存在 ERP 待核差额', cls: 'ie-badge--rose' }
  if (isPositiveDec(r.excess)) return { text: '已观察单据超出 ERP', cls: 'ie-badge--indigo' }
  if (hasIncompleteRecon.value) return { text: '已观察数一致 · 证据不完整（非已确认）', cls: 'ie-badge--amber' }
  return { text: '已观察数一致（仅限已采记录 · 需核时点）', cls: 'ie-badge--blue' }
})

const reconGapLabels = computed<string[]>(() => {
  const r = recon.value
  if (!r) return []
  return r.gaps.map((g) => GAP_LABELS[g] ?? g)
})

const hasOriginalProp = computed(() => props.originalQuantity !== undefined)
const formattedOriginal = computed(() => formatQty(props.originalQuantity))

const originalLabel = computed(() => (props.kind === 'shipment' ? '原表 ERP 在途' : '原表点击值'))

const purchaseRows = computed<PurchaseEvidenceRow[]>(() => {
  const rows = currentData.value?.rows ?? []
  return rows.filter((r): r is PurchaseEvidenceRow => r.kind !== 'shipment')
})

const latestPageObservedAt = computed<string | null>(() => {
  const rows = currentData.value?.rows ?? []
  for (const r of rows) {
    if (r.observedAt && r.observedAt.trim().length > 0) return r.observedAt
  }
  return null
})

const shipmentRows = computed<ShipmentEvidenceRow[]>(() => {
  const rows = currentData.value?.rows ?? []
  return rows.filter((r): r is ShipmentEvidenceRow => r.kind === 'shipment')
})

const shipmentSummary = computed<ShipmentEvidenceSummary | null>(() => currentData.value?.summary ?? null)

const filteredShipmentRows = computed<ShipmentEvidenceRow[]>(() => {
  const f = shipmentFilter.value
  if (f === 'all') return shipmentRows.value
  return shipmentRows.value.filter((row) => {
    const d = row.detail
    if (f === 'active') return d.bucket === 'active'
    if (f === 'pending') return d.bucket === 'pending'
    if (f === 'verify') return d.bucket === 'active' && d.stage === 'unknown'
    if (f === 'excess') return isPositiveDec(d.overReceived) || isPositiveDec(d.closedOverReceived)
    if (f === 'closed') return d.bucket === 'closed'
    return d.bucket === 'unknown' || d.quantityShipped === null || d.quantityReceived === null
  })
})

const totalPages = computed(() => {
  const data = currentData.value
  if (!data || data.total <= 0) return 1
  return Math.max(1, Math.ceil(data.total / data.pageSize))
})

const deliveryLookupTruncated = computed(() => {
  const d = deliveryLookup.value
  return d !== null && d.total > d.rows.length
})

const pageSplitBatchCounts = computed<Map<string, number>>(() => {
  const counts = new Map<string, number>()
  for (const row of purchaseRows.value) {
    if (row.kind === 'delivery' && row.detail.poCode !== null && row.detail.poItemId !== null) {
      const key = `${row.detail.poCode}\0${row.detail.poItemId}`
      counts.set(key, (counts.get(key) ?? 0) + 1)
    }
  }
  return counts
})

const matchedDeliveryCountOnPage = computed(() => {
  const focus = focusedOrderLine.value
  if (!focus) return 0
  return purchaseRows.value.filter(
    (r) => r.kind === 'delivery' && r.detail.poCode === focus.poCode && r.detail.poItemId === focus.poItemId,
  ).length
})

const errorPresentation = computed<{ title: string; detail: string }>(() => {
  const err = error.value
  if (!err) return { title: '单据明细加载失败', detail: '未能获取单据记录，请稍后重试。' }
  if (err.status === 404) {
    return {
      title: '未找到已发布的对应库存快照行',
      detail: isSkuScope.value
        ? '后端需先确认该账号与 SKU 在当前已发布库存快照或单据中存在，请刷新主表后重试。'
        : '后端需先确认该账号、仓库与 SKU 在当前已发布库存快照中存在，请刷新主表后重试。',
    }
  }
  if (err.kind === 'unavailable' || err.status === 503) {
    return {
      title: '单据明细查询暂不可用',
      detail: '单据视图或数据连接当前不可用，原表库存数值不受影响，可稍后重试。',
    }
  }
  if (err.kind === 'timeout') {
    return { title: '单据明细读取超时', detail: '请求响应超时，未影响主表数据，请点击重试。' }
  }
  if (err.kind === 'network') {
    return { title: '网络连接异常，未能加载单据明细', detail: '请检查本地服务连接状态后重试。' }
  }
  if (err.status === 400) {
    return {
      title: '单据查询范围不合法',
      detail: isShipment.value
        ? 'FBA 货件明细仅限授权仓 21 / 22 / 37 / 38，且需提供准确的账号、仓库与 SKU。'
        : isSkuScope.value
          ? '按 SKU 汇总查询需提供准确的账号、SKU 与单据类型，且不传递单仓参数。'
          : '需提供准确的账号、仓库、SKU 与单据类型参数。',
    }
  }
  if (err.kind === 'invalid') {
    return { title: '单据返回数据校验未通过', detail: '接口返回结构与契约不一致，已拒绝展示失真数据。' }
  }
  return { title: `单据明细加载失败（HTTP ${err.status ?? '异常'}）`, detail: err.reason ?? '请稍后重试。' }
})

const emptyTitle = computed(() => {
  if (isShipment.value) return '该 SKU 在当前授权仓暂无已观察货件明细'
  if (isSkuScope.value) {
    if (activeTab.value === 'order') return '该 SKU 跨仓及未分仓范围暂无已观察采购订单记录'
    if (activeTab.value === 'plan') return '该 SKU 跨仓及未分仓范围暂无已观察采购计划明细'
    return '该 SKU 跨仓及未分仓范围暂无已观察分批交货记录'
  }
  if (activeTab.value === 'order') return '该单品当前暂无已观察采购订单记录'
  if (activeTab.value === 'plan') return '该单品当前暂无已观察采购计划明细'
  return '该单品当前暂无已观察分批交货记录'
})

const CANCELLED_STATE_RE = /^(已?取消|已?作废|CANCEL(LED|ED)?|VOID(ED)?)$/i
const VERIFIED_ORDER_STATE_RE =
  /^(OPEN|PENDING|APPROVED|COMPLETED|CLOSED|待审核|已审核|待交货|部分交货|已交货|已完成|已关闭)$/i

function isOrderCancelled(row: PurchaseEvidenceRow): boolean {
  const fields = [row.detail.statusName, row.detail.lineStatusName, row.detail.status, row.detail.lineStatus]
  return fields.some((v) => v !== null && (CANCELLED_STATE_RE.test(v.trim()) || /取消|作废|cancel|void/i.test(v)))
}

function purchaseStatusBadge(row: PurchaseEvidenceRow): { text: string; cls: string } {
  const raw = (row.detail.statusName ?? row.detail.status)?.trim() || null
  if (!raw) return { text: '状态缺失', cls: 'ie-badge--amber' }
  if (isOrderCancelled(row)) return { text: raw, cls: 'ie-badge--slate' }
  if (row.kind === 'order' && !VERIFIED_ORDER_STATE_RE.test(raw)) {
    return { text: `状态待核：${raw}`, cls: 'ie-badge--amber' }
  }
  return { text: raw, cls: 'ie-badge--blue' }
}

function orderLineStatusBadge(row: PurchaseEvidenceRow): { text: string; cls: string } | null {
  if (row.kind !== 'order' || row.detail.linkOnly) return null
  const line = (row.detail.lineStatusName ?? row.detail.lineStatus)?.trim() || null
  const head = (row.detail.statusName ?? row.detail.status)?.trim() || null
  if (!line) return isOrderCancelled(row) ? null : { text: '行状态未知', cls: 'ie-badge--amber' }
  if (!isOrderCancelled(row) && !VERIFIED_ORDER_STATE_RE.test(line)) {
    return { text: `行状态待核：${line}`, cls: 'ie-badge--amber' }
  }
  return line !== head ? { text: `行：${line}`, cls: 'ie-badge--slate' } : null
}

function lineWarehouseBadge(row: PurchaseEvidenceRow): { assigned: boolean; text: string; cls: string } {
  const wh = isSkuScope.value
    ? row.warehouseId?.trim() || null
    : row.detail.gaps.includes('missingWarehouse')
      ? null
      : row.warehouseId?.trim() || props.warehouseId?.trim() || null
  if (wh) return { assigned: true, text: `已分仓 ${wh}`, cls: 'ie-badge--info' }
  return { assigned: false, text: '未分仓', cls: 'ie-badge--amber' }
}

function hasDistinctLegacyOrderBalance(row: PurchaseEvidenceRow): boolean {
  const { balanceQuantity, unInboundQuantity, undeliveredQuantity, deliveredNotReceivedQuantity } = row.detail
  const hasDistinctBal = balanceQuantity !== null && balanceQuantity !== undeliveredQuantity
  const hasDistinctUnIn = unInboundQuantity !== null && unInboundQuantity !== deliveredNotReceivedQuantity
  return hasDistinctBal || hasDistinctUnIn
}

function isPartialDeliveryReceipt(row: PurchaseEvidenceRow): boolean {
  const d = row.detail.deliveredQuantity
  const r = row.detail.receivedQuantity
  if (d === null || r === null) return false
  const dn = Number(d)
  const rn = Number(r)
  return Number.isFinite(dn) && Number.isFinite(rn) && dn > rn
}

function matchedDeliveriesForOrder(orderRow: PurchaseEvidenceRow): PurchaseEvidenceRow[] {
  if (!hasStableOrderLineKey(orderRow) || !deliveryLookup.value) return []
  return deliveryLookup.value.rows.filter((d) => matchesOrderDeliveryLine(orderRow, d))
}

function distinctBatchCodes(rows: readonly PurchaseEvidenceRow[]): string[] {
  const seen = new Set<string>()
  for (const r of rows) {
    if (r.documentCode) seen.add(r.documentCode)
  }
  return [...seen]
}

function splitBatchCountForDelivery(row: PurchaseEvidenceRow): number {
  if (row.kind !== 'delivery' || row.detail.poCode === null || row.detail.poItemId === null) return 0
  return pageSplitBatchCounts.value.get(`${row.detail.poCode}\0${row.detail.poItemId}`) ?? 0
}

function isUnmatchedDeliveryOrderLine(row: PurchaseEvidenceRow): boolean {
  if (row.kind !== 'delivery' || row.detail.poCode === null || row.detail.poItemId === null) return false
  const orders = orderLookup.value
  if (!orders || orders.total > orders.rows.length) return false
  return !orders.rows.some(
    (o) => hasStableOrderLineKey(o) && o.documentCode === row.detail.poCode && o.lineId === row.detail.poItemId,
  )
}

function isPurchaseRowHighlighted(row: PurchaseEvidenceRow): boolean {
  const lineFocus = focusedOrderLine.value
  if (lineFocus !== null) {
    if (row.kind === 'order') {
      return hasStableOrderLineKey(row) && row.documentCode === lineFocus.poCode && row.lineId === lineFocus.poItemId
    }
    if (row.kind === 'delivery') {
      return row.detail.poCode === lineFocus.poCode && row.detail.poItemId === lineFocus.poItemId
    }
  }
  const docFocus = focusedDocumentCode.value
  if (docFocus === null) return false
  if (row.documentCode === docFocus) return true
  if (row.kind === 'order' && row.detail.planCode === docFocus) return true
  if (row.kind === 'delivery' && (row.detail.poCode === docFocus || row.detail.deliveryCode === docFocus || row.detail.planCode === docFocus)) return true
  return false
}

function isShipmentRowHighlighted(row: ShipmentEvidenceRow): boolean {
  const docFocus = focusedDocumentCode.value
  if (docFocus === null) return false
  return row.documentCode === docFocus || row.detail.deliveryCode === docFocus
}

function mapGapLabels(gaps: readonly string[], skip: ReadonlySet<string>): string[] {
  const out: string[] = []
  for (const g of gaps) {
    if (skip.has(g)) continue
    out.push(GAP_LABELS[g] ?? g)
  }
  return out
}

const PURCHASE_INLINE_GAPS = new Set([
  'convertedQuantityUnknown',
  'unconvertedQuantityUnknown',
  'unstableLineId',
  'missingWarehouse',
  'missingStatus',
])
const SHIPMENT_PENDING_SKIP_GAPS = new Set([
  'unknownStage',
  'missingConfirmShipmentDate',
  'missingExpectArrivalDate',
  'missingActualArrivalDate',
  'missingReceivingAt',
])
const SHIPMENT_KNOWN_STAGE_SKIP_GAPS = new Set([
  'unknownStage',
  'missingActualArrivalDate',
  'missingReceivingAt',
])
const SHIPMENT_ONLY_STAGE_SKIP = new Set(['unknownStage'])

function purchaseRowGaps(row: PurchaseEvidenceRow): string[] {
  const labels = mapGapLabels(row.detail.gaps, PURCHASE_INLINE_GAPS)
  if (row.detail.missingHeader && !row.detail.gaps.includes('missingHeader')) labels.unshift(GAP_LABELS.missingHeader!)
  if (row.detail.linkOnly && !row.detail.gaps.includes('unresolved129Link')) labels.unshift(GAP_LABELS.unresolved129Link!)
  return labels
}

function shipmentRowGaps(row: ShipmentEvidenceRow): string[] {
  const { bucket, stage } = row.detail
  if (bucket === 'pending') return mapGapLabels(row.detail.gaps, SHIPMENT_PENDING_SKIP_GAPS)
  if (bucket === 'active' && stage === 'shipped') return mapGapLabels(row.detail.gaps, SHIPMENT_KNOWN_STAGE_SKIP_GAPS)
  return mapGapLabels(row.detail.gaps, SHIPMENT_ONLY_STAGE_SKIP)
}

function shipmentDateDisplay(value: string | null | undefined, row: ShipmentEvidenceRow, postDeparture = false): string {
  if (value !== null && value !== undefined && value.trim().length > 0) return formatDateText(value)
  if (row.detail.bucket === 'pending') return '未发生'
  if (postDeparture && row.detail.bucket === 'active' && row.detail.stage === 'shipped') return '未发生'
  return '未知'
}

function bucketLabel(bucket: ShipmentBucket): string {
  if (bucket === 'active') return '在途有效'
  if (bucket === 'pending') return '待发'
  if (bucket === 'closed') return '已关闭'
  return '状态未知'
}

function bucketBadgeClass(bucket: ShipmentBucket): string {
  if (bucket === 'active') return 'ie-badge--blue'
  if (bucket === 'pending') return 'ie-badge--info'
  if (bucket === 'closed') return 'ie-badge--slate'
  return 'ie-badge--amber'
}

function shipmentStageLabel(row: ShipmentEvidenceRow): string {
  const { bucket, stage } = row.detail
  if (bucket === 'pending') return '待发（未出运）'
  if (bucket === 'closed') return '已关闭'
  if (bucket === 'unknown') return '状态待核'
  if (stage === 'arrived') return '到仓待收'
  if (stage === 'shipped') return '已发未到仓'
  return '阶段待核'
}

function shipmentStageBadgeClass(row: ShipmentEvidenceRow): string {
  const { bucket, stage } = row.detail
  if (bucket === 'active' && (stage === 'arrived' || stage === 'shipped')) return 'ie-badge--blue'
  if (bucket === 'pending') return 'ie-badge--info'
  if (bucket === 'closed') return 'ie-badge--slate'
  return 'ie-badge--amber'
}

let mainController: AbortController | null = null
let lookupController: AbortController | null = null
let requestSeq = 0
let lookupSeq = 0
let cachedIdentity = ''
let copyTimer: ReturnType<typeof setTimeout> | null = null
let previousFocus: HTMLElement | null = null
let previousBodyOverflow: string | null = null

function requestDrawerEvidence(
  targetKind: InventoryEvidenceKind,
  targetPage: number,
  targetPageSize: number,
  signal: AbortSignal,
): Promise<InventoryEvidenceResponse> {
  const bySku = targetKind !== 'shipment' && effectiveGroupBy.value === 'sku'
  return fetchInventoryEvidence(
    bySku
      ? {
          sourceAccount: props.sourceAccount,
          groupBy: 'sku',
          sku: props.sku,
          kind: targetKind,
          page: targetPage,
          pageSize: targetPageSize,
        }
      : {
          sourceAccount: props.sourceAccount,
          warehouseId: props.warehouseId ?? undefined,
          groupBy: props.groupBy === 'warehouse' ? 'warehouse' : undefined,
          sku: props.sku,
          kind: targetKind,
          page: targetPage,
          pageSize: targetPageSize,
        },
    signal,
  )
}

function currentIdentityKey(): string {
  const whKey = effectiveGroupBy.value === 'sku' ? '' : (props.warehouseId ?? '')
  return `${props.sourceAccount}\0${effectiveGroupBy.value}\0${whKey}\0${props.sku}`
}

function abortRequests(): void {
  if (mainController) {
    mainController.abort()
    mainController = null
  }
  if (lookupController) {
    lookupController.abort()
    lookupController = null
  }
}

function isAuthError(err: ApiError): boolean {
  return err.status === 401 || err.code === LOGIN_REQUIRED
}

async function ensureDeliveryLookup(idKey: string): Promise<void> {
  if (isShipment.value || deliveryLookup.value !== null) return
  if (lookupController) lookupController.abort()
  const controller = new AbortController()
  lookupController = controller
  const ticket = ++lookupSeq
  try {
    const res = await requestDrawerEvidence('delivery', 1, 100, controller.signal)
    if (ticket !== lookupSeq || currentIdentityKey() !== idKey) return
    deliveryLookup.value = res as InventoryEvidenceResponse<PurchaseEvidenceRow>
    tabTotals.delivery = res.total
  } catch (caught) {
    if (ticket !== lookupSeq) return
    const apiErr = toApiError(caught)
    if (apiErr.kind === 'aborted') return
    if (isAuthError(apiErr)) {
      sessionExpired.value = true
      abortRequests()
    }
  } finally {
    if (ticket === lookupSeq) lookupController = null
  }
}

async function loadCurrentPage(refreshLookup = false): Promise<void> {
  if (mainController) mainController.abort()
  const controller = new AbortController()
  mainController = controller
  const ticket = ++requestSeq
  const idKey = currentIdentityKey()
  const targetKind: InventoryEvidenceKind = isShipment.value ? 'shipment' : activeTab.value

  if (refreshLookup && !isShipment.value) {
    deliveryLookup.value = null
  }

  phase.value = 'loading'
  error.value = null
  currentData.value = null

  try {
    const res = await requestDrawerEvidence(targetKind, page.value, pageSize.value, controller.signal)
    if (ticket !== requestSeq) return
    sessionExpired.value = false
    currentData.value = res
    if (targetKind !== 'shipment') {
      tabTotals[targetKind] = res.total
      if (targetKind === 'order' && page.value === 1) {
        orderLookup.value = res as InventoryEvidenceResponse<PurchaseEvidenceRow>
      }
      if (targetKind === 'delivery' && page.value === 1) {
        deliveryLookup.value = res as InventoryEvidenceResponse<PurchaseEvidenceRow>
      }
      if (targetKind === 'order') {
        void ensureDeliveryLookup(idKey)
      }
    }
    phase.value = 'success'
  } catch (caught) {
    if (ticket !== requestSeq) return
    const apiErr = toApiError(caught)
    if (apiErr.kind === 'aborted') return
    if (isAuthError(apiErr)) {
      sessionExpired.value = true
      abortRequests()
    }
    error.value = apiErr
    phase.value = 'error'
  } finally {
    if (ticket === requestSeq) mainController = null
  }
}

watch(
  () => [props.sourceAccount, effectiveGroupBy.value, props.warehouseId, props.sku, props.kind, props.documentCode] as const,
  ([, , , , nextKind, nextDoc]) => {
    const nextId = currentIdentityKey()
    if (nextId !== cachedIdentity) {
      cachedIdentity = nextId
      abortRequests()
      tabTotals.order = null
      tabTotals.plan = null
      tabTotals.delivery = null
      deliveryLookup.value = null
      orderLookup.value = null
      shipmentFilter.value = props.initialFilter ?? 'all'
    }
    focusedOrderLine.value = null
    focusedDocumentCode.value = nextDoc?.trim() ? nextDoc.trim() : null
    if (nextKind !== 'shipment') {
      activeTab.value = nextKind
    }
    page.value = 1
    void loadCurrentPage(false)
  },
  { immediate: true },
)

watch(
  () => props.initialFilter,
  (nextFilter) => {
    if (isShipment.value) shipmentFilter.value = nextFilter ?? 'all'
  },
)

function closeDrawer(): void {
  abortRequests()
  emit('close')
}

function reloadCurrent(): void {
  void loadCurrentPage(true)
}

function selectTab(nextTab: PurchaseEvidenceKind): void {
  if (activeTab.value === nextTab && phase.value !== 'error') return
  activeTab.value = nextTab
  page.value = 1
  focusedOrderLine.value = null
  void loadCurrentPage(false)
}

function changePage(nextPage: number): void {
  if (nextPage < 1 || nextPage > totalPages.value || nextPage === page.value || phase.value === 'loading') return
  page.value = nextPage
  void loadCurrentPage(false)
}

function onPageSizeChange(event: Event): void {
  const target = event.target as HTMLSelectElement | null
  const nextSize = Number(target?.value)
  if (!Number.isInteger(nextSize) || nextSize < 1 || nextSize > 100 || nextSize === pageSize.value) return
  pageSize.value = nextSize
  page.value = 1
  void loadCurrentPage(false)
}

function clearFocus(): void {
  focusedOrderLine.value = null
  focusedDocumentCode.value = null
}

function jumpToDeliveriesForOrder(orderRow: PurchaseEvidenceRow): void {
  if (!hasStableOrderLineKey(orderRow)) return
  focusedOrderLine.value = { poCode: orderRow.documentCode, poItemId: orderRow.lineId }
  focusedDocumentCode.value = null
  activeTab.value = 'delivery'
  page.value = 1
  void loadCurrentPage(false)
}

function jumpToOrderFromDelivery(deliveryRow: PurchaseEvidenceRow): void {
  const poCode = deliveryRow.detail.poCode
  if (!poCode) return
  if (deliveryRow.detail.poItemId !== null) {
    focusedOrderLine.value = { poCode, poItemId: deliveryRow.detail.poItemId }
    focusedDocumentCode.value = null
  } else {
    focusedOrderLine.value = null
    focusedDocumentCode.value = poCode
  }
  activeTab.value = 'order'
  page.value = 1
  void loadCurrentPage(false)
}

function jumpToPlanFromOrder(planCode: string): void {
  if (!planCode) return
  focusedOrderLine.value = null
  focusedDocumentCode.value = planCode
  activeTab.value = 'plan'
  page.value = 1
  void loadCurrentPage(false)
}

async function copyText(text: string, key: string): Promise<void> {
  if (!text || typeof navigator === 'undefined' || !navigator.clipboard) return
  try {
    await navigator.clipboard.writeText(text)
    copiedKey.value = key
    copyNotice.value = `已复制 ${text}`
    if (copyTimer !== null) clearTimeout(copyTimer)
    copyTimer = setTimeout(() => {
      copyTimer = null
      copiedKey.value = null
    }, 1800)
  } catch {
    copyNotice.value = '复制失败，请手动选中文本复制'
  }
}

function onTabKeydown(event: KeyboardEvent, index: number): void {
  if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return
  event.preventDefault()
  const dir = event.key === 'ArrowRight' ? 1 : -1
  const nextIndex = (index + dir + PURCHASE_TABS.length) % PURCHASE_TABS.length
  const nextTab = PURCHASE_TABS[nextIndex]
  if (!nextTab) return
  selectTab(nextTab.key)
  void nextTick(() => {
    tabBtnRefs.value[nextIndex]?.focus()
  })
}

function onSheetKeydown(event: KeyboardEvent): void {
  if (event.key === 'Escape') {
    event.stopPropagation()
    closeDrawer()
    return
  }
  if (event.key !== 'Tab' || !sheetRef.value || typeof document === 'undefined') return
  const focusable = Array.from(
    sheetRef.value.querySelectorAll<HTMLElement>(
      'button:not([disabled]), a[href], select:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])',
    ),
  )
  if (focusable.length === 0) return
  const first = focusable[0]!
  const last = focusable[focusable.length - 1]!
  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault()
    last.focus()
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault()
    first.focus()
  }
}

function onWindowKeydown(event: KeyboardEvent): void {
  if (event.key === 'Escape') {
    closeDrawer()
  }
}

const stopSessionListener = onSessionExpired(() => {
  sessionExpired.value = true
  abortRequests()
})

onMounted(() => {
  if (typeof document !== 'undefined') {
    if (document.activeElement instanceof HTMLElement) previousFocus = document.activeElement
    previousBodyOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
  }
  if (typeof window !== 'undefined') {
    window.addEventListener('keydown', onWindowKeydown)
  }
  void nextTick(() => {
    closeBtnRef.value?.focus({ preventScroll: true })
  })
})

onBeforeUnmount(() => {
  abortRequests()
  stopSessionListener()
  if (copyTimer !== null) {
    clearTimeout(copyTimer)
    copyTimer = null
  }
  if (typeof window !== 'undefined') {
    window.removeEventListener('keydown', onWindowKeydown)
  }
  if (typeof document !== 'undefined') {
    if (previousBodyOverflow !== null) document.body.style.overflow = previousBodyOverflow
    if (previousFocus && document.contains(previousFocus)) {
      previousFocus.focus({ preventScroll: true })
    }
    previousFocus = null
  }
})
</script>

<template>
  <Teleport to="body" :disabled="!canTeleport">
    <div class="ie-backdrop" aria-hidden="true" @click="closeDrawer" />
    <aside
      ref="sheetRef"
      class="ie-sheet"
      role="dialog"
      aria-modal="true"
      :aria-labelledby="titleId"
      @keydown="onSheetKeydown"
    >
      <header class="ie-head">
        <div class="ie-head__main">
          <h2 :id="titleId" class="ie-title">
            <span>{{ isShipment ? 'FBA 在途货件明细' : '国内库存单据明细' }}</span>
            <span class="ie-badge ie-badge--blue ie-code">{{ sku }}</span>
            <button
              type="button"
              class="ie-copy-btn"
              :class="{ 'is-copied': copiedKey === 'head-sku' }"
              :aria-label="`复制 SKU ${sku}`"
              @click="copyText(sku, 'head-sku')"
            >
              {{ copiedKey === 'head-sku' ? '已复制' : '复制 SKU' }}
            </button>
            <span class="ie-badge" :class="isSkuScope ? 'ie-badge--info' : 'ie-badge--slate'">
              {{ isShipment ? `授权仓 ${warehouseId ?? '—'}` : isSkuScope ? '按 SKU 汇总（跨仓含未分仓）' : `仓库 ${warehouseId ?? '—'}` }}
            </span>
            <span v-if="unitBadgeText" class="ie-badge" :class="resolvedUnit !== null ? 'ie-badge--blue' : 'ie-badge--amber'">
              {{ unitBadgeText }}
            </span>
          </h2>
        </div>
        <div class="ie-head__actions">
          <button
            type="button"
            class="ie-btn"
            :disabled="phase === 'loading' || sessionExpired"
            @click="reloadCurrent"
          >
            刷新
          </button>
          <button
            ref="closeBtnRef"
            type="button"
            class="ie-icon-close"
            aria-label="关闭单据明细抽屉"
            title="关闭"
            @click="closeDrawer"
          >
            ×
          </button>
        </div>
      </header>

      <div class="ie-body">
        <div v-if="sessionExpired" class="ie-state-box ie-state-box--auth" role="alert">
          <h3 class="ie-state-box__title">当前设备登录已过期或已被撤销，请重新登录</h3>
          <p class="ie-state-box__desc">当前登录会话已失效，单据明细读取已中止；重新登录后即可继续查看。</p>
          <div class="ie-state-box__actions">
            <a href="/login" class="ie-btn ie-btn--primary">去重新登录</a>
            <button type="button" class="ie-btn" @click="closeDrawer">关闭抽屉</button>
          </div>
        </div>

        <template v-else>
          <div v-if="hasUnitCaution" class="ie-notice ie-notice--amber" role="status">
            <span>{{
              isSkuScope
                ? '单位提示：该 SKU 跨仓存在多种原单位（大小写与名称均独立）或部分仓缺单位，不计算跨仓数值合计与差额；下方仅展示原始单据记录。'
                : '单位提示：当前库存行缺少单位记录，不参与分单位数量汇总或跨表差额计算；单据明细仅按原值展示。'
            }}</span>
          </div>

          <section v-if="recon" class="ie-recon" aria-label="库存与已观察单据对账摘要">
            <div class="ie-recon__head">
              <h3 class="ie-recon__title">
                {{
                  isShipment
                    ? '本仓在途对账摘要（ERP 在途 vs 活动货件已观察未收）'
                    : isSkuScope
                      ? 'SKU 跨仓对账摘要（ERP 订单量 vs 单据已观察未交）'
                      : '本仓订单对账摘要（ERP 订单量 vs 单据已观察未交）'
                }}
              </h3>
              <div class="ie-capsules">
                <span class="ie-badge" :class="reconStatusBadge.cls">{{ reconStatusBadge.text }}</span>
                <span class="ie-badge ie-badge--slate">仅已观察记录</span>
              </div>
            </div>
            <div class="ie-recon__grid">
              <div class="ie-recon__cell">
                <span class="ie-recon__label">{{ isShipment ? 'ERP 在途（已发货+入库中）' : 'ERP 采购订单量' }}</span>
                <div class="ie-recon__val">
                  <span v-if="recon.stockMissing" class="ie-unknown">无库存快照行</span>
                  <template v-else-if="recon.erpQuantity !== null">{{ formatQtyWithUnit(recon.erpQuantity) }}</template>
                  <span v-else-if="recon.unit === null && isSkuScope" class="ie-unknown">混合/缺单位不汇总</span>
                  <span v-else class="ie-unknown">未知</span>
                </div>
                <span class="ie-cell-sub">库存发布 {{ formatObserved(recon.stockAt) }}</span>
              </div>
              <div class="ie-recon__cell">
                <span class="ie-recon__label">{{ isShipment ? '活动货件已观察未收' : '单据已观察未交' }}</span>
                <div class="ie-recon__val">
                  <span v-if="!recon.stockMissing && recon.unit === null" class="ie-unknown">缺/混合单位不汇总</span>
                  <template v-else-if="recon.observedQuantity !== null">
                    <span>{{ formatQtyWithUnit(recon.observedQuantity) }}</span>
                    <span v-if="hasPartialRecon" class="ie-badge ie-badge--amber">部分观察</span>
                  </template>
                  <span v-else class="ie-unknown">{{ recon.evidenceRows === 0 ? '未知（无已观察单据）' : '未知 / 待核' }}</span>
                </div>
                <span class="ie-cell-sub">单据观察 {{ formatObserved(recon.evidenceAt) }}</span>
              </div>
              <div class="ie-recon__cell">
                <span class="ie-recon__label">待核正差额（ERP 高出 · 单列）</span>
                <div class="ie-recon__val">
                  <span v-if="recon.stockMissing" class="ie-unknown">无库存行不计差</span>
                  <span v-else-if="recon.unit === null" class="ie-unknown">单位不明不计差</span>
                  <span v-else-if="recon.positiveGap === null" class="ie-unknown">未知</span>
                  <span v-else-if="isPositiveDec(recon.positiveGap)" class="ie-badge ie-badge--rose">
                    待核 {{ formatQtyWithUnit(recon.positiveGap) }}
                  </span>
                  <span v-else class="ie-zero">0</span>
                </div>
                <span class="ie-cell-sub">{{
                  recon.observedQuantity === null && isPositiveDec(recon.positiveGap)
                    ? '缺观察值，保留 ERP 待核'
                    : hasPartialRecon
                      ? '含缺数单据行，差额未最终确定'
                      : '跨时点或未采单据待核，非直接认定实损'
                }}</span>
              </div>
              <div class="ie-recon__cell">
                <span class="ie-recon__label">单据超出量（独立单列 · 不抵扣）</span>
                <div class="ie-recon__val">
                  <span v-if="recon.stockMissing" class="ie-badge ie-badge--amber">
                    {{ recon.observedQuantity !== null ? `仅单据 ${formatQtyWithUnit(recon.observedQuantity)}` : '仅单据（数量未知）' }}
                  </span>
                  <span v-else-if="recon.unit === null" class="ie-unknown">单位不明不计差</span>
                  <span v-else-if="recon.excess === null" class="ie-unknown">未知</span>
                  <span v-else-if="isPositiveDec(recon.excess)" class="ie-badge ie-badge--indigo">
                    +{{ formatQtyWithUnit(recon.excess) }}
                  </span>
                  <span v-else class="ie-zero">0</span>
                </div>
                <span class="ie-cell-sub">独立列示，不抵消任何待核差额</span>
              </div>
            </div>
            <div v-if="recon.stockMissing || recon.unit !== null" class="ie-cell-sub">
              <template v-if="!isShipment">
                <span>订单分段观察：订购 <strong>{{ formatQty(recon.orderedQuantity) ?? '未知' }}</strong></span>
                <span>· 已交 <strong>{{ formatQty(recon.deliveredQuantity) ?? '未知' }}</strong></span>
                <span>· 单据未交 <strong>{{ formatQty(recon.undeliveredQuantity) ?? '未知' }}</strong></span>
                <span>· 已交未入库 <strong>{{ formatQty(recon.deliveredNotReceivedQuantity) ?? '未知' }}</strong></span>
                <span>· 已入库（历史流量，不加在库） <strong>{{ formatQty(recon.receivedQuantity) ?? '未知' }}</strong></span>
              </template>
              <template v-else>
                <span>货件分段观察：待发（不计未收） <strong>{{ formatQty(recon.pendingShipment) ?? '—' }}</strong></span>
                <span>· 已发未到 <strong>{{ formatQty(recon.shippedNotArrived) ?? '—' }}</strong></span>
                <span>· 到仓待收 <strong>{{ formatQty(recon.arrivedNotReceived) ?? '—' }}</strong></span>
                <span>· 阶段待核 <strong>{{ formatQty(recon.unknownStage) ?? '—' }}</strong></span>
                <span>· 活动超收 <strong>{{ isPositiveDec(recon.overReceived) ? `+${formatQty(recon.overReceived)}` : (formatQty(recon.overReceived) ?? '—') }}</strong></span>
                <span>· 已关短收 <strong>{{ formatQty(recon.closedShortage) ?? '—' }}</strong></span>
              </template>
            </div>
            <div class="ie-capsules">
              <span class="ie-badge ie-badge--slate">已观察 {{ recon.evidenceRows }} 行</span>
              <span v-if="recon.incompleteRows > 0" class="ie-badge ie-badge--amber">证据不完整 {{ recon.incompleteRows }} 行</span>
              <span v-if="recon.missingHeaderRows > 0" class="ie-badge ie-badge--amber">缺表头 {{ recon.missingHeaderRows }} 行</span>
              <span v-if="recon.unknownStatusRows > 0" class="ie-badge ie-badge--amber">状态待核 {{ recon.unknownStatusRows }} 行</span>
              <span v-if="recon.cancelledRows > 0" class="ie-badge ie-badge--slate">取消/作废 {{ recon.cancelledRows }} 行（已排除数量）</span>
              <span v-for="gap in reconGapLabels" :key="`rg:${gap}`" class="ie-badge ie-badge--amber">{{ gap }}</span>
            </div>
          </section>

          <template v-if="!isShipment">
            <div class="ie-kpi-grid">
              <div class="ie-kpi">
                <div class="ie-kpi__label">{{ originalLabel }}</div>
                <div class="ie-kpi__val">
                  <template v-if="formattedOriginal !== null">
                    {{ formattedOriginal }}<span v-if="resolvedUnit" class="ie-kpi__unit">{{ resolvedUnit }}</span>
                  </template>
                  <span v-else-if="hasOriginalProp && props.originalQuantity === null" class="ie-unknown">— 未知</span>
                  <span v-else class="ie-badge ie-badge--slate">未传入原表值</span>
                </div>
                <div class="ie-kpi__note">缺失不按 0 填，不倒减、不跨单位推算差额</div>
              </div>
              <div class="ie-kpi ie-kpi--note">
                <div class="ie-kpi__label">单据覆盖与观察时点</div>
                <div class="ie-kpi__val">仅已观察单据</div>
                <div class="ie-kpi__note">
                  {{
                    latestPageObservedAt
                      ? `本页最新观察 ${formatObserved(latestPageObservedAt)} · 不保证有效未结或完整覆盖`
                      : currentData?.coverage === 'observedOnly'
                        ? '仅涵盖已采集发布记录 · 空结果不证明无单据'
                        : '按需分页读取已发布观察记录'
                  }}
                </div>
              </div>
              <div
                class="ie-kpi"
                :class="currentData && currentData.unmappedRows > 0 ? 'ie-kpi--warn' : ''"
              >
                <div class="ie-kpi__label">同账号同 SKU 未分仓行数</div>
                <div class="ie-kpi__val">
                  <template v-if="currentData">{{ currentData.unmappedRows }} 行</template>
                  <span v-else class="ie-badge ie-badge--slate">读取中</span>
                </div>
                <div class="ie-kpi__note">
                  {{
                    isSkuScope
                      ? currentData && currentData.unmappedRows > 0
                        ? '已纳入下方 SKU 汇总明细，逐行标注「未分仓」'
                        : '当前分类下已观察单据行均已指派仓库'
                      : currentData && currentData.unmappedRows > 0
                        ? '缺有效仓库映射，不归入本单仓明细（按 SKU 汇总可见）'
                        : '未映射仓库的单据行不参与本单仓证据'
                  }}
                </div>
              </div>
            </div>

            <div class="ie-tabs" role="tablist" aria-label="国内库存单据分类">
              <button
                v-for="(tab, idx) in PURCHASE_TABS"
                :key="tab.key"
                :ref="(el) => { tabBtnRefs[idx] = el as HTMLButtonElement | null }"
                type="button"
                role="tab"
                class="ie-tab"
                :class="{ 'is-active': activeTab === tab.key }"
                :aria-selected="activeTab === tab.key ? 'true' : 'false'"
                @click="selectTab(tab.key)"
                @keydown="onTabKeydown($event, idx)"
              >
                <span>{{ tab.label }}</span>
                <span v-if="tabTotals[tab.key] !== null" class="ie-tab__cnt">{{ tabTotals[tab.key] }}</span>
              </button>
            </div>

            <div v-if="focusedOrderLine || focusedDocumentCode" class="ie-notice ie-notice--blue" role="status">
              <span v-if="focusedOrderLine">
                当前定位：采购单 <strong class="ie-code">{{ focusedOrderLine.poCode }}</strong> · 订单明细行
                <strong class="ie-code">{{ focusedOrderLine.poItemId }}</strong>
                <template v-if="activeTab === 'delivery' && currentData">
                  （本页匹配 {{ matchedDeliveryCountOnPage }} 批，共 {{ currentData.total }} 条分批交货记录）
                </template>
              </span>
              <span v-else>
                当前定位单号：<strong class="ie-code">{{ focusedDocumentCode }}</strong>
              </span>
              <div class="ie-capsules">
                <button
                  v-if="focusedOrderLine && activeTab === 'delivery'"
                  type="button"
                  class="ie-btn"
                  @click="selectTab('order')"
                >
                  ← 返回采购订单
                </button>
                <button type="button" class="ie-btn" @click="clearFocus">清除定位</button>
              </div>
            </div>
          </template>

          <template v-else>
            <div class="ie-kpi-grid ie-kpi-grid--four">
              <div class="ie-kpi">
                <div class="ie-kpi__label">{{ originalLabel }}</div>
                <div class="ie-kpi__val">
                  <span v-if="isStockMissing" class="ie-unknown">无库存快照行</span>
                  <template v-else-if="formattedOriginal !== null">
                    {{ formattedOriginal }}<span v-if="resolvedUnit" class="ie-kpi__unit">{{ resolvedUnit }}</span>
                  </template>
                  <span v-else-if="hasOriginalProp && props.originalQuantity === null" class="ie-unknown">— 未知</span>
                  <span v-else class="ie-badge ie-badge--slate">未传入原表值</span>
                </div>
                <div class="ie-kpi__note">ERP 在途与活动货件分属两套来源，不跨表相减定损</div>
              </div>
              <div class="ie-kpi" :class="shipmentSummary && shipmentSummary.missingActiveQuantities > 0 ? 'ie-kpi--warn' : ''">
                <div class="ie-kpi__label">在途有效未收合计（独立）</div>
                <div class="ie-kpi__val">
                  <template v-if="shipmentSummary">
                    <template v-if="shipmentSummary.inTransit !== null">
                      {{ formatQty(shipmentSummary.inTransit) }}<span v-if="resolvedUnit" class="ie-kpi__unit">{{ resolvedUnit }}</span>
                    </template>
                    <span v-else-if="shipmentSummary.active > 0" class="ie-unknown">未知</span>
                    <span v-else class="ie-zero">0（无活动行）</span>
                  </template>
                  <span v-else class="ie-badge ie-badge--slate">读取中</span>
                </div>
                <div class="ie-kpi__note">
                  {{
                    shipmentSummary && shipmentSummary.missingActiveQuantities > 0
                      ? `仅含已知在途有效行；另有 ${shipmentSummary.missingActiveQuantities} 行缺数（部分观察）`
                      : '仅汇总在途有效行，待发与已关闭不并入'
                  }}
                </div>
              </div>
              <div class="ie-kpi ie-kpi--excess">
                <div class="ie-kpi__label">在途超收合计（独立）</div>
                <div class="ie-kpi__val">
                  <template v-if="shipmentSummary">
                    <template v-if="shipmentSummary.overReceived !== null">
                      {{
                        isPositiveDec(shipmentSummary.overReceived)
                          ? `+${formatQty(shipmentSummary.overReceived)}`
                          : formatQty(shipmentSummary.overReceived)
                      }}<span v-if="resolvedUnit" class="ie-kpi__unit">{{ resolvedUnit }}</span>
                    </template>
                    <span v-else-if="shipmentSummary.active > 0" class="ie-unknown">未知</span>
                    <span v-else>—</span>
                  </template>
                  <span v-else class="ie-badge ie-badge--slate">读取中</span>
                </div>
                <div class="ie-kpi__note">超收独立列示，绝不抵消短收或未收数量</div>
              </div>
              <div class="ie-kpi" :class="currentData && currentData.unmappedRows > 0 ? 'ie-kpi--warn' : 'ie-kpi--note'">
                <div class="ie-kpi__label">观察覆盖与未归仓行数</div>
                <div class="ie-kpi__val">
                  <template v-if="currentData">未归仓 {{ currentData.unmappedRows }} 行</template>
                  <span v-else class="ie-badge ie-badge--slate">读取中</span>
                </div>
                <div class="ie-kpi__note">
                  {{
                    latestPageObservedAt
                      ? `本页最新观察 ${formatObserved(latestPageObservedAt)} · 仅已观察数据`
                      : currentData?.coverage === 'observedOnly'
                        ? '仅已观察数据 · 空结果不证明无在途'
                        : '仅限授权仓 21 / 22 / 37 / 38'
                  }}
                </div>
              </div>
            </div>

            <div v-if="shipmentSummary" class="ie-summary-strip">
              <div class="ie-capsules">
                <span class="ie-badge ie-badge--blue">在途有效 {{ shipmentSummary.active }} 行</span>
                <span class="ie-badge ie-badge--info">待发 {{ shipmentSummary.pending }} 行</span>
                <span class="ie-badge ie-badge--slate">已关闭 {{ shipmentSummary.closed }} 行</span>
                <span class="ie-badge" :class="shipmentSummary.unknown > 0 ? 'ie-badge--amber' : 'ie-badge--slate'">
                  状态未知 {{ shipmentSummary.unknown }} 行
                </span>
                <span
                  class="ie-badge"
                  :class="shipmentSummary.missingActiveQuantities > 0 ? 'ie-badge--rose' : 'ie-badge--slate'"
                >
                  在途缺数量 {{ shipmentSummary.missingActiveQuantities }} 行
                </span>
              </div>
              <div class="ie-cell-sub">
                说明：开始收货日仅表示开始收货，不等同全部收完；待发、活动未收与 ERP 在途严禁相加，缺失值永不按 0 展示。
              </div>
            </div>

            <div v-if="focusedDocumentCode" class="ie-notice ie-notice--blue" role="status">
              <span>当前定位单号：<strong class="ie-code">{{ focusedDocumentCode }}</strong></span>
              <button type="button" class="ie-btn" @click="clearFocus">清除定位</button>
            </div>
          </template>

          <div v-if="phase === 'loading'" class="ie-skeleton" role="status" aria-busy="true" aria-live="polite">
            <div class="ie-skeleton__head">
              <span class="ie-skeleton__dot" aria-hidden="true" />
              <span>正在按需加载单据明细…</span>
            </div>
            <div v-for="n in 4" :key="n" class="ie-skeleton__bar" aria-hidden="true" />
          </div>

          <div v-else-if="phase === 'error'" class="ie-state-box ie-state-box--error" role="alert">
            <h3 class="ie-state-box__title">{{ errorPresentation.title }}</h3>
            <p class="ie-state-box__desc">{{ errorPresentation.detail }}</p>
            <div class="ie-state-box__actions">
              <button type="button" class="ie-btn ie-btn--primary" @click="reloadCurrent">重试</button>
              <button type="button" class="ie-btn" @click="closeDrawer">关闭</button>
            </div>
          </div>

          <template v-else-if="currentData">
            <div v-if="currentData.rows.length === 0" class="ie-state-box" role="status">
              <h3 class="ie-state-box__title">{{ emptyTitle }}</h3>
              <p v-if="!isSkuScope && currentData.unmappedRows > 0" class="ie-state-box__desc">
                另有 {{ currentData.unmappedRows }} 行同账号同 SKU 单据因缺仓库映射未归入本仓。
              </p>
            </div>

            <template v-else-if="!isShipment">
              <div v-if="activeTab === 'order'" role="tabpanel" aria-label="采购订单明细">
                <div class="ie-table-card">
                  <div class="ie-table-scroll">
                    <table class="ie-table">
                      <thead>
                        <tr>
                          <th>采购单号 / 行键与归仓</th>
                          <th>供应商 / 创建日</th>
                          <th class="is-num">订购量</th>
                          <th class="is-num">已交量</th>
                          <th class="is-num">单据未交</th>
                          <th class="is-num">已交未入库</th>
                          <th class="is-num" title="历史入库流量，不再加到当前在库">已入库(历史)</th>
                          <th>交期 / 状态与观察时间</th>
                        </tr>
                      </thead>
                      <tbody>
                        <tr
                          v-for="row in purchaseRows"
                          :key="`${row.documentCode}:${row.lineId}`"
                          :class="{
                            'is-cancelled': isOrderCancelled(row),
                            'is-highlight': isPurchaseRowHighlighted(row),
                          }"
                        >
                          <td>
                            <div class="ie-cell-stack">
                              <div class="ie-code-row">
                                <span class="ie-code">{{ row.documentCode }}</span>
                                <button
                                  type="button"
                                  class="ie-copy-btn"
                                  :class="{ 'is-copied': copiedKey === `ord:${row.documentCode}:${row.lineId}` }"
                                  :aria-label="`复制采购单号 ${row.documentCode}`"
                                  @click="copyText(row.documentCode, `ord:${row.documentCode}:${row.lineId}`)"
                                >
                                  {{ copiedKey === `ord:${row.documentCode}:${row.lineId}` ? '已复制' : '复制' }}
                                </button>
                                <span class="ie-badge" :class="lineWarehouseBadge(row).cls">
                                  {{ lineWarehouseBadge(row).text }}
                                </span>
                              </div>
                              <div class="ie-code-row">
                                <span class="ie-line-key">{{ row.detail.linkOnly ? `关联线索 ${row.lineId}` : `订单行 ${row.lineId}` }}</span>
                                <span v-if="row.detail.documentId" class="ie-line-key">单据ID {{ row.detail.documentId }}</span>
                              </div>
                              <div v-if="row.detail.planCode" class="ie-code-row">
                                <button type="button" class="ie-link-btn" @click="jumpToPlanFromOrder(row.detail.planCode)">
                                  来源计划 {{ row.detail.planCode }} →
                                </button>
                              </div>
                              <div v-if="matchedDeliveriesForOrder(row).length > 0" class="ie-cell-stack">
                                <div>
                                  <button type="button" class="ie-link-btn" @click="jumpToDeliveriesForOrder(row)">
                                    看分批交货（{{
                                      deliveryLookupTruncated
                                        ? `已见 ${matchedDeliveriesForOrder(row).length} 批`
                                        : `${matchedDeliveriesForOrder(row).length} 批`
                                    }}）→
                                  </button>
                                </div>
                                <div class="ie-cell-sub">
                                  批次：{{ distinctBatchCodes(matchedDeliveriesForOrder(row)).join('、') }}
                                </div>
                              </div>
                              <div v-else-if="hasStableOrderLineKey(row) && deliveryLookupTruncated" class="ie-cell-sub">
                                前 {{ deliveryLookup?.rows.length }} 条交货未命中该行（共 {{ deliveryLookup?.total }} 条）
                              </div>
                              <div v-if="hasDistinctLegacyOrderBalance(row)" class="ie-cell-sub">
                                原字段余量/未入库：{{ formatQty(row.detail.balanceQuantity) ?? '未知' }} /
                                {{ formatQty(row.detail.unInboundQuantity) ?? '未知' }}
                              </div>
                            </div>
                          </td>
                          <td>
                            <div class="ie-cell-stack">
                              <span>{{
                                row.detail.supplierName ??
                                row.detail.supplierCode ??
                                (row.detail.missingHeader || row.detail.linkOnly ? '未知（缺表头）' : '—')
                              }}</span>
                              <span class="ie-cell-sub">
                                创建 {{ row.detail.createdAt ? formatDateText(row.detail.createdAt) : '日期未知' }}
                              </span>
                              <span v-if="row.detail.batchCode" class="ie-cell-sub">批次 {{ row.detail.batchCode }}</span>
                            </div>
                          </td>
                          <td class="is-num">
                            <span v-if="isZeroDec(row.detail.orderedQuantity)" class="ie-zero">0</span>
                            <strong v-else-if="formatQty(row.detail.orderedQuantity) !== null">
                              {{ formatQty(row.detail.orderedQuantity) }}
                            </strong>
                            <span v-else class="ie-unknown">未知</span>
                          </td>
                          <td class="is-num">
                            <span v-if="isZeroDec(row.detail.deliveredQuantity)" class="ie-zero">0</span>
                            <template v-else-if="formatQty(row.detail.deliveredQuantity) !== null">
                              {{ formatQty(row.detail.deliveredQuantity) }}
                            </template>
                            <span v-else class="ie-unknown">未知</span>
                          </td>
                          <td class="is-num">
                            <span v-if="isZeroDec(row.detail.undeliveredQuantity)" class="ie-zero">0</span>
                            <strong v-else-if="formatQty(row.detail.undeliveredQuantity) !== null">
                              {{ formatQty(row.detail.undeliveredQuantity) }}
                            </strong>
                            <span v-else class="ie-unknown">未知</span>
                          </td>
                          <td class="is-num">
                            <span v-if="isPositiveDec(row.detail.deliveredNotReceivedQuantity)" class="ie-badge ie-badge--amber">
                              {{ formatQty(row.detail.deliveredNotReceivedQuantity) }}
                            </span>
                            <span v-else-if="isZeroDec(row.detail.deliveredNotReceivedQuantity)" class="ie-zero">0</span>
                            <template v-else-if="formatQty(row.detail.deliveredNotReceivedQuantity) !== null">
                              {{ formatQty(row.detail.deliveredNotReceivedQuantity) }}
                            </template>
                            <span v-else class="ie-unknown">未知</span>
                          </td>
                          <td class="is-num">
                            <span v-if="isZeroDec(row.detail.receivedQuantity)" class="ie-zero">0</span>
                            <template v-else-if="formatQty(row.detail.receivedQuantity) !== null">
                              {{ formatQty(row.detail.receivedQuantity) }}
                            </template>
                            <span v-else class="ie-unknown">未知</span>
                          </td>
                          <td>
                            <div class="ie-cell-stack">
                              <div class="ie-capsules">
                                <span class="ie-badge" :class="purchaseStatusBadge(row).cls">
                                  {{ purchaseStatusBadge(row).text }}
                                </span>
                                <span
                                  v-if="orderLineStatusBadge(row)"
                                  class="ie-badge"
                                  :class="orderLineStatusBadge(row)!.cls"
                                >
                                  {{ orderLineStatusBadge(row)!.text }}
                                </span>
                                <span v-for="gap in purchaseRowGaps(row)" :key="gap" class="ie-badge ie-badge--amber">
                                  {{ gap }}
                                </span>
                              </div>
                              <div class="ie-cell-sub">
                                <span>
                                  预计交期 {{ row.detail.expectDeliveryDate ? formatDateText(row.detail.expectDeliveryDate) : '未知' }}
                                </span>
                                <span v-if="row.detail.planExpectDeliveryDate">
                                  计划 {{ formatDateText(row.detail.planExpectDeliveryDate) }}
                                </span>
                                <span v-if="row.detail.delayExpectDeliveryDate">
                                  延期 {{ formatDateText(row.detail.delayExpectDeliveryDate) }}
                                </span>
                              </div>
                              <div class="ie-cell-sub">观察 {{ formatObserved(row.observedAt) }}</div>
                            </div>
                          </td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                </div>

                <div class="ie-cards">
                  <div
                    v-for="row in purchaseRows"
                    :key="`m-ord:${row.documentCode}:${row.lineId}`"
                    class="ie-card"
                    :class="{
                      'is-cancelled': isOrderCancelled(row),
                      'is-highlight': isPurchaseRowHighlighted(row),
                    }"
                  >
                    <div class="ie-card__top">
                      <div class="ie-code-row">
                        <span class="ie-code">{{ row.documentCode }}</span>
                        <span class="ie-line-key">{{ row.detail.linkOnly ? `关联线索 ${row.lineId}` : `订单行 ${row.lineId}` }}</span>
                        <button
                          type="button"
                          class="ie-copy-btn"
                          :class="{ 'is-copied': copiedKey === `m-ord:${row.documentCode}:${row.lineId}` }"
                          @click="copyText(row.documentCode, `m-ord:${row.documentCode}:${row.lineId}`)"
                        >
                          {{ copiedKey === `m-ord:${row.documentCode}:${row.lineId}` ? '已复制' : '复制' }}
                        </button>
                      </div>
                      <div class="ie-capsules">
                        <span class="ie-badge" :class="lineWarehouseBadge(row).cls">
                          {{ lineWarehouseBadge(row).text }}
                        </span>
                        <span class="ie-badge" :class="purchaseStatusBadge(row).cls">
                          {{ purchaseStatusBadge(row).text }}
                        </span>
                        <span
                          v-if="orderLineStatusBadge(row)"
                          class="ie-badge"
                          :class="orderLineStatusBadge(row)!.cls"
                        >
                          {{ orderLineStatusBadge(row)!.text }}
                        </span>
                      </div>
                    </div>
                    <div class="ie-card__nums">
                      <div>
                        <span class="ie-card__num-label">订购量</span>
                        <span v-if="isZeroDec(row.detail.orderedQuantity)" class="ie-zero">0</span>
                        <span v-else-if="formatQty(row.detail.orderedQuantity) !== null" class="ie-card__num-val">
                          {{ formatQty(row.detail.orderedQuantity) }}
                        </span>
                        <span v-else class="ie-unknown">未知</span>
                      </div>
                      <div>
                        <span class="ie-card__num-label">单据未交 / 已交未入库</span>
                        <span class="ie-card__num-val">
                          {{ formatQty(row.detail.undeliveredQuantity) ?? '未知' }} /
                          {{ formatQty(row.detail.deliveredNotReceivedQuantity) ?? '未知' }}
                        </span>
                      </div>
                      <div>
                        <span class="ie-card__num-label">已交 / 已入库(历史)</span>
                        <span class="ie-card__num-val">
                          {{ formatQty(row.detail.deliveredQuantity) ?? '未知' }} /
                          {{ formatQty(row.detail.receivedQuantity) ?? '未知' }}
                        </span>
                      </div>
                    </div>
                    <div class="ie-card__foot">
                      <span>
                        供应商：{{
                          row.detail.supplierName ??
                          row.detail.supplierCode ??
                          (row.detail.missingHeader || row.detail.linkOnly ? '未知（缺表头）' : '—')
                        }}
                      </span>
                      <span>创建：{{ row.detail.createdAt ? formatDateText(row.detail.createdAt) : '未知' }}</span>
                      <span>交期：{{ row.detail.expectDeliveryDate ? formatDateText(row.detail.expectDeliveryDate) : '未知' }}</span>
                      <span>观察：{{ formatObserved(row.observedAt) }}</span>
                    </div>
                    <div class="ie-capsules">
                      <span v-if="!hasStableOrderLineKey(row) && !row.detail.linkOnly" class="ie-badge ie-badge--amber">
                        临时行键 · 不按 SKU 推断交货
                      </span>
                      <button
                        v-if="row.detail.planCode"
                        type="button"
                        class="ie-link-btn"
                        @click="jumpToPlanFromOrder(row.detail.planCode)"
                      >
                        来源计划 {{ row.detail.planCode }} →
                      </button>
                      <button
                        v-if="matchedDeliveriesForOrder(row).length > 0"
                        type="button"
                        class="ie-link-btn"
                        @click="jumpToDeliveriesForOrder(row)"
                      >
                        看分批交货（{{
                          deliveryLookupTruncated
                            ? `已见 ${matchedDeliveriesForOrder(row).length} 批`
                            : `${matchedDeliveriesForOrder(row).length} 批`
                        }}）→
                      </button>
                      <span v-for="gap in purchaseRowGaps(row)" :key="gap" class="ie-badge ie-badge--amber">{{ gap }}</span>
                    </div>
                  </div>
                </div>
              </div>

              <div v-else-if="activeTab === 'plan'" role="tabpanel" aria-label="采购计划明细">
                <div class="ie-table-card">
                  <div class="ie-table-scroll">
                    <table class="ie-table">
                      <thead>
                        <tr>
                          <th>计划单号 / 行键与归仓</th>
                          <th class="is-num">计划数量</th>
                          <th class="is-num">已转单量</th>
                          <th class="is-num">待转单量</th>
                          <th>创建日 / 计划交期</th>
                          <th>状态与观察时间</th>
                        </tr>
                      </thead>
                      <tbody>
                        <tr
                          v-for="row in purchaseRows"
                          :key="`${row.documentCode}:${row.lineId}`"
                          :class="{
                            'is-cancelled': isOrderCancelled(row),
                            'is-highlight': isPurchaseRowHighlighted(row),
                          }"
                        >
                          <td>
                            <div class="ie-cell-stack">
                              <div class="ie-code-row">
                                <span class="ie-code">{{ row.documentCode }}</span>
                                <button
                                  type="button"
                                  class="ie-copy-btn"
                                  :class="{ 'is-copied': copiedKey === `pln:${row.documentCode}:${row.lineId}` }"
                                  @click="copyText(row.documentCode, `pln:${row.documentCode}:${row.lineId}`)"
                                >
                                  {{ copiedKey === `pln:${row.documentCode}:${row.lineId}` ? '已复制' : '复制' }}
                                </button>
                                <span class="ie-badge" :class="lineWarehouseBadge(row).cls">
                                  {{ lineWarehouseBadge(row).text }}
                                </span>
                              </div>
                              <div class="ie-code-row">
                                <span class="ie-line-key">计划行 {{ row.lineId }}</span>
                                <span v-if="row.detail.documentId" class="ie-line-key">单据ID {{ row.detail.documentId }}</span>
                              </div>
                              <div v-if="row.detail.supplierName || row.detail.supplierCode" class="ie-cell-sub">
                                供应商：{{ row.detail.supplierName ?? row.detail.supplierCode }}
                              </div>
                            </div>
                          </td>
                          <td class="is-num">
                            <span v-if="isZeroDec(row.detail.planQuantity)" class="ie-zero">0</span>
                            <strong v-else-if="formatQty(row.detail.planQuantity) !== null">
                              {{ formatQty(row.detail.planQuantity) }}
                            </strong>
                            <span v-else class="ie-unknown">未知</span>
                          </td>
                          <td class="is-num">
                            <template v-if="formatQty(row.detail.convertedQuantity) !== null">
                              {{ formatQty(row.detail.convertedQuantity) }}
                            </template>
                            <span v-else class="ie-unknown">未知（无可靠字段）</span>
                          </td>
                          <td class="is-num">
                            <template v-if="formatQty(row.detail.unconvertedQuantity) !== null">
                              {{ formatQty(row.detail.unconvertedQuantity) }}
                            </template>
                            <span v-else class="ie-unknown">未知（不倒减）</span>
                          </td>
                          <td>
                            <div class="ie-cell-stack">
                              <span>
                                预计交期
                                {{
                                  row.detail.expectDeliveryDate || row.detail.planExpectDeliveryDate
                                    ? formatDateText(row.detail.expectDeliveryDate ?? row.detail.planExpectDeliveryDate)
                                    : '未知'
                                }}
                              </span>
                              <span class="ie-cell-sub">
                                创建 {{ row.detail.createdAt ? formatDateText(row.detail.createdAt) : '日期未知' }}
                              </span>
                            </div>
                          </td>
                          <td>
                            <div class="ie-cell-stack">
                              <div class="ie-capsules">
                                <span class="ie-badge" :class="purchaseStatusBadge(row).cls">
                                  {{ purchaseStatusBadge(row).text }}
                                </span>
                                <span v-for="gap in purchaseRowGaps(row)" :key="gap" class="ie-badge ie-badge--amber">
                                  {{ gap }}
                                </span>
                              </div>
                              <div class="ie-cell-sub">观察 {{ formatObserved(row.observedAt) }}</div>
                            </div>
                          </td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                </div>

                <div class="ie-cards">
                  <div
                    v-for="row in purchaseRows"
                    :key="`m-pln:${row.documentCode}:${row.lineId}`"
                    class="ie-card"
                    :class="{
                      'is-cancelled': isOrderCancelled(row),
                      'is-highlight': isPurchaseRowHighlighted(row),
                    }"
                  >
                    <div class="ie-card__top">
                      <div class="ie-code-row">
                        <span class="ie-code">{{ row.documentCode }}</span>
                        <span class="ie-line-key">计划行 {{ row.lineId }}</span>
                        <button
                          type="button"
                          class="ie-copy-btn"
                          :class="{ 'is-copied': copiedKey === `m-pln:${row.documentCode}:${row.lineId}` }"
                          @click="copyText(row.documentCode, `m-pln:${row.documentCode}:${row.lineId}`)"
                        >
                          {{ copiedKey === `m-pln:${row.documentCode}:${row.lineId}` ? '已复制' : '复制' }}
                        </button>
                      </div>
                      <div class="ie-capsules">
                        <span class="ie-badge" :class="lineWarehouseBadge(row).cls">
                          {{ lineWarehouseBadge(row).text }}
                        </span>
                        <span class="ie-badge" :class="purchaseStatusBadge(row).cls">
                          {{ purchaseStatusBadge(row).text }}
                        </span>
                      </div>
                    </div>
                    <div class="ie-card__nums">
                      <div>
                        <span class="ie-card__num-label">计划数量</span>
                        <span v-if="isZeroDec(row.detail.planQuantity)" class="ie-zero">0</span>
                        <span v-else-if="formatQty(row.detail.planQuantity) !== null" class="ie-card__num-val">
                          {{ formatQty(row.detail.planQuantity) }}
                        </span>
                        <span v-else class="ie-unknown">未知</span>
                      </div>
                      <div>
                        <span class="ie-card__num-label">已转 / 待转单量</span>
                        <span class="ie-unknown">均未知（不倒减）</span>
                      </div>
                      <div>
                        <span class="ie-card__num-label">预计交期</span>
                        <span class="ie-card__num-val">
                          {{
                            row.detail.expectDeliveryDate || row.detail.planExpectDeliveryDate
                              ? formatDateText(row.detail.expectDeliveryDate ?? row.detail.planExpectDeliveryDate)
                              : '未知'
                          }}
                        </span>
                      </div>
                    </div>
                    <div class="ie-card__foot">
                      <span>创建：{{ row.detail.createdAt ? formatDateText(row.detail.createdAt) : '未知' }}</span>
                      <span>观察：{{ formatObserved(row.observedAt) }}</span>
                    </div>
                    <div v-if="purchaseRowGaps(row).length > 0" class="ie-capsules">
                      <span v-for="gap in purchaseRowGaps(row)" :key="gap" class="ie-badge ie-badge--amber">{{ gap }}</span>
                    </div>
                  </div>
                </div>
              </div>

              <div v-else role="tabpanel" aria-label="分批交货明细">
                <div class="ie-table-card">
                  <div class="ie-table-scroll">
                    <table class="ie-table">
                      <thead>
                        <tr>
                          <th>交货批次 / 行键与归仓</th>
                          <th>关联采购单 / 订单行键</th>
                          <th>交货 / 发运日</th>
                          <th class="is-num">实交数量</th>
                          <th class="is-num">入库数量</th>
                          <th>入库日期</th>
                          <th>状态与核对标注</th>
                        </tr>
                      </thead>
                      <tbody>
                        <tr
                          v-for="row in purchaseRows"
                          :key="`${row.documentCode}:${row.lineId}`"
                          :class="{
                            'is-cancelled': isOrderCancelled(row),
                            'is-highlight': isPurchaseRowHighlighted(row),
                          }"
                        >
                          <td>
                            <div class="ie-cell-stack">
                              <div class="ie-code-row">
                                <span class="ie-code">{{ row.documentCode }}</span>
                                <button
                                  type="button"
                                  class="ie-copy-btn"
                                  :class="{ 'is-copied': copiedKey === `dlv:${row.documentCode}:${row.lineId}` }"
                                  @click="copyText(row.documentCode, `dlv:${row.documentCode}:${row.lineId}`)"
                                >
                                  {{ copiedKey === `dlv:${row.documentCode}:${row.lineId}` ? '已复制' : '复制' }}
                                </button>
                                <span class="ie-badge" :class="lineWarehouseBadge(row).cls">
                                  {{ lineWarehouseBadge(row).text }}
                                </span>
                              </div>
                              <div class="ie-code-row">
                                <span class="ie-line-key">交货行 {{ row.lineId }}</span>
                                <span
                                  v-if="row.detail.deliveryCode && row.detail.deliveryCode !== row.documentCode"
                                  class="ie-line-key"
                                >
                                  送货单 {{ row.detail.deliveryCode }}
                                </span>
                                <span v-if="splitBatchCountForDelivery(row) > 1" class="ie-badge ie-badge--blue">
                                  同订单行分批（本页 {{ splitBatchCountForDelivery(row) }} 批）
                                </span>
                              </div>
                              <div v-if="row.detail.planCode" class="ie-code-row">
                                <button type="button" class="ie-link-btn" @click="jumpToPlanFromOrder(row.detail.planCode)">
                                  来源计划 {{ row.detail.planCode }} →
                                </button>
                              </div>
                            </div>
                          </td>
                          <td>
                            <div class="ie-cell-stack">
                              <div v-if="row.detail.poCode" class="ie-code-row">
                                <button type="button" class="ie-link-btn" @click="jumpToOrderFromDelivery(row)">
                                  {{ row.detail.poCode }} →
                                </button>
                              </div>
                              <span v-else class="ie-unknown">未关联采购单</span>
                              <div class="ie-code-row">
                                <span v-if="row.detail.poItemId !== null" class="ie-line-key">
                                  订单行 {{ row.detail.poItemId }}
                                </span>
                                <span v-else class="ie-badge ie-badge--amber">缺订单行号（不按 SKU 归并）</span>
                                <span v-if="isUnmatchedDeliveryOrderLine(row)" class="ie-badge ie-badge--amber">
                                  未命中当前订单行
                                </span>
                              </div>
                            </div>
                          </td>
                          <td>
                            <div class="ie-cell-stack">
                              <span>{{ row.detail.deliveryDate ? formatDateText(row.detail.deliveryDate) : '日期未知' }}</span>
                              <span v-if="row.detail.shipmentDate" class="ie-cell-sub">
                                发运 {{ formatDateText(row.detail.shipmentDate) }}
                              </span>
                            </div>
                          </td>
                          <td class="is-num">
                            <span v-if="isZeroDec(row.detail.deliveredQuantity)" class="ie-zero">0</span>
                            <strong v-else-if="formatQty(row.detail.deliveredQuantity) !== null">
                              {{ formatQty(row.detail.deliveredQuantity) }}
                            </strong>
                            <span v-else class="ie-unknown">未知</span>
                          </td>
                          <td class="is-num">
                            <span v-if="isZeroDec(row.detail.receivedQuantity)" class="ie-zero">0</span>
                            <strong v-else-if="formatQty(row.detail.receivedQuantity) !== null">
                              {{ formatQty(row.detail.receivedQuantity) }}
                            </strong>
                            <span v-else class="ie-unknown">未知</span>
                          </td>
                          <td>
                            <span v-if="row.detail.receiptDate">{{ formatDateText(row.detail.receiptDate) }}</span>
                            <span v-else class="ie-unknown">入库日未知</span>
                          </td>
                          <td>
                            <div class="ie-cell-stack">
                              <div class="ie-capsules">
                                <span v-if="isPartialDeliveryReceipt(row)" class="ie-badge ie-badge--amber">已交未全入库</span>
                                <span class="ie-badge" :class="purchaseStatusBadge(row).cls">
                                  {{ purchaseStatusBadge(row).text }}
                                </span>
                                <span v-for="gap in purchaseRowGaps(row)" :key="gap" class="ie-badge ie-badge--amber">
                                  {{ gap }}
                                </span>
                              </div>
                              <div class="ie-cell-sub">观察 {{ formatObserved(row.observedAt) }}</div>
                            </div>
                          </td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                </div>

                <div class="ie-cards">
                  <div
                    v-for="row in purchaseRows"
                    :key="`m-dlv:${row.documentCode}:${row.lineId}`"
                    class="ie-card"
                    :class="{
                      'is-cancelled': isOrderCancelled(row),
                      'is-highlight': isPurchaseRowHighlighted(row),
                    }"
                  >
                    <div class="ie-card__top">
                      <div class="ie-code-row">
                        <span class="ie-code">{{ row.documentCode }}</span>
                        <span class="ie-line-key">交货行 {{ row.lineId }}</span>
                        <button
                          type="button"
                          class="ie-copy-btn"
                          :class="{ 'is-copied': copiedKey === `m-dlv:${row.documentCode}:${row.lineId}` }"
                          @click="copyText(row.documentCode, `m-dlv:${row.documentCode}:${row.lineId}`)"
                        >
                          {{ copiedKey === `m-dlv:${row.documentCode}:${row.lineId}` ? '已复制' : '复制' }}
                        </button>
                      </div>
                      <div class="ie-capsules">
                        <span class="ie-badge" :class="lineWarehouseBadge(row).cls">
                          {{ lineWarehouseBadge(row).text }}
                        </span>
                        <span v-if="isPartialDeliveryReceipt(row)" class="ie-badge ie-badge--amber">已交未全入库</span>
                        <span class="ie-badge" :class="purchaseStatusBadge(row).cls">
                          {{ purchaseStatusBadge(row).text }}
                        </span>
                      </div>
                    </div>
                    <div class="ie-card__nums">
                      <div>
                        <span class="ie-card__num-label">实交数量</span>
                        <span v-if="isZeroDec(row.detail.deliveredQuantity)" class="ie-zero">0</span>
                        <span v-else-if="formatQty(row.detail.deliveredQuantity) !== null" class="ie-card__num-val">
                          {{ formatQty(row.detail.deliveredQuantity) }}
                        </span>
                        <span v-else class="ie-unknown">未知</span>
                      </div>
                      <div>
                        <span class="ie-card__num-label">入库数量</span>
                        <span v-if="isZeroDec(row.detail.receivedQuantity)" class="ie-zero">0</span>
                        <span v-else-if="formatQty(row.detail.receivedQuantity) !== null" class="ie-card__num-val">
                          {{ formatQty(row.detail.receivedQuantity) }}
                        </span>
                        <span v-else class="ie-unknown">未知</span>
                      </div>
                      <div>
                        <span class="ie-card__num-label">交货日期</span>
                        <span class="ie-card__num-val">
                          {{ row.detail.deliveryDate ? formatDateText(row.detail.deliveryDate) : '未知' }}
                        </span>
                      </div>
                    </div>
                    <div class="ie-card__foot">
                      <span>入库日：{{ row.detail.receiptDate ? formatDateText(row.detail.receiptDate) : '未知' }}</span>
                      <span>观察：{{ formatObserved(row.observedAt) }}</span>
                    </div>
                    <div class="ie-capsules">
                      <button
                        v-if="row.detail.poCode"
                        type="button"
                        class="ie-link-btn"
                        @click="jumpToOrderFromDelivery(row)"
                      >
                        采购单 {{ row.detail.poCode }} →
                      </button>
                      <button
                        v-if="row.detail.planCode"
                        type="button"
                        class="ie-link-btn"
                        @click="jumpToPlanFromOrder(row.detail.planCode)"
                      >
                        来源计划 {{ row.detail.planCode }} →
                      </button>
                      <span v-if="row.detail.poItemId !== null" class="ie-line-key">订单行 {{ row.detail.poItemId }}</span>
                      <span v-else class="ie-badge ie-badge--amber">缺订单行号（不按 SKU 归并）</span>
                      <span v-if="splitBatchCountForDelivery(row) > 1" class="ie-badge ie-badge--blue">
                        同订单行分批（本页 {{ splitBatchCountForDelivery(row) }} 批）
                      </span>
                      <span v-if="isUnmatchedDeliveryOrderLine(row)" class="ie-badge ie-badge--amber">未命中当前订单行</span>
                      <span v-for="gap in purchaseRowGaps(row)" :key="gap" class="ie-badge ie-badge--amber">{{ gap }}</span>
                    </div>
                  </div>
                </div>
              </div>
            </template>

            <template v-else>
              <div class="ie-filter-row">
                <div class="ie-filter-pills" role="group" aria-label="本页货件筛选">
                  <button
                    v-for="opt in SHIPMENT_FILTERS"
                    :key="opt.key"
                    type="button"
                    class="ie-pill"
                    :class="{ 'is-active': shipmentFilter === opt.key }"
                    @click="shipmentFilter = opt.key"
                  >
                    {{ opt.label }}
                  </button>
                </div>
                <span v-if="currentData.total > currentData.rows.length" class="ie-cell-sub">
                  筛选作用于本页 {{ currentData.rows.length }} 条（全部共 {{ currentData.total }} 条）
                </span>
              </div>

              <div v-if="filteredShipmentRows.length === 0" class="ie-state-box" role="status">
                <h3 class="ie-state-box__title">本页当前筛选条件下暂无匹配货件</h3>
                <p class="ie-state-box__desc">可切换回「全部」查看本页已加载货件，或翻页继续核对。</p>
              </div>

              <template v-else>
                <div class="ie-table-card">
                  <div class="ie-table-scroll">
                    <table class="ie-table">
                      <thead>
                        <tr>
                          <th>货件编号 / 明细行键 / 关联发货单</th>
                          <th>状态分桶与阶段</th>
                          <th class="is-num">申报</th>
                          <th class="is-num">实收</th>
                          <th class="is-num">未收 / 短收</th>
                          <th class="is-num">超收（独立）</th>
                          <th>关键时间与观察记录</th>
                        </tr>
                      </thead>
                      <tbody>
                        <tr
                          v-for="row in filteredShipmentRows"
                          :key="`${row.documentCode}:${row.lineId}`"
                          :class="{ 'is-highlight': isShipmentRowHighlighted(row) }"
                        >
                          <td>
                            <div class="ie-cell-stack">
                              <div class="ie-code-row">
                                <span class="ie-code">{{ row.documentCode }}</span>
                                <button
                                  type="button"
                                  class="ie-copy-btn"
                                  :class="{ 'is-copied': copiedKey === `shp:${row.documentCode}:${row.lineId}` }"
                                  @click="copyText(row.documentCode, `shp:${row.documentCode}:${row.lineId}`)"
                                >
                                  {{ copiedKey === `shp:${row.documentCode}:${row.lineId}` ? '已复制' : '复制' }}
                                </button>
                              </div>
                              <div class="ie-code-row">
                                <span class="ie-line-key">货件行 {{ row.lineId }}</span>
                                <span v-if="row.detail.deliveryCode" class="ie-line-key">
                                  发货单 {{ row.detail.deliveryCode }}
                                </span>
                              </div>
                            </div>
                          </td>
                          <td>
                            <div class="ie-cell-stack">
                              <div class="ie-capsules">
                                <span class="ie-badge" :class="bucketBadgeClass(row.detail.bucket)">
                                  {{ bucketLabel(row.detail.bucket) }}
                                </span>
                                <span class="ie-badge" :class="shipmentStageBadgeClass(row)">
                                  {{ shipmentStageLabel(row) }}
                                </span>
                              </div>
                              <div class="ie-capsules">
                                <span class="ie-line-key">原状态：{{ row.detail.status ?? '缺失' }}</span>
                                <span
                                  v-if="row.detail.bucket === 'closed' && isPositiveDec(row.detail.closedShortage)"
                                  class="ie-badge ie-badge--rose"
                                >
                                  已关闭仍有差额
                                </span>
                                <span v-for="gap in shipmentRowGaps(row)" :key="gap" class="ie-badge ie-badge--amber">
                                  {{ gap }}
                                </span>
                              </div>
                            </div>
                          </td>
                          <td class="is-num">
                            <template v-if="formatQty(row.detail.quantityShipped) !== null">
                              {{ formatQty(row.detail.quantityShipped) }}
                            </template>
                            <span v-else class="ie-unknown">未知</span>
                          </td>
                          <td class="is-num">
                            <template v-if="formatQty(row.detail.quantityReceived) !== null">
                              {{ formatQty(row.detail.quantityReceived) }}
                            </template>
                            <span v-else class="ie-unknown">未知</span>
                          </td>
                          <td class="is-num">
                            <template v-if="row.detail.bucket === 'active'">
                              <strong v-if="formatQty(row.detail.inTransit) !== null">
                                {{ formatQty(row.detail.inTransit) }}
                              </strong>
                              <span v-else class="ie-unknown">未知</span>
                            </template>
                            <template v-else-if="row.detail.bucket === 'closed'">
                              <span v-if="row.detail.closedShortage === null" class="ie-unknown">未知</span>
                              <span v-else-if="isPositiveDec(row.detail.closedShortage)" class="ie-badge ie-badge--rose">
                                短收 {{ formatQty(row.detail.closedShortage) }}
                              </span>
                              <span v-else>0</span>
                            </template>
                            <span v-else>—</span>
                          </td>
                          <td class="is-num">
                            <template v-if="row.detail.bucket === 'active'">
                              <span v-if="row.detail.overReceived === null" class="ie-unknown">未知</span>
                              <span v-else-if="isPositiveDec(row.detail.overReceived)" class="ie-badge ie-badge--indigo">
                                +{{ formatQty(row.detail.overReceived) }}
                              </span>
                              <span v-else>—</span>
                            </template>
                            <template v-else-if="row.detail.bucket === 'closed'">
                              <span v-if="row.detail.closedOverReceived === null" class="ie-unknown">未知</span>
                              <span
                                v-else-if="isPositiveDec(row.detail.closedOverReceived)"
                                class="ie-badge ie-badge--indigo"
                              >
                                已关 +{{ formatQty(row.detail.closedOverReceived) }}
                              </span>
                              <span v-else>—</span>
                            </template>
                            <span v-else>—</span>
                          </td>
                          <td>
                            <div class="ie-cell-stack">
                              <div class="ie-cell-sub">
                                <span>出运 {{ shipmentDateDisplay(row.detail.confirmShipmentDate, row) }}</span>
                                <span>预计到仓 {{ shipmentDateDisplay(row.detail.expectArrivalDate, row) }}</span>
                              </div>
                              <div class="ie-cell-sub">
                                <span>实际到仓 {{ shipmentDateDisplay(row.detail.actualArrivalDate, row, true) }}</span>
                                <span>开始收货 {{ shipmentDateDisplay(row.detail.receivingAt, row, true) }}</span>
                              </div>
                              <div class="ie-cell-sub">观察 {{ formatObserved(row.observedAt) }}</div>
                            </div>
                          </td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                </div>

                <div class="ie-cards">
                  <div
                    v-for="row in filteredShipmentRows"
                    :key="`m-shp:${row.documentCode}:${row.lineId}`"
                    class="ie-card"
                    :class="{ 'is-highlight': isShipmentRowHighlighted(row) }"
                  >
                    <div class="ie-card__top">
                      <div class="ie-code-row">
                        <span class="ie-code">{{ row.documentCode }}</span>
                        <span class="ie-line-key">货件行 {{ row.lineId }}</span>
                        <button
                          type="button"
                          class="ie-copy-btn"
                          :class="{ 'is-copied': copiedKey === `m-shp:${row.documentCode}:${row.lineId}` }"
                          @click="copyText(row.documentCode, `m-shp:${row.documentCode}:${row.lineId}`)"
                        >
                          {{ copiedKey === `m-shp:${row.documentCode}:${row.lineId}` ? '已复制' : '复制' }}
                        </button>
                      </div>
                      <div class="ie-capsules">
                        <span class="ie-badge" :class="bucketBadgeClass(row.detail.bucket)">
                          {{ bucketLabel(row.detail.bucket) }}
                        </span>
                        <span class="ie-badge" :class="shipmentStageBadgeClass(row)">
                          {{ shipmentStageLabel(row) }}
                        </span>
                      </div>
                    </div>
                    <div class="ie-card__nums">
                      <div>
                        <span class="ie-card__num-label">申报 / 实收</span>
                        <span class="ie-card__num-val">
                          {{ formatQty(row.detail.quantityShipped) ?? '未知' }} /
                          {{ formatQty(row.detail.quantityReceived) ?? '未知' }}
                        </span>
                      </div>
                      <div>
                        <span class="ie-card__num-label">未收 / 短收</span>
                        <span v-if="row.detail.bucket === 'active'" class="ie-card__num-val">
                          {{ formatQty(row.detail.inTransit) ?? '未知' }}
                        </span>
                        <span v-else-if="row.detail.bucket === 'closed'" class="ie-card__num-val">
                          {{ row.detail.closedShortage === null ? '未知' : formatQty(row.detail.closedShortage) }}
                        </span>
                        <span v-else class="ie-card__num-val">—</span>
                      </div>
                      <div>
                        <span class="ie-card__num-label">超收（独立）</span>
                        <span v-if="row.detail.bucket === 'active'" class="ie-card__num-val">
                          {{
                            row.detail.overReceived === null
                              ? '未知'
                              : isPositiveDec(row.detail.overReceived)
                                ? `+${formatQty(row.detail.overReceived)}`
                                : '—'
                          }}
                        </span>
                        <span v-else-if="row.detail.bucket === 'closed'" class="ie-card__num-val">
                          {{
                            row.detail.closedOverReceived === null
                              ? '未知'
                              : isPositiveDec(row.detail.closedOverReceived)
                                ? `已关 +${formatQty(row.detail.closedOverReceived)}`
                                : '—'
                          }}
                        </span>
                        <span v-else class="ie-card__num-val">—</span>
                      </div>
                    </div>
                    <div class="ie-card__foot">
                      <span v-if="row.detail.deliveryCode">发货单：{{ row.detail.deliveryCode }}</span>
                      <span>出运：{{ shipmentDateDisplay(row.detail.confirmShipmentDate, row) }}</span>
                      <span>预计到仓：{{ shipmentDateDisplay(row.detail.expectArrivalDate, row) }}</span>
                      <span>实际到仓：{{ shipmentDateDisplay(row.detail.actualArrivalDate, row, true) }}</span>
                      <span>开始收货：{{ shipmentDateDisplay(row.detail.receivingAt, row, true) }}</span>
                      <span>观察：{{ formatObserved(row.observedAt) }}</span>
                    </div>
                    <div class="ie-capsules">
                      <span class="ie-line-key">原状态：{{ row.detail.status ?? '缺失' }}</span>
                      <span
                        v-if="row.detail.bucket === 'closed' && isPositiveDec(row.detail.closedShortage)"
                        class="ie-badge ie-badge--rose"
                      >
                        已关闭仍有差额
                      </span>
                      <span v-for="gap in shipmentRowGaps(row)" :key="gap" class="ie-badge ie-badge--amber">{{ gap }}</span>
                    </div>
                  </div>
                </div>
              </template>
            </template>

            <nav v-if="currentData.total > 0" class="ie-pager" aria-label="单据明细分页">
              <div class="ie-pager__info">
                共 <strong>{{ currentData.total }}</strong> 条已观察明细 · 第 <strong>{{ currentData.page }}</strong> /
                <strong>{{ totalPages }}</strong> 页（本页 {{ currentData.rows.length }} 条）
              </div>
              <div class="ie-pager__controls">
                <label class="ie-code-row">
                  <span class="ie-cell-sub">每页</span>
                  <select
                    class="ie-pager__select"
                    :value="pageSize"
                    aria-label="每页显示条数"
                    @change="onPageSizeChange"
                  >
                    <option v-for="sz in EVIDENCE_PAGE_SIZES" :key="sz" :value="sz">{{ sz }} 条</option>
                  </select>
                </label>
                <button type="button" class="ie-btn" :disabled="page <= 1" @click="changePage(page - 1)">上一页</button>
                <button type="button" class="ie-btn" :disabled="page >= totalPages" @click="changePage(page + 1)">
                  下一页
                </button>
              </div>
            </nav>
          </template>
        </template>

        <span class="yfn-sr-only" role="status" aria-live="polite">{{ copyNotice }}</span>
      </div>
    </aside>
  </Teleport>
</template>

// Business Agent v2 state, SSE cursor streaming, manual probes, and human-readable tool evidence.
// Connects strictly to /api/agent/v2/* (agent/business/server.mjs, sessions.mjs, pi.mjs, data.mjs).
// Zero mock numbers, zero implicit model/probe calls, zero v-html, and zero secret display.
import {
  computed,
  defineComponent,
  h,
  nextTick,
  onBeforeUnmount,
  onMounted,
  reactive,
  ref,
  shallowRef,
  type PropType,
  type VNode,
  type VNodeChild,
} from 'vue'
import { useRoute } from 'vue-router'
import { buildUrl, noteFirstPageRequestDispatched, type QueryParams } from '../../api/http'
import { reportUnauthorized } from '../../auth/authEvents'
import { registerRunningWork } from '../../auth/session'
import { parseMarkdown, type MdBlock, type MdInline } from './agentMarkdown'

export type EvidenceKind = 'order' | 'plan' | 'delivery' | 'shipment'

export interface InventoryEvidenceTarget {
  sourceAccount: string
  warehouseId: string
  sku: string
  kind: EvidenceKind
  originalQuantity?: string | null
  documentCode?: string
}

export type V2ApiProtocol = 'openai-completions' | 'openai-responses' | 'anthropic-messages'

export interface V2ModelItem {
  channel: string
  model: string
  ready: boolean
  api?: V2ApiProtocol
  reasoning: boolean
}

export interface V2ChannelGroup {
  id: string
  api?: V2ApiProtocol
  protocolLabel: string
  ready: boolean
  models: V2ModelItem[]
}

export interface V2ToolCatalogItem {
  name: string
  title: string
  description: string
}

export interface V2ToolRecord {
  name: string
  status: string
  timestamp: number
  durationMs?: number
  query?: Record<string, unknown>
  result?: Record<string, unknown>
  truncated?: boolean
}

export interface V2UserMessage {
  role: 'user'
  content: string
  channel: string
  model: string
  timestamp: number
}

export interface V2AssistantMessage {
  role: 'assistant'
  content: string
  channel: string
  model: string
  timestamp: number
  elapsedMs: number
  status: string
  tools: V2ToolRecord[]
}

export type V2SessionMessage = V2UserMessage | V2AssistantMessage

export interface V2SessionSummary {
  id: string
  status: string
  cursor: number
  title: string
  createdAt: number
  updatedAt: number
}

export interface V2SessionSnapshot extends V2SessionSummary {
  messages: V2SessionMessage[]
  partial: string
  tools: V2ToolRecord[]
}

export type ProbeKind = 'stream' | 'tool' | 'thinking'
export type ProbePhase = 'idle' | 'running' | 'pass' | 'fail' | 'unsupported' | 'stopped'

export interface ProbeItemState {
  kind: ProbeKind
  title: string
  subtitle: string
  phase: ProbePhase
  latencyMs: number | null
  detail: string
}

export type SheetTab = 'models' | 'tools' | 'inspector'

export interface StarterTemplate {
  id: string
  title: string
  tag: string
  needsSku: boolean
  prompt: string
}

export interface SwitchDivider {
  afterMessageCount: number
  text: string
}

export const FBA_EVIDENCE_WAREHOUSES = ['21', '22', '37', '38'] as const

export const TOOL_TITLES: Record<string, string> = {
  shops: '店铺与最近完结业务日',
  overview: '跨店经营汇总总览',
  sales: 'ASIN 销售排行与明细',
  diagnostics: '单店铺经营风险诊断',
  asin_diagnostics: '单品 ASIN 深度诊断',
  ads: '广告活动汇总总览',
  domestic_inventory: '国内仓库存快照',
  fba_current: 'FBA 仓库存快照',
  inventory_evidence: '库存关联单据与货件明细',
  fba_transit: '英国与欧洲 FBA 物流时效',
}

export const PROTOCOL_LABELS: Record<V2ApiProtocol, string> = {
  'openai-completions': 'OpenAI Completions',
  'openai-responses': 'OpenAI Responses',
  'anthropic-messages': 'Anthropic Messages',
}

export const EVIDENCE_KIND_LABELS: Record<EvidenceKind, string> = {
  plan: '采购计划',
  order: '采购订单',
  delivery: '分批交货',
  shipment: 'FBA 货件',
}

export const TURN_STATUS_LABELS: Record<string, string> = {
  idle: '空闲',
  running: '生成中',
  done: '已完成',
  stopped: '已手动停止',
  failed: '执行失败',
  outputLimit: '已达单轮输出上限',
  revoked: '登录已失效',
  authUnavailable: '登录验证暂不可用',
}

export const METRIC_LABELS: Record<string, string> = {
  units: '销量',
  orders: '订单数',
  sales: '销售额',
  actualSales: '实收额',
  netProfit: '净利润',
  netMargin: '净利率',
  organicOrders: '自然单',
  adOrders: '广告单',
  impressions: '曝光',
  clicks: '点击',
  ctr: '点击率',
  cvr: '转化率',
  adSpend: '广告花费',
  cpc: 'CPC',
  acos: 'ACOS',
  acoas: 'ACOAS',
  adSales: '广告销售额',
  refunds: '退款数',
  refundRate: '退款率',
  refundAmount: '退款额',
  returns: '退货数',
  returnRate: '退货率',
  dailyBudget: '日预算',
  cost: '成本',
  cpa: 'CPA',
  roiOrRoas: 'ROAS',
}

/** Scrubs accidental credential patterns before displaying any string in UI notices or tool cells. */
export function sanitizeSafeText(input: unknown, fallback = '—'): string {
  if (input === null || input === undefined) return fallback
  if (typeof input === 'boolean') return input ? '是' : '否'
  if (typeof input === 'number') return Number.isFinite(input) ? String(input) : fallback
  if (typeof input !== 'string') return fallback
  const cleaned = input
    .replace(/(?:yfn_admin_session=|x-yfn-local-key\s*:\s*|bearer\s+|sk-[a-z0-9_-]{8,})[^\s;,"']*/gi, '[已脱敏]')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')
    .trim()
  return cleaned === '' ? fallback : cleaned
}

export function isNonEmptyText(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0 && value.length <= 200
}

export function isAuthorizedFbaWarehouse(warehouseId: unknown): warehouseId is string {
  return typeof warehouseId === 'string' && (FBA_EVIDENCE_WAREHOUSES as readonly string[]).includes(warehouseId)
}

/** Preserves exact raw quantity as string or null; never turns null/undefined into '0'. */
export function toRawQuantity(value: unknown): string | null | undefined {
  if (value === undefined) return undefined
  if (value === null) return null
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : null
  if (typeof value === 'string') {
    const trimmed = value.trim()
    return trimmed === '' ? null : sanitizeSafeText(trimmed, '') || null
  }
  return null
}

export function formatDisplayQuantity(value: unknown, missingLabel = '— 未知'): string {
  const raw = toRawQuantity(value)
  return raw === null || raw === undefined ? missingLabel : raw
}

export function formatTimestamp(epochMs: number): string {
  if (!Number.isFinite(epochMs) || epochMs <= 0) return ''
  const d = new Date(epochMs)
  if (Number.isNaN(d.getTime())) return ''
  const now = new Date()
  const sameDay =
    d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate()
  const pad = (n: number): string => String(n).padStart(2, '0')
  const hm = `${pad(d.getHours())}:${pad(d.getMinutes())}`
  return sameDay ? hm : `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${hm}`
}

export function formatElapsedMs(ms: number | undefined): string {
  if (typeof ms !== 'number' || !Number.isFinite(ms) || ms < 0) return ''
  return ms < 1000 ? `${Math.round(ms)}ms` : `${(ms / 1000).toFixed(1)}s`
}

export interface SessionDayGroup {
  label: string
  items: V2SessionSummary[]
}

export function groupSessionsByDay(list: readonly V2SessionSummary[]): SessionDayGroup[] {
  const now = new Date()
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
  const yesterdayStart = todayStart - 86_400_000
  const buckets: Record<'today' | 'yesterday' | 'earlier', V2SessionSummary[]> = { today: [], yesterday: [], earlier: [] }
  for (const item of list) {
    const ts = item.updatedAt || item.createdAt
    if (ts >= todayStart) buckets.today.push(item)
    else if (ts >= yesterdayStart) buckets.yesterday.push(item)
    else buckets.earlier.push(item)
  }
  const groups: SessionDayGroup[] = []
  if (buckets.today.length > 0) groups.push({ label: '今天', items: buckets.today })
  if (buckets.yesterday.length > 0) groups.push({ label: '昨天', items: buckets.yesterday })
  if (buckets.earlier.length > 0) groups.push({ label: '更早', items: buckets.earlier })
  return groups
}

export interface EvidenceActionButton {
  label: string
  target: InventoryEvidenceTarget
  primary?: boolean
}

export interface RenderedEvidenceRow {
  key: string
  headline: string
  subline: string
  cells: Array<{ label: string; value: string; missing?: boolean; accent?: 'blue' | 'amber' | 'rose' | 'indigo' }>
  rowTarget: InventoryEvidenceTarget | null
  actions: EvidenceActionButton[]
}

export interface RenderedToolCard {
  index: number
  name: string
  title: string
  status: string
  statusLabel: string
  durationText: string
  querySummary: string
  queryPairs: Array<{ label: string; value: string }>
  truncated: boolean
  missingEvidence: boolean
  metaNotes: string[]
  headerAction: EvidenceActionButton | null
  rows: RenderedEvidenceRow[]
}

const QUERY_KEY_LABELS: Record<string, string> = {
  startDate: '开始日期',
  endDate: '截至日期',
  marketId: '站点',
  displayCurrency: '币种',
  sourceAccount: '账号',
  warehouseId: '仓库',
  sku: 'SKU',
  asin: 'ASIN',
  term: '检索词',
  termField: '检索字段',
  text: '筛选词',
  stockPresence: '库存状态',
  kind: '单据类型',
  adType: '广告类型',
  asinText: '广告ASIN',
  region: '区域',
  mode: '运输方式',
  windowDays: '窗口天数',
  page: '页码',
}

function asObj(v: unknown): Record<string, unknown> | null {
  return v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null
}

function isEvidenceKind(v: unknown): v is EvidenceKind {
  return v === 'order' || v === 'plan' || v === 'delivery' || v === 'shipment'
}

function formatQueryVal(key: string, val: unknown): string {
  if (key === 'kind' && isEvidenceKind(val)) return EVIDENCE_KIND_LABELS[val]
  if (key === 'stockPresence') {
    if (val === 'hasStock') return '有库存'
    if (val === 'zeroOrMissing') return '零或缺失'
    if (val === 'all') return '全部'
  }
  return sanitizeSafeText(val)
}

function summarizeMetricsObj(metricsRaw: unknown, limit = 6): Array<{ label: string; value: string; missing?: boolean }> {
  const m = asObj(metricsRaw)
  if (!m) return []
  const cells: Array<{ label: string; value: string; missing?: boolean }> = []
  for (const [k, rawEntry] of Object.entries(m)) {
    if (cells.length >= limit) break
    const label = METRIC_LABELS[k] ?? k
    const entryObj = asObj(rawEntry)
    if (entryObj && ('value' in entryObj || 'state' in entryObj)) {
      const val = toRawQuantity(entryObj.value)
      const st = entryObj.state
      const missing = val === null || val === undefined || st === 'missing' || st === 'unknown'
      cells.push({ label, value: missing ? '— 未知' : val, missing })
    } else {
      const val = toRawQuantity(rawEntry)
      cells.push({ label, value: val ?? '— 未知', missing: val === null || val === undefined })
    }
  }
  return cells
}

function buildDomesticRow(raw: unknown, idx: number): RenderedEvidenceRow | null {
  const r = asObj(raw)
  if (!r) return null
  const id = asObj(r.identity) ?? {}
  const q = asObj(r.quantities) ?? {}
  const acct = isNonEmptyText(id.sourceAccount) ? id.sourceAccount.trim() : ''
  const whId = isNonEmptyText(id.warehouseId) ? id.warehouseId.trim() : ''
  const sku = isNonEmptyText(id.sku) ? id.sku.trim() : ''
  const whLabel = isNonEmptyText(id.warehouseName) ? `${id.warehouseName.trim()} (${whId || '—'})` : whId || '未标仓库'
  const exact = acct !== '' && whId !== '' && sku !== ''
  const plRaw = toRawQuantity(q.plQuantity)
  const poRaw = toRawQuantity(q.poQuantity)
  const actions: EvidenceActionButton[] = exact
    ? [
        { label: '采购计划', target: { sourceAccount: acct, warehouseId: whId, sku, kind: 'plan', originalQuantity: plRaw ?? null } },
        { label: '采购订单', primary: true, target: { sourceAccount: acct, warehouseId: whId, sku, kind: 'order', originalQuantity: poRaw ?? null } },
        { label: '分批交货', target: { sourceAccount: acct, warehouseId: whId, sku, kind: 'delivery' } },
      ]
    : []
  const defaultAction = exact ? (poRaw !== null && poRaw !== undefined && poRaw !== '0' ? actions[1]! : actions[0]!) : null
  return {
    key: `dom-${idx}-${acct}-${whId}-${sku}`,
    headline: sku || sanitizeSafeText(id.asin, `国内库存行 #${idx + 1}`),
    subline: [whLabel, acct ? `账号 ${acct}` : '', isNonEmptyText(id.asin) ? `ASIN ${id.asin}` : ''].filter(Boolean).join(' · '),
    cells: [
      { label: '可用库存', value: formatDisplayQuantity(q.availableQuantity), missing: q.availableQuantity == null },
      { label: '采购计划量', value: formatDisplayQuantity(q.plQuantity), missing: q.plQuantity == null, accent: q.plQuantity == null ? 'amber' : 'blue' },
      { label: '采购订单量', value: formatDisplayQuantity(q.poQuantity), missing: q.poQuantity == null, accent: 'blue' },
      { label: '采购合计(参照)', value: formatDisplayQuantity(q.purchaseQuantity), missing: q.purchaseQuantity == null },
    ],
    rowTarget: defaultAction ? defaultAction.target : null,
    actions,
  }
}

function buildFbaCurrentRow(raw: unknown, idx: number): RenderedEvidenceRow | null {
  const r = asObj(raw)
  if (!r) return null
  const id = asObj(r.identity) ?? {}
  const q = asObj(r.quantities) ?? {}
  const acct = isNonEmptyText(id.sourceAccount) ? id.sourceAccount.trim() : ''
  const whId = isNonEmptyText(id.warehouseId) ? id.warehouseId.trim() : ''
  const sku = isNonEmptyText(id.sku) ? id.sku.trim() : ''
  const whLabel = isNonEmptyText(id.warehouseName) ? `${whId || '—'} · ${id.warehouseName.trim()}` : `${whId || '—'} 仓`
  const exact = acct !== '' && sku !== '' && isAuthorizedFbaWarehouse(whId)
  const inboundRaw = toRawQuantity(q.inbound)
  const target: InventoryEvidenceTarget | null = exact
    ? { sourceAccount: acct, warehouseId: whId, sku, kind: 'shipment', originalQuantity: inboundRaw ?? null }
    : null
  return {
    key: `fba-${idx}-${acct}-${whId}-${sku}`,
    headline: sku || sanitizeSafeText(id.asin, `FBA 库存行 #${idx + 1}`),
    subline: [whLabel, acct ? `账号 ${acct}` : '', isNonEmptyText(id.asin) ? `ASIN ${id.asin}` : '', !exact && whId ? '仅 21/22/37/38 仓支持货件下钻' : ''].filter(Boolean).join(' · '),
    cells: [
      { label: '可售', value: formatDisplayQuantity(q.available), missing: q.available == null },
      { label: '在途(原值)', value: formatDisplayQuantity(q.inbound), missing: q.inbound == null, accent: exact ? 'blue' : undefined },
      { label: '预留', value: formatDisplayQuantity(q.reserved), missing: q.reserved == null },
      { label: '在库', value: formatDisplayQuantity(q.onHand), missing: q.onHand == null },
    ],
    rowTarget: target,
    actions: target ? [{ label: '查看在途货件', primary: true, target }] : [],
  }
}

function buildEvidenceLineRow(raw: unknown, idx: number, baseTarget: InventoryEvidenceTarget | null): RenderedEvidenceRow | null {
  const r = asObj(raw)
  if (!r) return null
  const d = asObj(r.detail) ?? {}
  const kind: EvidenceKind = isEvidenceKind(r.kind) ? r.kind : baseTarget?.kind ?? 'order'
  const rawCode = [r.documentCode, d.shipmentId, d.poCode, d.planCode, d.deliveryCode].find(isNonEmptyText)
  const docCode = rawCode ? sanitizeSafeText(rawCode.trim(), '') : ''
  const validForKind =
    baseTarget !== null && (kind !== 'shipment' || isAuthorizedFbaWarehouse(baseTarget.warehouseId))
  const rowTarget: InventoryEvidenceTarget | null = validForKind
    ? {
        sourceAccount: baseTarget.sourceAccount,
        warehouseId: baseTarget.warehouseId,
        sku: baseTarget.sku,
        kind,
        ...(docCode ? { documentCode: docCode } : {}),
      }
    : null
  const gaps = Array.isArray(d.gaps) ? d.gaps.map((g) => sanitizeSafeText(g, '')).filter(Boolean) : []
  if (kind === 'shipment') {
    const overVal = toRawQuantity(d.overReceived)
    const hasOver = overVal !== null && overVal !== undefined && overVal !== '0'
    return {
      key: `ev-ship-${idx}-${docCode}`,
      headline: docCode || `货件行 #${idx + 1}`,
      subline: [
        isNonEmptyText(d.stage) ? `阶段 ${d.stage}` : isNonEmptyText(d.status) ? `状态 ${d.status}` : '',
        isNonEmptyText(d.deliveryCode) ? `关联发货单 ${d.deliveryCode}` : '',
        d.closedShortage === true ? '已关闭仍有差额' : '',
        gaps.length > 0 ? `缺口: ${gaps.join('/')}` : '',
      ].filter(Boolean).join(' · '),
      cells: [
        { label: '申报量', value: formatDisplayQuantity(d.quantityShipped), missing: d.quantityShipped == null },
        { label: '实收量', value: formatDisplayQuantity(d.quantityReceived), missing: d.quantityReceived == null },
        { label: '未收量', value: formatDisplayQuantity(d.inTransit), missing: d.inTransit == null, accent: d.closedShortage === true ? 'rose' : undefined },
        { label: '超收(独立)', value: hasOver ? `+${overVal}` : '—', accent: hasOver ? 'indigo' : undefined },
      ],
      rowTarget,
      actions: rowTarget ? [{ label: '定位此货件', primary: true, target: rowTarget }] : [],
    }
  }
  const statusText = [d.statusName, d.lineStatusName, d.status].find(isNonEmptyText)
  return {
    key: `ev-pur-${idx}-${docCode}`,
    headline: docCode || `${EVIDENCE_KIND_LABELS[kind]}行 #${idx + 1}`,
    subline: [
      statusText ? `状态 ${sanitizeSafeText(statusText)}` : '',
      isNonEmptyText(d.supplierName) ? sanitizeSafeText(d.supplierName) : '',
      isNonEmptyText(d.expectDeliveryDate) ? `交期 ${d.expectDeliveryDate}` : isNonEmptyText(d.deliveryDate) ? `交货 ${d.deliveryDate}` : '',
      gaps.length > 0 ? `缺口: ${gaps.join('/')}` : '',
    ].filter(Boolean).join(' · '),
    cells:
      kind === 'plan'
        ? [
            { label: '计划量', value: formatDisplayQuantity(d.planQuantity), missing: d.planQuantity == null },
            { label: '剩余未转单', value: formatDisplayQuantity(d.balanceQuantity), missing: d.balanceQuantity == null },
            { label: '计划交期', value: sanitizeSafeText(d.planExpectDeliveryDate ?? d.expectDeliveryDate) },
          ]
        : kind === 'delivery'
          ? [
              { label: '实交量', value: formatDisplayQuantity(d.deliveredQuantity), missing: d.deliveredQuantity == null },
              { label: '入库量', value: formatDisplayQuantity(d.receivedQuantity), missing: d.receivedQuantity == null },
              { label: '入库日', value: sanitizeSafeText(d.receiptDate) },
            ]
          : [
              { label: '订购量', value: formatDisplayQuantity(d.orderedQuantity), missing: d.orderedQuantity == null },
              { label: '已交量', value: formatDisplayQuantity(d.deliveredQuantity), missing: d.deliveredQuantity == null },
              { label: '已入库', value: formatDisplayQuantity(d.receivedQuantity), missing: d.receivedQuantity == null },
              { label: '未入库', value: formatDisplayQuantity(d.unInboundQuantity), missing: d.unInboundQuantity == null },
            ],
    rowTarget,
    actions: rowTarget ? [{ label: '打开单据抽屉', primary: true, target: rowTarget }] : [],
  }
}

export function renderToolCard(tool: V2ToolRecord, index: number): RenderedToolCard {
  const title = TOOL_TITLES[tool.name] ?? tool.name
  const queryObj = asObj(tool.query) ?? {}
  const queryPairs = Object.entries(queryObj)
    .filter(([, v]) => v !== undefined && v !== null && v !== '')
    .map(([k, v]) => ({ label: QUERY_KEY_LABELS[k] ?? k, value: formatQueryVal(k, v) }))
  const querySummary = queryPairs.length > 0 ? queryPairs.map((p) => `${p.label}: ${p.value}`).join(' · ') : '默认全部范围'
  const res = asObj(tool.result)
  const truncated = tool.truncated === true || res?.truncated === true
  const missingEvidence = res?.missingEvidence === true
  const metaNotes: string[] = []
  if (res) {
    if (isNonEmptyText(res.asOf)) metaNotes.push(`数据截至 ${sanitizeSafeText(res.asOf)}`)
    if (isNonEmptyText(res.lastCompleteDay)) metaNotes.push(`最近完结日 ${sanitizeSafeText(res.lastCompleteDay)}`)
    if (isNonEmptyText(res.endDate)) metaNotes.push(`诊断截至 ${sanitizeSafeText(res.endDate)}`)
    if (typeof res.total === 'number') metaNotes.push(`共 ${res.total} 条`)
    if (typeof res.shopCount === 'number') metaNotes.push(`已发布店铺 ${res.shopCount} 家`)
    if (typeof res.unmappedRows === 'number' && res.unmappedRows > 0) metaNotes.push(`未归仓映射行 ${res.unmappedRows} 条`)
    const cov = asObj(res.coverage)
    if (cov && typeof cov.presentDays === 'number' && typeof cov.expectedDays === 'number') {
      metaNotes.push(`覆盖 ${cov.presentDays}/${cov.expectedDays} 天`)
    } else if (isNonEmptyText(res.coverage)) {
      metaNotes.push(`覆盖范围 ${sanitizeSafeText(res.coverage)}`)
    }
    if (isNonEmptyText(res.unavailableReason)) metaNotes.push(`不可用原因: ${sanitizeSafeText(res.unavailableReason)}`)
    if (Array.isArray(res.warnings) && res.warnings.length > 0) {
      metaNotes.push(`提示: ${res.warnings.map((w) => sanitizeSafeText(w, '')).filter(Boolean).join(', ')}`)
    }
  }

  let headerAction: EvidenceActionButton | null = null
  const rows: RenderedEvidenceRow[] = []

  if (tool.name === 'domestic_inventory' && Array.isArray(res?.rows)) {
    res.rows.forEach((item, idx) => {
      const built = buildDomesticRow(item, idx)
      if (built) rows.push(built)
    })
  } else if (tool.name === 'fba_current' && Array.isArray(res?.rows)) {
    res.rows.forEach((item, idx) => {
      const built = buildFbaCurrentRow(item, idx)
      if (built) rows.push(built)
    })
  } else if (tool.name === 'inventory_evidence') {
    const acct = isNonEmptyText(queryObj.sourceAccount) ? queryObj.sourceAccount.trim() : ''
    const whId = isNonEmptyText(queryObj.warehouseId) ? queryObj.warehouseId.trim() : ''
    const sku = isNonEmptyText(queryObj.sku) ? queryObj.sku.trim() : ''
    const kind = isEvidenceKind(queryObj.kind) ? queryObj.kind : null
    const baseValid = acct !== '' && whId !== '' && sku !== '' && kind !== null && (kind !== 'shipment' || isAuthorizedFbaWarehouse(whId))
    const baseTarget: InventoryEvidenceTarget | null = baseValid && kind
      ? { sourceAccount: acct, warehouseId: whId, sku, kind }
      : null
    if (baseTarget && kind) {
      headerAction = { label: `查看完整${EVIDENCE_KIND_LABELS[kind]}明细`, primary: true, target: baseTarget }
    }
    const sum = asObj(res?.summary)
    if (sum) {
      metaNotes.push(
        `在途 ${formatDisplayQuantity(sum.active, '0')} 票 · 待发 ${formatDisplayQuantity(sum.pending, '0')} 票 · 待核 ${formatDisplayQuantity(sum.unknown, '0')} 票 · 未收 ${formatDisplayQuantity(sum.inTransit)} · 超收 +${formatDisplayQuantity(sum.overReceived, '0')}`,
      )
    }
    if (Array.isArray(res?.rows)) {
      res.rows.forEach((item, idx) => {
        const built = buildEvidenceLineRow(item, idx, baseTarget)
        if (built) rows.push(built)
      })
    }
  } else if (tool.name === 'shops' && Array.isArray(res?.shops)) {
    res.shops.forEach((raw, idx) => {
      const s = asObj(raw)
      if (!s) return
      rows.push({
        key: `shop-${idx}`,
        headline: sanitizeSafeText(s.label ?? s.shopName, `店铺 #${idx + 1}`),
        subline: [isNonEmptyText(s.sourceAccount) ? `账号 ${s.sourceAccount}` : '', isNonEmptyText(s.marketId) ? `站点 ${s.marketId}` : ''].filter(Boolean).join(' · '),
        cells: [
          { label: '国家/站点', value: sanitizeSafeText(s.siteCode ?? s.region) },
          { label: '币种', value: sanitizeSafeText(s.currency) },
        ],
        rowTarget: null,
        actions: [],
      })
    })
  } else if ((tool.name === 'overview' || tool.name === 'ads') && Array.isArray(res?.totals)) {
    res.totals.forEach((raw, idx) => {
      const item = asObj(raw)
      if (!item) return
      rows.push({
        key: `tot-${idx}`,
        headline: `币种 ${sanitizeSafeText(item.currency, '汇总')}`,
        subline: typeof item.campaignCount === 'number' ? `广告活动数 ${item.campaignCount}` : '',
        cells: summarizeMetricsObj(item.metrics, 6),
        rowTarget: null,
        actions: [],
      })
    })
  } else if (tool.name === 'sales' && Array.isArray(res?.rows)) {
    res.rows.forEach((raw, idx) => {
      const item = asObj(raw)
      const id = asObj(item?.identity) ?? {}
      rows.push({
        key: `sale-${idx}`,
        headline: [id.asin, id.sku].filter(isNonEmptyText).join(' / ') || `销售行 #${idx + 1}`,
        subline: [isNonEmptyText(id.sourceAccount) ? `账号 ${id.sourceAccount}` : '', isNonEmptyText(id.marketId) ? `站点 ${id.marketId}` : '', isNonEmptyText(id.currency) ? `币种 ${id.currency}` : ''].filter(Boolean).join(' · '),
        cells: summarizeMetricsObj(item?.metrics, 5),
        rowTarget: null,
        actions: [],
      })
    })
  } else if (tool.name === 'diagnostics') {
    const risks = Array.isArray(res?.risks) ? res.risks : []
    risks.forEach((raw, idx) => {
      const rk = asObj(raw)
      if (!rk) return
      rows.push({
        key: `diag-${idx}`,
        headline: sanitizeSafeText(rk.asin, `风险项 #${idx + 1}`),
        subline: [isNonEmptyText(rk.severity) ? `级别 ${rk.severity}` : '', Array.isArray(rk.findingCodes) && rk.findingCodes.length ? `问题 ${rk.findingCodes.map((c) => sanitizeSafeText(c, '')).join(', ')}` : ''].filter(Boolean).join(' · '),
        cells: [
          { label: '7日净利', value: formatDisplayQuantity(rk.netProfit7), missing: rk.netProfit7 == null },
          { label: '7日销量', value: formatDisplayQuantity(rk.units7), missing: rk.units7 == null },
          { label: '可售库存', value: formatDisplayQuantity(rk.available), missing: rk.available == null },
          { label: '可售天数', value: formatDisplayQuantity(rk.sellableDays), missing: rk.sellableDays == null },
        ],
        rowTarget: null,
        actions: [],
      })
    })
  } else if (tool.name === 'asin_diagnostics' && res) {
    const id = asObj(res.identity) ?? {}
    const st = asObj(res.stock) ?? {}
    const pf = asObj(res.profitDiagnosis)
    rows.push({
      key: 'asin-summary',
      headline: [id.asin, id.title].filter(isNonEmptyText).join(' · ') || '单品诊断快照',
      subline: [isNonEmptyText(id.sourceAccount) ? `账号 ${id.sourceAccount}` : '', isNonEmptyText(id.marketId) ? `站点 ${id.marketId}` : '', pf && isNonEmptyText(pf.classification) ? `利润归因 ${pf.classification}` : ''].filter(Boolean).join(' · '),
      cells: [
        { label: '可售库存', value: formatDisplayQuantity(st.available), missing: st.available == null },
        { label: '在途库存', value: formatDisplayQuantity(st.inbound), missing: st.inbound == null },
        { label: '可售天数', value: formatDisplayQuantity(st.sellableDays), missing: st.sellableDays == null },
        { label: '净利润', value: formatDisplayQuantity(pf?.netProfit), missing: pf?.netProfit == null },
      ],
      rowTarget: null,
      actions: [],
    })
  } else if (tool.name === 'fba_transit' && Array.isArray(res?.summary)) {
    res.summary.forEach((raw, idx) => {
      const s = asObj(raw)
      const d30 = asObj(s?.days30)
      const d60 = asObj(s?.days60)
      rows.push({
        key: `tr-${idx}`,
        headline: `${sanitizeSafeText(s?.region)} · ${sanitizeSafeText(s?.mode)}`,
        subline: '按签收日窗口统计',
        cells: [
          { label: '30天票数', value: formatDisplayQuantity(d30?.count), missing: d30?.count == null },
          { label: '30天均时效(天)', value: formatDisplayQuantity(d30?.averageDays), missing: d30?.averageDays == null },
          { label: '60天票数', value: formatDisplayQuantity(d60?.count), missing: d60?.count == null },
          { label: '60天均时效(天)', value: formatDisplayQuantity(d60?.averageDays), missing: d60?.averageDays == null },
        ],
        rowTarget: null,
        actions: [],
      })
    })
  }

  const statusLabel =
    tool.status === 'start' ? '查询中' : tool.status === 'done' ? '已返回' : TURN_STATUS_LABELS[tool.status] ?? sanitizeSafeText(tool.status)

  return {
    index,
    name: tool.name,
    title,
    status: tool.status,
    statusLabel,
    durationText: formatElapsedMs(tool.durationMs),
    querySummary,
    queryPairs,
    truncated,
    missingEvidence,
    metaNotes,
    headerAction,
    rows,
  }
}

export async function copyPlainText(text: string): Promise<boolean> {
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text)
      return true
    }
  } catch {
    // Fallback to execCommand when Clipboard API is blocked over HTTP
  }
  try {
    if (typeof document === 'undefined') return false
    const area = document.createElement('textarea')
    area.value = text
    area.setAttribute('readonly', '')
    area.style.position = 'fixed'
    area.style.opacity = '0'
    document.body.appendChild(area)
    area.select()
    const ok = document.execCommand('copy')
    document.body.removeChild(area)
    return ok
  } catch {
    return false
  }
}

function mdCellPlain(nodes: readonly MdInline[]): string {
  return nodes
    .map((n) =>
      n.t === 'text' || n.t === 'code'
        ? n.v
        : n.t === 'strong' || n.t === 'em' || n.t === 'del' || n.t === 'link'
          ? mdCellPlain(n.c)
          : n.t === 'image'
            ? n.alt
            : ' ',
    )
    .join('')
    .trim()
}

function isNumericText(text: string): boolean {
  return /^[+-]?[$¥€£]?\d[\d,.]*(?:\s*%|\s*[件票天单])?$/.test(text)
}

function renderMdInlines(nodes: readonly MdInline[]): VNodeChild[] {
  return nodes.map((node, idx): VNodeChild => {
    switch (node.t) {
      case 'text':
        return sanitizeSafeText(node.v, '')
      case 'br':
        return h('br', { key: idx })
      case 'code':
        return h('code', { key: idx, class: 'ba-md-inline-code' }, sanitizeSafeText(node.v, ''))
      case 'strong':
        return h('strong', { key: idx }, renderMdInlines(node.c))
      case 'em':
        return h('em', { key: idx }, renderMdInlines(node.c))
      case 'del':
        return h('del', { key: idx }, renderMdInlines(node.c))
      case 'link':
        return h(
          'a',
          { key: idx, href: node.href, target: '_blank', rel: 'noopener noreferrer nofollow', class: 'ba-md-link' },
          renderMdInlines(node.c),
        )
      case 'image':
        return h('span', { key: idx, class: 'ba-md-img-blocked' }, `[图片已拦截：${node.alt || '外部资源'}]`)
    }
  })
}

function renderMdBlocks(list: readonly MdBlock[]): VNode[] {
  return list.map((block, idx): VNode => {
    switch (block.t) {
      case 'p':
        return h('p', { key: idx }, renderMdInlines(block.c))
      case 'h':
        return h(`h${Math.min(block.level + 2, 6)}`, { key: idx, class: 'ba-md-heading' }, renderMdInlines(block.c))
      case 'quote':
        return h('blockquote', { key: idx, class: 'ba-md-quote' }, renderMdBlocks(block.c))
      case 'hr':
        return h('hr', { key: idx, class: 'ba-md-hr' })
      case 'code':
        return h('div', { key: idx, class: 'ba-md-codewrap' }, [
          block.lang ? h('div', { class: 'ba-md-codelang' }, block.lang) : null,
          h('pre', { class: 'ba-md-pre' }, [h('code', sanitizeSafeText(block.text, ''))]),
        ])
      case 'list': {
        const tag = block.ordered ? 'ol' : 'ul'
        const attrs: Record<string, unknown> = { key: idx, class: 'ba-md-list' }
        if (block.ordered && block.start !== 1) attrs.start = block.start
        return h(
          tag,
          attrs,
          block.items.map((item, iIdx) =>
            h('li', { key: iIdx }, [
              item.task !== null ? h('input', { type: 'checkbox', disabled: true, checked: item.task }) : null,
              ...renderMdBlocks(item.blocks),
            ]),
          ),
        )
      }
      case 'table':
        return h('div', { key: idx, class: 'ba-table-scroll', tabindex: 0, role: 'region', 'aria-label': '数据表' }, [
          h('table', { class: 'ba-data-table' }, [
            h('thead', [
              h(
                'tr',
                block.head.map((cell, cIdx) =>
                  h('th', { key: cIdx, style: block.align[cIdx] ? { textAlign: block.align[cIdx] } : undefined }, renderMdInlines(cell)),
                ),
              ),
            ]),
            h(
              'tbody',
              block.rows.map((row, rIdx) =>
                h(
                  'tr',
                  { key: rIdx },
                  row.map((cell, cIdx) =>
                    h(
                      'td',
                      {
                        key: cIdx,
                        class: isNumericText(mdCellPlain(cell)) ? 'is-num ba-num' : undefined,
                        style: block.align[cIdx] ? { textAlign: block.align[cIdx] } : undefined,
                      },
                      renderMdInlines(cell),
                    ),
                  ),
                ),
              ),
            ),
          ]),
        ])
    }
  })
}

export const BusinessMarkdown = defineComponent({
  name: 'BusinessMarkdown',
  props: {
    source: { type: String as PropType<string>, required: true },
    streaming: { type: Boolean as PropType<boolean>, default: false },
  },
  setup(props) {
    const blocks = computed(() => parseMarkdown(props.source))
    return () => h('div', { class: 'ba-md', 'aria-busy': props.streaming ? 'true' : 'false' }, renderMdBlocks(blocks.value))
  },
})

const V2_PREFIX = '/agent/v2'

export class V2ApiError extends Error {
  readonly status: number | null
  readonly code: string | null
  readonly aborted: boolean

  constructor(message: string, status: number | null = null, code: string | null = null, aborted = false) {
    super(message)
    this.name = 'V2ApiError'
    this.status = status
    this.code = code
    this.aborted = aborted
  }
}

export function describeV2Error(err: unknown, fallback = '请求失败，请稍后重试'): string {
  if (err instanceof V2ApiError) {
    if (err.aborted) return ''
    switch (err.code) {
      case 'loginRequired':
        return '当前登录已过期或已被撤销，正在返回登录页'
      case 'authUnavailable':
        return '登录校验服务暂时不可用（503），请稍后重试'
      case 'originRejected':
        return '请求来源校验未通过（403），请通过站点同源地址访问'
      case 'notFound':
        return '该对话不存在或服务已重启清空（内存最多保留 32 条会话）'
      case 'invalidCursor':
        return '流式游标已失效，请点击刷新同步最新内容'
      case 'invalidRequest':
        return '请求参数无效：请确认所选渠道与模型处于已就绪状态，且内容不超过 8192 字'
      case 'running':
        return '当前对话正在运行中，请等待完成或先点击停止'
      case 'turnLimit':
        return '并发已满（最多同时运行 2 条任务），请等待运行中的对话完成或手动停止后再试'
      case 'streamLimit':
        return '当前会话的流式连接数已达上限（8 个），请关闭多余标签页后重试'
      case 'probeFailed':
        return '探针调用上游渠道失败（502），请检查服务端渠道配置或网络连通性'
      case 'serviceError':
        return '经营 Agent 服务异常（500），请稍后重试'
    }
    if (err.status === 502 || err.status === 503 || err.status === 504) {
      return '经营 Agent 服务暂未启动或尚未配置可用渠道（HTTP ' + err.status + '）'
    }
    if (err.status === null) return '无法连接经营 Agent 服务，请检查网络或确认本地 5092 服务已启动'
    return sanitizeSafeText(err.message, fallback)
  }
  if (err instanceof DOMException && err.name === 'AbortError') return ''
  return fallback
}

async function readSafeBody(res: Response): Promise<unknown> {
  try {
    return (await res.json()) as unknown
  } catch {
    return null
  }
}

function readServerCode(body: unknown): string | null {
  const obj = asObj(body)
  return obj && typeof obj.code === 'string' ? obj.code : null
}

async function v2FetchJson<T>(
  method: 'GET' | 'POST',
  subpath: string,
  signal: AbortSignal,
  parse: (raw: unknown) => T,
  options?: { body?: Record<string, unknown>; query?: QueryParams },
): Promise<T> {
  const path = `${V2_PREFIX}${subpath}`
  noteFirstPageRequestDispatched(`/api${path}`)
  let res: Response
  try {
    const headers: Record<string, string> = { Accept: 'application/json' }
    let payload: string | undefined
    if (method === 'POST') {
      headers['Content-Type'] = 'application/json'
      payload = JSON.stringify(options?.body ?? {})
    }
    res = await fetch(buildUrl(path, options?.query), {
      method,
      headers,
      body: payload,
      signal,
      credentials: 'same-origin',
      cache: 'no-store',
    })
  } catch (caught) {
    if (signal.aborted || (caught instanceof DOMException && caught.name === 'AbortError')) {
      throw new V2ApiError('Aborted', null, null, true)
    }
    throw new V2ApiError('Network failure', null, null)
  }

  const raw = await readSafeBody(res)
  if (!res.ok) {
    const code = readServerCode(raw)
    const expired = reportUnauthorized(res.status, raw)
    throw new V2ApiError(`HTTP ${res.status}`, res.status, expired ? 'loginRequired' : code)
  }
  return parse(raw)
}

function isProtocol(v: unknown): v is V2ApiProtocol {
  return v === 'openai-completions' || v === 'openai-responses' || v === 'anthropic-messages'
}

function parseModelsResponse(raw: unknown): V2ModelItem[] {
  const root = asObj(raw)
  if (!root || !Array.isArray(root.models)) throw new V2ApiError('Invalid models response')
  return root.models
    .map((item): V2ModelItem | null => {
      const m = asObj(item)
      if (!m || typeof m.channel !== 'string' || typeof m.model !== 'string' || typeof m.ready !== 'boolean') return null
      return {
        channel: m.channel,
        model: m.model,
        ready: m.ready,
        api: isProtocol(m.api) ? m.api : undefined,
        reasoning: m.reasoning === true,
      }
    })
    .filter((item): item is V2ModelItem => item !== null)
}

function parseToolsResponse(raw: unknown): V2ToolCatalogItem[] {
  const root = asObj(raw)
  if (!root || !Array.isArray(root.tools)) throw new V2ApiError('Invalid tools response')
  return root.tools
    .map((item): V2ToolCatalogItem | null => {
      const t = asObj(item)
      if (!t || typeof t.name !== 'string' || typeof t.description !== 'string') return null
      return { name: t.name, title: TOOL_TITLES[t.name] ?? t.name, description: sanitizeSafeText(t.description, '') }
    })
    .filter((item): item is V2ToolCatalogItem => item !== null)
}

function parseToolRecord(raw: unknown): V2ToolRecord | null {
  const r = asObj(raw)
  if (!r || typeof r.name !== 'string' || typeof r.status !== 'string') return null
  return {
    name: r.name,
    status: r.status,
    timestamp: typeof r.timestamp === 'number' ? r.timestamp : Date.now(),
    durationMs: typeof r.durationMs === 'number' ? r.durationMs : undefined,
    query: asObj(r.query) ?? undefined,
    result: asObj(r.result) ?? undefined,
    truncated: r.truncated === true,
  }
}

function parseSessionMessage(raw: unknown): V2SessionMessage | null {
  const m = asObj(raw)
  if (!m || typeof m.content !== 'string') return null
  const channel = typeof m.channel === 'string' ? m.channel : ''
  const model = typeof m.model === 'string' ? m.model : ''
  const timestamp = typeof m.timestamp === 'number' ? m.timestamp : 0
  if (m.role === 'user') {
    return { role: 'user', content: m.content, channel, model, timestamp }
  }
  if (m.role === 'assistant') {
    const tools = Array.isArray(m.tools)
      ? m.tools.map(parseToolRecord).filter((t): t is V2ToolRecord => t !== null)
      : []
    return {
      role: 'assistant',
      content: m.content,
      channel,
      model,
      timestamp,
      elapsedMs: typeof m.elapsedMs === 'number' ? m.elapsedMs : 0,
      status: typeof m.status === 'string' ? m.status : 'done',
      tools,
    }
  }
  return null
}

function parseSessionSummary(raw: unknown): V2SessionSummary | null {
  const s = asObj(raw)
  if (!s || typeof s.id !== 'string' || typeof s.status !== 'string' || typeof s.cursor !== 'number') return null
  return {
    id: s.id,
    status: s.status,
    cursor: s.cursor,
    title: typeof s.title === 'string' ? sanitizeSafeText(s.title, '') : '',
    createdAt: typeof s.createdAt === 'number' ? s.createdAt : 0,
    updatedAt: typeof s.updatedAt === 'number' ? s.updatedAt : 0,
  }
}

function parseSessionsResponse(raw: unknown): V2SessionSummary[] {
  const root = asObj(raw)
  if (!root || !Array.isArray(root.sessions)) throw new V2ApiError('Invalid sessions response')
  return root.sessions.map(parseSessionSummary).filter((s): s is V2SessionSummary => s !== null)
}

function parseSessionSnapshot(raw: unknown): V2SessionSnapshot {
  const summary = parseSessionSummary(raw)
  const r = asObj(raw)
  if (!summary || !r || !Array.isArray(r.messages)) throw new V2ApiError('Invalid session snapshot')
  return {
    ...summary,
    messages: r.messages.map(parseSessionMessage).filter((m): m is V2SessionMessage => m !== null),
    partial: typeof r.partial === 'string' ? r.partial : '',
    tools: Array.isArray(r.tools) ? r.tools.map(parseToolRecord).filter((t): t is V2ToolRecord => t !== null) : [],
  }
}

function parseProbeResponse(raw: unknown): { ok: boolean; latencyMs: number } {
  const r = asObj(raw)
  if (!r || typeof r.ok !== 'boolean' || typeof r.latencyMs !== 'number') throw new V2ApiError('Invalid probe response')
  return { ok: r.ok, latencyMs: r.latencyMs }
}

interface SseFrame {
  id: number | null
  event: string
  data: unknown
}

async function v2ConnectEvents(
  sessionId: string,
  cursor: number,
  signal: AbortSignal,
  onFrame: (frame: SseFrame) => void,
): Promise<void> {
  const path = `${V2_PREFIX}/sessions/${encodeURIComponent(sessionId)}/events`
  noteFirstPageRequestDispatched(`/api${path}`)
  let res: Response
  try {
    res = await fetch(buildUrl(path, { cursor }), {
      method: 'GET',
      headers: { Accept: 'text/event-stream' },
      signal,
      credentials: 'same-origin',
      cache: 'no-store',
    })
  } catch (caught) {
    if (signal.aborted || (caught instanceof DOMException && caught.name === 'AbortError')) {
      throw new V2ApiError('Aborted', null, null, true)
    }
    throw new V2ApiError('Stream network failure', null, null)
  }

  if (!res.ok) {
    const raw = await readSafeBody(res)
    const code = readServerCode(raw)
    const expired = reportUnauthorized(res.status, raw)
    throw new V2ApiError(`HTTP ${res.status}`, res.status, expired ? 'loginRequired' : code)
  }

  const contentType = res.headers.get('Content-Type') ?? ''
  if (!res.body || !contentType.toLowerCase().includes('text/event-stream')) {
    await res.body?.cancel().catch(() => undefined)
    throw new V2ApiError('Invalid SSE stream', res.status)
  }

  const reader = res.body.getReader()
  const decoder = new TextDecoder('utf-8')
  let buffer = ''
  let frameId: number | null = null
  let eventName = 'message'
  let dataLines: string[] = []

  const flushFrame = (): void => {
    if (dataLines.length === 0 && frameId === null && eventName === 'message') return
    const rawText = dataLines.join('\n')
    let parsed: unknown = null
    if (rawText !== '') {
      try {
        parsed = JSON.parse(rawText) as unknown
      } catch {
        parsed = null
      }
    }
    const id = frameId
    const ev = eventName
    frameId = null
    eventName = 'message'
    dataLines = []
    onFrame({ id, event: ev, data: parsed })
  }

  try {
    while (true) {
      const { value, done } = await reader.read()
      if (done) break
      buffer += decoder.decode(value, { stream: true })
      let nl = buffer.indexOf('\n')
      while (nl >= 0) {
        const line = buffer.slice(0, nl).replace(/\r$/, '')
        buffer = buffer.slice(nl + 1)
        if (line === '') {
          flushFrame()
        } else if (!line.startsWith(':')) {
          const colon = line.indexOf(':')
          const field = colon >= 0 ? line.slice(0, colon) : line
          const rawVal = colon >= 0 ? line.slice(colon + 1).replace(/^ /, '') : ''
          if (field === 'id' && /^\d+$/.test(rawVal)) frameId = Number(rawVal)
          else if (field === 'event' && rawVal !== '') eventName = rawVal
          else if (field === 'data') dataLines.push(rawVal)
        }
        nl = buffer.indexOf('\n')
      }
    }
    buffer += decoder.decode()
    if (buffer.trim() !== '') {
      for (const rawLine of buffer.split(/\r?\n/)) {
        if (rawLine === '') flushFrame()
        else if (rawLine.startsWith('data:')) dataLines.push(rawLine.slice(5).replace(/^ /, ''))
      }
    }
    flushFrame()
  } finally {
    reader.releaseLock()
  }
}

function createInitialProbes(): ProbeItemState[] {
  return [
    { kind: 'stream', title: '1. 普通流式回复', subtitle: '验证渠道基础连通与流式文本增量返回', phase: 'idle', latencyMs: null, detail: '尚未测试' },
    { kind: 'tool', title: '2. 工具调用往返', subtitle: '验证结构化只读工具参数生成与回调兼容', phase: 'idle', latencyMs: null, detail: '尚未测试' },
    { kind: 'thinking', title: '3. 推理/思考输出', subtitle: '验证模型服务端 reasoning 声明与思考输出兼容', phase: 'idle', latencyMs: null, detail: '尚未测试' },
  ]
}

export function useBusinessAgent() {
  const route = useRoute()

  const models = shallowRef<V2ModelItem[]>([])
  const modelsLoading = ref(false)
  const modelsError = ref('')

  const toolsCatalog = shallowRef<V2ToolCatalogItem[]>([])
  const toolsLoading = ref(false)
  const toolsError = ref('')

  const sessions = shallowRef<V2SessionSummary[]>([])
  const sessionsLoading = ref(false)
  const sessionsError = ref('')
  const sessionSearch = ref('')

  const currentSession = shallowRef<V2SessionSnapshot | null>(null)
  const sessionLoading = ref(false)
  const sessionError = ref('')
  const creatingSession = ref(false)

  const selectedChannel = ref('')
  const selectedModel = ref('')
  const starterSku = ref('')
  const composerInput = ref('')
  const composerFocused = ref(false)

  const sending = ref(false)
  const stopping = ref(false)
  const streaming = ref(false)
  const streamResumed = ref(false)
  const streamDisconnected = ref(false)
  const actionError = ref('')
  const httpNoticeVisible = ref(true)

  const mobileSidebarOpen = ref(false)
  const activeSheet = ref<SheetTab | null>(null)
  const inspectedTool = shallowRef<V2ToolRecord | null>(null)
  const inspectedToolIndex = ref(0)
  const expandedTools = reactive<Record<string, boolean>>({})
  const copiedKey = ref('')

  const evidenceTarget = shallowRef<InventoryEvidenceTarget | null>(null)
  const probes = ref<ProbeItemState[]>(createInitialProbes())
  const probing = ref(false)
  const probeError = ref('')

  const dividersBySession = reactive<Record<string, SwitchDivider[]>>({})
  const messagesEl = ref<HTMLElement | null>(null)
  const composerEl = ref<HTMLTextAreaElement | null>(null)

  let bootController: AbortController | null = null
  let listController: AbortController | null = null
  let detailController: AbortController | null = null
  let sendController: AbortController | null = null
  let stopController: AbortController | null = null
  let streamController: AbortController | null = null
  let probeController: AbortController | null = null
  let copyTimer: ReturnType<typeof setTimeout> | null = null
  let blurTimer: ReturnType<typeof setTimeout> | null = null
  let streamToken = 0
  let releaseWork: (() => void) | null = null

  const channels = computed<V2ChannelGroup[]>(() => {
    const map = new Map<string, V2ChannelGroup>()
    for (const item of models.value) {
      let group = map.get(item.channel)
      if (!group) {
        group = {
          id: item.channel,
          api: item.api,
          protocolLabel: item.api ? PROTOCOL_LABELS[item.api] : '未声明协议',
          ready: false,
          models: [],
        }
        map.set(item.channel, group)
      }
      group.models.push(item)
      if (item.ready) group.ready = true
    }
    return Array.from(map.values())
  })

  const currentChannelModels = computed<V2ModelItem[]>(
    () => channels.value.find((c) => c.id === selectedChannel.value)?.models ?? [],
  )

  const selectedModelItem = computed<V2ModelItem | null>(
    () =>
      models.value.find((m) => m.channel === selectedChannel.value && m.model === selectedModel.value) ?? null,
  )

  const hasAnyReadyModel = computed(() => models.value.some((m) => m.ready))

  const runningSessionIds = computed<string[]>(() => {
    const ids = new Set<string>()
    for (const s of sessions.value) {
      if (s.status === 'running') ids.add(s.id)
    }
    if (currentSession.value?.status === 'running') ids.add(currentSession.value.id)
    return Array.from(ids)
  })

  const runningCount = computed(() => Math.min(2, runningSessionIds.value.length + (probing.value ? 1 : 0)))
  const atTurnLimit = computed(() => runningCount.value >= 2)
  const currentRunning = computed(() => currentSession.value?.status === 'running')

  const filteredSessionGroups = computed<SessionDayGroup[]>(() => {
    const q = sessionSearch.value.trim().toLowerCase()
    const base = q
      ? sessions.value.filter((s) => (s.title || '新对话').toLowerCase().includes(q) || s.id.toLowerCase().includes(q))
      : sessions.value
    return groupSessionsByDay(base)
  })

  const starterTemplates = computed<StarterTemplate[]>(() => {
    const sku = sanitizeSafeText(starterSku.value, '').trim()
    const has = sku !== ''
    return [
      {
        id: 'domestic',
        title: has ? `核对 ${sku} 国内补货与单据` : '核对国内库存计划与采购单',
        tag: '国内仓 · 计划/订单/交货',
        needsSku: true,
        prompt: has
          ? `请查询 SKU「${sku}」当前的国内仓库存快照，分别列出可用库存、采购计划量、采购订单量与采购合计（参照），并进一步查询该单品的采购计划、采购订单及分批交货明细，区分缺失（未知）与 0。`
          : '请查询当前国内仓库存快照，列出采购计划量或采购订单量较大的单品，分别说明可用库存、计划量、订单量与参照合计，并区分缺失（未知）与 0。',
      },
      {
        id: 'fba',
        title: has ? `核对 ${sku} FBA 授权仓在途货件` : '核对 FBA 21/22/37/38 仓在途',
        tag: 'FBA 在途 · 逐票货件',
        needsSku: true,
        prompt: has
          ? `请查询 SKU「${sku}」在授权 FBA 仓（21 / 22 / 37 / 38）的当前库存与在途原值，并逐票查询在途货件明细，分列待发、在途、阶段待核、独立超收与已关闭仍有差额情况。`
          : '请查询授权 FBA 仓（21 / 22 / 37 / 38）当前的库存快照，列出在途数量较高的单品并核对关联货件的在途阶段、超收与差额情况。',
      },
      {
        id: 'diag',
        title: has ? `诊断 ${sku} 近期销售与库存风险` : '跨店经营总览与风险诊断',
        tag: '店铺 · 销售/广告/诊断',
        needsSku: false,
        prompt: has
          ? `请先查询已发布店铺与最近完结业务日，再检索「${sku}」近期销售表现、广告花费与库存可售情况，汇总主要经营风险与数据覆盖说明。`
          : '请先查询已发布店铺列表与最近完结业务日，汇总各店铺近期经营总览、主要风险分组及重点关注单品。',
      },
      {
        id: 'transit',
        title: '英国与欧洲 FBA 签收物流时效',
        tag: 'FBA 时效 · 30/60 天',
        needsSku: false,
        prompt: '请查询英国与欧洲 FBA 近 30 天与 60 天已签收货件的运输时效汇总及近期明细，并如实说明样本有效数、排除数与新鲜度。',
      },
    ]
  })

  const activeDividers = computed<SwitchDivider[]>(() => {
    const id = currentSession.value?.id
    return id ? (dividersBySession[id] ?? []) : []
  })

  /** True when the turn is running OR an interrupted turn still holds an uncommitted partial without an assistant message. */
  const showLiveBubble = computed<boolean>(() => {
    const s = currentSession.value
    if (!s) return false
    if (s.status === 'running') return true
    const lastMsg = s.messages[s.messages.length - 1]
    return lastMsg?.role === 'user' && (s.partial !== '' || s.tools.length > 0)
  })

  const liveRenderedTools = computed<RenderedToolCard[]>(() =>
    (currentSession.value?.tools ?? []).map((t, idx) => renderToolCard(t, idx)),
  )

  const inspectedCard = computed<RenderedToolCard | null>(() =>
    inspectedTool.value ? renderToolCard(inspectedTool.value, inspectedToolIndex.value) : null,
  )

  const sendBlockReason = computed<string>(() => {
    if (currentRunning.value) return '当前对话正在生成中'
    if (sending.value || creatingSession.value) return '正在提交请求'
    if (atTurnLimit.value) return '并发已满 2/2，请等待运行中的对话结束或先手动停止'
    if (modelsLoading.value) return '正在加载渠道与模型清单'
    if (!selectedModelItem.value || !selectedModelItem.value.ready) {
      return hasAnyReadyModel.value ? '请选择一个已就绪的渠道与模型' : '当前暂无可用渠道与模型（服务端未配置或暂不可用）'
    }
    const trimmed = composerInput.value.trim()
    if (!trimmed) return '请输入要核对的经营或库存问题'
    if (composerInput.value.length > 8192) return `输入已超出 8192 字上限（当前 ${composerInput.value.length} 字）`
    return ''
  })

  const canSend = computed(() => sendBlockReason.value === '')

  function scrollToBottom(force = false): void {
    const el = messagesEl.value
    const nearBottom = !el || el.scrollHeight - el.scrollTop - el.clientHeight < 140
    if (!force && !nearBottom) return
    void nextTick(() => {
      if (messagesEl.value) messagesEl.value.scrollTop = messagesEl.value.scrollHeight
    })
  }

  function syncSummaryFromSnapshot(snap: V2SessionSnapshot): void {
    const summary: V2SessionSummary = {
      id: snap.id,
      status: snap.status,
      cursor: snap.cursor,
      title: snap.title,
      createdAt: snap.createdAt,
      updatedAt: snap.updatedAt,
    }
    const idx = sessions.value.findIndex((s) => s.id === snap.id)
    if (idx < 0) {
      sessions.value = [summary, ...sessions.value]
    } else {
      const next = [...sessions.value]
      next[idx] = summary
      sessions.value = next
    }
  }

  function ensureValidSelection(): void {
    if (selectedModelItem.value?.ready) return
    const firstReady = models.value.find((m) => m.ready) ?? models.value[0] ?? null
    if (firstReady) {
      selectedChannel.value = firstReady.channel
      selectedModel.value = firstReady.model
    }
  }

  function recordSwitchDivider(): void {
    const sess = currentSession.value
    if (!sess || sess.messages.length === 0 || !selectedChannel.value || !selectedModel.value) return
    const list = dividersBySession[sess.id] ?? []
    const text = `已切换下一轮模型为：${selectedChannel.value} / ${selectedModel.value}（仅对下一轮生效，不自动切渠道）`
    const count = sess.messages.length
    const filtered = list.filter((d) => d.afterMessageCount !== count)
    dividersBySession[sess.id] = [...filtered, { afterMessageCount: count, text }]
    scrollToBottom(true)
  }

  function onChannelChange(nextChannel: string): void {
    if (nextChannel === selectedChannel.value) return
    selectedChannel.value = nextChannel
    const group = channels.value.find((c) => c.id === nextChannel)
    const preferred = group?.models.find((m) => m.ready) ?? group?.models[0] ?? null
    selectedModel.value = preferred ? preferred.model : ''
    probes.value = createInitialProbes()
    probeError.value = ''
    recordSwitchDivider()
  }

  function onModelChange(nextModel: string): void {
    if (nextModel === selectedModel.value) return
    selectedModel.value = nextModel
    probes.value = createInitialProbes()
    probeError.value = ''
    recordSwitchDivider()
  }

  function pickChannelModel(channel: string, model: string): void {
    const changed = channel !== selectedChannel.value || model !== selectedModel.value
    selectedChannel.value = channel
    selectedModel.value = model
    if (changed) {
      probes.value = createInitialProbes()
      probeError.value = ''
      recordSwitchDivider()
    }
  }

  function applyStarterPrompt(prompt: string): void {
    composerInput.value = prompt
    void nextTick(() => composerEl.value?.focus())
  }

  function refillPrompt(content: string): void {
    composerInput.value = content
    void nextTick(() => composerEl.value?.focus())
  }

  async function handleCopy(key: string, text: string): Promise<void> {
    const ok = await copyPlainText(text)
    if (!ok) return
    copiedKey.value = key
    if (copyTimer) clearTimeout(copyTimer)
    copyTimer = setTimeout(() => {
      copiedKey.value = ''
    }, 1800)
  }

  function toggleToolExpand(key: string, next?: boolean): void {
    expandedTools[key] = next !== undefined ? next : !expandedTools[key]
  }

  function openToolInspector(tool: V2ToolRecord, idx: number): void {
    inspectedTool.value = tool
    inspectedToolIndex.value = idx
    activeSheet.value = 'inspector'
  }

  function openInventoryEvidence(target: InventoryEvidenceTarget): void {
    activeSheet.value = null
    mobileSidebarOpen.value = false
    evidenceTarget.value = { ...target }
  }

  function clearEvidenceTarget(): void {
    evidenceTarget.value = null
  }

  function onComposerFocus(): void {
    if (blurTimer) clearTimeout(blurTimer)
    composerFocused.value = true
  }

  function onComposerBlur(): void {
    if (blurTimer) clearTimeout(blurTimer)
    blurTimer = setTimeout(() => {
      composerFocused.value = false
    }, 160)
  }

  function detachStream(): void {
    streamToken += 1
    streamController?.abort()
    streamController = null
    streaming.value = false
  }

  function abortAll(): void {
    detachStream()
    bootController?.abort()
    listController?.abort()
    detailController?.abort()
    sendController?.abort()
    stopController?.abort()
    probeController?.abort()
    probing.value = false
  }

  function applySseFrame(sessionId: string, frame: SseFrame): boolean {
    const sess = currentSession.value
    if (!sess || sess.id !== sessionId) return false
    const nextCursor = frame.id !== null ? frame.id : sess.cursor

    if (frame.event === 'reset') {
      const snap = parseSessionSnapshot(frame.data)
      currentSession.value = { ...snap, cursor: Math.max(snap.cursor, nextCursor) }
      syncSummaryFromSnapshot(currentSession.value)
      scrollToBottom(true)
      return currentSession.value.status !== 'running'
    }

    if (frame.event === 'auth') {
      const d = asObj(frame.data)
      if (d?.status === 'revoked') {
        abortAll()
        reportUnauthorized(401, { code: 'loginRequired' })
        return true
      }
      streamDisconnected.value = true
      actionError.value = '登录校验服务暂时不可用（503），流式连接已中止，已保留已生成内容'
      return true
    }

    if (frame.event === 'start') {
      const userMsg = parseSessionMessage(frame.data)
      const msgs = [...sess.messages]
      const last = msgs[msgs.length - 1]
      if (userMsg && userMsg.role === 'user' && !(last?.role === 'user' && last.timestamp === userMsg.timestamp)) {
        msgs.push(userMsg)
      }
      const nextTitle = sess.title || (userMsg ? Array.from(userMsg.content.trim()).slice(0, 40).join('') : '')
      currentSession.value = { ...sess, cursor: nextCursor, status: 'running', title: nextTitle, messages: msgs }
      syncSummaryFromSnapshot(currentSession.value)
      scrollToBottom(true)
      return false
    }

    if (frame.event === 'delta') {
      const d = asObj(frame.data)
      const deltaText = typeof d?.text === 'string' ? d.text : ''
      currentSession.value = { ...sess, cursor: nextCursor, partial: sess.partial + deltaText, updatedAt: Date.now() }
      scrollToBottom(false)
      return false
    }

    if (frame.event === 'tool') {
      const toolRec = parseToolRecord(frame.data)
      if (!toolRec) return false
      const tools = [...sess.tools]
      const lastTool = tools[tools.length - 1]
      if (toolRec.status === 'start') {
        tools.push(toolRec)
      } else if (lastTool && lastTool.status === 'start') {
        const merged: V2ToolRecord = {
          ...toolRec,
          durationMs: Math.max(0, toolRec.timestamp - lastTool.timestamp),
        }
        tools[tools.length - 1] = merged
        if (inspectedTool.value === lastTool) inspectedTool.value = merged
      } else {
        tools.push(toolRec)
      }
      currentSession.value = { ...sess, cursor: nextCursor, tools, updatedAt: Date.now() }
      scrollToBottom(false)
      return false
    }

    if (frame.event === 'end') {
      const d = asObj(frame.data) ?? {}
      const endStatus = typeof d.status === 'string' ? d.status : 'done'
      if (endStatus === 'revoked') {
        abortAll()
        reportUnauthorized(401, { code: 'loginRequired' })
        return true
      }
      const finalText = typeof d.text === 'string' ? d.text : sess.partial
      const ts = typeof d.timestamp === 'number' ? d.timestamp : Date.now()
      const assistantMsg: V2AssistantMessage = {
        role: 'assistant',
        content: finalText,
        channel: typeof d.channel === 'string' ? d.channel : selectedChannel.value,
        model: typeof d.model === 'string' ? d.model : selectedModel.value,
        timestamp: ts,
        elapsedMs: typeof d.elapsedMs === 'number' ? d.elapsedMs : 0,
        status: endStatus,
        tools: [...sess.tools],
      }
      currentSession.value = {
        ...sess,
        cursor: nextCursor,
        status: endStatus,
        updatedAt: ts,
        messages: [...sess.messages, assistantMsg],
        tools: [],
        partial: endStatus === 'done' ? '' : finalText,
      }
      streamResumed.value = false
      streamDisconnected.value = false
      syncSummaryFromSnapshot(currentSession.value)
      scrollToBottom(false)
      return true
    }

    currentSession.value = { ...sess, cursor: nextCursor }
    return false
  }

  async function refreshSessions(): Promise<void> {
    listController?.abort()
    const controller = new AbortController()
    listController = controller
    sessionsLoading.value = true
    sessionsError.value = ''
    try {
      const list = await v2FetchJson('GET', '/sessions', controller.signal, parseSessionsResponse)
      if (controller.signal.aborted) return
      sessions.value = list
    } catch (err) {
      if (controller.signal.aborted) return
      const msg = describeV2Error(err, '读取对话列表失败')
      if (msg) sessionsError.value = msg
    } finally {
      if (listController === controller) sessionsLoading.value = false
    }
  }

  async function connectSessionStream(
    sessionId: string,
    cursor: number,
    opts?: { resumed?: boolean; retryLeft?: number },
  ): Promise<void> {
    detachStream()
    const token = ++streamToken
    const controller = new AbortController()
    streamController = controller
    streaming.value = true
    streamDisconnected.value = false
    if (opts?.resumed) streamResumed.value = true
    const retryLeft = opts?.retryLeft ?? 1
    let sawTerminal = false

    try {
      await v2ConnectEvents(sessionId, cursor, controller.signal, (frame) => {
        if (token !== streamToken) return
        if (applySseFrame(sessionId, frame)) sawTerminal = true
      })
      if (controller.signal.aborted || token !== streamToken) return
      if (sawTerminal) {
        void refreshSessions()
        return
      }
      if (currentSession.value?.id === sessionId && currentSession.value.status === 'running') {
        const snap = await v2FetchJson(
          'GET',
          `/sessions/${encodeURIComponent(sessionId)}`,
          controller.signal,
          parseSessionSnapshot,
        )
        if (controller.signal.aborted || token !== streamToken) return
        const keptPartial = snap.partial !== '' ? snap.partial : currentSession.value.partial
        const keptTools = snap.tools.length > 0 ? snap.tools : currentSession.value.tools
        currentSession.value =
          snap.status === 'running' ? { ...snap, partial: keptPartial, tools: keptTools } : snap
        syncSummaryFromSnapshot(currentSession.value)
        if (currentSession.value.status === 'running') {
          if (retryLeft > 0) {
            void connectSessionStream(sessionId, currentSession.value.cursor, { resumed: true, retryLeft: retryLeft - 1 })
            return
          }
          streamDisconnected.value = true
        } else {
          streamResumed.value = false
          void refreshSessions()
        }
      }
    } catch (err) {
      if (controller.signal.aborted || token !== streamToken) return
      const retryable = !(err instanceof V2ApiError && err.status !== null && err.status >= 400 && err.status < 500)
      if (retryLeft > 0 && retryable && currentSession.value?.id === sessionId && currentSession.value.status === 'running') {
        void connectSessionStream(sessionId, currentSession.value.cursor, { resumed: true, retryLeft: retryLeft - 1 })
        return
      }
      streamDisconnected.value = true
      const msg = describeV2Error(err, '流式连接已断开，已保留当前已生成内容，可点击从游标续连')
      if (msg) actionError.value = msg
    } finally {
      if (streamController === controller) {
        streamController = null
        streaming.value = false
      }
    }
  }

  function reconnectFromCursor(): void {
    const sess = currentSession.value
    if (!sess) return
    actionError.value = ''
    void connectSessionStream(sess.id, sess.cursor, { resumed: true, retryLeft: 1 })
  }

  async function selectSession(id: string, opts?: { force?: boolean }): Promise<void> {
    if (!opts?.force && currentSession.value?.id === id && !sessionError.value && !streamDisconnected.value) {
      mobileSidebarOpen.value = false
      return
    }
    mobileSidebarOpen.value = false
    detachStream()
    detailController?.abort()
    const controller = new AbortController()
    detailController = controller
    sessionLoading.value = true
    sessionError.value = ''
    actionError.value = ''
    streamResumed.value = false
    streamDisconnected.value = false

    const prevPartial = currentSession.value?.id === id ? currentSession.value.partial : ''
    const prevTools = currentSession.value?.id === id ? currentSession.value.tools : []

    try {
      const snap = await v2FetchJson('GET', `/sessions/${encodeURIComponent(id)}`, controller.signal, parseSessionSnapshot)
      if (controller.signal.aborted) return
      const mergedPartial = snap.status === 'running' && snap.partial === '' && prevPartial !== '' ? prevPartial : snap.partial
      const mergedTools = snap.status === 'running' && snap.tools.length === 0 && prevTools.length > 0 ? prevTools : snap.tools
      currentSession.value = { ...snap, partial: mergedPartial, tools: mergedTools }
      syncSummaryFromSnapshot(currentSession.value)
      scrollToBottom(true)
      if (currentSession.value.status === 'running') {
        void connectSessionStream(id, currentSession.value.cursor, { resumed: true, retryLeft: 1 })
      }
    } catch (err) {
      if (controller.signal.aborted) return
      const msg = describeV2Error(err, '加载对话内容失败')
      if (msg) sessionError.value = msg
    } finally {
      if (detailController === controller) sessionLoading.value = false
    }
  }

  async function loadBootstrap(): Promise<void> {
    bootController?.abort()
    const controller = new AbortController()
    bootController = controller
    modelsLoading.value = true
    toolsLoading.value = true
    sessionsLoading.value = true
    modelsError.value = ''
    toolsError.value = ''
    sessionsError.value = ''

    const modelsJob = v2FetchJson('GET', '/models', controller.signal, parseModelsResponse)
      .then((list) => {
        if (controller.signal.aborted) return
        models.value = list
        ensureValidSelection()
      })
      .catch((err) => {
        if (controller.signal.aborted) return
        const msg = describeV2Error(err, '读取渠道与模型清单失败')
        if (msg) modelsError.value = msg
      })
      .finally(() => {
        if (bootController === controller) modelsLoading.value = false
      })

    const toolsJob = v2FetchJson('GET', '/tools', controller.signal, parseToolsResponse)
      .then((list) => {
        if (controller.signal.aborted) return
        toolsCatalog.value = list
      })
      .catch((err) => {
        if (controller.signal.aborted) return
        const msg = describeV2Error(err, '读取只读工具目录失败')
        if (msg) toolsError.value = msg
      })
      .finally(() => {
        if (bootController === controller) toolsLoading.value = false
      })

    const sessionsJob = v2FetchJson('GET', '/sessions', controller.signal, parseSessionsResponse)
      .then(async (list) => {
        if (controller.signal.aborted) return
        sessions.value = list
        if (currentSession.value) {
          await selectSession(currentSession.value.id, { force: true })
          return
        }
        const preferred = list.find((s) => s.status === 'running') ?? list[0] ?? null
        if (preferred) await selectSession(preferred.id, { force: true })
      })
      .catch((err) => {
        if (controller.signal.aborted) return
        const msg = describeV2Error(err, '读取对话列表失败')
        if (msg) sessionsError.value = msg
      })
      .finally(() => {
        if (bootController === controller) sessionsLoading.value = false
      })

    await Promise.all([modelsJob, toolsJob, sessionsJob])
  }

  async function createNewSession(): Promise<V2SessionSnapshot | null> {
    if (creatingSession.value) return null
    mobileSidebarOpen.value = false
    actionError.value = ''
    sessionError.value = ''
    sendController?.abort()
    const controller = new AbortController()
    sendController = controller
    creatingSession.value = true
    try {
      const created = await v2FetchJson('POST', '/sessions', controller.signal, parseSessionSnapshot)
      if (controller.signal.aborted) return null
      detachStream()
      streamResumed.value = false
      streamDisconnected.value = false
      currentSession.value = created
      syncSummaryFromSnapshot(created)
      void nextTick(() => composerEl.value?.focus())
      return created
    } catch (err) {
      if (controller.signal.aborted) return null
      const msg = describeV2Error(err, '新建对话失败')
      if (msg) actionError.value = msg
      return null
    } finally {
      if (sendController === controller) creatingSession.value = false
    }
  }

  function jumpToRunningSession(): void {
    const runningIds = runningSessionIds.value
    if (runningIds.length === 0) return
    const currentId = currentSession.value?.id
    const other = runningIds.find((id) => id !== currentId) ?? runningIds[0]!
    void selectSession(other)
  }

  async function sendPrompt(): Promise<void> {
    if (!canSend.value) return
    const content = composerInput.value.trim()
    const channel = selectedChannel.value
    const model = selectedModel.value
    if (!content || !channel || !model) return

    actionError.value = ''
    streamResumed.value = false
    streamDisconnected.value = false

    let targetSession = currentSession.value
    if (!targetSession) {
      targetSession = await createNewSession()
      if (!targetSession) return
    }

    sendController?.abort()
    const controller = new AbortController()
    sendController = controller
    sending.value = true

    try {
      const snap = await v2FetchJson(
        'POST',
        `/sessions/${encodeURIComponent(targetSession.id)}/send`,
        controller.signal,
        parseSessionSnapshot,
        { body: { channel, model, content } },
      )
      if (controller.signal.aborted) return
      composerInput.value = ''
      currentSession.value = snap
      syncSummaryFromSnapshot(snap)
      scrollToBottom(true)
      if (snap.status === 'running') {
        void connectSessionStream(snap.id, snap.cursor, { resumed: false, retryLeft: 1 })
      }
    } catch (err) {
      if (controller.signal.aborted) return
      const msg = describeV2Error(err, '发送消息失败')
      if (msg) actionError.value = msg
      if (err instanceof V2ApiError && (err.code === 'turnLimit' || err.code === 'running' || err.code === 'notFound')) {
        void refreshSessions()
      }
    } finally {
      if (sendController === controller) sending.value = false
    }
  }

  async function stopCurrentTurn(): Promise<void> {
    const sess = currentSession.value
    if (!sess || stopping.value) return
    stopController?.abort()
    const controller = new AbortController()
    stopController = controller
    stopping.value = true
    actionError.value = ''
    try {
      const snap = await v2FetchJson(
        'POST',
        `/sessions/${encodeURIComponent(sess.id)}/stop`,
        controller.signal,
        parseSessionSnapshot,
      )
      if (controller.signal.aborted) return
      detachStream()
      streamResumed.value = false
      streamDisconnected.value = false
      currentSession.value = snap
      syncSummaryFromSnapshot(snap)
      void refreshSessions()
    } catch (err) {
      if (controller.signal.aborted) return
      const msg = describeV2Error(err, '停止回答失败')
      if (msg) actionError.value = msg
    } finally {
      if (stopController === controller) stopping.value = false
    }
  }

  function updateProbeItem(kind: ProbeKind, patch: Partial<ProbeItemState>): void {
    probes.value = probes.value.map((item) => (item.kind === kind ? { ...item, ...patch } : item))
  }

  function stopProbes(): void {
    probeController?.abort()
    probeController = null
    probing.value = false
    probes.value = probes.value.map((item) =>
      item.phase === 'running' ? { ...item, phase: 'stopped', detail: '已手动停止探针测试' } : item,
    )
  }

  async function runProbes(onlyKind?: ProbeKind): Promise<void> {
    if (probing.value) return
    const item = selectedModelItem.value
    if (!item || !item.ready) {
      probeError.value = '请先选择一个服务端已就绪的渠道与模型'
      return
    }
    if (runningSessionIds.value.length >= 2) {
      probeError.value = '当前已有 2 条对话正在运行，请等待对话完成后再执行探针'
      return
    }
    probeError.value = ''
    const kinds: ProbeKind[] = onlyKind ? [onlyKind] : ['stream', 'tool', 'thinking']
    if (!onlyKind) probes.value = createInitialProbes()

    probeController?.abort()
    const controller = new AbortController()
    probeController = controller
    probing.value = true

    try {
      for (const kind of kinds) {
        if (controller.signal.aborted) break
        if (kind === 'thinking' && !item.reasoning) {
          updateProbeItem(kind, { phase: 'unsupported', latencyMs: null, detail: '该模型未在服务端开启 reasoning 能力' })
          continue
        }
        updateProbeItem(kind, { phase: 'running', latencyMs: null, detail: '正在连通测试…' })
        try {
          const res = await v2FetchJson('POST', '/probe', controller.signal, parseProbeResponse, {
            body: { channel: item.channel, model: item.model, kind },
          })
          if (controller.signal.aborted) break
          updateProbeItem(kind, {
            phase: res.ok ? 'pass' : 'fail',
            latencyMs: res.latencyMs,
            detail: res.ok ? '连通与返回校验通过' : '上游已响应但未满足最小探针契约',
          })
        } catch (err) {
          if (controller.signal.aborted) break
          const msg = describeV2Error(err, '探针请求失败')
          updateProbeItem(kind, { phase: 'fail', latencyMs: null, detail: msg || '探针请求失败' })
          if (err instanceof V2ApiError && (err.code === 'turnLimit' || err.code === 'loginRequired')) break
        }
      }
    } finally {
      if (probeController === controller) {
        probeController = null
        probing.value = false
      }
    }
  }

  async function stopAllRunningForLogout(): Promise<void> {
    stopProbes()
    const ids = [...runningSessionIds.value]
    const controller = new AbortController()
    await Promise.all(
      ids.map((id) =>
        v2FetchJson('POST', `/sessions/${encodeURIComponent(id)}/stop`, controller.signal, parseSessionSnapshot).catch(
          () => null,
        ),
      ),
    )
    detachStream()
  }

  function onGlobalKeydown(e: KeyboardEvent): void {
    if (e.key !== 'Escape') return
    if (evidenceTarget.value) {
      evidenceTarget.value = null
    } else if (activeSheet.value) {
      activeSheet.value = null
    } else if (mobileSidebarOpen.value) {
      mobileSidebarOpen.value = false
    }
  }

  onMounted(() => {
    const rawSku = Array.isArray(route.query.sku) ? route.query.sku[0] : route.query.sku
    if (typeof rawSku === 'string' && rawSku.trim() !== '') {
      starterSku.value = Array.from(sanitizeSafeText(rawSku, '')).slice(0, 120).join('')
    }
    releaseWork = registerRunningWork({
      isRunning: () => runningSessionIds.value.length > 0 || probing.value || sending.value,
      stop: stopAllRunningForLogout,
    })
    if (typeof window !== 'undefined') window.addEventListener('keydown', onGlobalKeydown)
    void loadBootstrap()
  })

  onBeforeUnmount(() => {
    if (typeof window !== 'undefined') window.removeEventListener('keydown', onGlobalKeydown)
    releaseWork?.()
    releaseWork = null
    if (copyTimer) clearTimeout(copyTimer)
    if (blurTimer) clearTimeout(blurTimer)
    abortAll()
  })

  return {
    models,
    modelsLoading,
    modelsError,
    toolsCatalog,
    toolsLoading,
    toolsError,
    sessions,
    sessionsLoading,
    sessionsError,
    sessionSearch,
    currentSession,
    sessionLoading,
    sessionError,
    creatingSession,
    selectedChannel,
    selectedModel,
    starterSku,
    composerInput,
    composerFocused,
    sending,
    stopping,
    streaming,
    streamResumed,
    streamDisconnected,
    actionError,
    httpNoticeVisible,
    mobileSidebarOpen,
    activeSheet,
    expandedTools,
    copiedKey,
    evidenceTarget,
    probes,
    probing,
    probeError,
    messagesEl,
    composerEl,
    channels,
    currentChannelModels,
    selectedModelItem,
    hasAnyReadyModel,
    runningCount,
    atTurnLimit,
    currentRunning,
    filteredSessionGroups,
    starterTemplates,
    activeDividers,
    showLiveBubble,
    liveRenderedTools,
    inspectedCard,
    sendBlockReason,
    canSend,
    loadBootstrap,
    refreshSessions,
    createNewSession,
    selectSession,
    jumpToRunningSession,
    sendPrompt,
    stopCurrentTurn,
    reconnectFromCursor,
    onChannelChange,
    onModelChange,
    pickChannelModel,
    applyStarterPrompt,
    refillPrompt,
    handleCopy,
    toggleToolExpand,
    openToolInspector,
    openInventoryEvidence,
    clearEvidenceTarget,
    onComposerFocus,
    onComposerBlur,
    runProbes,
    stopProbes,
  }
}

import type { InternalQueryColumn } from './internalData'
import type { PackageRecord } from './packageTypes'
import type { AgentId, ConsoleAgentItem } from './useAgentConsole'

export type ConsoleSpaceId = 'ops' | 'selection'

export interface ConsoleSpaceMeta {
  id: ConsoleSpaceId
  icon: string
  label: string
  badge: string
  currentLabel: string
  description: string
  agents: readonly AgentId[]
  includesInternalData: boolean
}

export const CONSOLE_SPACES: readonly ConsoleSpaceMeta[] = [
  {
    id: 'ops',
    icon: '运',
    label: '运营空间',
    badge: '查数 + VOC',
    currentLabel: '当前：运营空间',
    description: '单 ASIN VOC 分析、内部库与积加只读查询、已启用功能包',
    agents: ['voc'],
    includesInternalData: true,
  },
  {
    id: 'selection',
    icon: '选',
    label: '产品开发 · 选品空间',
    badge: '①②独立',
    currentLabel: '当前：产品开发 · 选品空间',
    description: '① 类目市场调研与 ② 指定产品调研各自独立，不互通结果',
    agents: ['category', 'product'],
    includesInternalData: false,
  },
] as const

export const RESERVED_SPACE_LABEL = '综合复盘 / 财务采购'
export const RESERVED_SPACE_BADGE = '二期预留'

const LAST_SPACE_STORAGE_KEY = 'yfn.agentConsole.lastSpace.v1'

export function isConsoleSpaceId(raw: unknown): raw is ConsoleSpaceId {
  return raw === 'ops' || raw === 'selection'
}

export function getSpaceMeta(space: ConsoleSpaceId): ConsoleSpaceMeta {
  return CONSOLE_SPACES.find((s) => s.id === space) ?? CONSOLE_SPACES[0]!
}

export function loadLastSpace(): ConsoleSpaceId | null {
  if (typeof window === 'undefined') return null
  try {
    const raw = window.localStorage.getItem(LAST_SPACE_STORAGE_KEY)
    return isConsoleSpaceId(raw) ? raw : null
  } catch {
    return null
  }
}

export function saveLastSpace(space: ConsoleSpaceId): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(LAST_SPACE_STORAGE_KEY, space)
  } catch {
    // Ignore storage restrictions.
  }
}

export function spaceForAgent(agent: AgentId): ConsoleSpaceId {
  return agent === 'voc' ? 'ops' : 'selection'
}

/**
 * Resolve space ownership for an enabled package from its existing metadata.
 * Current PackageRecord / PackageManifest schema has no space/domain field;
 * when no reliable ownership field is present, packages default to 'ops' (运营空间).
 */
export function spaceForPackage(
  pkg: (PackageRecord & { space?: unknown; domain?: unknown }) | null | undefined,
): ConsoleSpaceId {
  if (!pkg) return 'ops'
  const direct = pkg.space ?? pkg.domain
  if (direct === 'selection' || direct === 'product' || direct === 'research') return 'selection'
  if (direct === 'ops' || direct === 'operations') return 'ops'
  const activeVer =
    pkg.activeVersion !== null
      ? pkg.versions.find((v) => v.manifest.version === pkg.activeVersion)
      : pkg.versions[0]
  const manifestRaw = activeVer?.manifest as (Record<string, unknown> | undefined)
  const manifestSpace = manifestRaw?.space ?? manifestRaw?.domain
  if (manifestSpace === 'selection' || manifestSpace === 'product' || manifestSpace === 'research') {
    return 'selection'
  }
  return 'ops'
}

export function resolveSpaceForMode(params: {
  mode: 'home' | 'agent' | 'package' | 'packages' | 'sources' | 'settings' | 'internal'
  agent?: AgentId | null
  packageRecord?: PackageRecord | null
  fallbackSpace: ConsoleSpaceId
}): ConsoleSpaceId {
  if (params.mode === 'internal') return 'ops'
  if (params.mode === 'agent' && params.agent) return spaceForAgent(params.agent)
  if (params.mode === 'package') return spaceForPackage(params.packageRecord)
  return params.fallbackSpace
}

export function defaultAgentForSpace(
  space: ConsoleSpaceId,
  agents?: readonly ConsoleAgentItem[],
): AgentId {
  if (space === 'ops') return 'voc'
  if (agents && agents.length > 0) {
    const cat = agents.find((a) => a.id === 'category')
    if (cat?.available) return 'category'
    const prod = agents.find((a) => a.id === 'product')
    if (prod?.available) return 'product'
  }
  return 'category'
}

export interface SpaceFilterableHistoryItem {
  kind: 'agent' | 'package'
  agent?: AgentId
  packageId?: string
}

export function filterHistoryBySpace<T extends SpaceFilterableHistoryItem>(
  items: readonly T[],
  space: ConsoleSpaceId,
  packagesById?: Readonly<Record<string, PackageRecord | undefined>>,
): T[] {
  return items.filter((item) => {
    if (item.kind === 'agent') {
      return item.agent !== undefined && spaceForAgent(item.agent) === space
    }
    const pkg = item.packageId ? packagesById?.[item.packageId] : undefined
    return spaceForPackage(pkg) === space
  })
}

export type RailStatusTone = 'running' | 'warn' | 'ok' | 'err' | 'idle'

export interface RailStatusDisplay {
  tone: RailStatusTone
  text: string
  dotClass: string
  badgeClass: string
}

export function mapSessionRailStatus(params: {
  kind: 'agent' | 'package'
  agent?: AgentId
  state: string
  unread?: boolean
}): RailStatusDisplay {
  const { kind, agent, state, unread = false } = params
  if (state === 'running') {
    return { tone: 'running', text: '运行中', dotClass: 'dot-live', badgeClass: 'hist-mark--run' }
  }
  if (state === 'queued') {
    return { tone: 'warn', text: '排队中', dotClass: 'dot-wait', badgeClass: 'hist-mark--wait' }
  }
  if (state === 'draft') {
    return { tone: 'warn', text: '待确认', dotClass: 'dot-wait', badgeClass: 'hist-mark--wait' }
  }
  if (state === 'clarifying') {
    return {
      tone: 'warn',
      text: agent === 'voc' ? '待选变体' : '待补充',
      dotClass: 'dot-wait',
      badgeClass: 'hist-mark--wait',
    }
  }
  if (state === 'partial') {
    return { tone: 'warn', text: '部分完成', dotClass: 'dot-wait', badgeClass: 'hist-mark--wait' }
  }
  if (state === 'blocked') {
    return { tone: 'warn', text: '无可用数据', dotClass: 'dot-wait', badgeClass: 'hist-mark--wait' }
  }
  if (state === 'failed') {
    return { tone: 'err', text: '失败', dotClass: 'dot-err', badgeClass: 'hist-mark--err' }
  }
  if (state === 'interrupted') {
    return { tone: 'err', text: '已中断', dotClass: 'dot-err', badgeClass: 'hist-mark--err' }
  }
  if (state === 'stopped') {
    return { tone: 'idle', text: '已停止', dotClass: 'dot-idle', badgeClass: 'hist-mark--idle' }
  }
  if (state === 'reported' || (kind === 'package' && state === 'done')) {
    return {
      tone: 'ok',
      text: unread ? '完成 · 未读' : '已完成',
      dotClass: unread ? 'dot-unread' : 'dot-ok',
      badgeClass: unread ? 'hist-mark--unread' : 'hist-mark--ok',
    }
  }
  return { tone: 'idle', text: state || '未知', dotClass: 'dot-idle', badgeClass: 'hist-mark--idle' }
}

export type StatusStageTone = 'done' | 'now' | 'wait' | 'err' | 'pending'

export interface StatusStageChip {
  key: string
  label: string
  tone: StatusStageTone
}

export interface StatusCardModel {
  title: string
  badgeText: string
  badgeTone: 'ok' | 'warn' | 'info' | 'err' | 'idle'
  highlightWarn: boolean
  summary: string
  stages: StatusStageChip[]
  canOpenReport: boolean
  parallel?: boolean
}

export function buildResearchStatusCard(params: {
  entryLabel: string
  state: string
  hasPaidPlan: boolean
  hasReport: boolean
  queuePosition?: number | null
  waiting?: boolean
  partial?: boolean
}): StatusCardModel {
  const { entryLabel, state, hasPaidPlan, hasReport, queuePosition, waiting = false, partial = false } = params
  const confirmLabel = hasPaidPlan ? '待你确认（付费前）' : '待确认'
  const queueLabel = state === 'queued' && queuePosition ? `排队第 ${queuePosition} 位` : '排队'

  const stages: StatusStageChip[] = []
  if (state === 'clarifying') {
    stages.push(
      { key: 'clarify', label: '待补充范围', tone: 'wait' },
      { key: 'confirm', label: confirmLabel, tone: 'pending' },
      { key: 'run', label: '运行中', tone: 'pending' },
      { key: 'done', label: '完成', tone: 'pending' },
    )
    return {
      title: `${entryLabel} · 需要补充范围`,
      badgeText: '待补充',
      badgeTone: 'warn',
      highlightWarn: false,
      summary: '请先在上方选择或补充调研范围，确认后才会入队执行。',
      stages,
      canOpenReport: hasReport,
    }
  }

  if (state === 'draft') {
    stages.push(
      { key: 'confirm', label: confirmLabel, tone: 'wait' },
      { key: 'queue', label: '排队', tone: 'pending' },
      { key: 'run', label: '运行中', tone: 'pending' },
      { key: 'done', label: '完成', tone: 'pending' },
    )
    return {
      title: hasPaidPlan ? `${entryLabel} · 待你确认（付费前）` : `${entryLabel} · 待确认开始`,
      badgeText: hasPaidPlan ? '付费前确认' : '待确认',
      badgeTone: 'warn',
      highlightWarn: hasPaidPlan,
      summary: hasPaidPlan
        ? '尚未发起外部付费调用；请核对参数与预计调用次数后，点击下方按钮确认。'
        : '请核对调研范围与已有数据覆盖情况，点击确认后开始生成报告。',
      stages,
      canOpenReport: hasReport,
    }
  }

  if (state === 'queued') {
    stages.push(
      { key: 'queue', label: queueLabel, tone: 'wait' },
      { key: 'run', label: '运行中', tone: 'pending' },
      { key: 'done', label: '完成', tone: 'pending' },
    )
    return {
      title: `${entryLabel} · 排队等待执行`,
      badgeText: queueLabel,
      badgeTone: 'warn',
      highlightWarn: false,
      summary: '当前同时运行已满，前序任务结束后会自动开始，无需重复提交。',
      stages,
      canOpenReport: hasReport,
    }
  }

  if (state === 'running') {
    stages.push(
      { key: 'queue', label: '排队', tone: 'done' },
      { key: 'run', label: waiting ? '运行中（待处理）' : '运行中', tone: waiting ? 'wait' : 'now' },
      { key: 'done', label: '完成', tone: 'pending' },
    )
    return {
      title: waiting ? `${entryLabel} · 步骤读取失败待处理` : `${entryLabel} · 正在运行`,
      badgeText: waiting ? '待处理' : '运行中',
      badgeTone: waiting ? 'warn' : 'info',
      highlightWarn: waiting,
      summary: waiting
        ? '有步骤读取失败，请在步骤卡中选择重试或跳过。'
        : '完成后可点击本卡片上的「打开报告」查看，不会自动弹出打断当前浏览。',
      stages,
      canOpenReport: hasReport,
    }
  }

  if (state === 'reported') {
    stages.push(
      { key: 'queue', label: '排队', tone: 'done' },
      { key: 'run', label: '运行中', tone: 'done' },
      { key: 'done', label: partial ? '部分完成' : '完成', tone: partial ? 'wait' : 'done' },
    )
    return {
      title: partial ? `${entryLabel} · 报告已生成（部分完成）` : `${entryLabel} · 报告已就绪`,
      badgeText: partial ? '部分完成' : '已完成',
      badgeTone: partial ? 'warn' : 'ok',
      highlightWarn: false,
      summary: '点击「打开报告」在右侧面板查看一页纸摘要与完整报告，支持一键放大与导出。',
      stages,
      canOpenReport: hasReport,
    }
  }

  const terminalMap: Record<string, { badge: string; tone: 'warn' | 'err' | 'idle'; summary: string }> = {
    blocked: { badge: '无可用数据', tone: 'warn', summary: '当前范围暂无可用数据，请修改调研范围后重试。' },
    stopped: { badge: '已停止', tone: 'idle', summary: '已停止本次调研，已保留当前范围与已读数据。' },
    interrupted: { badge: '已中断', tone: 'err', summary: '执行过程中断，可核对范围后重新生成报告。' },
    failed: { badge: '执行失败', tone: 'err', summary: '本次调研执行失败，可查看步骤或修改范围后重试。' },
  }
  const info = terminalMap[state] ?? { badge: state || '未知', tone: 'idle' as const, summary: '' }
  return {
    title: `${entryLabel} · ${info.badge}`,
    badgeText: info.badge,
    badgeTone: info.tone,
    highlightWarn: info.tone === 'warn',
    summary: info.summary,
    stages: [
      { key: 'run', label: '执行阶段', tone: info.tone === 'err' ? 'err' : 'pending' },
      { key: 'end', label: info.badge, tone: info.tone === 'err' ? 'err' : 'wait' },
    ],
    canOpenReport: hasReport,
  }
}

export function buildVocStatusCard(params: {
  title: string
  state: string
  hasReport: boolean
  queuePosition?: number | null
  done?: number
  total?: number
  partial?: boolean
}): StatusCardModel {
  const { title, state, hasReport, queuePosition, done = 0, total = 0, partial = false } = params
  const label = title || '单 ASIN VOC'

  if (state === 'clarifying') {
    return {
      title: `${label} · 待选变体`,
      badgeText: '待选变体',
      badgeTone: 'warn',
      highlightWarn: false,
      summary: '不同变体分开分析不合并，请先在上方点选具体变体。',
      stages: [
        { key: 'pick', label: '待选变体', tone: 'wait' },
        { key: 'confirm', label: '待确认', tone: 'pending' },
        { key: 'run', label: '运行中', tone: 'pending' },
        { key: 'done', label: '完成', tone: 'pending' },
      ],
      canOpenReport: hasReport,
    }
  }

  if (state === 'draft') {
    return {
      title: `${label} · 待确认范围`,
      badgeText: '待确认',
      badgeTone: 'warn',
      highlightWarn: false,
      summary: '仅读自家库评论与退货留言，无外部付费调用；核对条数后点击确认开始分析。',
      stages: [
        { key: 'confirm', label: '待确认', tone: 'wait' },
        { key: 'queue', label: '排队', tone: 'pending' },
        { key: 'run', label: '运行中', tone: 'pending' },
        { key: 'done', label: '完成', tone: 'pending' },
      ],
      canOpenReport: hasReport,
    }
  }

  if (state === 'queued') {
    const qText = queuePosition ? `排队第 ${queuePosition} 位` : '排队中'
    return {
      title: `${label} · 排队等待执行`,
      badgeText: qText,
      badgeTone: 'warn',
      highlightWarn: false,
      summary: '前序任务结束后会自动开始，完成后可点击本卡片打开报告。',
      stages: [
        { key: 'queue', label: qText, tone: 'wait' },
        { key: 'run', label: '运行中', tone: 'pending' },
        { key: 'done', label: '完成', tone: 'pending' },
      ],
      canOpenReport: hasReport,
    }
  }

  if (state === 'running') {
    const progText = total > 0 ? `运行中（${done}/${total}）` : '运行中'
    return {
      title: `${label} · 正在分析`,
      badgeText: progText,
      badgeTone: 'info',
      highlightWarn: false,
      summary: '正在逐条分析评论与退货留言；完成后可点「打开报告」查看，不会自动弹出。',
      stages: [
        { key: 'queue', label: '排队', tone: 'done' },
        { key: 'run', label: progText, tone: 'now' },
        { key: 'done', label: '完成', tone: 'pending' },
      ],
      canOpenReport: hasReport,
    }
  }

  if (state === 'reported') {
    return {
      title: partial ? `${label} · VOC 报告已生成（部分完成）` : `${label} · VOC 报告已就绪`,
      badgeText: partial ? '部分完成' : '已完成',
      badgeTone: partial ? 'warn' : 'ok',
      highlightWarn: false,
      summary: '所选站点单列、泛欧同款并列展示；点击「打开报告」在右侧面板查看。',
      stages: [
        { key: 'queue', label: '排队', tone: 'done' },
        { key: 'run', label: '运行中', tone: 'done' },
        { key: 'done', label: partial ? '部分完成' : '完成', tone: partial ? 'wait' : 'done' },
      ],
      canOpenReport: hasReport,
    }
  }

  const map: Record<string, { badge: string; tone: 'warn' | 'err' | 'idle'; summary: string }> = {
    blocked: { badge: '无可用文字', tone: 'warn', summary: '当前范围暂无可用评论或退货留言，可放宽时间或切换站点。' },
    stopped: { badge: '已停止', tone: 'idle', summary: '已停止分析，已完成条目已保留，下次启动直接复用。' },
    interrupted: { badge: '已中断', tone: 'err', summary: '分析任务已中断，已完成条目已保存，可继续处理剩余条目。' },
    failed: { badge: '分析失败', tone: 'err', summary: '分析执行失败，已完成条目已保留，可重试未完成项。' },
  }
  const info = map[state] ?? { badge: state || '未知', tone: 'idle' as const, summary: '' }
  return {
    title: `${label} · ${info.badge}`,
    badgeText: info.badge,
    badgeTone: info.tone,
    highlightWarn: info.tone === 'warn',
    summary: info.summary,
    stages: [{ key: 'end', label: info.badge, tone: info.tone === 'err' ? 'err' : 'wait' }],
    canOpenReport: hasReport,
  }
}

export function buildPackageStatusCard(params: {
  title: string
  state: string
  hasReport: boolean
  queuePosition?: number | null
  doneSteps?: number
  totalSteps?: number
}): StatusCardModel {
  const { title, state, hasReport, queuePosition, doneSteps = 0, totalSteps = 0 } = params
  const label = title || '功能包运行'

  if (state === 'queued') {
    const qText = queuePosition ? `排队第 ${queuePosition} 位` : '排队中'
    return {
      title: `${label} · 排队等待执行`,
      badgeText: qText,
      badgeTone: 'warn',
      highlightWarn: false,
      summary: '轮到后自动按只读口径执行，不发起外部付费调用。',
      stages: [
        { key: 'queue', label: qText, tone: 'wait' },
        { key: 'run', label: '运行中', tone: 'pending' },
        { key: 'done', label: '完成', tone: 'pending' },
      ],
      canOpenReport: hasReport,
    }
  }

  if (state === 'running') {
    const runText = totalSteps > 0 ? `运行中（${doneSteps}/${totalSteps} 步）` : '运行中'
    return {
      title: `${label} · 正在执行`,
      badgeText: runText,
      badgeTone: 'info',
      highlightWarn: false,
      summary: '完成后可点击本卡片上的「打开报告」查看，不会自动弹出打断浏览。',
      stages: [
        { key: 'queue', label: '排队', tone: 'done' },
        { key: 'run', label: runText, tone: 'now' },
        { key: 'done', label: '完成', tone: 'pending' },
      ],
      canOpenReport: hasReport,
    }
  }

  if (state === 'done' || state === 'partial') {
    const isPartial = state === 'partial'
    return {
      title: isPartial ? `${label} · 报告已生成（部分完成）` : `${label} · 报告已就绪`,
      badgeText: isPartial ? '部分完成' : '已完成',
      badgeTone: isPartial ? 'warn' : 'ok',
      highlightWarn: false,
      summary: '点击「打开报告」在右侧面板查看指标、图表与数据表，支持一键放大和步骤定位。',
      stages: [
        { key: 'queue', label: '排队', tone: 'done' },
        { key: 'run', label: '运行中', tone: 'done' },
        { key: 'done', label: isPartial ? '部分完成' : '完成', tone: isPartial ? 'wait' : 'done' },
      ],
      canOpenReport: hasReport,
    }
  }

  const isErr = state === 'failed' || state === 'interrupted'
  const badge = state === 'failed' ? '运行失败' : state === 'interrupted' ? '已中断' : '已停止'
  return {
    title: `${label} · ${badge}`,
    badgeText: badge,
    badgeTone: isErr ? 'err' : 'idle',
    highlightWarn: false,
    summary: '可展开下方步骤查看原因，或调整参数后重新运行。',
    stages: [{ key: 'end', label: badge, tone: isErr ? 'err' : 'pending' }],
    canOpenReport: hasReport,
  }
}

export interface CoreColumnSelection {
  coreIds: Set<string>
  extraIds: Set<string>
  coreColumns: InternalQueryColumn[]
  extraColumns: InternalQueryColumn[]
  hasExtra: boolean
}

const HIGH_PRIORITY_COL_PATTERN =
  /(^|_)(sku|asin|msku|fnsku|site|market|country|shop|store|date|day|month|week|period|order|unit|qty|sale|revenue|amount|gmv|spend|cost|ad|acos|roas|stock|inventory|aging|age|rate|ratio|mom|yoy|delta|diff|status|name|title|currency|ccy)($|_)/i

const HIGH_PRIORITY_LABEL_PATTERN =
  /(SKU|ASIN|站点|店铺|日期|周期|月份|单量|销量|订单|销售额|金额|花费|广告|库存|可售|库龄|环比|同比|转化|退货|状态|币种|货币|单位)/i

const MONEY_COL_PATTERN =
  /(^|_)(sales?|revenue|amount|gmv|spend|cost|price|profit|fee|value|margin|gross|net)($|_)/i

const MONEY_LABEL_PATTERN =
  /(销售额|金额|花费|费用|货值|单价|售价|利润|毛利|净利|客单价|成交额|成本|营收|广告费)/i

const CURRENCY_OR_UNIT_COL_PATTERN =
  /(^|_)(currency|ccy|unit|uom)($|_)/i

const CURRENCY_OR_UNIT_LABEL_PATTERN =
  /(币种|货币|单位)/i

function isMoneyColumn(col: InternalQueryColumn): boolean {
  return MONEY_COL_PATTERN.test(col.id) || MONEY_LABEL_PATTERN.test(col.label)
}

function isCurrencyOrUnitColumn(col: InternalQueryColumn): boolean {
  return CURRENCY_OR_UNIT_COL_PATTERN.test(col.id) || CURRENCY_OR_UNIT_LABEL_PATTERN.test(col.label)
}

function isHighPriorityColumn(col: InternalQueryColumn): boolean {
  return HIGH_PRIORITY_COL_PATTERN.test(col.id) || HIGH_PRIORITY_LABEL_PATTERN.test(col.label)
}

/**
 * Select 5~6 core columns for wide internal-data tables while preserving all columns
 * and original column order. Column 0 is always core (sticky first column).
 * If any core column is a monetary column, any existing currency/unit column in the
 * result set is guaranteed to remain in core columns (evicting a lower-priority
 * non-monetary column if needed, never exceeding `maxCore` and never fabricating
 * columns that are absent).
 */
export function selectCoreColumns(
  columns: readonly InternalQueryColumn[],
  maxCore = 6,
): CoreColumnSelection {
  const limit = Math.max(1, Math.trunc(maxCore))
  if (columns.length <= limit) {
    const coreIds = new Set(columns.map((c) => c.id))
    return {
      coreIds,
      extraIds: new Set<string>(),
      coreColumns: [...columns],
      extraColumns: [],
      hasExtra: false,
    }
  }

  const chosenIndices = new Set<number>([0])

  // Pass 1: high-signal identifier & KPI columns in original order.
  for (let i = 1; i < columns.length && chosenIndices.size < limit; i++) {
    if (isHighPriorityColumn(columns[i]!)) {
      chosenIndices.add(i)
    }
  }

  // Pass 2: fill remaining slots up to limit in original column order.
  for (let i = 1; i < columns.length && chosenIndices.size < limit; i++) {
    chosenIndices.add(i)
  }

  // Pass 3: if any chosen column is monetary, guarantee existing currency/unit columns are included.
  const hasMoneyInCore = Array.from(chosenIndices).some((idx) => isMoneyColumn(columns[idx]!))
  if (hasMoneyInCore) {
    const missingQualifierIndices: number[] = []
    for (let i = 0; i < columns.length; i++) {
      if (!chosenIndices.has(i) && isCurrencyOrUnitColumn(columns[i]!)) {
        missingQualifierIndices.push(i)
      }
    }
    for (const qIdx of missingQualifierIndices) {
      if (chosenIndices.size < limit) {
        chosenIndices.add(qIdx)
        continue
      }
      // Find lowest-priority evictable column (never idx 0, never money, never currency/unit).
      const candidates = Array.from(chosenIndices).filter((idx) => {
        if (idx === 0) return false
        const col = columns[idx]!
        return !isMoneyColumn(col) && !isCurrencyOrUnitColumn(col)
      })
      if (candidates.length === 0) break
      const nonHigh = candidates.filter((idx) => !isHighPriorityColumn(columns[idx]!))
      const evictIdx =
        nonHigh.length > 0 ? nonHigh[nonHigh.length - 1]! : candidates[candidates.length - 1]!
      chosenIndices.delete(evictIdx)
      chosenIndices.add(qIdx)
    }
  }

  const coreIds = new Set<string>()
  const extraIds = new Set<string>()
  const coreColumns: InternalQueryColumn[] = []
  const extraColumns: InternalQueryColumn[] = []

  columns.forEach((col, idx) => {
    if (chosenIndices.has(idx)) {
      coreIds.add(col.id)
      coreColumns.push(col)
    } else {
      extraIds.add(col.id)
      extraColumns.push(col)
    }
  })

  return {
    coreIds,
    extraIds,
    coreColumns,
    extraColumns,
    hasExtra: extraColumns.length > 0,
  }
}

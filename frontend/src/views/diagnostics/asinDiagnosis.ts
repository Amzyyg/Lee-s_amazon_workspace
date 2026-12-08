// View models of the independent ASIN diagnostics page (pure: no Vue, no network). Nothing here invents a figure or a cause:
// every number comes from the loaded ASIN response, unknown stays unknown (never 0), and a missing new-contract field makes
// the corresponding view "unavailable" instead of a fabricated success.
//
// Accounting facts (confirmed by the user, delivered by the backend): netProfit is FINAL after all fees including ads and
// refunds; profitBeforeAds = netProfit + the absolute same-ASIN ad spend (an add-back, no second subtraction).
import { t } from '../../i18n'
import type {
  BdAdChild,
  BdCampaignRoot,
  BdChange,
  BdEvidenceState,
  BdProfitClass,
  BdStock,
  BdStockAging,
  DiagnosticsAsin,
} from '../../types/businessDiagnostics'
import { BD_AGING_KEYS } from '../../types/businessDiagnostics'
import { DASH, deriveChange, fmt, fmtPct, moneyText, reasonText, toNum } from './diagnosticsFormat'

// ---------------------------------------------------------------- shared

/** The net profit convention is only "confirmed" when THIS response says so (never inferred from an older API). */
export function convention(data: Pick<DiagnosticsAsin, 'profitBridge'>): { confirmed: boolean } {
  const c = data.profitBridge.convention
  return { confirmed: c.state === 'userConfirmed' && c.netProfitIncludesAdSpend === true }
}

export function sellableText(stock: Pick<BdStock, 'sellableDaysState' | 'sellableDays'>): string {
  if (stock.sellableDaysState === 'infinite') return t('bd.sellable.infinite')
  if (stock.sellableDaysState === 'missing' || stock.sellableDays === null) return t('bd.sellable.missing')
  return t('bd.days', { value: fmt(stock.sellableDays, 'days') })
}

// ---------------------------------------------------------------- the four KPI cards

export interface AsinKpi {
  key: 'netProfit' | 'units' | 'stock' | 'adSpend'
  label: string
  /** Primary number (already formatted; the dash when unknown). */
  main: string
  /** Parenthetical secondary figure, e.g. "(-9.9%)". */
  suffix: string
  /** Unit shown after the primary number (null when the number is unknown or has no unit). */
  unit: string | null
  loss: boolean
  helper: string
  tip: string
  /** Labelled actual quantities (stock card only): never merged into one number. */
  rows: Array<{ key: string; label: string; value: string; title: string | null }>
}

type KpiInput = Pick<DiagnosticsAsin, 'performance' | 'stock' | 'profitDiagnosis' | 'profitBridge'>

/** Exactly four cards of the recent 7 days (netProfit, units + GMV, stock + sellable days, ad spend + share of GMV). */
export function buildAsinKpis(data: KpiInput, unit: string): AsinKpi[] {
  const m = data.performance.d7.metrics
  const stock = data.stock
  const confirmed = convention(data).confirmed
  const paren = (text: string): string => `(${text})`
  const days = stock.sellableDaysState === 'infinite' ? '∞' : stock.sellableDaysState === 'missing' || stock.sellableDays === null ? DASH : t('bd.days', { value: fmt(stock.sellableDays, 'days') })
  const missing = t('bd.asin.kpi.notReturned')
  const qty = (value: string | null): string => fmt(value, 'count')
  return [
    {
      key: 'netProfit',
      label: t('bd.asin.kpi.netProfit'),
      main: fmt(m.netProfit, 'money'),
      suffix: paren(fmtPct(m.ratios.netMargin)),
      unit: m.netProfit === null ? null : unit,
      loss: (toNum(m.netProfit) ?? 0) < 0,
      helper: t('bd.asin.kpi.netProfitHelper'),
      tip: confirmed ? t('bd.asin.kpi.netProfitTipConfirmed') : t('bd.asin.kpi.netProfitTipUnconfirmed'),
      rows: [],
    },
    {
      key: 'units',
      label: t('bd.asin.kpi.units'),
      main: fmt(m.units, 'count'),
      suffix: paren(moneyText(m.sales, unit)),
      unit: null,
      loss: false,
      helper: t('bd.asin.kpi.unitsHelper'),
      tip: t('bd.asin.kpi.unitsTip', { unit }),
      rows: [],
    },
    {
      key: 'stock',
      label: t('bd.asin.kpi.stock'),
      main: qty(stock.available),
      suffix: paren(days),
      unit: null,
      loss: false,
      helper: '',
      tip: t('bd.asin.kpi.stockTip'),
      rows: [
        { key: 'available', label: t('bd.asin.kpi.available'), value: qty(stock.available), title: null },
        { key: 'inbound', label: t('bd.asin.kpi.inbound'), value: qty(stock.inbound), title: stock.inbound === null ? missing : null },
        { key: 'reserved', label: t('bd.asin.kpi.reserved'), value: qty(stock.reserved), title: stock.reserved === null ? missing : null },
      ],
    },
    {
      key: 'adSpend',
      label: t('bd.asin.kpi.adSpend'),
      main: fmt(m.adSpend, 'money'),
      suffix: paren(fmtPct(data.profitDiagnosis?.adSpendShare ?? null)),
      unit: m.adSpend === null ? null : unit,
      loss: false,
      helper: t('bd.asin.kpi.adSpendHelper'),
      tip: t('bd.asin.kpi.adSpendTip', { unit }),
      rows: [],
    },
  ]
}

// ---------------------------------------------------------------- loss diagnosis

export type EvidenceTarget = 'profit' | 'ads' | 'stock'

export interface DiagnosisItem {
  id: EvidenceTarget
  title: string
  detail: string
  action: string
  tone: 'bad' | 'warn'
}

export interface DiagnosisFact {
  key: string
  label: string
  value: string
  loss: boolean
  hint: string | null
}

export interface LossDiagnosisView {
  state: 'ready' | 'unavailable'
  classification: BdProfitClass | null
  evidenceState: BdEvidenceState | null
  headline: string
  facts: DiagnosisFact[]
  /** Priority investigation, strongest first. One result per cause: net loss and a negative average per unit are ONE fact. */
  investigate: DiagnosisItem[]
  /** Evidence not flagged by the diagnosis; still one click away. */
  others: EvidenceTarget[]
  pending: string[]
}

type DiagnosisInput = Pick<DiagnosticsAsin, 'profitDiagnosis' | 'profitBridge' | 'stock' | 'performance' | 'advertising'>

/** A short unit-less amount for sentences; the card/table carry units. */
const amount = (value: string | null, unit: string): string => moneyText(value, unit)

/**
 * The compact loss diagnosis: confirmed facts, a prioritised investigation list (diagnosis → evidence → where to look next)
 * and what still needs verification. `bestAdObject` is the name of the direct applicable advertising object when one is known.
 */
export function buildLossDiagnosis(data: DiagnosisInput, unit: string, bestAdObject: string | null): LossDiagnosisView {
  const diagnosis = data.profitDiagnosis
  const m = data.performance.d7.metrics
  const stock = data.stock
  const pending: string[] = []

  if (diagnosis === null) {
    return {
      state: 'unavailable',
      classification: null,
      evidenceState: null,
      headline: t('bd.dx.unavailable'),
      facts: knownFacts(data, unit),
      investigate: [],
      others: ['profit', 'ads', 'stock'],
      pending: [],
    }
  }

  const confirmed = convention(data).confirmed
  const net = amount(diagnosis.netProfit, unit)
  const before = amount(diagnosis.profitBeforeAds, unit)
  const ad = amount(diagnosis.adSpend, unit)
  const headline = ((): string => {
    switch (diagnosis.classification) {
      case 'beforeAdsNonPositive':
        return t('bd.dx.headline.beforeAdsNonPositive', { net, before })
      case 'adSpendExceedsContribution':
        return t('bd.dx.headline.adSpendExceedsContribution', { net, before, ad })
      case 'profitable':
        return t('bd.dx.headline.profitable', { net })
      case 'breakEven':
        return t('bd.dx.headline.breakEven', { net })
      default:
        return t('bd.dx.headline.insufficient')
    }
  })()

  const facts: DiagnosisFact[] = [
    { key: 'net', label: confirmed ? t('bd.dx.fact.netProfitFinal') : t('bd.dx.fact.netProfit'), value: net, loss: (toNum(diagnosis.netProfit) ?? 0) < 0, hint: null },
    { key: 'before', label: t('bd.dx.fact.beforeAds'), value: before, loss: (toNum(diagnosis.profitBeforeAds) ?? 0) < 0, hint: null },
    {
      key: 'ad',
      label: t('bd.dx.fact.adSpend'),
      value: diagnosis.adSpendShare === null ? ad : `${ad} · ${t('bd.dx.fact.adShare', { share: fmtPct(diagnosis.adSpendShare) })}`,
      loss: false,
      hint: null,
    },
  ]
  if (diagnosis.netProfitPerUnit !== null || diagnosis.profitBeforeAdsPerUnit !== null) {
    // The negative average per unit is the same result as the net loss: one line, with its limit stated.
    facts.push({
      key: 'perUnit',
      label: t('bd.dx.fact.perUnit'),
      value: `${diagnosis.netProfitPerUnit === null ? DASH : fmt(String(diagnosis.netProfitPerUnit), 'money')} · ${t('bd.dx.fact.perUnitBefore')} ${diagnosis.profitBeforeAdsPerUnit === null ? DASH : fmt(String(diagnosis.profitBeforeAdsPerUnit), 'money')}`,
      loss: (diagnosis.netProfitPerUnit ?? 0) < 0,
      hint: t('bd.dx.fact.perUnitTip'),
    })
  }

  const investigate: DiagnosisItem[] = []
  const spends = (toNum(diagnosis.adSpend) ?? 0) > 0
  const profitItem = (text: string): DiagnosisItem => ({ id: 'profit', title: t('bd.dx.item.profit.title'), detail: text, action: t('bd.dx.item.profit.action'), tone: 'bad' })
  const adsItem = (text: string, tone: 'bad' | 'warn'): DiagnosisItem => ({
    id: 'ads',
    title: t('bd.dx.item.ads.title'),
    detail: text,
    action: bestAdObject === null ? t('bd.dx.item.ads.actionAll') : t('bd.dx.item.ads.actionObject', { name: bestAdObject }),
    tone,
  })
  if (diagnosis.classification === 'beforeAdsNonPositive') {
    investigate.push(profitItem(t('bd.dx.item.profit.beforeAds')))
    if (spends) investigate.push(adsItem(t('bd.dx.item.ads.spending'), 'warn'))
  } else if (diagnosis.classification === 'adSpendExceedsContribution') {
    investigate.push(adsItem(t('bd.dx.item.ads.exceeds'), 'bad'))
    investigate.push({ ...profitItem(t('bd.dx.item.profit.context')), tone: 'warn' })
  }
  // Stock turnover: an associated operating risk, never presented as the proven cause of the net result.
  if (diagnosis.classification !== 'insufficient') {
    const days = sellableText(stock)
    if (stock.noSalesWithStock === true) investigate.push({ id: 'stock', title: t('bd.dx.item.stock.title'), detail: t('bd.dx.item.stock.noSales'), action: t('bd.dx.item.stock.action'), tone: 'warn' })
    else if (stock.slowStock === true) investigate.push({ id: 'stock', title: t('bd.dx.item.stock.title'), detail: t('bd.dx.item.stock.slow', { days }), action: t('bd.dx.item.stock.action'), tone: 'warn' })
    else if (stock.lowStock === true) investigate.push({ id: 'stock', title: t('bd.dx.item.stock.title'), detail: t('bd.dx.item.stock.low', { days }), action: t('bd.dx.item.stock.action'), tone: 'warn' })
  }

  // Pending verification: only what the response itself cannot settle.
  if (diagnosis.classification !== 'profitable') pending.push(t('bd.dx.pending.cost'))
  const coverage = m.coverage
  if (coverage.state !== 'complete') pending.push(t('bd.dx.pending.coverage', { present: coverage.presentDays, expected: coverage.expectedDays }))
  if (diagnosis.changes.netProfit.baselineState === 'missing') pending.push(t('bd.dx.pending.baseline'))
  if (stock.sellableDaysState === 'missing' || stock.sellableDays === null) pending.push(t('bd.dx.pending.stock'))
  const attribution = [...diagnosis.reasonCodes, ...data.advertising.trend.reasonCodes].includes('provisionalAttribution')
  if (attribution) pending.push(t('bd.caveat.attribution'))
  const reasons = [...new Set(diagnosis.reasonCodes.filter((code) => code !== 'provisionalAttribution'))]
  if (reasons.length > 0) pending.push(t('bd.dx.pending.reasons', { reasons: reasons.map(reasonText).join('、') }))

  const prioritised = new Set(investigate.map((item) => item.id))
  return {
    state: 'ready',
    classification: diagnosis.classification,
    evidenceState: diagnosis.evidenceState,
    headline,
    facts,
    investigate,
    others: (['profit', 'ads', 'stock'] as const).filter((id) => !prioritised.has(id)),
    pending,
  }
}

/**
 * The evidence to open first: the PRIMARY accounting investigation (profit or advertising) of a ready diagnosis, i.e. the first
 * prioritised profit/ads entry. Stock turnover is an associated risk, never the primary accounting branch; no diagnosis → profit.
 */
export function primaryEvidence(view: Pick<LossDiagnosisView, 'state' | 'investigate'>): EvidenceTarget {
  if (view.state !== 'ready') return 'profit'
  return view.investigate.find((item) => item.id === 'profit' || item.id === 'ads')?.id ?? 'profit'
}

/** Known old metrics only (no diagnosis field returned): shown as facts, never as a conclusion. */
function knownFacts(data: DiagnosisInput, unit: string): DiagnosisFact[] {
  const m = data.performance.d7.metrics
  return [
    { key: 'net', label: t('bd.dx.fact.netProfit'), value: amount(m.netProfit, unit), loss: (toNum(m.netProfit) ?? 0) < 0, hint: null },
    { key: 'ad', label: t('bd.dx.fact.adSpend'), value: amount(m.adSpend, unit), loss: false, hint: null },
  ]
}

// ---------------------------------------------------------------- profit evidence (recent7 vs previous7)

export interface ProfitEvidenceRow {
  key: 'netProfit' | 'profitBeforeAds' | 'adSpend' | 'realizedSalesPerUnit' | 'refundAmount'
  label: string
  change: BdChange
  /** Spend-like rows never judge the direction; the rest colour a rise good / a fall bad (refund: the reverse). */
  polarity: 'higherBetter' | 'lowerBetter' | 'neutral'
}

export function profitEvidenceRows(diagnosis: NonNullable<DiagnosisInput['profitDiagnosis']>): ProfitEvidenceRow[] {
  return [
    { key: 'netProfit', label: t('bd.pe.row.netProfit'), change: diagnosis.changes.netProfit, polarity: 'higherBetter' },
    { key: 'profitBeforeAds', label: t('bd.pe.row.beforeAds'), change: diagnosis.changes.profitBeforeAds, polarity: 'higherBetter' },
    { key: 'adSpend', label: t('bd.pe.row.adSpend'), change: diagnosis.changes.adSpend, polarity: 'neutral' },
    { key: 'realizedSalesPerUnit', label: t('bd.pe.row.realized'), change: diagnosis.changes.realizedSalesPerUnit, polarity: 'neutral' },
    { key: 'refundAmount', label: t('bd.pe.row.refund'), change: diagnosis.changes.refundAmount, polarity: 'neutral' },
  ]
}

// ---------------------------------------------------------------- stock aging

export interface AgingBarView {
  key: string
  label: string
  quantity: string
  /** The server ratio as text (the dash when unknown). */
  ratioText: string
  /** Visual track fill only, clamped to 0..100; the numeric ratio text stays the real value. */
  fill: number
  over: boolean
  missing: boolean
}

export interface AgingView {
  state: 'complete' | 'partial' | 'unavailable' | 'absent'
  bars: AgingBarView[]
  denominator: string
  warnings: string[]
}

/**
 * Five aging bars in the contract order. A bucket the server did not send, or whose quantity/ratio is null, stays unknown
 * (dash, empty track): it is never turned into 0 and the ratios are never re-normalised to 100 %.
 */
export function buildAgingView(aging: BdStockAging | null): AgingView {
  if (aging === null) return { state: 'absent', bars: [], denominator: DASH, warnings: [t('bd.stock.aging.noBlock')] }
  const warnings: string[] = []
  const byKey = new Map(aging.buckets.map((bucket) => [bucket.key, bucket]))
  let incomplete = false
  const bars = BD_AGING_KEYS.map((key): AgingBarView => {
    const bucket = byKey.get(key) ?? null
    const quantity = bucket?.quantity ?? null
    const ratio = bucket?.ratio ?? null
    if (bucket === null || quantity === null || ratio === null) incomplete = true
    const label = t(`bd.stock.aging.bucket.${key}`)
    return {
      key,
      label,
      quantity: fmt(quantity, 'count'),
      ratioText: fmtPct(ratio),
      fill: ratio === null ? 0 : Math.min(100, Math.max(0, ratio * 100)),
      over: ratio !== null && ratio > 1,
      missing: bucket === null || (quantity === null && ratio === null),
    }
  })
  if (aging.state === 'unavailable') warnings.push(t('bd.stock.aging.unavailable'))
  else if (aging.state === 'partial' || incomplete) warnings.push(t('bd.stock.aging.partial'))
  const difference = toNum(aging.balanceDifference)
  if (difference !== null && difference !== 0) warnings.push(t('bd.stock.aging.imbalance', { diff: fmt(aging.balanceDifference, 'count') }))
  const total = toNum(aging.bucketTotal)
  const known = aging.buckets.map((bucket) => toNum(bucket.quantity))
  if (total !== null && !incomplete && known.every((value) => value !== null)) {
    const sum = (known as number[]).reduce((acc, value) => acc + value, 0)
    if (Math.abs(sum - total) > 1e-9) warnings.push(t('bd.stock.aging.sumMismatch'))
  }
  for (const bar of bars) if (bar.over) warnings.push(t('bd.stock.aging.over', { bucket: bar.label }))
  return { state: aging.state, bars, denominator: fmt(aging.denominator, 'count'), warnings }
}

// ---------------------------------------------------------------- advertising priority objects

export interface AdPriority {
  key: string
  name: string
  adType: string
  /** Ordered reason texts (observations, never "proven avoidable loss"). */
  reasons: string[]
  spend: string | null
  currency: string | null
  shared: boolean
  sharedCount: number
  /** Sort value (spend). */
  weight: number
}

/** Campaign roots with spend but no attributed orders in the recent 7 days, biggest spend first. Built from the roots already returned. */
export function priorityRoots(roots: readonly BdCampaignRoot[], limit = 5): { items: Array<AdPriority & { root: BdCampaignRoot }>; considered: number } {
  const items = roots
    .map((root) => ({ root, spend: toNum(root.spend7), orders: toNum(root.adOrders7) }))
    .filter((entry) => entry.spend !== null && entry.spend > 0 && entry.orders === 0)
    .sort((a, b) => (b.spend as number) - (a.spend as number) || (a.root.campaignName ?? a.root.campaignId).localeCompare(b.root.campaignName ?? b.root.campaignId))
    .slice(0, limit)
    .map(({ root, spend }) => ({
      key: `${root.adType}:${root.campaignId}`,
      name: root.campaignName ?? root.campaignId,
      adType: root.adType,
      reasons: [t('bd.adx.reason.noOrders')],
      spend: root.spend7,
      currency: root.currency,
      shared: root.association.status === 'mixed',
      sharedCount: root.association.asinCount,
      weight: spend as number,
      root,
    }))
  return { items, considered: roots.length }
}

/** recent7 vs previous7 of one drilled child, only when both segments were returned (never synthesised from another window). */
export function priorSevenCompare(child: BdAdChild): { recent: string | null; previous: string | null; change: BdChange; ordersRecent: string | null; ordersPrevious: string | null } | null {
  const recent = child.metrics.segments.recent7
  const previous = child.metrics.segments.previous7
  if (recent === undefined || previous === undefined) return null
  return {
    recent: recent.metrics.adSpend,
    previous: previous.metrics.adSpend,
    change: deriveChange(recent.metrics.adSpend, previous.metrics.adSpend),
    ordersRecent: recent.metrics.adOrders,
    ordersPrevious: previous.metrics.adOrders,
  }
}

/** Priority children of the CURRENTLY LOADED page of one level (never an exhaustive ranking when the level has more pages). */
export function priorityChildren(children: readonly BdAdChild[], limit = 3): Array<{ child: BdAdChild; reasons: string[]; weight: number }> {
  const out: Array<{ child: BdAdChild; reasons: string[]; weight: number }> = []
  for (const child of children) {
    const d7 = child.metrics.d7.metrics
    const spend = toNum(d7.adSpend)
    const orders = toNum(d7.adOrders)
    const reasons: string[] = []
    if (spend !== null && spend > 0 && orders === 0) reasons.push(t('bd.adx.reason.noOrders'))
    const compare = priorSevenCompare(child)
    if (compare !== null) {
      const now = toNum(compare.recent)
      const before = toNum(compare.previous)
      const ordersNow = toNum(compare.ordersRecent)
      const ordersBefore = toNum(compare.ordersPrevious)
      if (now !== null && before !== null && now > before && ordersNow !== null && ordersBefore !== null && ordersNow <= ordersBefore) reasons.push(t('bd.adx.reason.spendUp'))
    }
    if (reasons.length > 0) out.push({ child, reasons, weight: spend ?? 0 })
  }
  return out.sort((a, b) => b.weight - a.weight).slice(0, limit)
}

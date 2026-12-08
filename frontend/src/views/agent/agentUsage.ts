// Presentation of the CURRENT conversation's usage (docs/agent/USAGE-CONTRACT.md, version 1). Pure functions: nothing here requests anything, reads a
// timer or browser storage. The service's numbers are only formatted, never derived: no sum, no rate, no cost, no "0 for unknown".
//   - null  => unknown (rendered "Not provided"; for estimates/rates that cannot be computed: "Unavailable")
//   - 0     => a measured zero, rendered as 0
//   - input is the TOTAL prompt (cache included) and total = input + output, so cache is shown separately and never added again.
import { t } from '../../i18n'
import type { SessionUsage, UsageContext, UsageTotals } from '../../types/agent'

export interface UsageValue {
  /** false = unknown / unavailable (the text is the explicit label, never a number). */
  known: boolean
  text: string
}
export interface UsageRow {
  key: string
  label: string
  value: UsageValue
}
export interface UsageSegment {
  key: 'tokens' | 'context' | 'cache'
  label: string
  value: UsageValue
  /** The value is an estimate: it is shown with "≈". */
  approx: boolean
  /** Second value printed after a slash (cache read / hit rate). */
  extra: { label: string; value: UsageValue } | null
}
export type UsageMode = 'loading' | 'draft' | 'legacy' | 'ready'
/**
 * The remaining-context ring. It shows REMAINING / LIMIT (the service's raw `remaining`, never used/limit, cumulative tokens or the reserve-adjusted
 * `available`). Unknown stays unknown: no remaining figure (draft, legacy, partial, loading) is a neutral ring with an explicit label, never a percent.
 */
export interface ContextRing {
  state: 'known' | 'unknown'
  /** remaining / limit as a display-rounded 0..100 integer; null when unknown. */
  percent: number | null
  /** Unrounded remaining / limit * 100 (tests and aria); null when unknown. */
  exact: number | null
  tone: 'neutral' | 'ok' | 'warn' | 'danger'
  /** The visible text next to the ring: "60%" or the unknown label. */
  text: string
  /** Filled arc length for a circle of RING_RADIUS (0 when unknown). */
  dash: number
  circumference: number
}
export interface UsageView {
  mode: UsageMode
  /** A reply is running: the figures are the last COMPLETED measurement. */
  live: boolean
  /** Explains the draft / legacy / loading states ('' when ready). */
  message: string
  segments: UsageSegment[]
  /** Some calls returned no usage: figures cover recorded calls only. */
  partial: boolean
  partialWarning: string | null
  cumulative: UsageRow[] | null
  lastTurn: UsageRow[] | null
  /** Numeric context figures only (capacity / used / remaining / reserve / available). */
  context: UsageRow[] | null
  /** Model / channel / measured-at, kept apart from the numeric figures. */
  contextMeta: UsageRow[] | null
  ring: ContextRing
}

const trimZero = (text: string): string => text.replace(/\.0$/, '')

/** Compact count for the one-line summary: 842, 1.2k, 12k, 1.2M. */
export function compactNumber(n: number): string {
  if (n < 1000) return Number.isInteger(n) ? String(n) : trimZero(n.toFixed(1))
  if (n < 999_500) {
    const k = n / 1000
    return `${k < 10 ? trimZero(k.toFixed(1)) : String(Math.round(k))}k`
  }
  const m = n / 1_000_000
  return `${m < 10 ? trimZero(m.toFixed(1)) : String(Math.round(m))}M`
}

/** Exact count with thousands separators (details). */
export function exactNumber(n: number): string {
  return Number.isInteger(n) ? n.toLocaleString('en-US') : n.toLocaleString('en-US', { maximumFractionDigits: 2 })
}

/** A 0..1 fraction as a percentage; a positive fraction never rounds down to a misleading "0%". */
export function percentText(rate: number): string {
  const pct = rate * 100
  if (pct > 0 && pct < 0.1) return '<0.1%'
  return `${trimZero(pct.toFixed(1))}%`
}

const unknown = (): UsageValue => ({ known: false, text: t('agent.usage.unknown') })
const unavailable = (): UsageValue => ({ known: false, text: t('agent.usage.unavailable') })

/** Reported counts: null is "Not provided", a number (including 0) is shown as it is. */
export function tokenValue(n: number | null, style: 'compact' | 'exact'): UsageValue {
  return n === null ? unknown() : { known: true, text: style === 'compact' ? compactNumber(n) : exactNumber(n) }
}
/** Estimates and rates that the service could not compute: "Unavailable". */
function estimateValue(n: number | null, style: 'compact' | 'exact'): UsageValue {
  return n === null ? unavailable() : { known: true, text: style === 'compact' ? compactNumber(n) : exactNumber(n) }
}
export function rateValue(rate: number | null): UsageValue {
  return rate === null ? unavailable() : { known: true, text: percentText(rate) }
}

export function measuredAtText(value: string): string {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false })
}

function totalsRows(totals: UsageTotals): UsageRow[] {
  const exact = (n: number | null): UsageValue => tokenValue(n, 'exact')
  return [
    { key: 'input', label: t('agent.usage.fInput'), value: exact(totals.input) },
    { key: 'output', label: t('agent.usage.fOutput'), value: exact(totals.output) },
    { key: 'cacheRead', label: t('agent.usage.fCacheRead'), value: exact(totals.cacheRead) },
    { key: 'cacheWrite', label: t('agent.usage.fCacheWrite'), value: exact(totals.cacheWrite) },
    { key: 'total', label: t('agent.usage.fTotal'), value: exact(totals.total) },
    { key: 'hit', label: t('agent.usage.fHit'), value: rateValue(totals.cacheHitRate) },
    { key: 'calls', label: t('agent.usage.fCalls'), value: { known: true, text: exactNumber(totals.recordedCalls) } },
    { key: 'unavailableCalls', label: t('agent.usage.fUnavailableCalls'), value: { known: true, text: exactNumber(totals.unavailableCalls) } },
  ]
}

export const RING_RADIUS = 9
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS

/** remaining / limit * 100: 400 used of 1000 with 600 remaining fills 60% (not 40%). A positive remainder never shows 0%, a non-full one never shows 100%. */
export function contextRing(context: UsageContext | null | undefined): ContextRing {
  if (!context || context.remaining === null || context.limit <= 0) {
    return { state: 'unknown', percent: null, exact: null, tone: 'neutral', text: t('agent.usage.ringUnknown'), dash: 0, circumference: RING_CIRCUMFERENCE }
  }
  const exact = Math.min(100, Math.max(0, (context.remaining / context.limit) * 100))
  const percent = exact >= 100 ? 100 : exact <= 0 ? 0 : Math.min(99, Math.max(1, Math.round(exact)))
  const tone = percent > 30 ? 'ok' : percent > 10 ? 'warn' : 'danger'
  return { state: 'known', percent, exact, tone, text: `${percent}%`, dash: (RING_CIRCUMFERENCE * exact) / 100, circumference: RING_CIRCUMFERENCE }
}

function contextRows(context: UsageContext): UsageRow[] {
  const exact = (n: number | null): UsageValue => estimateValue(n, 'exact')
  return [
    { key: 'limit', label: t('agent.usage.cLimit'), value: { known: true, text: exactNumber(context.limit) } },
    { key: 'used', label: t('agent.usage.cUsed'), value: exact(context.used) },
    { key: 'remaining', label: t('agent.usage.cRemaining'), value: exact(context.remaining) },
    { key: 'reserve', label: t('agent.usage.cReserve'), value: { known: true, text: exactNumber(context.reserve) } },
    { key: 'available', label: t('agent.usage.cAvailable'), value: exact(context.available) },
  ]
}

function contextMetaRows(context: UsageContext): UsageRow[] {
  return [
    { key: 'model', label: t('agent.usage.cModel'), value: { known: true, text: context.modelId } },
    { key: 'channel', label: t('agent.usage.cChannel'), value: { known: true, text: context.channelId } },
    { key: 'measuredAt', label: t('agent.usage.cMeasuredAt'), value: { known: true, text: measuredAtText(context.measuredAt) } },
  ]
}

function segmentsOf(cumulative: UsageTotals | null, context: UsageContext | null): UsageSegment[] {
  return [
    { key: 'tokens', label: t('agent.usage.sumTokens'), value: tokenValue(cumulative?.total ?? null, 'compact'), approx: false, extra: null },
    // "Context left" is the RAW free context (remaining); the reserve-adjusted figure is in the details.
    { key: 'context', label: t('agent.usage.sumContext'), value: estimateValue(context?.remaining ?? null, 'compact'), approx: context?.remaining != null, extra: null },
    {
      key: 'cache',
      label: t('agent.usage.sumCache'),
      value: tokenValue(cumulative?.cacheRead ?? null, 'compact'),
      approx: false,
      extra: { label: t('agent.usage.sumHit'), value: rateValue(cumulative?.cacheHitRate ?? null) },
    },
  ]
}

/**
 * `usage` is the CURRENT conversation's usage as delivered by session GET / the stream `done` frame. While another conversation is loading the
 * previous one's numbers are hidden (loading); a draft has none (unknown); a legacy conversation without usage shows "Not provided", never zeros.
 */
export function buildUsageView(input: { usage: SessionUsage | null | undefined; hasSession: boolean; loading: boolean; live: boolean }): UsageView {
  const base = { live: input.live, partial: false, partialWarning: null, cumulative: null, lastTurn: null, context: null, contextMeta: null, ring: contextRing(null) }
  if (input.loading) return { ...base, mode: 'loading', message: t('agent.usage.loading'), segments: [] }
  if (!input.usage) {
    return { ...base, mode: input.hasSession ? 'legacy' : 'draft', message: input.hasSession ? t('agent.usage.legacy') : t('agent.usage.draft'), segments: segmentsOf(null, null) }
  }
  const { cumulative, lastTurn, context } = input.usage
  const unavailableCalls = cumulative.unavailableCalls > 0 ? cumulative.unavailableCalls : (lastTurn?.unavailableCalls ?? 0)
  const partial = unavailableCalls > 0
  return {
    mode: 'ready',
    live: input.live,
    message: '',
    segments: segmentsOf(cumulative, context),
    partial,
    partialWarning: partial ? t('agent.usage.partialWarn', { n: unavailableCalls }) : null,
    cumulative: totalsRows(cumulative),
    lastTurn: lastTurn ? totalsRows(lastTurn) : null,
    context: context ? contextRows(context) : null,
    contextMeta: context ? contextMetaRows(context) : null,
    ring: contextRing(context),
  }
}

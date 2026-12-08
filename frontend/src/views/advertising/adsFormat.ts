// Small display rules shared by the advertising components (frontend design owner). Display only.
import { t, type MessageKey } from '../../i18n'
import { formatDecimal } from '../../utils/format'

export type UsageTone = 'low' | 'mid' | 'over' | 'none' | 'zero'

/**
 * Operator buckets (not an efficiency judgement): ratio < 0.5 low, 0.5..1.0 inclusive mid, > 1.0 over.
 * A zero budget is its own neutral state; every other state is "no ratio" - never 0.
 */
export function usageTone(state: string, ratio: string | null): UsageTone {
  if (state === 'zeroBudget') return 'zero'
  if (state !== 'ratio' || ratio === null) return 'none'
  const n = Number(ratio)
  if (!Number.isFinite(n)) return 'none'
  return n < 0.5 ? 'low' : n <= 1 ? 'mid' : 'over'
}

/**
 * Drawn arc of the small utilization ring, 0..1. Only a real ratio draws an arc (clamped to a full ring above 100%; the
 * unclamped percentage stays in the tip text). Zero budget / unknown / no paired days draw no arc - never an invented ratio.
 */
export function usageArcFraction(tone: UsageTone, ratio: string | null): number {
  if (tone !== 'low' && tone !== 'mid' && tone !== 'over') return 0
  const n = ratio === null ? Number.NaN : Number(ratio)
  if (!Number.isFinite(n)) return 0
  return Math.min(Math.max(n, 0), 1)
}

/** Text for a utilization state; the ratio itself is shown unclamped (1.234 -> 123.40%). */
export function usageLabel(state: string, ratio: string | null, hasAnyOperand: boolean): string {
  if (state === 'ratio' && ratio !== null) return formatDecimal(ratio, 'percent')
  if (state === 'zeroBudget') return t('ads.usage.zeroBudget')
  if (state === 'noPairedDays') return hasAnyOperand ? t('ads.usage.incomplete') : t('ads.usage.noData')
  return hasAnyOperand ? t('ads.usage.incomplete') : t('ads.usage.noData')
}

/**
 * Known campaign placement values: the source codes and the English names the report API returns for them
 * (AdvertisingWorkflowQueries.PlacementName). Display only; an unknown placement stays verbatim.
 */
const PLACEMENT_KEYS: Readonly<Record<string, MessageKey>> = {
  'top of search on-amazon': 'ads.placement.top',
  'top of search': 'ads.placement.top',
  'detail page on-amazon': 'ads.placement.detail',
  'product detail page': 'ads.placement.detail',
  'other on-amazon': 'ads.placement.other',
  'other placements': 'ads.placement.other',
}

export function placementDisplayText(value: string | null | undefined): string | null {
  if (value === null || value === undefined || value.trim() === '') return null
  const key = PLACEMENT_KEYS[value.trim().toLowerCase()]
  return key === undefined ? value : t(key)
}

export function sumCurrency(totals: ReadonlyArray<{ currency: string | null }>): string {
  const codes = totals.map((entry) => entry.currency).filter((code): code is string => code !== null && code !== '')
  return codes.join(' / ')
}

export const hasText = (value: string | null | undefined): value is string => value !== null && value !== undefined && value.trim() !== ''

const normalizeSource = (value: string): string => value.toLowerCase().replace(/[^a-z0-9]/g, '')

/** Automatic-targeting expressions: source codes, legacy aliases and the English labels already seen in data. */
const AUTO_TARGET_KEYS: Readonly<Record<string, MessageKey>> = {
  queryhighrelmatches: 'ads.autoTarget.close',
  closematch: 'ads.autoTarget.close',
  querybroadrelmatches: 'ads.autoTarget.loose',
  loosematch: 'ads.autoTarget.loose',
  asinsubstituterelated: 'ads.autoTarget.substitutes',
  substitutes: 'ads.autoTarget.substitutes',
  asinaccessoryrelated: 'ads.autoTarget.complements',
  complements: 'ads.autoTarget.complements',
}

const MATCH_LABEL_KEYS: Readonly<Record<string, MessageKey>> = {
  exactmatch: 'ads.match.exact',
  phrasematch: 'ads.match.phrase',
  broadmatch: 'ads.match.broad',
  automatictargeting: 'ads.match.auto',
  producttargeting: 'ads.match.product',
  categorytargeting: 'ads.match.category',
  targetexpressionrawrecord: 'ads.match.rawExpression',
  unknownmatchtype: 'ads.match.unknown',
}

/** Display-only text for a known automatic-targeting expression; null leaves the source text untouched. */
export function autoTargetDisplayText(value: string | null | undefined): string | null {
  if (!hasText(value)) return null
  const key = AUTO_TARGET_KEYS[normalizeSource(value)]
  return key ? t(key) : null
}

/**
 * Technical record labels that describe HOW a target was recorded (target / targeting expression, raw record), never a
 * business match type. Callers show them as an absent match (dash) and keep the value as evidence only.
 */
const TECHNICAL_MATCH_KEYS: ReadonlySet<string> = new Set([
  'targetexpression', // "Target expression"
  'targetingexpression', // TARGETING_EXPRESSION / "Targeting expression"
  'targetexpressionrawrecord', // backend "Target expression(Raw record)", en "Target expression (raw record)"
  'rawtargetexpressionrecord', // "Raw target expression record"
])
/** Existing localized equivalents (zh-CN ads.match.rawExpression and the data-field label). */
const TECHNICAL_MATCH_ZH: ReadonlySet<string> = new Set(['投放表达式（原始记录）', '投放表达式'])

export function isTechnicalMatchLabel(value: string | null | undefined): boolean {
  if (!hasText(value)) return false
  const zh = value.trim().replace(/\(/g, '（').replace(/\)/g, '）').replace(/\s+/g, '')
  return TECHNICAL_MATCH_KEYS.has(normalizeSource(value)) || TECHNICAL_MATCH_ZH.has(zh)
}

/** Display-only text for a known match label or automatic-targeting code; null leaves the source text untouched. */
export function matchDisplayText(value: string | null | undefined): string | null {
  if (!hasText(value)) return null
  const key = MATCH_LABEL_KEYS[normalizeSource(value)]
  return key ? t(key) : autoTargetDisplayText(value)
}

// M3.1: a CANDIDATE investigation scope carried from the ASIN diagnostics workspace to the standalone Agent page.
// Pure helpers only (no DOM, no network, no router instance). The URL is untrusted input: it is parsed with strict rules,
// shown as a pending proposal, and only an explicit user action may check it against the real shop options and bind it into
// a fresh conversation draft. Nothing here creates a session, reads options, sends a prompt or binds a scope.
import type { MessageKey } from '../../i18n'
import type { DiagnosticsAsin, DiagnosticsAsinQuery } from '../../types/businessDiagnostics'
import { DISPLAY_CURRENCIES, type BusinessOptions, type BusinessScope, type DisplayCurrency } from '../../types/agent'
import { ASIN_PATTERN, isRealDate, scopesEqual, shopKey, validateScopeDraft, type DraftIssue } from './agentModel'

/** The five (and only five) query keys of a candidate link; they mirror the diagnostics page's own URL vocabulary. */
export const CANDIDATE_KEYS = ['acct', 'mkt', 'asin', 'end', 'cur'] as const

/** Same field set as BusinessScope: sourceAccount, marketId, asin, endDate, displayCurrency. */
export type AgentCandidate = BusinessScope

export type CandidateReason = 'shape' | 'account' | 'market' | 'asin' | 'date' | 'currency'

export type CandidateParse = { status: 'none' } | { status: 'invalid'; reason: CandidateReason } | { status: 'ok'; candidate: AgentCandidate }

/** Identifier text (shop account / market): non-empty, already trimmed, bounded, no control characters. */
const IDENTIFIER_MAX = 128
function validIdentifier(value: string): boolean {
  // eslint-disable-next-line no-control-regex
  return value !== '' && value === value.trim() && value.length <= IDENTIFIER_MAX && !/[\u0000-\u001f\u007f]/.test(value)
}

const has = (query: object, key: string): boolean => Object.prototype.hasOwnProperty.call(query, key)

/**
 * Strict parse of `/agent?acct&mkt&asin&end&cur`.
 * - none: none of the five keys is present (an ordinary `/agent` visit, whatever else the query holds).
 * - invalid: some candidate key is present but the whole is not EXACTLY five single string values with valid content.
 *   Unknown extra keys, repeated keys, empty values, lowercase ASINs, impossible dates and unknown currencies are rejected.
 * - ok: a candidate to PROPOSE. It is not verified against any shop list and proves nothing about authorization.
 */
export function parseAgentCandidate(query: Record<string, unknown> | null | undefined): CandidateParse {
  if (query === null || query === undefined || typeof query !== 'object') return { status: 'none' }
  const keys = Object.keys(query)
  if (!CANDIDATE_KEYS.some((key) => has(query, key))) return { status: 'none' }
  if (keys.some((key) => !(CANDIDATE_KEYS as readonly string[]).includes(key))) return { status: 'invalid', reason: 'shape' }
  const values: Record<string, string> = {}
  for (const key of CANDIDATE_KEYS) {
    const value = (query as Record<string, unknown>)[key]
    if (typeof value !== 'string') return { status: 'invalid', reason: 'shape' } // missing, repeated (array) or valueless
    values[key] = value
  }
  if (!validIdentifier(values.acct!)) return { status: 'invalid', reason: 'account' }
  if (!validIdentifier(values.mkt!)) return { status: 'invalid', reason: 'market' }
  if (!ASIN_PATTERN.test(values.asin!)) return { status: 'invalid', reason: 'asin' }
  if (!isRealDate(values.end!)) return { status: 'invalid', reason: 'date' }
  if (!(DISPLAY_CURRENCIES as readonly string[]).includes(values.cur!)) return { status: 'invalid', reason: 'currency' }
  return {
    status: 'ok',
    candidate: { sourceAccount: values.acct!, marketId: values.mkt!, asin: values.asin!, endDate: values.end!, displayCurrency: values.cur as DisplayCurrency },
  }
}

export const candidateReasonKey = (reason: CandidateReason): MessageKey => `agent.candidate.err.${reason}` as MessageKey

/** Query object of a candidate (exactly the five keys). */
export function candidateQuery(candidate: AgentCandidate): Record<(typeof CANDIDATE_KEYS)[number], string> {
  return { acct: candidate.sourceAccount, mkt: candidate.marketId, asin: candidate.asin, end: candidate.endDate, cur: candidate.displayCurrency }
}

/** A router location for the standalone Agent page. Navigating to it performs no Agent or business request by itself. */
export function candidateLocation(candidate: AgentCandidate): { name: 'agent-chat'; query: Record<string, string> } {
  return { name: 'agent-chat', query: candidateQuery(candidate) }
}

/**
 * Builds the candidate ONLY from a loaded and self-consistent ASIN diagnostics response:
 * the response identity, its echoed query and the request it answers must agree on account, market and ASIN; the resolved
 * end date is the response's own (never the requested null/default); the currency is the one the server actually applied.
 * Anything missing, stale, mixed or not representable as an Agent scope returns null (no link is offered).
 */
export function candidateFromDiagnostics(
  data: Pick<DiagnosticsAsin, 'identity' | 'queryEcho' | 'endDate' | 'conversion'> | null | undefined,
  requested: DiagnosticsAsinQuery,
): AgentCandidate | null {
  if (!data) return null
  const { identity, queryEcho } = data
  if (queryEcho.route !== 'asin') return null
  if (identity.sourceAccount !== requested.sourceAccount || queryEcho.sourceAccount !== requested.sourceAccount) return null
  if (identity.marketId !== requested.marketId || queryEcho.marketId !== requested.marketId) return null
  if (identity.asin !== requested.asin || queryEcho.asin !== requested.asin) return null
  if (data.endDate !== queryEcho.endDate) return null
  if (requested.endDate !== null && requested.endDate !== data.endDate) return null
  if (queryEcho.displayCurrency !== requested.displayCurrency) return null
  const applied = data.conversion?.applied
  if (typeof applied !== 'string' || !(DISPLAY_CURRENCIES as readonly string[]).includes(applied)) return null
  const candidate: AgentCandidate = { sourceAccount: identity.sourceAccount, marketId: identity.marketId, asin: identity.asin, endDate: data.endDate, displayCurrency: applied as DisplayCurrency }
  // Round trip through the strict parser: whatever the link carries must be accepted by the Agent page exactly as built.
  const parsed = parseAgentCandidate(candidateQuery(candidate))
  return parsed.status === 'ok' && scopesEqual(parsed.candidate, candidate) ? candidate : null
}

export interface CandidateCheck {
  /** The scope to bind: present only when every field matches the loaded options exactly. */
  scope: BusinessScope | null
  issues: DraftIssue[]
  /** Shop label from the loaded options (display only). */
  shopLabel: string | null
}

/**
 * Checks a candidate against REAL loaded options: exact sourceAccount + marketId must be a listed shop (never "closest" or
 * "first shop"), the end date must not be later than the options' default end date, and the currency must be offered
 * (`original` always is). No field is ever defaulted or substituted. Backend create/PATCH still validates independently.
 */
export function checkCandidate(candidate: AgentCandidate, options: BusinessOptions | null): CandidateCheck {
  if (options === null) return { scope: null, issues: [{ key: 'agent.candidate.err.noOptions' }], shopLabel: null }
  const shop = options.shops.find((item) => shopKey(item) === shopKey(candidate)) ?? null
  const { scope, issues } = validateScopeDraft({ shopKey: shopKey(candidate), asin: candidate.asin, endDate: candidate.endDate, currency: candidate.displayCurrency }, options)
  if (scope === null) return { scope: null, issues, shopLabel: shop?.label ?? null }
  if (!scopesEqual(scope, candidate)) return { scope: null, issues: [{ key: 'agent.candidate.err.mismatch' }], shopLabel: shop?.label ?? null }
  return { scope, issues: [], shopLabel: shop?.label ?? null }
}

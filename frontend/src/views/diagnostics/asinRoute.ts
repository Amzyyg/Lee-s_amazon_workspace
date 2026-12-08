// Pure routing helpers of the independent ASIN diagnostics PAGE (/overview/diagnostics/asin/:asin?acct&mkt&end&cur).
// No Vue component, no network, no router instance: the router, the cockpit, the page and the tests share these rules.
// The exact identity of an ASIN page is account + market + ASIN (the same ASIN in two shops is two different pages);
// the end date and display currency are part of the URL so a view is reproducible, and the defaults are omitted.
import type { LocationQuery, LocationQueryValue, RouteLocationRaw } from 'vue-router'
import { BD_ASIN_MAX } from '../../types/businessDiagnostics'
import { DISPLAY_CURRENCIES, type DisplayCurrency } from '../../types/currency'
import { isIsoDate } from '../../utils/dates'

export const ASIN_ROUTE_NAME = 'business-diagnostics-asin'
export const COCKPIT_ROUTE_NAME = 'business-diagnostics'

/** Query names that, together with the :asin path param, identify one ASIN page (and its shell tab). */
export const ASIN_TAB_QUERY = ['acct', 'mkt'] as const

export interface AsinPageTarget {
  sourceAccount: string
  marketId: string
  asin: string
  /** null = the server default end date (omitted from the URL). */
  endDate: string | null
  displayCurrency: DisplayCurrency
}

export function normalizeAsinText(value: string): string {
  return value.trim().toUpperCase()
}

function single(value: LocationQueryValue | LocationQueryValue[] | undefined): string {
  return typeof value === 'string' ? value : ''
}

function scopeQuery(target: Pick<AsinPageTarget, 'sourceAccount' | 'marketId' | 'endDate' | 'displayCurrency'>): Record<string, string> {
  const query: Record<string, string> = { acct: target.sourceAccount, mkt: target.marketId }
  if (target.endDate !== null) query.end = target.endDate
  if (target.displayCurrency !== 'original') query.cur = target.displayCurrency
  return query
}

/** The ASIN page of one exact shop + ASIN (a real same-app route: usable as a normal link, also in a new browser tab). */
export function asinPageLocation(target: AsinPageTarget): RouteLocationRaw {
  return { name: ASIN_ROUTE_NAME, params: { asin: normalizeAsinText(target.asin) }, query: scopeQuery(target) }
}

/** Back to the cockpit with the same shop, end date and currency. */
export function cockpitLocation(target: Pick<AsinPageTarget, 'sourceAccount' | 'marketId' | 'endDate' | 'displayCurrency'>): RouteLocationRaw {
  return { name: COCKPIT_ROUTE_NAME, query: scopeQuery(target) }
}

/**
 * Old drawer links (/overview/diagnostics?acct&mkt&asin[&end&cur]) open the full page instead. Only a link that names the
 * exact shop (account AND market) and a plausible ASIN is redirected; anything else stays a plain cockpit visit (as before,
 * the ASIN of an unidentifiable shop was ignored). end/cur are passed through untouched: the page reports an invalid value.
 */
export function legacyAsinRedirect(query: LocationQuery): RouteLocationRaw | null {
  const acct = single(query.acct)
  const mkt = single(query.mkt)
  const asin = normalizeAsinText(single(query.asin))
  if (acct === '' || mkt === '' || asin === '' || asin.length > BD_ASIN_MAX) return null
  const out: Record<string, string> = { acct, mkt }
  const end = single(query.end)
  const cur = single(query.cur)
  if (end !== '') out.end = end
  if (cur !== '') out.cur = cur
  return { name: ASIN_ROUTE_NAME, params: { asin }, query: out, replace: true }
}

export interface AsinPageParams {
  sourceAccount: string
  marketId: string
  asin: string
  endDate: string | null
  currency: DisplayCurrency
  /** Raw URL values that could not be honoured; reported to the user, never silently replaced. */
  invalidEnd: string | null
  invalidCurrency: string | null
  /** The shop identity or the ASIN is missing/unusable: nothing can be requested. */
  problem: 'shop' | 'asin' | null
}

/** Reads the page identity and scope from the route. */
export function readAsinPageParams(params: Record<string, string | string[] | undefined>, query: LocationQuery): AsinPageParams {
  const rawAsin = Array.isArray(params.asin) ? (params.asin[0] ?? '') : (params.asin ?? '')
  const asin = normalizeAsinText(rawAsin)
  const sourceAccount = single(query.acct)
  const marketId = single(query.mkt)
  const end = single(query.end)
  const cur = single(query.cur)
  const endValid = isIsoDate(end)
  const currencyValid = (DISPLAY_CURRENCIES as readonly string[]).includes(cur)
  return {
    sourceAccount,
    marketId,
    asin,
    endDate: endValid ? end : null,
    currency: currencyValid ? (cur as DisplayCurrency) : 'original',
    invalidEnd: end !== '' && !endValid ? end : null,
    invalidCurrency: cur !== '' && !currencyValid ? cur : null,
    problem: sourceAccount === '' || marketId === '' ? 'shop' : asin === '' || asin.length > BD_ASIN_MAX ? 'asin' : null,
  }
}

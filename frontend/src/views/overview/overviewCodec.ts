// Overview URL scheme. Only the applied query is in the URL; view-only choices (selected metric, measure, ad type, balance)
// are local state. Key names match the Sales page; keys are route-scoped so they never collide.
import type { LocationQuery } from 'vue-router'
import type { ScopeChip } from '../../components/layout/scope'
import type { QueryCodec, QueryIssue } from '../../composables/useQueryState'
import { t } from '../../i18n'
import { DATE_PRESETS } from '../../types/common'
import { DEFAULT_DISPLAY_CURRENCY, DISPLAY_CURRENCIES } from '../../types/currency'
import type { OverviewQuery } from '../../types/overview'
import { localTodayIso, resolvePreset, validateDateRange } from '../../utils/dates'
import { daysBetween } from '../../utils/trend'
import { readBool, readEnum, readList, readString, writeBool, writeList, writeString } from '../../utils/queryCodec'

/** Contract section 2 limits. */
export const MAX_PERIOD_DAYS = 366
export const MAX_SITE_IDS = 100

export function overviewDefaults(): OverviewQuery {
  const range = resolvePreset('last30', false)
  return {
    preset: 'last30',
    startDate: range?.start ?? '',
    endDate: range?.end ?? '',
    includeToday: false,
    displayCurrency: DEFAULT_DISPLAY_CURRENCY,
    siteIds: [],
  }
}

function decode(q: LocationQuery): OverviewQuery {
  const d = overviewDefaults()
  const preset = readEnum(q, 'preset', DATE_PRESETS, d.preset)
  const includeToday = readBool(q, 'today', d.includeToday)
  const resolved = preset === 'custom' ? null : resolvePreset(preset, includeToday)
  return {
    preset,
    startDate: readString(q, 'from', resolved?.start ?? d.startDate),
    endDate: readString(q, 'to', resolved?.end ?? d.endDate),
    includeToday,
    displayCurrency: readEnum(q, 'cur', DISPLAY_CURRENCIES, d.displayCurrency),
    siteIds: readList(q, 'sites'),
  }
}

function encode(v: OverviewQuery) {
  const d = overviewDefaults()
  return {
    preset: writeString(v.preset, d.preset),
    from: v.startDate,
    to: v.endDate,
    today: writeBool(v.includeToday, d.includeToday),
    cur: writeString(v.displayCurrency, d.displayCurrency),
    sites: writeList(v.siteIds),
  }
}

function validate(v: OverviewQuery): QueryIssue[] {
  const issues: QueryIssue[] = validateDateRange(v.startDate, v.endDate).map((messageKey) => ({ field: 'date', messageKey }))
  if (issues.length === 0 && daysBetween(v.startDate, v.endDate) + 1 > MAX_PERIOD_DAYS) {
    issues.push({ field: 'date', messageKey: 'overview.validation.span' })
  }
  if (!v.includeToday && v.preset === 'custom' && v.endDate >= localTodayIso()) {
    // A range that reaches the provisional business today must opt in explicitly.
    issues.push({ field: 'date', messageKey: 'validation.todayNotIncluded' })
  }
  if (v.siteIds.length > MAX_SITE_IDS) issues.push({ field: 'sites', messageKey: 'overview.validation.sites' })
  return issues
}

/** Scope chips for an applied query or for the server's queryEcho of it (same shape). */
export function overviewScopeChips(q: OverviewQuery): ScopeChip[] {
  const chips: ScopeChip[] = [
    { label: t('filter.dateRange'), value: `${q.startDate} - ${q.endDate}` },
    { label: t('date.includeToday'), value: q.includeToday ? t('common.yes') : t('common.no') },
    { label: t('sales.currency'), value: q.displayCurrency === 'original' ? t('sales.currency.original') : q.displayCurrency },
  ]
  chips.push({
    label: t('overview.filter.marketplaces'),
    value: q.siteIds.length > 0 ? t('scope.selectedCount', { count: q.siteIds.length }) : t('options.all'),
  })
  return chips
}

export const overviewCodec: QueryCodec<OverviewQuery> = {
  keys: ['preset', 'from', 'to', 'today', 'cur', 'sites'],
  defaults: overviewDefaults,
  decode,
  encode,
  validate,
}

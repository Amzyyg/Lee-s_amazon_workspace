// Campaign detail URL scheme: path = market + campaign; query = dates, tab and the drilldown scope IDs
// (ad group, then target family + target ID). Names are never part of the URL. Frontend design owner.
import type { LocationQuery } from 'vue-router'
import type { QueryCodec, QueryIssue } from '../../composables/useQueryState'
import type { DrillScope, TargetFamily } from '../../types/adsWorkflow'
import { DEFAULT_DISPLAY_CURRENCY, DISPLAY_CURRENCIES, type DisplayCurrency } from '../../types/currency'
import { localTodayIso, validateDateRange } from '../../utils/dates'
import { readEnum, readString, writeString } from '../../utils/queryCodec'
import { presetRange } from './adsDates'

export type DetailTab = 'adGroups' | 'targets' | 'searchTerms' | 'globalTerms' | 'globalTargets'
export const DETAIL_TABS: readonly DetailTab[] = ['adGroups', 'targets', 'searchTerms', 'globalTerms', 'globalTargets']

export interface DetailUrlState {
  startDate: string
  endDate: string
  tab: DetailTab
  adGroupId: string | null
  targetFamily: TargetFamily | null
  targetId: string | null
  /** Display currency carried from the list so that list and detail agree (default CNY). */
  currency: DisplayCurrency
}

const MAX_ID = 128
const FAMILIES: readonly TargetFamily[] = ['keyword', 'productTarget']
const idOk = (value: string): boolean => value.trim() !== '' && value.length <= MAX_ID

export function detailDefaults(): DetailUrlState {
  const range = presetRange('last7', localTodayIso())
  return { startDate: range.start, endDate: range.end, tab: 'adGroups', adGroupId: null, targetFamily: null, targetId: null, currency: DEFAULT_DISPLAY_CURRENCY }
}

function decode(q: LocationQuery): DetailUrlState {
  const group = readString(q, 'group')
  const adGroupId = idOk(group) ? group : null
  const family = readEnum<TargetFamily | ''>(q, 'family', [...FAMILIES, ''], '')
  const target = readString(q, 'target')
  // A target needs its group, family and ID; otherwise it is dropped and the group scope stays (never widened silently).
  const keepTarget = adGroupId !== null && family !== '' && idOk(target)
  return {
    // A link without a valid range is shown as such; another range is never substituted.
    startDate: readString(q, 'from'),
    endDate: readString(q, 'to'),
    tab: readEnum(q, 'tab', DETAIL_TABS, 'adGroups'),
    adGroupId,
    targetFamily: keepTarget ? (family as TargetFamily) : null,
    targetId: keepTarget ? target : null,
    currency: readEnum<DisplayCurrency>(q, 'cur', DISPLAY_CURRENCIES, DEFAULT_DISPLAY_CURRENCY),
  }
}

function encode(v: DetailUrlState) {
  return {
    from: v.startDate,
    to: v.endDate,
    tab: v.tab === 'adGroups' ? undefined : v.tab,
    group: v.adGroupId ?? undefined,
    family: v.targetFamily ?? undefined,
    target: v.targetId ?? undefined,
    cur: writeString(v.currency, DEFAULT_DISPLAY_CURRENCY),
  }
}

function validate(v: DetailUrlState): QueryIssue[] {
  return validateDateRange(v.startDate, v.endDate).map((messageKey) => ({ field: 'date', messageKey }))
}

export const detailCodec: QueryCodec<DetailUrlState> = {
  keys: ['from', 'to', 'tab', 'group', 'family', 'target', 'cur'],
  defaults: detailDefaults,
  decode,
  encode,
  validate,
}

export function drillOf(state: DetailUrlState, names: { group: string | null; target: string | null } = { group: null, target: null }): DrillScope | null {
  if (state.adGroupId === null) return null
  return {
    adGroupId: state.adGroupId,
    adGroupName: names.group,
    target: state.targetFamily !== null && state.targetId !== null ? { family: state.targetFamily, id: state.targetId, label: names.target } : null,
  }
}

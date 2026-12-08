// Display helpers of the Operations Dashboard. Pure; labels come from the i18n table only.
import { t, type MessageKey } from '../../i18n'
import type { ChargeState, OpsRunState, RunChannel, RunRecord, SourceWeek, UsageUnit } from '../../types/operations'

export const BUSINESS_TIME_ZONE = 'Asia/Shanghai'

const BLOCK_CODES = [
  'moduleNotImplemented',
  'invalidScope',
  'noKeywords',
  'noPrimaryProvider',
  'credentialsMissing',
  'adapterUnconfirmed',
  'notConfigured',
  'schedulerUnreachable',
  'timezoneUnverified',
  'activeRun',
  'other',
] as const

const NOTE_CODES = [
  'missingSourceWeeks',
  'noUpstreamWeekPublished',
  'sourceWeeksPersisted',
  'XYDC_SETTLEMENT_DELAY',
  'adapterUnconfirmed',
  'dispatchRefused',
] as const

const ERROR_CODES = [
  'marketTrafficNotVerified',
  'ADAPTER_CONTRACT_UNCONFIRMED',
  'NO_KEYWORDS',
  'NO_PRIMARY_PROVIDER',
  'CREDENTIALS_MISSING',
  'CREDENTIAL_REJECTED',
  'TIMEOUT',
  'HTTP_ERROR',
  'AMBIGUOUS_RESPONSE',
  'RESPONSE_CONTRACT_UNEXPECTED',
] as const

function known<T extends string>(list: readonly T[], code: string): code is T {
  return (list as readonly string[]).includes(code)
}

export function blockLabel(code: string | null): string {
  if (code !== null && known(BLOCK_CODES, code)) return t(`ops.block.${code}` as MessageKey)
  return t('ops.block.unknown', { code: code ?? '?' })
}

/** Known note codes are translated; an unknown code is shown verbatim inside a generic label. */
export function noteLabel(code: string): string {
  if (known(NOTE_CODES, code)) return t(`ops.note.${code}` as MessageKey)
  return t('ops.note.unknown', { code })
}

export function errorLabel(code: string): string {
  if (known(ERROR_CODES, code)) return t(`ops.error.${code}` as MessageKey)
  return t('ops.error.unknown', { code })
}

export function runStateLabel(state: OpsRunState): string {
  return t(`ops.runState.${state}` as MessageKey)
}

export function channelLabel(channel: RunChannel): string {
  return t(channel === 'manual' ? 'ops.runs.channel.manual' : 'ops.runs.channel.schedule')
}

export function chargeLabel(state: ChargeState): string {
  return t(`ops.charge.${state}` as MessageKey)
}

export function unitLabel(unit: UsageUnit): string {
  return t(`ops.unit.${unit}` as MessageKey)
}

export function runTone(state: OpsRunState): 'neutral' | 'info' | 'success' | 'danger' | 'warning' {
  if (state === 'processing') return 'info'
  if (state === 'completed') return 'success'
  if (state === 'failed') return 'danger'
  if (state === 'stopped') return 'warning'
  return 'neutral'
}

export function isOpenRun(run: RunRecord | null | undefined): boolean {
  return run !== null && run !== undefined && (run.state === 'pending' || run.state === 'processing')
}

/** Thousands separators on an exact decimal string (no float rounding). */
export function formatVolume(value: string): string {
  const negative = value.startsWith('-')
  const body = negative ? value.slice(1) : value
  const [whole, fraction] = body.split('.')
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',')
  return `${negative ? '-' : ''}${grouped}${fraction !== undefined ? `.${fraction}` : ''}`
}

export function weekKey(week: SourceWeek): string {
  return `${week.periodFrom}|${week.periodTo}`
}

export function periodShort(week: SourceWeek): string {
  return week.periodFrom.slice(5)
}

export function periodFull(week: SourceWeek): string {
  return `${week.periodFrom} ~ ${week.periodTo}`
}

const timestampFormat = new Intl.DateTimeFormat('zh-CN', {
  timeZone: BUSINESS_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
})

/** Instant rendered in Asia/Shanghai with an explicit offset; an unparsable value is shown as received. */
export function formatShanghai(value: string | null): string | null {
  if (value === null) return null
  const ms = Date.parse(value)
  if (Number.isNaN(ms)) return value
  return `${timestampFormat.format(new Date(ms))} (+08:00)`
}

const dateFormat = new Intl.DateTimeFormat('en-CA', { timeZone: BUSINESS_TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' })

/** Asia/Shanghai business date of an instant (yyyy-MM-dd), independent of the browser time zone. */
export function shanghaiDate(now: Date = new Date()): string {
  return dateFormat.format(now)
}

export function addDaysIso(iso: string, days: number): string {
  const [y, m, d] = iso.split('-').map(Number)
  const date = new Date(Date.UTC(y, m - 1, d + days))
  return date.toISOString().slice(0, 10)
}

/** Usage read range: daily = last 14 business days, weekly = the ISO weeks of the last 8 weeks (Mondays). */
export function usageRange(granularity: 'daily' | 'weekly', businessDate: string): { from: string; to: string } {
  if (granularity === 'daily') return { from: addDaysIso(businessDate, -13), to: businessDate }
  const [y, m, d] = businessDate.split('-').map(Number)
  const weekday = (new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7
  return { from: addDaysIso(businessDate, -weekday - 7 * 7), to: businessDate }
}

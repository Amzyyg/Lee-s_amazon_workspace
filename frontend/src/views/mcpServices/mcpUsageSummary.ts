// Presentation grouping of central usage rows (SHARED_SERVICES_DESIGN.md 4.4). Pure.
// One group per provider + interface + native unit. Inside a group the only aggregate is per charge state, summed
// over exact decimal strings of the SAME unit; a null quantity (unknown charge) is counted as a row, never added.
// There is no total across charge states, no total across groups and no balance.
import type { ChargeState, ProviderId, UsageUnit } from '../../types/operations'
import type { SharedUsageRow } from '../../types/sharedServices'

export const CHARGE_ORDER: readonly ChargeState[] = ['estimated', 'confirmed', 'unknown', 'notCharged']

export interface ChargeChip {
  chargeState: ChargeState
  /** Sum of the known quantities of this charge state, or null when every row of it is unknown. */
  knownQuantity: string | null
  knownRows: number
  unknownRows: number
}

export interface UsageGroup {
  key: string
  providerId: ProviderId
  interfaceId: string
  unit: UsageUnit
  unitLabel: string
  chips: ChargeChip[]
  rows: SharedUsageRow[]
}

interface Decimal {
  negative: boolean
  digits: bigint
  scale: number
}

function parseDecimal(text: string): Decimal {
  const match = /^(-?)(\d+)(?:\.(\d+))?$/.exec(text.trim())
  if (!match) throw new Error(`not a decimal: ${text}`)
  const fraction = match[3] ?? ''
  return { negative: match[1] === '-', digits: BigInt(match[2] + fraction), scale: fraction.length }
}

/** Exact decimal addition of two decimal strings (no float rounding). */
export function addDecimal(a: string, b: string): string {
  const x = parseDecimal(a)
  const y = parseDecimal(b)
  const scale = Math.max(x.scale, y.scale)
  const lift = (d: Decimal): bigint => (d.negative ? -1n : 1n) * d.digits * 10n ** BigInt(scale - d.scale)
  const sum = lift(x) + lift(y)
  const negative = sum < 0n
  const raw = (negative ? -sum : sum).toString().padStart(scale + 1, '0')
  const whole = scale === 0 ? raw : raw.slice(0, raw.length - scale)
  let fraction = scale === 0 ? '' : raw.slice(raw.length - scale)
  fraction = fraction.replace(/0+$/, '')
  return `${negative ? '-' : ''}${whole}${fraction ? `.${fraction}` : ''}`
}

function compareRows(a: SharedUsageRow, b: SharedUsageRow): number {
  if (a.periodStart !== b.periodStart) return a.periodStart < b.periodStart ? 1 : -1
  const nameA = a.projectName ?? a.projectId
  const nameB = b.projectName ?? b.projectId
  if (nameA !== nameB) return nameA.localeCompare(nameB, 'zh-CN')
  if (a.siteCode !== b.siteCode) return a.siteCode.localeCompare(b.siteCode)
  return CHARGE_ORDER.indexOf(a.chargeState) - CHARGE_ORDER.indexOf(b.chargeState)
}

export function groupUsage(rows: readonly SharedUsageRow[], providerOrder: readonly ProviderId[]): UsageGroup[] {
  const groups = new Map<string, UsageGroup>()
  for (const row of rows) {
    const key = `${row.providerId}|${row.interfaceId}|${row.unit}`
    let group = groups.get(key)
    if (!group) {
      group = { key, providerId: row.providerId, interfaceId: row.interfaceId, unit: row.unit, unitLabel: row.unitLabel, chips: [], rows: [] }
      groups.set(key, group)
    }
    group.rows.push(row)
  }
  for (const group of groups.values()) {
    group.rows.sort(compareRows)
    group.chips = CHARGE_ORDER.flatMap((chargeState) => {
      const ofState = group.rows.filter((row) => row.chargeState === chargeState)
      if (ofState.length === 0) return []
      let known: string | null = null
      let knownRows = 0
      for (const row of ofState) {
        if (row.quantity === null) continue
        known = known === null ? row.quantity : addDecimal(known, row.quantity)
        knownRows += 1
      }
      return [{ chargeState, knownQuantity: known, knownRows, unknownRows: ofState.length - knownRows }]
    })
  }
  const order = (id: ProviderId): number => {
    const index = providerOrder.indexOf(id)
    return index < 0 ? providerOrder.length : index
  }
  return [...groups.values()].sort((a, b) => order(a.providerId) - order(b.providerId) || a.interfaceId.localeCompare(b.interfaceId) || a.unit.localeCompare(b.unit))
}

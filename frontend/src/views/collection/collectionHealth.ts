// Display-only verdicts from the collection probe. Process success and complete data are separate.
// A null task count means the scheduler is unreadable, never zero or the interface count.
import { t, type MessageKey } from '../../i18n'
import type { CollectionHealthSummary, HealthState } from '../../types/collection'

export type HealthTone = 'success' | 'info' | 'warning' | 'danger' | 'neutral'

const TONES: Record<HealthState, HealthTone> = {
  succeeded: 'success',
  running: 'info',
  partial: 'warning',
  stale: 'warning',
  failed: 'danger',
  unknown: 'neutral',
  paused: 'neutral',
}

export function healthTone(state: HealthState): HealthTone {
  return TONES[state]
}

export function healthStateLabel(state: HealthState): string {
  return t(`collection.health.state.${state}` as MessageKey)
}

/** Task count text: a real number, or an explicit "unknown" (never the interface count, never 0). */
export function taskCountText(value: number | null): string {
  return value === null ? t('collection.health.taskUnknown') : String(value)
}

/** Ordered summary chips; zero counts are kept so a missing state is visibly zero, not hidden. */
export function summaryChips(summary: CollectionHealthSummary): Array<{ state: HealthState; count: number; tone: HealthTone; label: string }> {
  const order: HealthState[] = ['failed', 'partial', 'stale', 'running', 'unknown', 'paused', 'succeeded']
  return order.map((state) => ({ state, count: summary[state], tone: healthTone(state), label: healthStateLabel(state) }))
}

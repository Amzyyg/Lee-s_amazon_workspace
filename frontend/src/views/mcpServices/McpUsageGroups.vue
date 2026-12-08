<script setup lang="ts">
// Central usage (SHARED_SERVICES_DESIGN.md 4.4): one group per provider + interface + native unit; inside a group
// one summary chip per charge state (same unit only) and the fact-grain rows, never merged across projects/sites.
// No total across charge states or groups, no balance; a null quantity is 未知 and never counted as zero.
import { computed } from 'vue'
import TagBadge from '../../components/value/TagBadge.vue'
import { t } from '../../i18n'
import type { ChargeState } from '../../types/operations'
import type { SharedOptions, SharedUsageRow } from '../../types/sharedServices'
import { chargeLabel, formatVolume, noteLabel, unitLabel } from '../operations/operationsFormat'
import { groupUsage, type ChargeChip } from './mcpUsageSummary'

const props = defineProps<{ rows: SharedUsageRow[]; options: SharedOptions }>()

const groups = computed(() =>
  groupUsage(
    props.rows,
    props.options.providers.map((item) => item.providerId),
  ),
)

function providerName(providerId: string): string {
  return props.options.providers.find((item) => item.providerId === providerId)?.name ?? providerId
}

function countingRule(providerId: string): string | null {
  return props.options.providers.find((item) => item.providerId === providerId)?.countingRule ?? null
}

function moduleLabel(moduleKey: string): string {
  return props.options.modules.find((item) => item.moduleKey === moduleKey)?.label ?? moduleKey
}

function chargeTone(state: ChargeState): 'warning' | 'success' | 'neutral' | 'info' {
  if (state === 'estimated') return 'warning'
  if (state === 'confirmed') return 'success'
  if (state === 'unknown') return 'info'
  return 'neutral'
}

function chipText(chip: ChargeChip, unit: string): string {
  const charge = chargeLabel(chip.chargeState)
  if (chip.knownQuantity === null) return t('mcpsvc.usage.chipUnknownOnly', { charge, n: chip.unknownRows })
  const base = t('mcpsvc.usage.chip', { charge, qty: formatVolume(chip.knownQuantity), unit })
  return chip.unknownRows > 0 ? base + t('mcpsvc.usage.chipPlusUnknown', { n: chip.unknownRows }) : base
}

/** Xiyou charges settle later; its rows always carry the note even if the server omitted the code. */
function rowNotes(row: SharedUsageRow): string[] {
  if (row.providerId === 'xydc' && !row.notes.includes('XYDC_SETTLEMENT_DELAY')) return [...row.notes, 'XYDC_SETTLEMENT_DELAY']
  return row.notes
}
</script>

<template>
  <div class="mug">
    <section v-for="group in groups" :key="group.key" class="od-panel">
      <div class="od-panel__head">
        <h3 class="od-panel__title">
          {{ providerName(group.providerId) }} <span class="mug__iface od-mono">{{ group.interfaceId }}</span>
        </h3>
        <span class="od-pill">{{ t('mcpsvc.card.unit') }} {{ unitLabel(group.unit) }}</span>
      </div>
      <div class="mug__meta">
        <p v-if="countingRule(group.providerId)" class="od-note">{{ t('mcpsvc.card.rule') }}：{{ countingRule(group.providerId) }}</p>
        <p v-if="group.providerId === 'xydc'" class="od-note mug__xydc">{{ t('mcpsvc.usage.xydcNote') }}</p>
      </div>
      <ul class="mug__chips">
        <li v-for="chip in group.chips" :key="chip.chargeState">
          <TagBadge :tone="chargeTone(chip.chargeState)" :label="chipText(chip, unitLabel(group.unit))" />
        </li>
      </ul>
      <div class="od-table-wrap">
        <table class="od-table">
          <thead>
            <tr>
              <th scope="col" class="mug__sticky">{{ t('mcpsvc.usage.col.period') }}</th>
              <th scope="col">{{ t('mcpsvc.usage.col.scope') }}</th>
              <th scope="col">{{ t('mcpsvc.usage.col.module') }}</th>
              <th scope="col">{{ t('mcpsvc.usage.col.charge') }}</th>
              <th scope="col" class="od-num">{{ t('mcpsvc.usage.col.quantity') }}</th>
              <th scope="col" class="od-num">{{ t('mcpsvc.usage.col.attempts') }}</th>
              <th scope="col" class="od-num">{{ t('mcpsvc.usage.col.sent') }}</th>
              <th scope="col" class="od-num">{{ t('mcpsvc.usage.col.failed') }}</th>
              <th scope="col" class="od-num">{{ t('mcpsvc.usage.col.notSent') }}</th>
              <th scope="col">{{ t('mcpsvc.usage.col.notes') }}</th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="(row, index) in group.rows"
              :key="`${row.periodStart}|${row.projectId}|${row.siteCode}|${row.moduleKey}|${row.chargeState}|${index}`"
            >
              <td class="mug__sticky yfn-num">{{ row.periodStart === row.periodEnd ? row.periodStart : `${row.periodStart} ~ ${row.periodEnd}` }}</td>
              <td>
                <span :class="{ 'ss-removed-name': !row.projectActive }">{{ row.projectName ?? row.projectId }}</span> / {{ row.siteCode }}
                <span v-if="!row.projectActive" class="ss-removed-tag">{{ t('mcpsvc.removed.project') }}</span>
                <span v-else-if="!row.siteActive" class="ss-removed-tag">{{ t('mcpsvc.removed.site') }}</span>
              </td>
              <td>{{ moduleLabel(row.moduleKey) }}</td>
              <td><TagBadge :tone="chargeTone(row.chargeState)" :label="chargeLabel(row.chargeState)" /></td>
              <td class="od-num">
                <span v-if="row.quantity === null" class="od-missing">{{ t('ops.unknown') }}</span>
                <span v-else class="mug__qty">{{ formatVolume(row.quantity) }}</span>
              </td>
              <td class="od-num">{{ row.attempts }}</td>
              <td class="od-num">{{ row.sentRequests }}</td>
              <td class="od-num">{{ row.failedSends }}</td>
              <td class="od-num">{{ row.notSentAttempts }}</td>
              <td>
                <span v-for="note in rowNotes(row)" :key="note" class="mug__note">{{ noteLabel(note) }}</span>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>
  </div>
</template>

<style scoped>
.mug {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.mug__iface {
  padding: 0 6px;
  border: 1px solid var(--yfn-border);
  border-radius: var(--yfn-radius-sm);
  background: var(--yfn-surface-subtle);
  font-size: var(--yfn-fs-xs);
  font-weight: var(--yfn-fw-medium);
  color: var(--yfn-text-secondary);
}

.mug__meta {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.mug__xydc {
  color: var(--yfn-warning-600);
}

.mug__chips {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.mug__sticky {
  position: sticky;
  left: 0;
  z-index: 1;
  background: inherit;
  box-shadow: var(--yfn-table-pin-edge);
}

thead .mug__sticky {
  z-index: 2;
  background: var(--yfn-table-head-bg);
}

.mug__qty {
  font-weight: var(--yfn-fw-semibold);
  color: var(--yfn-text-primary);
}

.mug__note {
  display: block;
  max-width: 320px;
  white-space: normal;
  font-size: var(--yfn-fs-xs);
  color: var(--yfn-text-secondary);
}
</style>

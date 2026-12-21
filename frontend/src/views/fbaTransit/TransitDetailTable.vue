<script setup lang="ts">
// Detail rows for verification: source shipment, linked delivery codes, actual start and receipt dates, and either
// the duration or the reason the shipment is excluded. A missing value is a dash, never a zero.
import { computed } from 'vue'
import { useBreakpoint } from '../../composables/useBreakpoint'
import { t, type MessageKey } from '../../i18n'
import { TRANSIT_EXCLUSION_REASONS, type TransitExclusionReason, type TransitRow } from '../../types/fbaTransit'
import IdText from '../../components/value/IdText.vue'
import './fbaTransit.css'

const props = withDefaults(
  defineProps<{
    rows: TransitRow[]
    focusedLane?: string | null
  }>(),
  { focusedLane: null },
)

const bp = useBreakpoint()
const fixed = computed(() => bp.atLeast('md'))

const REASON_KEYS: Record<TransitExclusionReason, MessageKey> = {
  cancelled: 'fbaTransit.reason.cancelled',
  missingDelivery: 'fbaTransit.reason.missingDelivery',
  multipleDeliveries: 'fbaTransit.reason.multipleDeliveries',
  ambiguousMode: 'fbaTransit.reason.ambiguousMode',
  unknownMode: 'fbaTransit.reason.unknownMode',
  missingShippedDate: 'fbaTransit.reason.missingShippedDate',
  missingReceivedDate: 'fbaTransit.reason.missingReceivedDate',
  negativeDuration: 'fbaTransit.reason.negativeDuration',
}

/** The source account only keeps two rows with the same shipment id apart; it is never displayed. */
function rowKey(row: TransitRow): string {
  return `${row.sourceAccount}\u0000${row.shipmentId}`
}

function isKnownReason(code: string): code is TransitExclusionReason {
  return (TRANSIT_EXCLUSION_REASONS as readonly string[]).includes(code)
}

function reasonText(row: TransitRow): string | null {
  if (row.exclusionReason === null) return null
  return isKnownReason(row.exclusionReason) ? t(REASON_KEYS[row.exclusionReason]) : t('fbaTransit.reason.other')
}

/** A reason code this UI does not know stays inspectable in the tooltip instead of being hidden. */
function reasonTitle(row: TransitRow): string | undefined {
  if (row.exclusionReason === null) return undefined
  return isKnownReason(row.exclusionReason) ? reasonText(row) ?? undefined : row.exclusionReason
}

function rowLaneKey(row: TransitRow): string | null {
  return row.mode === null ? null : `${row.region}:${row.mode}`
}

/**
 * Excluded shipments stay in the list but read as set apart from the counted ones. Focused lane rows highlight
 * non-destructively. Returned as a computed callback so Element Plus el-table sees a new row-class-name function
 * reference whenever focusedLane changes and recomputes row classes without remounting or filtering rows.
 */
const rowClass = computed(() => {
  const focused = props.focusedLane
  return (info: { row: TransitRow }): string => {
    const classes: string[] = []
    if (info.row.exclusionReason !== null) classes.push('ft-row--excluded')
    if (focused !== null) {
      classes.push(rowLaneKey(info.row) === focused ? 'ft-row--lane-focus' : 'ft-row--lane-dim')
    }
    return classes.join(' ')
  }
})

/** Slot rows are untyped in the table component, so labels are resolved from typed rows here. */
function regionLabel(row: TransitRow): string {
  return t(row.region === 'UK' ? 'fbaTransit.region.UK' : 'fbaTransit.region.EU')
}

function modeLabel(row: TransitRow): string {
  if (row.mode === 'truck') return t('fbaTransit.mode.truck')
  if (row.mode === 'rail') return t('fbaTransit.mode.rail')
  if (row.mode === 'sea') return t('fbaTransit.mode.sea')
  return t('fbaTransit.mode.unknown')
}

function modeTitle(row: TransitRow): string | undefined {
  return row.transportName ?? undefined
}

function codesText(row: TransitRow): string {
  return row.deliveryCodes.join(', ')
}
</script>

<template>
  <el-table
    class="ft-table"
    :data="rows"
    :row-key="rowKey"
    :row-class-name="rowClass"
    size="small"
    border
    highlight-current-row
    max-height="var(--yfn-table-max-h)"
  >
    <el-table-column :label="t('fbaTransit.col.received')" width="104" :fixed="fixed ? 'left' : false">
      <template #default="{ row }"><span class="yfn-num">{{ row.receivedDate }}</span></template>
    </el-table-column>

    <el-table-column :label="t('fbaTransit.col.shipment')" min-width="230" :fixed="fixed ? 'left' : false">
      <template #default="{ row }">
        <span class="ft-ship" :title="row.shipmentName ?? undefined">
          <IdText :value="row.shipmentId" :label="t('fbaTransit.col.shipment')" :max="22" icon-copy />
          <span v-if="row.shipmentName" class="ft-clip ft-ship__name">{{ row.shipmentName }}</span>
        </span>
      </template>
    </el-table-column>

    <el-table-column :label="t('fbaTransit.col.region')" width="72">
      <template #default="{ row }">
        <span :title="row.country">{{ regionLabel(row) }}</span>
      </template>
    </el-table-column>

    <el-table-column :label="t('fbaTransit.col.mode')" width="84">
      <template #default="{ row }">
        <span v-if="row.mode" :title="modeTitle(row)">{{ modeLabel(row) }}</span>
        <span v-else class="ft-dash" :title="row.transportName ?? t('fbaTransit.mode.unknown')">
          <span aria-hidden="true">&mdash;</span><span class="yfn-sr-only">{{ t('fbaTransit.mode.unknown') }}</span>
        </span>
      </template>
    </el-table-column>

    <el-table-column :label="t('fbaTransit.col.delivery')" min-width="190">
      <template #default="{ row }">
        <span v-if="row.deliveryCodes.length === 1" class="ft-ship">
          <IdText :value="row.deliveryCodes[0]" :label="t('fbaTransit.col.delivery')" :max="22" icon-copy />
        </span>
        <span v-else-if="row.deliveryCodes.length > 1" class="ft-clip yfn-mono" :title="codesText(row)">
          {{ t('fbaTransit.delivery.many', { count: row.deliveryCodes.length }) }} &middot; {{ codesText(row) }}
        </span>
        <span v-else class="ft-dash" :title="t('fbaTransit.delivery.none')">
          <span aria-hidden="true">&mdash;</span><span class="yfn-sr-only">{{ t('fbaTransit.delivery.none') }}</span>
        </span>
      </template>
    </el-table-column>

    <el-table-column :label="t('fbaTransit.col.shipped')" width="104">
      <template #default="{ row }">
        <span v-if="row.shippedDate" class="yfn-num">{{ row.shippedDate }}</span>
        <span v-else class="ft-dash" :title="t('value.missing')">
          <span aria-hidden="true">&mdash;</span><span class="yfn-sr-only">{{ t('value.missing') }}</span>
        </span>
      </template>
    </el-table-column>

    <el-table-column :label="t('fbaTransit.col.days')" width="78" align="right">
      <template #default="{ row }">
        <span v-if="row.transitDays !== null" class="yfn-num ft-days">{{ row.transitDays }}</span>
        <span v-else class="ft-dash" :title="t('fbaTransit.noDuration')">
          <span aria-hidden="true">&mdash;</span><span class="yfn-sr-only">{{ t('fbaTransit.noDuration') }}</span>
        </span>
      </template>
    </el-table-column>

    <el-table-column :label="t('fbaTransit.col.status')" min-width="190">
      <template #default="{ row }">
        <span v-if="row.exclusionReason !== null" class="ft-clip ft-excluded" :title="reasonTitle(row)"><span aria-hidden="true">&#x26a0; </span>{{ reasonText(row) }}</span>
        <span v-else class="ft-counted">{{ t('fbaTransit.status.counted') }}</span>
      </template>
    </el-table-column>
  </el-table>
</template>

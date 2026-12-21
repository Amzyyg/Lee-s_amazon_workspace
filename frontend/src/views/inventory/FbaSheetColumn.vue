<script setup lang="ts">
// Plain and grouped worksheets use the same published field, width, header sort action and cell renderer.
import { isValidReconciliationKey, type ReconciliationRow } from '../../api/inventoryReconciliation'
import IdText from '../../components/value/IdText.vue'
import TagBadge from '../../components/value/TagBadge.vue'
import ValueText from '../../components/value/ValueText.vue'
import { t } from '../../i18n'
import type { FbaCurrentRow, FbaRow } from '../../types/inventory'
import { formatDecimal, formatTimestamp } from '../../utils/format'
import { categoryDisplayName } from '../../utils/categoryLabel'
import { columnValue, type FbaColumnDef, type FbaReconStage } from './fbaColumns'
import QuantityCell from './QuantityCell.vue'

type ShipmentFilterKey = 'all' | 'active' | 'pending' | 'verify' | 'excess' | 'closed' | 'missing'

const props = defineProps<{
  column: FbaColumnDef
  pinned?: boolean
  brandPublished?: boolean
  customerOrdersPublished?: boolean
  shipmentEvidence?: boolean
  reconciliationOf?: (row: FbaCurrentRow) => ReconciliationRow | undefined
  reconLoading?: boolean
  reconError?: string | null
  sortable: boolean
  arrow: string
  title: string
  blocked: boolean
}>()
const emit = defineEmits<{
  sort: [column: FbaColumnDef]
  openShipment: [row: FbaCurrentRow, filter?: ShipmentFilterKey]
}>()
const idMax: Record<string, number> = { asin: 12, fnsku: 14 }
const SHIPMENT_WAREHOUSES: ReadonlySet<string> = new Set(['21', '22', '37', '38'])
const ERP_DRILL_FILTERS: Readonly<Record<string, ShipmentFilterKey>> = {
  inbound: 'all',
  erpInboundShipped: 'active',
  erpInboundReceiving: 'active',
  erpAwaitingShipment: 'pending',
  erpAwaitingOut: 'pending',
}

const text = (row: FbaRow): string | null => columnValue(row, props.column)
const brand = (row: FbaRow): string | null => props.brandPublished && row.mode === 'current' ? row.identity.brandName : null
const isZeroValue = (value: string | null): boolean => value !== null && /^-?0+(\.0+)?$/.test(value)
const isPositiveDec = (value: string | null | undefined): boolean => {
  if (!value) return false
  const n = Number(value)
  return Number.isFinite(n) && n > 0
}

function hasRowIdentity(row: FbaRow): row is FbaCurrentRow {
  if (row.mode !== 'current') return false
  const { sourceAccount, warehouseId, sku } = row.identity
  return Boolean(sourceAccount?.trim() && warehouseId?.trim() && sku?.trim())
}

function isSupportedWarehouse(row: FbaRow): row is FbaCurrentRow {
  if (!hasRowIdentity(row)) return false
  const { sourceAccount, warehouseId, sku } = row.identity
  return Boolean(
    sourceAccount && warehouseId && sku
    && SHIPMENT_WAREHOUSES.has(warehouseId)
    && isValidReconciliationKey('fba', 'warehouse', { sourceAccount, warehouseId, sku }),
  )
}

function erpDrillFilter(): ShipmentFilterKey | null {
  return props.shipmentEvidence ? (ERP_DRILL_FILTERS[props.column.key] ?? null) : null
}

function canOpenErpShipment(row: FbaRow): row is FbaCurrentRow {
  return erpDrillFilter() !== null && isSupportedWarehouse(row)
}

function isReservedWithBuyer(row: FbaRow): row is FbaCurrentRow {
  return props.column.key === 'reserved' && Boolean(props.customerOrdersPublished) && row.mode === 'current'
}

function reconStageFilter(stage: FbaReconStage): ShipmentFilterKey {
  if (stage === 'pendingShipment') return 'pending'
  if (stage === 'shippedNotArrived' || stage === 'arrivedNotReceived') return 'active'
  if (stage === 'unknownStage') return 'verify'
  return 'all'
}

function reconRowOf(row: FbaRow): ReconciliationRow | undefined {
  return row.mode === 'current' ? props.reconciliationOf?.(row) : undefined
}

function stageValOf(row: FbaRow): string | null {
  const rec = reconRowOf(row)
  const stage = props.column.reconStage
  if (!rec || !stage || stage === 'discrepancy') return null
  return rec[stage]
}

function hasDiscrepancyItems(rec: ReconciliationRow): boolean {
  return isPositiveDec(rec.overReceived) || isPositiveDec(rec.closedOverReceived) || isPositiveDec(rec.closedShortage) || rec.unknownStatusRows > 0
}

function discrepancyBaseVal(rec: ReconciliationRow): string | null {
  return rec.overReceived !== null || rec.closedOverReceived !== null || rec.closedShortage !== null ? '0' : null
}

function shipmentTitle(row: FbaRow): string {
  const label = t(props.column.labelKey)
  return text(row) === null ? `${label}缺失，点击查看货件分段明细` : `点击查看货件分段明细（${label}）`
}

function onOpenErp(row: FbaRow): void {
  const filter = erpDrillFilter()
  if (!filter || !isSupportedWarehouse(row)) return
  emit('openShipment', row, filter)
}

function onOpenStage(row: FbaRow, filter: ShipmentFilterKey): void {
  if (!isSupportedWarehouse(row)) return
  emit('openShipment', row, filter)
}
</script>

<template>
  <el-table-column :key="column.key" :column-key="column.key" :label="t(column.labelKey)"
    :width="column.key === 'inbound' && shipmentEvidence ? Math.max(column.width ?? 0, 100) : column.width" :min-width="column.minWidth"
    :align="column.align ?? 'left'" :fixed="pinned ? 'left' : false"
    :label-class-name="column.headerBand ? `fbw-band-${column.headerBand}` : undefined"
    :class-name="column.kind === 'quantity' ? 'fbw-number' : undefined">
    <template #header>
      <button v-if="sortable" class="fb-sort" type="button" :class="{ 'fbw-sorted': arrow !== '↕' }" :title="title" :aria-label="title" :disabled="blocked" @click="emit('sort', column)">
        {{ t(column.labelKey) }} <span class="fb-sort__arrow" aria-hidden="true">{{ arrow }}</span>
      </button>
      <span v-else>{{ t(column.labelKey) }}</span>
    </template>
    <template #default="{ row }">
      <template v-if="column.reconStage">
        <span v-if="!hasRowIdentity(row)" class="fb-stage-tag fb-stage-tag--muted" :title="t('fba.drill.disabled')">{{ t('fbw.stage.noId') }}</span>
        <span v-else-if="!isSupportedWarehouse(row)" class="fb-stage-tag fb-stage-tag--muted" :title="t('fbw.stage.unsupportedHint')">{{ t('fbw.stage.unsupported') }}</span>
        <span v-else-if="!reconRowOf(row) && reconLoading" class="fb-stage-tag fb-stage-tag--loading">{{ t('fbw.stage.loading') }}</span>
        <button v-else-if="!reconRowOf(row) && reconError" type="button" class="fb-drill fb-drill--warn" :disabled="blocked" :title="reconError ?? undefined" @click.stop="onOpenStage(row, reconStageFilter(column.reconStage))">
          <span class="fb-drill__cue">{{ t('fbw.stage.unloaded') }}</span>
        </button>
        <button v-else-if="!row.identity.unit?.trim()" type="button" class="fb-drill fb-drill--missing" :disabled="blocked" :title="t('fbw.unit.missingHint')" @click.stop="onOpenStage(row, reconStageFilter(column.reconStage))">
          <span class="fb-drill__cue">{{ t('fbw.unit.missing') }}</span>
        </button>
        <button v-else-if="!reconRowOf(row) || reconRowOf(row)!.evidenceRows === 0" type="button" class="fb-drill fb-drill--missing" :disabled="blocked" :title="t('fbw.stage.noEvidenceHint')" @click.stop="onOpenStage(row, 'all')">
          <ValueText state="null" /><span class="fb-drill__cue">{{ t('fbw.stage.noEvidence') }}</span>
        </button>
        <span v-else-if="column.reconStage === 'discrepancy' && hasDiscrepancyItems(reconRowOf(row)!)" class="fb-disc-group">
          <button v-if="isPositiveDec(reconRowOf(row)!.overReceived)" type="button" class="fb-drill fb-drill--purple fb-drill--compact" :disabled="blocked" @click.stop="onOpenStage(row, 'excess')">+{{ formatDecimal(reconRowOf(row)!.overReceived!, 'decimal') }} {{ t('fbw.stage.over') }}</button>
          <button v-if="isPositiveDec(reconRowOf(row)!.closedOverReceived)" type="button" class="fb-drill fb-drill--purple fb-drill--compact" :disabled="blocked" @click.stop="onOpenStage(row, 'excess')">+{{ formatDecimal(reconRowOf(row)!.closedOverReceived!, 'decimal') }} {{ t('fbw.stage.closedOver') }}</button>
          <button v-if="isPositiveDec(reconRowOf(row)!.closedShortage)" type="button" class="fb-drill fb-drill--danger fb-drill--compact" :disabled="blocked" @click.stop="onOpenStage(row, 'closed')">{{ t('fbw.stage.shortage') }} {{ formatDecimal(reconRowOf(row)!.closedShortage!, 'decimal') }}</button>
          <button v-if="reconRowOf(row)!.unknownStatusRows > 0" type="button" class="fb-drill fb-drill--warn fb-drill--compact" :disabled="blocked" @click.stop="onOpenStage(row, 'missing')">{{ t('fbw.stage.missingRows', { count: reconRowOf(row)!.unknownStatusRows }) }}</button>
        </span>
        <button v-else-if="column.reconStage === 'discrepancy'" type="button" class="fb-drill"
          :class="{ 'fb-drill--zero': discrepancyBaseVal(reconRowOf(row)!) === '0', 'fb-drill--missing': discrepancyBaseVal(reconRowOf(row)!) === null }"
          :disabled="blocked" @click.stop="onOpenStage(row, reconRowOf(row)!.incompleteRows > 0 ? 'missing' : 'all')">
          <QuantityCell :value="discrepancyBaseVal(reconRowOf(row)!)" />
          <span v-if="reconRowOf(row)!.incompleteRows > 0" class="fb-drill__cue fb-drill__cue--warn">{{ t('fbw.stage.partial') }}</span>
        </button>
        <button v-else type="button" class="fb-drill"
          :class="{ 'fb-drill--danger': column.reconStage === 'unknownStage' && isPositiveDec(stageValOf(row)), 'fb-drill--zero': isZeroValue(stageValOf(row)), 'fb-drill--missing': stageValOf(row) === null }"
          :disabled="blocked" @click.stop="onOpenStage(row, reconStageFilter(column.reconStage))">
          <QuantityCell :value="stageValOf(row)" />
          <span v-if="column.reconStage === 'unknownStage' && !isPositiveDec(stageValOf(row)) && reconRowOf(row)!.incompleteRows > 0" class="fb-drill__cue fb-drill__cue--warn">{{ t('fbw.stage.partial') }}</span>
        </button>
      </template>
      <button
        v-else-if="column.kind === 'quantity' && canOpenErpShipment(row)"
        type="button"
        class="fb-drill"
        :class="{ 'fb-drill--zero': isZeroValue(text(row)), 'fb-drill--missing': text(row) === null }"
        :disabled="blocked"
        :title="shipmentTitle(row)"
        :aria-label="shipmentTitle(row)"
        @click.stop="onOpenErp(row)"
      >
        <QuantityCell :value="text(row)" />
        <span v-if="text(row) === null" class="fb-drill__cue">货件</span>
      </button>
      <span v-else-if="isReservedWithBuyer(row)" class="fb-reserved-cell">
        <QuantityCell :value="text(row)" />
        <small class="fb-buyer-sub">{{ t('fbw.col.buyerShort') }} <QuantityCell :value="row.quantities.customerOrders" /></small>
      </span>
      <QuantityCell v-else-if="column.kind === 'quantity'" :value="text(row)" />
      <template v-else-if="column.key === 'unit'">
        <TagBadge v-if="text(row)?.trim()" :label="text(row)!.trim()" tone="info" :title="text(row)" />
        <TagBadge v-else :label="t('fbw.unit.missing')" tone="warning" :title="t('fbw.unit.missingHint')" />
      </template>
      <template v-else-if="column.kind === 'image'">
        <img v-if="text(row)" :src="text(row) ?? ''" alt="" class="fb-thumb" loading="lazy" referrerpolicy="no-referrer" />
        <span v-else class="fb-nothumb" :title="t('listing.noImage')" />
      </template>
      <span v-else-if="column.kind === 'product'" class="fb-prod" :title="[text(row), brand(row)].filter(Boolean).join(' · ')">
        <strong v-if="text(row)" class="fb-clip">{{ text(row) }}</strong><ValueText v-else state="null" />
        <small v-if="brand(row)" class="fb-brand">{{ brand(row) }}</small>
      </span>
      <span v-else-if="column.kind === 'category'" class="fb-prod">
        <span
          v-if="row.identity.categoryName ?? row.identity.categoryCode"
          class="fb-clip"
          :title="row.identity.categoryName ?? row.identity.categoryCode"
          :aria-label="row.identity.categoryName ?? row.identity.categoryCode"
        >{{ categoryDisplayName(row.identity.categoryName ?? row.identity.categoryCode ?? '') }}</span>
        <ValueText v-else state="null" />
        <IdText :value="row.identity.categoryCode" :label="t(column.labelKey)" :max="12" icon-copy />
        <TagBadge v-if="row.identity.categoryMatched === false" :label="t('fba.category.unclassified')" tone="warning" :title="t('fba.category.unclassifiedHint')" />
      </span>
      <IdText v-else-if="column.kind === 'id'" :value="text(row)" :label="t(column.labelKey)" :max="idMax[column.key] ?? 18" icon-copy />
      <ValueText v-else-if="text(row) === null" state="null" />
      <TagBadge v-else-if="column.kind === 'tag'" :label="text(row) ?? ''" :title="text(row)" />
      <span v-else-if="column.kind === 'timestamp'" class="yfn-num" :title="text(row) ?? undefined">{{ formatTimestamp(text(row)) ?? text(row) }}</span>
      <span v-else-if="column.kind === 'date'" class="yfn-num">{{ text(row) }}</span>
      <span v-else class="fb-clip" :title="text(row) ?? undefined">{{ text(row) }}</span>
    </template>
  </el-table-column>
</template>

<style scoped>
.fb-drill {
  display: inline-flex;
  align-items: center;
  justify-content: flex-end;
  gap: 4px;
  min-width: 48px;
  max-width: 100%;
  padding: 1px 7px;
  border: 1px solid var(--yfn-brand-200);
  border-radius: var(--yfn-radius-sm);
  background: var(--yfn-brand-50);
  color: var(--yfn-brand-600);
  font: inherit;
  font-weight: var(--yfn-fw-bold);
  font-variant-numeric: tabular-nums;
  line-height: 18px;
  cursor: pointer;
  transition: var(--yfn-transition-colors);
}

.fb-drill:hover {
  background: var(--yfn-primary-fill);
  border-color: var(--yfn-primary-fill);
  color: var(--yfn-text-inverse);
}

.fb-drill:focus-visible {
  outline: none;
  box-shadow: var(--yfn-focus-ring);
}

.fb-drill :deep(.fba-q--zero),
.fb-drill :deep(.vs--missing) {
  color: inherit;
  border-bottom-color: currentColor;
  cursor: pointer;
}

.fb-drill--zero,
.fb-drill--missing {
  font-weight: var(--yfn-fw-semibold);
}

.fb-drill--missing {
  border-style: dashed;
}

.fb-drill--danger {
  border-color: var(--yfn-danger-border);
  background: var(--yfn-danger-50);
  color: var(--yfn-danger-600);
}

.fb-drill--danger:hover:not(:disabled) {
  background: var(--yfn-danger-fill);
  border-color: var(--yfn-danger-fill);
  color: var(--yfn-text-inverse);
}

.fb-drill--warn {
  border-color: var(--yfn-warning-border);
  background: var(--yfn-warning-50);
  color: var(--yfn-warning-600);
}

.fb-drill--purple {
  border-color: var(--yfn-whatif-100);
  background: var(--yfn-whatif-50);
  color: var(--yfn-whatif-600);
}

.fb-drill--compact {
  min-width: 0;
  padding: 1px 5px;
  font-size: var(--yfn-fs-xs);
}

.fb-drill:disabled {
  cursor: not-allowed;
}

.fb-drill__cue {
  font-family: var(--yfn-font-sans);
  font-size: var(--yfn-fs-xs);
  font-weight: var(--yfn-fw-semibold);
  white-space: nowrap;
}

.fb-drill__cue--warn {
  color: var(--yfn-warning-600);
}

.fb-drill:hover .fb-drill__cue--warn {
  color: inherit;
}

.fb-disc-group {
  display: inline-flex;
  align-items: center;
  justify-content: flex-end;
  gap: 3px;
  max-width: 100%;
}

.fb-stage-tag {
  display: inline-flex;
  align-items: center;
  padding: 1px 6px;
  border: 1px dashed var(--yfn-border);
  border-radius: var(--yfn-radius-sm);
  background: var(--yfn-surface-sunken);
  color: var(--yfn-text-muted);
  font-family: var(--yfn-font-sans);
  font-size: var(--yfn-fs-xs);
  font-weight: var(--yfn-fw-semibold);
  line-height: 17px;
  white-space: nowrap;
}

.fb-stage-tag--loading {
  border-color: var(--yfn-info-border);
  background: var(--yfn-info-50);
  color: var(--yfn-info-600);
}

.fb-reserved-cell {
  display: inline-flex;
  align-items: baseline;
  justify-content: flex-end;
  gap: 5px;
  max-width: 100%;
}

.fb-buyer-sub {
  padding: 0 4px;
  border: 1px solid var(--yfn-border-subtle);
  border-radius: var(--yfn-radius-sm);
  background: var(--yfn-surface-subtle);
  color: var(--yfn-text-secondary);
  font-family: var(--yfn-font-sans);
  font-size: var(--yfn-fs-xs);
  line-height: 16px;
  white-space: nowrap;
}

@media (max-width: 767px) {
  .fb-drill {
    min-height: 32px;
    padding: 4px 8px;
  }
}
</style>

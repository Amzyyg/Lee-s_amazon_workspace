<script lang="ts">
import type { ReconciliationRow } from '../../api/inventoryReconciliation'
import type { DomesticRow } from '../../types/domesticInventory'
import { isDomesticObservedColumn, type DomesticObservedKey } from './domesticColumns'
import { isPositiveDomesticDecimal, isWarehouseReconSameStockScope, reconciliationKeyOfRow } from './domesticSkuRows'
import { columnValue, type FbaColumnDef } from './fbaColumns'

export type DomesticEvidenceKind = 'order' | 'plan' | 'delivery'

export interface DomesticEvidenceTarget {
  sourceAccount: string
  warehouseId: string | null
  groupBy?: 'sku' | 'warehouse'
  sku: string
  kind: DomesticEvidenceKind
  originalQuantity: string | null
  unit?: string | null
  reconciliation?: ReconciliationRow
}

let activeEvidenceRelease: (() => void) | null = null

export function claimDomesticEvidence(release: () => void): void {
  if (activeEvidenceRelease && activeEvidenceRelease !== release) activeEvidenceRelease()
  activeEvidenceRelease = release
}

export function releaseDomesticEvidence(release: () => void): void {
  if (activeEvidenceRelease === release) activeEvidenceRelease = null
}

export function domesticEvidenceKindOf(columnKey: string): DomesticEvidenceKind | null {
  if (columnKey === 'plQuantity') return 'plan'
  if (columnKey === 'deliveredNotReceivedQuantity' || columnKey === 'receivedQuantity') return 'delivery'
  if (
    columnKey === 'poQuantity'
    || columnKey === 'purchaseQuantity'
    || columnKey === 'undeliveredQuantity'
    || columnKey === 'positiveGap'
    || columnKey === 'excess'
  ) return 'order'
  return null
}

export function hasDomesticRowIdentity(row: DomesticRow): boolean {
  return reconciliationKeyOfRow(row) !== null
}

export function buildDomesticRowEvidence(
  row: DomesticRow,
  column: FbaColumnDef,
  reconciliation?: ReconciliationRow,
): DomesticEvidenceTarget | null {
  const kind = domesticEvidenceKindOf(column.key)
  const key = reconciliationKeyOfRow(row)
  if (!kind || !key) return null
  const unit = row.identity.unit?.trim() || null
  const sameScope = isWarehouseReconSameStockScope(row, reconciliation)
  if (isDomesticObservedColumn(column)) {
    const originalQuantity = reconciliation && sameScope ? reconciliation[column.key as DomesticObservedKey] : null
    return {
      sourceAccount: key.sourceAccount,
      warehouseId: key.warehouseId,
      groupBy: 'warehouse',
      sku: key.sku,
      kind,
      originalQuantity,
      unit: reconciliation ? reconciliation.unit : unit,
      reconciliation,
    }
  }
  const qty = columnValue(row, column)
  if (qty === null || !qty.trim()) return null
  return {
    sourceAccount: key.sourceAccount,
    warehouseId: key.warehouseId,
    groupBy: 'warehouse',
    sku: key.sku,
    kind,
    originalQuantity: qty,
    unit: reconciliation ? reconciliation.unit : unit,
    reconciliation: sameScope ? reconciliation : undefined,
  }
}
</script>

<script setup lang="ts">
// A single published warehouse field, identical in the register and the breakout.
import { computed, onBeforeUnmount, ref } from 'vue'
import IdText from '../../components/value/IdText.vue'
import TagBadge from '../../components/value/TagBadge.vue'
import ValueText from '../../components/value/ValueText.vue'
import { t } from '../../i18n'
import { formatTimestamp } from '../../utils/format'
import { categoryDisplayName } from '../../utils/categoryLabel'
import DomesticQuantity from './DomesticQuantity.vue'
import InventoryEvidenceDrawer from './InventoryEvidenceDrawer.vue'

const props = defineProps<{
  row: DomesticRow
  column: FbaColumnDef
  serverColumns: ReadonlySet<string>
  reconciliation?: ReconciliationRow
  reconciliationLoading?: boolean
  reconciliationError?: string | null
  locked?: boolean
}>()
const emit = defineEmits<{ retryReconciliation: [] }>()

const isObserved = computed(() => isDomesticObservedColumn(props.column))
const value = computed(() => (isObserved.value ? null : columnValue(props.row, props.column)))
const identity = computed(() => props.row.identity)
const rowUnit = computed(() => identity.value.unit?.trim() || null)
const sameScope = computed(() => isWarehouseReconSameStockScope(props.row, props.reconciliation))
const observedValue = computed(() =>
  isObserved.value && props.reconciliation ? props.reconciliation[props.column.key as DomesticObservedKey] : null,
)
const evidenceKind = computed(() => domesticEvidenceKindOf(props.column.key))
const rowEvidence = computed(() => (props.locked ? null : buildDomesticRowEvidence(props.row, props.column, props.reconciliation)))
const missingIdentityHint = computed(() =>
  evidenceKind.value !== null && (isObserved.value || value.value !== null) && !hasDomesticRowIdentity(props.row)
    ? t('fba.drill.disabled')
    : undefined,
)
const drillLabel = computed(() => {
  const wh = identity.value.warehouseName ?? identity.value.warehouseId ?? ''
  const sku = identity.value.sku ?? ''
  const prefix = `${t('domestic.ws.openWhEvidence')} · ${t(props.column.labelKey)}`
  return wh && sku ? `${prefix}：${wh} · ${sku}` : prefix
})

const target = ref<DomesticEvidenceTarget | null>(null)
function closeTarget(): void {
  target.value = null
  releaseDomesticEvidence(closeTarget)
}
function openEvidence(): void {
  const next = rowEvidence.value
  if (!next || props.locked) return
  claimDomesticEvidence(closeTarget)
  target.value = next
}
onBeforeUnmount(closeTarget)
</script>

<template>
  <div v-if="isObserved" class="dw-balance">
    <span v-if="!hasDomesticRowIdentity(row)" class="dw-tag dw-tag--unknown" :title="missingIdentityHint">{{ t('domestic.ws.unknownVerify') }}</span>
    <span v-else-if="!reconciliation && reconciliationLoading" class="dw-muted-state">{{ t('domestic.ws.reconLoading') }}</span>
    <button
      v-else-if="!reconciliation && reconciliationError"
      type="button"
      class="dw-drill-btn dw-drill-btn--unknown"
      :disabled="locked"
      @click.stop="emit('retryReconciliation')"
    >
      {{ t('domestic.ws.reconFailedShort') }} · {{ t('state.retry') }}
    </button>
    <button
      v-else-if="!rowUnit || (reconciliation && reconciliation.unit === null)"
      type="button"
      class="dw-drill-btn dw-drill-btn--unknown"
      :class="{ 'dw-drill-btn--active': target !== null }"
      :disabled="locked || !rowEvidence"
      :title="drillLabel"
      @click.stop="openEvidence"
    >
      {{ t('domestic.ws.unitBlocked') }}
    </button>
    <button
      v-else-if="(column.key === 'positiveGap' || column.key === 'excess') && !sameScope"
      type="button"
      class="dw-drill-btn dw-drill-btn--quiet"
      :class="{ 'dw-drill-btn--active': target !== null }"
      :disabled="locked || !rowEvidence"
      :title="drillLabel"
      @click.stop="openEvidence"
    >
      {{ t('domestic.ws.sharedKeyNote') }}
    </button>
    <button
      v-else-if="observedValue !== null"
      type="button"
      class="dw-drill-btn"
      :class="{
        'dw-drill-btn--danger': (column.key === 'positiveGap' || column.key === 'deliveredNotReceivedQuantity') && isPositiveDomesticDecimal(observedValue),
        'dw-drill-btn--purple': column.key === 'excess' && isPositiveDomesticDecimal(observedValue),
        'dw-drill-btn--doc': !((column.key === 'positiveGap' || column.key === 'deliveredNotReceivedQuantity' || column.key === 'excess') && isPositiveDomesticDecimal(observedValue)),
        'dw-drill-btn--active': target !== null,
      }"
      :disabled="locked || !rowEvidence"
      :title="drillLabel"
      @click.stop="openEvidence"
    >
      <span v-if="column.key === 'excess' && isPositiveDomesticDecimal(observedValue)" aria-hidden="true">+</span>
      <DomesticQuantity :value="observedValue" />
    </button>
    <button
      v-else
      type="button"
      class="dw-drill-btn"
      :class="[
        isPositiveDomesticDecimal(row.quantities.poQuantity) || (reconciliation && reconciliation.evidenceRows > 0)
          ? 'dw-drill-btn--unknown'
          : 'dw-drill-btn--quiet',
        { 'dw-drill-btn--active': target !== null },
      ]"
      :disabled="locked || !rowEvidence"
      :title="drillLabel"
      @click.stop="openEvidence"
    >
      {{
        reconciliation && reconciliation.evidenceRows === 0
          ? (isPositiveDomesticDecimal(row.quantities.poQuantity) ? t('domestic.ws.missingDocsVerify') : t('domestic.ws.noDocs'))
          : t('domestic.ws.unknownVerify')
      }}
    </button>
    <div v-if="reconciliation && column.key === 'undeliveredQuantity' && rowUnit" class="dw-obs-flags">
      <small v-if="!sameScope" class="dw-flag dw-flag--warn">{{ t('domestic.ws.sharedKeyNote') }}</small>
      <small v-if="reconciliation.evidenceRows > 0 && reconciliation.difference === null" class="dw-flag dw-flag--warn">{{ t('domestic.ws.partialObs') }}</small>
      <small v-if="reconciliation.missingHeaderRows > 0" class="dw-flag dw-flag--warn">{{ t('domestic.ws.missingHeaderTag', { count: reconciliation.missingHeaderRows }) }}</small>
      <small v-if="reconciliation.unknownStatusRows > 0" class="dw-flag dw-flag--warn">{{ t('domestic.ws.unknownStatusTag', { count: reconciliation.unknownStatusRows }) }}</small>
    </div>
    <div v-else-if="reconciliation && column.key === 'positiveGap' && sameScope" class="dw-obs-flags">
      <small v-if="reconciliation.evidenceRows === 0 && isPositiveDomesticDecimal(row.quantities.poQuantity)" class="dw-flag dw-flag--danger">{{ t('domestic.ws.missingDocsVerify') }}</small>
      <small v-else-if="reconciliation.incompleteRows > 0 && reconciliation.missingHeaderRows === 0 && reconciliation.unknownStatusRows === 0" class="dw-flag dw-flag--warn">{{ t('domestic.ws.incompleteTag', { count: reconciliation.incompleteRows }) }}</small>
    </div>
    <InventoryEvidenceDrawer
      v-if="target"
      :key="`${target.sourceAccount}:${target.warehouseId ?? 'ALL'}:${target.sku}:${target.kind}`"
      :source-account="target.sourceAccount"
      :warehouse-id="target.warehouseId"
      :group-by="target.groupBy"
      :sku="target.sku"
      :kind="target.kind"
      :unit="target.unit"
      :reconciliation="target.reconciliation"
      :original-quantity="target.originalQuantity"
      @close="closeTarget"
    />
  </div>
  <template v-else-if="column.kind === 'quantity'">
    <button
      v-if="rowEvidence"
      type="button"
      class="dw-drill-btn"
      :class="{
        'dw-drill-btn--ref': column.key === 'purchaseQuantity',
        'dw-drill-btn--active': target !== null,
      }"
      :title="drillLabel"
      :aria-label="drillLabel"
      :aria-expanded="target !== null"
      @click.stop="openEvidence"
    >
      <DomesticQuantity :value="value" />
    </button>
    <span v-else-if="missingIdentityHint" :title="missingIdentityHint">
      <DomesticQuantity :value="value" />
    </span>
    <DomesticQuantity v-else :value="value" />
    <InventoryEvidenceDrawer
      v-if="target"
      :key="`${target.sourceAccount}:${target.warehouseId ?? 'ALL'}:${target.sku}:${target.kind}`"
      :source-account="target.sourceAccount"
      :warehouse-id="target.warehouseId"
      :group-by="target.groupBy"
      :sku="target.sku"
      :kind="target.kind"
      :unit="target.unit"
      :reconciliation="target.reconciliation"
      :original-quantity="target.originalQuantity"
      @close="closeTarget"
    />
  </template>
  <template v-else-if="column.key === 'unit'">
    <span v-if="rowUnit" class="dw-tag dw-tag--info">{{ rowUnit }}</span>
    <span v-else class="dw-tag dw-tag--unknown">{{ t('domestic.ws.unitMissing') }}</span>
  </template>
  <template v-else-if="column.kind === 'image'">
    <img v-if="value" class="dw-thumb" :src="value" alt="" loading="lazy" referrerpolicy="no-referrer" />
    <span v-else class="dw-noimg" :title="t('listing.noImage')" />
  </template>
  <div v-else-if="column.kind === 'product'" class="dw-stack">
    <span v-if="value" class="dw-clip" :title="value">{{ value }}</span><ValueText v-else state="null" />
    <small v-if="serverColumns.has('brand') && identity.brandName" class="dw-clip" :title="identity.brandName">{{ identity.brandName }}</small>
  </div>
  <div v-else-if="column.key === 'sku'" class="dw-stack">
    <IdText :value="value" :label="t('listing.sku')" :max="18" icon-copy />
  </div>
  <div v-else-if="column.key === 'warehouse'" class="dw-stack">
    <strong v-if="value" class="dw-clip" :title="value">{{ value }}</strong><ValueText v-else state="null" />
    <small><IdText :label="t('fba.column.warehouseId')" :value="identity.warehouseId" :max="16" icon-copy /></small>
  </div>
  <div v-else-if="column.kind === 'category'" class="dw-stack">
    <span
      v-if="identity.categoryName ?? identity.categoryCode"
      class="dw-clip"
      :title="identity.categoryName ?? identity.categoryCode ?? undefined"
      :aria-label="identity.categoryName ?? identity.categoryCode ?? undefined"
    >{{ categoryDisplayName(identity.categoryName ?? identity.categoryCode ?? '') }}</span>
    <ValueText v-else state="null" />
    <IdText :value="identity.categoryCode" :label="t('fba.column.category')" :max="12" icon-copy />
    <TagBadge v-if="identity.categoryMatched === false" tone="warning" :label="t('fba.category.unclassified')" :title="t('fba.category.unclassifiedHint')" />
  </div>
  <template v-else-if="column.kind === 'timestamp'">
    <time v-if="value" :datetime="value" :title="value">{{ formatTimestamp(value) ?? value }}</time><ValueText v-else state="null" />
  </template>
  <span v-else-if="value !== null" class="dw-clip" :title="value">{{ value }}</span><ValueText v-else state="null" />
</template>

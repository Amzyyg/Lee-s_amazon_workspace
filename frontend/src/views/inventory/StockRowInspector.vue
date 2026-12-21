<script setup lang="ts">
// The drawer resolves the opaque key against the list publication. Drills carry exact identity,
// not search text; the target mode's own filters are replaced, never intersected.
import { computed, watch } from 'vue'
import { useRoute, useRouter, type LocationQueryRaw } from 'vue-router'
import { FBA_ROW_PARSERS, fetchFbaRow } from '../../api/inventory'
import { isValidReconciliationKey, type ReconciliationRow } from '../../api/inventoryReconciliation'
import InspectorDrawer from '../../components/inspector/InspectorDrawer.vue'
import DataState from '../../components/state/DataState.vue'
import StateNotice from '../../components/state/StateNotice.vue'
import IdText from '../../components/value/IdText.vue'
import TagBadge from '../../components/value/TagBadge.vue'
import ValueText from '../../components/value/ValueText.vue'
import { useRequest } from '../../composables/useRequest'
import { t, type MessageKey } from '../../i18n'
import type { FbaCurrentRow, FbaMode, FbaRow, FbaRowRequest } from '../../types/inventory'
import { formatTimestamp } from '../../utils/format'
import { categoryDisplayName } from '../../utils/categoryLabel'
import { prefixOf, withoutModeKeys } from './fbaCodec'
import { columnValue, FBA_COLUMNS, FBA_GROUPS, groupOfColumn } from './fbaColumns'
import QuantityCell from './QuantityCell.vue'

const props = defineProps<{
  mode: FbaMode
  rowKey: string | null
  fromRow: FbaRow | null
  dataVersion: string | null
  columns: string[]
  actionsDisabled: boolean
  reconciliation?: ReconciliationRow
  reconLoading?: boolean
  reconError?: string | null
}>()
const emit = defineEmits<{
  close: []
  openShipment: [row: FbaCurrentRow]
}>()
const route = useRoute()
const router = useRouter()
const detail = useRequest((params: FbaRowRequest, signal: AbortSignal) =>
  fetchFbaRow(props.mode, FBA_ROW_PARSERS[props.mode])(params, signal),
)
watch(
  () => [props.rowKey, props.dataVersion, props.fromRow] as const,
  () => {
    if (props.rowKey === null || props.fromRow !== null) {
      detail.reset()
      return
    }
    const version = props.dataVersion
    if (version === null) return
    const last = detail.lastParams.value
    if (last?.rowKey !== props.rowKey || last?.dataVersion !== version) void detail.run({ rowKey: props.rowKey, dataVersion: version })
  },
  { immediate: true },
)
const row = computed<FbaRow | null>(() => {
  if (props.fromRow !== null) return props.fromRow
  const loaded = detail.data.value?.item ?? null
  return loaded !== null && loaded.rowKey === props.rowKey ? loaded : null
})
const notFound = computed(() => {
  if (props.rowKey === null || props.fromRow !== null) return false
  if (detail.error.value?.status === 404) return true
  return detail.phase.value === 'success' && detail.data.value?.item === null
})
const open = computed(() => props.rowKey !== null)
const canShowActions = computed(() => row.value !== null && !notFound.value && (
  props.fromRow !== null || (detail.phase.value === 'success' && detail.data.value?.completeness !== 'unavailable')
))
const drillMissing = computed(() => {
  const identity = row.value?.identity
  return !identity?.sourceAccount || !identity.warehouseId || !identity.sku
})
const drillBlocked = computed(() => props.actionsDisabled || drillMissing.value)

function carriedRegion(): string | null {
  const value = route.query['d.xr']
  const single = Array.isArray(value) ? value[0] : value
  return typeof single === 'string' && single.length > 0 ? single : null
}
function drill(target: 'daily' | 'movements'): void {
  const current = row.value
  if (current === null || drillBlocked.value) return
  const identity = current.identity
  const prefix = prefixOf(target)
  const query = withoutModeKeys({ ...route.query } as LocationQueryRaw, target)
  if (identity.sourceAccount) query[`${prefix}xa`] = identity.sourceAccount
  if (identity.warehouseId) query[`${prefix}xw`] = identity.warehouseId
  if (identity.sku) query[`${prefix}xsku`] = identity.sku
  if (identity.msku) query[`${prefix}xmsku`] = identity.msku
  if (identity.asin) query[`${prefix}xasin`] = identity.asin
  if (identity.fnsku) query[`${prefix}xfnsku`] = identity.fnsku
  const region = current.mode === 'current' ? current.identity.region : carriedRegion()
  if (region) query[`${prefix}xr`] = region
  if (target === 'movements' && current.mode === 'daily') {
    if (current.identity.country) query[`${prefix}xc`] = current.identity.country
    if (current.identity.disposition) query[`${prefix}xd`] = current.identity.disposition
    query[`${prefix}from`] = current.reportDate
    query[`${prefix}to`] = current.reportDate
    query[`${prefix}preset`] = 'custom'
  }
  void router.push({ name: 'fba-inventory', params: { mode: target }, query })
}

const CURRENT_GRP_LABELS: Partial<Record<string, MessageKey>> = {
  stock: 'fbw.grp.stock',
  stockDetail: 'fbw.grp.stockDetail',
  erp: 'fbw.grp.erp',
  shipment: 'fbw.grp.shipment',
}
const CURRENT_COL_LABELS: Partial<Record<string, MessageKey>> = {
  onHand: 'fbw.col.onHand',
  available: 'fbw.col.available',
  goodAvailable: 'fbw.col.goodAvailable',
  fcProcessing: 'fbw.col.fcProcessing',
  fcTransfer: 'fbw.col.fcTransfer',
  unsellable: 'fbw.col.unsellable',
  reserved: 'fbw.col.reserved',
  customerOrders: 'fbw.col.customerOrders',
  erpAwaitingOut: 'fbw.col.erpAwaitingOut',
  erpAwaitingShipment: 'fbw.col.erpAwaitingShipment',
  erpInboundShipped: 'fbw.col.erpInboundShipped',
  erpInboundReceiving: 'fbw.col.erpInboundReceiving',
  inbound: 'fbw.col.inbound',
}
const SHIPMENT_WAREHOUSES: ReadonlySet<string> = new Set(['21', '22', '37', '38'])
const canInspectShipment = computed(() => {
  const r = row.value
  if (!r || r.mode !== 'current') return false
  const { sourceAccount, warehouseId, sku } = r.identity
  return Boolean(
    sourceAccount && warehouseId && sku
    && SHIPMENT_WAREHOUSES.has(warehouseId)
    && isValidReconciliationKey('fba', 'warehouse', { sourceAccount, warehouseId, sku }),
  )
})

const published = computed(() => new Set(props.fromRow ? props.columns : detail.data.value?.columns ?? props.columns))
const quantityGroups = computed(() => FBA_GROUPS[props.mode].map((group) => ({
  ...group,
  labelKey: (props.mode === 'current' ? CURRENT_GRP_LABELS[group.key] : undefined) ?? group.labelKey,
  fields: FBA_COLUMNS[props.mode]
    .filter((col) => col.kind === 'quantity' && !col.reconStage && published.value.has(col.key) && groupOfColumn(props.mode, col) === group.key)
    .map((col) => ({ ...col, labelKey: (props.mode === 'current' ? CURRENT_COL_LABELS[col.key] : undefined) ?? col.labelKey })),
})).filter((group) => group.fields.length > 0))
const eventContext = computed(() => FBA_COLUMNS.movements.filter((col) => groupOfColumn('movements', col) === 'context' && published.value.has(col.key)))
const idKeys = ['sku', 'msku', 'asin', 'fnsku'] as const
function time(value: string | null): string | null { return formatTimestamp(value) ?? value }
</script>

<template>
  <InspectorDrawer :model-value="open" :title="`${t('fba.inspector.title')} · ${t(`fba.tab.${mode}`)}`" @update:model-value="(value) => { if (!value) emit('close') }">
    <StateNotice v-if="notFound" kind="unavailable" :title="t('fba.row.notFound')" :detail="t('fba.row.notFoundDetail')" />
    <DataState v-else :phase="fromRow ? 'success' : detail.phase.value" :error="fromRow ? null : detail.error.value" :has-data="row !== null"
      :is-empty="row === null" :meta="fromRow ? null : detail.data.value" @retry="detail.retry">
      <article v-if="row" :key="row.rowKey" class="fba-slip">
        <header class="fba-slip__mast">
          <template v-if="row.mode === 'current'">
            <img v-if="row.identity.imageUrl" :src="row.identity.imageUrl" alt="" loading="lazy" referrerpolicy="no-referrer" />
            <span v-else class="fba-slip__no-image">{{ t('listing.noImage') }}</span>
          </template>
          <div>
            <p v-if="row.mode === 'daily'">{{ t('fba.inspector.ledgerRow', { date: row.reportDate }) }}</p>
            <p v-else-if="row.mode === 'movements'">{{ t('fba.inspector.eventRow', { type: row.eventType, date: row.reportDate }) }}</p>
            <p v-else>{{ row.identity.brandName ?? t('listing.brandMissing') }}</p>
            <h2>{{ row.identity.productName ?? row.identity.sku ?? t('fba.inspector.noName') }}</h2>
            <div class="fba-slip__where">
              <span>{{ t('fba.column.warehouse') }}: {{ row.identity.warehouseName ?? '—' }}</span>
              <template v-if="row.mode === 'current'">
                <span>{{ t('fba.column.region') }}: {{ row.identity.region ?? '—' }}</span>
                <TagBadge v-if="row.identity.unit?.trim()" :label="row.identity.unit.trim()" tone="info" />
                <TagBadge v-else :label="t('fbw.unit.missing')" tone="warning" :title="t('fbw.unit.missingHint')" />
              </template>
              <template v-else>
                <span>{{ t('fba.column.country') }}: {{ row.identity.country ?? '—' }}</span>
                <span>{{ t('fba.column.disposition') }}: {{ row.identity.disposition ?? '—' }}</span>
              </template>
            </div>
          </div>
        </header>

        <div class="fba-slip__primary-id"><IdText :value="row.identity.sku" label="SKU" prefix="SKU" :max="24" icon-copy />
          <IdText v-if="row.mode === 'movements' && published.has('referenceId')" :value="row.referenceId" :label="t('fba.column.referenceId')" :prefix="t('fba.column.referenceId')" icon-copy />
        </div>
        <section v-for="(group, index) in quantityGroups" :key="group.key" class="fba-slip__section" :class="{ 'fba-slip__section--lead': index === 0 }">
          <h3>{{ t(group.labelKey) }}</h3>
          <dl class="fba-slip__measures">
            <div v-for="field in group.fields" :key="field.key"><dt>{{ t(field.labelKey) }}</dt><dd><QuantityCell :value="columnValue(row, field)" /></dd></div>
          </dl>
          <p v-if="row.mode === 'current' && group.key === 'stock'">{{ t('fbw.insp.stockNote') }}</p>
          <p v-if="row.mode === 'current' && group.key === 'erp'">{{ t('fbw.insp.erpNote') }}</p>
          <p v-if="group.key === 'aging'">{{ t('fba.aging.note') }}</p>
          <p v-if="group.key === 'stockDetail'">{{ t('fba.stockDetail.note') }}</p>
        </section>
        <section v-if="row.mode === 'current'" class="fba-slip__section">
          <h3>{{ t('fbw.grp.shipment') }}</h3>
          <p v-if="!canInspectShipment">{{ t('fbw.stage.unsupportedHint') }}</p>
          <p v-else-if="reconLoading && !reconciliation">{{ t('fbw.sum.reconLoading') }}</p>
          <p v-else-if="reconError && !reconciliation">{{ t('fbw.sum.reconError', { error: reconError }) }}</p>
          <p v-else-if="!row.identity.unit?.trim()">{{ t('fbw.unit.missingHint') }}</p>
          <p v-else-if="!reconciliation || reconciliation.evidenceRows === 0">{{ t('fbw.stage.noEvidenceHint') }}</p>
          <dl v-else class="fba-slip__measures">
            <div><dt>{{ t('fbw.sum.activeUnrecLabel') }}</dt><dd><QuantityCell :value="reconciliation.observedQuantity" /></dd></div>
            <div><dt>{{ t('fbw.col.pendingShipment') }}</dt><dd><QuantityCell :value="reconciliation.pendingShipment" /></dd></div>
            <div><dt>{{ t('fbw.col.shippedNotArrived') }}</dt><dd><QuantityCell :value="reconciliation.shippedNotArrived" /></dd></div>
            <div><dt>{{ t('fbw.col.arrivedNotReceived') }}</dt><dd><QuantityCell :value="reconciliation.arrivedNotReceived" /></dd></div>
            <div><dt>{{ t('fbw.col.unknownStage') }}</dt><dd><QuantityCell :value="reconciliation.unknownStage" /></dd></div>
            <div><dt>{{ t('fbw.stage.over') }}</dt><dd><QuantityCell :value="reconciliation.overReceived" /></dd></div>
            <div><dt>{{ t('fbw.stage.shortage') }}</dt><dd><QuantityCell :value="reconciliation.closedShortage" /></dd></div>
            <div><dt>{{ t('fbw.stage.closedOver') }}</dt><dd><QuantityCell :value="reconciliation.closedOverReceived" /></dd></div>
          </dl>
          <p>{{ t('fbw.sum.transitFormula') }}</p>
        </section>
        <section v-if="row.mode === 'movements' && eventContext.length" class="fba-slip__section">
          <h3>{{ t('fba.group.context') }}</h3>
          <dl class="fba-slip__facts">
            <div v-for="field in eventContext" :key="field.key"><dt>{{ t(field.labelKey) }}</dt><dd>
              <IdText v-if="field.kind === 'id'" :value="columnValue(row, field)" :label="t(field.labelKey)" :max="32" icon-copy />
              <template v-else>{{ columnValue(row, field) ?? '—' }}</template>
            </dd></div>
          </dl>
        </section>

        <details class="fba-slip__fold" open>
          <summary>{{ t('fba.inspector.identifiers') }}</summary>
          <dl class="fba-slip__facts">
            <div><dt>{{ t('fba.column.warehouseId') }}</dt><dd><IdText :value="row.identity.warehouseId" :label="t('fba.column.warehouseId')" :max="24" icon-copy /></dd></div>
            <div v-for="key in idKeys" :key="key"><dt>{{ t(`listing.${key}`) }}</dt><dd><IdText :value="row.identity[key]" :label="t(`listing.${key}`)" icon-copy /></dd></div>
            <template v-if="row.mode === 'current'">
              <div><dt>{{ t('fba.column.productId') }}</dt><dd><IdText :value="row.identity.productId" :label="t('fba.column.productId')" :max="24" icon-copy /></dd></div>
              <div><dt>{{ t('fba.column.unit') }}</dt><dd>{{ row.identity.unit ?? '—' }}</dd></div>
            </template>
            <div v-else><dt>{{ t('fba.column.sourceMsku') }}</dt><dd><IdText :value="row.identity.sourceMsku" :label="t('fba.column.sourceMsku')" icon-copy /></dd></div>
          </dl>
        </details>
        <details v-if="row.mode === 'current' && (published.has('category') || published.has('owner') || published.has('productState'))" class="fba-slip__fold">
          <summary>{{ t('fba.group.classification') }}</summary>
          <dl class="fba-slip__facts">
            <div v-if="published.has('category')"><dt>{{ t('fba.column.category') }}</dt><dd>
              <span v-if="row.identity.categoryName" :title="row.identity.categoryName" :aria-label="row.identity.categoryName">{{ categoryDisplayName(row.identity.categoryName) }}</span><ValueText v-else state="null" />
              <IdText :value="row.identity.categoryCode" :label="t('fba.column.category')" icon-copy />
              <TagBadge v-if="row.identity.categoryMatched === false" :label="t('fba.category.unclassified')" tone="warning" :title="t('fba.category.unclassifiedHint')" />
            </dd></div>
            <div v-if="published.has('owner')"><dt>{{ t('fba.column.productManager') }}</dt><dd>{{ row.identity.ownerName ?? '—' }}
              <IdText :value="row.identity.ownerId" :label="t('fba.column.productManagerId')" icon-copy /></dd></div>
            <div v-if="published.has('productState')"><dt>{{ t('fba.column.productState') }}</dt><dd>{{ row.identity.productState ?? '—' }}</dd></div>
          </dl>
        </details>
        <details class="fba-slip__fold">
          <summary>{{ t('fba.inspector.times') }}</summary>
          <dl class="fba-slip__facts">
            <div v-if="row.mode === 'current'"><dt>{{ t('fba.snapshot.published') }}</dt><dd>{{ time(row.snapshotPublishedAt) ?? '—' }}</dd></div>
            <div><dt>{{ t('fba.column.sourceCreatedAt') }}</dt><dd>{{ time(row.sourceCreatedAt) ?? '—' }}</dd></div>
            <div><dt>{{ t('fba.column.sourceUpdatedAt') }}</dt><dd>{{ time(row.sourceUpdatedAt) ?? '—' }}</dd></div>
          </dl>
        </details>
      </article>
    </DataState>
    <template v-if="canShowActions" #footer>
      <section class="fba-slip__drill" :aria-label="t('fba.inspector.drill')">
        <p v-if="drillMissing">{{ t('fba.drill.disabled') }}</p>
        <el-button v-if="row?.mode === 'current' && canInspectShipment" size="small" :disabled="actionsDisabled" @click="emit('openShipment', row)">{{ t('fbw.insp.openShipments') }}</el-button>
        <el-button v-if="mode !== 'daily'" size="small" :disabled="drillBlocked" @click="drill('daily')">{{ t('fba.drill.daily') }}</el-button>
        <el-button v-if="mode !== 'movements'" size="small" :disabled="drillBlocked" @click="drill('movements')">{{ t('fba.drill.movements') }}</el-button>
      </section>
    </template>
  </InspectorDrawer>
</template>

<style scoped>
.fba-slip {
  display: grid;
  gap: 8px;
  min-width: 0;
  color: var(--yfn-text-primary);
  font-variant-numeric: tabular-nums;
}

.fba-slip__mast {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 9px 11px;
  background: var(--yfn-surface-head);
  border: 1px solid var(--yfn-border);
  border-left: 3px solid var(--yfn-brand-600);
  border-radius: var(--yfn-radius-md);
}

.fba-slip__mast > div {
  min-width: 0;
}

.fba-slip__mast img,
.fba-slip__no-image {
  width: 40px;
  height: 40px;
  flex: none;
  object-fit: contain;
  background: var(--yfn-surface-panel);
  border: 1px solid var(--yfn-border);
  border-radius: var(--yfn-radius-sm);
}

.fba-slip__no-image {
  display: grid;
  place-content: center;
  font-size: 10px;
  color: var(--yfn-text-muted);
  text-align: center;
}

.fba-slip h2,
.fba-slip h3,
.fba-slip p {
  margin: 0;
  overflow-wrap: anywhere;
}

.fba-slip h2 {
  font-size: var(--yfn-fs-lg);
  font-weight: var(--yfn-fw-bold);
  line-height: 1.35;
  color: var(--yfn-text-primary);
}

.fba-slip h3,
.fba-slip summary {
  font-size: var(--yfn-fs-sm);
  font-weight: var(--yfn-fw-bold);
  color: var(--yfn-text-primary);
}

.fba-slip p,
.fba-slip__where {
  font-size: var(--yfn-fs-xs);
  color: var(--yfn-text-secondary);
}

.fba-slip__where,
.fba-slip__primary-id,
.fba-slip__drill {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 4px 8px;
}

.fba-slip__primary-id {
  padding: 5px 9px;
  border: 1px solid var(--yfn-border-subtle);
  border-radius: var(--yfn-radius-sm);
  background: var(--yfn-surface-subtle);
  font-size: var(--yfn-fs-sm);
}

.fba-slip__section,
.fba-slip__fold {
  min-width: 0;
  border: 1px solid var(--yfn-border);
  border-radius: var(--yfn-radius-md);
  background: var(--yfn-surface-panel);
  overflow: hidden;
}

.fba-slip__section h3,
.fba-slip__fold summary {
  padding: 6px 10px;
  background: var(--yfn-surface-head);
  border-bottom: 1px solid var(--yfn-border-subtle);
}

.fba-slip__fold:not([open]) summary {
  border-bottom: 0;
}

.fba-slip__section--lead {
  border-color: var(--yfn-brand-200);
}

.fba-slip__section--lead h3 {
  background: var(--yfn-brand-50);
  border-bottom-color: var(--yfn-brand-200);
  color: var(--yfn-brand-700);
}

.fba-slip__section p {
  padding: 5px 10px;
  border-top: 1px solid var(--yfn-border-subtle);
  background: var(--yfn-surface-subtle);
}

.fba-slip__fold summary {
  cursor: pointer;
}

.fba-slip__fold summary:focus-visible {
  outline: 2px solid var(--yfn-brand-600);
  outline-offset: -2px;
}

.fba-slip__measures,
.fba-slip__facts {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(124px, 100%), 1fr));
  gap: 6px 10px;
  margin: 0;
  padding: 8px 10px;
}

.fba-slip dt {
  color: var(--yfn-text-muted);
  font-size: var(--yfn-fs-xs);
}

.fba-slip dd {
  margin: 1px 0 0;
  overflow-wrap: anywhere;
}

.fba-slip__measures dd {
  font-family: var(--yfn-font-table-mono);
  font-size: var(--yfn-fs-lg);
  font-weight: var(--yfn-fw-bold);
  color: var(--yfn-text-primary);
}

.fba-slip__section--lead dd {
  color: var(--yfn-brand-600);
}

.fba-slip__facts dd {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 3px 5px;
  font-size: var(--yfn-fs-sm);
}

.fba-slip__drill {
  justify-content: flex-end;
  text-align: left;
}

.fba-slip__drill p {
  flex-basis: 100%;
  margin: 0 0 4px;
  color: var(--yfn-text-muted);
  font-size: var(--yfn-fs-xs);
}

.fba-slip__drill .el-button {
  margin: 0;
  max-width: 100%;
  white-space: normal;
}
</style>

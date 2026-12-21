<script setup lang="ts">
import { computed } from 'vue'
import IdText from '../../components/value/IdText.vue'
import TagBadge from '../../components/value/TagBadge.vue'
import ValueText from '../../components/value/ValueText.vue'
import { t } from '../../i18n'
import type { ReconciliationRow } from '../../api/inventoryReconciliation'
import type { DomesticRow } from '../../types/domesticInventory'
import { formatTimestamp } from '../../utils/format'
import { categoryDisplayName } from '../../utils/categoryLabel'
import { DOMESTIC_COLUMNS, isDomesticObservedColumn, type DomesticObservedKey } from './domesticColumns'
import { isWarehouseReconSameStockScope } from './domesticSkuRows'
import { columnValue } from './fbaColumns'
import DomesticQuantity from './DomesticQuantity.vue'

const props = defineProps<{ row: DomesticRow; published: ReadonlySet<string>; reconciliation?: ReconciliationRow }>()
const id = computed(() => props.row.identity)
const sameScope = computed(() => isWarehouseReconSameStockScope(props.row, props.reconciliation))
const observedFields = computed(() => DOMESTIC_COLUMNS.filter(c => isDomesticObservedColumn(c)))
const identifiers = [
  ['sourceAccount', 'fba.column.sourceAccount'], ['warehouseId', 'fba.column.warehouseId'], ['sku', 'listing.sku'],
  ['msku', 'listing.msku'], ['asin', 'listing.asin'], ['fnsku', 'listing.fnsku'], ['productId', 'fba.column.productId'],
] as const
const times = [['sourceCreatedAt', 'fba.column.sourceCreatedAt'], ['sourceUpdatedAt', 'fba.column.sourceUpdatedAt']] as const
// Ignore the table chooser, but never surface a balance absent from the published schema.
const sections = computed(() => {
  const balances = DOMESTIC_COLUMNS.filter(c => c.kind === 'quantity' && !isDomesticObservedColumn(c) && props.published.has(c.key))
  return [
    { label: 'domestic.ws.purchasing', fields: balances.filter(c => c.key === 'plQuantity' || c.key === 'poQuantity' || c.key === 'purchaseQuantity') },
    { label: 'domestic.ws.stock', fields: balances.filter(c => !['plQuantity', 'poQuantity', 'purchaseQuantity', 'erpInboundWorking', 'erpInboundWaitShipped'].includes(c.key)) },
    { label: 'domestic.ws.erp', fields: balances.filter(c => c.key === 'erpInboundWorking' || c.key === 'erpInboundWaitShipped') },
  ] as const
})
function observedVal(key: string): string | null {
  if (!props.reconciliation) return null
  if ((key === 'positiveGap' || key === 'excess') && !sameScope.value) return null
  return props.reconciliation[key as DomesticObservedKey]
}
</script>

<template>
  <article class="dw-evidence">
    <header class="dw-evidence__product">
      <template v-if="published.has('image')">
        <img v-if="id.imageUrl" class="dw-thumb" :src="id.imageUrl" alt="" loading="lazy" referrerpolicy="no-referrer" />
        <span v-else class="dw-noimg" :title="t('listing.noImage')" />
      </template>
      <div class="dw-stack">
        <strong>{{ (published.has('productName') ? id.productName : null) ?? id.sku ?? t('fba.inspector.noName') }}</strong>
        <small v-if="published.has('brand')">{{ id.brandName ?? t('listing.brandMissing') }}</small>
      </div>
    </header>
    <section>
      <h4>{{ t('domestic.ws.identity') }}</h4>
      <dl class="dw-facts">
        <div v-if="published.has('warehouse')"><dt>{{ t('fba.column.warehouse') }}</dt><dd><ValueText :state="id.warehouseName === null ? 'null' : 'present'" :text="id.warehouseName" /></dd></div>
        <div v-for="[key, label] in identifiers" :key="key"><dt>{{ t(label) }}</dt><dd><IdText icon-copy :label="t(label)" :value="id[key]" :max="30" /></dd></div>
        <div v-if="published.has('owner')"><dt>{{ t('domestic.column.owner') }}</dt><dd class="dw-stack"><ValueText :state="id.ownerName === null ? 'null' : 'present'" :text="id.ownerName" /><IdText icon-copy :label="t('fba.column.productManagerId')" :value="id.ownerId" /></dd></div>
        <div v-if="published.has('unit')"><dt>{{ t('domestic.column.unit') }}</dt><dd><ValueText :state="id.unit === null ? 'null' : 'present'" :text="id.unit" /></dd></div>
      </dl>
    </section>
    <section v-for="s in sections.filter(s => s.fields.length)" :key="s.label">
      <h4>{{ t(s.label) }}</h4>
      <dl class="dw-facts dw-facts--balances">
        <div v-for="col in s.fields" :key="col.key"><dt>{{ t(col.labelKey) }}</dt><dd><DomesticQuantity :value="columnValue(row, col)" /></dd></div>
      </dl>
      <p v-if="s.label === 'domestic.ws.purchasing'">{{ t('domestic.ws.noOrder') }}</p>
    </section>
    <section v-if="reconciliation">
      <h4>{{ t('domestic.ws.groupObserved') }}</h4>
      <dl class="dw-facts dw-facts--balances">
        <div v-for="col in observedFields" :key="col.key">
          <dt>{{ t(col.labelKey) }}</dt>
          <dd>
            <span v-if="!id.unit || reconciliation.unit === null" class="dw-tag dw-tag--unknown">{{ t('domestic.ws.unitBlocked') }}</span>
            <span v-else-if="(col.key === 'positiveGap' || col.key === 'excess') && !sameScope" class="dw-tag dw-tag--warn">{{ t('domestic.ws.sharedKeyNote') }}</span>
            <DomesticQuantity v-else-if="observedVal(col.key) !== null" :value="observedVal(col.key)" />
            <span v-else class="dw-tag dw-tag--unknown">{{ t('domestic.ws.unknownVerify') }}</span>
          </dd>
        </div>
      </dl>
    </section>
    <section v-if="published.has('category') || published.has('productState')">
      <h4>{{ t('fba.group.classification') }}</h4>
      <dl class="dw-facts">
        <div v-if="published.has('category')"><dt>{{ t('fba.column.category') }}</dt><dd class="dw-stack">
          <span v-if="id.categoryName !== null" :title="id.categoryName" :aria-label="id.categoryName">{{ categoryDisplayName(id.categoryName) }}</span>
          <ValueText v-else state="null" />
          <IdText :value="id.categoryCode" :label="t('fba.column.category')" icon-copy />
          <TagBadge v-if="id.categoryMatched === false" tone="warning" :label="t('fba.category.unclassified')" :title="t('fba.category.unclassifiedHint')" />
        </dd></div>
        <div v-if="published.has('productState')"><dt>{{ t('fba.column.productState') }}</dt><dd><ValueText :state="id.productState === null ? 'null' : 'present'" :text="id.productState" /></dd></div>
      </dl>
    </section>
    <section>
      <h4>{{ t('domestic.ws.publication') }}</h4>
      <dl class="dw-facts">
        <div><dt>{{ t('fba.snapshot.published') }}</dt><dd><ValueText :state="row.snapshotPublishedAt === null ? 'null' : 'present'" :text="formatTimestamp(row.snapshotPublishedAt)" /></dd></div>
        <div><dt>{{ t('domestic.ws.batch') }}</dt><dd><IdText :value="row.batchId" :label="t('domestic.ws.batch')" icon-copy /></dd></div>
      </dl>
    </section>
    <section v-if="times.some(([key]) => published.has(key))">
      <h4>{{ t('domestic.ws.sourceTimes') }}</h4>
      <dl class="dw-facts">
        <template v-for="[key, label] in times" :key="key"><div v-if="published.has(key)"><dt>{{ t(label) }}</dt><dd><ValueText :state="row[key] === null ? 'null' : 'present'" :text="formatTimestamp(row[key])" /></dd></div></template>
      </dl>
    </section>
    <p class="dw-evidence__foot">{{ t('domestic.note.position') }}</p>
  </article>
</template>

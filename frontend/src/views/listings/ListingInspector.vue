<script setup lang="ts">
// Listing inspector (DESIGN_APPROVAL 4.5). Details tab sections in approved order; Group tab on demand.
// Read-only: no create/edit controls exist (AC-LST-12).
import { computed, ref, watch } from 'vue'
import { fetchListing, fetchListingGroup } from '../../api/listings'
import InspectorDrawer from '../../components/inspector/InspectorDrawer.vue'
import DataState from '../../components/state/DataState.vue'
import IdText from '../../components/value/IdText.vue'
import ConversionNote from '../../components/value/ConversionNote.vue'
import TagBadge from '../../components/value/TagBadge.vue'
import ValueText from '../../components/value/ValueText.vue'
import { useRequest } from '../../composables/useRequest'
import { t, type MessageKey } from '../../i18n'
import type { DisplayCurrency } from '../../types/currency'
import type { Listing } from '../../types/listings'
import { categoryDisplayName } from '../../utils/categoryLabel'
import { formatDecimal } from '../../utils/format'
import { listingFulfillmentLabel, listingRelationSourceLabel, listingStatusLabel } from './listingLabels'

const props = defineProps<{ listingId: string | null; fromRow: Listing | null; displayCurrency: DisplayCurrency }>()
const emit = defineEmits<{ close: [] }>()

const detail = useRequest(fetchListing)
const group = useRequest(fetchListingGroup)
const tab = ref<'details' | 'group'>('details')

// Reload rules: a new listing id resets the detail, the group tab and the held detail. A listing that is not on
// the current page of the table (deep link, or the page changed while the inspector is open) is loaded by id.
watch(
  () => [props.listingId, props.fromRow === null, props.displayCurrency] as const,
  ([id, rowMissing, currency], previous) => {
    if (id !== previous?.[0] || currency !== previous?.[2]) {
      // A different listing or currency: held detail / group would show amounts in the other presentation.
      if (id !== previous?.[0]) tab.value = 'details'
      group.reset()
      detail.reset()
    }
    const last = detail.lastParams.value
    if (id && rowMissing && (last?.listingId !== id || last?.displayCurrency !== currency)) {
      void detail.run({ listingId: id, displayCurrency: currency })
    }
  },
  { immediate: true },
)

watch(tab, (value) => {
  if (value === 'group' && props.listingId && group.data.value === null && group.phase.value !== 'loading') {
    void group.run({ listingId: props.listingId, displayCurrency: props.displayCurrency })
  }
})

// The loaded detail is only used for the listing that is open (never a previously opened one).
const listing = computed<Listing | null>(() => {
  if (props.fromRow) return props.fromRow
  const loaded = detail.data.value?.item ?? null
  return loaded !== null && loaded.listingId === props.listingId ? loaded : null
})
const open = computed(() => props.listingId !== null)

type Field = { labelKey: MessageKey; value: string | null; title?: string | null; kind?: 'id' | 'num' }

const identifiers = computed<Field[]>(() => {
  const l = listing.value
  if (!l) return []
  return [
    { labelKey: 'listing.listingId', value: l.listingId, kind: 'id' },
    { labelKey: 'listing.asin', value: l.asin, kind: 'id' },
    { labelKey: 'listing.parentAsin', value: l.parentAsin, kind: 'id' },
    { labelKey: 'listing.sku', value: l.sku, kind: 'id' },
    { labelKey: 'listing.msku', value: l.msku, kind: 'id' },
    { labelKey: 'listing.fnsku', value: l.fnsku, kind: 'id' },
    { labelKey: 'shop.shopId', value: l.shopId, kind: 'id' },
    { labelKey: 'shop.siteId', value: l.siteId, kind: 'id' },
  ]
})

const attributes = computed<Field[]>(() => {
  const l = listing.value
  if (!l) return []
  return [
    { labelKey: 'listing.title', value: l.title },
    { labelKey: 'listing.brand', value: l.brand },
    { labelKey: 'listing.category', value: l.category ? categoryDisplayName(l.category) : null, title: l.category },
    { labelKey: 'listing.owner', value: l.owner },
    { labelKey: 'listing.productOwner', value: l.productOwner },
    { labelKey: 'listing.status', value: listingStatusLabel(l.status) },
    { labelKey: 'listing.fulfillment', value: listingFulfillmentLabel(l.fulfillment) },
  ]
})

function dec(value: string | null): string | null {
  return value === null ? null : formatDecimal(value, 'decimal')
}

function withUnit(value: string | null, unit: string | null): string | null {
  if (value === null) return null
  return unit ? `${formatDecimal(value, 'decimal')} ${unit}` : `${formatDecimal(value, 'decimal')} (${t('listing.unitUnknown')})`
}

const commerce = computed<Field[]>(() => {
  const l = listing.value
  if (!l) return []
  return [
    { labelKey: 'campaign.currency', value: l.currency },
    { labelKey: 'listing.price', value: l.price === null ? null : formatDecimal(l.price, 'currency'), kind: 'num' },
    { labelKey: 'listing.fees', value: l.fees === null ? null : formatDecimal(l.fees, 'currency'), kind: 'num' },
  ]
})

const dimensions = computed<Field[]>(() => {
  const l = listing.value
  if (!l) return []
  return [
    { labelKey: 'listing.length', value: withUnit(l.length, l.dimensionUnit), kind: 'num' },
    { labelKey: 'listing.width', value: withUnit(l.width, l.dimensionUnit), kind: 'num' },
    { labelKey: 'listing.height', value: withUnit(l.height, l.dimensionUnit), kind: 'num' },
    { labelKey: 'listing.weight', value: withUnit(l.weight, l.weightUnit), kind: 'num' },
  ]
})

const velocity = computed<Field[]>(() => {
  const l = listing.value
  if (!l) return []
  return [
    { labelKey: 'listing.avgUnits7', value: dec(l.avgUnits7), kind: 'num' },
    { labelKey: 'listing.avgUnits15', value: dec(l.avgUnits15), kind: 'num' },
    { labelKey: 'listing.avgUnits30', value: dec(l.avgUnits30), kind: 'num' },
  ]
})

const reviews = computed<Field[]>(() => {
  const l = listing.value
  if (!l) return []
  return [
    { labelKey: 'listing.rating', value: dec(l.rating), kind: 'num' },
    { labelKey: 'listing.reviewCount', value: l.reviewCount === null ? null : String(l.reviewCount), kind: 'num' },
  ]
})

const sections = computed(() => [
  { key: 'attributes', titleKey: 'listing.section.attributes' as MessageKey, fields: attributes.value },
  { key: 'commerce', titleKey: 'listing.section.priceFees' as MessageKey, fields: commerce.value },
  { key: 'dimensions', titleKey: 'listing.section.dimensions' as MessageKey, fields: dimensions.value },
  { key: 'velocity', titleKey: 'listing.section.velocity' as MessageKey, fields: velocity.value },
  { key: 'reviews', titleKey: 'listing.section.reviews' as MessageKey, fields: reviews.value },
])

function onModel(value: boolean): void {
  if (!value) emit('close')
}
</script>

<template>
  <InspectorDrawer :model-value="open" :title="listing?.title ?? t('listing.inspectorTitle')" @update:model-value="onModel">
    <el-tabs v-model="tab">
      <el-tab-pane name="details" :label="t('listing.tab.details')">
        <DataState
          :phase="fromRow ? 'success' : detail.phase.value"
          :error="fromRow ? null : detail.error.value"
          :has-data="listing !== null"
          :is-empty="listing === null"
          :meta="fromRow ? null : detail.data.value"
          @retry="detail.retry"
        >
          <div v-if="listing" class="li">
            <div class="li__hero">
              <img v-if="listing.imageUrl" :src="listing.imageUrl" :alt="listing.title ?? ''" class="li__img" loading="lazy" referrerpolicy="no-referrer" />
              <div v-else class="li__noimg">{{ t('listing.noImage') }}</div>
              <div class="li__hero-body">
                <div class="li__hero-title">{{ listing.title ?? t('listing.inspectorTitle') }}</div>
                <div class="li__hero-tags">
                  <TagBadge v-if="listing.status" :label="listingStatusLabel(listing.status) ?? listing.status" />
                  <span v-if="listing.fulfillment" class="li__pill">{{ listingFulfillmentLabel(listing.fulfillment) }}</span>
                  <span v-if="listing.brand" class="li__pill">{{ listing.brand }}</span>
                </div>
                <div class="li__stock-strip">
                  <span class="li__stock-label">{{ t('listing.section.stock') }}</span>
                  <span v-if="listing.stock !== null" class="yfn-num li__stock-num">{{ listing.stock }}</span>
                  <ValueText v-else state="null" />
                  <TagBadge :label="listing.stockSnapshotDate ? t('listing.snapshotOn', { date: listing.stockSnapshotDate }) : t('listing.snapshotUnknown')" tone="info" />
                </div>
                <p class="yfn-muted li__note">{{ t('listing.stockSnapshotNote') }}</p>
              </div>
            </div>

            <section class="li__card">
              <header class="li__card-head">
                <h3 class="yfn-section-title li__card-title">{{ t('listing.section.identifiers') }}</h3>
              </header>
              <dl class="li__grid">
                <div v-for="field in identifiers" :key="field.labelKey" class="li__cell">
                  <dt>{{ t(field.labelKey) }}</dt>
                  <dd><IdText :value="field.value" :label="t(field.labelKey)" :max="32" /></dd>
                </div>
              </dl>
            </section>

            <section v-for="section in sections" :key="section.key" class="li__card">
              <header class="li__card-head">
                <h3 class="yfn-section-title li__card-title">{{ t(section.titleKey) }}</h3>
              </header>
              <dl class="li__grid">
                <div v-for="field in section.fields" :key="field.labelKey" class="li__cell">
                  <dt>{{ t(field.labelKey) }}</dt>
                  <dd>
                    <span
                      v-if="field.value !== null"
                      :class="{ 'yfn-num': field.kind === 'num' }"
                      :title="field.title ?? undefined"
                      :aria-label="field.title ?? undefined"
                    >{{ field.value }}</span>
                    <ValueText v-else state="null" />
                  </dd>
                </div>
              </dl>
            </section>
          </div>
        </DataState>
      </el-tab-pane>

      <el-tab-pane name="group" :label="t('listing.tab.group')">
        <DataState
          :phase="group.phase.value"
          :error="group.error.value"
          :has-data="group.data.value !== null"
          :is-empty="group.data.value?.item === null"
          :meta="group.data.value"
          :empty-title="t('listing.group.none')"
          @retry="group.retry"
        >
          <div v-if="group.data.value?.item" class="li">
            <section class="li__card">
              <header class="li__card-head">
                <h3 class="yfn-section-title li__card-title">{{ t('listing.tab.group') }}</h3>
              </header>
              <dl class="li__grid">
                <div class="li__cell">
                  <dt>{{ t('listing.group.id') }}</dt>
                  <dd><IdText :value="group.data.value.item.groupId" :label="t('listing.group.id')" :max="32" /></dd>
                </div>
                <div class="li__cell">
                  <dt>{{ t('listing.group.snapshotDate') }}</dt>
                  <dd>
                    <span v-if="group.data.value.item.snapshotDate" class="yfn-num">{{ group.data.value.item.snapshotDate }}</span>
                    <ValueText v-else state="null" />
                  </dd>
                </div>
                <div class="li__cell">
                  <dt>{{ t('listing.parentAsin') }}</dt>
                  <dd><IdText :value="group.data.value.item.parentAsin" :label="t('listing.parentAsin')" /></dd>
                </div>
                <div class="li__cell">
                  <dt>{{ t('listing.group.relationSource') }}</dt>
                  <dd>{{ listingRelationSourceLabel(group.data.value.item.relationSource) }}</dd>
                </div>
              </dl>
            </section>
            <ConversionNote :conversion="group.data.value.conversion" :requested="displayCurrency" />
            <div class="li__table-card">
              <el-table :data="group.data.value.item.members" size="small" border row-key="listingId" max-height="var(--yfn-table-max-h)">
                <el-table-column :label="t('listing.asin')" min-width="140">
                  <template #default="{ row }"><IdText :value="row.asin" :label="t('listing.asin')" icon-copy /></template>
                </el-table-column>
                <el-table-column :label="t('listing.sku')" min-width="140">
                  <template #default="{ row }"><IdText :value="row.sku" :label="t('listing.sku')" icon-copy /></template>
                </el-table-column>
                <el-table-column :label="t('listing.title')" min-width="200">
                  <template #default="{ row }">
                    <span v-if="row.title">{{ row.title }}</span>
                    <ValueText v-else state="null" />
                  </template>
                </el-table-column>
                <el-table-column :label="t('listing.status')" width="108">
                  <template #default="{ row }">
                    <TagBadge v-if="row.status" :label="listingStatusLabel(row.status) ?? row.status" />
                    <ValueText v-else state="null" />
                  </template>
                </el-table-column>
              </el-table>
            </div>
          </div>
        </DataState>
      </el-tab-pane>
    </el-tabs>
  </InspectorDrawer>
</template>

<style scoped>
.li {
  display: flex;
  flex-direction: column;
  gap: var(--yfn-space-3);
}

.li__hero {
  display: grid;
  grid-template-columns: 76px minmax(0, 1fr);
  gap: var(--yfn-space-3);
  padding: var(--yfn-panel-pad);
  border: 1px solid var(--yfn-border);
  border-radius: var(--yfn-radius-panel);
  background: var(--yfn-surface-subtle);
}

.li__img,
.li__noimg {
  width: 76px;
  height: 76px;
  border: 1px solid var(--yfn-border);
  border-radius: var(--yfn-radius-md);
  object-fit: contain;
  background: var(--yfn-surface-panel);
}

.li__noimg {
  display: flex;
  align-items: center;
  justify-content: center;
  background: var(--yfn-surface-sunken);
  color: var(--yfn-text-muted);
  font-size: var(--yfn-fs-xs);
  text-align: center;
  padding: 4px;
}

.li__hero-body {
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-width: 0;
}

.li__hero-title {
  font-size: var(--yfn-fs-base);
  font-weight: var(--yfn-fw-bold);
  color: var(--yfn-text-primary);
  line-height: 1.35;
  overflow-wrap: anywhere;
}

.li__hero-tags {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 5px;
}

.li__pill {
  display: inline-flex;
  align-items: center;
  padding: 1px 6px;
  border: 1px solid var(--yfn-border);
  border-radius: var(--yfn-radius-sm);
  background: var(--yfn-surface-panel);
  font-size: var(--yfn-fs-xs);
  font-weight: var(--yfn-fw-semibold);
  color: var(--yfn-text-secondary);
}

.li__stock-strip {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  padding-top: 2px;
}

.li__stock-label {
  font-size: var(--yfn-fs-xs);
  font-weight: var(--yfn-fw-semibold);
  color: var(--yfn-text-secondary);
}

.li__stock-num {
  font-size: var(--yfn-fs-lg);
  font-weight: var(--yfn-fw-bold);
  color: var(--yfn-text-primary);
}

.li__note {
  margin: 0;
  font-size: var(--yfn-fs-xs);
  line-height: 1.35;
}

.li__card {
  border: 1px solid var(--yfn-border);
  border-radius: var(--yfn-radius-panel);
  background: var(--yfn-surface-panel);
  overflow: hidden;
}

.li__card-head {
  padding: 6px var(--yfn-bar-px);
  background: var(--yfn-surface-head);
  border-bottom: 1px solid var(--yfn-border-subtle);
}

.li__card-title {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  margin: 0;
}

.li__card-title::before {
  content: '';
  width: 3px;
  height: 12px;
  border-radius: 2px;
  background: var(--yfn-brand-600);
  flex-shrink: 0;
}

.li__grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 1px;
  margin: 0;
  background: var(--yfn-border-subtle);
}

.li__cell {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 7px var(--yfn-bar-px);
  background: var(--yfn-surface-panel);
  min-width: 0;
}

.li__grid dt {
  font-size: var(--yfn-fs-xs);
  color: var(--yfn-text-muted);
}

.li__grid dd {
  margin: 0;
  font-size: var(--yfn-fs-base);
  font-weight: var(--yfn-fw-medium);
  color: var(--yfn-text-primary);
  overflow-wrap: anywhere;
}

.li__table-card {
  border: 1px solid var(--yfn-border);
  border-radius: var(--yfn-radius-panel);
  overflow: hidden;
}

.li__table-card :deep(.el-table) {
  border: 0;
  border-radius: 0;
}

@media (max-width: 520px) {
  .li__grid {
    grid-template-columns: minmax(0, 1fr);
  }
  .li__cell {
    border-right: 0;
  }
}
</style>

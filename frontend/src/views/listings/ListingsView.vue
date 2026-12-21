<script setup lang="ts">
// Listings (DESIGN_APPROVAL 4.5). Read-only lookup. Inspector opens via ?listing=<listingId>.
import type { LocationQuery } from 'vue-router'
import { computed, onMounted, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { fetchListingOptions, fetchListings } from '../../api/listings'
import CurrencySelect from '../../components/form/CurrencySelect.vue'
import OptionSelect from '../../components/form/OptionSelect.vue'
import QueryField from '../../components/form/QueryField.vue'
import AppliedScope from '../../components/layout/AppliedScope.vue'
import PageFrame from '../../components/layout/PageFrame.vue'
import ProvenanceBar from '../../components/layout/ProvenanceBar.vue'
import QueryBar from '../../components/layout/QueryBar.vue'
import type { ScopeChip } from '../../components/layout/scope'
import DataState from '../../components/state/DataState.vue'
import TablePager from '../../components/table/TablePager.vue'
import { vTableViewport } from '../../components/table/tableViewport'
import IdText from '../../components/value/IdText.vue'
import ConversionNote from '../../components/value/ConversionNote.vue'
import TagBadge from '../../components/value/TagBadge.vue'
import ValueText from '../../components/value/ValueText.vue'
import { useBreakpoint } from '../../composables/useBreakpoint'
import { useQueryState, type QueryCodec } from '../../composables/useQueryState'
import { useRequest } from '../../composables/useRequest'
import { t } from '../../i18n'
import { DEFAULT_PAGE_SIZE, PAGE_SIZES, type OptionSet } from '../../types/common'
import { DEFAULT_DISPLAY_CURRENCY, DISPLAY_CURRENCIES, type DisplayCurrency } from '../../types/currency'
import type { Listing, ListingQuery } from '../../types/listings'
import { formatDecimal } from '../../utils/format'
import { readEnum, readInt, readString, writeInt, writeString } from '../../utils/queryCodec'
import { isResultStale, sameQuery } from '../../utils/stale'
import ListingInspector from './ListingInspector.vue'
import { listingFulfillmentLabel, listingStatusLabel } from './listingLabels'

function defaults(): ListingQuery {
  return { displayCurrency: DEFAULT_DISPLAY_CURRENCY, text: '', asin: '', sku: '', owner: '', status: '', siteId: '', page: 1, pageSize: DEFAULT_PAGE_SIZE }
}

const codec: QueryCodec<ListingQuery> = {
  keys: ['q', 'asin', 'sku', 'owner', 'status', 'site', 'cur', 'page', 'size'],
  defaults,
  decode: (q: LocationQuery) => ({
    text: readString(q, 'q'),
    asin: readString(q, 'asin'),
    sku: readString(q, 'sku'),
    owner: readString(q, 'owner'),
    status: readString(q, 'status'),
    siteId: readString(q, 'site'),
    displayCurrency: readEnum<DisplayCurrency>(q, 'cur', DISPLAY_CURRENCIES, DEFAULT_DISPLAY_CURRENCY),
    page: readInt(q, 'page', 1),
    pageSize: readInt(q, 'size', DEFAULT_PAGE_SIZE, 1, PAGE_SIZES),
  }),
  encode: (v) => ({
    q: writeString(v.text),
    asin: writeString(v.asin),
    sku: writeString(v.sku),
    owner: writeString(v.owner),
    status: writeString(v.status),
    site: writeString(v.siteId),
    cur: writeString(v.displayCurrency, DEFAULT_DISPLAY_CURRENCY),
    page: writeInt(v.page, 1),
    size: writeInt(v.pageSize, DEFAULT_PAGE_SIZE),
  }),
  validate: () => [],
  onApply: (v) => ({ ...v, page: 1 }),
}

const route = useRoute()
const router = useRouter()
const bp = useBreakpoint()
const qs = useQueryState(codec)
const options = useRequest(fetchListingOptions)
/** Server status options keep their raw values; only the displayed labels are mapped. */
const statusOptions = computed<OptionSet | undefined>(() => {
  const set = options.data.value?.statuses
  if (set === undefined || set.state !== 'available') return set
  return { ...set, options: set.options.map((option) => ({ ...option, label: listingStatusLabel(option.id) ?? option.label })) }
})
const listings = useRequest(fetchListings)
const applied = computed(() => qs.applied.value)
const fixed = computed(() => bp.atLeast('sm'))

onMounted(() => {
  void options.run(null)
})

watch(
  [() => JSON.stringify(applied.value), qs.revision],
  () => {
    void listings.run(applied.value)
  },
  { immediate: true },
)

const inspectedId = computed(() => readString(route.query, 'listing') || null)
const inspectedRow = computed(() => listings.data.value?.rows.find((row) => row.listingId === inspectedId.value) ?? null)

function inspect(row: Listing): void {
  void router.push({ query: { ...route.query, listing: row.listingId } })
}

function closeInspector(): void {
  const query = { ...route.query }
  delete query.listing
  void router.push({ query })
}

// Single-value option binding helpers (owner/status/site are single filters).
function singleModel(value: string): string[] {
  return value ? [value] : []
}

function reason(set: OptionSet | undefined): string | null {
  return set?.state === 'unavailable' ? (set.unavailableReason ?? t('options.unavailable')) : null
}

// Chips show the server's queryEcho (what was actually applied, e.g. an unsupported filter may be dropped)
// once a result for the applied query is held; otherwise client values, flagged provisional.
const shownEcho = computed(() => {
  const held = listings.data.value
  return held !== null && sameQuery(listings.dataParams.value, applied.value) ? held.queryEcho : null
})
const listingsStale = computed(
  () => qs.isDirty.value || isResultStale(listings.phase.value, listings.dataParams.value, applied.value),
)

const chips = computed<ScopeChip[]>(() => {
  const a = shownEcho.value ?? applied.value
  const out: ScopeChip[] = []
  if (a.text) out.push({ label: t('filter.text'), value: a.text })
  if (a.asin) out.push({ label: t('listing.asin'), value: a.asin })
  if (a.sku) out.push({ label: t('listing.sku'), value: a.sku })
  if (a.owner) out.push({ label: t('listing.owner'), value: a.owner })
  if (a.status) out.push({ label: t('listing.status'), value: a.status })
  if (a.siteId) out.push({ label: t('filter.site'), value: a.siteId })
  if (out.length === 0) out.push({ label: t('filter.text'), value: t('filter.all') })
  return out
})

function setPage(value: number): void {
  qs.patchApplied({ page: value })
}

function setPageSize(value: number): void {
  qs.patchApplied({ pageSize: value, page: 1 })
}

function rowClassName({ row }: { row: Listing }): string {
  return inspectedId.value !== null && row.listingId === inspectedId.value ? 'lt__row--selected' : ''
}
</script>

<template>
  <PageFrame dense layout="data" :title="t('listings.title')">
    <template #query>
      <QueryBar :dirty="qs.isDirty.value" :issues="qs.issues.value" :loading="listings.phase.value === 'loading'" @apply="qs.apply" @discard="qs.discard" @reset="qs.reset">
        <template #primary>
          <QueryField :label="t('filter.text')" width="lg">
            <template #default="{ id }"><el-input :id="id" v-model="qs.draft.value.text" clearable :placeholder="t('listings.textPlaceholder')" /></template>
          </QueryField>
          <QueryField :label="t('listing.asin')">
            <template #default="{ id }"><el-input :id="id" v-model="qs.draft.value.asin" clearable /></template>
          </QueryField>
          <QueryField :label="t('listing.sku')">
            <template #default="{ id }"><el-input :id="id" v-model="qs.draft.value.sku" clearable /></template>
          </QueryField>
        </template>
        <template #more>
          <QueryField :label="t('listing.owner')" :reason="reason(options.data.value?.owners)">
            <template #default="{ id }">
              <OptionSelect
                :id="id"
                :multiple="false"
                :model-value="singleModel(qs.draft.value.owner)"
                :option-set="options.data.value?.owners ?? null"
                :loading="options.phase.value === 'loading'"
                :failed="options.phase.value === 'error'"
                @update:model-value="(v) => (qs.draft.value.owner = v[0] ?? '')"
              />
            </template>
          </QueryField>
          <QueryField :label="t('listing.status')" width="sm" :reason="reason(options.data.value?.statuses)">
            <template #default="{ id }">
              <OptionSelect
                :id="id"
                :multiple="false"
                :model-value="singleModel(qs.draft.value.status)"
                :option-set="statusOptions ?? null"
                :loading="options.phase.value === 'loading'"
                :failed="options.phase.value === 'error'"
                @update:model-value="(v) => (qs.draft.value.status = v[0] ?? '')"
              />
            </template>
          </QueryField>
          <QueryField :label="t('filter.site')" width="sm" :reason="reason(options.data.value?.sites)">
            <template #default="{ id }">
              <OptionSelect
                :id="id"
                :multiple="false"
                :model-value="singleModel(qs.draft.value.siteId)"
                :option-set="options.data.value?.sites ?? null"
                :loading="options.phase.value === 'loading'"
                :failed="options.phase.value === 'error'"
                @update:model-value="(v) => (qs.draft.value.siteId = v[0] ?? '')"
              />
            </template>
          </QueryField>
          <QueryField :label="t('sales.currency')" width="sm">
            <template #default="{ id }">
              <CurrencySelect :id="id" v-model="qs.draft.value.displayCurrency" bare :capability="options.data.value?.conversion ?? null" :loading="options.phase.value === 'loading'" />
            </template>
          </QueryField>
        </template>
      </QueryBar>
    </template>

    <section v-table-viewport class="lt__ledger" :aria-label="t('listings.title')">
      <header class="lt__head">
        <div class="lt__head-main">
          <h2 class="lt__head-title">{{ t('listings.title') }}</h2>
          <AppliedScope :chips="chips" :provisional="shownEcho === null" />
        </div>
        <div class="lt__head-meta">
          <ProvenanceBar :meta="listings.data.value" :count="listings.data.value?.count ?? null" />
        </div>
      </header>
      <div v-if="listings.data.value" class="lt__conv">
        <ConversionNote :conversion="listings.data.value.conversion" :requested="applied.displayCurrency" />
      </div>

      <DataState
        :phase="listings.phase.value"
        :error="listings.error.value"
        :has-data="listings.data.value !== null"
        :is-empty="(listings.data.value?.rows.length ?? 0) === 0"
        :meta="listings.data.value"
        :stale="listingsStale"
        :empty-title="t('listings.empty')"
        @retry="listings.retry"
      >
        <el-table :data="listings.data.value?.rows ?? []" row-key="listingId" size="small" border max-height="var(--yfn-table-max-h)" :row-class-name="rowClassName">
          <el-table-column :label="t('listing.image')" width="60" :fixed="fixed ? 'left' : false">
            <template #default="{ row }">
              <img v-if="row.imageUrl" :src="row.imageUrl" alt="" class="lt__thumb" loading="lazy" referrerpolicy="no-referrer" />
              <span v-else class="lt__nothumb" :title="t('listing.noImage')" />
            </template>
          </el-table-column>
          <el-table-column :label="t('listing.titleBrand')" min-width="260" :fixed="fixed ? 'left' : false">
            <template #default="{ row }">
              <span class="yfn-cell-stack">
                <span v-if="row.title" class="lt__title" :title="row.title">{{ row.title }}</span>
                <ValueText v-else state="null" />
                <span class="lt__brand">{{ row.brand ?? t('listing.brandMissing') }}</span>
              </span>
            </template>
          </el-table-column>
          <el-table-column :label="t('listing.identifiers')" min-width="200">
            <template #default="{ row }">
              <span class="yfn-cell-stack">
                <IdText :value="row.asin" :label="t('listing.asin')" :prefix="t('listing.asin')" icon-copy />
                <IdText :value="row.parentAsin" :label="t('listing.parentAsin')" :prefix="t('listing.parentAsinShort')" icon-copy />
                <IdText :value="row.sku" :label="t('listing.sku')" :prefix="t('listing.sku')" icon-copy />
              </span>
            </template>
          </el-table-column>
          <el-table-column :label="t('shop.siteId')" width="96">
            <template #default="{ row }"><IdText :value="row.siteId" :label="t('shop.siteId')" :max="10" :copyable="false" /></template>
          </el-table-column>
          <el-table-column :label="t('listing.status')" width="108">
            <template #default="{ row }">
              <TagBadge v-if="row.status" :label="listingStatusLabel(row.status) ?? row.status" />
              <ValueText v-else state="null" />
            </template>
          </el-table-column>
          <el-table-column :label="t('listing.fulfillment')" width="104">
            <template #default="{ row }">
              <span v-if="row.fulfillment" class="lt__fulfill">{{ listingFulfillmentLabel(row.fulfillment) }}</span>
              <ValueText v-else state="null" />
            </template>
          </el-table-column>
          <el-table-column :label="t('listing.price')" width="124" align="right">
            <template #default="{ row }">
              <span v-if="row.price !== null" class="yfn-num lt__price">{{ formatDecimal(row.price, 'currency') }} <span class="lt__cur">{{ row.currency ?? '' }}</span></span>
              <ValueText v-else state="null" />
            </template>
          </el-table-column>
          <el-table-column :label="t('listing.stock')" width="132" align="right">
            <template #default="{ row }">
              <span class="yfn-cell-stack lt__right">
                <span v-if="row.stock !== null" class="yfn-num lt__stock-val">{{ row.stock }}</span>
                <ValueText v-else state="null" />
                <span class="lt__snap">{{ row.stockSnapshotDate ? t('listing.snapshotOn', { date: row.stockSnapshotDate }) : t('listing.snapshotUnknown') }}</span>
              </span>
            </template>
          </el-table-column>
          <el-table-column :label="t('listing.avgUnits')" width="150" align="right">
            <template #default="{ row }">
              <span class="yfn-num">
                <template v-for="(value, index) in [row.avgUnits7, row.avgUnits15, row.avgUnits30]" :key="index">
                  <span v-if="index > 0" class="yfn-muted"> / </span>
                  <span v-if="value !== null">{{ formatDecimal(value, 'decimal') }}</span>
                  <ValueText v-else state="null" />
                </template>
              </span>
            </template>
          </el-table-column>
          <el-table-column :label="t('listing.ratingReviews')" width="128" align="right">
            <template #default="{ row }">
              <span class="yfn-num">
                <span v-if="row.rating !== null">{{ formatDecimal(row.rating, 'decimal') }}</span>
                <ValueText v-else state="null" />
                <span class="yfn-muted"> / </span>
                <span v-if="row.reviewCount !== null">{{ row.reviewCount }}</span>
                <ValueText v-else state="null" />
              </span>
            </template>
          </el-table-column>
          <el-table-column :label="t('table.actions')" width="84" :fixed="fixed ? 'right' : false">
            <template #default="{ row }">
              <el-button link type="primary" size="small" @click="inspect(row)">{{ t('common.inspect') }}</el-button>
            </template>
          </el-table-column>
        </el-table>
        <div class="lt__foot">
          <TablePager
            :page="applied.page"
            :page-size="applied.pageSize"
            :count="listings.data.value?.count ?? null"
            :rows-on-page="listings.data.value?.rows.length ?? 0"
            :disabled="listings.phase.value === 'loading'"
            @update:page="setPage"
            @update:page-size="setPageSize"
          />
        </div>
      </DataState>
    </section>

    <ListingInspector :listing-id="inspectedId" :from-row="inspectedRow" :display-currency="applied.displayCurrency" @close="closeInspector" />
  </PageFrame>
</template>

<style scoped>
.lt__ledger {
  display: flex;
  flex-direction: column;
  min-width: 0;
  border: 1px solid var(--yfn-border);
  border-radius: var(--yfn-radius-panel);
  background: var(--yfn-surface-panel);
  box-shadow: var(--yfn-shadow-panel);
  overflow: hidden;
}

.lt__head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 6px 12px;
  min-height: var(--yfn-bar-h);
  padding: 5px var(--yfn-bar-px);
  background: var(--yfn-surface-head);
  border-bottom: 1px solid var(--yfn-border-subtle);
}

.lt__head-main,
.lt__head-meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 10px;
  min-width: 0;
}

.lt__head-title {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  margin: 0;
  font-size: var(--yfn-panel-title-fs);
  font-weight: var(--yfn-fw-bold);
  color: var(--yfn-text-primary);
  white-space: nowrap;
}

.lt__head-title::before {
  content: '';
  width: 3px;
  height: 13px;
  border-radius: 2px;
  background: var(--yfn-brand-600);
  flex-shrink: 0;
}

.lt__conv:not(:empty) {
  padding: 4px var(--yfn-bar-px);
  background: var(--yfn-surface-subtle);
  border-bottom: 1px solid var(--yfn-border-subtle);
}

.lt__ledger :deep(.el-table) {
  border-radius: 0;
  border-left: 0;
  border-right: 0;
}

.lt__ledger :deep(.el-table .el-table__cell) {
  padding: 4px 0;
}

.lt__ledger :deep(.el-table__row:hover > td.el-table__cell) {
  background: var(--yfn-table-row-hover);
}

.lt__ledger :deep(.el-table__row.lt__row--selected > td.el-table__cell) {
  background: var(--yfn-table-row-selected);
}

.lt__foot {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  min-height: var(--yfn-foot-h);
  padding: 3px var(--yfn-bar-px);
  border-top: 1px solid var(--yfn-border);
  background: var(--yfn-surface-head);
}

.lt__ledger :deep(.pager) {
  width: 100%;
}

.lt__thumb,
.lt__nothumb {
  display: block;
  width: 38px;
  height: 38px;
  border: 1px solid var(--yfn-border);
  border-radius: var(--yfn-radius-sm);
  object-fit: contain;
  background: var(--yfn-surface-sunken);
}

img.lt__thumb {
  background: var(--yfn-surface-panel);
}

.lt__title {
  color: var(--yfn-text-primary);
  font-weight: var(--yfn-fw-medium);
  line-height: 1.35;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

.lt__brand {
  font-size: var(--yfn-fs-xs);
  color: var(--yfn-text-muted);
}

.lt__fulfill {
  display: inline-block;
  padding: 0 6px;
  border: 1px solid var(--yfn-border);
  border-radius: var(--yfn-radius-sm);
  background: var(--yfn-surface-subtle);
  font-size: var(--yfn-fs-xs);
  font-weight: var(--yfn-fw-semibold);
  color: var(--yfn-text-secondary);
}

.lt__price {
  font-weight: var(--yfn-fw-semibold);
  color: var(--yfn-text-primary);
}

.lt__cur {
  font-size: var(--yfn-fs-xs);
  font-weight: var(--yfn-fw-medium);
  color: var(--yfn-text-muted);
}

.lt__stock-val {
  font-weight: var(--yfn-fw-semibold);
}

.lt__right {
  align-items: flex-end;
}

.lt__snap {
  font-size: var(--yfn-fs-xs);
  color: var(--yfn-text-muted);
}
</style>

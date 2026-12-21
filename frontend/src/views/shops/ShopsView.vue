<script setup lang="ts">
// Shops (DESIGN_APPROVAL 4.6). Read-only browse; identifiers copyable; authorization is display only.
import type { LocationQuery } from 'vue-router'
import { computed, onMounted, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { fetchShopOptions, fetchShops } from '../../api/shops'
import OptionSelect from '../../components/form/OptionSelect.vue'
import QueryField from '../../components/form/QueryField.vue'
import InspectorDrawer from '../../components/inspector/InspectorDrawer.vue'
import AppliedScope from '../../components/layout/AppliedScope.vue'
import PageFrame from '../../components/layout/PageFrame.vue'
import ProvenanceBar from '../../components/layout/ProvenanceBar.vue'
import QueryBar from '../../components/layout/QueryBar.vue'
import type { ScopeChip } from '../../components/layout/scope'
import DataState from '../../components/state/DataState.vue'
import TablePager from '../../components/table/TablePager.vue'
import { vTableViewport } from '../../components/table/tableViewport'
import CopyButton from '../../components/value/CopyButton.vue'
import IdText from '../../components/value/IdText.vue'
import TagBadge from '../../components/value/TagBadge.vue'
import { useBreakpoint } from '../../composables/useBreakpoint'
import { useQueryState, type QueryCodec } from '../../composables/useQueryState'
import { useRequest } from '../../composables/useRequest'
import { t } from '../../i18n'
import { DEFAULT_PAGE_SIZE, PAGE_SIZES } from '../../types/common'
import type { ShopQuery, ShopRecord } from '../../types/shops'
import { buildTsv } from '../../utils/copyFormats'
import { readInt, readString, writeInt, writeString } from '../../utils/queryCodec'
import { isResultStale, sameQuery } from '../../utils/stale'

function defaults(): ShopQuery {
  return { text: '', country: '', authorizationState: '', page: 1, pageSize: DEFAULT_PAGE_SIZE }
}

const codec: QueryCodec<ShopQuery> = {
  keys: ['q', 'country', 'auth', 'page', 'size'],
  defaults,
  decode: (q: LocationQuery) => ({
    text: readString(q, 'q'),
    country: readString(q, 'country'),
    authorizationState: readString(q, 'auth'),
    page: readInt(q, 'page', 1),
    pageSize: readInt(q, 'size', DEFAULT_PAGE_SIZE, 1, PAGE_SIZES),
  }),
  encode: (v) => ({
    q: writeString(v.text),
    country: writeString(v.country),
    auth: writeString(v.authorizationState),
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
const options = useRequest(fetchShopOptions)
const shops = useRequest(fetchShops)
const applied = computed(() => qs.applied.value)
const fixed = computed(() => bp.atLeast('sm'))

onMounted(() => {
  void options.run(null)
})

watch(
  [() => JSON.stringify(applied.value), qs.revision],
  () => {
    void shops.run(applied.value)
  },
  { immediate: true },
)

// Inspector keyed by stable shopId + siteId (AC-SHP-05); never by display name.
const inspectedKey = computed(() => readString(route.query, 'shop') || null)
const inspected = computed<ShopRecord | null>(
  () => shops.data.value?.rows.find((row) => `${row.shopId}:${row.siteId}` === inspectedKey.value) ?? null,
)

function inspect(row: ShopRecord): void {
  void router.push({ query: { ...route.query, shop: `${row.shopId}:${row.siteId}` } })
}

function onInspector(open: boolean): void {
  if (open) return
  const query = { ...route.query }
  delete query.shop
  void router.push({ query })
}

function identifiersTsv(row: ShopRecord): string {
  return buildTsv(
    ['shopId', 'shopName', 'siteId', 'country', 'marketId', 'sellerId', 'warehouseIds'],
    [[row.shopId, row.shopName, row.siteId, row.country, row.marketId, row.sellerId, row.warehouseAssociations.map((w) => w.warehouseId).join(',')]],
  )
}

function singleModel(value: string): string[] {
  return value ? [value] : []
}

// Chips show the server's queryEcho once a result for the applied query is held; otherwise client values, flagged provisional.
const shownEcho = computed(() => {
  const held = shops.data.value
  return held !== null && sameQuery(shops.dataParams.value, applied.value) ? held.queryEcho : null
})
const shopsStale = computed(() => qs.isDirty.value || isResultStale(shops.phase.value, shops.dataParams.value, applied.value))

const chips = computed<ScopeChip[]>(() => {
  const a = shownEcho.value ?? applied.value
  const out: ScopeChip[] = []
  if (a.text) out.push({ label: t('filter.text'), value: a.text })
  if (a.country) out.push({ label: t('shop.country'), value: a.country })
  if (a.authorizationState) out.push({ label: t('shop.authorization'), value: a.authorizationState })
  if (out.length === 0) out.push({ label: t('filter.text'), value: t('filter.all') })
  return out
})

function setPage(value: number): void {
  qs.patchApplied({ page: value })
}

function setPageSize(value: number): void {
  qs.patchApplied({ pageSize: value, page: 1 })
}

function rowClassName({ row }: { row: ShopRecord }): string {
  return inspectedKey.value !== null && `${row.shopId}:${row.siteId}` === inspectedKey.value ? 'st__row--selected' : ''
}
</script>

<template>
  <PageFrame dense layout="data" :title="t('shops.title')">
    <template #query>
      <QueryBar :dirty="qs.isDirty.value" :issues="qs.issues.value" :loading="shops.phase.value === 'loading'" @apply="qs.apply" @discard="qs.discard" @reset="qs.reset">
        <template #primary>
          <QueryField :label="t('filter.text')" width="lg">
            <template #default="{ id }"><el-input :id="id" v-model="qs.draft.value.text" clearable :placeholder="t('shops.textPlaceholder')" /></template>
          </QueryField>
          <QueryField :label="t('shop.country')" :reason="options.data.value?.countries.unavailableReason ?? null">
            <template #default="{ id }">
              <OptionSelect
                :id="id"
                :multiple="false"
                :model-value="singleModel(qs.draft.value.country)"
                :option-set="options.data.value?.countries ?? null"
                :loading="options.phase.value === 'loading'"
                :failed="options.phase.value === 'error'"
                @update:model-value="(v) => (qs.draft.value.country = v[0] ?? '')"
              />
            </template>
          </QueryField>
          <QueryField :label="t('shop.authorization')" :reason="options.data.value?.authorizationStates.unavailableReason ?? null">
            <template #default="{ id }">
              <OptionSelect
                :id="id"
                :multiple="false"
                :model-value="singleModel(qs.draft.value.authorizationState)"
                :option-set="options.data.value?.authorizationStates ?? null"
                :loading="options.phase.value === 'loading'"
                :failed="options.phase.value === 'error'"
                @update:model-value="(v) => (qs.draft.value.authorizationState = v[0] ?? '')"
              />
            </template>
          </QueryField>
        </template>
      </QueryBar>
    </template>

    <section v-table-viewport class="st__ledger" :aria-label="t('shops.title')">
      <header class="st__head">
        <div class="st__head-main">
          <h2 class="st__head-title">{{ t('shops.title') }}</h2>
          <AppliedScope :chips="chips" :provisional="shownEcho === null" />
        </div>
        <div class="st__head-meta">
          <ProvenanceBar :meta="shops.data.value" :count="shops.data.value?.count ?? null" />
        </div>
      </header>

      <DataState
        :phase="shops.phase.value"
        :error="shops.error.value"
        :has-data="shops.data.value !== null"
        :is-empty="(shops.data.value?.rows.length ?? 0) === 0"
        :meta="shops.data.value"
        :stale="shopsStale"
        :empty-title="t('shops.empty')"
        @retry="shops.retry"
      >
        <el-table :data="shops.data.value?.rows ?? []" :row-key="(row: ShopRecord) => `${row.shopId}:${row.siteId}`" size="small" border max-height="var(--yfn-table-max-h)" :row-class-name="rowClassName">
          <el-table-column :label="t('shop.name')" min-width="200" :fixed="fixed ? 'left' : false">
            <template #default="{ row }"><span class="st__name">{{ row.shopName }}</span></template>
          </el-table-column>
          <el-table-column :label="t('shop.siteCountry')" min-width="130">
            <template #default="{ row }">
              <span class="yfn-cell-stack">
                <IdText :value="row.siteId" :label="t('shop.siteId')" :max="12" icon-copy />
                <span class="st__country">{{ row.country }}</span>
              </span>
            </template>
          </el-table-column>
          <el-table-column :label="t('shop.shopId')" min-width="150">
            <template #default="{ row }"><IdText :value="row.shopId" :label="t('shop.shopId')" icon-copy /></template>
          </el-table-column>
          <el-table-column :label="t('campaign.marketId')" min-width="160">
            <template #default="{ row }"><IdText :value="row.marketId" :label="t('campaign.marketId')" icon-copy /></template>
          </el-table-column>
          <el-table-column :label="t('shop.sellerId')" min-width="160">
            <template #default="{ row }"><IdText :value="row.sellerId" :label="t('shop.sellerId')" icon-copy /></template>
          </el-table-column>
          <el-table-column :label="t('shop.warehouses')" min-width="200">
            <template #default="{ row }">
              <span class="st__wh">
                <span v-if="row.warehouseAssociations.length === 0" class="yfn-muted">{{ t('shop.noWarehouses') }}</span>
                <TagBadge v-for="w in row.warehouseAssociations.slice(0, 2)" :key="w.warehouseId" :label="w.name ?? w.warehouseId" :title="w.warehouseId" />
                <el-popover v-if="row.warehouseAssociations.length > 2" trigger="click" :width="280">
                  <template #reference>
                    <button type="button" class="st__more yfn-num">+{{ row.warehouseAssociations.length - 2 }}</button>
                  </template>
                  <ul class="st__wh-list">
                    <li v-for="w in row.warehouseAssociations" :key="w.warehouseId">
                      <span>{{ w.name ?? t('shop.warehouseUnnamed') }}</span>
                      <IdText :value="w.warehouseId" :label="t('shop.warehouseId')" icon-copy />
                    </li>
                  </ul>
                </el-popover>
              </span>
            </template>
          </el-table-column>
          <el-table-column :label="t('shop.authorization')" width="136">
            <template #default="{ row }"><TagBadge :label="row.authorizationState" /></template>
          </el-table-column>
          <el-table-column :label="t('table.actions')" width="84" :fixed="fixed ? 'right' : false">
            <template #default="{ row }">
              <el-button link type="primary" size="small" @click="inspect(row)">{{ t('common.inspect') }}</el-button>
            </template>
          </el-table-column>
        </el-table>
        <div class="st__foot">
          <TablePager
            :page="applied.page"
            :page-size="applied.pageSize"
            :count="shops.data.value?.count ?? null"
            :rows-on-page="shops.data.value?.rows.length ?? 0"
            :disabled="shops.phase.value === 'loading'"
            @update:page="setPage"
            @update:page-size="setPageSize"
          />
        </div>
      </DataState>
    </section>

    <InspectorDrawer :model-value="inspectedKey !== null" :title="inspected?.shopName ?? t('shops.inspectorTitle')" @update:model-value="onInspector">
      <template v-if="inspected">
        <div class="st__drawer-bar">
          <div class="st__drawer-tags">
            <TagBadge :label="inspected.authorizationState" />
            <span class="st__country-pill">{{ inspected.country }}</span>
          </div>
          <CopyButton :text="identifiersTsv(inspected)" :label="t('shops.copyAll')" show-text />
        </div>

        <section class="st__card">
          <header class="st__card-head">
            <h3 class="yfn-section-title st__card-title">{{ t('shops.inspectorTitle') }}</h3>
          </header>
          <dl class="st__grid">
            <div><dt>{{ t('shop.shopId') }}</dt><dd><IdText :value="inspected.shopId" :label="t('shop.shopId')" :max="40" /></dd></div>
            <div><dt>{{ t('shop.siteId') }}</dt><dd><IdText :value="inspected.siteId" :label="t('shop.siteId')" :max="40" /></dd></div>
            <div><dt>{{ t('shop.country') }}</dt><dd>{{ inspected.country }}</dd></div>
            <div><dt>{{ t('campaign.marketId') }}</dt><dd><IdText :value="inspected.marketId" :label="t('campaign.marketId')" :max="40" /></dd></div>
            <div><dt>{{ t('shop.sellerId') }}</dt><dd><IdText :value="inspected.sellerId" :label="t('shop.sellerId')" :max="40" /></dd></div>
            <div><dt>{{ t('shop.authorization') }}</dt><dd><TagBadge :label="inspected.authorizationState" /></dd></div>
          </dl>
        </section>

        <section class="st__card">
          <header class="st__card-head">
            <h3 class="yfn-section-title st__card-title">{{ t('shop.warehouses') }}</h3>
          </header>
          <p v-if="inspected.warehouseAssociations.length === 0" class="yfn-muted st__empty-wh">{{ t('shop.noWarehouses') }}</p>
          <ul v-else class="st__wh-list st__wh-list--card">
            <li v-for="w in inspected.warehouseAssociations" :key="w.warehouseId">
              <span class="st__wh-name">{{ w.name ?? t('shop.warehouseUnnamed') }}</span>
              <IdText :value="w.warehouseId" :label="t('shop.warehouseId')" :max="40" />
            </li>
          </ul>
        </section>
      </template>
      <p v-else class="yfn-muted">{{ t('shops.notOnPage') }}</p>
    </InspectorDrawer>
  </PageFrame>
</template>

<style scoped>
.st__ledger {
  display: flex;
  flex-direction: column;
  min-width: 0;
  border: 1px solid var(--yfn-border);
  border-radius: var(--yfn-radius-panel);
  background: var(--yfn-surface-panel);
  box-shadow: var(--yfn-shadow-panel);
  overflow: hidden;
}

.st__head {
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

.st__head-main,
.st__head-meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 10px;
  min-width: 0;
}

.st__head-title {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  margin: 0;
  font-size: var(--yfn-panel-title-fs);
  font-weight: var(--yfn-fw-bold);
  color: var(--yfn-text-primary);
  white-space: nowrap;
}

.st__head-title::before {
  content: '';
  width: 3px;
  height: 13px;
  border-radius: 2px;
  background: var(--yfn-brand-600);
  flex-shrink: 0;
}

.st__ledger :deep(.el-table) {
  border-radius: 0;
  border-left: 0;
  border-right: 0;
}

.st__ledger :deep(.el-table .el-table__cell) {
  padding: 4px 0;
}

.st__ledger :deep(.el-table__row:hover > td.el-table__cell) {
  background: var(--yfn-table-row-hover);
}

.st__ledger :deep(.el-table__row.st__row--selected > td.el-table__cell) {
  background: var(--yfn-table-row-selected);
}

.st__foot {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  min-height: var(--yfn-foot-h);
  padding: 3px var(--yfn-bar-px);
  border-top: 1px solid var(--yfn-border);
  background: var(--yfn-surface-head);
}

.st__ledger :deep(.pager) {
  width: 100%;
}

.st__name {
  font-weight: var(--yfn-fw-semibold);
  color: var(--yfn-text-primary);
  overflow-wrap: anywhere;
}

.st__country {
  font-size: var(--yfn-fs-xs);
  color: var(--yfn-text-muted);
}

.st__wh {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  align-items: center;
}

.st__more {
  padding: 1px 6px;
  border: 1px solid var(--yfn-brand-200);
  border-radius: var(--yfn-radius-sm);
  background: var(--yfn-brand-50);
  color: var(--yfn-brand-600);
  font: inherit;
  font-size: var(--yfn-fs-xs);
  font-weight: var(--yfn-fw-semibold);
  cursor: pointer;
  transition: var(--yfn-transition-colors);
}

.st__more:hover {
  background: var(--yfn-brand-100);
  border-color: var(--yfn-brand-600);
}

.st__drawer-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 8px var(--yfn-bar-px);
  border: 1px solid var(--yfn-border);
  border-radius: var(--yfn-radius-panel);
  background: var(--yfn-surface-subtle);
}

.st__drawer-tags {
  display: flex;
  align-items: center;
  gap: 6px;
}

.st__country-pill {
  padding: 1px 7px;
  border: 1px solid var(--yfn-border);
  border-radius: var(--yfn-radius-sm);
  background: var(--yfn-surface-panel);
  font-size: var(--yfn-fs-xs);
  font-weight: var(--yfn-fw-semibold);
  color: var(--yfn-text-secondary);
}

.st__card {
  border: 1px solid var(--yfn-border);
  border-radius: var(--yfn-radius-panel);
  background: var(--yfn-surface-panel);
  overflow: hidden;
}

.st__card-head {
  padding: 6px var(--yfn-bar-px);
  background: var(--yfn-surface-head);
  border-bottom: 1px solid var(--yfn-border-subtle);
}

.st__card-title {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  margin: 0;
}

.st__card-title::before {
  content: '';
  width: 3px;
  height: 12px;
  border-radius: 2px;
  background: var(--yfn-brand-600);
  flex-shrink: 0;
}

.st__grid {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 0;
  margin: 0;
}

.st__grid > div {
  display: grid;
  grid-template-columns: 108px minmax(0, 1fr);
  align-items: center;
  gap: 8px;
  padding: 7px var(--yfn-bar-px);
  border-bottom: 1px solid var(--yfn-border-subtle);
}

.st__grid > div:last-child {
  border-bottom: 0;
}

.st__grid dt {
  font-size: var(--yfn-fs-xs);
  color: var(--yfn-text-muted);
}

.st__grid dd {
  margin: 0;
  overflow-wrap: anywhere;
}

.st__empty-wh {
  margin: 0;
  padding: 10px var(--yfn-bar-px);
}

.st__wh-list {
  display: flex;
  flex-direction: column;
  gap: 4px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.st__wh-list li {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--yfn-space-2);
}

.st__wh-list--card {
  gap: 0;
}

.st__wh-list--card li {
  padding: 7px var(--yfn-bar-px);
  border-bottom: 1px solid var(--yfn-border-subtle);
}

.st__wh-list--card li:last-child {
  border-bottom: 0;
}

.st__wh-name {
  font-weight: var(--yfn-fw-medium);
  color: var(--yfn-text-primary);
}
</style>

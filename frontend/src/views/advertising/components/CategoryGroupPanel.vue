<script setup lang="ts">
// One targeting-category group (AC-ADV-13/14). Owns its own request, retry, sort and pager;
// a failure here never affects other groups. Loads on first expand; resets when the scope changes.
import { computed, ref, useId, watch } from 'vue'
import { fetchCategoryCampaigns } from '../../../api/advertising'
import DataState from '../../../components/state/DataState.vue'
import TablePager from '../../../components/table/TablePager.vue'
import MetricValue from '../../../components/value/MetricValue.vue'
import { useRequest } from '../../../composables/useRequest'
import { CAMPAIGN_METRICS, CATEGORY_HEADER_KEYS, metricDef } from '../../../config/metrics'
import { t, type MessageKey } from '../../../i18n'
import type { AdsScope, CampaignIdentity, CampaignSortField, CategorySummary } from '../../../types/advertising'
import { DEFAULT_PAGE_SIZE, type SortSpec } from '../../../types/common'
import CampaignTable from './CampaignTable.vue'

const props = defineProps<{
  summary: CategorySummary
  scope: AdsScope
  scopeKey: string
  visibleGroups: string[]
}>()

const emit = defineEmits<{ evidence: [identity: CampaignIdentity] }>()

const bodyId = useId()
const expanded = ref(false)
const page = ref(1)
const pageSize = ref(DEFAULT_PAGE_SIZE)
const sort = ref<SortSpec<CampaignSortField> | null>({ field: 'cost', direction: 'desc' })
const request = useRequest(fetchCategoryCampaigns)

const headerDefs = CATEGORY_HEADER_KEYS.map((key) => metricDef(CAMPAIGN_METRICS, key))
const firstTotals = computed(() => props.summary.totals[0] ?? null)
const labelKey = computed(() => `category.${props.summary.category}` as MessageKey)

function load(): void {
  void request.run({
    ...props.scope,
    category: props.summary.category,
    sort: sort.value,
    page: page.value,
    pageSize: pageSize.value,
  })
}

function toggle(): void {
  expanded.value = !expanded.value
  if (expanded.value && request.phase.value === 'idle' && request.data.value === null) load()
}

watch(
  () => props.scopeKey,
  () => {
    request.reset()
    page.value = 1
    expanded.value = false
  },
)

function onPage(value: number): void {
  page.value = value
  load()
}

function onPageSize(value: number): void {
  pageSize.value = value
  page.value = 1
  load()
}

function onSort(value: SortSpec<CampaignSortField> | null): void {
  sort.value = value
  page.value = 1
  load()
}
</script>

<template>
  <section class="cat yfn-panel" :class="{ 'cat--open': expanded }">
    <h3 class="cat__heading">
      <button type="button" class="cat__head" :aria-expanded="expanded" :aria-controls="bodyId" @click="toggle">
        <span class="cat__chev" :class="{ 'cat__chev--open': expanded }" aria-hidden="true" />
        <span class="cat__label">{{ t(labelKey) }}</span>
        <span class="cat__count yfn-num">
          {{ summary.campaignCount === null ? t('category.countUnknown') : t('category.count', { count: summary.campaignCount }) }}
        </span>
        <span class="cat__metrics">
          <span v-for="def in headerDefs" :key="def.key" class="cat__metric">
            <span class="cat__metric-label">{{ t(def.labelKey) }}</span>
            <MetricValue :metric="firstTotals?.metrics[def.key]" :format="def.format" />
          </span>
          <span v-if="summary.totals.length > 1" class="cat__more">
            {{ t('category.moreCurrencies', { count: summary.totals.length - 1 }) }}
          </span>
        </span>
        <span class="cat__state">
          <template v-if="request.phase.value === 'loading'">{{ t('category.loading') }}</template>
          <template v-else-if="request.phase.value === 'error'">{{ t('category.failed') }}</template>
          <template v-else-if="request.data.value === null">{{ t('category.notLoaded') }}</template>
        </span>
      </button>
    </h3>
    <div v-show="expanded" :id="bodyId" class="cat__body">
      <DataState
        :phase="request.phase.value"
        :error="request.error.value"
        :has-data="request.data.value !== null"
        :is-empty="(request.data.value?.rows.length ?? 0) === 0"
        :meta="request.data.value"
        :idle-title="t('category.idleTitle')"
        :empty-title="t('category.emptyTitle')"
        @retry="request.retry"
      >
        <template #idle-actions>
          <el-button size="small" type="primary" @click="load">{{ t('category.load') }}</el-button>
        </template>
        <CampaignTable
          :rows="request.data.value?.rows ?? []"
          :visible-groups="visibleGroups"
          :comparison-enabled="scope.comparisonEnabled"
          :sort="sort"
          :start-date="scope.startDate"
          :end-date="scope.endDate"
          @sort="onSort"
          @evidence="(identity) => emit('evidence', identity)"
        />
        <TablePager
          :page="page"
          :page-size="pageSize"
          :count="request.data.value?.count ?? null"
          :rows-on-page="request.data.value?.rows.length ?? 0"
          :disabled="request.phase.value === 'loading'"
          @update:page="onPage"
          @update:page-size="onPageSize"
        />
      </DataState>
    </div>
  </section>
</template>

<style scoped>
.cat__heading {
  margin: 0;
  font-size: inherit;
  font-weight: inherit;
}

.cat__head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--yfn-space-2) var(--yfn-space-4);
  width: 100%;
  padding: var(--yfn-space-2) var(--yfn-space-3);
  border: 0;
  background: transparent;
  font: inherit;
  text-align: left;
  cursor: pointer;
}

.cat__head:hover {
  background: var(--yfn-surface-sunken);
}

.cat__chev {
  width: 0;
  height: 0;
  border-top: 5px solid transparent;
  border-bottom: 5px solid transparent;
  border-left: 6px solid var(--yfn-text-secondary);
  transition: transform var(--yfn-dur-fast) var(--yfn-ease);
}

.cat__chev--open {
  transform: rotate(90deg);
}

.cat__label {
  font-weight: var(--yfn-fw-semibold);
  min-width: 96px;
}

.cat__count {
  color: var(--yfn-text-secondary);
  min-width: 96px;
}

.cat__metrics {
  display: flex;
  flex-wrap: wrap;
  gap: var(--yfn-space-1) var(--yfn-space-4);
  flex: 1 1 auto;
}

.cat__metric {
  display: inline-flex;
  gap: var(--yfn-space-1);
  align-items: baseline;
}

.cat__metric-label,
.cat__more {
  font-size: var(--yfn-fs-xs);
  color: var(--yfn-text-muted);
}

.cat__state {
  font-size: var(--yfn-fs-xs);
  color: var(--yfn-text-secondary);
}

.cat__body {
  padding: 0 var(--yfn-space-3) var(--yfn-space-3);
}
</style>

<script setup lang="ts">
// ASIN desk: the same rail, day dock, date control and refreshed merchandise cards as the shop desk, without shop-wide
// change tabs (not meaningful for one ASIN). Stored runs only supply the real dates; the chosen date maps to that date's
// stored collection (published, else latest completed, else latest) and ONE products read. An explicit date without a
// stored collection says so - it never falls back to another date. No run administration is shown.
import { computed, onActivated, onDeactivated, ref, watch } from 'vue'
import { fetchAmzProducts } from '../../../api/amazonMonitor'
import StateNotice from '../../../components/state/StateNotice.vue'
import TablePager from '../../../components/table/TablePager.vue'
import { useRequest } from '../../../composables/useRequest'
import { t } from '../../../i18n'
import type { AmzProduct, AmzProductsQuery, AmzShopDayItem, AmzTarget } from '../../../types/amazonMonitor'
import AmzDatePicker from './AmzDatePicker.vue'
import AmzDayDock from './AmzDayDock.vue'
import AmzMerchToolbar from './AmzMerchToolbar.vue'
import AmzProductCards from './AmzProductCards.vue'
import AmzProductDrawer from './AmzProductDrawer.vue'
import AmzProductTable from './AmzProductTable.vue'
import AmzRequestState from './AmzRequestState.vue'
import AmzTargetRail from './AmzTargetRail.vue'
import { PRODUCT_PAGE_SIZES, isCompletedState, productsMatch, resolveRunDate, resolveTargetId, runForDate, targetName, type AmzLayout } from './amazonMonitorModel'
import { useAmzRuns } from './useAmzRuns'

const props = defineProps<{ targets: AmzTarget[]; layout: AmzLayout; suspended?: boolean }>()
const emit = defineEmits<{ 'update:layout': [value: AmzLayout] }>()

const targetId = ref<string | null>(resolveTargetId(props.targets, null))
watch(() => props.targets, (targets) => { targetId.value = resolveTargetId(targets, targetId.value) })
const target = computed(() => props.targets.find((entry) => entry.id === targetId.value) ?? null)

const active = ref(true)
const runsApi = useAmzRuns(targetId, active)
const pinnedDate = ref<string | null>(null)
const selection = computed(() => (runsApi.runs.value === null ? null : resolveRunDate(runsApi.dates.value, pinnedDate.value)))
const run = computed(() => runForDate(runsApi.runs.value?.runs ?? [], selection.value?.date ?? null))
const runId = computed(() => run.value?.id ?? null)

const draftQ = ref('')
const appliedQ = ref('')
const page = ref(1)
const pageSize = ref<number>(PRODUCT_PAGE_SIZES[0])
const readAt = ref<string | null>(null)
const selected = ref<{ asin: string; runId: string } | null>(null)
const selectedKey = computed(() => (selected.value ? `${selected.value.runId}:${selected.value.asin}` : null))

// Reset page / drawer only on real target or settled run changes, never during transient loading reloads.
let lastResolvedRunId: string | null = null
watch(
  [targetId, () => (runsApi.request.phase.value === 'success' ? runId.value : undefined)],
  ([nextTarget, nextRun], [prevTarget]) => {
    if (nextTarget !== prevTarget) {
      lastResolvedRunId = null
      page.value = 1
      selected.value = null
      readAt.value = null
      return
    }
    if (nextRun === undefined) return
    if (lastResolvedRunId !== null && nextRun !== lastResolvedRunId) {
      page.value = 1
      selected.value = null
      readAt.value = null
    }
    lastResolvedRunId = nextRun
  },
)

const query = computed<AmzProductsQuery | null>(() =>
  targetId.value !== null && runId.value !== null ? { targetId: targetId.value, runId: runId.value, q: appliedQ.value, page: page.value, pageSize: pageSize.value } : null,
)
const products = useRequest(fetchAmzProducts)
// One products read per resolved identity; a successful runs reload (refresh) re-reads the same date once.
watch(
  [() => (query.value === null ? '' : JSON.stringify(query.value)), runsApi.request.settledTicket],
  () => {
    if (!active.value) return
    if (query.value === null) products.reset()
    else if (runsApi.request.phase.value === 'success') void products.run({ ...query.value })
  },
  { immediate: true },
)
onActivated(() => { active.value = true })
onDeactivated(() => { active.value = false; products.abort() })

const data = computed(() => (productsMatch(products.data.value, targetId.value, runId.value) ? products.data.value : null))
const items = computed<AmzShopDayItem[]>(() => data.value?.products.map((product) => ({ product, isNew: null })) ?? [])
const loading = computed(() => runsApi.request.phase.value === 'loading' || products.phase.value === 'loading')
watch(products.settledTicket, () => { readAt.value = new Date().toLocaleTimeString() })
const incomplete = computed(() => run.value !== null && (!isCompletedState(run.value.state) || !run.value.listingComplete || run.value.error !== null))

function chooseTarget(id: string): void { targetId.value = id; page.value = 1 }
function chooseDate(date: string): void { pinnedDate.value = date; page.value = 1 }
function followLatest(): void { pinnedDate.value = null; page.value = 1 }
function applySearch(q: string): void { appliedQ.value = q; page.value = 1 }
function resetSearch(): void { draftQ.value = ''; appliedQ.value = ''; page.value = 1 }
function changePageSize(size: number): void { pageSize.value = size; page.value = 1 }
function refresh(): void { if (!loading.value) runsApi.reload() }
defineExpose({ refresh, loading, chooseTarget })

const focusAsin = computed(() => target.value?.asin || null)
const open = (product: AmzProduct): void => { selected.value = { asin: product.asin, runId: product.runId } }
</script>

<template>
  <div v-if="!suspended" class="ad">
    <StateNotice v-if="targets.length === 0" kind="empty" :title="t('amz.targets.none')" :detail="t('amz.targets.noneAsin')" />
    <div v-else class="ad__layout">
      <AmzTargetRail :targets="targets" :selected-id="targetId" kind="asin" :label="t('amz.tab.asin')" @choose="chooseTarget" />

      <section class="ad__main" :aria-label="target ? targetName(target) : t('amz.tab.asin')">
        <AmzDayDock :title="target ? targetName(target) : ''" :identity="target && target.asin !== targetName(target) ? target.asin : null" :site="target?.site ?? ''" :paused="target ? !target.enabled : false">
          <template #date>
            <AmzDatePicker :date="selection?.date ?? null" :pinned="pinnedDate !== null" :dates="runsApi.dates.value" :latest="runsApi.dates.value[0] ?? null" @choose="chooseDate" @follow="followLatest" />
          </template>
          <template #switch><slot name="target-switch" :target="target" /></template>
        </AmzDayDock>

        <AmzRequestState :phase="runsApi.request.phase.value" :error="runsApi.request.error.value" :has-data="runsApi.runs.value !== null" @retry="refresh">
          <template v-if="runsApi.runs.value && selection">
            <StateNotice v-if="runsApi.dates.value.length === 0" kind="empty" :title="t('amz.asin.noData')" :detail="t('amz.asin.noDataDetail')" />
            <StateNotice v-else-if="run === null" kind="info" :title="t('amz.day.missingTitle', { date: selection.date ?? '' })" :detail="runsApi.runs.value.truncated ? t('amz.asin.olderMaybe') : t('amz.day.missingDetail')">
              <template #actions><el-button size="small" @click="followLatest">{{ t('amz.date.followLatest') }}</el-button></template>
            </StateNotice>
            <template v-else>
              <AmzMerchToolbar v-model:draft="draftQ" :applied="appliedQ" :layout="layout" :read-at="data ? readAt : null" @apply="applySearch" @reset="resetSearch" @update:layout="emit('update:layout', $event)" />
              <p v-if="incomplete" class="ad__flag" role="status">{{ t('amz.asin.incomplete') }}</p>
              <AmzRequestState
                :phase="products.phase.value"
                :error="products.error.value"
                :has-data="data !== null"
                :is-empty="data !== null && data.total === 0"
                :empty-title="appliedQ === '' ? t('amz.products.empty') : t('amz.products.noMatch')"
                :empty-detail="appliedQ === '' ? null : t('amz.products.noMatchDetail', { q: appliedQ })"
                @retry="products.retry"
              >
                <div v-if="data" class="ad__data">
                  <ul v-if="data.warnings.length > 0" class="ad__warn"><li v-for="(warning, index) in data.warnings" :key="index">{{ warning }}</li></ul>
                  <AmzProductCards v-if="layout === 'cards'" :items="items" :selected-key="selectedKey" :focus-asin="focusAsin" @open="open" />
                  <AmzProductTable v-else :items="items" :selected-key="selectedKey" :focus-asin="focusAsin" @open="open" />
                  <TablePager :page="data.page" :page-size="data.pageSize" :count="data.total" :rows-on-page="data.products.length" :page-sizes="PRODUCT_PAGE_SIZES" :disabled="loading" @update:page="page = $event" @update:page-size="changePageSize" />
                </div>
              </AmzRequestState>
            </template>
          </template>
        </AmzRequestState>
      </section>
    </div>

    <AmzProductDrawer :target-id="targetId" :run-id="selected?.runId ?? null" :asin="selected?.asin ?? null" :active="active" :suspended="suspended || runsApi.request.phase.value !== 'success' || products.phase.value !== 'success'" :refresh-token="products.settledTicket.value" @close="selected = null" />
  </div>
</template>

<style scoped>
.ad { min-width: 0; }
.ad__layout { display: grid; grid-template-columns: 168px minmax(0, 1fr); align-items: start; gap: 8px; min-width: 0; }
.ad__main, .ad__data { display: flex; flex-direction: column; gap: 8px; min-width: 0; }
.ad__flag { align-self: flex-start; margin: 0; padding: 1px 8px; border: 1px solid var(--yfn-warning-border); border-radius: var(--yfn-radius-sm); background: var(--yfn-warning-50); color: var(--yfn-warning-600); font-size: var(--yfn-fs-xs); font-weight: var(--yfn-fw-semibold); }
.ad__warn { margin: 0; padding: 5px 10px 5px 24px; border: 1px solid var(--yfn-warning-border); border-left: 3px solid var(--yfn-warning-600); border-radius: var(--yfn-radius-sm); background: var(--yfn-warning-50); color: var(--yfn-warning-600); font-size: var(--yfn-fs-xs); }
@media (max-width: 900px) { .ad__layout { grid-template-columns: minmax(0, 1fr); } }
</style>

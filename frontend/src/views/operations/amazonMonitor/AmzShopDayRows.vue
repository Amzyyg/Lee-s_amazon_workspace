<script setup lang="ts">
// One instance per visible shop. Requests, comparisons, paging and detail identity never cross shop boundaries.
import { computed, ref, watch } from 'vue'
import { fetchAmzShopDay } from '../../../api/amazonMonitor'
import { useRequest } from '../../../composables/useRequest'
import { t } from '../../../i18n'
import type { AmzDayView, AmzProduct, AmzShopDayQuery, AmzTarget } from '../../../types/amazonMonitor'
import StateNotice from '../../../components/state/StateNotice.vue'
import TablePager from '../../../components/table/TablePager.vue'
import AmzProductCards from './AmzProductCards.vue'
import AmzProductDrawer from './AmzProductDrawer.vue'
import AmzProductTable from './AmzProductTable.vue'
import AmzRequestState from './AmzRequestState.vue'
import { DAY_VIEWS, PRODUCT_PAGE_SIZES, comparisonNoteKey, shopDayMatch, targetLabel, type AmzLayout } from './amazonMonitorModel'

const props = defineProps<{ target: AmzTarget; date: string | null; view: AmzDayView; q: string; layout: AmzLayout; overview: boolean; active: boolean; suspended?: boolean }>()
const emit = defineEmits<{ follow: [] }>()
const page = ref(1), pageSize = ref<number>(PRODUCT_PAGE_SIZES[0])
watch(() => [props.date,props.view,props.q,props.overview], () => { page.value = 1 })
const query = computed<AmzShopDayQuery>(() => ({ targetId: props.target.id, date: props.date, view: props.view, q: props.q, page: page.value, pageSize: pageSize.value }))
const request = useRequest(fetchAmzShopDay)
function refresh() { if (props.active && !loading.value) void request.run(query.value) }
watch([() => JSON.stringify(query.value), () => props.active], () => { if (props.active) void request.run(query.value); else request.abort() }, { immediate: true })
const loading = computed(() => request.phase.value === 'loading')
const data = computed(() => shopDayMatch(request.data.value, request.dataParams.value, query.value) ? request.data.value : null)
const day = computed(() => request.dataParams.value?.date === props.date && request.data.value?.targetId === props.target.id ? request.data.value : null)
const latest = ref<string | null>(null), readAt = ref<string | null>(null)
watch(data, value => {
  if (props.date !== null || !value?.date) return
  if (latest.value !== null && latest.value !== value.date) page.value = 1
  latest.value = value.date
})
watch(request.settledTicket, () => { readAt.value = new Date().toLocaleTimeString() })
const basis = computed(() => {
  const d = day.value
  if (!d?.date) return ''
  const key = comparisonNoteKey(d.comparisonStatus)
  return key ? t(key,{date:d.date,prev:d.previousDate ?? t('amz.day.prevDay')}) : t('amz.day.intraday')
})
const selected = ref<{ asin:string; runId:string; date:string | null } | null>(null)
function open(p: AmzProduct) { selected.value = {asin:p.asin, runId:p.runId, date:data.value?.date ?? null} }
const selectedKey = computed(() => selected.value ? `${selected.value.runId}:${selected.value.asin}` : null)
watch(() => [props.date,props.view,props.overview], () => { selected.value = null })
watch(data, d => {
  const s = selected.value
  if (!d || !s) return
  if (d.date !== s.date) { selected.value = null; return }
  const item = d.items.find(i => i.product.asin === s.asin)
  if (item && item.product.runId !== s.runId) selected.value = {...s,runId:item.product.runId}
})
const source = computed(() => props.overview ? targetLabel(props.target) : undefined)
defineExpose({ refresh, loading, day, latest, basis, readAt })
</script>
<template>
  <section :data-amz-shop="suspended ? undefined : target.id" :aria-label="suspended ? undefined : targetLabel(target)" class="shop-results">
    <template v-if="!suspended">
      <header v-if="overview" class="shop-summary"><strong>{{ source }}</strong><span>{{ day?.date ?? '—' }}</span><span v-for="v in DAY_VIEWS" :key="v">{{ t(`amz.day.view.${v}`) }} {{ v !== 'all' && day?.comparisonStatus === 'partialDay' && day.counts[v] != null ? '≥' : '' }}{{ day?.counts[v] ?? '—' }}</span><span v-if="basis" role="status">{{ basis }}</span></header>
      <AmzRequestState :phase="request.phase.value" :error="request.error.value" :has-data="data !== null" @retry="refresh">
        <template v-if="data">
          <ul v-if="data.warnings.length" class="warnings"><li v-for="(w,i) in data.warnings" :key="i">{{ w }}</li></ul>
          <StateNotice v-if="data.date === null" kind="empty" :title="t('amz.day.noData')" :detail="t('amz.day.noDataDetail')" />
          <StateNotice v-else-if="data.comparisonStatus === 'missingCurrent'" kind="info" :title="t('amz.day.missingTitle',{date:data.date})" :detail="t('amz.day.missingDetail')">
            <template v-if="date !== null" #actions><el-button size="small" @click="emit('follow')">{{ t('amz.date.followLatest') }}</el-button></template>
          </StateNotice>
          <StateNotice v-else-if="data.total === null && (view !== 'all' || !data.items.length)" kind="info" :title="view === 'all' ? basis || t('amz.day.listingsUnknown') : t('amz.day.changesUnknown')" :detail="view !== 'all' ? basis || null : null" />
          <StateNotice v-else-if="!data.items.length && (data.total === 0 || data.page === 1)" kind="empty" :title="q ? t('amz.products.noMatch') : t(`amz.day.empty.${view}`)" :detail="q ? t('amz.products.noMatchDetail',{q}) : basis || null" />
          <div v-else class="shop-results">
            <AmzProductCards v-if="layout === 'cards'" :items="data.items" :source="source" :selected-key="selectedKey" :show-new="view === 'all'" :removed="view === 'removed'" @open="open" />
            <AmzProductTable v-else :items="data.items" :source="source" :selected-key="selectedKey" :show-new="view === 'all'" @open="open" />
            <TablePager :page="data.page" :page-size="data.pageSize" :count="data.total" :rows-on-page="data.items.length" :page-sizes="PRODUCT_PAGE_SIZES" :disabled="loading" @update:page="page = $event" @update:page-size="pageSize = $event; page = 1" />
          </div>
        </template>
      </AmzRequestState>
    </template>
    <AmzProductDrawer :target-id="target.id" :run-id="selected?.runId ?? null" :asin="selected?.asin ?? null" :removed="view === 'removed'" :active="active" :suspended="suspended || request.phase.value !== 'success'" :refresh-token="request.settledTicket.value" @close="selected = null" />
  </section>
</template>
<style scoped>
.shop-results { display: grid; gap: 8px; min-width: 0; }
.shop-summary { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 12px; padding: 6px 10px; background: var(--yfn-surface-head); border: 1px solid var(--yfn-border); border-radius: var(--yfn-radius-panel); font-size: var(--yfn-fs-xs); color: var(--yfn-text-secondary); font-variant-numeric: tabular-nums; }
.shop-summary strong { display: inline-flex; align-items: center; gap: 6px; color: var(--yfn-text-primary); font-weight: var(--yfn-fw-semibold); overflow-wrap: anywhere; }
.shop-summary strong::before { content: ''; width: 3px; height: 11px; border-radius: 2px; background: var(--yfn-brand-600); }
.warnings { margin: 0; padding: 4px 10px 4px 24px; border: 1px solid var(--yfn-warning-border); border-radius: var(--yfn-radius-sm); background: var(--yfn-warning-50); color: var(--yfn-warning-600); font-size: var(--yfn-fs-xs); }
</style>

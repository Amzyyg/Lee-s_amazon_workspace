<script setup lang="ts">
// Keyword desk: site + keyword hierarchy -> night dock (keyword identity, real stored date, switch) with the command row
// (固定ASIN | 固定关键词, scope, Top N) -> the 24-hour grid -> the selected hour's results. ONE keywords request returns the
// ASIN matrix AND the rank slots, so switching between the two modes never sends a request. A missing hour is "no synced
// record" (not zero) and nothing falls back to another hour or date.
import { computed, onActivated, onDeactivated, ref, watch } from 'vue'
import { ElInputNumber as epInputNumber } from 'element-plus/es/components/input-number/index'
import { fetchAmzKeywords } from '../../../api/amazonMonitor'
import StateNotice from '../../../components/state/StateNotice.vue'
import { useRequest } from '../../../composables/useRequest'
import { t } from '../../../i18n'
import { registerLocalElementPlus } from '../../../plugins/elementPlus'
import { AMZ_SCOPES, type AmzKeywordsQuery, type AmzScope, type AmzTarget } from '../../../types/amazonMonitor'
import AmzDatePicker from './AmzDatePicker.vue'
import AmzDayDock from './AmzDayDock.vue'
import AmzKeywordMatrix from './AmzKeywordMatrix.vue'
import AmzKeywordPicker from './AmzKeywordPicker.vue'
import AmzKeywordPivot from './AmzKeywordPivot.vue'
import AmzKeywordResults from './AmzKeywordResults.vue'
import AmzRequestState from './AmzRequestState.vue'
import AmzSegmented from './AmzSegmented.vue'
import {
  DEFAULT_TOP_N,
  MATRIX_STEP,
  buildHourColumns,
  buildRankPivot,
  hourDetailState,
  keywordsMatch,
  resolveRunDate,
  resolveTargetId,
  rowCells,
  type KeywordMode,
} from './amazonMonitorModel'
import { useAmzRuns } from './useAmzRuns'
import 'element-plus/theme-chalk/el-input-number.css'

registerLocalElementPlus(epInputNumber)

const props = defineProps<{ targets: AmzTarget[]; filtered?: boolean; suspended?: boolean }>()

const targetId = ref<string | null>(resolveTargetId(props.targets, null))
watch(() => props.targets, (targets) => { targetId.value = resolveTargetId(targets, targetId.value) })
const target = computed(() => props.targets.find((entry) => entry.id === targetId.value) ?? null)

// Runs of the keyword target only provide the REAL stored dates.
const active = ref(true)
const runsApi = useAmzRuns(targetId, active)
const explicitDate = ref<Record<string, string>>({})
const selection = computed(() => (runsApi.runs.value === null || targetId.value === null ? null : resolveRunDate(runsApi.dates.value, explicitDate.value[targetId.value] ?? null)))
const date = computed(() => selection.value?.date ?? null)

const mode = ref<KeywordMode>('asin')
const scope = ref<AmzScope>('organic')
const topN = ref(DEFAULT_TOP_N)
const topNDraft = ref<number>(DEFAULT_TOP_N)
const hour = ref<number | null>(null)
const page = ref(1)
const pageSize = ref<number>(20)
const highlightAsin = ref<string | null>(null)
const rowsShown = ref(MATRIX_STEP)
const readAt = ref<string | null>(null)

// Reset hour / page / highlight only on real target or settled date changes, never during transient loading reloads.
let lastResolvedDate: string | null = null
watch(
  [targetId, () => (runsApi.request.phase.value === 'success' ? date.value : undefined)],
  ([nextTarget, nextDate], [prevTarget]) => {
    if (nextTarget !== prevTarget) {
      lastResolvedDate = null
      hour.value = null
      page.value = 1
      highlightAsin.value = null
      readAt.value = null
      rowsShown.value = MATRIX_STEP
      return
    }
    if (nextDate === undefined) return
    if (lastResolvedDate !== null && nextDate !== lastResolvedDate) {
      hour.value = null
      page.value = 1
      highlightAsin.value = null
      readAt.value = null
      rowsShown.value = MATRIX_STEP
    }
    lastResolvedDate = nextDate
  },
)

// The mode is deliberately NOT part of the query: both grids come from the same response.
const query = computed<AmzKeywordsQuery | null>(() =>
  targetId.value !== null && date.value !== null
    ? { targetId: targetId.value, date: date.value, scope: scope.value, topN: topN.value, hour: hour.value, page: page.value, pageSize: pageSize.value }
    : null,
)
const keywords = useRequest(fetchAmzKeywords)
watch(keywords.settledTicket, () => { readAt.value = new Date().toLocaleTimeString() })
onActivated(() => { active.value = true })
onDeactivated(() => { active.value = false; keywords.abort() })
watch(
  [() => (query.value === null ? '' : JSON.stringify(query.value)), runsApi.request.settledTicket],
  () => {
    if (!active.value) return
    if (query.value === null) keywords.reset()
    else if (runsApi.request.phase.value === 'success') void keywords.run({ ...query.value })
  },
  { immediate: true },
)

/** Late guard: a kept response is shown only for the target / day / scope / TopN (and explicit hour) now selected. */
const data = computed(() => (keywordsMatch(keywords.data.value, query.value) ? keywords.data.value : null))
const loading = computed(() => runsApi.request.phase.value === 'loading' || keywords.phase.value === 'loading')
const columns = computed(() => buildHourColumns(data.value?.hours ?? []))
const selectedHour = computed(() => data.value?.selectedHour ?? null)
const selectedEntry = computed(() => data.value?.hours.find((entry) => entry.hour === selectedHour.value) ?? null)
const detailState = computed(() => (data.value ? hourDetailState(data.value) : null))
const matrixRows = computed(() => (data.value ? data.value.matrix.slice(0, rowsShown.value).map((row) => ({ row, cells: rowCells(columns.value, row, data.value!.scope) })) : []))
const pivotAll = computed(() => (data.value && data.value.rankSlots !== null ? buildRankPivot(columns.value, data.value.rankSlots, data.value.scope) : []))
const pivotRows = computed(() => pivotAll.value.slice(0, rowsShown.value))
const focusedAsins = computed(() => new Set(data.value?.matrix.filter((row) => row.focused).map((row) => row.asin) ?? []))
const productsByAsin = computed(() => new Map(data.value?.matrix.map(row => [row.asin, row] as const)))
const hasPartial = computed(() => columns.value.some((column) => column.state === 'partial'))
watch([scope, topN], () => { rowsShown.value = MATRIX_STEP })

function resetView(): void { hour.value = null; page.value = 1; highlightAsin.value = null }
function chooseTarget(id: string): void { targetId.value = id; resetView() }
function chooseDate(value: string): void {
  if (targetId.value !== null) explicitDate.value = { ...explicitDate.value, [targetId.value]: value }
  resetView()
}
function chooseScope(value: AmzScope): void { scope.value = value; page.value = 1 }
function applyTopN(value: number | undefined | null): void {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1 || value > 100) { topNDraft.value = topN.value; return }
  topN.value = value
  page.value = 1
}
function chooseHour(value: number): void { hour.value = value; page.value = 1 }
function toggleHighlight(asin: string): void { highlightAsin.value = highlightAsin.value === asin ? null : asin }
function changePageSize(size: number): void { pageSize.value = size; page.value = 1 }
function reloadAll(): void { if (!loading.value) runsApi.reload() }
function followLatest(): void {
  if (targetId.value !== null) { const next = { ...explicitDate.value }; delete next[targetId.value]; explicitDate.value = next }
  resetView()
}
defineExpose({ refresh: reloadAll, loading, chooseTarget })

const scopeOptions = computed(() => AMZ_SCOPES.map((value) => ({ value, label: t(`amz.scope.${value}`) })))
const modeOptions = computed(() => [
  { value: 'asin', label: t('amz.kw.mode.asin') },
  { value: 'keyword', label: t('amz.kw.mode.keyword') },
])
const pinned = computed(() => (selection.value?.pinned ?? false) || hour.value !== null)
const latest = computed(() => runsApi.dates.value[0] ?? null)
const keywordTitle = computed(() => (target.value ? `“${target.value.keyword || target.value.name}”` : ''))
const alias = computed(() => (target.value && target.value.name !== '' && target.value.name !== target.value.keyword ? target.value.name : null))
</script>

<template>
  <div v-if="!suspended" class="kwd">
    <StateNotice v-if="targets.length === 0" kind="empty" :title="filtered ? t('amz.group.empty',{kind:t('amz.tab.keyword')}) : t('amz.targets.none')" :detail="filtered ? t('amz.group.all') : t('amz.targets.noneKeyword')" />
    <template v-else>
      <AmzKeywordPicker :targets="targets" :selected-id="targetId" @choose="chooseTarget" />

      <AmzDayDock :title="keywordTitle" :identity="alias" :site="target?.site ?? ''" :paused="target ? !target.enabled : false">
        <template #date>
          <AmzDatePicker :date="date" :pinned="pinned" :dates="runsApi.dates.value" :latest="latest" :disabled="runsApi.runs.value !== null && runsApi.dates.value.length === 0" @choose="chooseDate" @follow="followLatest" />
        </template>
        <template #switch><slot name="target-switch" :target="target" /></template>
        <template #footer>
          <AmzSegmented class="kwd__mode" :model-value="mode" :options="modeOptions" :label="t('amz.kw.mode.label')" hook="mode" @update:model-value="mode = $event as KeywordMode" />
          <span class="kwd__sep" aria-hidden="true" />
          <div class="kwd__field">
            <span class="kwd__label" aria-hidden="true">{{ t('amz.kw.scope') }}</span>
            <AmzSegmented :model-value="scope" :options="scopeOptions" :label="t('amz.kw.scope')" hook="scope" @update:model-value="chooseScope($event as AmzScope)" />
          </div>
          <label class="kwd__field">
            <span class="kwd__label">{{ t('amz.kw.topN') }}</span>
            <el-input-number v-model="topNDraft" class="kwd__topn" :min="1" :max="100" :step="1" :precision="0" controls-position="right" :aria-label="t('amz.kw.topN')" @change="applyTopN" />
          </label>
          <div class="kwd__end">
            <span v-if="readAt && data" class="kwd__read">{{ t('amz.refresh.readAt', { time: readAt }) }}</span>
            <el-button data-amz="refresh-keywords" :loading="loading" :disabled="loading" @click="reloadAll">{{ t('amz.run.reload') }}</el-button>
          </div>
        </template>
      </AmzDayDock>

      <AmzRequestState :phase="runsApi.request.phase.value" :error="runsApi.request.error.value" :has-data="runsApi.runs.value !== null" @retry="reloadAll">
        <template v-if="runsApi.runs.value && selection">
          <StateNotice v-if="date === null" kind="empty" :title="t('amz.kw.noRuns')" :detail="t('amz.kw.noRunsDetail')" />
          <AmzRequestState v-else :phase="keywords.phase.value" :error="keywords.error.value" :has-data="data !== null" @retry="keywords.retry">
            <div v-if="data" class="kwd__work">
              <ul v-if="data.warnings.length > 0" class="kwd__warn"><li v-for="(warning, index) in data.warnings" :key="index">{{ warning }}</li></ul>
              <p v-if="data.truncated" class="kwd__warn kwd__warn--solo" role="status">{{ t('amz.kw.truncated') }}</p>

              <section class="kwd__panel" :aria-label="t(mode === 'asin' ? 'amz.kw.mode.asin' : 'amz.kw.mode.keyword')">
                <AmzKeywordMatrix
                  v-if="mode === 'asin'"
                  :columns="columns"
                  :rows="matrixRows"
                  :total="data.matrix.length"
                  :selected-hour="selectedHour"
                  :highlight-asin="highlightAsin"
                  :scope="data.scope"
                  :top-n="topN"
                  :step="MATRIX_STEP"
                  :has-partial="hasPartial"
                  @hour="chooseHour"
                  @highlight="toggleHighlight"
                  @more="rowsShown += MATRIX_STEP"
                />
                <StateNotice v-else-if="data.rankSlots === null" kind="info" :title="t('amz.kw.pivot.unavailable')" />
                <AmzKeywordPivot
                  v-else
                  :columns="columns"
                  :rows="pivotRows"
                  :total="pivotAll.length"
                  :selected-hour="selectedHour"
                  :highlight-asin="highlightAsin"
                  :focused-asins="focusedAsins"
                  :products-by-asin="productsByAsin"
                  :scope="data.scope"
                  :step="MATRIX_STEP"
                  :has-partial="hasPartial"
                  @hour="chooseHour"
                  @highlight="toggleHighlight"
                  @more="rowsShown += MATRIX_STEP"
                />
              </section>

              <div v-if="detailState" class="kwd__panel">
                <AmzKeywordResults
                  :data="data"
                  :selected-hour="selectedHour"
                  :selected-entry="selectedEntry"
                  :detail-state="detailState"
                  :highlight-asin="highlightAsin"
                  :focused-asins="focusedAsins"
                  :loading="loading"
                  @update:page="page = $event"
                  @update:page-size="changePageSize"
                  @highlight="toggleHighlight"
                />
              </div>
            </div>
          </AmzRequestState>
        </template>
      </AmzRequestState>
    </template>
  </div>
</template>

<style scoped>
.kwd { display: flex; flex-direction: column; gap: 8px; min-width: 0; }
.kwd__mode :deep(.seg__opt) { min-height: 24px; padding: 0 11px; font-size: var(--yfn-fs-xs); font-weight: var(--yfn-fw-semibold); }
.kwd__mode :deep(.seg__opt[aria-checked="true"]) { background: var(--yfn-brand-600); color: var(--yfn-text-inverse); box-shadow: none; }
.kwd__sep { width: 1px; height: 18px; background: var(--yfn-border); }
.kwd__field { display: flex; align-items: center; gap: 6px; min-width: 0; }
.kwd__label { color: var(--yfn-text-secondary); font-size: var(--yfn-fs-xs); font-weight: var(--yfn-fw-medium); white-space: nowrap; }
.kwd__topn { width: 88px; }
.kwd__end { display: flex; align-items: center; gap: 8px; margin-left: auto; }
.kwd__end :deep(.el-button + .el-button) { margin-left: 0; }
.kwd__read { color: var(--yfn-text-muted); font-size: 11px; font-variant-numeric: tabular-nums; white-space: nowrap; }
.kwd__work { display: flex; flex-direction: column; gap: 8px; min-width: 0; }
.kwd__warn { margin: 0; padding: 5px 10px 5px 24px; border: 1px solid var(--yfn-warning-border); border-left: 3px solid var(--yfn-warning-600); border-radius: var(--yfn-radius-sm); background: var(--yfn-warning-50); color: var(--yfn-warning-600); font-size: var(--yfn-fs-xs); }
.kwd__warn--solo { padding-left: 10px; }
.kwd__panel { display: flex; flex-direction: column; gap: 8px; min-width: 0; padding: var(--yfn-panel-pad); background: var(--yfn-surface-panel); border: 1px solid var(--yfn-border); border-radius: var(--yfn-radius-panel); }
@media (max-width: 767px) {
  .kwd__panel { padding: var(--yfn-space-3); }
  .kwd__sep { display: none; }
  .kwd__end { margin-left: 0; }
}
</style>

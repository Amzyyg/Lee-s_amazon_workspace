<script setup lang="ts">
// Search terms report: raw rows or "Merge same words" aggregates (same word multiset, any order; no stemming), period
// comparison (selected / d7 / d14 / d30 columns over the SAME identities), page + whole-row selection, copy and the
// entry to the term inspector / removal simulation. The table only displays server data and sends identities.
import { computed } from 'vue'
import MetricValue from '../../../components/value/MetricValue.vue'
import { CAMPAIGN_METRICS, metricDef } from '../../../config/metrics'
import { t, type MessageKey } from '../../../i18n'
import { useAdsSelectionStore } from '../../../stores/adsSelection'
import type { CampaignTotals } from '../../../types/advertising'
import {
  REPORT_METRICS,
  TERM_WINDOW_IDS,
  WINDOW_METRIC_KEYS,
  type MatchKind,
  type TermAggregateRow,
  type TermReportRow,
  type TermWindowId,
  type WindowMetricKey,
  type WindowsState,
  type CampaignAddress,
  type DrillScope,
} from '../../../types/adsWorkflow'
import type { SortSpec } from '../../../types/common'
import { hasText } from '../adsFormat'
import CopyButton from '../../../components/value/CopyButton.vue'
import MatchChip from '../components/MatchChip.vue'
import MetricCell from '../components/MetricCell.vue'
import SortHead from '../components/SortHead.vue'
import TriCheck from '../components/TriCheck.vue'
import { aggregatePairs, detailCandidate, distinctLines, groupCount, pageCandidates, triState } from '../selection'
import SelectionTray from './SelectionTray.vue'
import { useTermTranslations } from '../../../composables/useTermTranslations'
import { useJevJudgements } from '../../../composables/useJevJudgements'
import TranslationTools from '../components/TranslationTools.vue'
import JevJudgementBar from './JevJudgementBar.vue'
import JevJudgementCell from './JevJudgementCell.vue'

const props = defineProps<{
  rows: TermReportRow[]
  translationDisabled?: boolean
  totals: CampaignTotals | null
  sort: SortSpec<string> | null
  aggregate: boolean
  compare: boolean
  windows: WindowsState
  shown: Record<TermWindowId, boolean>
  inspectKey: string | null
  simOpen: boolean
  address: CampaignAddress
  scope: DrillScope | null
  /** Detail-page revision (applied query re-run or finished reporting refresh): part of the JEV reset key. */
  revision: number
}>()
const emit = defineEmits<{
  sort: [value: SortSpec<string>]
  'update:aggregate': [value: boolean]
  'update:compare': [value: boolean]
  'update:shown': [value: Record<TermWindowId, boolean>]
  retryWindows: []
  inspect: [key: string | null]
  toggleSim: []
}>()

const store = useAdsSelectionStore()
const translation = useTermTranslations(() => props.translationDisabled ? [] : props.rows.map(row => row.rowKind === 'detail' ? row.searchTerm : row.displayQuery))

// JEV: page-scoped exact spellings (raw rows or every member spelling of an aggregated row), deduplicated. The
// composable aborts late responses and clears results whenever the page/scope signature changes.
const jevTerms = computed(() =>
  [...new Set(props.rows.flatMap((row) =>
    row.rowKind === 'detail' ? [row.searchTerm] : row.spellings.map((spelling) => spelling.query))
    .map((term) => (term ?? '').trim()).filter((term) => term.length > 0))])
const jev = useJevJudgements(() => ({
  scope: {
    address: props.address,
    adGroupId: props.scope?.adGroupId ?? null,
    targetFamily: props.scope?.target?.family ?? null,
    targetId: props.scope?.target?.id ?? null,
    asin: null,
    disabled: props.translationDisabled === true,
    signature: `${props.aggregate}|${props.compare}|${props.revision}|${props.rows.map((row) => row.stKey).join(',')}`,
  },
  terms: jevTerms.value,
}))

const PERIOD_LABEL: Record<TermWindowId, MessageKey> = {
  selected: 'ads.window.selected',
  d7: 'ads.window.d7',
  d14: 'ads.window.d14',
  d30: 'ads.window.d30',
}
const PERIOD_SHORT: Record<TermWindowId, MessageKey> = {
  selected: 'ads.window.selectedShort',
  d7: 'ads.window.d7Short',
  d14: 'ads.window.d14Short',
  d30: 'ads.window.d30Short',
}

const comparing = computed(() => props.compare)
const shownIds = computed(() => TERM_WINDOW_IDS.filter((id) => props.shown[id]))
const periods = computed(() => {
  const map: Partial<Record<TermWindowId, { start: string; end: string }>> = {}
  if (props.windows.status === 'ready') for (const p of props.windows.data.periods) map[p.key] = p
  return map
})
const windowData = computed(() => (props.windows.status === 'ready' ? props.windows.data : null))

const label = (field: (typeof REPORT_METRICS)[number]): string => t(metricDef(CAMPAIGN_METRICS, field).labelKey)
const windowLabel = (field: WindowMetricKey): string => field === 'adOrders' ? t('metric.orders') : t(metricDef(CAMPAIGN_METRICS, field).labelKey)
const formatOf = (field: WindowMetricKey) => metricDef(CAMPAIGN_METRICS, field).format

// In comparison mode a plain current-metric sort is shown on the selected-period column (same values).
const shownSort = computed<SortSpec<string> | null>(() => {
  const sort = props.sort
  if (!sort) return null
  return comparing.value && (WINDOW_METRIC_KEYS as readonly string[]).includes(sort.field) ? { field: `selected.${sort.field}`, direction: sort.direction } : sort
})
const hiddenSort = computed(() => {
  const sort = shownSort.value
  if (!sort) return false
  if (['text', 'targetText', 'matchKind', 'adGroupName'].includes(sort.field)) return false
  if (!comparing.value) return !(REPORT_METRICS as readonly string[]).includes(sort.field)
  const [period, metric] = sort.field.split('.')
  return !(period && metric && shownIds.value.includes(period as TermWindowId) && (WINDOW_METRIC_KEYS as readonly string[]).includes(metric))
})

// ---- selection ----
const selectedKeys = computed(() => store.termKeys)
const pageCands = computed(() => pageCandidates(props.rows))
const pageKeys = computed(() => pageCands.value.map((c) => c.key))
const pageState = computed(() => triState(pageKeys.value, selectedKeys.value))

function onPage(select: boolean): void {
  if (select) store.addTerms(pageCands.value)
  else store.removeTerms(pageKeys.value)
}
function rowPairs(row: TermAggregateRow) {
  return aggregatePairs(row)
}
function aggregateState(row: TermAggregateRow) {
  return triState(rowPairs(row).map((c) => c.key), selectedKeys.value)
}
function onAggregate(row: TermAggregateRow, select: boolean): void {
  const pairs = rowPairs(row)
  if (select) store.addTerms(pairs)
  else store.removeTerms(pairs.map((c) => c.key))
}
function detailPicked(row: Extract<TermReportRow, { rowKind: 'detail' }>): boolean {
  const c = detailCandidate(row)
  return c !== null && selectedKeys.value.has(c.key)
}
function onDetail(row: Extract<TermReportRow, { rowKind: 'detail' }>, select: boolean): void {
  const c = detailCandidate(row)
  if (!c) return
  if (select) store.addTerms([c])
  else store.removeTerms([c.key])
}
const copyLines = computed(() => distinctLines(store.terms.map((c) => c.query)))
const groups = computed(() => groupCount(store.terms))

function toggleInspect(key: string): void {
  emit('inspect', props.inspectKey === key ? null : key)
}
function togglePeriod(id: TermWindowId): void {
  emit('update:shown', { ...props.shown, [id]: !props.shown[id] })
}
const allShown = computed(() => TERM_WINDOW_IDS.every((id) => props.shown[id]))
const noneShown = computed(() => TERM_WINDOW_IDS.every((id) => !props.shown[id]))

function distinctValues(values: Array<string | null>): string[] {
  return [...new Set(values.filter(hasText))]
}
function aggregateMatch(row: TermAggregateRow): { kind: MatchKind; label: string | null; count: number } {
  const labels = distinctValues(row.targets.map((target) => target.matchLabel ?? target.matchType))
  return { kind: row.matchKind, label: labels.length === 1 ? labels[0]! : null, count: labels.length }
}
const total = computed(() => props.totals?.[0] ?? null)
const totalCols = computed(() => (comparing.value ? WINDOW_METRIC_KEYS.length * shownIds.value.length : REPORT_METRICS.length))
const emptyColspan = computed(() => 7 + totalCols.value)
</script>

<template>
  <div class="sp">
    <div class="ads-sheet__bar sp__bar">
      <div class="ads-sheet__bar-start">
        <span class="ads-toolgroup">
        <label class="sp__sw">
          <el-switch :model-value="aggregate" size="small" :aria-label="t('ads.terms.merge')" @update:model-value="emit('update:aggregate', Boolean($event))" />
          <span>{{ t('ads.terms.merge') }}</span>
          <el-tooltip :content="t('ads.terms.mergeHint')" placement="bottom"><span class="ads-sub" tabindex="0">?</span></el-tooltip>
        </label>
        <label class="sp__sw">
          <el-switch :model-value="compare" size="small" :aria-label="t('ads.terms.compare')" @update:model-value="emit('update:compare', Boolean($event))" />
          <span>{{ t('ads.terms.compare') }}</span>
          <el-tooltip :content="t('ads.terms.compareHint')" placement="bottom"><span class="ads-sub" tabindex="0">?</span></el-tooltip>
        </label>
        </span>
        <span class="ads-toolgroup">
          <JevJudgementBar :jev="jev" :terms="jevTerms" :disabled="translationDisabled === true"
            :disabled-reason="t('jev.error.stale')" />
        </span>
      </div>
      <div class="ads-sheet__bar-end">
        <span class="ads-toolgroup"><TranslationTools :translation="translation" :disabled="translationDisabled" /></span>
        <span class="ads-toolgroup">
        <SelectionTray
          :title="t('ads.terms.selected')"
          :count="store.terms.length"
          :group-count="groups"
          :lines="copyLines"
          :sim-open="simOpen"
          :sim-label="t('ads.terms.simulation')"
          :notice="store.termNotice"
          :empty-hint="t('ads.terms.emptyHint')"
          @open-sim="emit('toggleSim')"
          @clear="store.clearTerms()"
          @dismiss="store.dismissNotice('terms')"
        />
        </span>
      </div>
    </div>

    <div v-if="compare" class="sp__periods">
      <div class="sp__period-list" role="group" :aria-label="t('ads.window.showLabel')">
        <button v-for="id in TERM_WINDOW_IDS" :key="id" type="button" class="sp__period" :class="{ 'is-off': !shown[id] }" :aria-pressed="shown[id]" @click="togglePeriod(id)">
          <strong>{{ t(PERIOD_LABEL[id]) }}</strong>
          <span v-if="!shown[id]" class="ads-sub">{{ t('ads.window.hidden') }}</span>
          <span v-else-if="periods[id]" class="ads-sub yfn-num">{{ periods[id]!.start }} ~ {{ periods[id]!.end }}</span>
        </button>
        <el-button v-if="!allShown" size="small" @click="emit('update:shown', { selected: true, d7: true, d14: true, d30: true })">{{ t('ads.window.showAll') }}</el-button>
        <el-tooltip :content="t('ads.window.hint')" placement="bottom"><span class="ads-sub" tabindex="0">?</span></el-tooltip>
      </div>
      <span v-if="windows.status === 'loading'" class="ads-sub" role="status">{{ t('ads.window.loading') }}</span>
      <span v-if="windows.status === 'error'" class="ads-notice ads-notice--err" role="alert">
        {{ t('ads.window.failed') }} {{ windows.message }}
        <el-button size="small" @click="emit('retryWindows')">{{ t('state.retry') }}</el-button>
      </span>
      <span v-if="windowData && windowData.anchorDate" class="ads-sub">{{ t('ads.window.anchor', { date: windowData.anchorDate }) }}</span>
      <span v-if="noneShown" class="ads-notice" role="status">{{ t('ads.window.noneShown') }}</span>
    </div>
    <p v-if="hiddenSort && shownSort" class="ads-sub sp__readout" role="status">{{ t('ads.sort.readout', { field: shownSort.field, direction: shownSort.direction === 'asc' ? t('ads.sort.asc') : t('ads.sort.desc') }) }}</p>

    <div class="ads-scroll" tabindex="0" :aria-label="t('ads.report.region')">
      <table class="ads-table" :class="{ 'ads-table--comparison': comparing }">
        <thead>
          <tr>
            <th scope="col" :rowspan="comparing ? 2 : 1" class="sp__check"><TriCheck :state="pageState" :disabled="pageKeys.length === 0" :label="pageState === 'all' ? t('ads.select.pageOff') : t('ads.select.pageOn')" :title="pageKeys.length === 0 ? t('ads.select.pageNone') : undefined" @change="onPage" /></th>
            <SortHead field="text" :label="t('ads.col.searchTerm')" :sort="shownSort" textual :rowspan="comparing ? 2 : 1" @sort="emit('sort', $event)" />
            <SortHead field="targetText" :label="t('ads.col.target')" :sort="shownSort" textual :rowspan="comparing ? 2 : 1" @sort="emit('sort', $event)" />
            <SortHead field="matchKind" :label="t('ads.col.matchType')" :sort="shownSort" textual :rowspan="comparing ? 2 : 1" @sort="emit('sort', $event)" />
            <SortHead field="adGroupName" :label="t('ads.col.adGroup')" :sort="shownSort" textual :rowspan="comparing ? 2 : 1" @sort="emit('sort', $event)" />
            <th scope="col" :rowspan="comparing ? 2 : 1">{{ t('jev.column.semantic') }}</th>
            <th scope="col" :rowspan="comparing ? 2 : 1">{{ t('jev.column.data') }}</th>
            <template v-if="!comparing">
              <SortHead v-for="field in REPORT_METRICS" :key="field" :field="field" :label="label(field)" :sort="shownSort" @sort="emit('sort', $event)" />
            </template>
            <template v-else>
              <th v-for="(metric, metricIndex) in WINDOW_METRIC_KEYS" :key="metric" scope="colgroup" :colspan="Math.max(1, shownIds.length)" class="ads-num sp__metric-head ads-period-start" :class="{ 'sp__metric-head--alt': metricIndex % 2 === 1 }">{{ windowLabel(metric) }}</th>
            </template>
          </tr>
          <tr v-if="comparing">
            <template v-for="(metric, metricIndex) in WINDOW_METRIC_KEYS" :key="metric">
              <SortHead v-for="(id, idIndex) in shownIds" :key="`${id}.${metric}`" :field="`${id}.${metric}`" :label="t(PERIOD_SHORT[id])" :title="`${t(PERIOD_LABEL[id])} ${windowLabel(metric)}${periods[id] ? ` ${periods[id]!.start} ~ ${periods[id]!.end}` : ''}`" :sort="shownSort" :class="{ 'ads-period-start': idIndex === 0, 'sp__metric-head--alt': metricIndex % 2 === 1 }" @sort="emit('sort', $event)" />
            </template>
          </tr>
        </thead>
        <tbody>
          <tr v-if="rows.length === 0"><td :colspan="emptyColspan" class="ads-empty">{{ t('ads.report.empty') }}</td></tr>
          <template v-for="row in rows" :key="row.stKey">
            <tr v-if="row.rowKind === 'detail'" :class="{ 'is-picked': detailPicked(row) }">
              <td class="sp__check">
                <TriCheck :state="detailPicked(row) ? 'all' : 'none'" :disabled="detailCandidate(row) === null" :label="`${t('ads.terms.addToSim')} ${row.searchTerm ?? '—'}`" :title="detailCandidate(row) === null ? (hasText(row.adGroupId) ? t('ads.terms.noText') : t('ads.terms.noGroup')) : undefined" @change="onDetail(row, $event)" />
              </td>
              <td>
                <div class="ads-copyline">
                  <button type="button" class="ads-link-btn ads-copyline__text" :class="{ 'is-active': inspectKey === row.stKey }" :aria-expanded="inspectKey === row.stKey" :title="row.searchTerm ?? undefined" @click="toggleInspect(row.stKey)">
                    <span v-if="hasText(row.searchTerm)" class="ads-clip">{{ row.searchTerm }}</span><span v-else class="ads-dash">&mdash;</span>
                  </button>
                  <CopyButton v-if="hasText(row.searchTerm)" :text="row.searchTerm" :label="row.searchTerm" icon />
                </div>
                <div v-if="translation.text(row.searchTerm)" class="ads-sub ads-wrap" :aria-label="t('translate.chinese')">{{ translation.text(row.searchTerm) }}</div>
              </td>
              <td><span v-if="hasText(row.targetText)" class="ads-clip" :title="row.targetText">{{ row.targetText }}</span><span v-else class="ads-dash">&mdash;</span></td>
              <td><MatchChip :kind="row.matchKind" :label="row.matchLabel" :raw="row.matchType" /></td>
              <td><span v-if="hasText(row.adGroupName ?? row.adGroupId)" class="ads-clip" :title="[row.adGroupName, row.adGroupId ? `ID ${row.adGroupId}` : null].filter(Boolean).join(' · ') || undefined">{{ row.adGroupName ?? row.adGroupId }}</span><span v-else class="ads-dash">&mdash;</span></td>
              <td class="jev-cell">
                <JevJudgementCell kind="semantic" :terms="[row.searchTerm]" :results="jev.state.results"
                  :attribution="jev.state.last?.attribution ?? null" />
              </td>
              <td class="jev-cell">
                <JevJudgementCell kind="data" :terms="[row.searchTerm]" :results="jev.state.results"
                  :attribution="jev.state.last?.attribution ?? null" />
              </td>
              <template v-if="!comparing">
                <td v-for="field in REPORT_METRICS" :key="field" class="ads-num"><MetricCell :field="field" :metric="row.metrics[field]" /></td>
              </template>
              <template v-else>
                <template v-for="metric in WINDOW_METRIC_KEYS" :key="metric">
                  <td v-for="(id, idIndex) in shownIds" :key="`${id}.${metric}`" class="ads-num" :class="{ 'ads-period-start': idIndex === 0 }">
                    <template v-if="windows.status === 'ready'">
                      <MetricValue v-if="windows.data.rows[row.stKey]?.[id]?.state === 'present'" :metric="windows.data.rows[row.stKey]?.[id]?.metrics?.[metric]" :format="formatOf(metric)" />
                      <span v-else-if="windows.data.rows[row.stKey]?.[id]?.state === 'noRecord'" class="sp__nr" :title="t('ads.window.noRecordHint')">{{ t('ads.window.noRecord') }}</span>
                      <span v-else-if="windows.data.rows[row.stKey]?.[id]?.state === 'uncovered'" class="sp__un" :title="t('ads.window.uncoveredHint')">{{ t('ads.window.uncovered') }}</span>
                      <span v-else class="ads-dash">&mdash;</span>
                    </template>
                    <span v-else class="ads-dash">&hellip;</span>
                  </td>
                </template>
              </template>
            </tr>
            <tr v-else :class="{ 'is-picked': aggregateState(row) !== 'none' }">
              <td class="sp__check">
                <TriCheck :state="aggregateState(row)" :disabled="rowPairs(row).length === 0" :label="`${aggregateState(row) === 'all' ? t('ads.select.rowOff') : t('ads.select.rowOn')}: ${row.displayQuery}`" :title="rowPairs(row).length > 0 ? t('ads.select.rowPairs', { count: rowPairs(row).length }) : t('ads.terms.noGroup')" @change="onAggregate(row, $event)" />
              </td>
              <td>
                <div class="ads-copyline">
                  <button type="button" class="ads-link-btn ads-copyline__text" :class="{ 'is-active': inspectKey === row.stKey }" :aria-expanded="inspectKey === row.stKey" :title="row.spellings.map((s) => s.query).join(' | ')" @click="toggleInspect(row.stKey)">
                    <span class="ads-clip">{{ row.displayQuery }}</span>
                  </button>
                  <CopyButton v-if="row.spellings.length > 0" :text="row.spellings.map((s) => s.query).join('\n')" :label="row.displayQuery" icon />
                  <span v-if="row.spellings.length > 1" class="ads-chip ads-chip--info" :title="row.spellings.map((s) => s.query).join(' | ')">{{ t('ads.terms.spellings', { count: row.spellings.length }) }}</span>
                </div>
                <div v-if="translation.text(row.displayQuery)" class="ads-sub ads-wrap" :aria-label="t('translate.chinese')">{{ translation.text(row.displayQuery) }}</div>
              </td>
              <td>
                <span v-if="row.targets.length === 1" class="ads-clip" :title="row.targets[0]!.text ?? undefined">{{ row.targets[0]!.text ?? '—' }}</span>
                <span v-else-if="row.targets.length > 1" class="ads-chip" :title="distinctValues(row.targets.map((x) => x.text)).join(', ')">{{ t('ads.terms.targetsCount', { count: row.targets.length }) }}</span>
                <span v-else class="ads-dash">&mdash;</span>
              </td>
              <td>
                <MatchChip :kind="aggregateMatch(row).kind" :label="aggregateMatch(row).label" />
                <span v-if="aggregateMatch(row).count > 1" class="ads-sub">{{ t('ads.terms.matchTypes', { count: aggregateMatch(row).count }) }}</span>
              </td>
              <td>
                <span v-if="row.groups.length === 1" class="ads-clip" :title="row.groups[0]!.adGroupName ?? row.groups[0]!.adGroupId ?? undefined">{{ row.groups[0]!.adGroupName ?? row.groups[0]!.adGroupId ?? '—' }}</span>
                <span v-else-if="row.groups.length > 1" class="ads-chip" :title="row.groups.map((g) => g.adGroupName ?? g.adGroupId ?? '—').join(', ')">{{ t('ads.terms.groupsCount', { count: row.groups.length }) }}</span>
                <span v-else class="ads-dash">&mdash;</span>
              </td>
              <td class="jev-cell">
                <JevJudgementCell kind="semantic" :terms="row.spellings.map((spelling) => spelling.query)"
                  :results="jev.state.results" :attribution="jev.state.last?.attribution ?? null" />
              </td>
              <td class="jev-cell">
                <JevJudgementCell kind="data" :terms="row.spellings.map((spelling) => spelling.query)"
                  :results="jev.state.results" :attribution="jev.state.last?.attribution ?? null" />
              </td>
              <template v-if="!comparing">
                <td v-for="field in REPORT_METRICS" :key="field" class="ads-num"><MetricCell :field="field" :metric="row.metrics[field]" /></td>
              </template>
              <template v-else>
                <template v-for="metric in WINDOW_METRIC_KEYS" :key="metric">
                  <td v-for="(id, idIndex) in shownIds" :key="`${id}.${metric}`" class="ads-num" :class="{ 'ads-period-start': idIndex === 0 }">
                    <template v-if="windows.status === 'ready'">
                      <MetricValue v-if="windows.data.rows[row.stKey]?.[id]?.state === 'present'" :metric="windows.data.rows[row.stKey]?.[id]?.metrics?.[metric]" :format="formatOf(metric)" />
                      <span v-else-if="windows.data.rows[row.stKey]?.[id]?.state === 'noRecord'" class="sp__nr" :title="t('ads.window.noRecordHint')">{{ t('ads.window.noRecord') }}</span>
                      <span v-else-if="windows.data.rows[row.stKey]?.[id]?.state === 'uncovered'" class="sp__un" :title="t('ads.window.uncoveredHint')">{{ t('ads.window.uncovered') }}</span>
                      <span v-else class="ads-dash">&mdash;</span>
                    </template>
                    <span v-else class="ads-dash">&hellip;</span>
                  </td>
                </template>
              </template>
            </tr>
          </template>
        </tbody>
        <tfoot v-if="rows.length > 0">
          <tr>
            <th scope="row" colspan="7">
              {{ t('ads.total.title') }}
              <span class="ads-sub">{{ t('ads.total.reportHint') }}<template v-if="total?.currency"> · {{ total.currency }}</template></span>
            </th>
            <template v-if="!comparing">
              <td v-for="field in REPORT_METRICS" :key="field" class="ads-num">
                <MetricCell v-if="total" :field="field" :metric="total.metrics[field]" />
                <span v-else class="ads-dash">&mdash;</span>
              </td>
            </template>
            <template v-else>
              <template v-for="metric in WINDOW_METRIC_KEYS" :key="metric">
                <td v-for="(id, idIndex) in shownIds" :key="`${id}.${metric}`" class="ads-num" :class="{ 'ads-period-start': idIndex === 0 }">
                  <template v-if="windows.status === 'ready'">
                    <MetricValue v-if="windows.data.totals[id]?.state === 'present'" :metric="windows.data.totals[id]?.metrics?.[metric]" :format="formatOf(metric)" />
                    <span v-else-if="windows.data.totals[id]?.state === 'noRecord'" class="sp__nr">{{ t('ads.window.noRecord') }}</span>
                    <span v-else-if="windows.data.totals[id]?.state === 'uncovered'" class="sp__un">{{ t('ads.window.uncovered') }}</span>
                    <span v-else class="ads-dash">&mdash;</span>
                  </template>
                  <span v-else class="ads-dash">&hellip;</span>
                </td>
              </template>
            </template>
          </tr>
        </tfoot>
      </table>
    </div>
  </div>
</template>

<style scoped>
/* Report command strip (white, under the panel head): view toggles | paid JEV action ... translation | selection. */
.sp__bar {
  min-height: 34px;
  background: var(--yfn-surface-panel);
  border-bottom-color: var(--yfn-border);
}

.sp__sw {
  display: inline-flex;
  align-items: center;
  gap: var(--yfn-space-1);
  font-size: var(--yfn-fs-sm);
  color: var(--yfn-text-secondary);
  white-space: nowrap;
}

.sp__check {
  width: 32px;
}

.sp__periods {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--yfn-space-1) var(--yfn-space-3);
  min-height: 32px;
  padding: 3px var(--yfn-bar-px);
  border-bottom: 1px solid var(--yfn-border);
  background: var(--yfn-surface-subtle);
}

.sp__period-list {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--yfn-space-1) var(--yfn-space-2);
}

/* One line per period chip: name, then its dates (was a stacked two-line card). */
.sp__period {
  display: inline-flex;
  flex-direction: row;
  align-items: baseline;
  gap: var(--yfn-space-2);
  padding: 1px var(--yfn-space-2);
  border: 1px solid var(--yfn-brand-200);
  border-radius: var(--yfn-radius-sm);
  background: var(--yfn-period-head-bg);
  color: var(--yfn-period-head-fg);
  font: inherit;
  font-size: var(--yfn-fs-sm);
  cursor: pointer;
}

.sp__period:focus-visible {
  outline: none;
  box-shadow: var(--yfn-focus-ring);
}

.sp__period.is-off {
  border-color: var(--yfn-border-strong);
  background: var(--yfn-surface-panel);
  color: var(--yfn-text-muted);
}

.sp__nr {
  padding: 0 4px;
  border: 1px dashed var(--yfn-vs-norecord-border);
  border-radius: var(--yfn-radius-sm);
  color: var(--yfn-vs-norecord-fg);
  font-size: var(--yfn-fs-xs);
  white-space: nowrap;
}

.sp__un {
  padding: 0 4px;
  border-radius: var(--yfn-radius-sm);
  background: var(--yfn-vs-uncovered-bg);
  color: var(--yfn-vs-uncovered-fg);
  font-size: var(--yfn-fs-xs);
  white-space: nowrap;
}

.sp__readout {
  margin: 0;
  padding: 2px var(--yfn-space-3);
}
</style>

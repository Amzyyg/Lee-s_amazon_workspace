<script setup lang="ts">
// FBA shipment transit time visual analytics workspace.
// One GET /fba-transit per applied query; the server computes both trailing-window summaries (30d and 60d) over all
// valid shipments, while the detail table is one page of the selected window. Only the applied query requests data (the
// draft never does), a newer request aborts the older one (useRequest), and an error stays visible: there is no mock or
// substitute data.
// Visual architecture:
//   1. Scope filter bar (receipt end date, region, mode, draft/apply/discard/reset).
//   2. Primary visual analytics overview:
//      - Interactive regional lane card strip (UK / EU × Truck / Rail / Sea) showing both 30d and 60d exact figures and
//        allowing click/keyboard/hover lane focus without firing a new request or faking whole-scope detail filtering.
//      - Full-width, prominently scaled grouped horizontal ECharts bar chart comparing trailing 30d vs 60d average
//        transit days and shipment sample counts across returned region × mode lanes.
//      - Companion exact-number matrix drawer so exact figures and date ranges remain directly reachable without
//        clumsily duplicating or crowding the main chart side-by-side.
//   3. Shipment verification section: houses the independent 30d/60d detail window switch (which updates only the
//      applied window + page=1 while preserving any unapplied draft filter edits), the data-quality accounting strip
//      (received, counted, excluded, no receipt date), and the paged received-shipment detail table.
import { computed, ref, useId, watch } from 'vue'
import { ApiError } from '../../api/http'
import { fetchFbaTransit } from '../../api/fbaTransit'
import InfoTip from '../../components/value/InfoTip.vue'
import PageFrame from '../../components/layout/PageFrame.vue'
import DataState from '../../components/state/DataState.vue'
import StateNotice from '../../components/state/StateNotice.vue'
import TablePager from '../../components/table/TablePager.vue'
import { vTableViewport } from '../../components/table/tableViewport'
import { useQueryState } from '../../composables/useQueryState'
import { useRequest } from '../../composables/useRequest'
import { t } from '../../i18n'
import { TRANSIT_PAGE_SIZES, TRANSIT_WINDOWS, type TransitQuery, type TransitSummaryRow, type TransitWindow } from '../../types/fbaTransit'
import { formatCount } from '../../utils/format'
import { isResultStale } from '../../utils/stale'
import { fbaTransitCodec, windowStart } from './fbaTransitCodec'
import { averageText, countText, laneKey, orderTransitSummary } from './transitChart'
import TransitDetailTable from './TransitDetailTable.vue'
import TransitFilterBar from './TransitFilterBar.vue'
import TransitSummaryChart from './TransitSummaryChart.vue'
import TransitSummaryTable from './TransitSummaryTable.vue'
import './fbaTransit.css'

const qs = useQueryState(fbaTransitCodec)
const applied = computed(() => qs.applied.value)
const request = useRequest(fetchFbaTransit)
const windowLabelId = `${useId()}-detail-window`

// Non-query lane focus (pinned by click/keyboard or transient hover) so the chart, lane cards, summary matrix and
// current-page detail rows highlight in unison without triggering a server round-trip.
const pinnedLane = ref<string | null>(null)
const hoveredLane = ref<string | null>(null)
const focusedLane = computed<string | null>(() => hoveredLane.value ?? pinnedLane.value)

function togglePinnedLane(key: string): void {
  pinnedLane.value = pinnedLane.value === key ? null : key
}

function setHoverLane(key: string | null): void {
  hoveredLane.value = key
}

// useQueryState replaces draft with applied asynchronously when route.query updates after patchApplied.
// Carry any dirty filter draft across an expected detail-only transition (windowDays / page / pageSize)
// and restore it in the applied watcher only when applied reaches that exact target query.
let pendingDraftCarry: { expectedApplied: TransitQuery; draft: TransitQuery } | null = null

function sameTransitQuery(a: TransitQuery, b: TransitQuery): boolean {
  return (
    a.endDate === b.endDate &&
    a.region === b.region &&
    a.mode === b.mode &&
    a.windowDays === b.windowDays &&
    a.page === b.page &&
    a.pageSize === b.pageSize
  )
}

function patchAppliedPreservingDraft(patch: Partial<TransitQuery>): void {
  const nextApplied: TransitQuery = { ...applied.value, ...patch }
  if (qs.isDirty.value && !sameTransitQuery(nextApplied, applied.value) && fbaTransitCodec.validate(nextApplied).length === 0) {
    pendingDraftCarry = {
      expectedApplied: nextApplied,
      draft: { ...qs.draft.value, ...patch },
    }
  } else {
    pendingDraftCarry = null
  }
  qs.patchApplied(patch)
}

watch(
  [() => JSON.stringify(applied.value), qs.revision],
  () => {
    if (pendingDraftCarry !== null) {
      const carry = pendingDraftCarry
      pendingDraftCarry = null
      if (sameTransitQuery(applied.value, carry.expectedApplied)) {
        qs.draft.value = { ...carry.draft }
      }
    }
    void request.run({ ...applied.value })
  },
  { immediate: true },
)

const data = computed(() => request.data.value)
const loading = computed(() => request.phase.value === 'loading')
const stale = computed(() => qs.isDirty.value || isResultStale(request.phase.value, request.dataParams.value, applied.value))

const orderedSummary = computed<TransitSummaryRow[]>(() =>
  data.value === null ? [] : orderTransitSummary(data.value.summary),
)

watch(orderedSummary, (rows) => {
  if (pinnedLane.value !== null && !rows.some((row) => laneKey(row) === pinnedLane.value)) {
    pinnedLane.value = null
  }
})

/**
 * The DataState detail line shows `error.reason`, which is server text. A missing processed schema (503/501) and a
 * rejected query (400) are replaced by fixed localized messages; other errors keep the generic state wording.
 */
const shownError = computed<ApiError | null>(() => {
  const error = request.error.value
  if (error === null) return null
  if (error.kind === 'unavailable') return new ApiError('unavailable', error.message, error.status, t('fbaTransit.error.notEnabled'))
  if (error.kind === 'http' && error.status === 400) return new ApiError('http', error.message, error.status, t('fbaTransit.error.badQuery'))
  return error
})

function patchDraft(value: Partial<TransitQuery>): void {
  qs.draft.value = { ...qs.draft.value, ...value }
}

/**
 * Switching the 30/60-day detail window applies immediately to the detail query (`windowDays`, `page: 1`) while
 * preserving any unapplied draft edits on `endDate`, `region` or `mode`.
 */
function setDetailWindow(value: string | number | boolean | undefined): void {
  const windowDays = value as TransitWindow
  if (!TRANSIT_WINDOWS.includes(windowDays)) return
  patchAppliedPreservingDraft({ windowDays, page: 1 })
}

function setPage(page: number): void {
  patchAppliedPreservingDraft({ page })
}

function setPageSize(pageSize: number): void {
  patchAppliedPreservingDraft({ pageSize, page: 1 })
}

/** The window shown in the detail table is the one the server answered, not the draft control. */
const echo = computed(() => request.data.value?.queryEcho ?? null)
const detailRange = computed(() => (echo.value === null ? '' : `${windowStart(echo.value.endDate, echo.value.windowDays)} ~ ${echo.value.endDate}`))

const noProcessedData = computed(() => data.value?.warnings.includes('noProcessedData') ?? false)
const unknownWarnings = computed(() => (data.value?.warnings ?? []).filter((code) => code !== 'noProcessedData' && code !== 'observedCoverage'))

function count(value: number): string {
  return formatCount(value) ?? String(value)
}
</script>

<template>
  <el-config-provider size="small">
    <PageFrame dense layout="analysis" :title="t('nav.fbaTransit')">
      <template #query>
        <TransitFilterBar
          :draft="qs.draft.value"
          :dirty="qs.isDirty.value"
          :issues="qs.issues.value"
          :loading="loading"
          @patch="patchDraft"
          @apply="qs.apply"
          @discard="qs.discard"
          @reset="qs.reset"
        />
      </template>

      <div class="ft">
        <DataState
          :phase="request.phase.value"
          :error="shownError"
          :has-data="data !== null"
          :is-empty="false"
          :meta="null"
          :stale="stale"
          @retry="request.retry"
        >
          <template v-if="data !== null && echo !== null">
            <div class="ft-stack">
              <StateNotice
                v-if="noProcessedData"
                kind="partial"
                variant="banner"
                :title="t('fbaTransit.warning.noProcessedData')"
                :detail="t('fbaTransit.warning.noProcessedDataDetail')"
              />
              <StateNotice
                v-for="code in unknownWarnings"
                :key="code"
                kind="info"
                variant="banner"
                :title="t('fbaTransit.warning.other', { code })"
              />

              <section class="ft-block ft-panel ft-overview" :aria-label="t('fbaTransit.summary.title')">
                <div class="ft-block__head">
                  <h2 class="ft-block__title">{{ t('fbaTransit.summary.title') }}</h2>
                  <InfoTip :text="t('fbaTransit.summary.basis')" />
                </div>

                <div class="ft-overview__stage">
                  <div v-if="orderedSummary.length > 0" class="ft-lanes" role="list" :aria-label="t('fbaTransit.summary.title')">
                    <button
                      v-for="lane in orderedSummary"
                      :key="laneKey(lane)"
                      type="button"
                      class="ft-lane-card"
                      :class="[
                        `ft-lane-card--${lane.region}`,
                        {
                          'ft-lane-card--active': focusedLane === laneKey(lane),
                          'ft-lane-card--pinned': pinnedLane === laneKey(lane),
                          'ft-lane-card--dim': focusedLane !== null && focusedLane !== laneKey(lane),
                        },
                      ]"
                      :aria-pressed="pinnedLane === laneKey(lane)"
                      @click="togglePinnedLane(laneKey(lane))"
                      @mouseenter="setHoverLane(laneKey(lane))"
                      @mouseleave="setHoverLane(null)"
                      @focus="setHoverLane(laneKey(lane))"
                      @blur="setHoverLane(null)"
                    >
                      <div class="ft-lane-card__head">
                        <span class="ft-lane-card__region" :class="`ft-lane-card__region--${lane.region}`">
                          {{ t(`fbaTransit.region.${lane.region}`) }}
                        </span>
                        <span class="ft-lane-card__mode">{{ t(`fbaTransit.mode.${lane.mode}`) }}</span>
                      </div>

                      <div class="ft-lane-card__windows">
                        <div class="ft-lane-card__win" :class="{ 'ft-lane-card__win--on': echo.windowDays === 30 }">
                          <span class="ft-lane-card__wlabel">
                            <span class="ft-win-dot ft-win-dot--30" aria-hidden="true" />
                            {{ t('fbaTransit.window.30') }}
                          </span>
                          <span class="ft-lane-card__val yfn-num">
                            <template v-if="averageText(lane.days30) !== null">
                              {{ averageText(lane.days30) }} <small>{{ t('fbaTransit.unit.days') }}</small>
                            </template>
                            <span v-else class="ft-dash" :title="t('fbaTransit.noSample')">&mdash;</span>
                          </span>
                          <span class="ft-lane-card__cnt yfn-num">{{ t('fbaTransit.lane.samples', { count: countText(lane.days30) }) }}</span>
                        </div>

                        <div class="ft-lane-card__win" :class="{ 'ft-lane-card__win--on': echo.windowDays === 60 }">
                          <span class="ft-lane-card__wlabel">
                            <span class="ft-win-dot ft-win-dot--60" aria-hidden="true" />
                            {{ t('fbaTransit.window.60') }}
                          </span>
                          <span class="ft-lane-card__val yfn-num">
                            <template v-if="averageText(lane.days60) !== null">
                              {{ averageText(lane.days60) }} <small>{{ t('fbaTransit.unit.days') }}</small>
                            </template>
                            <span v-else class="ft-dash" :title="t('fbaTransit.noSample')">&mdash;</span>
                          </span>
                          <span class="ft-lane-card__cnt yfn-num">{{ t('fbaTransit.lane.samples', { count: countText(lane.days60) }) }}</span>
                        </div>
                      </div>
                    </button>
                  </div>

                  <div class="ft-overview__visual">
                    <TransitSummaryChart
                      :summary="data.summary"
                      :active-window="echo.windowDays"
                      :focused-lane="focusedLane"
                      @pick-lane="togglePinnedLane"
                    />
                    <p class="ft-overview__note">{{ t('fbaTransit.chart.reading') }}</p>
                  </div>

                  <details class="ft-overview__matrix">
                    <summary class="ft-matrix-toggle">
                      <span class="ft-matrix-toggle__lead">
                        <span class="ft-matrix-toggle__chev" aria-hidden="true" />
                        <span class="ft-matrix-toggle__title">{{ t('fbaTransit.summary.caption') }}</span>
                      </span>
                      <span class="ft-matrix-toggle__ranges yfn-num">
                        {{ t('fbaTransit.window.30') }}: {{ windowStart(echo.endDate, 30) }} ~ {{ echo.endDate }}
                        &middot;
                        {{ t('fbaTransit.window.60') }}: {{ windowStart(echo.endDate, 60) }} ~ {{ echo.endDate }}
                      </span>
                    </summary>
                    <div class="ft-matrix-body">
                      <TransitSummaryTable
                        :summary="data.summary"
                        :end-date="echo.endDate"
                        :active-window="echo.windowDays"
                        :focused-lane="focusedLane"
                        @hover-lane="setHoverLane"
                        @pick-lane="togglePinnedLane"
                      />
                    </div>
                  </details>
                </div>
              </section>

              <section v-table-viewport class="ft-block ft-panel ft-detail" :aria-label="t('fbaTransit.detail.section')">
                <div class="ft-block__head ft-detail-heading">
                  <div class="ft-detail-heading__main">
                    <h2 class="ft-block__title">{{ t('fbaTransit.detail.title', { days: echo.windowDays }) }}</h2>
                    <span class="ft-badge yfn-num">{{ detailRange }}</span>
                  </div>

                  <div class="ft-detail-heading__controls">
                    <div class="ft-f ft-f--window">
                      <span :id="windowLabelId" class="ft-f__l">{{ t('fbaTransit.filter.window') }}</span>
                      <el-radio-group
                        :model-value="applied.windowDays"
                        :aria-labelledby="windowLabelId"
                        :disabled="loading"
                        @update:model-value="setDetailWindow"
                      >
                        <el-radio-button v-for="entry in TRANSIT_WINDOWS" :key="entry" :value="entry">
                          {{ t(`fbaTransit.window.${entry}`) }}
                        </el-radio-button>
                      </el-radio-group>
                      <el-tooltip :content="t('fbaTransit.filter.windowHint')" placement="bottom">
                        <span class="ft-f__why" tabindex="0" role="note">
                          <span aria-hidden="true">i</span>
                          <span class="yfn-sr-only">{{ t('fbaTransit.filter.windowHint') }}</span>
                        </span>
                      </el-tooltip>
                    </div>
                  </div>
                </div>

                <div class="ft-quality-strip">
                  <span class="ft-note yfn-num">
                    {{ t('fbaTransit.quality.line', { received: count(data.quality.receivedCount), valid: count(data.quality.validCount), excluded: count(data.quality.excludedCount) }) }}
                  </span>
                  <el-tooltip :content="t('fbaTransit.quality.missingReceivedHint')" placement="bottom">
                    <span class="ft-note ft-dash yfn-num" tabindex="0">
                      {{ t('fbaTransit.quality.missingReceived', { count: count(data.quality.missingReceivedCount) }) }}
                    </span>
                  </el-tooltip>
                </div>

                <div v-if="data.rows.length === 0" class="ft-empty-wrap">
                  <StateNotice
                    kind="empty"
                    variant="banner"
                    :title="t('fbaTransit.detail.empty')"
                    :detail="t('fbaTransit.detail.emptyDetail')"
                  />
                </div>
                <TransitDetailTable v-else :rows="data.rows" :focused-lane="focusedLane" />

                <div class="ft-foot">
                  <TablePager
                    :page="applied.page"
                    :page-size="applied.pageSize"
                    :count="data.total"
                    :rows-on-page="data.rows.length"
                    :page-sizes="TRANSIT_PAGE_SIZES"
                    :disabled="loading"
                    @update:page="setPage"
                    @update:page-size="setPageSize"
                  />
                </div>
              </section>
            </div>
          </template>
        </DataState>
      </div>
    </PageFrame>
  </el-config-provider>
</template>

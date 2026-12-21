<script setup lang="ts">
import { computed, defineAsyncComponent, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import { ElPopconfirm as epPopconfirm } from 'element-plus/es/components/popconfirm/index'
import { fetchMonitor, fetchRanks, fetchRefreshRun, isRunFinished, saveMonitor, clearMonitor, startRefresh, RANK_POSITIONS, MONITOR_PROVIDERS, type MonitorProvider, type MonitorState, type RankMatrix, type RankPosition, type RankPoint, type RefreshRun } from '../../../api/keywordMonitoring'
import { NATURAL_GAP_POLICY } from '../../../api/keywordMonitoring'
import { toApiError } from '../../../api/http'
import type { ScopeRef, SiteCode } from '../../../types/operations'
import { t } from '../../../i18n'
import { registerLocalElementPlus } from '../../../plugins/elementPlus'
import { dateBefore, lines, matrixRows } from './rankMatrix'
import { allState, columnState, normalizeKeywords, pairCounts, pairRows, rowState, selectedPairs, selectionFromPairs, setAll, setColumn, setPair, setRow } from './pairSelection'
import InfoTip from '../../../components/value/InfoTip.vue'
import { EXPORT_DATE_PRESETS, exportRange, type ExportDatePreset } from './rankExportRange'
import type { KeywordExportRequest } from './rankExport'
import 'element-plus/theme-chalk/el-popconfirm.css'

registerLocalElementPlus(epPopconfirm)

// The dialog, the export transport (./rankExport) and the PNG renderer (./rankExportPng) load only when an export opens.
const KeywordExportDialog = defineAsyncComponent(() => import('./KeywordExportDialog.vue'))

const POLL_MS = 15_000
const props = defineProps<{ scope: ScopeRef; projectName?: string; projectSiteCodes?: SiteCode[] }>()
const state = shallowRef<MonitorState | null>(null)
const matrix = shallowRef<RankMatrix | null>(null)
const keyword = ref('')
const position = ref<RankPosition>('or')
/** auto = no explicit dates (server default lookback; the date inputs show the span that really has data); custom = start/end below. */
const rangeMode = ref<'auto' | 'custom'>('auto')
const start = ref('')
const end = ref('')
const loading = ref(false)
const querying = ref(false)
const saving = ref(false)
const error = ref('')
const queryError = ref('')
const writeError = ref('')
const settingsOpen = ref(false)
const asinText = ref('')
const keywordText = ref('')
const enabled = ref(false)
const draftProvider = ref<MonitorProvider>('sorftime-legacy')
const selected = ref<ReadonlySet<string>>(new Set())
const alive = new AbortController()
let queryController: AbortController | null = null
const exportAllKeywords = ref(true)
const exportPreset = ref<ExportDatePreset>('current')
const exportDateLabel = computed(() => {
  if (!state.value) return ''
  try {
    const range = exportRange(rangeMode.value, start.value, end.value, state.value.businessDate, exportPreset.value)
    return `${range.from} — ${range.to}`
  } catch { return t('km.rangeError') }
})
const exportRequest = shallowRef<KeywordExportRequest | null>(null)
function openExport(allSites = false) {
  if (!state.value || loading.value || saving.value || exportRequest.value) return
  exportRequest.value = { scope: { ...props.scope }, projectName: props.projectName ?? props.scope.projectId,
    position: position.value, allKeywords: allSites || exportAllKeywords.value, keyword: keyword.value,
    rangeMode: rangeMode.value, startDate: start.value, endDate: end.value, datePreset: exportPreset.value,
    siteCodes: allSites ? [...(props.projectSiteCodes ?? [props.scope.siteCode])] : undefined }
}
watch([() => props.scope.projectId, () => props.scope.siteCode, () => props.projectSiteCodes?.join(','), position, keyword, rangeMode, start, end, exportPreset], () => {
  exportRequest.value = null
}, { flush: 'sync' })

// ---------------------------------------------------------------- immediate collection ("Fetch now")
const activeRun = shallowRef<RefreshRun | null>(null)
const runWarnings = ref<string[]>([])
const starting = ref(false)
/** The start request got no clear answer: nothing is resent until the current state has been read again. */
const outcomeUnknown = ref(false)
const fetchError = ref('')
const pollError = ref('')
let pollTimer: ReturnType<typeof setInterval> | null = null
let pollInFlight = false

const rows = computed(() => matrix.value ? matrixRows(matrix.value) : [])
// Product thumbnails beside each ASIN. A failed image is remembered per ASIN + URL, so a later reload that delivers a new
// URL (or the first URL after a null) is tried again; a missing or broken image is shown as a dash.
const brokenImages = ref<ReadonlySet<string>>(new Set())
const imageKey = (asin: string, url: string) => `${asin}\n${url}`
const imageShown = (row: { asin: string; imageUrl: string | null }) => !!row.imageUrl && !brokenImages.value.has(imageKey(row.asin, row.imageUrl))
function markImageBroken(asin: string, url: string | null) { if (url) brokenImages.value = new Set([...brokenImages.value, imageKey(asin, url)]) }
// Settings draft: the same normalization as the API (ASIN upper-cased; keywords trimmed, case-insensitive duplicates dropped).
const draftAsins = computed(() => lines(asinText.value, true))
const draftKeywords = computed(() => normalizeKeywords(keywordText.value))
const draftRows = computed(() => pairRows(draftAsins.value, draftKeywords.value, selected.value))
const draftCounts = computed(() => pairCounts(draftAsins.value, draftKeywords.value, selected.value))
const rowStates = computed(() => draftAsins.value.map(asin => rowState(selected.value, asin, draftKeywords.value)))
const columnStates = computed(() => draftKeywords.value.map(word => columnState(selected.value, word, draftAsins.value)))
const globalState = computed(() => allState(selected.value, draftAsins.value, draftKeywords.value))
const configuredCounts = computed(() => ({ selected: state.value?.config.enabledPairs.length ?? 0, total: (state.value?.config.asins.length ?? 0) * (state.value?.config.keywords.length ?? 0) }))
function message(e: unknown): string { const a = toApiError(e); return a.reason ?? a.message }
function startMessage(e: unknown): string { const a = toApiError(e); return [a.code, a.reason ?? a.detail ?? a.message].filter(Boolean).join(' · ') }
const positionLabel = (value: RankPosition) => value === 'or' ? t('km.organic') : t('km.video')
const providerLabel = (value: MonitorProvider) => value === 'xydc' ? t('km.xydc') : 'Sorftime'
const runLabel = computed(() => {
  const status = state.value?.lastRun?.state
  if (!status) return t('km.noRun')
  return ({ pending: t('km.pending'), processing: t('km.processing'), completed: t('km.completed'), failed: t('km.failed'), stopped: t('km.stopped') } as Record<string, string>)[status] ?? status
})
const runStateText = (value: string) => ({ pending: t('km.runState.pending'), processing: t('km.runState.processing'), completed: t('km.runState.completed'), failed: t('km.runState.failed'), stopped: t('km.runState.stopped') } as Record<string, string>)[value] ?? value
const runAlertType = computed<'info' | 'success' | 'warning' | 'error'>(() => {
  const value = activeRun.value?.state
  return value === 'completed' ? 'success' : value === 'failed' ? 'error' : value === 'stopped' ? 'warning' : 'info'
})
const runDescription = computed(() => {
  const run = activeRun.value
  if (!run) return ''
  if (!isRunFinished(run.state)) return t('km.runOpenNote')
  const detail = [run.errorCode, run.errorMessage, ...run.notes].filter(Boolean).join(' · ')
  return run.state === 'completed' ? [t('km.runDoneNote'), detail].filter(Boolean).join(' · ') : detail
})

/** A run of this project/site is still open: the accepted one being tracked, or (before any is tracked) the last one the server reports. */
const runOpen = computed(() => {
  const run = activeRun.value
  if (run) return !isRunFinished(run.state)
  const last = state.value?.lastRun
  return !!last && !isRunFinished(last.state)
})
/** Empty = Fetch now may start; otherwise the visible reason it cannot. Only the SAVED configuration counts, never the unsaved draft. */
const fetchBlock = computed(() => {
  const saved = state.value
  if (!saved || loading.value || saving.value) return t('km.fetchBlockedLoading')
  if (!saved.config.providerId) return t('km.providerUnavailable')
  if (saved.collectionPolicy !== NATURAL_GAP_POLICY) return t('km.supplementUnavailable')
  if (starting.value) return t('km.fetchBlockedStarting')
  if (outcomeUnknown.value) return t('km.fetchBlockedUnknown')
  if (runOpen.value) return t('km.fetchBlockedRunning')
  if (!saved.config.asins.length || !saved.config.keywords.length) return t('km.fetchBlockedEmpty')
  if (!saved.config.enabled) return t('km.fetchBlockedPaused')
  if (!saved.config.enabledPairs.length) return t('km.fetchBlockedNoPairs')
  return ''
})

// Date inputs: in auto mode they display the span that actually has data; editing either one switches to a custom range.
const autoSpan = computed(() => ({ from: matrix.value?.dates[0] ?? '', to: matrix.value?.dates[matrix.value.dates.length - 1] ?? '' }))
function enterCustomRange() {
  if (rangeMode.value === 'custom') return
  rangeMode.value = 'custom'
  end.value = autoSpan.value.to || state.value?.businessDate || ''
  start.value = autoSpan.value.from || (end.value ? dateBefore(end.value, 29) : '')
}
const startModel = computed({ get: () => rangeMode.value === 'auto' ? autoSpan.value.from : start.value, set: (value: string) => { enterCustomRange(); start.value = value } })
const endModel = computed({ get: () => rangeMode.value === 'auto' ? autoSpan.value.to : end.value, set: (value: string) => { enterCustomRange(); end.value = value } })
function useAutoRange() { rangeMode.value = 'auto'; void query() }

async function load() {
  loading.value = true
  error.value = ''
  try {
    const next = await fetchMonitor(props.scope, alive.signal)
    if (alive.signal.aborted) return
    state.value = next
    outcomeUnknown.value = false
    adoptOpenRun(next)
    keyword.value = next.config.keywords.includes(keyword.value) ? keyword.value : next.config.keywords[0] ?? ''
    await query()
  } catch (e) { if (!alive.signal.aborted) error.value = message(e) }
  finally { if (!alive.signal.aborted) loading.value = false }
}
async function query() {
  queryController?.abort()
  const controller = new AbortController()
  queryController = controller
  queryError.value = ''
  matrix.value = null
  if (!keyword.value) { querying.value = false; return }
  const auto = rangeMode.value === 'auto'
  if (!auto) {
    if (!start.value || !end.value) { querying.value = false; return }
    const days = (Date.parse(end.value) - Date.parse(start.value)) / 86400000 + 1
    if (!Number.isFinite(days) || days < 1 || days > 30) { querying.value = false; queryError.value = t('km.rangeError'); return }
  }
  querying.value = true
  try {
    const result = await fetchRanks(props.scope, keyword.value, position.value, auto ? null : start.value, auto ? null : end.value, controller.signal, state.value?.config.providerId)
    if (!controller.signal.aborted && !alive.signal.aborted) matrix.value = result
  } catch (e) { if (!controller.signal.aborted && !alive.signal.aborted) queryError.value = message(e) }
  finally { if (queryController === controller && !alive.signal.aborted) querying.value = false }
}

// A run the server already reports as open (e.g. after a page reload) is tracked read-only; nothing is started.
function adoptOpenRun(next: MonitorState) {
  const last = next.lastRun
  if (!last?.requestId || isRunFinished(last.state) || activeRun.value?.requestId === last.requestId) return
  activeRun.value = { requestId: last.requestId, state: last.state, channel: null, requestedAt: null, startedAt: null, finishedAt: last.finishedAt, errorCode: last.errorCode, errorMessage: null, notes: [] }
  runWarnings.value = []
}
async function startFetch() {
  if (fetchBlock.value) return
  starting.value = true
  fetchError.value = ''
  pollError.value = ''
  runWarnings.value = []
  try {
    const answer = await startRefresh(props.scope, alive.signal)
    if (alive.signal.aborted) return
    activeRun.value = answer.run
    runWarnings.value = answer.warnings
    if (isRunFinished(answer.run.state)) void load()
  } catch (e) {
    if (alive.signal.aborted) return
    const api = toApiError(e)
    if (api.kind === 'aborted') return
    // No clear answer (timeout, lost connection, unreadable 2xx): the server may or may not have accepted it. Never resend; read the state.
    if (api.kind === 'timeout' || api.kind === 'network' || (api.kind === 'invalid' && api.status !== null && api.status < 300)) {
      outcomeUnknown.value = true
      fetchError.value = t('km.fetchUnknown')
      await load()
    } else fetchError.value = t('km.fetchError', { reason: startMessage(e) })
  } finally { if (!alive.signal.aborted) starting.value = false }
}
// Read-only status polling, only while the tracked run is open and the tab is visible. It never calls a paid API.
async function pollRun() {
  const run = activeRun.value
  if (!run || isRunFinished(run.state) || pollInFlight) return
  pollInFlight = true
  try {
    const answer = await fetchRefreshRun(props.scope, run.requestId, alive.signal)
    if (alive.signal.aborted || activeRun.value?.requestId !== run.requestId) return
    activeRun.value = answer.run
    runWarnings.value = answer.warnings
    pollError.value = ''
    if (isRunFinished(answer.run.state)) void load()
  } catch (e) { if (!alive.signal.aborted && toApiError(e).kind !== 'aborted') pollError.value = t('km.pollError', { reason: message(e) }) }
  finally { pollInFlight = false }
}
function stopPolling() { if (pollTimer !== null) clearInterval(pollTimer); pollTimer = null }
watch(() => (activeRun.value && !isRunFinished(activeRun.value.state) ? activeRun.value.requestId : null), id => {
  stopPolling()
  if (!id) return
  pollTimer = setInterval(() => { if (typeof document === 'undefined' || document.visibilityState === 'visible') void pollRun() }, POLL_MS)
  void pollRun()
})

function openSettings() {
  if (!state.value) return
  asinText.value = state.value.config.asins.join('\n')
  keywordText.value = state.value.config.keywords.join('\n')
  enabled.value = state.value.config.enabled
  draftProvider.value = state.value.config.providerId ?? 'xydc'
  selected.value = selectionFromPairs(state.value.config.enabledPairs)
  writeError.value = ''
  settingsOpen.value = true
}
async function save(clear = false) {
  if (!state.value?.config.providerId) { writeError.value = t('km.providerUnavailable'); return }
  queryController?.abort()
  matrix.value = null
  saving.value = true
  writeError.value = ''
  try {
    if (clear) await clearMonitor(props.scope, alive.signal)
    else await saveMonitor(props.scope, { asins: draftAsins.value, keywords: draftKeywords.value, enabled: enabled.value, providerId: draftProvider.value, enabledPairs: selectedPairs(draftAsins.value, draftKeywords.value, selected.value) }, alive.signal)
    if (alive.signal.aborted) return
    settingsOpen.value = false
    await load()
  } catch (e) { if (!alive.signal.aborted) writeError.value = message(e) }
  finally { if (!alive.signal.aborted) saving.value = false }
}
// Draft-only selection changes: no request, nothing is saved until "Save settings".
function togglePair(asin: string, word: string, on: boolean) { selected.value = setPair(selected.value, asin, word, on) }
function toggleRow(asin: string, on: boolean) { if (!saving.value) selected.value = setRow(selected.value, asin, draftKeywords.value, on) }
function toggleColumn(word: string, on: boolean) { if (!saving.value) selected.value = setColumn(selected.value, word, draftAsins.value, on) }
function toggleAll(on: boolean) { if (!saving.value) selected.value = setAll(selected.value, draftAsins.value, draftKeywords.value, on) }
function pointTitle(point: RankPoint | undefined, trend: string): string {
  if (!point) return t('km.missing')
  return `${point.observedTime ?? point.date} · ${trend === 'up' ? t('km.up') : trend === 'down' ? t('km.down') : trend === 'same' ? t('km.same') : t('km.noComparison')}`
}
function failureTitle(reason: string): string {
  return reason === 'noData' ? t('km.failureNoData') : reason === 'notSent' ? t('km.failureNotSent') : t('km.failureRequest')
}
/** Short cell text per recorded reason; only requestFailed says "fetch failed". */
function failureText(reason: string): string {
  return reason === 'noData' ? t('km.cellNoData') : reason === 'notSent' ? t('km.cellNotSent') : t('km.fetchFailed')
}
onMounted(() => { void load() })
onBeforeUnmount(() => { alive.abort(); queryController?.abort(); stopPolling() })
</script>

<template>
  <section class="od-panel km-panel" :aria-label="t('km.title')">
    <header class="km-toolbar">
      <div class="km-toolbar__head">
        <h2 class="od-panel__title">{{ t('km.title') }}</h2>
        <template v-if="state">
          <span class="od-pill" :class="state.config.enabled ? 'od-pill--ok' : 'od-pill--warn'">
            {{ state.config.enabled ? t('km.enabled') : t('km.paused') }}
          </span>
          <span v-if="state.config.providerId" class="od-pill">{{ providerLabel(state.config.providerId) }}</span>
          <span class="od-pill yfn-num">{{ t('km.pairs', configuredCounts) }}</span>
          <span class="od-pill">{{ runLabel }}<template v-if="state.lastRun?.errorCode"> · {{ state.lastRun.errorCode }}</template></span>
        </template>
      </div>
      <div class="km-actions">
        <span v-if="state && fetchBlock" class="km-block-pill" role="status">{{ fetchBlock }}</span>
        <el-button size="small" :loading="loading" :title="t('km.fetchTitle')" @click="load">{{ t('km.reload') }}</el-button>
        <el-popconfirm :title="t(state?.config.providerId === 'xydc' ? 'km.fetchConfirmXiyou' : 'km.fetchConfirm', { selected: configuredCounts.selected, provider: state?.config.providerId ? providerLabel(state.config.providerId) : t('km.providerLegacy') })" :confirm-button-text="t('km.fetchStart')" :cancel-button-text="t('km.cancel')" :width="360" :disabled="!!fetchBlock" @confirm="startFetch">
          <template #reference><el-button size="small" type="warning" plain :loading="starting" :disabled="!!fetchBlock" :title="t('km.fetchTitle')">{{ t('km.fetchNow') }}</el-button></template>
        </el-popconfirm>
        <el-button size="small" type="primary" :disabled="!state || loading" @click="openSettings">{{ t('km.settings') }}</el-button>
      </div>
    </header>

    <div v-if="state" class="km-export-controls">
      <div class="km-actions">
        <el-radio-group v-model="position" class="yfn-seg" size="small" :aria-label="t('km.rankType')" @change="query">
          <el-radio-button v-for="kind in RANK_POSITIONS" :key="kind" :value="kind">{{ positionLabel(kind) }}</el-radio-button>
        </el-radio-group>
        <span class="km-sep" aria-hidden="true" />
        <span class="km-label">{{ t('km.exportDates') }}</span>
        <el-radio-group v-model="exportPreset" class="yfn-seg" size="small" :disabled="!!exportRequest" :aria-label="t('km.exportDates')">
          <el-radio-button v-for="preset in EXPORT_DATE_PRESETS" :key="preset" :value="preset">{{ t(`km.exportDate.${preset}`) }}</el-radio-button>
        </el-radio-group>
        <span class="od-pill yfn-num">{{ exportDateLabel }}</span>
      </div>
      <div class="km-actions">
        <el-checkbox v-model="exportAllKeywords" size="small" :disabled="!!exportRequest" :title="t('km.exportHint')">{{ t('km.exportAll') }}</el-checkbox>
        <el-button size="small" :disabled="loading || saving || !state.config.asins.length || !state.config.keywords.length || !!exportRequest" @click="openExport(false)">{{ t('km.export') }}</el-button>
        <el-button size="small" type="primary" plain :disabled="loading || saving || !!exportRequest || !projectSiteCodes?.length" :title="t('km.exportAllSitesHint')" @click="openExport(true)">{{ t('km.exportAllSites') }}</el-button>
      </div>
    </div>

    <el-alert v-if="error" type="error" :title="error" :closable="false" />
    <el-alert v-if="fetchError" :type="outcomeUnknown ? 'warning' : 'error'" :title="fetchError" :closable="false" />
    <el-alert v-if="activeRun" :type="runAlertType" :title="t('km.runStatus', { state: runStateText(activeRun.state) })" :description="runDescription" :closable="false" role="status" />
    <el-alert v-for="warning in runWarnings" :key="warning" type="warning" :title="warning" :closable="false" />
    <el-alert v-if="pollError" type="error" :title="pollError" :closable="false" />
    <p v-if="!state && loading && !error" class="km-hint km-loading" role="status" aria-busy="true">
      <span class="od-skel-bar" aria-hidden="true" />
      <span class="yfn-sr-only">{{ t('state.loading') }}</span>
    </p>

    <template v-if="state">
      <div v-if="!state.config.keywords.length || !state.config.asins.length" class="km-empty">
        <span>{{ t('km.empty') }}</span>
      </div>
      <div v-else class="km-sheet">
        <div class="km-sheet__tabs">
          <el-tabs v-model="keyword" :aria-label="t('km.keywords')" @tab-change="query">
            <el-tab-pane v-for="word in state.config.keywords" :key="word" :label="word" :name="word" />
          </el-tabs>
        </div>

        <div class="km-sheet__bar">
          <div class="km-actions">
            <label class="km-date-field"><span>{{ t('km.start') }}</span><input v-model="startModel" type="date" /></label>
            <label class="km-date-field"><span>{{ t('km.end') }}</span><input v-model="endModel" type="date" /></label>
            <el-button size="small" type="primary" plain :loading="querying" @click="query">{{ t('km.query') }}</el-button>
            <el-button v-if="rangeMode === 'custom'" size="small" @click="useAutoRange">{{ t('km.rangeAutoUse') }}</el-button>
          </div>
          <InfoTip :text="t('km.legend')" />
        </div>

        <el-alert v-if="queryError" type="error" :title="queryError" :closable="false" />
        <!-- query() clears the matrix first, so a previous keyword / position / range is never shown as current while this runs. -->
        <p v-if="querying" class="km-hint km-loading" role="status" aria-busy="true">
          <span class="od-skel-bar" aria-hidden="true" />
          <span class="yfn-sr-only">{{ t('state.loading') }}</span>
        </p>

        <div v-if="matrix && (matrix.dates.length || rows.length)" class="km-scroll" tabindex="0" :aria-label="t('km.table')">
          <table class="km-table">
            <thead>
              <tr>
                <th scope="col">ASIN</th>
                <th v-for="date in matrix.dates" :key="date" scope="col" :title="date">{{ date.slice(5).replace('-', '/') }}</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="row in rows" :key="row.asin">
                <th scope="row">
                  <div class="km-asin">
                    <span class="km-thumb">
                      <img v-if="imageShown(row)" :key="imageKey(row.asin, row.imageUrl ?? '')" class="km-img" :src="row.imageUrl ?? ''" :alt="t('km.imageAlt', { asin: row.asin })" loading="lazy" decoding="async" referrerpolicy="no-referrer" width="28" height="28" @error="markImageBroken(row.asin, row.imageUrl)" />
                      <span v-else class="km-noimg" :title="t('km.noImage')" :aria-label="t('km.noImage')">-</span>
                    </span>
                    <span class="km-asin__text">
                      {{ row.asin }}
                      <small v-if="row.pairEnabled === false" class="km-off" :title="t('km.pairOffTitle')">{{ t('km.pairOff') }}</small>
                      <small v-else-if="row.pairEnabled && !state.config.enabled" class="km-off">{{ t('km.pairPaused') }}</small>
                    </span>
                  </div>
                </th>
                <td v-for="cell in row.cells" :key="cell.date" :class="cell.trend ? `km-${cell.trend}` : ''" :title="cell.failure ? failureTitle(cell.failure.reason) : pointTitle(cell.point, cell.trend)">
                  <template v-if="cell.point">
                    <div class="km-page">{{ cell.pageLabel || '—' }}<span class="km-arrow" aria-hidden="true">{{ cell.trend === 'up' ? '↑' : cell.trend === 'down' ? '↓' : cell.trend === 'same' ? '=' : '' }}</span></div>
                  </template>
                  <span v-else-if="cell.failure" class="km-failed" :class="`km-failed--${cell.failure.reason}`">{{ failureText(cell.failure.reason) }}</span>
                  <span v-else class="km-dash">—</span>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <p v-if="matrix && !matrix.dates.length" class="km-empty">{{ t('km.noData') }}</p>
      </div>
    </template>
  </section>

  <el-dialog v-model="settingsOpen" :title="t('km.settings')" width="min(740px, 94vw)" :close-on-click-modal="!saving" :show-close="!saving">
    <div class="km-dlg">
      <div class="km-dlg__source">
        <div class="km-actions">
          <span class="km-label">{{ t('km.provider') }}</span>
          <el-radio-group v-model="draftProvider" size="small" :disabled="saving || !state?.config.providerId" :aria-label="t('km.provider')">
            <el-radio-button v-for="source in MONITOR_PROVIDERS" :key="source" :value="source">{{ providerLabel(source) }}</el-radio-button>
          </el-radio-group>
          <el-switch v-model="enabled" size="small" class="km-dlg__switch" :disabled="saving" :active-text="t('km.enableSchedule')" />
        </div>
        <p class="km-hint">{{ t('km.providerHint') }}</p>
        <p class="km-hint">{{ t(draftProvider === 'sorftime-legacy' ? 'km.sorftimeHint' : 'km.xydcHint') }}</p>
        <el-alert v-if="!state?.config.providerId" type="warning" :title="t('km.providerUnavailable')" :closable="false" />
      </div>

      <p class="km-hint">{{ t('km.settingsHint') }}</p>
      <div class="km-inputs">
        <label>ASIN<el-input v-model="asinText" type="textarea" :rows="7" :disabled="saving" aria-label="ASIN" /></label>
        <label>{{ t('km.keywords') }}<el-input v-model="keywordText" type="textarea" :rows="7" :disabled="saving" :aria-label="t('km.keywords')" /></label>
      </div>

      <div class="km-dlg__matrix">
        <div class="km-dlg__matrix-head">
          <h3 class="km-matrix-title">{{ t('km.matrixTitle') }}</h3>
          <span class="od-pill yfn-num">{{ t('km.pairs', draftCounts) }}</span>
        </div>
        <p v-if="!draftRows.length || !draftKeywords.length" class="km-hint">{{ t('km.matrixEmpty') }}</p>
        <template v-else>
          <div class="km-actions km-bulk">
            <el-button size="small" :disabled="saving || globalState === 'all'" @click="toggleAll(true)">{{ t('km.selectAll') }}</el-button>
            <el-button size="small" :disabled="saving || globalState === 'none'" @click="toggleAll(false)">{{ t('km.clearSelection') }}</el-button>
            <span class="km-hint">{{ t('km.draftNote') }}</span>
          </div>
          <div class="km-scroll km-pair-scroll" tabindex="0" :aria-label="t('km.matrixTitle')">
            <table class="km-table km-pair-table">
              <thead>
                <tr>
                  <th scope="col">ASIN</th>
                  <th v-for="(word, c) in draftKeywords" :key="word" scope="col" :title="word">
                    <el-checkbox :model-value="columnStates[c] === 'all'" :indeterminate="columnStates[c] === 'some'" :disabled="saving" :aria-label="t('km.columnToggle', { keyword: word })" @change="toggleColumn(word, $event === true)">{{ word }}</el-checkbox>
                  </th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="(row, r) in draftRows" :key="row.asin">
                  <th scope="row">
                    <el-checkbox :model-value="rowStates[r] === 'all'" :indeterminate="rowStates[r] === 'some'" :disabled="saving" :aria-label="t('km.rowToggle', { asin: row.asin })" @change="toggleRow(row.asin, $event === true)">{{ row.asin }}</el-checkbox>
                  </th>
                  <td v-for="cell in row.cells" :key="cell.keyword">
                    <el-checkbox :model-value="cell.enabled" :disabled="saving" :aria-label="t('km.pairToggle', { asin: row.asin, keyword: cell.keyword })" @change="togglePair(row.asin, cell.keyword, $event === true)" />
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </template>
        <p class="km-hint">{{ t('km.costHint') }}</p>
      </div>
      <el-alert v-if="writeError" type="error" :title="writeError" :closable="false" />
    </div>
    <template #footer>
      <el-popconfirm :title="t('km.clearConfirm')" @confirm="save(true)">
        <template #reference><el-button size="small" type="danger" plain :disabled="saving || !state?.config.providerId">{{ t('km.clear') }}</el-button></template>
      </el-popconfirm>
      <el-button size="small" :disabled="saving" @click="settingsOpen = false">{{ t('km.cancel') }}</el-button>
      <el-button size="small" type="primary" :loading="saving" :disabled="!state?.config.providerId" @click="save(false)">{{ t('km.save') }}</el-button>
    </template>
  </el-dialog>
  <KeywordExportDialog v-if="exportRequest" :request="exportRequest" @close="exportRequest = null" />
</template>

<style scoped>
.km-panel { padding: var(--yfn-panel-pad); min-width: 0; gap: 8px; }
.km-toolbar { display: flex; align-items: center; justify-content: space-between; gap: 6px 12px; flex-wrap: wrap; padding-bottom: 7px; border-bottom: 1px solid var(--yfn-border-subtle); }
.km-toolbar__head, .km-actions { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; min-width: 0; }
.km-actions :deep(.el-button + .el-button) { margin-left: 0; }
.km-block-pill { padding: 1px 7px; border: 1px solid var(--yfn-warning-border); border-radius: var(--yfn-radius-sm); background: var(--yfn-warning-50); color: var(--yfn-warning-600); font-size: var(--yfn-fs-xs); font-weight: var(--yfn-fw-semibold); line-height: 17px; }
.km-sep { width: 1px; height: 16px; background: var(--yfn-border); }
.km-label { font-size: var(--yfn-fs-xs); font-weight: var(--yfn-fw-semibold); color: var(--yfn-text-secondary); white-space: nowrap; }
.km-hint { margin: 0; font-size: var(--yfn-fs-xs); color: var(--yfn-text-muted); line-height: 1.45; }
.km-loading { padding: 8px 10px; border: 1px solid var(--yfn-border-subtle); border-radius: var(--yfn-radius-sm); background: var(--yfn-surface-subtle); }
.km-empty { margin: 0; padding: 12px; border: 1px dashed var(--yfn-border-strong); border-radius: var(--yfn-radius-md); background: var(--yfn-surface-subtle); color: var(--yfn-text-secondary); font-size: var(--yfn-fs-sm); }

.km-export-controls { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 6px 12px; padding: 6px 10px; border: 1px solid var(--yfn-border); border-radius: var(--yfn-radius-md); background: var(--yfn-surface-subtle); }
.km-export-controls :deep(.el-radio-group) { flex-wrap: wrap; }

.km-sheet { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
.km-sheet__tabs :deep(.el-tabs__header) { margin-bottom: 0; }
.km-sheet__tabs :deep(.el-tabs__content) { display: none; }
.km-sheet__bar { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 6px 12px; min-height: var(--yfn-bar-h); padding: 4px 8px; border: 1px solid var(--yfn-border-subtle); border-radius: var(--yfn-radius-sm); background: var(--yfn-surface-head); }
.km-legend { font-size: var(--yfn-fs-xs); color: var(--yfn-text-muted); }

.km-date-field { display: inline-flex; align-items: center; gap: 5px; font-size: var(--yfn-fs-xs); font-weight: var(--yfn-fw-semibold); color: var(--yfn-text-secondary); }
input[type=date] { height: 26px; border: 1px solid var(--yfn-border); padding: 0 7px; border-radius: var(--yfn-radius-md); background: var(--yfn-surface-panel); color: var(--yfn-text-primary); font: inherit; font-size: var(--yfn-fs-sm); font-variant-numeric: tabular-nums; transition: var(--yfn-transition-colors); }
input[type=date]:hover { border-color: var(--yfn-border-strong); }
input[type=date]:focus-visible { outline: none; border-color: var(--yfn-brand-600); box-shadow: var(--yfn-brand-focus-glow); }

.km-scroll { max-height: var(--yfn-table-max-h); overflow: auto; border: 1px solid var(--yfn-table-border); border-radius: var(--yfn-radius-md); background: var(--yfn-table-row-bg); }
.km-table { border-collapse: separate; border-spacing: 0; width: max-content; min-width: 100%; font-size: var(--yfn-fs-sm); text-align: center; font-variant-numeric: tabular-nums; color: var(--yfn-text-body); }
.km-table th, .km-table td { min-width: 72px; padding: 5px 8px; border-right: 1px solid var(--yfn-table-cell-divider); border-bottom: 1px solid var(--yfn-table-border); vertical-align: middle; }
.km-table tr > :last-child { border-right: 0; }
.km-table tbody tr { background: var(--yfn-table-row-bg); transition: background-color var(--yfn-dur-fast) var(--yfn-ease); }
.km-table tbody tr:hover { background: var(--yfn-table-row-hover); }
.km-table tbody tr:last-child > * { border-bottom: 0; }
.km-table thead th { position: sticky; top: 0; z-index: 2; padding-top: 6px; padding-bottom: 6px; background: var(--yfn-table-head-bg); color: var(--yfn-table-head-fg); font-size: var(--yfn-fs-xs); font-weight: var(--yfn-fw-bold); border-bottom-color: var(--yfn-table-head-border); border-right-color: var(--yfn-border-subtle); white-space: nowrap; }
.km-table th:first-child { position: sticky; left: 0; z-index: 1; min-width: 112px; background: inherit; box-shadow: var(--yfn-table-pin-edge); }
.km-table:not(.km-pair-table) th:first-child { min-width: 156px; }
.km-table thead th:first-child { z-index: 3; background: var(--yfn-table-head-bg); text-align: left; }

.km-page { min-height: 18px; font: 600 var(--yfn-fs-sm)/1.35 var(--yfn-font-mono); white-space: nowrap; }
.km-arrow { font-size: var(--yfn-fs-xs); margin-left: 2px; }
.km-dash { color: var(--od-missing-fg); }
small { font-size: var(--yfn-fs-xs); }
.km-failed { color: var(--yfn-trend-down-fg); font-size: var(--yfn-fs-xs); font-weight: var(--yfn-fw-medium); white-space: nowrap; }
.km-failed--noData { color: var(--yfn-text-muted); font-weight: var(--yfn-fw-regular); }
.km-failed--notSent { color: var(--yfn-warning-600); }
.km-off { display: block; font-size: 10px; font-weight: var(--yfn-fw-regular); color: var(--yfn-text-muted); }
.km-asin { display: flex; align-items: center; gap: 7px; text-align: left; }
.km-thumb { flex: 0 0 28px; width: 28px; height: 28px; display: flex; align-items: center; justify-content: center; overflow: hidden; border: 1px solid var(--yfn-border); border-radius: var(--yfn-radius-sm); background: var(--yfn-surface-subtle); }
.km-img { display: block; width: 28px; height: 28px; object-fit: contain; background: var(--yfn-surface-panel); }
.km-noimg { font-size: var(--yfn-fs-xs); color: var(--yfn-text-muted); }
.km-asin__text { min-width: 0; overflow-wrap: anywhere; font-family: var(--yfn-font-mono); font-size: var(--yfn-fs-sm); font-weight: var(--yfn-fw-semibold); color: var(--yfn-text-primary); }

.km-up { background: var(--yfn-trend-up-bg); color: var(--yfn-trend-up-fg); }
.km-down { background: var(--yfn-trend-down-bg); color: var(--yfn-trend-down-fg); }
.km-same { background: var(--yfn-gray-100); color: var(--yfn-text-secondary); }
.km-up .km-page, .km-down .km-page, .km-same .km-page { color: inherit; }

.km-dlg { display: flex; flex-direction: column; gap: 10px; }
.km-dlg__source, .km-dlg__matrix { display: flex; flex-direction: column; gap: 6px; padding: 8px 10px; border: 1px solid var(--yfn-border-subtle); border-radius: var(--yfn-radius-md); background: var(--yfn-surface-subtle); }
.km-dlg__switch { margin-left: auto; }
.km-dlg__matrix-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.km-matrix-title { margin: 0; font-size: var(--yfn-fs-base); font-weight: var(--yfn-fw-bold); }
.km-bulk { gap: 6px; }
.km-pair-scroll { max-height: 36vh; }
.km-pair-table th, .km-pair-table td { max-width: 140px; white-space: normal; overflow-wrap: anywhere; }
.km-table.km-pair-table thead th { white-space: normal; vertical-align: bottom; }
.km-pair-table :deep(.el-checkbox) { height: auto; min-height: 22px; white-space: normal; align-items: flex-start; }
.km-pair-table :deep(.el-checkbox__label) { white-space: normal; overflow-wrap: anywhere; line-height: var(--yfn-lh-tight); }
.km-inputs { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
.km-inputs label { display: flex; flex-direction: column; gap: 4px; font-size: var(--yfn-fs-xs); font-weight: var(--yfn-fw-semibold); color: var(--yfn-text-secondary); }

@media (max-width: 639px) {
  .km-inputs { grid-template-columns: 1fr; }
  .km-sep { display: none; }
  .km-dlg__switch { margin-left: 0; }
}
</style>

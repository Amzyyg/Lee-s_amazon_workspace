<script setup lang="ts">
// Top100: compact scope/actions/date row followed by rank movement and products.
// The selected day's latest saved snapshot is shown; comparison rules remain unchanged.
//
// Isolation and honesty rules:
//  - Three independent scoped reads (setting, snapshot list, snapshot detail). A failing setting read never hides history, and
//    history is read by project + site (+ date/range) only, never limited to the current setting, so deleted or replaced
//    categories stay browsable.
//  - Every held result is tied to scopeKey(project + site); a late response of another scope is never shown.
//  - Opening, filtering, paging and polling are local reads. Only the confirmed "立即刷新" reaches a data source.
//  - A write whose outcome is unknown (timeout / network) is followed by a re-read and is NEVER resubmitted automatically.
//  - Polling runs only while a run is open and the page is visible; a run ending re-reads the setting and the snapshots once.
import { loadMessageBox } from '../../../plugins/elementPlus'
import { computed, onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import {
  deleteTop100Config,
  fetchTop100Config,
  fetchTop100Snapshot,
  fetchTop100Snapshots,
  refreshTop100,
  saveTop100Config,
  stopTop100Run,
} from '../../../api/top100'
import { toApiError } from '../../../api/http'
import StateNotice from '../../../components/state/StateNotice.vue'
import DataState from '../../../components/state/DataState.vue'
import type { NoticeKind } from '../../../components/state/notice'
import TagBadge from '../../../components/value/TagBadge.vue'
import { vTableViewport } from '../../../components/table/tableViewport'
import { announce } from '../../../composables/useAnnouncer'
import { t } from '../../../i18n'
import type {
  ScopeRef,
  Top100Config,
  Top100ConfigWrite,
  Top100Product,
  Top100ProviderId,
  Top100Run,
  Top100Snapshot,
  Top100SnapshotDetail,
  Top100SnapshotPage,
} from '../../../types/operations'
import { formatShanghai } from '../operationsFormat'
import { categoryDisplayName } from '../../../utils/categoryLabel'
import { scopeKey } from '../operationsCodec'
import { useScopedRequest, type ScopedParams } from '../useScopedRequest'
import { writeErrorText } from '../useWriteAction'
import type { ScopeNotice } from '../viewTypes'
import OpScopeNotices from '../OpScopeNotices.vue'
import T100SettingDialog from './T100SettingDialog.vue'
import T100Table from './T100Table.vue'
import T100Movers from './T100Movers.vue'
import {
  SNAPSHOT_PAGE_SIZE,
  TODAY_FILTER,
  blockText,
  buildSnapshotQuery,
  dayBefore,
  providerName,
  querySignature,
  isIsoDate,
  runStateText,
  runTone,
  scheduleView,
  type DateFilter,
} from './top100Format'
import { isComparable, rankMovers, rankMovementIndex, resolveRankBaseline, type RankMovement } from './top100Compare'

const POLL_MS = 15_000

const props = defineProps<{
  scope: ScopeRef
  projectName: string
  siteLabel: string
  /** Server business date (Asia/Shanghai) from the options read; used only as a fallback until the setting/snapshots answer. */
  fallbackBusinessDate: string | null
}>()

const activeKey = computed(() => scopeKey(props.scope))
const keyRef = computed<string | null>(() => activeKey.value)

// ---------------------------------------------------------------- reads
type ConfigParams = ScopeRef & ScopedParams
interface ListParams extends ScopedParams {
  query: ReturnType<typeof buildSnapshotQuery>
  signature: string
}
interface DetailParams extends ScopedParams {
  scope: ScopeRef
  snapshotId: string
}

const configReq = useScopedRequest<ConfigParams, Top100Config | null>(keyRef, (p, signal) =>
  fetchTop100Config({ projectId: p.projectId, siteCode: p.siteCode }, signal),
)
const listReq = useScopedRequest<ListParams, Top100SnapshotPage>(keyRef, (p, signal) => fetchTop100Snapshots(p.query, signal))
const detailReq = useScopedRequest<DetailParams, Top100SnapshotDetail>(keyRef, (p, signal) => fetchTop100Snapshot(p.scope, p.snapshotId, signal))

const config = computed<Top100Config | null>(() => configReq.data.value ?? null)
const configLoaded = computed(() => configReq.phase.value === 'success' || configReq.data.value !== null || configReq.handle.dataParams.value !== null)
const openRun = computed<Top100Run | null>(() => config.value?.openRun ?? null)
const lastRun = computed<Top100Run | null>(() => config.value?.lastRun ?? null)
const shownRun = computed<Top100Run | null>(() => openRun.value ?? lastRun.value)
const businessDate = computed<string | null>(() => listReq.data.value?.businessDate ?? config.value?.businessDate ?? props.fallbackBusinessDate)

// ---------------------------------------------------------------- filters + snapshot list (paged, append-only per signature)
const filter = ref<DateFilter>({ ...TODAY_FILTER })
const categoryConfigId = ref<string | null>(null)
const providerId = ref<Top100ProviderId | null>(null)
const loadedSnapshots = shallowRef<Top100Snapshot[]>([])
/** Signature of the list the held rows belong to; rows of another signature are never merged or shown. */
const heldSignature = ref<string | null>(null)
/** Bumped to force one re-read (run finished, setting changed) without changing the filter. */
const listNonce = ref(0)

function loadList(offset: number): void {
  const key = keyRef.value
  if (!key) return
  const query = buildSnapshotQuery(props.scope, filter.value, businessDate.value, categoryConfigId.value, providerId.value, offset)
  // `today` with no known business date yet sends no date at all: the server then reads TODAY itself.
  const signature = querySignature(key, query)
  void listReq.handle.run({ key, query, signature }).then(() => absorbList(key, signature, offset))
}

function absorbList(key: string, signature: string, offset: number): void {
  const params = listReq.handle.dataParams.value
  const page = listReq.handle.data.value
  if (!page || !params || params.key !== key || params.signature !== signature || keyRef.value !== key) return
  heldSignature.value = signature
  loadedSnapshots.value = offset === 0 ? page.snapshots : [...loadedSnapshots.value, ...page.snapshots]
}

function reloadList(): void {
  loadedSnapshots.value = []
  heldSignature.value = null
  loadList(0)
}


const snapshots = computed<Top100Snapshot[]>(() => (keyRef.value && heldSignature.value?.startsWith(keyRef.value) ? loadedSnapshots.value : []))
const listFailed = computed(() => listReq.phase.value === 'error' && snapshots.value.length === 0)


// ---------------------------------------------------------------- selected snapshot
const selectedId = ref<string | null>(null)
const detail = computed<Top100SnapshotDetail | null>(() => {
  const value = detailReq.data.value
  return value && value.snapshotId === selectedId.value ? value : null
})

function selectSnapshot(snapshotId: string): void {
  const key = keyRef.value
  if (!key) return
  selectedId.value = snapshotId
  void detailReq.handle.run({ key, scope: { ...props.scope }, snapshotId })
}

/** Keep the selection valid: default to the first snapshot of the window; drop a selection that left the window. */
watch([snapshots, heldSignature], () => {
  const rows = snapshots.value
  if (rows.length === 0) {
    selectedId.value = null
    detailReq.handle.reset()
    return
  }
  if (selectedId.value === null || !rows.some((row) => row.snapshotId === selectedId.value)) selectSnapshot(rows[0].snapshotId)
})

// ---------------------------------------------------------------- rank movement against the previous business day
/**
 * Comparison of the selected snapshot with the Asia/Shanghai business date right before it. One scoped read chain per
 * selection: EVERY list page of that day (the UI list filters and page are ignored) and then the chosen snapshot's
 * detail. The phase is tied to scope + selected snapshot, so a late answer of another scope/selection is dropped, and
 * `compare` is cleared the moment the selection changes.
 */
type ComparePhase = 'loading' | 'ready' | 'missing' | 'error' | 'notComparable'
interface CompareState {
  key: string
  snapshotId: string
  currentDate: string
  priorDate: string
  phase: ComparePhase
  prior: Top100SnapshotDetail | null
  products: Top100Product[]
  reason: string | null
}
const compare = shallowRef<CompareState | null>(null)
let baselineSeq = 0
let baselineAbort: AbortController | null = null

function resetComparison(): void {
  baselineSeq += 1
  baselineAbort?.abort()
  baselineAbort = null
  compare.value = null
}

/** Read the previous business day's complete baseline for one selected snapshot; never called for another selection. */
async function loadComparison(current: Top100SnapshotDetail, key: string, scope: ScopeRef): Promise<void> {
  const priorDate = dayBefore(current.businessDate)
  const base = { key, snapshotId: current.snapshotId, currentDate: current.businessDate, priorDate, prior: null, products: [] as Top100Product[], reason: null }
  // An incomplete current snapshot cannot prove who dropped out, so no movement at all is claimed for it.
  if (!isComparable(current)) {
    compare.value = { ...base, phase: 'notComparable' }
    return
  }
  const seq = ++baselineSeq
  baselineAbort?.abort()
  const controller = new AbortController()
  baselineAbort = controller
  compare.value = { ...base, phase: 'loading' }
  const stillCurrent = (): boolean => !disposed && seq === baselineSeq && keyRef.value === key && selectedId.value === current.snapshotId
  try {
    const result = await resolveRankBaseline(
      current,
      {
        list: (offset, signal) =>
          fetchTop100Snapshots(
            {
              projectId: scope.projectId,
              siteCode: scope.siteCode,
              date: priorDate,
              from: null,
              to: null,
              categoryConfigId: null,
              providerId: null,
              limit: SNAPSHOT_PAGE_SIZE,
              offset,
            },
            signal,
          ),
        detail: (snapshotId, signal) => fetchTop100Snapshot(scope, snapshotId, signal),
      },
      controller.signal,
    )
    if (!stillCurrent()) return
    compare.value =
      result.state === 'ready'
        ? { ...base, phase: 'ready', prior: result.snapshot, products: result.snapshot.products }
        : { ...base, phase: 'missing' }
  } catch (caught) {
    if (!stillCurrent()) return
    const error = toApiError(caught)
    if (error.kind === 'aborted') return
    compare.value = { ...base, phase: 'error', reason: error.reason ?? error.message }
  }
}

/** A new selection (or a re-read of it) drops the held comparison first, then resolves its own baseline. */
watch(detail, (value) => {
  resetComparison()
  const key = keyRef.value
  if (value && key) void loadComparison(value, key, { ...props.scope })
})

function retryComparison(): void {
  const current = detail.value
  const key = keyRef.value
  if (current && key) void loadComparison(current, key, { ...props.scope })
}

watch([filter, categoryConfigId, providerId, listNonce], () => reloadList(), { deep: true })

// ---------------------------------------------------------------- writes: state (declared BEFORE any immediate watcher uses it)
type ActionKind = 'save' | 'toggle' | 'delete' | 'refresh' | 'stop'
interface ActionState {
  key: string
  kind: ActionKind
  busy: boolean
  notice: ScopeNotice | null
}
const action = shallowRef<ActionState | null>(null)
const actionHere = computed(() => (action.value && action.value.key === keyRef.value ? action.value : null))
const busy = computed(() => actionHere.value?.busy ?? false)
const settingOpen = ref(false)
const settingError = ref<string | null>(null)
/**
 * Bumped on every scope change and on unmount. A confirmation that was opened under an older generation is stale: the user
 * answered a question about another scope/config/run (or about a panel that no longer exists), so nothing is dispatched.
 */
let generation = 0
let disposed = false
/** Controller of the write in flight, so an unmount/scope change can abort it (the request itself is never auto-retried). */
let writeAbort: AbortController | null = null

// ---------------------------------------------------------------- polling state (also declared before the immediate watcher)
let pollTimer: ReturnType<typeof setInterval> | null = null
const pollInFlight = ref(false)

function stopPolling(): void {
  if (pollTimer !== null) clearInterval(pollTimer)
  pollTimer = null
}

function loadConfig(): void {
  const key = keyRef.value
  if (key) void configReq.handle.run({ ...props.scope, key })
}

// ---------------------------------------------------------------- scope switch: reset everything scoped
function resetAll(): void {
  generation += 1
  stopPolling()
  configReq.handle.reset()
  listReq.handle.reset()
  detailReq.handle.reset()
  resetComparison()
  loadedSnapshots.value = []
  heldSignature.value = null
  selectedId.value = null
  filter.value = { ...TODAY_FILTER }
  categoryConfigId.value = null
  providerId.value = null
  action.value = null
  settingOpen.value = false
  settingError.value = null
  loadConfig()
  reloadList()
}

// ---------------------------------------------------------------- polling (visible tab only, only while a run is open)
async function pollConfig(): Promise<void> {
  const key = keyRef.value
  if (!key || pollInFlight.value) return
  pollInFlight.value = true
  try {
    await configReq.handle.run({ ...props.scope, key })
  } finally {
    pollInFlight.value = false
  }
}

function startPolling(): void {
  if (pollTimer !== null) return
  pollTimer = setInterval(() => {
    if (typeof document === 'undefined' || document.visibilityState === 'visible') void pollConfig()
  }, POLL_MS)
}

watch(
  () => [keyRef.value, openRun.value?.runId ?? null] as const,
  ([key, runId], previous) => {
    if (key && runId) startPolling()
    else stopPolling()
    const [previousKey, previousRunId] = previous ?? [null, null]
    if (key && previousKey === key && previousRunId && previousRunId !== runId) {
      // The run of this scope ended: announce once and re-read the snapshots once.
      const finished = lastRun.value?.runId === previousRunId ? lastRun.value : null
      if (finished) {
        announce(t('ops.t100.announce.run', { project: props.projectName, site: props.scope.siteCode, state: runStateText(finished.state) }))
      }
      listNonce.value += 1
    }
  },
)

// Registered LAST among the state-touching watchers: resetAll() uses stopPolling, action, settingOpen, settingError, the three
// requests and the filter refs, all of which are initialised above this line (a `const`/`let` read earlier is a TDZ error).
watch(activeKey, resetAll, { immediate: true })

onBeforeUnmount(() => {
  disposed = true
  generation += 1
  stopPolling()
  // Abort reads and any in-flight write controller; a late result then finds the panel disposed and writes nothing.
  configReq.handle.abort()
  listReq.handle.abort()
  detailReq.handle.abort()
  baselineAbort?.abort()
  writeAbort?.abort()
})

// ---------------------------------------------------------------- writes: save / pause / resume / delete / refresh / stop
const unconfirmedProviders = computed<string[]>(() =>
  config.value && config.value.categoryConfirmation.state === 'unconfirmed' ? [config.value.providerId] : [],
)

function failureNotice(id: string, titleKey: 'ops.t100.refresh.error' | 'ops.t100.run.stopFailed' | 'ops.write.failed', caught: unknown): ScopeNotice {
  const error = toApiError(caught)
  const title = t(titleKey)
  if (error.kind === 'timeout' || error.kind === 'network') {
    return {
      id,
      kind: 'stale',
      title: id === 'stop' ? t('ops.t100.run.stopUnknown') : id === 'refresh' ? t('ops.t100.refresh.unknown') : t('ops.t100.setting.unknownSaved'),
    }
  }
  if (error.status === 409) return { id, kind: 'partial', title: t('ops.t100.refresh.refused'), detail: error.reason ?? blockText({ blockCode: error.code, unavailableReason: null }) }
  if (error.kind === 'unavailable') return { id, kind: 'unavailable', title, detail: error.reason }
  return { id, kind: 'error', title, detail: writeErrorText(error) }
}

/**
 * What the user was looking at when they started an action. Captured BEFORE any awaited confirmation and re-checked after it,
 * so a stale answer (scope switched, setting replaced, run ended, panel unmounted) never reaches the server.
 */
interface Ticket {
  gen: number
  key: string
  scope: ScopeRef
  configId: string | null
  runId: string | null
}

function takeTicket(): Ticket | null {
  const key = keyRef.value
  if (!key || disposed) return null
  return { gen: generation, key, scope: { ...props.scope }, configId: config.value?.configId ?? null, runId: openRun.value?.runId ?? null }
}

/** Same panel instance, same scope generation, and the setting / open run are still the ones the user was asked about. */
function ticketValid(ticket: Ticket): boolean {
  return !disposed && ticket.gen === generation && keyRef.value === ticket.key && (config.value?.configId ?? null) === ticket.configId && (openRun.value?.runId ?? null) === ticket.runId
}

/** Ask for confirmation; resolves true only when the user confirmed AND the ticket is still valid afterwards. */
async function confirmTicket(ticket: Ticket, message: string, title: string, confirmText: string): Promise<boolean> {
  try {
    const messageBox = await loadMessageBox()
    await messageBox.confirm(message, title, { confirmButtonText: confirmText, cancelButtonText: t('ops.cancel'), type: 'warning' })
  } catch {
    return false
  }
  return ticketValid(ticket)
}

/** Run one write for the scope captured in the ticket. The result is dropped when the panel/scope changed meanwhile. */
async function perform<T>(
  ticket: Ticket,
  kind: ActionKind,
  id: string,
  titleKey: 'ops.t100.refresh.error' | 'ops.t100.run.stopFailed' | 'ops.write.failed',
  work: (signal: AbortSignal) => Promise<T>,
  onOk: (value: T) => ScopeNotice | null,
): Promise<boolean> {
  const { key, gen } = ticket
  if (disposed || gen !== generation || keyRef.value !== key || actionHere.value?.busy) return false
  const controller = new AbortController()
  writeAbort = controller
  action.value = { key, kind, busy: true, notice: null }
  let notice: ScopeNotice | null = null
  let ok = false
  let uncertain = false
  try {
    notice = onOk(await work(controller.signal))
    ok = true
  } catch (caught) {
    const error = toApiError(caught)
    uncertain = error.kind === 'timeout' || error.kind === 'network'
    notice = failureNotice(id, titleKey, caught)
    if (!disposed && gen === generation) settingError.value = notice.detail ?? notice.title
  }
  if (writeAbort === controller) writeAbort = null
  // Disposed or moved to another scope while the request was in flight: report the outcome to the caller only.
  if (disposed || gen !== generation || action.value?.key !== key) return ok
  action.value = { key, kind, busy: false, notice }
  // Re-read after any outcome that may have changed the server (success or unknown); a plain refusal changes nothing.
  if (ok || uncertain) {
    loadConfig()
    listNonce.value += 1
  }
  return ok
}

function openSetting(): void {
  settingError.value = null
  settingOpen.value = true
}

async function saveSetting(value: Top100ConfigWrite): Promise<void> {
  const ticket = takeTicket()
  if (!ticket) return
  settingError.value = null
  const ok = await perform(
    ticket,
    'save',
    'save',
    'ops.write.failed',
    (signal) => saveTop100Config(ticket.scope, value, signal),
    () => ({ id: 'save', kind: 'info', title: t('ops.t100.setting.saved') }),
  )
  if (ok && !disposed && ticket.gen === generation) {
    settingOpen.value = false
    announce(t('ops.t100.announce.saved', { project: props.projectName, site: ticket.scope.siteCode }))
  }
}

async function toggleEnabled(): Promise<void> {
  const current = config.value
  const ticket = takeTicket()
  if (!current || !ticket || busy.value) return
  const resume = !current.enabled
  const confirmed = await confirmTicket(
    ticket,
    t(resume ? 'ops.t100.schedule.resumeConfirm' : 'ops.t100.schedule.pauseConfirm', { label: props.projectName }),
    t(resume ? 'ops.t100.schedule.resume' : 'ops.t100.schedule.pause'),
    t('ops.confirm'),
  )
  if (!confirmed) return
  // Pause / resume is the SAME setting saved with enabled flipped; nothing else is changed. The body is built from the config
  // the user was asked about (captured above), and the ticket proved it is still the current one.
  await perform(
    ticket,
    'toggle',
    'toggle',
    'ops.write.failed',
    (signal) =>
      saveTop100Config(
        ticket.scope,
        {
          label: props.projectName,
          providerId: current.providerId as Top100ProviderId,
          categoryNodeId: current.categoryNodeId,
          categoryPath: current.categoryPath,
          enabled: resume,
        },
        signal,
      ),
    () => ({ id: 'toggle', kind: 'info', title: t(resume ? 'ops.t100.schedule.resumed.done' : 'ops.t100.schedule.paused.done') }),
  )
}

async function removeSetting(): Promise<void> {
  const current = config.value
  const ticket = takeTicket()
  if (!current || !ticket || busy.value) return
  const confirmed = await confirmTicket(ticket, t('ops.t100.setting.deleteConfirm', { label: props.projectName }), t('ops.t100.setting.delete'), t('ops.confirm'))
  if (!confirmed) return
  const ok = await perform(
    ticket,
    'delete',
    'delete',
    'ops.write.failed',
    (signal) => deleteTop100Config(ticket.scope, signal),
    () => ({ id: 'delete', kind: 'info', title: t('ops.t100.setting.deleted') }),
  )
  if (ok && ticket.gen === generation && !disposed) settingOpen.value = false
}

const refreshBlocked = computed<string | null>(() => {
  const current = config.value
  if (!current) return null
  if (openRun.value) return blockText({ blockCode: 'activeRun', unavailableReason: null })
  return current.dispatchBlock ? blockText(current.dispatchBlock) : null
})

async function requestRefresh(): Promise<void> {
  const current = config.value
  const ticket = takeTicket()
  if (!current || !ticket || busy.value || refreshBlocked.value !== null) return
  const confirmed = await confirmTicket(
    ticket,
    t('ops.t100.refresh.confirmBody', {
      project: props.projectName,
      site: props.siteLabel,
      provider: providerName(current.providerId, current.providerName),
    }),
    t('ops.t100.refresh.confirmTitle'),
    t('ops.t100.refresh.confirmTitle'),
  )
  // Re-check the block too: the setting may have been paused or a run may have opened while the dialog was up.
  if (!confirmed || refreshBlocked.value !== null) return
  await perform(
    ticket,
    'refresh',
    'refresh',
    'ops.t100.refresh.error',
    (signal) => refreshTop100(ticket.scope, signal),
    () => ({ id: 'refresh', kind: 'info', title: t('ops.t100.refresh.submitted') }),
  )
}

async function requestStop(): Promise<void> {
  const run = openRun.value
  const ticket = takeTicket()
  if (!run || !ticket || busy.value) return
  const confirmed = await confirmTicket(ticket, t('ops.t100.run.stopConfirm'), t('ops.t100.run.stop'), t('ops.confirm'))
  // The ticket proves the SAME open run is still open; a run that ended meanwhile is not stopped.
  if (!confirmed) return
  await perform(
    ticket,
    'stop',
    'stop',
    'ops.t100.run.stopFailed',
    (signal) => stopTop100Run(ticket.scope, run.runId, signal),
    (stopped) => ({
      id: 'stop',
      kind: 'info',
      title: t('ops.t100.run.stopRequested', { time: formatShanghai(stopped.stopRequestedAt) ?? '-' }),
    }),
  )
}

// ---------------------------------------------------------------- derived view state
const schedule = computed(() => scheduleView(config.value))
const scheduleText = computed(() => t(`ops.t100.schedule.${schedule.value.state}` as 'ops.t100.schedule.ready'))
// ready = success; busy = info (transient, not a fault); unavailable/paused = warning; none = neutral.
const scheduleTone = computed<'success' | 'info' | 'warning' | 'neutral'>(() => {
  const state = schedule.value.state
  return state === 'ready' ? 'success' : state === 'busy' ? 'info' : state === 'none' ? 'neutral' : 'warning'
})
const runChannel = (run: Top100Run): string => t(run.channel === 'manual' ? 'ops.t100.run.channel.manual' : 'ops.t100.run.channel.schedule')

const notices = computed<ScopeNotice[]>(() => {
  const list: ScopeNotice[] = []
  const current = config.value
  if (configReq.error.value && configReq.error.value.kind === 'unavailable') {
    list.push({ id: 'config-unavailable', kind: 'unavailable', title: t('ops.t100.setting.unavailable'), detail: configReq.error.value.reason })
  } else if (configReq.error.value && !current) {
    list.push({ id: 'config-error', kind: 'error', title: t('ops.t100.setting.unavailable'), detail: configReq.error.value.reason ?? configReq.error.value.message })
  }
  if (current?.categoryConfirmation.state === 'unconfirmed') {
    // The server reason is shown verbatim: the vendor contract is unconfirmed and nothing pretends it works.
    list.push({ id: 'unconfirmed', kind: 'unavailable', title: t('ops.t100.block.categoryUnconfirmed'), detail: current.categoryConfirmation.unavailableReason })
  }
  if (current?.dataLayer === 'unavailable') {
    list.push({ id: 'layer', kind: 'unavailable', title: t('ops.t100.snap.unavailable') })
  }
  const feedback = actionHere.value?.notice
  if (feedback) list.push(feedback)
  const run = openRun.value
  if (run) {
    const stopAt = run.stopRequestedAt ? formatShanghai(run.stopRequestedAt) : null
    list.push({
      id: 'open',
      kind: 'info',
      title: t('ops.t100.run.open', { channel: runChannel(run), state: runStateText(run.state) }),
      detail: stopAt ? t('ops.t100.run.stopRequested', { time: stopAt }) : run.progress ? t('ops.t100.run.progress', { progress: run.progress }) : null,
    })
  } else if (lastRun.value && (lastRun.value.state === 'failed' || lastRun.value.state === 'stopped')) {
    const failed = lastRun.value
    list.push({
      id: 'last',
      kind: failed.state === 'failed' ? 'error' : 'partial',
      title: t(failed.state === 'failed' ? 'ops.t100.run.failed' : 'ops.t100.run.stopped'),
      detail: [failed.errorMessage, failed.errorCode].filter(Boolean).join(' · ') || null,
    })
  }
  return list
})

const showToday = computed(() => filter.value.mode === 'today')
const emptyTitle = computed(() => (showToday.value && businessDate.value ? t('ops.t100.snap.emptyToday', { date: businessDate.value }) : t('ops.t100.snap.empty')))
const emptyDetail = computed(() => (filter.value.mode === 'range' ? t('ops.t100.snap.emptyRangeDetail') : t('ops.t100.snap.emptyDetail')))
const listPhase = computed(() => listReq.phase.value)
const detailPhase = computed(() => (detail.value ? 'success' : detailReq.phase.value))

// ---------------------------------------------------------------- movement view state of the selected snapshot
/** The held comparison, only while it belongs to the current scope AND the currently selected snapshot. */
const heldCompare = computed<CompareState | null>(() => {
  const held = compare.value
  return held && held.key === keyRef.value && held.snapshotId === selectedId.value ? held : null
})
const movements = computed<ReadonlyMap<string, RankMovement>>(() => {
  const held = heldCompare.value
  const value = detail.value
  return held && held.phase === 'ready' && value ? rankMovementIndex(value.products, held.products) : new Map<string, RankMovement>()
})
const movers = computed(() => {
  const held = heldCompare.value
  const value = detail.value
  return held && held.phase === 'ready' && value ? rankMovers(value.products, held.products) : { rises: [], falls: [] }
})
/** Explicit reason instead of movements: loading, no complete previous day, unreadable day, or an incomplete snapshot. */
const compareNotice = computed<{ kind: NoticeKind; title: string; detail: string | null } | null>(() => {
  const held = heldCompare.value
  if (!held || held.phase === 'ready') return null
  if (held.phase === 'loading') return { kind: 'info', title: t('ops.t100.compare.loading', { date: held.priorDate }), detail: null }
  if (held.phase === 'missing') {
    return { kind: 'unavailable', title: t('ops.t100.compare.noBaseline'), detail: t('ops.t100.compare.noBaselineDetail', { date: held.priorDate }) }
  }
  if (held.phase === 'notComparable') return { kind: 'partial', title: t('ops.t100.compare.notComparable'), detail: t('ops.t100.compare.notComparableDetail') }
  return { kind: 'error', title: t('ops.t100.compare.error'), detail: t('ops.t100.compare.errorDetail', { date: held.priorDate, reason: held.reason ?? '-' }) }
})
/** Tooltip of the 变化 column while it cannot be compared: the dash of "unchanged" must never mean "not compared". */
const movementNote = computed<string | null>(() => {
  const notice = compareNotice.value
  return notice === null ? null : [notice.title, notice.detail].filter(Boolean).join(' · ')
})
const baselineText = computed<string | null>(() => {
  const held = heldCompare.value
  if (!held || held.phase !== 'ready' || !held.prior) return null
  return t('ops.t100.compare.matched', { date: held.prior.businessDate, time: formatShanghai(held.prior.publishedAt) ?? '-' })
})
const selectedDate = computed(() => filter.value.mode === 'date' ? filter.value.date : businessDate.value ?? '')
function changeDate(event: Event): void {
  const date = (event.target as HTMLInputElement).value
  if (isIsoDate(date)) filter.value = { mode: 'date', date, from: null, to: null }
}
</script>

<template>
  <div class="t100p">
    <header class="t100p__toolbar">
      <div class="t100p__scope">
        <span class="t100p__title">{{ projectName }} · {{ siteLabel }}</span>
        <template v-if="config">
          <span class="od-pill">{{ providerName(config.providerId, config.providerName) }}</span>
          <span class="od-pill od-mono">{{ config.categoryNodeId }}</span>
        </template>
        <TagBadge :tone="scheduleTone" :label="scheduleText" />
        <TagBadge v-if="shownRun" :tone="runTone(shownRun.state)" :label="runStateText(shownRun.state)" />
      </div>

      <div class="t100p__actions">
        <el-button v-if="!config && configLoaded" size="small" type="primary" :disabled="busy || configReq.error.value !== null" @click="openSetting">{{ t('ops.t100.setting.create') }}</el-button>
        <template v-if="config">
          <el-button size="small" :disabled="busy" @click="openSetting">{{ t('ops.t100.setting.edit') }}</el-button>
          <el-button size="small" :disabled="busy" @click="toggleEnabled">{{ config.enabled ? t('ops.t100.schedule.pause') : t('ops.t100.schedule.resume') }}</el-button>
          <el-button size="small" type="warning" plain :loading="actionHere?.kind === 'refresh' && busy" :disabled="busy || refreshBlocked !== null" :title="refreshBlocked ?? undefined" @click="requestRefresh">{{ actionHere?.kind === 'refresh' && busy ? t('ops.t100.refresh.busy') : t('ops.t100.refresh.label') }}</el-button>
          <el-button v-if="openRun" size="small" type="warning" plain :disabled="busy" @click="requestStop">{{ t('ops.t100.run.stop') }}</el-button>
        </template>
        <label class="t100p__date">
          <span>{{ t('ops.t100.filter.date') }}</span>
          <input type="date" :value="selectedDate" :max="businessDate ?? undefined" @change="changeDate" />
        </label>
      </div>

      <div v-if="(refreshBlocked && config) || (schedule.state === 'unavailable' && schedule.reason) || configReq.error.value" class="t100p__status">
        <span v-if="refreshBlocked && config" class="t100p__reason">{{ refreshBlocked }}</span>
        <span v-if="schedule.state === 'unavailable' && schedule.reason" class="t100p__reason">{{ schedule.reason }}</span>
        <el-button v-if="configReq.error.value" size="small" @click="loadConfig">{{ t('state.retry') }}</el-button>
      </div>
    </header>

    <OpScopeNotices v-if="notices.length > 0" :items="notices" />
    <DataState :phase="listPhase" :error="listReq.error.value" :has-data="snapshots.length > 0 || heldSignature !== null" :is-empty="snapshots.length === 0 && heldSignature !== null && !listFailed" :empty-title="emptyTitle" :empty-detail="emptyDetail" :skeleton-rows="3" @retry="reloadList" />

    <section v-if="selectedId" v-table-viewport="'.t100t'" class="od-panel t100p__workspace" :aria-label="t('ops.t100.table.title')">
      <DataState
        :phase="detailPhase"
        :error="detailReq.error.value"
        :has-data="detail !== null"
        :is-empty="detail !== null && detail.products.length === 0"
        :empty-title="t('ops.t100.table.empty')"
        :skeleton-rows="6"
        @retry="detailReq.handle.retry()"
      >
        <div v-if="detail" class="t100p__content">
          <StateNotice
            v-if="detail.completeness === 'partial'"
            kind="partial"
            variant="banner"
            :title="t('ops.t100.prov.partial', { n: detail.productCount, expected: detail.expectedCount })"
          />

          <T100Movers
            :rises="movers.rises"
            :falls="movers.falls"
            :notice="compareNotice"
            :current-date="heldCompare?.currentDate ?? detail.businessDate"
            :prior-date="heldCompare?.priorDate ?? dayBefore(detail.businessDate)"
            :baseline-text="baselineText"
            @retry="retryComparison"
          />

          <div class="t100p__ledger">
            <div class="od-panel__head">
              <h2 class="od-panel__title">{{ t('ops.t100.table.title') }}</h2>
              <div class="od-panel__meta">
                <span class="od-pill yfn-num">{{ detail.businessDate }}</span>
                <span class="od-pill" :title="detail.categoryLabel" :aria-label="detail.categoryLabel">{{ categoryDisplayName(detail.categoryLabel) }}</span>
                <span class="od-pill">{{ providerName(detail.providerId, detail.providerName) }}</span>
                <span class="od-pill yfn-num">{{ t('ops.t100.snap.count', { n: detail.productCount, expected: detail.expectedCount }) }}</span>
                <span class="od-pill od-mono">{{ detail.currency }}</span>
                <span v-if="detail.collectedAt" class="yfn-num">{{ formatShanghai(detail.collectedAt) }}</span>
              </div>
            </div>
            <T100Table
              :products="detail.products"
              :snapshot-currency="detail.currency"
              :movements="movements"
              :movement-note="movementNote"
            />
            <p class="od-note t100p__legend">{{ t('ops.t100.table.unknownLegend') }} {{ t('ops.t100.prov.raw') }}</p>
          </div>
        </div>
      </DataState>
    </section>
  </div>

  <T100SettingDialog
    v-model:open="settingOpen"
    :config="config"
    :project-name="projectName"
    :busy="busy"
    :error="settingError"
    :unconfirmed-providers="unconfirmedProviders"
    @save="saveSetting"
    @remove="removeSetting"
  />
</template>

<style scoped>
.t100p {
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-width: 0;
}

.t100p__toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 6px 12px;
  padding: 7px 10px;
  border: 1px solid var(--yfn-border);
  border-radius: var(--yfn-radius-panel);
  background: var(--yfn-surface-panel);
  box-shadow: var(--yfn-shadow-panel);
}

.t100p__scope,
.t100p__actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.t100p__actions {
  margin-left: auto;
}

.t100p__actions :deep(.el-button + .el-button) {
  margin-left: 0;
}

.t100p__title {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: var(--yfn-fs-base);
  font-weight: var(--yfn-fw-bold);
  color: var(--yfn-text-primary);
}

.t100p__title::before {
  content: '';
  width: 3px;
  height: 12px;
  border-radius: var(--yfn-radius-sm);
  background: var(--yfn-brand-600);
}

.t100p__date {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: var(--yfn-fs-xs);
  font-weight: var(--yfn-fw-semibold);
  color: var(--yfn-text-secondary);
}

.t100p__date input {
  min-width: 0;
  max-width: 100%;
  height: 26px;
  padding: 0 7px;
  border: 1px solid var(--yfn-border);
  border-radius: var(--yfn-radius-md);
  background: var(--yfn-surface-subtle);
  color: var(--yfn-text-primary);
  font: inherit;
  font-size: var(--yfn-fs-sm);
  font-variant-numeric: tabular-nums;
  transition: var(--yfn-transition-colors);
}

.t100p__date input:hover {
  border-color: var(--yfn-border-strong);
  background: var(--yfn-surface-panel);
}

.t100p__date input:focus-visible {
  outline: none;
  border-color: var(--yfn-brand-600);
  background: var(--yfn-surface-panel);
  box-shadow: var(--yfn-brand-focus-glow);
}

.t100p__status {
  display: flex;
  flex-basis: 100%;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 12px;
  padding-top: 6px;
  border-top: 1px solid var(--yfn-border-subtle);
}

.t100p__reason {
  color: var(--yfn-warning-600);
  font-size: var(--yfn-fs-xs);
  font-weight: var(--yfn-fw-medium);
}

.t100p__content,
.t100p__ledger {
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-width: 0;
}

.t100p__ledger {
  padding-top: 8px;
  border-top: 1px solid var(--yfn-border-subtle);
}

.t100p__legend {
  padding-top: 2px;
}

@media (max-width: 767px) {
  .t100p__actions {
    margin-left: 0;
    width: 100%;
  }
}
</style>

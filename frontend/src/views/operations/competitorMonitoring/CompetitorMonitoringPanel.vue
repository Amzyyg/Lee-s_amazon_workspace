<script setup lang="ts">
// Competitor monitoring tab. Keyed by project + site by the parent: the current scope tabs decide every read and write.
// "Reload display" and the date picker only read saved data. The single dispatch here is one operator-confirmed manual
// snapshot of this scope, requested from the server, which gates it and records the accepted request itself.
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import { ElPopconfirm as epPopconfirm } from 'element-plus/es/components/popconfirm/index'
import {
  fetchCompetitorConfig, fetchCompetitorProducts, fetchCompetitorRefreshRun, isCompetitorRunFinished,
  saveCompetitorConfig, startCompetitorRefresh,
  type CompetitorConfigState, type CompetitorProduct, type CompetitorProducts, type CompetitorRefreshRun, type WatchItem,
} from '../../../api/competitorMonitoring'
import { toApiError } from '../../../api/http'
import type { ScopeRef } from '../../../types/operations'
import { t } from '../../../i18n'
import { registerLocalElementPlus } from '../../../plugins/elementPlus'
import { isIsoDate } from '../top100/top100Format'
import { addDaysIso } from '../operationsFormat'
import CompetitorDayComparison from './CompetitorDayComparison.vue'
import {
  addWatchItems, couponView, parseAsinInput, removeWatchItem, sameWatchItems, setWatchEnabled, stateText,
} from './competitorCards'
import 'element-plus/theme-chalk/el-popconfirm.css'

registerLocalElementPlus(epPopconfirm)

const props = defineProps<{ scope: ScopeRef }>()

const state = shallowRef<CompetitorConfigState | null>(null)
const products = shallowRef<CompetitorProducts | null>(null)
const previousProducts = shallowRef<CompetitorProducts | null>(null)
const previousError = ref('')
const priorDate = computed(() => isIsoDate(date.value) ? addDaysIso(date.value, -1) : '')
const previousByAsin = computed(() => new Map(previousProducts.value?.items.map(item => [item.asin, item]) ?? []))
const date = ref('')
const loading = ref(false)
const productsLoading = ref(false)
/** The previous-day read is still in flight: the comparison column says so instead of claiming there is no data. */
const previousLoading = ref(false)
const error = ref('')
const productsError = ref('')
const brokenImages = ref<ReadonlySet<string>>(new Set())

const settingsOpen = ref(false)
const draft = ref<WatchItem[]>([])
const addText = ref('')
const addInvalid = ref<string[]>([])
const addExisting = ref<string[]>([])
const saving = ref(false)
const writeError = ref('')

let configController: AbortController | null = null
let productsController: AbortController | null = null
let saveController: AbortController | null = null

const message = (e: unknown): string => { const a = toApiError(e); return a.reason ?? a.message }
const enabledCount = computed(() => state.value?.config.items.filter(item => item.enabled).length ?? 0)
const dirty = computed(() => !!state.value && !sameWatchItems(state.value.config.items, draft.value))
const runLabel = computed(() => {
  const status = state.value?.lastRun?.state
  if (!status) return t('km.noRun')
  return ({ pending: t('km.pending'), processing: t('km.processing'), completed: t('km.completed'), failed: t('km.failed'), stopped: t('km.stopped') } as Record<string, string>)[status] ?? status
})

// ---------------------------------------------------------------- immediate manual snapshot ("Fetch now")
const activeRun = shallowRef<CompetitorRefreshRun | null>(null)
const runWarnings = ref<string[]>([])
const starting = ref(false)
/** The start request got no clear answer: nothing is resent until the current state has been read again. */
const outcomeUnknown = ref(false)
const fetchError = ref('')
const pollError = ref('')
let pollTimer: ReturnType<typeof setInterval> | null = null
let pollInFlight = false
const POLL_MS = 15_000

const runStateText = (value: string) => ({ pending: t('km.runState.pending'), processing: t('km.runState.processing'), completed: t('km.runState.completed'), failed: t('km.runState.failed'), stopped: t('km.runState.stopped') } as Record<string, string>)[value] ?? value
const runAlertType = computed<'info' | 'success' | 'warning' | 'error'>(() => {
  const value = activeRun.value?.state
  return value === 'completed' ? 'success' : value === 'failed' ? 'error' : value === 'stopped' ? 'warning' : 'info'
})
const runDescription = computed(() => {
  const run = activeRun.value
  if (!run) return ''
  if (!isCompetitorRunFinished(run.state)) return t('cm.runOpenNote')
  const detail = [run.errorCode, run.errorMessage, ...run.notes].filter(Boolean).join(' · ')
  return run.state === 'completed' ? [t('cm.runDoneNote'), detail].filter(Boolean).join(' · ') : detail
})
/** A run of this project/site is still open: the accepted one being tracked, or (before any is tracked) the last one reported. */
const runOpen = computed(() => {
  const run = activeRun.value
  if (run) return !isCompetitorRunFinished(run.state)
  const last = state.value?.lastRun
  return !!last && !isCompetitorRunFinished(last.state)
})
/** Empty = Fetch now may start; otherwise the visible reason it cannot. Only the SAVED watchlist counts. */
const fetchBlock = computed(() => {
  const saved = state.value
  if (!saved || loading.value || saving.value) return t('cm.fetchBlockedLoading')
  if (starting.value) return t('cm.fetchBlockedStarting')
  if (outcomeUnknown.value) return t('cm.fetchBlockedUnknown')
  if (runOpen.value) return t('cm.fetchBlockedRunning')
  if (!saved.config.items.length) return t('cm.fetchBlockedEmpty')
  if (!enabledCount.value) return t('cm.fetchBlockedNoTargets')
  return ''
})

// A run the server already reports as open (e.g. after a page reload) is tracked read-only; nothing is started.
function adoptOpenRun(next: CompetitorConfigState) {
  const last = next.lastRun
  if (!last?.requestId || isCompetitorRunFinished(last.state) || activeRun.value?.requestId === last.requestId) return
  activeRun.value = {
    requestId: last.requestId, state: last.state, channel: null, requestedAt: last.requestedAt ?? null,
    startedAt: null, finishedAt: last.finishedAt, errorCode: last.errorCode, errorMessage: null, notes: [],
  }
  runWarnings.value = []
}
async function startFetch() {
  if (fetchBlock.value) return
  starting.value = true
  fetchError.value = ''
  pollError.value = ''
  runWarnings.value = []
  try {
    const answer = await startCompetitorRefresh(props.scope, new AbortController().signal)
    activeRun.value = answer.run
    runWarnings.value = answer.warnings
    if (isCompetitorRunFinished(answer.run.state)) await load()
  } catch (e) {
    const api = toApiError(e)
    if (api.kind === 'aborted') return
    // No clear answer (timeout, lost connection, unreadable 2xx): the server may or may not have accepted it. Never
    // resend; read the current state instead.
    if (api.kind === 'timeout' || api.kind === 'network' || (api.kind === 'invalid' && api.status !== null && api.status < 300)) {
      outcomeUnknown.value = true
      fetchError.value = t('cm.fetchUnknown')
      await load()
    } else {
      const reason = [api.code, api.reason ?? api.detail ?? api.message].filter(Boolean).join(' · ')
      fetchError.value = t('cm.fetchError', { reason })
    }
  } finally { starting.value = false }
}
// Read-only status polling, only while the tracked run is open and the tab is visible. It never calls a paid API.
async function pollRun() {
  const run = activeRun.value
  if (!run || isCompetitorRunFinished(run.state) || pollInFlight) return
  pollInFlight = true
  try {
    const answer = await fetchCompetitorRefreshRun(props.scope, run.requestId, new AbortController().signal)
    if (activeRun.value?.requestId !== run.requestId) return
    activeRun.value = answer.run
    runWarnings.value = answer.warnings
    pollError.value = ''
    if (isCompetitorRunFinished(answer.run.state)) await load()
  } catch (e) {
    if (toApiError(e).kind !== 'aborted') pollError.value = t('cm.pollError', { reason: message(e) })
  } finally { pollInFlight = false }
}
function stopPolling() { if (pollTimer !== null) clearInterval(pollTimer); pollTimer = null }
watch(() => (activeRun.value && !isCompetitorRunFinished(activeRun.value.state) ? activeRun.value.requestId : null), id => {
  stopPolling()
  if (!id) return
  pollTimer = setInterval(() => { if (typeof document === 'undefined' || document.visibilityState === 'visible') void pollRun() }, POLL_MS)
  void pollRun()
})

async function load() {
  configController?.abort()
  const controller = new AbortController()
  configController = controller
  loading.value = true
  error.value = ''
  try {
    const next = await fetchCompetitorConfig(props.scope, controller.signal)
    if (controller.signal.aborted) return
    state.value = next
    outcomeUnknown.value = false
    adoptOpenRun(next)
    if (!isIsoDate(date.value)) date.value = next.businessDate
    // The saved-day reads start now but are not awaited: `loading` (Settings / Fetch now gate) reflects the config read only.
    void loadProducts()
  } catch (e) {
    if (controller.signal.aborted) return
    state.value = null
    products.value = null
    previousProducts.value = null
    error.value = `${t('cm.loadFailed')} ${message(e)}`
  } finally { if (configController === controller) loading.value = false }
}

/**
 * Reads one saved day plus the day before it. The two reads are independent: the selected day alone decides when the cards
 * appear (`productsLoading`), the previous day only fills the comparison column (`previousLoading`, `previousError`).
 * A newer request (date change, reload) supersedes the older one, whose answers and flags are ignored.
 */
async function loadProducts() {
  productsController?.abort()
  const controller = new AbortController()
  productsController = controller
  products.value = null
  previousProducts.value = null
  previousError.value = ''
  brokenImages.value = new Set()
  productsError.value = ''
  if (!isIsoDate(date.value)) { productsLoading.value = false; previousLoading.value = false; productsError.value = t('cm.dateInvalid'); return }
  productsLoading.value = true
  previousLoading.value = true
  const selected = date.value
  const previous = addDaysIso(selected, -1)
  await Promise.all([
    fetchCompetitorProducts(props.scope, selected, controller.signal).then(result => {
      if (!controller.signal.aborted) products.value = result
    }).catch(e => { if (!controller.signal.aborted) productsError.value = `${t('cm.productsFailed')} ${message(e)}` })
      .finally(() => { if (productsController === controller) productsLoading.value = false }),
    fetchCompetitorProducts(props.scope, previous, controller.signal).then(result => {
      if (!controller.signal.aborted) previousProducts.value = result
    }).catch(e => { if (!controller.signal.aborted) previousError.value = `${previous}：${message(e)}` })
      .finally(() => { if (productsController === controller) previousLoading.value = false }),
  ])
}

function resetDate() {
  if (!state.value) return
  date.value = state.value.businessDate
  void loadProducts()
}

function shiftDate(delta: number) {
  if (!isIsoDate(date.value) || !state.value) return
  const next = addDaysIso(date.value, delta)
  if (next > state.value.businessDate) return
  date.value = next
  void loadProducts()
}

function openSettings() {
  if (!state.value) return
  draft.value = state.value.config.items.map(item => ({ ...item }))
  addText.value = ''
  addInvalid.value = []
  addExisting.value = []
  writeError.value = ''
  settingsOpen.value = true
}

function addAsins() {
  const parsed = parseAsinInput(addText.value)
  const result = addWatchItems(draft.value, parsed.asins)
  draft.value = result.items
  addInvalid.value = parsed.invalid
  addExisting.value = result.existing
  // Invalid tokens stay in the box so they can be corrected; accepted ones are consumed.
  addText.value = parsed.invalid.join('\n')
}

async function save() {
  if (saving.value || !state.value) return
  saveController?.abort()
  const controller = new AbortController()
  saveController = controller
  saving.value = true
  writeError.value = ''
  try {
    await saveCompetitorConfig(props.scope, draft.value, controller.signal)
    if (controller.signal.aborted) return
    settingsOpen.value = false
    await load()
  } catch (e) { if (!controller.signal.aborted) writeError.value = message(e) }
  finally { if (saveController === controller) saving.value = false }
}

function imageShown(product: CompetitorProduct): boolean {
  return !!product.imageUrl && !brokenImages.value.has(product.asin)
}
function markBroken(asin: string) { brokenImages.value = new Set([...brokenImages.value, asin]) }

onMounted(() => { void load() })
onBeforeUnmount(() => { configController?.abort(); productsController?.abort(); saveController?.abort(); stopPolling() })
</script>

<template>
  <section class="od-panel cp-panel" :aria-label="t('cm.title')">
    <header class="cp-toolbar">
      <div class="cp-toolbar__lead">
        <div class="cp-toolbar__title-row">
          <h2>{{ t('cm.title') }}</h2>
          <template v-if="state">
            <span class="od-pill yfn-num">{{ t('cm.summary', { enabled: enabledCount, total: state.config.items.length }) }}</span>
            <span class="od-pill" :class="{ 'od-pill--brand': runOpen, 'od-pill--danger': !!state.lastRun?.errorCode }">
              {{ runLabel }}<template v-if="state.lastRun?.errorCode"> · {{ state.lastRun.errorCode }}</template>
            </span>
          </template>
        </div>
      </div>
      <div class="cp-actions">
        <div class="cp-date" role="group" :aria-label="t('cm.date')">
          <el-button size="small" :disabled="!state || !date" :aria-label="t('cm.previousDay')" @click="shiftDate(-1)">&lt;</el-button>
          <input v-model="date" type="date" :max="state?.businessDate" :disabled="!state" :aria-label="t('cm.date')" :title="t('cm.dateHint')" @change="loadProducts" />
          <el-button size="small" :disabled="!state || !date || date >= state.businessDate" :aria-label="t('cm.nextDay')" @click="shiftDate(1)">&gt;</el-button>
        </div>
        <el-button v-if="state && date !== state.businessDate" size="small" @click="resetDate">{{ state.businessDate }}</el-button>
        <el-button size="small" :loading="loading" @click="load">{{ t('cm.reload') }}</el-button>
        <el-popconfirm :title="t('cm.fetchConfirm', { selected: enabledCount })" :confirm-button-text="t('cm.fetchStart')" :cancel-button-text="t('km.cancel')" :width="320" :disabled="!!fetchBlock" @confirm="startFetch">
          <template #reference><el-button size="small" type="warning" plain :loading="starting" :disabled="!!fetchBlock" :title="t('cm.fetchTitle')">{{ t('cm.fetchNow') }}</el-button></template>
        </el-popconfirm>
        <el-button size="small" type="primary" :disabled="!state || loading" @click="openSettings">{{ t('cm.settings') }}</el-button>
      </div>
    </header>
    <p v-if="state && fetchBlock" class="cp-hint" role="status">{{ fetchBlock }}</p>
    <el-alert v-if="error" type="error" :title="error" :closable="false" />
    <el-alert v-if="fetchError" :type="outcomeUnknown ? 'warning' : 'error'" :title="fetchError" :closable="false" />
    <el-alert v-if="activeRun" :type="runAlertType" :title="t('cm.runStatus', { state: runStateText(activeRun.state) })" :description="runDescription" :closable="false" role="status" />
    <el-alert v-for="warning in runWarnings" :key="warning" type="warning" :title="warning" :closable="false" />
    <el-alert v-if="pollError" type="error" :title="pollError" :closable="false" />
    <template v-if="state">
      <el-alert v-if="productsError" type="error" :title="productsError" :closable="false" />
      <el-alert v-if="previousError" type="warning" :title="previousError" :closable="false" />
      <p v-if="!state.config.items.length" class="cp-empty">{{ t('cm.empty') }}</p>
      <p v-else-if="productsLoading" class="cp-summary">…</p>
      <div v-else-if="products" class="cp-gridwrap">
        <ul class="cp-grid" :aria-label="t('cm.cards')">
          <li v-for="product in products.items" :key="product.asin" class="cp-card" :class="{ 'cp-card--idle': product.status !== 'available' }">
            <div class="cp-card__media">
              <img v-if="imageShown(product)" :src="product.imageUrl ?? ''" :alt="t('cm.imageAlt', { asin: product.asin })" loading="lazy" decoding="async" referrerpolicy="no-referrer" width="44" height="44" @error="markBroken(product.asin)" />
              <span v-else class="cp-missing" :title="t('cm.noImage')">{{ t('cm.noImage') }}</span>
            </div>
            <div class="cp-card__body">
              <div class="cp-card__context">
                <div class="cp-card__head">
                  <strong class="cp-asin">{{ product.asin }}</strong>
                  <span class="cp-tag" :class="{ 'cp-tag--off': !product.enabled }">{{ product.enabled ? t('cm.on') : t('cm.off') }}</span>
                  <span v-if="product.status === 'available' && product.dataDate && product.dataDate !== products.date" class="od-pill od-pill--warn yfn-num">
                    {{ t('cm.sourceDate', { date: product.dataDate }) }}
                  </span>
                </div>
                <p v-if="stateText(product)" class="cp-state">{{ stateText(product) }}</p>
                <template v-if="product.status === 'available'">
                  <p class="cp-title" :class="{ 'cp-muted': !product.title }" :title="product.title ?? undefined">{{ product.title ?? t('cm.noTitle') }}</p>
                  <dl class="cp-facts">
                    <dt>{{ t('cm.coupon') }}</dt>
                    <dd :class="{ 'cp-muted': couponView(product).kind !== 'text' }">{{ couponView(product).text }}</dd>
                  </dl>
                </template>
              </div>
              <CompetitorDayComparison :current="product" :previous="previousByAsin.get(product.asin) ?? null" :current-date="date" :previous-date="priorDate" :today="state.businessDate" :previous-failed="!!previousError" :previous-loading="previousLoading" />
            </div>
          </li>
        </ul>
      </div>
    </template>
  </section>
  <el-dialog v-model="settingsOpen" :title="t('cm.settingsTitle')" width="min(620px, 94vw)" :close-on-click-modal="!saving" :show-close="!saving">
    <div class="cp-dlg">
      <p class="cp-dlg__note">{{ t('cm.settingsHint') }} · {{ t('cm.newOff') }}</p>
      <div class="cp-dlg__add-box">
        <label class="cp-add">{{ t('cm.addLabel') }}
          <el-input v-model="addText" type="textarea" :rows="3" :disabled="saving" :aria-label="t('cm.addLabel')" />
        </label>
        <div class="cp-dlg__add-foot">
          <span class="cp-muted">{{ t('cm.costHint') }}</span>
          <el-button size="small" :disabled="saving || !addText.trim()" @click="addAsins">{{ t('cm.add') }}</el-button>
        </div>
      </div>
      <el-alert v-if="addInvalid.length" type="warning" :title="t('cm.invalid', { list: addInvalid.join(', ') })" :closable="false" />
      <el-alert v-if="addExisting.length" type="info" :title="t('cm.existing', { list: addExisting.join(', ') })" :closable="false" />
      <p v-if="!draft.length" class="cp-summary">{{ t('cm.listEmpty') }}</p>
      <ul v-else class="cp-list">
        <li v-for="item in draft" :key="item.asin">
          <span class="cp-asin">{{ item.asin }}</span>
          <el-switch size="small" :model-value="item.enabled" :disabled="saving" :aria-label="t('cm.enableAsin', { asin: item.asin })" :active-text="t('cm.on')" :inactive-text="t('cm.off')" @change="draft = setWatchEnabled(draft, item.asin, $event === true)" />
          <el-button size="small" link type="danger" :disabled="saving" :aria-label="t('cm.removeAria', { asin: item.asin })" @click="draft = removeWatchItem(draft, item.asin)">{{ t('cm.remove') }}</el-button>
        </li>
      </ul>
      <el-alert v-if="writeError" type="error" :title="writeError" :closable="false" />
    </div>
    <template #footer>
      <el-button size="small" :disabled="saving" @click="settingsOpen = false">{{ t('km.cancel') }}</el-button>
      <el-button size="small" type="primary" :loading="saving" :disabled="!dirty" @click="save">{{ t('cm.save') }}</el-button>
    </template>
  </el-dialog>
</template>

<style scoped>
/* ERP competitor ledger: compact product identity + precision day-over-day comparison. */
.cp-panel { padding: var(--yfn-panel-pad); min-width: 0; gap: var(--yfn-space-2); }
.cp-toolbar { display: flex; align-items: center; justify-content: space-between; gap: 6px 12px; flex-wrap: wrap; margin: calc(var(--yfn-panel-pad) * -1) calc(var(--yfn-panel-pad) * -1) 0; padding: 7px 12px; background: var(--yfn-surface-head); border-bottom: 1px solid var(--yfn-border); }
.cp-toolbar__lead { min-width: 0; }
.cp-toolbar__title-row { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
h2 { display: inline-flex; align-items: center; gap: 6px; margin: 0; font-size: var(--yfn-panel-title-fs); font-weight: var(--yfn-fw-semibold); color: var(--yfn-text-primary); }
h2::before { content: ''; width: 3px; height: 12px; border-radius: 2px; background: var(--yfn-brand-600); }
.cp-actions { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.cp-actions :deep(.el-button + .el-button) { margin-left: 0; }
.cp-summary, .cp-muted { margin: 0; font-size: var(--yfn-fs-xs); color: var(--yfn-text-secondary); }
.cp-empty { margin: 0; padding: 14px 12px; border: 1px dashed var(--yfn-border-strong); border-radius: var(--yfn-radius-md); background: var(--yfn-surface-subtle); font-size: var(--yfn-fs-sm); color: var(--yfn-text-secondary); }
.cp-date { font-size: var(--yfn-fs-xs); display: inline-flex; align-items: center; gap: 3px; color: var(--yfn-text-secondary); }
input[type=date] { height: 26px; border: 1px solid var(--yfn-border-strong); padding: 0 6px; border-radius: var(--yfn-radius-sm); background: var(--yfn-surface-panel); color: var(--yfn-text-primary); font: inherit; font-size: var(--yfn-fs-sm); font-variant-numeric: tabular-nums; transition: var(--yfn-transition-colors); }
input[type=date]:hover { border-color: var(--yfn-gray-400); }
input[type=date]:focus-visible { border-color: var(--yfn-brand-500); outline: none; box-shadow: var(--yfn-brand-focus-glow); }
.cp-gridwrap { min-width: 0; }
.cp-grid { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: minmax(0, 1fr); gap: 0; border: 1px solid var(--yfn-border); border-radius: var(--yfn-radius-panel); overflow: hidden; }
.cp-card { display: grid; grid-template-columns: 48px minmax(0, 1fr); gap: 10px; min-width: 0; padding: 8px 10px; border-bottom: 1px solid var(--yfn-border-subtle); background: var(--yfn-surface-panel); }
.cp-card:last-child { border-bottom: 0; }
.cp-card:hover { background: var(--yfn-table-row-hover); }
.cp-card--idle { background: var(--yfn-surface-subtle); }
.cp-card__media { width: 48px; height: 48px; display: flex; align-items: center; justify-content: center; border: 1px solid var(--yfn-border); border-radius: var(--yfn-radius-sm); overflow: hidden; background: var(--yfn-surface-panel); }
.cp-card__media img { width: 42px; height: 42px; max-width: 100%; object-fit: contain; }
.cp-missing { padding: 3px; font-size: 10px; line-height: 1.2; text-align: center; color: var(--yfn-text-muted); }
.cp-card--idle .cp-card__media { background: var(--yfn-surface-sunken); }
.cp-card__body { display: grid; gap: 6px 12px; min-width: 0; }
.cp-card__context { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
.cp-card__head { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
@media (min-width: 1180px) { .cp-card__body { grid-template-columns: minmax(200px, 1fr) minmax(380px, 2.1fr); align-items: start; } }
@media (max-width: 639px) { .cp-card { grid-template-columns: minmax(0, 1fr); } }
.cp-asin { font-family: var(--yfn-font-mono); font-size: var(--yfn-fs-sm); font-weight: var(--yfn-fw-semibold); color: var(--yfn-text-primary); }
.cp-tag { flex: none; font-size: var(--yfn-fs-xs); font-weight: var(--yfn-fw-semibold); line-height: 18px; padding: 0 6px; border: 1px solid var(--yfn-success-border); border-radius: var(--yfn-radius-sm); background: var(--yfn-success-50); color: var(--yfn-trend-up-fg); }
.cp-tag--off { border-color: var(--yfn-border); background: var(--yfn-surface-sunken); color: var(--yfn-text-secondary); }
.cp-title { margin: 0; font-size: var(--yfn-fs-sm); line-height: 1.35; color: var(--yfn-text-body); display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; overflow-wrap: anywhere; }
.cp-hint { margin: 0; font-size: var(--yfn-fs-xs); color: var(--yfn-text-secondary); }
.cp-state { margin: 0; font-size: var(--yfn-fs-xs); color: var(--yfn-text-secondary); }
.cp-facts { margin: 0; display: grid; grid-template-columns: auto 1fr; gap: 2px 8px; font-size: var(--yfn-fs-xs); }
.cp-facts dt { color: var(--yfn-text-muted); }
.cp-facts dd { margin: 0; min-width: 0; overflow-wrap: anywhere; color: var(--yfn-text-body); }
.cp-dlg { display: flex; flex-direction: column; gap: 8px; }
.cp-dlg__note { margin: 0; font-size: var(--yfn-fs-xs); color: var(--yfn-text-secondary); }
.cp-dlg__add-box { display: flex; flex-direction: column; gap: 6px; padding: 8px 10px; border: 1px solid var(--yfn-border); border-radius: var(--yfn-radius-md); background: var(--yfn-surface-subtle); }
.cp-dlg__add-foot { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.cp-add { display: flex; flex-direction: column; gap: 4px; font-size: var(--yfn-fs-xs); font-weight: var(--yfn-fw-semibold); color: var(--yfn-text-secondary); }
.cp-list { list-style: none; margin: 0; padding: 0; max-height: 36vh; overflow: auto; border: 1px solid var(--yfn-border); border-radius: var(--yfn-radius-md); background: var(--yfn-surface-panel); }
.cp-list li { display: flex; align-items: center; justify-content: space-between; gap: var(--yfn-space-2); padding: 5px 10px; border-bottom: 1px solid var(--yfn-border-subtle); transition: background-color var(--yfn-dur-fast) var(--yfn-ease); }
.cp-list li:last-child { border-bottom: 0; }
.cp-list li:hover { background: var(--yfn-table-row-hover); }
.cp-list .cp-asin { flex: 1; }
@media (max-width: 600px) { .cp-actions { gap: 4px; } .cp-panel { padding: var(--yfn-space-3); } .cp-toolbar { margin: calc(var(--yfn-space-3) * -1) calc(var(--yfn-space-3) * -1) 0; } }
</style>

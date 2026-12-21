<script setup lang="ts">
// Full-page diagnostic workspace of ONE ASIN of one exact shop (GET /business-diagnostics/asin, requested when the page
// opens; nothing is prefetched for other ASINs). It is the body of the independent ASIN page, not an overlay.
// Order: identity header (thumbnail, ASIN, title, shop, date + currency, ONE vertical action column) → exactly four recent-7
// KPI cards → loss diagnosis (left, prioritised) beside its focused evidence (right: profit / ads / stock) → optional
// evidence tabs (7/14/30, 30-day trend, profit bridge, rule hits). A scope change aborts the request in flight and clears the
// previous result first; only the response that answers the CURRENT scope is ever shown.
import { computed, nextTick, ref, watch } from 'vue'
import { fetchDiagnosticsAsin } from '../../api/businessDiagnostics'
import { useRequest } from '../../composables/useRequest'
import { t } from '../../i18n'
import type { DiagnosticsAsinQuery } from '../../types/businessDiagnostics'
import type { DisplayCurrency } from '../../types/currency'
import { buildAsinKpis, buildLossDiagnosis, primaryEvidence, priorityRoots, type EvidenceTarget } from './asinDiagnosis'
import { cockpitLocation } from './asinRoute'
import BdAdExplorer from './BdAdExplorer.vue'
import BdAsinKpis from './BdAsinKpis.vue'
import BdBridge from './BdBridge.vue'
import BdErrorState from './BdErrorState.vue'
import BdFindings from './BdFindings.vue'
import BdLossDiagnosis from './BdLossDiagnosis.vue'
import BdPeriods from './BdPeriods.vue'
import BdProfitEvidence from './BdProfitEvidence.vue'
import BdQuality from './BdQuality.vue'
import BdStockPanel from './BdStockPanel.vue'
import BdThumb from './BdThumb.vue'
import BdTrendPanel from './BdTrendPanel.vue'
import { ASIN_TREND_METRICS, displayCurrency, shanghaiDate, shopLabel } from './diagnosticsFormat'

const props = defineProps<{
  scope: DiagnosticsAsinQuery
  timeZone: string
  titleId: string
  currencyModes: readonly DisplayCurrency[]
  ratesAvailable: boolean
  /** Date picker bounds from the options reply (null until it is loaded). */
  defaultEndDate: string | null
  lastCompleteDay: string | null
}>()
defineEmits<{ currency: [value: DisplayCurrency]; end: [value: string | null] }>()

const request = useRequest(fetchDiagnosticsAsin)
const explorer = ref<InstanceType<typeof BdAdExplorer> | null>(null)
const evidenceEl = ref<HTMLElement | null>(null)
const moreEl = ref<HTMLElement | null>(null)

// State refs are declared BEFORE the immediate scope watcher below (it writes them synchronously on setup).
type MoreTab = 'periods' | 'trend' | 'bridge' | 'rules'
const MORE: readonly MoreTab[] = ['periods', 'trend', 'bridge', 'rules']
const selected = ref<EvidenceTarget>('profit')
const more = ref<MoreTab | null>(null)
let appliedKey = ''

const scopeKey = computed(() => JSON.stringify(props.scope))
watch(
  scopeKey,
  () => {
    request.reset()
    selected.value = 'profit'
    more.value = null
    appliedKey = ''
    void request.run({ ...props.scope })
  },
  { immediate: true },
)

// Only a response that answers the CURRENT scope is shown; each query/refresh clears the previous result first.
const data = computed(() => {
  const held = request.data.value
  const params = request.dataParams.value
  return held !== null && params !== null && JSON.stringify(params) === scopeKey.value ? held : null
})
const unit = computed(() => displayCurrency(data.value?.conversion) ?? t('bd.currency.original'))
const unsupportedUnit = computed(() => displayCurrency(data.value?.conversion))
const shop = computed(() => (data.value ? shopLabel(data.value.identity.shop) : props.scope.marketId))

function refresh(): void {
  void request.run({ ...props.scope })
}

const backLink = computed(() => cockpitLocation(props.scope))

// ---- merged KPI cards, loss diagnosis and the focused evidence
const kpis = computed(() => (data.value === null ? [] : buildAsinKpis(data.value, unit.value)))
const adPriority = computed(() => (data.value === null ? null : (priorityRoots(data.value.advertising.campaignRoots).items[0]?.root ?? null)))
const diagnosis = computed(() => (data.value === null ? null : buildLossDiagnosis(data.value, unit.value, adPriority.value === null ? null : (adPriority.value.campaignName ?? adPriority.value.campaignId))))
// The first evidence follows the PRIMARY accounting investigation of an accepted response, once per scope: a refresh or any
// unrelated re-render never overwrites the evidence the user chose. Advertising shows its priority overview only (no request).
watch(diagnosis, (view) => {
  if (view === null || appliedKey === scopeKey.value) return
  appliedKey = scopeKey.value
  selected.value = primaryEvidence(view)
})
const snapshotDate = computed(() => shanghaiDate(data.value?.stock.asOf))
const EVIDENCE: readonly EvidenceTarget[] = ['profit', 'ads', 'stock']
// Source detail (stock / aging / diagnosis reason codes) belongs to the data-quality panel, never to the normal page.
const qualityReasons = computed(() => {
  const d = data.value
  if (d === null) return []
  return [...(d.profitDiagnosis?.reasonCodes ?? []), ...d.stock.reasonCodes, ...(d.stock.aging?.reasonCodes ?? [])]
})

function reveal(element: HTMLElement | null): void {
  const reduced = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  element?.scrollIntoView({ block: 'start', behavior: reduced ? 'auto' : 'smooth' })
}

/** An investigation entry opens its own evidence; the advertising entry goes straight to the direct applicable object when one is known. */
async function openEvidence(target: EvidenceTarget): Promise<void> {
  selected.value = target
  await nextTick()
  if (target === 'ads') {
    if (adPriority.value !== null) explorer.value?.openRoot(adPriority.value)
    else explorer.value?.openCampaignList()
  }
  reveal(evidenceEl.value)
}
async function onFindingDrill(): Promise<void> {
  selected.value = 'ads'
  await nextTick()
  explorer.value?.openCampaignList()
  reveal(evidenceEl.value)
}

// ---- optional evidence (collapsed by default: no page-long stack of every report)
function toggleMore(tab: MoreTab): void {
  more.value = more.value === tab ? null : tab
}
async function openBridge(): Promise<void> {
  more.value = 'bridge'
  await nextTick()
  reveal(moreEl.value)
}
</script>

<template>
  <div class="bd-ws" :aria-busy="request.phase.value === 'loading'" data-page="asin-diagnostics">
    <header class="bd-ws__head">
      <BdThumb :url="data?.identity.imageUrl ?? null" :asin="scope.asin" size="lg" />
      <div class="bd-ws__id">
        <div class="bd-ws__idrow">
          <h2 :id="titleId" class="bd-ws__asin">{{ scope.asin }}</h2>
          <span class="bd-ws__shop" :title="shop">{{ shop }}</span>
          <span v-if="data" class="bd-chip bd-chip--ghost bd-mono">{{ data.endDate }}</span>
        </div>
        <p class="bd-ws__title" :title="data?.identity.title ?? undefined">{{ data?.identity.title ?? (data ? t('bd.ws.noTitle') : '') }}</p>
      </div>
      <div class="bd-ws__actions" role="group" :aria-label="t('bd.asin.actions')">
        <el-button size="small" type="primary" plain :loading="request.phase.value === 'loading'" :disabled="request.phase.value === 'loading'" @click="refresh">{{ t('bd.toolbar.refresh') }}</el-button>
        <BdQuality v-if="data" :completeness="data.completeness" :coverage="data.coverage" :warnings="data.warnings" :reasons="qualityReasons" :panel-id="`${titleId}-quality`" />
        <router-link class="bd-ws__back" :to="backLink">{{ t('bd.ws.back') }}</router-link>
      </div>
    </header>

    <div v-if="request.phase.value === 'loading' && data === null" class="bd-skeleton bd-skeleton--ws" aria-busy="true">
      <p class="bd-skeleton__message" role="status">{{ t('bd.ws.loading') }}</p>
      <span v-for="index in 6" :key="index" class="bd-skeleton__row" aria-hidden="true" />
    </div>
    <BdErrorState v-else-if="request.error.value && data === null" :error="request.error.value" :not-found-text="t('bd.err.notFoundAsin')" @retry="request.retry" />

    <template v-else-if="data && diagnosis">
      <BdErrorState v-if="request.error.value" :error="request.error.value" @retry="request.retry" />
      <BdAsinKpis :cards="kpis" />

      <div class="bd-ws__split">
        <BdLossDiagnosis :view="diagnosis" :selected="selected" :heading-id="`${titleId}-dx`" @open="openEvidence" />

        <section ref="evidenceEl" class="bd-panel bd-evp" :aria-labelledby="`${titleId}-evidence`" data-section="evidence">
          <header class="bd-panel__head bd-evp__head">
            <div class="bd-evp__titlerow">
              <h2 :id="`${titleId}-evidence`" class="bd-panel__title">{{ selected === 'stock' ? t('bd.stock.title') : t(`bd.dx.evidence.${selected}`) }}</h2>
              <span v-if="selected === 'stock'" class="bd-stock__asof" :class="{ 'bd-muted': snapshotDate === null }" data-snapshot>{{ snapshotDate === null ? t('bd.stock.snapshotMissing') : t('bd.stock.snapshotDate', { date: snapshotDate }) }}</span>
            </div>
            <div class="bd-evp__tabs" role="tablist" :aria-label="t('bd.dx.evidenceTabs')">
              <button v-for="id in EVIDENCE" :key="id" type="button" role="tab" class="bd-evp__tab" :class="{ 'bd-evp__tab--on': selected === id }" :aria-selected="selected === id" @click="selected = id">{{ t(`bd.dx.evidence.${id}`) }}</button>
            </div>
          </header>
          <div v-show="selected === 'profit'" class="bd-evp__body" role="tabpanel"><BdProfitEvidence :diagnosis="data.profitDiagnosis" :unit="unit" @bridge="openBridge" /></div>
          <div v-show="selected === 'ads'" class="bd-evp__body" role="tabpanel">
            <BdAdExplorer ref="explorer" :scope="scope" :roots="data.advertising.campaignRoots" :asin-grain="data.advertising.asinGrain" :conversion="data.conversion" />
          </div>
          <div v-show="selected === 'stock'" class="bd-evp__body" role="tabpanel"><BdStockPanel :stock="data.stock" :end-date="data.endDate" :asin="data.identity.asin" :show-snapshot="false" /></div>
        </section>
      </div>

      <section ref="moreEl" class="bd-panel bd-more" :aria-label="t('bd.tabs.label')" data-section="more-evidence">
        <header class="bd-panel__head">
          <h2 class="bd-panel__title">{{ t('bd.tabs.label') }}</h2>
          <div class="bd-evp__tabs" role="tablist" :aria-label="t('bd.tabs.label')">
            <button v-for="tab in MORE" :key="tab" type="button" role="tab" class="bd-evp__tab" :class="{ 'bd-evp__tab--on': more === tab }" :aria-selected="more === tab" :data-more="tab" @click="toggleMore(tab)">{{ t(`bd.tabs.${tab}`) }}</button>
          </div>
        </header>
        <div v-if="more !== null" class="bd-more__body">
          <BdPeriods v-if="more === 'periods'" :performance="data.performance" :trend="data.advertising.trend" :unit="unsupportedUnit" />
          <BdTrendPanel
            v-else-if="more === 'trend'"
            :heading-id="`${titleId}-trend`"
            :window="data.windows.trend30"
            :points="data.trend30"
            :metrics="ASIN_TREND_METRICS"
            :selected="data.windows.yesterday.end"
            :prev-day="data.windows.previousDay.end"
            :prev-week="data.windows.previousWeekSameDay.end"
            :unit="unsupportedUnit"
          />
          <BdBridge v-else-if="more === 'bridge'" :bridge="data.profitBridge" :unit="unsupportedUnit" />
          <BdFindings v-else :findings="data.findings" :unit="unsupportedUnit" :complete="data.completeness === 'complete'" @drill="onFindingDrill" />
        </div>
      </section>
    </template>
  </div>
</template>

<style scoped>
.bd-ws__back { display: inline-flex; align-items: center; justify-content: center; box-sizing: border-box; height: 26px; padding: 0 9px; border: 1px solid var(--yfn-border); border-radius: var(--yfn-radius-md); background: var(--yfn-surface-panel); color: var(--yfn-text-body); font-size: var(--yfn-fs-sm); font-weight: var(--yfn-fw-semibold); line-height: 1; text-decoration: none; white-space: nowrap; transition: var(--yfn-transition-colors); }
.bd-ws__back:hover { border-color: var(--yfn-border-strong); background: var(--yfn-surface-subtle); color: var(--yfn-text-primary); text-decoration: none; }
.bd-ws__back:focus-visible { outline: none; box-shadow: var(--yfn-focus-ring); }
</style>

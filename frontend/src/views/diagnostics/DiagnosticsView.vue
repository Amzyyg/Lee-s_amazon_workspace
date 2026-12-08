<script setup lang="ts">
// Overview › 经营诊断 (business diagnostics cockpit). Read-only GETs of /api/business-diagnostics/*:
//   options (once) → dashboard of ONE exact shop (sourceAccount + marketId) for one end date and display currency →
//   on demand the ASIN workspace (asin + lazily, level by level, advertising).
// First screen: four KPI cards of the selected day with two comparisons each, the 30-day trend, the issue distribution,
// the reserved AI card and the priority ASINs. Every figure comes from a response; unknown stays unknown (never 0); no
// shops are ever added; no polling, no prefetch, no write, no model call. Scope lives in the URL query
// (acct, mkt, end, cur, asin) so a view can be reopened: the exact shop identity is always written; the default date
// and currency are omitted. A link naming an unknown shop or an invalid date is reported, never silently replaced.
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter, type LocationQuery, type RouteLocationRaw } from 'vue-router'
import { fetchDiagnosticsDashboard, fetchDiagnosticsOptions, normalizeAsin } from '../../api/businessDiagnostics'
import PageFrame from '../../components/layout/PageFrame.vue'
import StateNotice from '../../components/state/StateNotice.vue'
import ConversionNote from '../../components/value/ConversionNote.vue'
import { useRequest } from '../../composables/useRequest'
import { t } from '../../i18n'
import { type BdShop, type DiagnosticsScopeQuery } from '../../types/businessDiagnostics'
import type { DisplayCurrency } from '../../types/currency'
import { isIsoDate } from '../../utils/dates'
import BdAiCard from './BdAiCard.vue'
import { asinPageLocation } from './asinRoute'
import BdErrorState from './BdErrorState.vue'
import BdIssueBars from './BdIssueBars.vue'
import BdKpiCard from './BdKpiCard.vue'
import BdQuality from './BdQuality.vue'
import BdRiskBoard from './BdRiskBoard.vue'
import BdTrendPanel from './BdTrendPanel.vue'
import {
  SHOP_TREND_METRICS,
  campaignAdSpendChange,
  coverageNote,
  defaultShop,
  displayCurrency,
  fmt,
  reasonText,
  regionText,
  shopKey,
  shopLabel,
  trendValues,
  tx,
  windowDates,
} from './diagnosticsFormat'
import './diagnostics.css'

const route = useRoute()
const router = useRouter()
const options = useRequest(fetchDiagnosticsOptions)
const dashboard = useRequest(fetchDiagnosticsDashboard)

const selectedShop = ref<string | null>(null)
/** null = the server default end date (the last complete Asia/Shanghai business day). */
const endDate = ref<string | null>(null)
const currency = ref<DisplayCurrency>('original')
const ready = ref(false)
/** Localized notices for URL scope parts that could not be honoured (unknown shop, invalid date). */
const urlNotices = ref<string[]>([])

onMounted(() => {
  void options.run(null)
})

const opts = computed(() => options.data.value)
const shops = computed(() => opts.value?.shops ?? [])
const shop = computed<BdShop | null>(() => shops.value.find((entry) => shopKey(entry) === selectedShop.value) ?? null)
const ratesAvailable = computed(() => opts.value?.currencies.state === 'available')

function readQuery(query: LocationQuery, key: string): string {
  const value = query[key]
  return typeof value === 'string' ? value : ''
}

// Initial scope: the URL when it names a real shop/date/currency, else ONE deterministic default shop (first listed
// UK, then DE shop; else the first listed one), the default date and currency. Nothing is invented: only listed shops.
watch(opts, (value) => {
  if (value === null || ready.value) return
  const q = route.query
  const notices: string[] = []
  const acct = readQuery(q, 'acct')
  const mkt = readQuery(q, 'mkt')
  const wanted = shops.value.find((entry) => entry.sourceAccount === acct && entry.marketId === mkt)
  if (!wanted && (acct !== '' || mkt !== '')) notices.push(t('bd.scope.urlShopMissing', { acct: acct || '—', mkt: mkt || '—' }))
  const fallbackShop = defaultShop(shops.value)
  selectedShop.value = wanted ? shopKey(wanted) : fallbackShop ? shopKey(fallbackShop) : null
  const end = readQuery(q, 'end')
  const endValid = isIsoDate(end) && end <= value.lastCompleteDay
  if (end !== '' && !endValid) notices.push(t('bd.scope.urlDateIgnored', { end, last: value.lastCompleteDay }))
  endDate.value = endValid && end !== value.defaultEndDate ? end : null
  const cur = readQuery(q, 'cur') as DisplayCurrency
  const fallback: DisplayCurrency = 'original'
  currency.value = value.currencies.modes.includes(cur) && (cur === 'original' || value.currencies.state === 'available') ? cur : fallback
  // An ASIN in the URL never opens anything here: a link naming account + market + ASIN is redirected to the full ASIN page by
  // the router before this cockpit mounts; the cockpit itself only keeps shop, date and currency.
  urlNotices.value = notices
  ready.value = true
})

const scope = computed<DiagnosticsScopeQuery | null>(() => {
  const current = shop.value
  if (!ready.value || current === null) return null
  return { sourceAccount: current.sourceAccount, marketId: current.marketId, endDate: endDate.value, displayCurrency: currency.value }
})
const scopeKey = computed(() => (scope.value === null ? '' : JSON.stringify(scope.value)))

// A scope change drops the held dashboard (and aborts the request in flight) before the new GET; Refresh re-runs the
// same scope and keeps the current cockpit dimmed meanwhile.
const refreshTick = ref(0)
let lastScope = ''
watch([scopeKey, refreshTick], () => {
  const query = scope.value
  if (query === null) return
  if (scopeKey.value !== lastScope) {
    lastScope = scopeKey.value
    dashboard.reset()
  }
  void dashboard.run({ ...query })
})

// Another shop makes the URL notices about the previous scope obsolete.
watch(selectedShop, (next, previous) => {
  if (previous !== null && next !== previous) urlNotices.value = []
})

// URL state: the exact shop identity always; the default date and currency omitted.
watch([selectedShop, endDate, currency, ready], () => {
  if (!ready.value) return
  const current = shop.value
  const query: Record<string, string> = {}
  if (current !== null) {
    query.acct = current.sourceAccount
    query.mkt = current.marketId
  }
  if (endDate.value !== null) query.end = endDate.value
  const fallback = 'original'
  if (currency.value !== fallback) query.cur = currency.value
  if (JSON.stringify(query) !== JSON.stringify(route.query)) void router.replace({ query })
})

const data = computed(() => dashboard.data.value)
const shownData = computed(() => (data.value !== null && dashboard.dataParams.value !== null && JSON.stringify(dashboard.dataParams.value) === scopeKey.value ? data.value : null))
const refreshing = computed(() => dashboard.phase.value === 'loading' && shownData.value !== null)
const unit = computed(() => displayCurrency(shownData.value?.conversion) ?? t('bd.currency.original'))

// ---- toolbar ----
const pickerDate = computed({
  get: () => endDate.value ?? opts.value?.defaultEndDate ?? '',
  set: (value: string | null) => {
    const last = opts.value?.lastCompleteDay ?? ''
    if (value === null || value === '' || !isIsoDate(value) || value > last || value === opts.value?.defaultEndDate) endDate.value = null
    else endDate.value = value
  },
})
const isYesterday = computed(() => endDate.value === null)
const disabledDate = (date: Date): boolean => {
  const last = opts.value?.lastCompleteDay
  if (!last) return false
  const iso = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
  return iso > last
}
const currencyModes = computed(() => opts.value?.currencies.modes ?? [])
const currencyLabel = (mode: string): string => (mode === 'original' ? t('bd.currency.original') : mode)
function refresh(): void {
  refreshTick.value++
}

// ---- KPI cards ----
const dates = computed(() => (shownData.value ? windowDates(shownData.value.windows.trend30) : []))
const spark = (key: 'units' | 'sales' | 'netProfit' | 'campaignAdSpend'): Array<number | null> =>
  shownData.value ? trendValues(shownData.value.trend30, dates.value, key) : []

const kpis = computed(() => {
  const d = shownData.value
  if (d === null) return []
  const m = d.yesterday.metrics
  const prev = d.comparisons.previousDay.changes
  const week = d.comparisons.previousWeekSameDay.changes
  const campaign = d.adContext.campaignGrain?.metrics ?? null
  const campaignSpend = campaign?.adSpend ?? null
  // Dashboard ad comparisons are campaign grain on both sides (final contract); trend fallback only for older replies.
  const adPrev = campaignAdSpendChange(d, 'previousDay')
  const adWeek = campaignAdSpendChange(d, 'previousWeekSameDay')
  const salesCoverage = coverageNote(m.coverage)
  const salesCoverageTitle = salesCoverage === null ? null : t('bd.kpi.coverageHint', { reasons: m.coverage.reasonCodes.map(reasonText).join('、') || '—' })
  const adCoverage = coverageNote(campaign?.coverage)
  const adCoverageTitle = adCoverage === null ? null : t('bd.kpi.coverageHint', { reasons: (campaign?.coverage.reasonCodes ?? []).map(reasonText).join('、') || '—' })
  const salesSide = { coverage: salesCoverage, coverageTitle: salesCoverageTitle }
  return [
    {
      key: 'sales', label: t('bd.kpi.sales'), value: m.sales, kind: 'money' as const, polarity: 'higherBetter' as const, color: '--bd-c-gmv',
      comparisons: [{ label: t('bd.kpi.vsPrevDay'), change: prev.sales ?? null }, { label: t('bd.kpi.vsPrevWeek'), change: week.sales ?? null }],
      spark: spark('sales'), scope: null, secondary: null, note: null, ...salesSide,
    },
    {
      key: 'units', label: t('bd.kpi.units'), value: m.units, kind: 'count' as const, polarity: 'higherBetter' as const, color: '--bd-c-units',
      comparisons: [{ label: t('bd.kpi.vsPrevDay'), change: prev.units ?? null }, { label: t('bd.kpi.vsPrevWeek'), change: week.units ?? null }],
      spark: spark('units'), scope: null, secondary: null, note: null, ...salesSide,
    },
    {
      key: 'netProfit', label: t('bd.kpi.netProfit'), value: m.netProfit, kind: 'money' as const, polarity: 'higherBetter' as const, color: '--bd-c-profit',
      comparisons: [{ label: t('bd.kpi.vsPrevDay'), change: prev.netProfit ?? null }, { label: t('bd.kpi.vsPrevWeek'), change: week.netProfit ?? null }],
      spark: spark('netProfit'), scope: null, secondary: null, note: null, ...salesSide,
    },
    {
      key: 'adSpend', label: t('bd.kpi.adSpend'), value: campaignSpend, kind: 'money' as const, polarity: 'neutral' as const, color: '--bd-c-ad',
      comparisons: [
        { label: t('bd.kpi.vsPrevDay'), change: adPrev.change },
        { label: t('bd.kpi.vsPrevWeek'), change: adWeek.change },
      ],
      spark: spark('campaignAdSpend'), scope: t('bd.kpi.adSpendScope'),
      secondary: t('bd.kpi.asinAdSpend', { value: m.adSpend === null ? '—' : `${fmt(m.adSpend, 'money')} ${unit.value}` }),
      note: null,
      coverage: adCoverage, coverageTitle: adCoverageTitle,
    },
  ]
})

const cohortTruncated = computed(() => shownData.value?.summary.reasonCodes.includes('cohortTruncated') ?? false)

// ---- ASIN page: an independent full page with its own shell tab (account + market + ASIN); same shop, end date and currency.
function asinTarget(asin: string): RouteLocationRaw | null {
  const current = shop.value
  if (current === null) return null
  return asinPageLocation({ sourceAccount: current.sourceAccount, marketId: current.marketId, asin: normalizeAsin(asin), endDate: endDate.value, displayCurrency: currency.value })
}
function openAsin(asin: string): void {
  const target = asinTarget(asin)
  if (target !== null) void router.push(target)
}
</script>

<template>
  <el-config-provider size="small">
    <PageFrame dense layout="analysis" :title="t('bd.title')" :subtitle="t('bd.subtitle')">
      <template #query>
        <form class="bd-toolbar" :aria-label="t('bd.toolbar.label')" @submit.prevent>
          <label class="bd-field">
            <span class="bd-field__label">{{ t('bd.toolbar.shop') }}</span>
            <el-select
              v-model="selectedShop"
              class="bd-field__shop"
              filterable
              :placeholder="t('bd.toolbar.shopPlaceholder')"
              :loading="options.phase.value === 'loading'"
              :disabled="shops.length === 0"
            >
              <el-option v-for="entry in shops" :key="shopKey(entry)" :value="shopKey(entry)" :label="shopLabel(entry)">
                <span class="bd-opt">{{ shopLabel(entry) }}</span>
                <span class="bd-opt__sub">{{ entry.countryName ?? entry.marketName ?? entry.marketId }}<template v-if="entry.region"> · {{ regionText(entry.region) }}</template></span>
              </el-option>
            </el-select>
          </label>
          <div class="bd-field">
            <span class="bd-field__label" id="bd-date-label">{{ t('bd.toolbar.date') }}</span>
            <div class="bd-field__date">
              <el-date-picker
                v-model="pickerDate"
                type="date"
                value-format="YYYY-MM-DD"
                format="YYYY-MM-DD"
                :clearable="false"
                :disabled-date="disabledDate"
                :disabled="!opts"
                aria-labelledby="bd-date-label"
                class="bd-date"
              />
              <span v-if="isYesterday && opts" class="bd-chip bd-chip--today">{{ t('bd.toolbar.yesterday') }}</span>
              <el-button v-else-if="opts" size="small" text @click="endDate = null">{{ t('bd.toolbar.toYesterday') }}</el-button>
            </div>
          </div>
          <label class="bd-field">
            <span class="bd-field__label">{{ t('bd.toolbar.currency') }}</span>
            <el-select v-model="currency" class="bd-field__cur" :disabled="!opts">
              <el-option v-for="mode in currencyModes" :key="mode" :value="mode" :label="currencyLabel(mode)" :disabled="mode !== 'original' && !ratesAvailable" />
            </el-select>
          </label>
          <div class="bd-toolbar__right">
            <el-tooltip :content="t('bd.toolbar.refreshHint')" placement="bottom">
              <el-button size="small" type="primary" plain :loading="dashboard.phase.value === 'loading'" :disabled="scope === null" @click="refresh">{{ t('bd.toolbar.refresh') }}</el-button>
            </el-tooltip>
          </div>
        </form>
      </template>

      <template v-if="shownData" #scope>
        <div
          v-if="!shownData.queryEcho.shop.region || currency !== 'original' || (shownData.conversion && shownData.conversion.applied !== 'original') || shownData.completeness !== 'complete' || shownData.warnings.length > 0 || shownData.summary.reasonCodes.length > 0"
          class="bd-ribbon"
        >
          <span v-if="!shownData.queryEcho.shop.region" class="bd-chip bd-chip--warn">{{ tx(`bd.regionState.${shownData.queryEcho.shop.regionState}`, shownData.queryEcho.shop.regionState) }}</span>
          <ConversionNote v-if="currency !== 'original' || (shownData.conversion && shownData.conversion.applied !== 'original')" :conversion="shownData.conversion" :requested="currency" />
          <div v-if="shownData.completeness !== 'complete' || shownData.warnings.length > 0 || shownData.summary.reasonCodes.length > 0" class="bd-ribbon__end">
            <BdQuality
              :completeness="shownData.completeness"
              :coverage="shownData.coverage"
              :warnings="shownData.warnings"
              :reasons="shownData.summary.reasonCodes"
              panel-id="bd-quality-panel"
            />
          </div>
        </div>
      </template>

      <div class="bd-cockpit" :class="{ 'bd-cockpit--refreshing': refreshing }" :aria-busy="dashboard.phase.value === 'loading'">
        <StateNotice v-for="(notice, index) in urlNotices" :key="index" kind="partial" variant="banner" :title="notice" />
        <BdErrorState v-if="options.error.value && !opts" :error="options.error.value" @retry="options.retry" />
        <div v-else-if="!opts" class="bd-skeleton bd-skeleton--page" aria-busy="true"><span v-for="index in 4" :key="index" class="bd-skeleton__card" /><span class="bd-sr">{{ t('bd.options.loading') }}</span></div>
        <StateNotice v-else-if="shops.length === 0" kind="empty" :title="t('bd.options.noShops')" />
        <BdErrorState v-else-if="dashboard.error.value && !shownData" :error="dashboard.error.value" @retry="dashboard.retry" />
        <div v-else-if="!shownData" class="bd-skeleton bd-skeleton--page" aria-busy="true">
          <span v-for="index in 4" :key="index" class="bd-skeleton__card" />
          <span class="bd-skeleton__wide" />
          <span class="bd-sr">{{ t('bd.state.loading') }}</span>
        </div>
        <template v-else>
          <BdErrorState v-if="dashboard.error.value" :error="dashboard.error.value" @retry="dashboard.retry" />
          <section class="bd-kpis" :aria-label="t('bd.kpi.label')">
            <BdKpiCard
              v-for="card in kpis"
              :key="card.key"
              :label="card.label"
              :value="card.value"
              :kind="card.kind"
              :unit="card.kind === 'money' ? unit : null"
              :scope="card.scope"
              :comparisons="card.comparisons"
              :polarity="card.polarity"
              :spark="card.spark"
              :color-token="card.color"
              :secondary="card.secondary"
              :note="card.note"
              :coverage="card.coverage"
              :coverage-title="card.coverageTitle"
            />
          </section>

          <div class="bd-deck">
            <div class="bd-main">
              <BdTrendPanel
                heading-id="bd-trend-title"
                :window="shownData.windows.trend30"
                :points="shownData.trend30"
                :metrics="SHOP_TREND_METRICS"
                :selected="shownData.windows.yesterday.end"
                :prev-day="shownData.windows.previousDay.end"
                :prev-week="shownData.windows.previousWeekSameDay.end"
                :unit="unit"
              />
            </div>
            <div class="bd-side">
              <BdIssueBars heading-id="bd-issues-title" :groups="shownData.summary.issueGroups" :assessed="shownData.summary.assessedAsins" :unassessable="shownData.summary.unassessableAsins" :complete="shownData.completeness === 'complete'" />
              <BdAiCard :ai="shownData.ai" />
            </div>
          </div>

          <BdRiskBoard heading-id="bd-risks-title" :risks="shownData.risks" :cohort-truncated="cohortTruncated" :unit="unit" :asin-link="asinTarget" @open="openAsin" />
        </template>
      </div>
    </PageFrame>
  </el-config-provider>
</template>

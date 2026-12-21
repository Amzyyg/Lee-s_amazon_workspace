<script setup lang="ts">
// Operations › Daily Operating Review (每日经营复盘). Read-only GETs of /api/daily-review/*:
//   options (once) → screening of ONE exact shop (sourceAccount + marketId) for one analysis day (default: yesterday,
//   Asia/Shanghai) and display currency (default original) → on demand the ASIN workspace (path map, evidence, actions)
//   and, only on explicit request, the advertising chain level by level.
// Baselines exclude the analysis day (D7 = day-7..day-1, D14 = day-14..day-1) and are proven by every reply's windows.
// Nothing is evaluated client-side, nothing is written, no model is called automatically, no shop is invented. Scope lives
// in the URL (acct, mkt, end, cur, asin, node, ad/camp/grp/fam/tgt); a link naming an unknown shop or an invalid date is
// reported, never silently replaced.
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { normalizeAsin } from '../../api/businessDiagnostics'
import { fetchDrOptions, fetchDrScreening } from '../../api/dailyReview'
import PageFrame from '../../components/layout/PageFrame.vue'
import StateNotice from '../../components/state/StateNotice.vue'
import ConversionNote from '../../components/value/ConversionNote.vue'
import { useBreakpoint } from '../../composables/useBreakpoint'
import { useRequest } from '../../composables/useRequest'
import { t } from '../../i18n'
import { BD_ASIN_MAX, type BdShop } from '../../types/businessDiagnostics'
import type { DisplayCurrency } from '../../types/currency'
import type { DrAsinQuery, DrScopeQuery } from '../../types/dailyReview'
import { isIsoDate } from '../../utils/dates'
import BdErrorState from '../diagnostics/BdErrorState.vue'
import { defaultShop, displayCurrency, reasonText, regionText, shopKey, shopLabel, tx } from '../diagnostics/diagnosticsFormat'
import DrQueueRail from './DrQueueRail.vue'
import DrScreenTable from './DrScreenTable.vue'
import DrWorkspace from './DrWorkspace.vue'
import { readDrUrl, writeDrUrl, type DrRestore } from './drCodec'
import '../diagnostics/diagnostics.css'
import '../advertising/ads.css'
import './dailyReview.css'

const route = useRoute()
const router = useRouter()
const bp = useBreakpoint()
const options = useRequest(fetchDrOptions)
const screening = useRequest(fetchDrScreening)

const selectedShop = ref<string | null>(null)
const endDate = ref<string | null>(null)
const currency = ref<DisplayCurrency>('original')
const selectedAsin = ref<string | null>(null)
const ready = ref(false)
const urlNotices = ref<string[]>([])
const EMPTY_WS: DrRestore = { node: '', ad: '', camp: '', grp: '', fam: '', tgt: '' }
/** Exact drill state to restore into the workspace (from the URL, or kept across a date/currency change). */
const restore = ref<DrRestore | null>(null)
/** Latest workspace state reported for the URL. */
const wsState = ref<DrRestore>({ ...EMPTY_WS })

onMounted(() => {
  void options.run(null)
})

const opts = computed(() => options.data.value)
const shops = computed(() => opts.value?.shops ?? [])
const shop = computed<BdShop | null>(() => shops.value.find((entry) => shopKey(entry) === selectedShop.value) ?? null)
const tz = computed(() => opts.value?.timeZone ?? 'Asia/Shanghai')
const ratesAvailable = computed(() => opts.value?.currencies.state === 'available')

watch(opts, (value) => {
  if (value === null || ready.value) return
  const q = readDrUrl(route.query)
  const notices: string[] = []
  const wanted = shops.value.find((entry) => entry.sourceAccount === q.acct && entry.marketId === q.mkt)
  if (!wanted && (q.acct !== '' || q.mkt !== '')) notices.push(t('dr.scope.urlShopMissing', { acct: q.acct || '—', mkt: q.mkt || '—' }))
  const fallbackShop = defaultShop(shops.value)
  selectedShop.value = wanted ? shopKey(wanted) : fallbackShop ? shopKey(fallbackShop) : null
  const endValid = isIsoDate(q.end) && q.end <= value.lastCompleteDay
  if (q.end !== '' && !endValid) notices.push(t('dr.scope.urlDateIgnored', { end: q.end, last: value.lastCompleteDay }))
  endDate.value = endValid && q.end !== value.defaultEndDate ? q.end : null
  const cur = q.cur as DisplayCurrency
  currency.value = value.currencies.modes.includes(cur) && (cur === 'original' || value.currencies.state === 'available') ? cur : 'original'
  const asin = normalizeAsin(q.asin)
  selectedAsin.value = wanted && asin !== '' && asin.length <= BD_ASIN_MAX ? asin : null
  if (selectedAsin.value !== null) restore.value = { node: q.node, ad: q.ad, camp: q.camp, grp: q.grp, fam: q.fam, tgt: q.tgt }
  urlNotices.value = notices
  ready.value = true
})

const scope = computed<DrScopeQuery | null>(() => {
  const current = shop.value
  if (!ready.value || current === null) return null
  return { sourceAccount: current.sourceAccount, marketId: current.marketId, endDate: endDate.value, displayCurrency: currency.value }
})
const scopeKey = computed(() => (scope.value === null ? '' : JSON.stringify(scope.value)))

const refreshTick = ref(0)
let lastScope = ''
watch([scopeKey, refreshTick], () => {
  const query = scope.value
  if (query === null) return
  if (scopeKey.value !== lastScope) {
    lastScope = scopeKey.value
    screening.reset()
  }
  void screening.run({ ...query })
})

// Another shop closes the workspace; another date or currency keeps the exact drill and re-reads it.
watch(selectedShop, (next, previous) => {
  if (previous !== null && next !== previous) {
    selectedAsin.value = null
    restore.value = null
    wsState.value = { ...EMPTY_WS }
    urlNotices.value = []
  }
})
watch([endDate, currency], () => {
  if (selectedAsin.value !== null) restore.value = { ...wsState.value }
})

watch([selectedShop, endDate, currency, selectedAsin, wsState, ready], () => {
  if (!ready.value) return
  const current = shop.value
  const query = writeDrUrl({
    acct: current?.sourceAccount ?? '',
    mkt: current?.marketId ?? '',
    end: endDate.value ?? '',
    cur: currency.value,
    ...(selectedAsin.value !== null && current !== null ? { asin: selectedAsin.value, ...wsState.value } : {}),
  })
  if (JSON.stringify(query) !== JSON.stringify(route.query)) void router.replace({ query })
})

const data = computed(() => screening.data.value)
const shownData = computed(() => (data.value !== null && screening.dataParams.value !== null && JSON.stringify(screening.dataParams.value) === scopeKey.value ? data.value : null))
const unit = computed(() => displayCurrency(shownData.value?.conversion) ?? null)
const cohortKpis = computed(() => {
  const d = shownData.value
  if (d === null) return []
  const salesLow = d.rows.filter((row) => row.salesState === 'low').length
  const profitLoss = d.rows.filter((row) => row.profitState === 'loss').length
  const cvrLower = d.rows.filter((row) => row.cvrComparison === 'lower').length
  return [
    { key: 'asin', label: t('dr.col.asin'), value: d.rows.length, glyph: '', warn: false, accent: '--yfn-chart-1', meta: t('dr.screen.count', { shown: d.rows.length, returned: d.rows.length, total: d.totalRows }) },
    { key: 'salesLow', label: `${t('dr.col.salesState')} · ${t('dr.sales.low')}`, value: salesLow, glyph: salesLow > 0 ? '⚠' : '', warn: salesLow > 0, accent: '--yfn-warning-600', meta: t('dr.screen.pagerCount', { count: salesLow }) },
    { key: 'profitLoss', label: `${t('dr.col.profitState')} · ${t('dr.profit.loss')}`, value: profitLoss, glyph: profitLoss > 0 ? '⚠' : '', warn: profitLoss > 0, accent: '--yfn-danger-600', meta: t('dr.screen.pagerCount', { count: profitLoss }) },
    { key: 'cvrLower', label: `${t('dr.col.cvrCmp')} · ${t('dr.cmp.lower')}`, value: cvrLower, glyph: cvrLower > 0 ? '▼' : '', warn: cvrLower > 0, accent: '--yfn-chart-6', meta: t('dr.screen.pagerCount', { count: cvrLower }) },
  ]
})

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

// ---- workspace ----
/** The workspace is pinned to the analysis day the screening reply proved (no midnight drift between requests). */
const asinScope = computed<DrAsinQuery | null>(() => {
  const d = shownData.value
  if (d === null || selectedAsin.value === null) return null
  return { sourceAccount: d.queryEcho.sourceAccount, marketId: d.queryEcho.marketId, endDate: d.queryEcho.endDate, displayCurrency: currency.value, asin: selectedAsin.value }
})
const inCohort = computed(() => shownData.value?.rows.some((row) => normalizeAsin(row.asin) === selectedAsin.value) ?? false)
const wide = computed(() => bp.atLeast('lg'))
/** The ASIN/title queue beside the workspace can be folded away to give the reasoning path the full width. */
const railCollapsed = ref(false)
function openAsin(asin: string): void {
  const next = normalizeAsin(asin)
  if (next === selectedAsin.value) return
  restore.value = null
  wsState.value = { ...EMPTY_WS }
  selectedAsin.value = next
}
function closeAsin(): void {
  const previous = selectedAsin.value
  selectedAsin.value = null
  restore.value = null
  wsState.value = { ...EMPTY_WS }
  if (previous && typeof document !== 'undefined') {
    requestAnimationFrame(() => {
      const button = Array.from(document.querySelectorAll<HTMLButtonElement>('.dr-screen__asin')).find((element) => element.textContent?.trim() === previous)
      button?.focus()
    })
  }
}
function onWorkspaceUrl(state: DrRestore): void {
  if (JSON.stringify(state) !== JSON.stringify(wsState.value)) wsState.value = state
}
</script>

<template>
  <el-config-provider size="small">
    <PageFrame class="dr-root" dense layout="monitor" :title="t('dr.title')" :subtitle="t('dr.subtitle')">
      <template #query>
        <form class="bd-toolbar" :aria-label="t('dr.toolbar.label')" @submit.prevent>
          <label class="bd-field">
            <span class="bd-field__label">{{ t('bd.toolbar.shop') }}</span>
            <el-select v-model="selectedShop" class="bd-field__shop" filterable :placeholder="t('bd.toolbar.shopPlaceholder')" :loading="options.phase.value === 'loading'" :disabled="shops.length === 0">
              <el-option v-for="entry in shops" :key="shopKey(entry)" :value="shopKey(entry)" :label="shopLabel(entry)">
                <span class="bd-opt">{{ shopLabel(entry) }}</span>
                <span class="bd-opt__sub">{{ entry.countryName ?? entry.marketName ?? entry.marketId }}<template v-if="entry.region"> · {{ regionText(entry.region) }}</template></span>
              </el-option>
            </el-select>
          </label>
          <div class="bd-field">
            <span id="dr-date-label" class="bd-field__label">{{ t('dr.toolbar.date') }}</span>
            <div class="bd-field__date">
              <el-date-picker v-model="pickerDate" type="date" value-format="YYYY-MM-DD" format="YYYY-MM-DD" :clearable="false" :disabled-date="disabledDate" :disabled="!opts" aria-labelledby="dr-date-label" class="bd-date" />
              <span v-if="isYesterday && opts" class="bd-chip bd-chip--today">{{ t('bd.toolbar.yesterday') }}</span>
              <el-button v-else-if="opts" size="small" text @click="endDate = null">{{ t('bd.toolbar.toYesterday') }}</el-button>
            </div>
          </div>
          <label class="bd-field">
            <span class="bd-field__label">{{ t('bd.toolbar.currency') }}</span>
            <el-select v-model="currency" class="bd-field__cur" :disabled="!opts">
              <el-option v-for="mode in currencyModes" :key="mode" :label="currencyLabel(mode)" :value="mode" :disabled="mode !== 'original' && !ratesAvailable" />
            </el-select>
          </label>
          <div class="bd-toolbar__right">
            <el-tooltip :content="t('dr.toolbar.refreshHint')" placement="bottom">
              <el-button size="small" type="primary" plain :loading="screening.phase.value === 'loading'" :disabled="scope === null" @click="refresh">{{ t('bd.toolbar.refresh') }}</el-button>
            </el-tooltip>
          </div>
        </form>
      </template>

      <template v-if="shownData" #scope>
        <div class="bd-ribbon">
          <span v-if="!shownData.queryEcho.shop.region" class="bd-chip bd-chip--warn">{{ tx(`bd.regionState.${shownData.queryEcho.shop.regionState}`, shownData.queryEcho.shop.regionState) }}</span>
          <span class="bd-ribbon__item"><span class="bd-muted">{{ t('dr.scope.day') }}</span> {{ shownData.windows.yesterday.end }}</span>
          <span class="bd-chip bd-chip--scope">{{ t('dr.win.d7', { start: shownData.windows.d7.start, end: shownData.windows.d7.end }) }}</span>
          <span class="bd-chip bd-chip--ghost">{{ t('dr.win.d14', { start: shownData.windows.d14.start, end: shownData.windows.d14.end }) }}</span>
          <div v-if="currency !== 'original' || shownData.conversion.applied !== 'original'" class="bd-ribbon__end">
            <ConversionNote :conversion="shownData.conversion" :requested="currency" />
          </div>
        </div>
      </template>

      <div class="dr-page" :aria-busy="screening.phase.value === 'loading'">
        <StateNotice v-for="(notice, index) in urlNotices" :key="index" kind="partial" variant="banner" :title="notice" />
        <BdErrorState v-if="options.error.value && !opts" :error="options.error.value" @retry="options.retry" />
        <div v-else-if="!opts" class="bd-skeleton bd-skeleton--page" aria-busy="true"><span v-for="index in 4" :key="index" class="bd-skeleton__card" /><span class="bd-sr">{{ t('bd.options.loading') }}</span></div>
        <StateNotice v-else-if="shops.length === 0" kind="empty" :title="t('dr.options.noShops')" />
        <BdErrorState v-else-if="screening.error.value && !shownData" :error="screening.error.value" @retry="screening.retry" />
        <div v-else-if="!shownData" class="bd-skeleton bd-skeleton--ws" aria-busy="true">
          <span v-for="index in 8" :key="index" class="bd-skeleton__row" />
          <span class="bd-sr">{{ t('dr.state.loading') }}</span>
        </div>
        <template v-else>
          <BdErrorState v-if="screening.error.value" :error="screening.error.value" @retry="screening.retry" />
          <ul v-if="shownData.warnings.length > 0" class="dr-warnings">
            <li v-for="warning in shownData.warnings" :key="warning" class="bd-note bd-note--warn">{{ reasonText(warning) }}</li>
          </ul>
          <section v-if="selectedAsin === null" class="dr-kpis" :aria-label="t('dr.screen.label')">
            <article v-for="card in cohortKpis" :key="card.key" class="dr-kpi" :style="{ '--dr-kpi-accent': `var(${card.accent})` }">
              <h3 class="dr-kpi__label">{{ card.label }}</h3>
              <p class="dr-kpi__value" :class="{ 'dr-kpi__value--warn': card.warn }">
                <span v-if="card.glyph" aria-hidden="true" class="dr-kpi__glyph">{{ card.glyph }}</span>
                <span class="dr-kpi__num">{{ card.value }}</span>
              </p>
              <p class="dr-kpi__meta">{{ card.meta }}</p>
            </article>
          </section>
          <DrScreenTable
            v-show="selectedAsin === null"
            :rows="shownData.rows"
            :total-rows="shownData.totalRows"
            :truncated="shownData.truncated"
            :selected="selectedAsin"
            :unit="unit"
            @open="openAsin"
          />
          <div v-if="selectedAsin !== null" class="dr-desk" :class="{ 'dr-desk--wide': wide, 'dr-desk--collapsed': wide && railCollapsed }">
            <DrQueueRail
              :rows="shownData.rows"
              :selected="selectedAsin"
              :truncated="shownData.truncated"
              :total-rows="shownData.totalRows"
              :collapsed="wide && railCollapsed"
              @open="openAsin"
              @toggle="railCollapsed = !railCollapsed"
            />
            <DrWorkspace
              v-if="asinScope"
              :scope="asinScope"
              :shop-label="shopLabel(shownData.queryEcho.shop)"
              :time-zone="tz"
              :in-cohort="inCohort"
              :restore="restore"
              @close="closeAsin"
              @url="onWorkspaceUrl"
            />
          </div>
        </template>
      </div>
    </PageFrame>
  </el-config-provider>
</template>

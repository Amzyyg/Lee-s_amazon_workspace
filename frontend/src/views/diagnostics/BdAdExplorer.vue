<script setup lang="ts">
// Advertising explorer of one ASIN: ASIN › campaign › ad group › keyword/target › actual search terms, loaded lazily
// one level at a time (GET /business-diagnostics/advertising). The next request is built from the RETURNED child
// identity (adType always from the identity; keyword_id and target_id stay separate namespaces), never from a display
// name. Each level is its own report grain: 7/14/30-day windows are shown one at a time and never added; a multi-ASIN
// ad group is flagged as shared context, not as this ASIN's loss. Only the search-term level offers a small table.
import { computed, ref, watch } from 'vue'
import { campaignLevelQuery, campaignRootQuery, childDrillQuery, fetchDiagnosticsAdvertising } from '../../api/businessDiagnostics'
import { useRequest } from '../../composables/useRequest'
import { t } from '../../i18n'
import { BD_DEFAULT_PAGE_SIZE, type BdAdChild, type BdCampaignRoot, type BdWindowMetrics, type DiagnosticsAdQuery, type DiagnosticsAsinQuery } from '../../types/businessDiagnostics'
import type { Conversion } from '../../types/currency'
import BdAdPriority from './BdAdPriority.vue'
import InfoTip from '../../components/value/InfoTip.vue'
import BdErrorState from './BdErrorState.vue'
import { priorityChildren, priorSevenCompare } from './asinDiagnosis'
import {
  AD_METRICS,
  changeView,
  AD_PERIODS,
  adMetricText,
  adMetricValue,
  amountCurrency,
  childName,
  clicksWithoutOrders,
  displayCurrency,
  evidenceText,
  fmt,
  fmtPct,
  fmtRate,
  levelText,
  matchTypeText,
  trendClassText,
  tx,
  type AdMetric,
  type AdPeriod,
} from './diagnosticsFormat'

const props = defineProps<{
  scope: DiagnosticsAsinQuery
  roots: readonly BdCampaignRoot[]
  asinGrain: BdWindowMetrics | null
  conversion: Conversion | null
}>()

interface Crumb {
  label: string
  query: DiagnosticsAdQuery
}

const path = ref<Crumb[]>([])
const request = useRequest(fetchDiagnosticsAdvertising)
const metric = ref<AdMetric>('adSpend')
// Default evidence window is the recent 7 days (the diagnosis window); 14 / 30 stay one click away, never added together.
const period = ref<AdPeriod>('d7')
const showTable = ref(false)

const current = computed(() => path.value[path.value.length - 1] ?? null)

// A new scope (shop, date, currency or ASIN) starts the explorer from its overview: no old level is shown for it.
watch(
  () => JSON.stringify(props.scope),
  () => {
    path.value = []
    request.reset()
  },
)

watch(
  () => (current.value === null ? '' : JSON.stringify(current.value.query)),
  () => {
    showTable.value = false
    request.reset()
    if (current.value !== null) void request.run(current.value.query)
  },
)

function openCampaignList(): void {
  path.value = [{ label: t('bd.ads.level.campaign'), query: campaignLevelQuery(props.scope, BD_DEFAULT_PAGE_SIZE) }]
}

function openRoot(root: BdCampaignRoot): void {
  const query = campaignRootQuery(props.scope, root, BD_DEFAULT_PAGE_SIZE)
  if (query === null) return
  path.value = [
    { label: t('bd.ads.level.campaign'), query: campaignLevelQuery(props.scope, BD_DEFAULT_PAGE_SIZE) },
    { label: root.campaignName ?? root.campaignId, query },
  ]
}

function drill(child: BdAdChild): void {
  const base = current.value
  if (base === null) return
  const next = childDrillQuery(base.query, child)
  if (next === null) return
  path.value = [...path.value, { label: childName(child), query: next }]
}

function goTo(index: number): void {
  path.value = index < 0 ? [] : path.value.slice(0, index + 1)
}

function setPage(page: number): void {
  const last = current.value
  if (last === null) return
  path.value = [...path.value.slice(0, -1), { ...last, query: { ...last.query, page } }]
}

defineExpose({ openCampaignList, openRoot })

// Priority objects of the loaded page (observations only) and the prior-7 comparison of every drilled child.
const priority = computed(() => (data.value === null ? [] : priorityChildren(data.value.children)))
const incompletePage = computed(() => data.value !== null && data.value.total > data.value.count)
const compareOf = (child: BdAdChild): { text: string; tone: string } | null => {
  const compare = priorSevenCompare(child)
  if (compare === null) return null
  const view = changeView(compare.change, 'money', 'neutral')
  return { text: `${t('bd.adx.compare', { previous: fmt(compare.previous, 'money'), recent: fmt(compare.recent, 'money') })} · ${view.delta}${view.relative ? ` ${view.relative}` : ''}`, tone: view.tone }
}

const data = computed(() => request.data.value)
const level = computed(() => current.value?.query.level ?? null)
const rows = computed(() => {
  const list = data.value?.children ?? []
  const key = period.value
  return [...list]
    .map((child) => ({ child, value: adMetricValue(child.metrics[key], metric.value) }))
    .sort((a, b) => (a.value === null ? 1 : b.value === null ? -1 : b.value - a.value))
})
const max = computed(() => Math.max(1e-9, ...rows.value.map((row) => Math.abs(row.value ?? 0))))
const parentMixed = computed(() => (data.value?.parent.association.status === 'mixed' ? data.value.parent.association : null))
const metricLabel = (key: AdMetric): string => tx(`bd.metric.${key}`, key)
const unitOf = (currency: string | null): string => amountCurrency(props.conversion, currency)
const isMoney = (key: AdMetric): boolean => key === 'adSpend' || key === 'adSales' || key === 'cpc' || key === 'cpa'
const canDrill = (child: BdAdChild): boolean => current.value !== null && childDrillQuery(current.value.query, child) !== null
const familyLabel = (child: BdAdChild): string | null => (child.identity.targetFamily === null ? null : tx(`bd.ads.family.${child.identity.targetFamily}`, child.identity.targetFamily))
const fromLabel = (child: BdAdChild): string | null => (child.identity.targetFamily === null ? null : tx(`bd.ads.from.${child.identity.targetFamily}`, child.identity.targetFamily))
// Source match type through the shared advertising mapping; the raw source value stays in the title when it differs.
const matchLabel = (child: BdAdChild): string | null => matchTypeText(child.labels.matchType, child.identity.targetFamily)
const matchTitle = (child: BdAdChild): string | undefined => {
  const raw = child.labels.matchType?.trim()
  return raw && raw !== matchLabel(child) ? raw : undefined
}
const kpis = (window: BdWindowMetrics): Array<{ key: string; text: string }> => [
  { key: 'adSpend', text: `${t('bd.metric.adSpend')} ${fmt(window.metrics.adSpend, 'money')}` },
  { key: 'clicks', text: `${t('bd.metric.clicks')} ${fmt(window.metrics.clicks, 'count')}` },
  { key: 'adOrders', text: `${t('bd.metric.adOrders')} ${fmt(window.metrics.adOrders, 'count')}` },
  { key: 'impressions', text: `${t('bd.metric.impressions')} ${fmt(window.metrics.impressions, 'count')}` },
  { key: 'cpc', text: `CPC ${fmtRate(window.metrics.ratios.cpc)}` },
  { key: 'ctr', text: `${t('bd.metric.ctr')} ${fmtPct(window.metrics.ratios.ctr)}` },
  { key: 'cvr', text: `${t('bd.metric.cvr')} ${fmtPct(window.metrics.ratios.cvr)}` },
  { key: 'acos', text: `ACoS ${fmtPct(window.metrics.ratios.acos)}` },
  { key: 'cpa', text: `CPA ${fmtRate(window.metrics.ratios.cpa)}` },
]
const totalPages = computed(() => (data.value === null ? 1 : Math.max(1, Math.ceil(data.value.total / data.value.pageSize))))
</script>

<template>
  <div class="bd-ads">
    <nav class="bd-crumbs" :aria-label="t('bd.ads.breadcrumb')">
      <ol>
        <li>
          <button v-if="path.length > 0" type="button" class="bd-crumb" @click="goTo(-1)">{{ t('bd.ads.crumb.asin', { asin: scope.asin }) }}</button>
          <span v-else class="bd-crumb bd-crumb--current" aria-current="page">{{ t('bd.ads.crumb.asin', { asin: scope.asin }) }}</span>
        </li>
        <li v-for="(crumb, index) in path" :key="index">
          <button v-if="index < path.length - 1" type="button" class="bd-crumb" :title="crumb.label" @click="goTo(index)">{{ crumb.label }}</button>
          <span v-else class="bd-crumb bd-crumb--current" aria-current="page" :title="crumb.label">{{ crumb.label }}</span>
        </li>
      </ol>
    </nav>

    <!-- overview: ASIN-grain context + the campaign roots of this ASIN -->
    <template v-if="current === null">
      <div v-if="asinGrain" class="bd-ads__ctx">
        <span class="bd-muted">{{ t('bd.ads.asinGrain') }}</span>
        <span v-for="item in kpis(asinGrain)" :key="item.key" class="bd-chip bd-chip--ghost">{{ item.text }}</span>
        <span v-if="displayCurrency(conversion)" class="bd-chip">{{ displayCurrency(conversion) }}</span>
      </div>
      <BdAdPriority :roots="roots" :conversion="conversion" @open="openRoot" />
      <div class="bd-ads__roots-head">
        <h5 class="bd-subtitle">{{ t('bd.ads.roots') }}</h5>
        <el-button size="small" @click="openCampaignList">{{ t('bd.ads.start') }}</el-button>
      </div>
      <p v-if="roots.length === 0" class="bd-empty">{{ t('bd.ads.rootsEmpty') }}</p>
      <ul v-else class="bd-roots">
        <li v-for="root in roots" :key="`${root.adType}:${root.campaignId}`" class="bd-root">
          <div class="bd-root__main">
            <span class="bd-root__name" :title="root.campaignName ?? root.campaignId">{{ root.campaignName ?? root.campaignId }}</span>
            <span class="bd-chip">{{ root.adType }}</span>
            <span class="bd-chip" :class="root.association.status === 'mixed' ? 'bd-chip--warn' : ''">{{ tx(`bd.ads.assoc.${root.association.status}`, root.association.status, { count: root.association.asinCount }) }}</span>
            <span v-if="root.groups !== null" class="bd-muted">{{ t('bd.ads.groups', { count: root.groups }) }}</span>
          </div>
          <div class="bd-root__kpis">
            <span>{{ t('bd.metric.adSpend') }} {{ fmt(root.spend7, 'money') }} <small>{{ unitOf(root.currency) }}</small></span>
            <span>{{ t('bd.metric.clicks') }} {{ fmt(root.clicks7, 'count') }}</span>
            <span>{{ t('bd.metric.adOrders') }} {{ fmt(root.adOrders7, 'count') }}</span>
            <span>{{ t('bd.metric.impressions') }} {{ fmt(root.impressions7, 'count') }}</span>
            <span>{{ t('bd.metric.ctr') }} {{ fmtPct(root.ctr7) }}</span>
            <span>{{ t('bd.metric.cvr') }} {{ fmtPct(root.cvr7) }}</span>
            <span class="bd-muted">{{ t('bd.window.d7') }} · {{ t('bd.ads.grain.campaign') }}</span>
          </div>
          <el-button size="small" type="primary" plain :aria-label="t('bd.ads.drillAria', { name: root.campaignName ?? root.campaignId })" @click="openRoot(root)">{{ t('bd.ads.drill') }}</el-button>
        </li>
      </ul>
    </template>

    <!-- one drill level -->
    <template v-else>
      <header class="bd-ads__level">
        <div>
          <h5 class="bd-subtitle">{{ levelText(level ?? 'campaign') }} <InfoTip :text="t('bd.ads.notAdditive')" /></h5>
          <p class="bd-muted">{{ tx(`bd.ads.grain.${level}`, level ?? '') }}</p>
        </div>
        <div class="bd-ads__controls">
          <el-radio-group v-model="period" size="small" class="yfn-seg" :aria-label="t('bd.ads.period')">
            <el-radio-button v-for="key in AD_PERIODS" :key="key" :value="key">{{ tx(`bd.window.${key}`, key) }}</el-radio-button>
          </el-radio-group>
          <el-radio-group v-model="metric" size="small" class="yfn-seg" :aria-label="t('bd.ads.metric')">
            <el-radio-button v-for="key in AD_METRICS" :key="key" :value="key">{{ metricLabel(key) }}</el-radio-button>
          </el-radio-group>
        </div>
      </header>

      <div v-if="request.phase.value === 'loading' && data === null" class="bd-skeleton" aria-busy="true">
        <span v-for="index in 4" :key="index" class="bd-skeleton__row" />
        <span class="bd-sr">{{ t('bd.state.loading') }}</span>
      </div>
      <BdErrorState v-else-if="request.error.value && data === null" :error="request.error.value" :not-found-text="t('bd.ads.empty')" @retry="request.retry" />
      <template v-else-if="data">
        <p v-if="parentMixed" class="bd-banner bd-banner--warn" role="note">{{ t('bd.ads.mixed', { count: parentMixed.asinCount }) }}</p>
        <p class="bd-muted">
          {{ t('bd.ads.page', { count: data.count, total: data.total }) }}
          · {{ t('bd.ads.coverage', { present: data.coverage.presentDays, expected: data.coverage.expectedDays }) }}
        </p>
        <section v-if="priority.length > 0" class="bd-adp bd-adp--level" data-section="ad-priority-level">
          <h4 class="bd-subtitle">{{ t('bd.adx.priority.title') }} <span class="bd-muted">{{ incompletePage ? t('bd.adx.priority.pageOnly', { count: data.count, total: data.total }) : t('bd.adx.priority.levelScope') }}</span></h4>
          <ul class="bd-adp__list">
            <li v-for="item in priority" :key="item.child.identity.key" class="bd-adp__item" :class="{ 'bd-adp__item--shared': item.child.association.status === 'mixed' }">
              <span class="bd-adp__name" :title="childName(item.child)">{{ childName(item.child) }}</span>
              <span class="bd-adp__why">{{ item.reasons.join('；') }}</span>
              <span v-if="item.child.association.status === 'mixed'" class="bd-chip bd-chip--warn">{{ t('bd.ads.assoc.mixed', { count: item.child.association.asinCount }) }}</span>
            </li>
          </ul>
        </section>
        <p v-if="data.children.length === 0" class="bd-empty">{{ t('bd.ads.empty') }}</p>
        <ol v-else class="bd-adrows">
          <li v-for="row in rows" :key="row.child.identity.key" class="bd-adrow" :class="{ 'bd-adrow--mixed': row.child.association.status === 'mixed' }">
            <div class="bd-adrow__head">
              <span class="bd-adrow__name" :title="childName(row.child)">{{ childName(row.child) }}</span>
              <span class="bd-chip">{{ row.child.identity.adType }}</span>
              <span v-if="familyLabel(row.child) && level === 'target'" class="bd-chip bd-chip--family">{{ familyLabel(row.child) }}</span>
              <span v-if="fromLabel(row.child) && level === 'searchTerm'" class="bd-chip bd-chip--family">{{ fromLabel(row.child) }}</span>
              <span v-if="matchLabel(row.child)" class="bd-chip bd-chip--ghost" :title="matchTitle(row.child)">{{ t('bd.ads.match', { value: matchLabel(row.child) ?? '' }) }}</span>
              <span v-if="row.child.labels.origin && level === 'target'" class="bd-chip bd-chip--ghost">{{ tx(`bd.ads.origin.${row.child.labels.origin}`, row.child.labels.origin) }}</span>
              <span class="bd-chip" :class="row.child.association.status === 'mixed' ? 'bd-chip--warn' : ''">{{ tx(`bd.ads.assoc.${row.child.association.status}`, row.child.association.status, { count: row.child.association.asinCount }) }}</span>
              <span class="bd-chip" :class="`bd-trendc--${row.child.trend.classification}`" :title="evidenceText(row.child.trend.evidenceState)">{{ trendClassText(row.child.trend.classification) }}</span>
            </div>
            <div class="bd-adrow__bar">
              <span class="bd-bar__track" aria-hidden="true"><span class="bd-bar__fill" :style="{ width: `${row.value === null ? 0 : (Math.abs(row.value) / max) * 100}%` }" /></span>
              <span class="bd-adrow__value">
                {{ adMetricText(row.child.metrics[period], metric) }}
                <small v-if="isMoney(metric) && row.value !== null">{{ unitOf(row.child.identity.currency) }}</small>
              </span>
            </div>
            <div class="bd-adrow__kpis">
              <span v-for="item in kpis(row.child.metrics[period])" :key="item.key">{{ item.text }}</span>
              <span v-if="row.child.metrics[period].metrics.coverage.state !== 'complete'" class="bd-tone--bad">
                {{ t('bd.ads.coverage', { present: row.child.metrics[period].metrics.coverage.presentDays, expected: row.child.metrics[period].metrics.coverage.expectedDays }) }}
              </span>
            </div>
            <p v-if="period === 'd7' && compareOf(row.child)" class="bd-adrow__compare" :class="`bd-tone--${compareOf(row.child)?.tone}`">{{ compareOf(row.child)?.text }}</p>
            <p v-else-if="period === 'd7'" class="bd-adrow__compare bd-tone--muted">{{ t('bd.adx.compareMissing') }}</p>
            <p v-if="clicksWithoutOrders(row.child.metrics[period])" class="bd-adrow__note">{{ t('bd.ads.noOrders') }}</p>
            <div v-if="canDrill(row.child)" class="bd-adrow__actions">
              <el-button size="small" type="primary" plain :aria-label="t('bd.ads.drillAria', { name: childName(row.child) })" @click="drill(row.child)">
                {{ t('bd.ads.drill') }} · {{ levelText(row.child.drill?.level ?? '') }}
              </el-button>
            </div>
          </li>
        </ol>

        <div v-if="totalPages > 1" class="bd-pager">
          <el-pagination size="small" layout="prev, pager, next" :total="data.total" :page-size="data.pageSize" :current-page="data.page" @update:current-page="setPage" />
        </div>

        <p class="bd-ads__totals">
          <span class="bd-muted">{{ t('bd.ads.totals') }} · {{ tx(`bd.window.${period}`, period) }}</span>
          <span v-for="item in kpis(data.totals[period])" :key="item.key" class="bd-chip bd-chip--ghost">{{ item.text }}</span>
        </p>

        <template v-if="level === 'searchTerm' && data.children.length > 0">
          <el-button size="small" text :aria-expanded="showTable" @click="showTable = !showTable">{{ showTable ? t('bd.ads.hideTable') : t('bd.ads.showTable') }}</el-button>
          <div v-if="showTable" class="bd-evtable-wrap">
            <table class="bd-evtable">
              <caption class="bd-sr">{{ t('bd.ads.level.searchTerm') }} · {{ tx(`bd.window.${period}`, period) }}</caption>
              <thead>
                <tr>
                  <th scope="col">{{ t('bd.ads.term') }}</th>
                  <th scope="col">{{ t('bd.ads.family.keyword') }}/{{ t('bd.ads.family.productTarget') }}</th>
                  <th scope="col" class="num">{{ t('bd.metric.adSpend') }}</th>
                  <th scope="col" class="num">{{ t('bd.metric.clicks') }}</th>
                  <th scope="col" class="num">{{ t('bd.metric.adOrders') }}</th>
                  <th scope="col" class="num">{{ t('bd.metric.adSales') }}</th>
                  <th scope="col" class="num">CPC</th>
                  <th scope="col" class="num">CVR</th>
                  <th scope="col" class="num">ACoS</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="row in rows" :key="row.child.identity.key">
                  <th scope="row" :title="childName(row.child)">{{ childName(row.child) }}</th>
                  <td>{{ familyLabel(row.child) ?? '—' }}</td>
                  <td class="num">{{ fmt(row.child.metrics[period].metrics.adSpend, 'money') }}</td>
                  <td class="num">{{ fmt(row.child.metrics[period].metrics.clicks, 'count') }}</td>
                  <td class="num">{{ fmt(row.child.metrics[period].metrics.adOrders, 'count') }}</td>
                  <td class="num">{{ fmt(row.child.metrics[period].metrics.adSales, 'money') }}</td>
                  <td class="num">{{ fmtRate(row.child.metrics[period].metrics.ratios.cpc) }}</td>
                  <td class="num">{{ fmtPct(row.child.metrics[period].metrics.ratios.cvr) }}</td>
                  <td class="num">{{ fmtPct(row.child.metrics[period].metrics.ratios.acos) }}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </template>
      </template>
    </template>
  </div>
</template>

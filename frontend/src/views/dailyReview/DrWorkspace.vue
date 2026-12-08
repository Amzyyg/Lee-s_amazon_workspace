<script setup lang="ts">
// One ASIN workbench: a complete outline beside the node inspector and advisory actions, followed by the original
// sales, loss/stock, planning and advertising evidence. The layout responds to the article's available width.
// GET /daily-review/asin is requested when the workspace opens (stored data only: no collection, no provider call); the
// advertising chain only on the explicit "Load advertising chain" click (or when restoring an exact drill from the URL).
// A scope change clears every reply first (see useDailyReviewDetail).
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { t } from '../../i18n'
import type { DrAsinQuery } from '../../types/dailyReview'
import BdErrorState from '../diagnostics/BdErrorState.vue'
import BdStockPanel from '../diagnostics/BdStockPanel.vue'
import BdThumb from '../diagnostics/BdThumb.vue'
import { displayCurrency, reasonText } from '../diagnostics/diagnosticsFormat'
import DrActionTray from './DrActionTray.vue'
import DrAdChain from './DrAdChain.vue'
import DrLossPanel from './DrLossPanel.vue'
import DrNodeDetail from './DrNodeDetail.vue'
import DrPathMap from './DrPathMap.vue'
import DrPlanningGauges from './DrPlanningGauges.vue'
import DrSalesEvidence from './DrSalesEvidence.vue'
import DrYesterdayStrip from './DrYesterdayStrip.vue'
import { relatedIds } from './drGraph'
import { scopeKeyOf, useDailyReviewDetail } from './useDailyReviewDetail'
import type { DrRestore } from './drCodec'
import { restoreAdDrill } from './restoreDrill'

const props = defineProps<{ scope: DrAsinQuery; shopLabel: string; timeZone: string; inCohort: boolean; restore: DrRestore | null }>()
const emit = defineEmits<{ close: []; url: [state: DrRestore] }>()

const workspace = ref<HTMLElement | null>(null)
const tier = ref<'stack' | 'split' | 'wide'>('stack')
let resizeObserver: ResizeObserver | null = null
onMounted(() => {
  if (!workspace.value || typeof ResizeObserver === 'undefined') return
  resizeObserver = new ResizeObserver((entries) => {
    const width = entries[0]?.contentRect.width
    if (width !== undefined) tier.value = width >= 1180 ? 'wide' : width >= 760 ? 'split' : 'stack'
  })
  resizeObserver.observe(workspace.value)
})
onBeforeUnmount(() => resizeObserver?.disconnect())

const detail = useDailyReviewDetail()
const focused = ref<string | null>(null)
/** A URL node that may only appear once a deeper level has loaded. */
const pendingNode = ref<string | null>(null)
let restored = ''

async function restoreDrill(key: string): Promise<void> {
  const r = props.restore
  if (!r || restored === key) return
  restored = key
  if (r.node) {
    if (detail.graph.value.byId.has(r.node)) focused.value = r.node
    else pendingNode.value = r.node
  }
  await restoreAdDrill(detail, r)
}

watch(
  () => scopeKeyOf(props.scope),
  async (key) => {
    focused.value = null
    pendingNode.value = null
    await detail.open(props.scope)
    if (scopeKeyOf(props.scope) !== key) return
    await restoreDrill(key)
  },
  { immediate: true },
)

const asinBundle = computed(() => detail.bundles.value.find((bundle) => bundle.level === 'asin') ?? null)
const response = computed(() => asinBundle.value?.response ?? null)
const summary = computed(() => response.value?.summary ?? null)
const graph = computed(() => detail.graph.value)
const unit = computed(() => displayCurrency(response.value?.conversion) ?? summary.value?.currency ?? null)

// Default focus: the URL node when it exists, else the first node of the reply (normally S0).
watch(graph, (value) => {
  if (pendingNode.value !== null && value.byId.has(pendingNode.value)) {
    focused.value = pendingNode.value
    pendingNode.value = null
    return
  }
  if (focused.value !== null && value.byId.has(focused.value)) return
  if (focused.value !== null && value.nodes.length === 0) return
  focused.value = value.nodes[0]?.node.id ?? null
})
const focusedEntry = computed(() => (focused.value === null ? null : graph.value.byId.get(focused.value) ?? null))
const related = computed(() => (focused.value === null ? new Set<string>() : relatedIds(graph.value, focused.value)))
const campaignState = computed<'idle' | 'loading' | 'loaded' | 'error'>(() => {
  if (detail.bundles.value.some((bundle) => bundle.level === 'campaign')) return 'loaded'
  const phase = detail.campaign.phase.value
  return phase === 'loading' ? 'loading' : phase === 'error' ? 'error' : 'idle'
})
const warnings = computed(() => [...new Set(detail.bundles.value.flatMap((bundle) => bundle.response.warnings))])

watch([focused, detail.targetQuery, detail.termQuery], () => {
  const tq = detail.targetQuery.value
  const sq = detail.termQuery.value
  emit('url', {
    node: focused.value ?? '',
    ad: tq?.adType ?? '',
    camp: tq?.campaignId ?? '',
    grp: sq?.adGroupId ?? '',
    fam: sq?.targetFamily ?? '',
    tgt: sq?.targetId ?? '',
  })
})

function focusNode(id: string): void {
  focused.value = id
}

function revealInspector(): void {
  if (typeof document === 'undefined') return
  const target = document.getElementById('dr-ws-detail-title') ?? document.getElementById('dr-ws-detail')
  const reduced = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  target?.focus({ preventScroll: true })
  target?.scrollIntoView({ block: 'nearest', behavior: reduced ? 'auto' : 'smooth' })
}
function selectFromPanel(id: string): void {
  focused.value = id
  void nextTick(revealInspector)
}

const diagnosticsLink = computed(() => ({
  name: 'business-diagnostics',
  query: { acct: props.scope.sourceAccount, mkt: props.scope.marketId, ...(props.scope.endDate ? { end: props.scope.endDate } : {}), asin: props.scope.asin },
}))
const ids = { map: 'dr-ws-map', detail: 'dr-ws-detail', actions: 'dr-ws-actions', sales: 'dr-ws-sales', loss: 'dr-ws-loss', plan: 'dr-ws-plan', ads: 'dr-ws-ads', stock: 'dr-ws-stock' }
function jump(id: string): void {
  const element = typeof document === 'undefined' ? null : document.getElementById(id)
  const reduced = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  element?.scrollIntoView({ block: 'start', behavior: reduced ? 'auto' : 'smooth' })
  element?.focus({ preventScroll: true })
}
</script>

<template>
  <article ref="workspace" class="dr-ws" :class="`dr-ws--${tier}`" :aria-labelledby="'dr-ws-title'">
    <header class="dr-ws__head">
      <el-button class="dr-ws__back" size="small" @click="emit('close')">{{ t('dr.ws.back') }}</el-button>
      <BdThumb :url="summary?.imageUrl ?? null" :asin="scope.asin" size="lg" />
      <div class="dr-ws__id">
        <div class="dr-ws__idrow">
          <h2 id="dr-ws-title" class="dr-ws__asin">{{ scope.asin }}</h2>
          <span class="bd-chip bd-chip--scope dr-ws__eyebrow">{{ t('dr.ws.eyebrow') }}</span>
          <span class="dr-ws__scope">{{ t('dr.ws.scope', { shop: shopLabel, date: scope.endDate ?? '—', tz: timeZone }) }}</span>
        </div>
        <p class="dr-ws__title" :title="summary?.title ?? undefined">{{ summary?.title ?? (summary ? t('dr.screen.noTitle') : '') }}</p>
      </div>
      <div class="dr-ws__actions">
        <RouterLink class="dr-ws__diag" :to="diagnosticsLink">{{ t('dr.ws.openDiagnostics') }}</RouterLink>
      </div>
    </header>
    <p v-if="!inCohort" class="bd-note bd-note--warn" role="note">{{ t('dr.ws.notInCohort') }}</p>

    <div v-if="detail.asin.phase.value === 'loading' && response === null" class="bd-skeleton bd-skeleton--ws" aria-busy="true">
      <span v-for="index in 3" :key="index" class="bd-skeleton__row" />
      <span class="dr-skeleton-map" aria-hidden="true"><span v-for="index in 3" :key="index" class="dr-skeleton-map__lane"><span v-for="cell in 4" :key="cell" /></span></span>
      <span class="bd-sr">{{ t('dr.ws.loading') }}</span>
    </div>
    <BdErrorState v-else-if="detail.asin.error.value && response === null" :error="detail.asin.error.value" :not-found-text="t('dr.ws.notFound')" @retry="detail.asin.retry" />

    <template v-else-if="response && summary">
      <details v-if="warnings.length > 0" class="bd-disclosure dr-ws__warnings" open>
        <summary>{{ t('dr.ws.warnings', { count: warnings.length }) }}</summary>
        <ul class="bd-qpanel__list">
          <li v-for="warning in warnings" :key="warning">{{ reasonText(warning) }}</li>
        </ul>
      </details>

      <nav class="dr-ws__jump" :aria-label="t('dr.ws.sections')">
        <button v-for="(id, key) in ids" :key="key" type="button" class="dr-chipbtn" @click="jump(id)">{{ t(`dr.ws.section.${key}` as 'dr.ws.section.map') }}</button>
      </nav>

      <DrYesterdayStrip :summary="summary" :windows="response.windows" :unit="unit" />

      <div class="dr-ws__reason">
        <section :id="ids.map" class="bd-panel dr-ws__map" tabindex="-1" aria-labelledby="dr-ws-map-title">
          <header class="bd-panel__head">
            <h3 id="dr-ws-map-title" class="bd-panel__title">{{ t('dr.map.title') }}</h3>
            <span class="bd-chip bd-chip--rule">{{ t('dr.map.badge') }}</span>
          </header>
          <p v-if="graph.nodes.length === 0" class="bd-empty">{{ t('dr.map.empty') }}</p>
          <DrPathMap v-else :graph="graph" :focused="focused" :related="related" heading-id="dr-ws-map-title" @focus="focusNode" />
        </section>
        <DrNodeDetail
          :id="ids.detail"
          tabindex="-1"
          :entry="focusedEntry"
          :graph="graph"
          :bundles="detail.bundles.value"
          :campaign-state="campaignState"
          heading-id="dr-ws-detail-title"
          class="dr-ws__detail"
          @focus="selectFromPanel"
          @load-campaigns="detail.loadChain()"
        />
        <DrActionTray :id="ids.actions" class="dr-ws__advice" tabindex="-1" :actions="graph.actions" :graph="graph" heading-id="dr-ws-actions-title" @focus="selectFromPanel" />
      </div>

      <DrSalesEvidence v-if="asinBundle" :id="ids.sales" tabindex="-1" :bundle="asinBundle" heading-id="dr-ws-sales-title" />

      <div class="dr-ws__pair">
        <DrLossPanel :id="ids.loss" tabindex="-1" :loss="response.loss" :unit="unit" heading-id="dr-ws-loss-title" />
        <section :id="ids.stock" class="bd-panel" tabindex="-1" aria-labelledby="dr-ws-stock-title">
          <header class="bd-panel__head"><h3 id="dr-ws-stock-title" class="bd-panel__title">{{ t('dr.ws.stock') }}</h3></header>
          <BdStockPanel v-if="response.stock" :stock="response.stock" :end-date="response.queryEcho.endDate" :asin="scope.asin" />
          <p v-else class="bd-empty">{{ t('dr.ws.noStock') }}</p>
          <p class="bd-muted">{{ t('dr.ws.stockNote') }}</p>
        </section>
      </div>

      <DrPlanningGauges :id="ids.plan" tabindex="-1" :summary="summary" heading-id="dr-ws-plan-title" />

      <DrAdChain :id="ids.ads" tabindex="-1" :detail="detail" heading-id="dr-ws-ads-title" />
    </template>
  </article>
</template>

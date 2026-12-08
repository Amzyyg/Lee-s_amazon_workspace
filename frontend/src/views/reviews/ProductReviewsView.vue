<script setup lang="ts">
// Product Reviews page shell: one route, four tabs. The first tab is the integrated overview of all three sources;
// the other three are the detail tabs. Each tab owns its own URL key space and its own request, so only the active
// tab requests rows and a stale response from another tab can never render. A detail tab count is a separate probe
// over the shared search scope: the counts are never summed and the overview tab shows none.
import { computed, onMounted, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { fetchReviewsCountProbe, fetchReviewsOptions } from '../../api/reviews'
import PageFrame from '../../components/layout/PageFrame.vue'
import DataState from '../../components/state/DataState.vue'
import { useRequest, type RequestHandle } from '../../composables/useRequest'
import { t } from '../../i18n'
import type { ReviewsCountProbe, ReviewsQueryBody, ReviewsTab, ReviewSource } from '../../types/reviews'
import { REVIEW_SOURCES } from '../../types/reviews'
import { formatCount } from '../../utils/format'
import { readList } from '../../utils/queryCodec'
import './reviews.css'
import { SOURCE_LABEL, probeBody, readProductKeys } from './reviewsCodec'
import OverviewPanel from './OverviewPanel.vue'
import ReturnsPanel from './ReturnsPanel.vue'
import ReviewsPanel from './ReviewsPanel.vue'
import VocPanel from './VocPanel.vue'

/** The integrated overview is the landing tab; the three detail tabs keep their own key spaces. */
const TABS: readonly ReviewsTab[] = ['overview', ...REVIEW_SOURCES]

const route = useRoute()
const router = useRouter()
const options = useRequest(fetchReviewsOptions)

const probes: Record<ReviewSource, RequestHandle<ReviewsQueryBody, ReviewsCountProbe>> = {
  reviews: useRequest(fetchReviewsCountProbe('reviews')),
  returns: useRequest(fetchReviewsCountProbe('returns')),
  voc: useRequest(fetchReviewsCountProbe('voc')),
}

/** The scope the tabs share: search terms (`q`), markets (`mk`) and the exact focused product keys (`pk`). */
const shared = computed(() => ({
  terms: readList(route.query, 'q'),
  marketIds: readList(route.query, 'mk'),
  productKeys: readProductKeys(route.query),
}))

/** An unknown or missing source lands on the integrated overview instead of rendering an empty page. */
function tabOf(value: unknown): ReviewsTab {
  const single = Array.isArray(value) ? value[0] : value
  return TABS.includes(single as ReviewsTab) ? (single as ReviewsTab) : 'overview'
}

function tabLabel(target: ReviewsTab): string {
  return t(target === 'overview' ? 'reviews.tab.overview' : SOURCE_LABEL[target])
}

const tab = computed(() => tabOf(route.params.source))

onMounted(() => {
  void options.run(null)
})

// An unknown source normalises to the integrated overview instead of rendering an empty page.
watch(
  () => route.params.source,
  (value) => {
    if (value !== undefined && tabOf(value) !== value) {
      void router.replace({ name: 'product-reviews', params: { source: 'overview' }, query: route.query })
    }
  },
  { immediate: true },
)

function runProbe(target: ReviewSource): void {
  const loaded = options.data.value
  if (loaded === null) return
  const scope = shared.value
  // No search term applied: no probe runs and the tab shows its label only.
  if (scope.terms.length === 0) {
    probes[target].reset()
    return
  }
  const size = loaded.paging.sizes[0] ?? loaded.paging.defaultSize
  void probes[target].run(probeBody(scope.terms, scope.marketIds, scope.productKeys, size))
}

watch(
  [() => JSON.stringify(shared.value), () => options.data.value !== null],
  () => {
    for (const target of REVIEW_SOURCES) runProbe(target)
  },
  { immediate: true },
)

function onTab(value: string | number | boolean): void {
  const next = tabOf(String(value))
  if (next === tab.value) return
  // Activating a detail tab is also the retry action for its failed count probe.
  if (next !== 'overview' && probes[next].phase.value === 'error') runProbe(next)
  void router.push({ name: 'product-reviews', params: { source: next }, query: route.query })
}

interface TabCount {
  text: string
  tone: '' | 'fail' | 'unavailable'
  /** True while the probe is running and no count is known yet. */
  pending: boolean
}

/** A count means "matches for this search and market, before this tab's own filters". The overview has none. */
function countOf(target: ReviewsTab): TabCount | null {
  if (target === 'overview') return null
  if (shared.value.terms.length === 0) return null
  const probe = probes[target]
  if (probe.phase.value === 'loading' && probe.data.value === null) {
    return { text: t('state.loading'), tone: '', pending: true }
  }
  if (probe.phase.value === 'error') return { text: t('reviews.tab.failed'), tone: 'fail', pending: false }
  const data = probe.data.value
  if (data === null) return null
  if (data.completeness === 'unavailable' || data.count === null) {
    return { text: t('reviews.tab.unavailable'), tone: 'unavailable', pending: false }
  }
  return { text: formatCount(data.count) ?? '', tone: '', pending: false }
}

const tabs = computed(() => TABS.map((entry) => ({ source: entry, label: tabLabel(entry), count: countOf(entry) })))
</script>

<template>
  <el-config-provider size="small">
    <PageFrame dense :layout="tab === 'overview' ? 'analysis' : 'data'" :title="t('nav.productReviews')">
      <template #tabs>
        <el-radio-group class="rv-tabs" :model-value="tab" :aria-label="t('reviews.tab.source')" @update:model-value="onTab">
          <el-radio-button v-for="entry in tabs" :key="entry.source" :value="entry.source">
            {{ entry.label }}
            <span
              v-if="entry.count"
              class="rv-tabc"
              :class="{ 'rv-tabc--fail': entry.count.tone === 'fail', 'rv-tabc--unavailable': entry.count.tone === 'unavailable' }"
              :title="t('reviews.tab.countTip')"
              :aria-busy="entry.count.pending"
            >
              {{ entry.count.text }}
              <span v-if="entry.count.pending" class="yfn-sr-only">{{ t('reviews.tab.countTip') }}</span>
            </span>
          </el-radio-button>
        </el-radio-group>
      </template>

      <DataState
        :phase="options.phase.value"
        :error="options.error.value"
        :has-data="options.data.value !== null"
        :is-empty="false"
        :meta="null"
        @retry="options.retry"
      >
        <OverviewPanel v-if="tab === 'overview' && options.data.value" :options="options.data.value" />
        <ReviewsPanel v-else-if="tab === 'reviews' && options.data.value" :options="options.data.value" />
        <ReturnsPanel v-else-if="tab === 'returns' && options.data.value" :options="options.data.value" />
        <VocPanel v-else-if="options.data.value" :options="options.data.value" />
      </DataState>
    </PageFrame>
  </el-config-provider>
</template>

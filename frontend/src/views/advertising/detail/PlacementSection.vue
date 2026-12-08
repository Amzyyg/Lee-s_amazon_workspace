<script setup lang="ts">
// Campaign-wide placements (never split by ad group, never scoped by the drilldown). Loaded lazily when first opened; shown
// above the active module table. Known placement codes are shown in Chinese (unknown values stay verbatim).
import { computed, ref, watch } from 'vue'
import { fetchReport } from '../../../api/adsWorkflow'
import DataState from '../../../components/state/DataState.vue'
import ConversionNote from '../../../components/value/ConversionNote.vue'
import { useRequest } from '../../../composables/useRequest'
import { t } from '../../../i18n'
import type { CampaignAddress, ReportRequest, ReportResponse } from '../../../types/adsWorkflow'
import type { SortSpec } from '../../../types/common'
import { isResultStale } from '../../../utils/stale'
import ReportInfo from './ReportInfo.vue'
import ReportTable from './ReportTable.vue'

const props = defineProps<{ address: CampaignAddress; revision: number }>()

// Placements are few: one fixed page of 100 with an honest note if ever exceeded.
const PAGE_SIZE = 100
const open = ref(false)
const sort = ref<SortSpec<string> | null>({ field: 'cost', direction: 'desc' })
const request = useRequest<ReportRequest, ReportResponse<'placements'>>((params, signal) => fetchReport({ ...params, report: 'placements' as const }, signal))

const current = computed<ReportRequest>(() => ({
  address: props.address,
  report: 'placements',
  adGroupId: null,
  targetFamily: null,
  targetId: null,
  aggregate: false,
  sort: sort.value,
  page: 1,
  pageSize: PAGE_SIZE,
}))

// Collapse/reopen with an unchanged request (same address, sort and revision) reuses the result already held or the identical
// request still in flight; a new request, an explicit refresh (revision) or an error re-queries when (re)opened.
let lastKey: string | null = null
watch(
  [open, () => JSON.stringify(current.value), () => props.revision],
  () => {
    if (!open.value) return
    const key = `${JSON.stringify(current.value)}#${props.revision}`
    if (key === lastKey && (request.phase.value === 'success' || request.phase.value === 'loading')) return
    lastKey = key
    void request.run(current.value)
  },
  { immediate: true },
)
const stale = computed(() => isResultStale(request.phase.value, request.dataParams.value, current.value))
const data = computed(() => request.data.value)
const hasMore = computed(() => data.value !== null && data.value.count !== null && data.value.count > data.value.rows.length)
</script>

<template>
  <section class="ps ads-sheet" :aria-label="t('ads.placements.title')">
    <header class="ps__head" :class="{ 'is-open': open }">
      <button type="button" class="ps__toggle" :aria-expanded="open" @click="open = !open">
        <span class="ps__caret" aria-hidden="true">{{ open ? '▾' : '▸' }}</span>
        <h2 class="ads-title">{{ t('ads.placements.title') }}</h2>
      </button>
      <span class="ads-sub ps__hint">{{ t('ads.placements.hint') }}</span>
      <span v-if="open && data && data.count !== null" class="ads-chip yfn-num">{{ data.count }}</span>
      <ReportInfo v-if="open && data && !stale" class="ps__info" :start="address.startDate" :end="address.endDate" :sources="data.sourcesLatest" :notes="data.warnings" />
    </header>
    <div v-if="open" class="ps__body">
      <ConversionNote v-if="request.data.value" class="ps__conv" :conversion="request.data.value.conversion" :requested="address.displayCurrency" />
      <DataState
        :phase="request.phase.value"
        :error="request.error.value"
        :has-data="data !== null"
        :is-empty="false"
        :meta="data"
        :stale="stale"
        :skeleton-rows="2"
        @retry="request.retry"
      >
        <ReportTable kind="placements" :rows="data?.rows ?? []" :totals="data?.totals ?? null" :sort="sort" :scope="null" @sort="sort = $event" />
        <p v-if="hasMore" class="ads-sub ps__more" role="note">{{ t('ads.placements.more') }}</p>
      </DataState>
    </div>
  </section>
</template>

<style scoped>
.ps__head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px 10px;
  min-height: 34px;
  padding: 3px var(--yfn-bar-px);
  background: var(--yfn-surface-head);
  border-radius: var(--yfn-radius-panel);
}

.ps__head.is-open {
  border-bottom: 1px solid var(--yfn-border-subtle);
  border-radius: var(--yfn-radius-panel) var(--yfn-radius-panel) 0 0;
}

.ps__toggle {
  display: inline-flex;
  align-items: center;
  gap: var(--yfn-space-2);
  padding: 0;
  border: 0;
  border-radius: var(--yfn-radius-sm);
  background: transparent;
  font: inherit;
  cursor: pointer;
}

.ps__toggle:focus-visible {
  outline: none;
  box-shadow: var(--yfn-focus-ring);
}

.ps__caret {
  width: 10px;
  color: var(--yfn-text-muted);
}

.ps__hint {
  display: inline;
}

.ps__info {
  margin-left: auto;
}

.ps__body {
  display: flex;
  flex-direction: column;
  gap: var(--yfn-space-1);
}

.ps__conv {
  margin: 6px var(--yfn-bar-px) 0;
}

.ps__more {
  margin: 0;
  padding: 4px var(--yfn-bar-px);
}

.ps__body :deep(.ads-scroll) {
  max-height: 240px;
}
</style>

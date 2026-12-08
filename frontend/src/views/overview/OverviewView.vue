<script setup lang="ts">
// /overview: three view-local workspaces (not routes or query parameters).
//   period (default) - Operations Overview: GET /api/operations/overview + /monthly, CNY, fixed category/shop filters.
//   ads / stock      - the legacy campaign desk and current FBA/domestic positions, with their own multi-market query.
// The legacy instance is mounted on the first visit to either legacy desk and kept afterwards; the period workspace
// never reads the old /overview/query, /ads/overview/query or /sales/options endpoints.
import { computed, ref } from 'vue'
import { useRoute } from 'vue-router'
import PageFrame from '../../components/layout/PageFrame.vue'
import { t } from '../../i18n'
import './overview.css'
import OvLegacyWorkspace from './OvLegacyWorkspace.vue'
import OpsPeriodWorkspace from './operations/OpsPeriodWorkspace.vue'

type Desk = 'period' | 'ads' | 'stock'

const route = useRoute()
const desk = ref<Desk>('period')
const legacyVisited = ref(false)
// Route departure (before unmount) must not start new work in any workspace.
const onOverview = computed(() => route.name === 'overview')
const periodActive = computed(() => onOverview.value && desk.value === 'period')
const legacyActive = computed<'ads' | 'stock' | null>(() => (onOverview.value && desk.value !== 'period' ? desk.value : null))

const desks: ReadonlyArray<{ value: Desk; labelKey: 'overview.ws.period' | 'overview.ws.adsDesk' | 'overview.ws.snapshot'; controls: string }> = [
  { value: 'period', labelKey: 'overview.ws.period', controls: 'ov-period' },
  { value: 'ads', labelKey: 'overview.ws.adsDesk', controls: 'ov-ads-desk' },
  { value: 'stock', labelKey: 'overview.ws.snapshot', controls: 'ov-stock' },
]

function select(next: Desk): void {
  if (next !== 'period') legacyVisited.value = true
  desk.value = next
}
</script>

<template>
  <el-config-provider size="small">
    <PageFrame dense layout="analysis" class="ov-frame" :title="t('overview.title')">
      <template #tabs>
        <div class="ov-desk-switch" role="group" :aria-label="t('overview.ws.workspaces')">
          <button v-for="entry in desks" :key="entry.value" type="button" :data-workspace="entry.value" :aria-controls="entry.controls"
            :aria-pressed="desk === entry.value" @click="select(entry.value)">{{ t(entry.labelKey) }}</button>
        </div>
      </template>
      <template #actions>
        <RouterLink :to="{ name: 'overview-anomalies' }" class="ov-link">{{ t('overview.ws.reviewAnomalies') }} <span aria-hidden="true">↗</span></RouterLink>
      </template>

      <section v-show="desk === 'period'" id="ov-period" :aria-label="t('overview.ws.period')">
        <OpsPeriodWorkspace :active="periodActive" />
      </section>
      <OvLegacyWorkspace v-if="legacyVisited" :active="legacyActive" />
    </PageFrame>
  </el-config-provider>
</template>

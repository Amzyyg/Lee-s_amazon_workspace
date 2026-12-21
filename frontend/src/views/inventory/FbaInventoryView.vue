<script setup lang="ts">
// Each routed job mounts only its own panel. Distribution picks its own account / pool;
// it must not depend on the ledger modes' options request.
import { computed, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { fetchFbaCurrentOptions, fetchFbaOptions } from '../../api/inventory'
import PageFrame from '../../components/layout/PageFrame.vue'
import DataState from '../../components/state/DataState.vue'
import { useRequest } from '../../composables/useRequest'
import { t, type MessageKey } from '../../i18n'
import { FBA_MODES, type FbaCurrentOptions, type FbaMode } from '../../types/inventory'
import './fba.css'
import CurrentStockPanel from './CurrentStockPanel.vue'
import DailyLedgerPanel from './DailyLedgerPanel.vue'
import MovementsPanel from './MovementsPanel.vue'
import FbaDistributionPanel from './distribution/FbaDistributionPanel.vue'

type FbaTab = FbaMode | 'distribution'
const TABS: readonly FbaTab[] = [...FBA_MODES, 'distribution']
const JOB: Record<FbaTab, MessageKey> = {
  current: 'fbw.job.stock', daily: 'fbw.job.ledger', movements: 'fbw.job.events', distribution: 'fbw.job.countries',
}

const TAB_LABEL: Record<FbaTab, MessageKey> = {
  current: 'fba.tab.current',
  daily: 'fba.tab.daily',
  movements: 'fba.tab.movements',
  distribution: 'fbd.tab',
}

const route = useRoute()
const router = useRouter()
const currentOptions = useRequest(fetchFbaCurrentOptions)
const options = useRequest(fetchFbaOptions)

function modeOf(value: unknown): FbaTab {
  const single = Array.isArray(value) ? value[0] : value
  return TABS.includes(single as FbaTab) ? (single as FbaTab) : 'current'
}

const mode = computed(() => modeOf(route.params.mode))
const currentPanelOptions = computed<FbaCurrentOptions | null>(() => options.data.value ?? currentOptions.data.value)
const activePhase = computed(() =>
  mode.value === 'current'
    ? (options.data.value !== null ? options.phase.value : currentOptions.phase.value)
    : options.phase.value,
)
const activeError = computed(() =>
  mode.value === 'current'
    ? (options.data.value !== null ? options.error.value : currentOptions.error.value)
    : options.error.value,
)
const hasActiveOptions = computed(() =>
  mode.value === 'current' ? currentPanelOptions.value !== null : options.data.value !== null,
)

function retryOptions(): void {
  if (mode.value === 'current') void currentOptions.run(null)
  else if (mode.value !== 'distribution') void options.run(null)
}

// Current mode uses scoped ?mode=current unless full options are already loaded;
// daily and movements load the full three-mode options payload.
watch(
  mode,
  (value) => {
    if (value !== 'current') {
      currentOptions.abort()
      if (currentOptions.phase.value === 'error') currentOptions.reset()
    }
    if (value === 'current' || value === 'distribution') {
      options.abort()
      if (options.phase.value === 'error') options.reset()
    }
    if (value === 'current') {
      if (currentPanelOptions.value === null && currentOptions.phase.value !== 'loading') {
        void currentOptions.run(null)
      }
      return
    }
    if (value !== 'distribution' && options.data.value === null && options.phase.value !== 'loading') {
      void options.run(null)
    }
  },
  { immediate: true },
)

// An unknown mode normalises to `current` instead of rendering an empty page.
watch(
  () => route.params.mode,
  (value) => {
    if (value !== undefined && modeOf(value) !== value) {
      void router.replace({ name: 'fba-inventory', params: { mode: 'current' }, query: route.query })
    }
  },
  { immediate: true },
)

</script>

<template>
  <el-config-provider size="small">
    <PageFrame dense layout="data" :title="t('nav.fbaInventory')">
      <template #tabs>
        <nav class="fba-modes" :aria-label="t('fbw.jobs')">
          <RouterLink
            v-for="entry in TABS" :key="entry"
            :to="{ name: 'fba-inventory', params: { mode: entry }, query: route.query }"
            class="fba-mode" :class="{ 'fba-mode--active': entry === mode }"
            :title="t(JOB[entry])"
            :aria-current="entry === mode ? 'page' : undefined"
          >
            {{ t(TAB_LABEL[entry]) }}
          </RouterLink>
        </nav>
      </template>

      <FbaDistributionPanel v-if="mode === 'distribution'" />
      <DataState
        v-else
        :phase="activePhase"
        :error="activeError"
        :has-data="hasActiveOptions"
        :is-empty="false"
        :meta="null"
        @retry="retryOptions"
      >
        <CurrentStockPanel v-if="mode === 'current' && currentPanelOptions" :options="currentPanelOptions" />
        <DailyLedgerPanel v-else-if="mode === 'daily' && options.data.value" :options="options.data.value" />
        <MovementsPanel v-else-if="mode === 'movements' && options.data.value" :options="options.data.value" />
      </DataState>
    </PageFrame>
  </el-config-provider>
</template>

<style scoped>
.fba-modes {
  display: inline-flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--yfn-tab-gap);
  max-width: 100%;
  padding: var(--yfn-tab-pad);
  background: var(--yfn-tab-track-bg);
  border: 1px solid var(--yfn-tab-track-border);
  border-radius: var(--yfn-tab-track-radius);
}

.fba-mode {
  display: inline-flex;
  align-items: center;
  height: 23px;
  padding: 0 10px;
  border-radius: var(--yfn-tab-item-radius);
  color: var(--yfn-tab-fg);
  font-size: var(--yfn-fs-sm);
  font-weight: var(--yfn-fw-semibold);
  line-height: 1;
  text-decoration: none;
  white-space: nowrap;
  transition: var(--yfn-transition-colors);
}

.fba-mode:hover {
  background: var(--yfn-tab-hover-bg);
  color: var(--yfn-tab-hover-fg);
  text-decoration: none;
}

.fba-mode--active,
.fba-mode--active:hover {
  background: var(--yfn-tab-active-bg);
  color: var(--yfn-tab-active-fg);
  box-shadow: var(--yfn-seg-shadow);
}

.fba-mode:focus-visible {
  outline: 2px solid var(--yfn-brand-600);
  outline-offset: -2px;
}
</style>

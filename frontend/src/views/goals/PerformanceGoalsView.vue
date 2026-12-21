<script setup lang="ts">
// 目标管理 › 业绩管理 (`/goals/performance`).
// 2 focused tabs (`业绩看板` + `季度目标录入`) + right `修改记录` drawer; zero local persistence, zero background polling.
import { computed, nextTick, reactive, ref } from 'vue'
import { fetchPgContext } from '../../api/performanceGoals'
import PageFrame from '../../components/layout/PageFrame.vue'
import DataState from '../../components/state/DataState.vue'
import { useRequest } from '../../composables/useRequest'
import { t } from '../../i18n'
import type { PgQuarter } from '../../types/performanceGoals'
import PgAuditDrawer from './PgAuditDrawer.vue'
import PgDashboardPanel from './PgDashboardPanel.vue'
import PgQuarterSheetPanel from './PgQuarterSheetPanel.vue'
import { useUnsavedUnloadGuard } from './pgGuard'
import './performanceGoals.css'

type Tab = 'dashboard' | 'sheet'
const TABS: readonly Tab[] = ['dashboard', 'sheet']

const contextReq = useRequest((_none: null, signal: AbortSignal) => fetchPgContext(signal))
const context = computed(() => contextReq.data.value)

const tab = ref<Tab>('dashboard')
const visited = reactive(new Set<Tab>(['dashboard']))
const version = ref(0)
const sheetDirty = ref(false)
const sheetSaving = ref(false)
const pendingRosterPeople = ref(0)
const pendingDirtyCells = ref(0)
const auditOpen = ref(false)
const sheetPanelRef = ref<{ openRosterFor: (year: number, quarter: PgQuarter) => Promise<void> } | null>(null)

void contextReq.run(null)
useUnsavedUnloadGuard(sheetDirty, sheetSaving)

const sheetPendingBadge = computed(() => {
  const people = pendingRosterPeople.value
  const cells = pendingDirtyCells.value
  if (people > 0 && cells > 0) return t('pg.sheet.pendingBadgeBoth', { cells, people })
  if (cells > 0) return t('pg.sheet.pendingBadgeCells', { cells })
  if (people > 0) return t('pg.sheet.pendingBadgePeople', { people })
  return ''
})

function selectTab(next: unknown): void {
  if (sheetSaving.value) return
  const matched = TABS.find((item) => item === next)
  if (!matched) return
  visited.add(matched)
  tab.value = matched
}

function onSheetPending(rosterPeople: number, dirtyCells: number): void {
  pendingRosterPeople.value = rosterPeople
  pendingDirtyCells.value = dirtyCells
}

async function onGoSheet(targetYear?: number, targetQuarter?: PgQuarter): Promise<void> {
  if (sheetSaving.value) return
  visited.add('sheet')
  tab.value = 'sheet'
  if (targetYear !== undefined && targetQuarter !== undefined) {
    await nextTick()
    await sheetPanelRef.value?.openRosterFor(targetYear, targetQuarter)
  }
}

function onSheetSaved(): void {
  version.value += 1
}
</script>

<template>
  <el-config-provider size="small">
    <PageFrame dense layout="data" :title="t('pg.title')">
      <template #tabs>
        <div class="pg-top-tabs" role="tablist" :aria-label="t('pg.title')">
          <button
            type="button"
            role="tab"
            class="pg-top-tab"
            :class="{ 'is-active': tab === 'dashboard' }"
            :aria-selected="tab === 'dashboard'"
            :disabled="sheetSaving"
            @click="selectTab('dashboard')"
          >
            {{ t('pg.tab.dashboard') }}
          </button>
          <button
            type="button"
            role="tab"
            class="pg-top-tab"
            :class="{ 'is-active': tab === 'sheet' }"
            :aria-selected="tab === 'sheet'"
            :disabled="sheetSaving"
            @click="selectTab('sheet')"
          >
            <span>{{ t('pg.tab.sheet') }}</span>
            <span v-if="sheetPendingBadge" class="pg-top-tab__badge">{{ sheetPendingBadge }}</span>
          </button>
        </div>
        <div id="pg-period-controls" v-show="tab === 'dashboard'" class="pg-deck-slot"></div>
      </template>

      <template #actions>
        <div id="pg-dashboard-actions" v-show="tab === 'dashboard'" class="pg-deck-slot"></div>
        <span class="pg-chip">{{ t('pg.unitWan') }}</span>
        <el-button text :disabled="!context" @click="auditOpen = true">
          {{ t('pg.action.audit') }}
        </el-button>
      </template>

      <el-alert
        v-if="contextReq.error.value?.kind === 'unavailable'"
        type="warning"
        :closable="false"
        show-icon
        :title="t('pg.unavailable.title')"
        :description="t('pg.unavailable.help')"
      />

      <DataState
        :phase="contextReq.phase.value"
        :error="contextReq.error.value"
        :has-data="context !== null"
        :is-empty="false"
        :skeleton-rows="5"
        @retry="contextReq.retry"
      >
        <template v-if="context">
          <PgDashboardPanel
            v-if="visited.has('dashboard')"
            v-show="tab === 'dashboard'"
            :context="context"
            :version="version"
            :active="tab === 'dashboard'"
            @go-sheet="onGoSheet"
          />

          <PgQuarterSheetPanel
            v-if="visited.has('sheet')"
            v-show="tab === 'sheet'"
            ref="sheetPanelRef"
            :context="context"
            @saved="onSheetSaved"
            @dirty="sheetDirty = $event"
            @saving="sheetSaving = $event"
            @pending="onSheetPending"
          />

          <PgAuditDrawer v-model="auditOpen" :context="context" :version="version" />
        </template>
      </DataState>
    </PageFrame>
  </el-config-provider>
</template>

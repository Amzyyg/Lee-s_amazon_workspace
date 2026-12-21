<script setup lang="ts">
// Fixed collection status and actions (DESIGN_APPROVAL 4.8).
import { computed, onMounted, onUnmounted, ref } from 'vue'
import PageFrame from '../../components/layout/PageFrame.vue'
import DataState from '../../components/state/DataState.vue'
import StateNotice from '../../components/state/StateNotice.vue'
import TablePager from '../../components/table/TablePager.vue'
import { vTableViewport } from '../../components/table/tableViewport'
import TagBadge from '../../components/value/TagBadge.vue'
import { t, type MessageKey } from '../../i18n'
import { useCollectionStore } from '../../stores/collection'
import { COLLECTION_CAPABILITIES } from '../../types/collection'
import { DEFAULT_PAGE_SIZE } from '../../types/common'
import { formatTimestamp } from '../../utils/format'
import CollectionHealthPanel from './CollectionHealthPanel.vue'
import CollectionTaskRow from './CollectionTaskRow.vue'

const collection = useCollectionStore()
const page = ref(1)
const pageSize = ref(DEFAULT_PAGE_SIZE)

onMounted(() => {
  collection.startPolling()
  collection.loadHistory(page.value, pageSize.value)
})
onUnmounted(() => collection.stopPolling())

function setPage(value: number): void {
  page.value = value
  collection.loadHistory(page.value, pageSize.value)
}

function setPageSize(value: number): void {
  pageSize.value = value
  page.value = 1
  collection.loadHistory(page.value, pageSize.value)
}

function stateKey(state: string): MessageKey {
  return `runState.${state}` as MessageKey
}

function taskKey(key: string): MessageKey {
  return `collection.task.${key}` as MessageKey
}

// v1.2 (DESIGN_APPROVAL_V1_2 4.5): the banner names the server-reported phase when one is given.
const backfillTitle = computed(() => {
  const phase = collection.snapshot?.backfill?.phase ?? null
  return phase === null ? t('collection.backfillTitle') : t(`collection.backfill.${phase}` as MessageKey)
})
</script>

<template>
  <PageFrame dense layout="platform" :title="t('collection.title')">
    <template #notices>
      <StateNotice
        v-if="collection.snapshot?.backfill?.active"
        kind="partial"
        variant="banner"
        :title="backfillTitle"
        :detail="collection.snapshot.backfill.description ?? t('collection.backfillNoDetail')"
      />
    </template>

    <section class="col__panel" :aria-label="t('collection.title')">
      <header class="col__panel-head">
        <div class="col__panel-left">
          <h2 class="col__panel-title">{{ t('collection.title') }}</h2>
          <span class="col__checked yfn-num">
            {{ t('collection.checkedAt', { time: formatTimestamp(collection.snapshot?.checkedAt ?? null) ?? t('status.timeUnknown') }) }}
          </span>
        </div>
      </header>
      <DataState
        :phase="collection.statusPhase"
        :error="collection.statusError"
        :has-data="collection.statusData !== null"
        :is-empty="false"
        :meta="collection.statusData"
        @retry="collection.refresh"
      >
        <div class="col__tasks">
          <CollectionTaskRow v-for="key in COLLECTION_CAPABILITIES" :key="key" :capability-key="key" />
        </div>
      </DataState>
    </section>

    <!-- Read-only health of the existing ERP/MCP collection interfaces (separate read; start/history flow unchanged). -->
    <CollectionHealthPanel />

    <section v-table-viewport class="col__history" :aria-label="t('collection.history')">
      <h2>{{ t('collection.history') }}</h2>
      <DataState
        :phase="collection.historyPhase"
        :error="collection.historyError"
        :has-data="collection.historyData !== null"
        :is-empty="(collection.historyData?.rows.length ?? 0) === 0"
        :meta="collection.historyData"
        :empty-title="t('collection.historyEmpty')"
        @retry="collection.retryHistory"
      >
        <el-table :data="collection.historyData?.rows ?? []" row-key="runId" size="small" border max-height="var(--yfn-table-max-h)">
          <el-table-column :label="t('collection.taskColumn')" min-width="200">
            <template #default="{ row }"><span class="col__task-name">{{ t(taskKey(row.capabilityKey)) }}</span></template>
          </el-table-column>
          <el-table-column :label="t('collection.stateColumn')" width="116">
            <template #default="{ row }">
              <TagBadge
                :label="t(stateKey(row.state))"
                :tone="row.state === 'succeeded' ? 'success' : row.state === 'failed' ? 'danger' : row.state === 'partial' ? 'warning' : 'info'"
              />
            </template>
          </el-table-column>
          <el-table-column :label="t('collection.startedAt')" min-width="164">
            <template #default="{ row }"><span class="yfn-num">{{ formatTimestamp(row.startedAt) ?? t('collection.notStarted') }}</span></template>
          </el-table-column>
          <el-table-column :label="t('collection.finishedAt')" min-width="164">
            <template #default="{ row }"><span class="yfn-num">{{ formatTimestamp(row.finishedAt) ?? t('collection.notFinished') }}</span></template>
          </el-table-column>
          <el-table-column :label="t('collection.errorColumn')" min-width="220">
            <template #default="{ row }">
              <span v-if="row.errorSummary" class="col__err">{{ row.errorSummary }}</span>
              <span v-else class="yfn-muted">{{ t('collection.noError') }}</span>
            </template>
          </el-table-column>
          <el-table-column :label="t('collection.runId')" min-width="160">
            <template #default="{ row }"><span class="yfn-mono">{{ row.runId }}</span></template>
          </el-table-column>
        </el-table>
        <TablePager
          :page="page"
          :page-size="pageSize"
          :count="collection.historyData?.count ?? null"
          :rows-on-page="collection.historyData?.rows.length ?? 0"
          @update:page="setPage"
          @update:page-size="setPageSize"
        />
      </DataState>
    </section>
  </PageFrame>
</template>

<style scoped>
.col__panel {
  display: flex;
  flex-direction: column;
  border: 1px solid var(--yfn-border);
  border-radius: var(--yfn-radius-panel);
  background: var(--yfn-surface-panel);
  box-shadow: var(--yfn-shadow-panel);
  overflow: hidden;
}

.col__panel-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 6px 12px;
  min-height: var(--yfn-bar-h);
  padding: 5px var(--yfn-bar-px);
  background: var(--yfn-surface-head);
  border-bottom: 1px solid var(--yfn-border-subtle);
}

.col__panel-left {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 10px;
}

.col__panel-title {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  margin: 0;
  font-size: var(--yfn-panel-title-fs);
  font-weight: var(--yfn-fw-bold);
  color: var(--yfn-text-primary);
}

.col__panel-title::before {
  content: '';
  width: 3px;
  height: 12px;
  border-radius: 2px;
  background: var(--yfn-brand-600);
  flex-shrink: 0;
}

.col__checked {
  padding: 1px 7px;
  border: 1px solid var(--yfn-border);
  border-radius: var(--yfn-radius-sm);
  background: var(--yfn-surface-panel);
  font-size: var(--yfn-fs-xs);
  color: var(--yfn-text-secondary);
}

/* Fixed capabilities read as comparable operating rows above the run ledger. */
.col__tasks {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 0;
}

.col__tasks :deep(.task) {
  border: 0;
  border-radius: 0;
  border-bottom: 1px solid var(--yfn-border-subtle);
  box-shadow: none;
}

.col__tasks :deep(.task:last-child) {
  border-bottom: 0;
}

/* The run ledger is a sheet like every other table page: title bar, table, pager row. */
.col__history {
  display: flex;
  flex-direction: column;
  gap: 0;
  background: var(--yfn-surface-panel);
  border: 1px solid var(--yfn-border);
  border-radius: var(--yfn-radius-panel);
  box-shadow: var(--yfn-shadow-panel);
  overflow: hidden;
}

.col__history > h2 {
  display: flex;
  align-items: center;
  gap: 7px;
  min-height: var(--yfn-bar-h);
  margin: 0;
  padding: 5px var(--yfn-bar-px);
  background: var(--yfn-surface-head);
  border-bottom: 1px solid var(--yfn-border-subtle);
  font-size: var(--yfn-panel-title-fs);
}

.col__history > h2::before {
  content: '';
  width: 3px;
  height: 12px;
  border-radius: 2px;
  background: var(--yfn-brand-600);
  flex-shrink: 0;
}

.col__history :deep(.ds) {
  gap: 0;
}

.col__history :deep(.ds > *:not(.ds__content)) {
  margin: var(--yfn-space-1) var(--yfn-bar-px);
}

.col__history :deep(.el-table) {
  border-radius: 0;
  border-left: 0;
  border-right: 0;
}

.col__history :deep(.el-table .el-table__cell) {
  padding: 4px 0;
}

.col__history :deep(.el-table__row:hover > td.el-table__cell) {
  background: var(--yfn-table-row-hover);
}

.col__history :deep(.el-table__row.current-row > td.el-table__cell) {
  background: var(--yfn-table-row-selected);
}

.col__history :deep(.pager) {
  min-height: var(--yfn-foot-h);
  padding: 4px var(--yfn-bar-px);
  border-top: 1px solid var(--yfn-border);
  background: var(--yfn-surface-head);
}

.col__task-name {
  font-weight: var(--yfn-fw-semibold);
  color: var(--yfn-text-primary);
}

.col__err {
  color: var(--yfn-danger-600);
  overflow-wrap: anywhere;
}
</style>

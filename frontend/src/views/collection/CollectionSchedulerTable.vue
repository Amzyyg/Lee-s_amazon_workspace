<script setup lang="ts">
import { computed, ref } from 'vue'
import TagBadge from '../../components/value/TagBadge.vue'
import { t } from '../../i18n'
import type { CollectionSchedulerHealth, HealthState } from '../../types/collection'
import { formatTimestamp } from '../../utils/format'
import { healthStateLabel, healthTone } from './collectionHealth'

const props = defineProps<{ scheduler: CollectionSchedulerHealth | null }>()
const onlyIssues = ref(false)
const rows = computed(() => (props.scheduler?.tasks ?? []).filter(task => !onlyIssues.value || task.state === 'failed' || task.problem !== null || task.dataState === 'failed' || task.dataState === 'partial'))
const KIND_LABELS: Record<string, string> = { rawInterface: '原始接口', fixedWindow: '固定窗口', projection: '派生投影', translation: '翻译', unmapped: '未映射' }
const kindLabel = (kind: string): string => KIND_LABELS[kind] ?? kind
const time = (value: string | null): string => value === null ? '—' : formatTimestamp(value) ?? value
const stateText = (state: HealthState | null): string => state === null ? t('collection.health.scheduler.noDataVerdict') : healthStateLabel(state)
</script>

<template>
  <section class="chst" :aria-label="t('collection.health.scheduler.title')">
    <header class="chst__head">
      <div class="chst__head-left">
        <h3 class="chst__title">{{ t('collection.health.scheduler.title') }}</h3>
        <span v-if="scheduler?.readable" class="chst__meta yfn-num">{{ t('collection.health.scheduler.count', { count: scheduler.taskCount ?? '—' }) }} · {{ scheduler.timezone ?? '—' }}</span>
      </div>
      <el-checkbox v-if="scheduler?.readable" v-model="onlyIssues" size="small">{{ t('collection.health.scheduler.onlyIssues') }}</el-checkbox>
    </header>
    <p v-if="scheduler === null || !scheduler.readable" class="chst__unavailable" role="status">{{ scheduler?.reason ?? t('collection.health.scheduler.unavailable') }}</p>
    <template v-else>
      <p v-if="scheduler.reason" class="yfn-muted chst__note">{{ scheduler.reason }}</p>
      <div class="chst__table-box">
        <el-table :data="rows" row-key="taskId" size="small" border max-height="var(--yfn-table-max-h)">
          <el-table-column :label="t('collection.health.scheduler.task')" min-width="230">
            <template #default="{ row }">
              <strong>{{ row.name ?? row.taskId }}</strong>
              <span class="chst__sub yfn-muted">{{ row.taskId }} · {{ row.interfaceIds.length ? row.interfaceIds.join(' / ') : kindLabel(row.kind) }}</span>
              <span class="chst__sub yfn-mono" :title="row.command">{{ row.command }}</span>
            </template>
          </el-table-column>
          <el-table-column :label="t('collection.health.scheduler.runState')" width="115">
            <template #default="{ row }"><TagBadge :tone="healthTone(row.state)" :label="stateText(row.state)" /></template>
          </el-table-column>
          <el-table-column :label="t('collection.health.scheduler.dataState')" width="135">
            <template #default="{ row }"><TagBadge :tone="row.dataState === null ? 'neutral' : healthTone(row.dataState)" :label="stateText(row.dataState)" /></template>
          </el-table-column>
          <el-table-column :label="t('collection.health.scheduler.schedule')" min-width="145">
            <template #default="{ row }">
              <span class="yfn-mono">{{ row.schedule || '—' }}</span>
              <span class="chst__sub yfn-muted">{{ row.disabled === true ? t('collection.health.state.paused') : row.disabled === false ? t('collection.health.scheduler.enabled') : t('collection.health.taskUnknown') }}</span>
            </template>
          </el-table-column>
          <el-table-column :label="t('collection.health.scheduler.started')" min-width="155">
            <template #default="{ row }"><span class="yfn-num">{{ time(row.startedAt) }}</span></template>
          </el-table-column>
          <el-table-column :label="t('collection.health.scheduler.finished')" min-width="155">
            <template #default="{ row }"><span class="yfn-num">{{ time(row.finishedAt) }}</span></template>
          </el-table-column>
          <el-table-column :label="t('collection.health.scheduler.exitCode')" width="86" align="right">
            <template #default="{ row }">
              <span class="yfn-mono" :class="{ 'chst__exit-bad': row.exitCode !== null && row.exitCode !== 0 }">{{ row.exitCode ?? '—' }}</span>
            </template>
          </el-table-column>
          <el-table-column :label="t('collection.health.col.reason')" min-width="260">
            <template #default="{ row }">
              <span :class="{ 'chst__problem': row.state === 'failed' || row.problem !== null }">
                <span v-if="row.state === 'failed' || row.problem !== null" aria-hidden="true">⚠ </span>{{ [row.reason, row.problem].filter(Boolean).join('；') || '—' }}
              </span>
            </template>
          </el-table-column>
        </el-table>
      </div>
    </template>
  </section>
</template>

<style scoped>
.chst {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 8px 10px;
  border: 1px solid var(--yfn-border-subtle);
  border-radius: var(--yfn-radius-md);
  background: var(--yfn-surface-subtle);
  min-width: 0;
}

.chst__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 6px 10px;
}

.chst__head-left {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px 8px;
}

.chst__title {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  margin: 0;
  font-size: var(--yfn-fs-sm);
  font-weight: var(--yfn-fw-bold);
  color: var(--yfn-text-primary);
}

.chst__title::before {
  content: '';
  width: 3px;
  height: 11px;
  border-radius: 2px;
  background: var(--yfn-brand-600);
  flex-shrink: 0;
}

.chst__meta {
  padding: 0 6px;
  border: 1px solid var(--yfn-border);
  border-radius: var(--yfn-radius-sm);
  background: var(--yfn-surface-panel);
  font-size: var(--yfn-fs-xs);
  color: var(--yfn-text-secondary);
}

.chst__note {
  margin: 0;
  font-size: var(--yfn-fs-xs);
}

.chst__table-box {
  border: 1px solid var(--yfn-border);
  border-radius: var(--yfn-radius-sm);
  background: var(--yfn-surface-panel);
  overflow: hidden;
}

.chst__table-box :deep(.el-table) {
  border: 0;
  border-radius: 0;
}

.chst__table-box :deep(.el-table .el-table__cell) {
  padding: 4px 0;
}

.chst__table-box :deep(.el-table__row:hover > td.el-table__cell) {
  background: var(--yfn-table-row-hover);
}

.chst__table-box :deep(.el-table__row.current-row > td.el-table__cell) {
  background: var(--yfn-table-row-selected);
}

.chst__exit-bad {
  color: var(--yfn-danger-600);
  font-weight: var(--yfn-fw-bold);
}

.chst__problem {
  color: var(--yfn-danger-600);
  overflow-wrap: anywhere;
}

.chst__sub {
  display: block;
  font-size: var(--yfn-fs-xs);
  overflow-wrap: anywhere;
}

.chst__unavailable {
  margin: 0;
  padding: 5px 8px;
  border: 1px solid var(--yfn-warning-border);
  border-left: 3px solid var(--yfn-warning-600);
  border-radius: var(--yfn-radius-sm);
  background: var(--yfn-warning-50);
  color: var(--yfn-warning-600);
  font-size: var(--yfn-fs-xs);
}
</style>

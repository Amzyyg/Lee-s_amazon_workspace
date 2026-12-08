<script setup lang="ts">
// Read-only collection probe: latest database attempts/publication plus actual Qinglong task instances.
// Task process outcomes remain separate from data completeness; this view never dispatches or repairs tasks.
import { computed, onMounted } from 'vue'
import { fetchCollectionHealth } from '../../api/collection'
import DataState from '../../components/state/DataState.vue'
import TagBadge from '../../components/value/TagBadge.vue'
import { useRequest } from '../../composables/useRequest'
import { t } from '../../i18n'
import { formatTimestamp } from '../../utils/format'
import { healthStateLabel, healthTone, summaryChips, taskCountText } from './collectionHealth'
import CollectionSchedulerTable from './CollectionSchedulerTable.vue'

const request = useRequest(fetchCollectionHealth)
onMounted(() => void request.run(null))
const data = computed(() => request.data.value)
const chips = computed(() => (data.value ? summaryChips(data.value.summary) : []))
const time = (value: string | null): string => (value === null ? '—' : (formatTimestamp(value) ?? value))
</script>

<template>
  <section class="colh" :aria-label="t('collection.health.title')">
    <header class="colh__head">
      <div class="colh__head-left">
        <h2 class="colh__title">{{ t('collection.health.title') }}</h2>
        <span v-if="data" class="colh__meta yfn-num">
          {{ t('collection.health.checkedAt', { time: time(data.checkedAt), date: data.businessDate, tz: data.businessTimeZone }) }}
        </span>
      </div>
      <el-button size="small" :loading="request.phase.value === 'loading'" @click="request.run(null)">{{ t('collection.health.refresh') }}</el-button>
    </header>
    <!-- Always visible: what this read-only evidence can and cannot show (not live scheduler tasks; absence ≠ success). -->
    <div class="colh__scope-strip">
      <p class="yfn-muted colh__hint" data-collection="health-scope-note">{{ t('collection.health.scopeNote') }}</p>
    </div>
    <div class="colh__body">
      <DataState
        :phase="request.phase.value"
        :error="request.error.value"
        :has-data="data !== null"
        :is-empty="data !== null && data.rows.length === 0"
        :empty-title="t('collection.health.empty')"
        :skeleton-rows="3"
        @retry="request.run(null)"
      >
        <template v-if="data">
          <div class="colh__summary" role="group" :aria-label="t('collection.health.summary')">
            <span class="colh__fact">
              <span class="yfn-muted">{{ t('collection.health.interfaceCount') }}</span>
              <strong class="yfn-num">{{ data.summary.interfaceCount }}</strong>
            </span>
            <span class="colh__fact" :title="data.summary.taskCount === null ? t('collection.health.taskUnknownHint') : undefined">
              <span class="yfn-muted">{{ t('collection.health.taskCount') }}</span>
              <strong class="yfn-num" :class="{ 'yfn-muted': data.summary.taskCount === null }">{{ taskCountText(data.summary.taskCount) }}</strong>
            </span>
            <TagBadge v-for="chip in chips" :key="chip.state" :tone="chip.count > 0 ? chip.tone : 'neutral'" :label="`${chip.label} ${chip.count}`" />
          </div>
          <p v-if="data.summary.taskCount === null" class="yfn-muted colh__hint">{{ t('collection.health.taskUnknownHint') }}</p>
          <CollectionSchedulerTable :scheduler="data.scheduler" />
          <div class="colh__table-box">
            <el-table :data="data.rows" row-key="key" size="small" border max-height="var(--yfn-table-max-h)">
              <el-table-column :label="t('collection.health.col.interface')" min-width="220">
                <template #default="{ row }">
                  <span class="colh__label">{{ row.label }}</span>
                  <span class="yfn-mono yfn-muted colh__id">{{ row.source === 'mcp' ? 'MCP' : 'ERP' }} · {{ row.interfaceId }}<template v-if="row.dataset"> · {{ row.dataset }}</template></span>
                </template>
              </el-table-column>
              <el-table-column :label="t('collection.health.col.state')" width="110">
                <template #default="{ row }"><TagBadge :tone="healthTone(row.state)" :label="healthStateLabel(row.state)" /></template>
              </el-table-column>
              <el-table-column :label="t('collection.health.col.tasks')" width="90" align="right">
                <template #default="{ row }">
                  <span class="yfn-num" :class="{ 'yfn-muted': row.taskCount === null }" :title="row.taskCount === null ? t('collection.health.taskUnknownHint') : undefined">{{ taskCountText(row.taskCount) }}</span>
                </template>
              </el-table-column>
              <el-table-column :label="t('collection.health.col.lastRun')" min-width="150">
                <template #default="{ row }">
                  <span v-if="row.lastRunAt" class="yfn-num">{{ time(row.lastRunAt) }}</span>
                  <span v-else class="yfn-muted" :title="t('collection.health.noRun')">—</span>
                </template>
              </el-table-column>
              <el-table-column :label="t('collection.health.col.lastSuccess')" min-width="150">
                <template #default="{ row }"><span class="yfn-num">{{ time(row.lastSuccessAt) }}</span></template>
              </el-table-column>
              <el-table-column :label="t('collection.health.col.dataThrough')" min-width="112">
                <template #default="{ row }"><span class="yfn-num">{{ row.dataThrough ?? '—' }}</span></template>
              </el-table-column>
              <el-table-column :label="t('collection.health.col.reason')" min-width="240">
                <template #default="{ row }">
                  <span v-if="row.reason" class="colh__reason" :class="{ 'colh__reason--bad': row.state === 'failed' }">{{ row.reason }}</span>
                  <span v-else class="yfn-muted">—</span>
                </template>
              </el-table-column>
            </el-table>
          </div>
        </template>
      </DataState>
    </div>
  </section>
</template>

<style scoped>
.colh {
  display: flex;
  flex-direction: column;
  background: var(--yfn-surface-panel);
  border: 1px solid var(--yfn-border);
  border-radius: var(--yfn-radius-panel);
  box-shadow: var(--yfn-shadow-panel);
  overflow: hidden;
  min-width: 0;
}

.colh__head {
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

.colh__head-left {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 10px;
}

.colh__title {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  margin: 0;
  font-size: var(--yfn-panel-title-fs);
  font-weight: var(--yfn-fw-bold);
  color: var(--yfn-text-primary);
}

.colh__title::before {
  content: '';
  width: 3px;
  height: 12px;
  border-radius: 2px;
  background: var(--yfn-brand-600);
  flex-shrink: 0;
}

.colh__meta {
  padding: 1px 7px;
  border: 1px solid var(--yfn-border);
  border-radius: var(--yfn-radius-sm);
  background: var(--yfn-surface-panel);
  font-size: var(--yfn-fs-xs);
  color: var(--yfn-text-secondary);
}

.colh__scope-strip {
  padding: 5px var(--yfn-bar-px);
  background: var(--yfn-surface-subtle);
  border-bottom: 1px solid var(--yfn-border-subtle);
}

.colh__hint {
  margin: 0;
  font-size: var(--yfn-fs-xs);
}

.colh__body {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: var(--yfn-panel-pad);
}

.colh__summary {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 8px;
  padding: 6px 10px;
  border: 1px solid var(--yfn-border-subtle);
  border-radius: var(--yfn-radius-md);
  background: var(--yfn-surface-subtle);
}

.colh__fact {
  display: inline-flex;
  align-items: baseline;
  gap: 4px;
  padding-right: 8px;
  border-right: 1px solid var(--yfn-border);
  font-size: var(--yfn-fs-sm);
}

.colh__label {
  display: block;
  font-weight: var(--yfn-fw-semibold);
  color: var(--yfn-text-primary);
}

.colh__id {
  display: block;
  font-size: var(--yfn-fs-xs);
}

.colh__table-box {
  border: 1px solid var(--yfn-border);
  border-radius: var(--yfn-radius-md);
  overflow: hidden;
}

.colh__table-box :deep(.el-table) {
  border: 0;
  border-radius: 0;
}

.colh__reason {
  overflow-wrap: anywhere;
}

.colh__reason--bad {
  color: var(--yfn-danger-600);
  font-weight: var(--yfn-fw-medium);
}
</style>

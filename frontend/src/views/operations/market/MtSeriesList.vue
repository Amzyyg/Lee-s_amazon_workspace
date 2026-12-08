<script setup lang="ts">
// Keyword rows with chart toggles (DESIGN.md 6.3). Toggling is local view state; it never sends a request.
import { t } from '../../../i18n'
import { formatVolume, periodFull } from '../operationsFormat'
import type { SeriesRow } from '../viewTypes'

defineProps<{ rows: SeriesRow[]; expected: number; capReached: boolean }>()
const emit = defineEmits<{ toggle: [keywordId: string, checked: boolean] }>()

function onChange(keywordId: string, value: string | number | boolean): void {
  emit('toggle', keywordId, value === true)
}
</script>

<template>
  <section class="msl" :aria-label="t('ops.mt.list.title')">
    <h3 class="msl__title">{{ t('ops.mt.list.title') }}</h3>
    <ul class="msl__rows">
      <li v-for="row in rows" :key="row.keywordId" class="msl__row">
        <span class="msl__swatch" :style="row.color ? { background: row.color } : undefined" aria-hidden="true" />
        <div class="msl__body">
          <span class="od-keyword msl__keyword">{{ row.keyword }}</span>
          <span class="msl__meta">
            {{ t('ops.mt.list.latest') }}：
            <template v-if="row.latest">
              <span class="yfn-num">{{ row.latest.cell.state === 'zero' ? '0' : formatVolume(row.latest.cell.value ?? '') }}</span>
              <span class="yfn-muted">（{{ periodFull(row.latest.week) }}）</span>
            </template>
            <span v-else class="od-missing">{{ t('ops.mt.missing') }}</span>
          </span>
          <span class="msl__meta yfn-muted">{{ t('ops.mt.list.coverage', { covered: row.covered, expected }) }}</span>
        </div>
        <el-checkbox
          :model-value="row.checked"
          :disabled="!row.checked && capReached"
          size="small"
          @update:model-value="(value: string | number | boolean) => onChange(row.keywordId, value)"
        >
          {{ t('ops.mt.list.show') }}
        </el-checkbox>
      </li>
    </ul>
  </section>
</template>

<style scoped>
.msl {
  display: flex;
  flex-direction: column;
  min-width: 0;
  border: 1px solid var(--yfn-border);
  border-radius: var(--yfn-radius-md);
  background: var(--yfn-surface-panel);
  overflow: hidden;
}

.msl__title {
  margin: 0;
  padding: 6px 8px;
  border-bottom: 1px solid var(--yfn-border);
  background: var(--yfn-surface-head);
  font-size: var(--yfn-fs-xs);
  font-weight: var(--yfn-fw-semibold);
  color: var(--yfn-text-secondary);
}

.msl__rows {
  display: flex;
  flex-direction: column;
  overflow-y: auto;
  max-height: var(--od-chart-h);
  margin: 0;
  padding: 0;
  list-style: none;
}

.msl__row {
  display: flex;
  align-items: flex-start;
  gap: 6px;
  padding: 5px 8px;
  border-bottom: 1px solid var(--yfn-border-subtle);
}

.msl__row:last-child {
  border-bottom: 0;
}

.msl__row:hover {
  background: var(--yfn-table-row-hover);
}

.msl__swatch {
  flex: 0 0 8px;
  height: 8px;
  margin-top: 5px;
  border: 1px solid var(--yfn-border-strong);
  border-radius: 50%;
}

.msl__body {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  gap: 1px;
  min-width: 0;
  font-size: var(--yfn-fs-xs);
}

.msl__keyword {
  font-size: var(--yfn-fs-sm);
  font-weight: var(--yfn-fw-semibold);
  color: var(--yfn-text-primary);
}

.msl__meta {
  font-size: var(--yfn-fs-xs);
}
</style>

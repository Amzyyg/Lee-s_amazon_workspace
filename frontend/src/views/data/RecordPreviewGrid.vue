<script setup lang="ts">
// Record preview (AC-DAT-03/07/08/11). Cells are focusable buttons; click or Enter opens the Value Inspector.
// Column headers show the Chinese business label and keep the stored field key visible; only the label is translated.
import ValueText from '../../components/value/ValueText.vue'
import { t } from '../../i18n'
import type { PreviewCell, PreviewRow } from '../../types/data'
import { dataFieldLabel } from '../../utils/dataFieldLabels'

defineProps<{ datasetId: string | null; fields: string[]; rows: PreviewRow[]; selectedCell?: PreviewCell | null }>()
const emit = defineEmits<{ inspect: [fieldName: string, cell: PreviewCell] }>()
</script>

<template>
  <el-table :data="rows" size="small" border max-height="var(--yfn-table-max-h)" class="grid">
    <el-table-column v-for="field in fields" :key="field" :label="dataFieldLabel(datasetId, field)" min-width="160">
      <template #header>
        <span class="grid__head">
          <span class="grid__label">{{ dataFieldLabel(datasetId, field) }}</span>
          <span class="yfn-mono grid__key">{{ field }}</span>
        </span>
      </template>
      <template #default="{ row }">
        <button
          v-if="row[field]"
          type="button"
          class="grid__cell"
          :class="{ 'grid__cell--selected': selectedCell === row[field] }"
          :aria-label="t('data.inspectCell', { field: dataFieldLabel(datasetId, field) })"
          @click="emit('inspect', field, row[field])"
        >
          <ValueText :state="row[field].valueState" :text="row[field].display" />
          <span v-if="row[field].isJson" class="grid__json">{{ t('data.json') }}</span>
        </button>
        <span v-else class="yfn-muted">{{ t('data.fieldAbsent') }}</span>
      </template>
    </el-table-column>
  </el-table>
</template>

<style scoped>
.grid__head {
  display: flex;
  flex-direction: column;
  gap: 1px;
  line-height: 1.2;
}

.grid__label {
  font-weight: var(--yfn-fw-bold);
  color: var(--yfn-table-head-fg);
}

.grid__key {
  font-size: var(--yfn-fs-xs);
  font-weight: var(--yfn-fw-regular);
  color: var(--yfn-text-muted);
}

.grid__cell {
  display: inline-flex;
  gap: 5px;
  align-items: center;
  max-width: 100%;
  padding: 1px 4px;
  margin: -1px -4px;
  border: 0;
  border-radius: var(--yfn-radius-sm);
  background: transparent;
  font: inherit;
  text-align: left;
  cursor: pointer;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  transition: var(--yfn-transition-colors);
}

.grid__cell:hover {
  background: var(--yfn-table-row-hover);
  color: var(--yfn-brand-600);
}

.grid__cell--selected,
.grid__cell--selected:hover {
  background: var(--yfn-table-row-selected);
  color: var(--yfn-brand-700);
}

.grid__cell:focus-visible {
  outline: none;
  box-shadow: var(--yfn-focus-ring-inset);
}

.grid__json {
  flex-shrink: 0;
  padding: 0 4px;
  border: 1px solid var(--yfn-info-border);
  border-radius: var(--yfn-radius-sm);
  background: var(--yfn-info-50);
  font-family: var(--yfn-font-mono);
  font-size: var(--yfn-fs-xs);
  font-weight: var(--yfn-fw-semibold);
  line-height: 15px;
  color: var(--yfn-info-600);
}
</style>

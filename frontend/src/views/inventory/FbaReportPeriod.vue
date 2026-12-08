<script setup lang="ts">
// The desktop calendar shows two months. In a narrow viewport use two independently
// labelled native dates instead; both editors write only the existing staged ISO range.
import DateRangeField from '../../components/date/DateRangeField.vue'
import { useBreakpoint } from '../../composables/useBreakpoint'
import { t } from '../../i18n'
import { DATE_PRESETS, type DatePreset } from '../../types/common'
import { resolvePreset } from '../../utils/dates'

defineProps<{ preset: DatePreset; start: string; end: string }>()
const emit = defineEmits<{ 'update:preset': [value: DatePreset]; 'update:start': [value: string]; 'update:end': [value: string] }>()
const bp = useBreakpoint()
function pickPreset(value: DatePreset): void {
  emit('update:preset', value)
  const range = resolvePreset(value, false)
  if (range) {
    emit('update:start', range.start)
    emit('update:end', range.end)
  }
}
function pickDate(side: 'start' | 'end', event: Event): void {
  const value = (event.target as HTMLInputElement).value
  emit('update:preset', 'custom')
  if (side === 'start') emit('update:start', value)
  else emit('update:end', value)
}
</script>

<template>
  <div class="fba-period">
    <div v-if="bp.below('sm')" class="fba-period__narrow">
      <el-select :model-value="preset" :aria-label="t('date.preset')" @update:model-value="pickPreset">
        <el-option v-for="p in DATE_PRESETS" :key="p" :value="p" :label="t(`datePreset.${p}`)" />
      </el-select>
      <label>{{ t('date.start') }}<input type="date" :value="start" @input="pickDate('start', $event)" /></label>
      <label>{{ t('date.end') }}<input type="date" :value="end" @input="pickDate('end', $event)" /></label>
    </div>
    <DateRangeField v-else compact :preset="preset" :start="start" :end="end"
      @update:preset="emit('update:preset', $event)" @update:start="emit('update:start', $event)" @update:end="emit('update:end', $event)" />
  </div>
</template>

<style scoped>
.fba-period,
.fba-period__narrow {
  min-width: 0;
}

.fba-period__narrow {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(126px, 100%), 1fr));
  gap: 5px;
}

.fba-period__narrow > .el-select {
  grid-column: 1 / -1;
}

.fba-period__narrow label {
  display: grid;
  gap: 2px;
  color: var(--yfn-text-secondary);
  font-size: var(--yfn-fs-xs);
  font-weight: var(--yfn-fw-semibold);
}

.fba-period__narrow input {
  box-sizing: border-box;
  width: 100%;
  min-width: 0;
  height: 27px;
  padding: 0 6px;
  border: 1px solid var(--yfn-border);
  border-radius: var(--yfn-radius-sm);
  color: var(--yfn-text-primary);
  background: var(--yfn-surface-subtle);
  font: inherit;
  font-size: var(--yfn-fs-base);
}

.fba-period__narrow input:focus-visible {
  background: var(--yfn-surface-panel);
  border-color: var(--yfn-brand-600);
  outline: 2px solid var(--yfn-brand-600);
  outline-offset: -1px;
}
</style>

<script setup lang="ts">
// Compact date preset + range (+ optional include-today) control.
import { t, type MessageKey } from '../../i18n'
import { DATE_PRESETS, type DatePreset } from '../../types/common'
import { resolvePreset } from '../../utils/dates'

const props = withDefaults(
  defineProps<{
    id?: string
    preset: DatePreset
    start: string
    end: string
    includeToday?: boolean
    /** Only Sales shows the include-today control (AC-SAL-02). */
    showToday?: boolean
    /** Narrow preset and range controls for dense filter strips. */
    compact?: boolean
  }>(),
  { id: undefined, includeToday: false, showToday: false, compact: false },
)

const emit = defineEmits<{
  'update:preset': [value: DatePreset]
  'update:start': [value: string]
  'update:end': [value: string]
  'update:includeToday': [value: boolean]
}>()

const presetKey = (preset: DatePreset): MessageKey => `datePreset.${preset}` as MessageKey

function applyPreset(preset: DatePreset, includeToday: boolean): void {
  emit('update:preset', preset)
  const range = resolvePreset(preset, includeToday)
  if (range) {
    emit('update:start', range.start)
    emit('update:end', range.end)
  }
}

function onPreset(value: DatePreset): void {
  applyPreset(value, props.includeToday)
}

function onRange(value: [string, string] | null): void {
  emit('update:preset', 'custom')
  emit('update:start', value?.[0] ?? '')
  emit('update:end', value?.[1] ?? '')
}

function onToday(value: string | number | boolean): void {
  const next = Boolean(value)
  emit('update:includeToday', next)
  if (props.preset !== 'custom') applyPreset(props.preset, next)
}
</script>

<template>
  <div class="drf" :class="{ 'drf--compact': compact }">
    <el-select :id="id" class="drf__preset" :model-value="preset" :aria-label="t('date.preset')" @update:model-value="onPreset">
      <el-option v-for="p in DATE_PRESETS" :key="p" :label="t(presetKey(p))" :value="p" />
    </el-select>
    <el-date-picker
      class="drf__range"
      type="daterange"
      value-format="YYYY-MM-DD"
      format="YYYY-MM-DD"
      unlink-panels
      :model-value="start && end ? [start, end] : null"
      :start-placeholder="t('date.start')"
      :end-placeholder="t('date.end')"
      :aria-label="t('date.range')"
      @update:model-value="onRange"
    />
    <el-checkbox v-if="showToday" :model-value="includeToday" @update:model-value="onToday">
      {{ t('date.includeToday') }}
    </el-checkbox>
  </div>
</template>

<style scoped>
.drf {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  align-items: center;
  min-width: 0;
  max-width: 100%;
  font-variant-numeric: tabular-nums;
}

.drf__preset {
  width: 104px;
}

.drf :deep(.el-date-editor--daterange) {
  flex: 0 1 218px;
  width: 218px;
  min-width: 0;
  max-width: 100%;
}

.drf--compact {
  gap: 4px;
}

.drf--compact .drf__preset {
  width: 92px;
}

.drf--compact :deep(.el-date-editor--daterange) {
  flex-basis: 210px;
  width: 210px;
}
</style>

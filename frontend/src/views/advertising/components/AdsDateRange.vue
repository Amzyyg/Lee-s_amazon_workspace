<script setup lang="ts">
// Date range with the seven legacy presets, laid out as ONE inline control (range picker + preset chooser), like the
// legacy "date line". Dates are Asia/Shanghai calendar dates; future dates are blocked.
// The validation message only wraps below the control when there is one (and can be left to the parent via hideIssue).
import { computed } from 'vue'
import { t } from '../../../i18n'
import { ADS_PRESETS, matchPreset, presetRange, rangeIssue, type AdsPreset } from '../adsDates'

const props = defineProps<{ start: string; end: string; today: string; disabled?: boolean; hideIssue?: boolean }>()
const emit = defineEmits<{ 'update:range': [value: { start: string; end: string }] }>()

const model = computed<[string, string] | null>(() => (props.start && props.end ? [props.start, props.end] : null))
const active = computed(() => matchPreset({ start: props.start, end: props.end }, props.today))
const issue = computed(() => rangeIssue(props.start, props.end, props.today))

function onRange(value: [string, string] | null): void {
  emit('update:range', value ? { start: value[0], end: value[1] } : { start: '', end: '' })
}
function choose(preset: AdsPreset): void {
  emit('update:range', presetRange(preset, props.today))
}
function blocked(date: Date): boolean {
  const pad = (n: number): string => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}` > props.today
}
</script>

<template>
  <div class="adr">
    <el-date-picker
      :model-value="model"
      class="adr__picker"
      type="daterange"
      value-format="YYYY-MM-DD"
      :clearable="false"
      :disabled="disabled"
      :disabled-date="blocked"
      :start-placeholder="t('ads.date.start')"
      :end-placeholder="t('ads.date.end')"
      :range-separator="'~'"
      @update:model-value="onRange"
    />
    <el-select :model-value="active ?? ''" class="adr__preset" :disabled="disabled" :placeholder="active ? t('ads.date.presets') : t('ads.date.custom')" :aria-label="t('ads.date.presets')" @update:model-value="(v: string) => v && choose(v as AdsPreset)">
      <el-option v-for="preset in ADS_PRESETS" :key="preset.id" :label="t(preset.labelKey)" :value="preset.id" />
    </el-select>
    <span v-if="issue && !hideIssue" class="adr__issue" role="alert">{{ t(issue) }}</span>
  </div>
</template>

<style scoped>
.adr {
  display: inline-flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--yfn-space-1) var(--yfn-space-1);
  min-width: 0;
  max-width: 100%;
}

.adr :deep(.el-date-editor--daterange) {
  width: 220px;
  flex: 0 1 220px;
  min-width: 0;
  max-width: 100%;
}

.adr .adr__preset {
  width: 104px;
  flex: none;
}

.adr__issue {
  color: var(--yfn-danger-600);
  font-size: var(--yfn-fs-xs);
}
</style>

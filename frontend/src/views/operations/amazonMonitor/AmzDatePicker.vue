<script setup lang="ts">
// Date control of the daily workbench: previous / next step, a native yyyy-mm-dd picker and a follow-latest affordance.
// `dates` (ASIN / keyword) = the real stored dates: steps jump between them and the picker is bounded by them. Without it
// (shop) steps are calendar days. An explicit date is never replaced; clearing the field returns to following the latest.
import { computed } from 'vue'
import { t } from '../../../i18n'
import { adjacentDate, isDay, shiftDay } from './amazonMonitorModel'

const props = withDefaults(
  defineProps<{ date: string | null; pinned: boolean; dates?: readonly string[] | null; latest?: string | null; disabled?: boolean; tone?: 'night' | 'light' }>(),
  { dates: null, latest: null, disabled: false, tone: 'night' },
)
const emit = defineEmits<{ choose: [date: string]; follow: [] }>()

const sorted = computed(() => (props.dates ? [...props.dates].sort() : []))
const min = computed(() => sorted.value[0])
const max = computed(() => sorted.value.at(-1) ?? props.latest ?? undefined)
const previous = computed(() => {
  if (props.date === null) return null
  return props.dates ? adjacentDate(props.dates, props.date, -1) : shiftDay(props.date, -1)
})
const next = computed(() => {
  if (props.date === null) return null
  if (props.dates) return adjacentDate(props.dates, props.date, 1)
  const candidate = shiftDay(props.date, 1)
  return props.latest !== null && candidate > props.latest ? null : candidate
})
function onChange(event: Event): void {
  const value = (event.target as HTMLInputElement | null)?.value ?? ''
  if (value === '') emit('follow')
  // Choosing the shown date explicitly still pins it (it then survives a newer date arriving).
  else if (isDay(value)) emit('choose', value)
}
</script>

<template>
  <div class="dp" :class="`dp--${tone}`" role="group" :aria-label="t('amz.date.label')">
    <button type="button" class="dp__step" data-amz="date-prev" :disabled="disabled || previous === null" :aria-label="t('amz.date.prev')" :title="previous ?? undefined" @click="previous && emit('choose', previous)">‹</button>
    <input
      class="dp__input"
      type="date"
      data-amz="date-input"
      :value="date ?? ''"
      :min="min"
      :max="max"
      :disabled="disabled"
      :aria-label="t('amz.date.label')"
      @change="onChange"
    />
    <button type="button" class="dp__step" data-amz="date-next" :disabled="disabled || next === null" :aria-label="t('amz.date.next')" :title="next ?? undefined" @click="next && emit('choose', next)">›</button>
    <button v-if="pinned" type="button" class="dp__latest" data-amz="follow-latest" :disabled="disabled" @click="emit('follow')">
      {{ latest && latest !== date ? t('amz.date.latestOn', { date: latest }) : t('amz.date.followLatest') }}
    </button>
    <span v-else class="dp__live">{{ t('amz.date.following') }}</span>
  </div>
</template>

<style scoped>
.dp { display: inline-flex; flex-wrap: wrap; align-items: center; gap: 3px; min-width: 0; }
.dp__step { display: inline-flex; align-items: center; justify-content: center; width: 24px; height: 26px; border: 1px solid var(--yfn-border-strong); border-radius: var(--yfn-radius-sm); background: var(--yfn-surface-panel); color: var(--yfn-text-body); font: inherit; font-size: 14px; line-height: 1; cursor: pointer; transition: var(--yfn-transition-colors); }
.dp__step:hover:not(:disabled) { border-color: var(--yfn-gray-400); background: var(--yfn-surface-subtle); color: var(--yfn-text-primary); }
.dp__step:disabled { cursor: not-allowed; background: var(--yfn-disabled-bg); border-color: var(--yfn-disabled-border); color: var(--yfn-text-disabled); }
.dp__input { height: 26px; padding: 0 6px; border: 1px solid var(--yfn-border-strong); border-radius: var(--yfn-radius-sm); background: var(--yfn-surface-panel); color: var(--yfn-text-primary); font: inherit; font-size: var(--yfn-fs-sm); font-weight: var(--yfn-fw-medium); font-variant-numeric: tabular-nums; transition: var(--yfn-transition-colors); }
.dp__input:hover:not(:disabled) { border-color: var(--yfn-gray-400); }
.dp__input:focus-visible, .dp__step:focus-visible, .dp__latest:focus-visible { border-color: var(--yfn-brand-500); outline: none; box-shadow: var(--yfn-brand-focus-glow); }
.dp__latest { height: 26px; padding: 0 8px; border: 1px solid var(--yfn-brand-200); border-radius: var(--yfn-radius-sm); background: var(--yfn-brand-50); color: var(--yfn-brand-700); font: inherit; font-size: var(--yfn-fs-xs); font-weight: var(--yfn-fw-semibold); white-space: nowrap; cursor: pointer; transition: var(--yfn-transition-colors); }
.dp__latest:hover:not(:disabled) { border-color: var(--yfn-brand-500); }
.dp__latest:disabled { cursor: not-allowed; background: var(--yfn-disabled-bg); border-color: var(--yfn-disabled-border); color: var(--yfn-text-disabled); }
.dp__live { display: inline-flex; align-items: center; gap: 4px; padding: 0 6px; height: 22px; border: 1px solid var(--yfn-brand-200); border-radius: var(--yfn-radius-sm); background: var(--yfn-brand-50); color: var(--yfn-brand-700); font-size: 11px; font-weight: var(--yfn-fw-semibold); white-space: nowrap; }
.dp__live::before { content: ''; width: 5px; height: 5px; border-radius: 50%; background: var(--yfn-brand-600); }
</style>

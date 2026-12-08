<script setup lang="ts">
// v1.2 budget usage value (DESIGN_APPROVAL_V1_2 4.3). Displays the server ratio and state only; never computes it.
// ratio -> percent (+ optional meter); zeroBudget, missing* and invalidInput are explicit non-ratio states.
import { computed } from 'vue'
import { t, type MessageKey } from '../../i18n'
import type { PeriodUsageState } from '../../types/adsParity'
import type { DecimalString } from '../../types/common'
import { formatDecimal } from '../../utils/format'

const props = withDefaults(
  defineProps<{
    usage: { value: DecimalString | null; state: PeriodUsageState } | null
    meter?: boolean
  }>(),
  { meter: false },
)

const ratio = computed<number | null>(() => {
  if (props.usage === null || props.usage.state !== 'ratio' || props.usage.value === null) return null
  const n = Number(props.usage.value)
  return Number.isFinite(n) ? n : null
})

/** Display-only meter width; the value text is the source of truth. */
const fill = computed(() => (ratio.value === null ? 0 : Math.max(0, Math.min(1, ratio.value)) * 100))
const over = computed(() => ratio.value !== null && ratio.value > 1)

const stateKey = computed<MessageKey | null>(() => {
  const state = props.usage?.state
  if (!state || state === 'ratio') return null
  return `usage.${state}` as MessageKey
})
</script>

<template>
  <span v-if="usage === null" class="uv uv--missing" :title="t('value.missing')">
    <span aria-hidden="true">&mdash;</span><span class="yfn-sr-only">{{ t('value.missing') }}</span>
  </span>
  <span v-else-if="usage.state === 'ratio' && usage.value !== null" class="uv">
    <span class="yfn-num">{{ formatDecimal(usage.value, 'percent') }}</span>
    <span v-if="meter" class="uv__meter" aria-hidden="true">
      <span class="uv__fill" :class="{ 'uv__fill--over': over }" :style="{ width: `${fill}%` }" />
    </span>
    <span v-if="over" class="uv__over">{{ t('usage.over') }}</span>
  </span>
  <span
    v-else-if="stateKey"
    class="uv uv--state"
    :class="{
      'uv--zero': usage.state === 'zeroBudget',
      'uv--invalid': usage.state === 'invalidInput',
      'uv--absent': usage.state === 'missingCost' || usage.state === 'missingBudget' || usage.state === 'missingBoth' || usage.state === 'noPairedDays',
    }"
  >
    {{ t(stateKey) }}
  </span>
  <span v-else class="uv uv--missing" :title="t('value.missing')">
    <span aria-hidden="true">&mdash;</span><span class="yfn-sr-only">{{ t('value.missing') }}</span>
  </span>
</template>

<style scoped>
.uv {
  display: inline-flex;
  align-items: center;
  gap: var(--yfn-space-2);
  white-space: nowrap;
}

.uv__meter {
  position: relative;
  display: inline-block;
  width: var(--yfn-usage-meter-w);
  height: var(--yfn-usage-meter-h);
  border-radius: var(--yfn-usage-meter-h);
  background: var(--yfn-usage-track);
  overflow: hidden;
}

.uv__fill {
  position: absolute;
  inset: 0 auto 0 0;
  background: var(--yfn-usage-fill);
}

.uv__fill--over {
  background: var(--yfn-usage-over);
}

.uv__over {
  font-size: var(--yfn-fs-xs);
  color: var(--yfn-usage-over);
}

.uv--state {
  height: 18px;
  padding: 0 4px;
  border-radius: var(--yfn-radius-sm);
  font-size: var(--yfn-fs-xs);
}

.uv--absent {
  border: 1px dotted var(--yfn-vs-missing-fg);
  color: var(--yfn-vs-missing-fg);
}

.uv--zero {
  border: 1px dashed var(--yfn-vs-norecord-border);
  color: var(--yfn-text-secondary);
}

.uv--invalid {
  border: 1px solid var(--yfn-danger-600);
  color: var(--yfn-danger-600);
}

.uv--missing {
  color: var(--yfn-vs-missing-fg);
  border-bottom: 1px dotted var(--yfn-vs-missing-fg);
  cursor: help;
}
</style>

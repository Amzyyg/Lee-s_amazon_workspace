<script setup lang="ts">
// Comparison delta. Missing baseline is never shown as zero.
import { computed } from 'vue'
import type { MetricFormat, Polarity } from '../../config/metrics'
import { t } from '../../i18n'
import type { ComparisonValue } from '../../types/common'
import { formatRelative, formatSigned, signOf } from '../../utils/format'

const props = withDefaults(
  defineProps<{
    cmp: ComparisonValue | null | undefined
    format: MetricFormat
    polarity: Polarity
    compact?: boolean
  }>(),
  { compact: false },
)

const kind = computed<'notProvided' | 'noBaseline' | 'fromZero' | 'unavailable' | 'delta'>(() => {
  const c = props.cmp
  if (c === null || c === undefined) return 'notProvided'
  if (c.baselineState === 'missing') return 'noBaseline'
  if (c.absoluteChange === null) return 'unavailable'
  if (c.baselineState === 'zero') return 'fromZero'
  return 'delta'
})

const direction = computed(() => signOf(props.cmp?.absoluteChange ?? null))

const tone = computed(() => {
  const dir = direction.value
  if (dir === null || dir === 0 || props.polarity === 'neutral') return 'neutral'
  const good = props.polarity === 'higherIsBetter' ? dir > 0 : dir < 0
  return good ? 'good' : 'bad'
})

const absText = computed(() => (props.cmp?.absoluteChange ? formatSigned(props.cmp.absoluteChange, props.format) : ''))
const relText = computed(() => (props.cmp?.relativeChange ? formatRelative(props.cmp.relativeChange) : t('delta.relNa')))
</script>

<template>
  <span class="delta" :class="[`delta--${tone}`, { 'delta--compact': compact }]">
    <template v-if="kind === 'delta' || kind === 'fromZero'">
      <span v-if="direction === 1" class="delta__arrow delta__arrow--up" aria-hidden="true" />
      <span v-else-if="direction === -1" class="delta__arrow delta__arrow--down" aria-hidden="true" />
      <span class="yfn-num">{{ absText }}</span>
      <span v-if="kind === 'delta'" class="yfn-num delta__rel">({{ relText }})</span>
      <span v-else class="delta__rel">{{ t('delta.fromZero') }}</span>
    </template>
    <span v-else-if="kind === 'noBaseline'" class="delta__badge">{{ t('delta.noBaseline') }}</span>
    <span v-else-if="kind === 'unavailable'" class="delta__muted">{{ t('delta.unavailable') }}</span>
    <span v-else class="delta__muted">{{ t('delta.notProvided') }}</span>
  </span>
</template>

<style scoped>
.delta {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  font-size: var(--yfn-fs-sm);
  font-weight: var(--yfn-fw-medium);
  white-space: nowrap;
}

.delta--compact {
  font-size: var(--yfn-fs-xs);
}

.delta--good {
  color: var(--yfn-delta-good);
}

.delta--bad {
  color: var(--yfn-delta-bad);
}

.delta--neutral {
  color: var(--yfn-delta-neutral);
}

.delta__arrow {
  width: 0;
  height: 0;
  border-left: 3.5px solid transparent;
  border-right: 3.5px solid transparent;
}

.delta__arrow--up {
  border-bottom: 5px solid currentColor;
}

.delta__arrow--down {
  border-top: 5px solid currentColor;
}

.delta__rel {
  opacity: 0.88;
}

.delta__badge {
  padding: 0 4px;
  border: 1px dashed var(--yfn-border-strong);
  border-radius: var(--yfn-radius-sm);
  color: var(--yfn-text-secondary);
}

.delta__muted {
  color: var(--yfn-text-muted);
}
</style>

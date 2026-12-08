<script setup lang="ts">
// Metric value rendering (DESIGN_APPROVAL 8.2).
// undefined metric = source does not provide it ("Not in source"); null value = missing.
import { computed } from 'vue'
import type { MetricFormat } from '../../config/metrics'
import { t } from '../../i18n'
import type { MetricValue } from '../../types/common'
import { formatDecimal, formatSigned } from '../../utils/format'

const props = withDefaults(defineProps<{ metric: MetricValue | undefined; format: MetricFormat; signed?: boolean }>(), {
  signed: false,
})

const kind = computed<'notProvided' | 'missing' | 'unknown' | 'value'>(() => {
  if (props.metric === undefined) return 'notProvided'
  if (props.metric.state === 'unknown') return 'unknown'
  if (props.metric.state === 'missing' || props.metric.value === null) return 'missing'
  return 'value'
})

const text = computed(() => {
  const value = props.metric?.value
  if (value === null || value === undefined) return ''
  return props.signed ? formatSigned(value, props.format) : formatDecimal(value, props.format)
})
</script>

<template>
  <span v-if="kind === 'value'" class="mv yfn-num">{{ text }}</span>
  <span v-else-if="kind === 'missing'" class="mv mv--missing" :title="t('value.missing')">
    <span aria-hidden="true">&mdash;</span><span class="yfn-sr-only">{{ t('value.missing') }}</span>
  </span>
  <span v-else-if="kind === 'unknown'" class="mv mv--unknown">{{ t('value.unknown') }}</span>
  <span v-else class="mv mv--np" :title="t('value.notProvided')">{{ t('value.notProvidedShort') }}</span>
</template>

<style scoped>
.mv--missing {
  color: var(--yfn-vs-missing-fg);
  border-bottom: 1px dotted var(--yfn-vs-missing-fg);
  cursor: help;
}

.mv--unknown {
  font-style: italic;
  color: var(--yfn-vs-unknown-fg);
}

.mv--np {
  font-size: var(--yfn-fs-xs);
  color: var(--yfn-text-muted);
  white-space: nowrap;
  cursor: help;
}
</style>

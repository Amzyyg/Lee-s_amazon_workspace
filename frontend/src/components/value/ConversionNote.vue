<script setup lang="ts">
// Compact conversion badge stating from the server's conversion block what currency presentation a result really has.
import { computed } from 'vue'
import { t } from '../../i18n'
import { formatTimestamp } from '../../utils/format'
import type { Conversion, DisplayCurrency } from '../../types/currency'

const props = defineProps<{ conversion: Conversion | null; requested: DisplayCurrency }>()

const note = computed<{ tone: 'info' | 'warn'; text: string } | null>(() => {
  if (props.requested === 'original') return null
  const conversion = props.conversion
  const applied = conversion?.applied ?? 'original'
  const reason = conversion?.unavailableReason?.trim() ?? ''
  if (applied !== 'original') {
    if (reason) return { tone: 'warn', text: t('sales.currency.partial', { currency: applied, reason }) }
    const asOf = conversion?.rateAsOf ?? null
    const rate = asOf !== null && /^\d{4}-\d{2}$/.test(asOf) ? asOf : formatTimestamp(asOf)
    const base = t('sales.currency.applied', { currency: applied })
    return { tone: 'info', text: rate ? `${base} (${t('sales.currency.rate', { asOf: rate })})` : base }
  }
  return { tone: 'warn', text: reason ? t('sales.currency.notAppliedReason', { reason }) : t('sales.currency.notApplied') }
})
</script>

<template>
  <span v-if="note" class="cvn" :class="`cvn--${note.tone}`" role="status">{{ note.text }}</span>
</template>

<style scoped>
.cvn {
  display: inline-block;
  max-width: 100%;
  min-width: 0;
  white-space: normal;
  overflow-wrap: anywhere;
  padding: 1px 7px;
  border: 1px solid transparent;
  border-radius: var(--yfn-radius-sm);
  font-size: var(--yfn-fs-xs);
  font-weight: var(--yfn-fw-semibold);
  line-height: 17px;
}

.cvn--info {
  background: var(--yfn-brand-50);
  border-color: var(--yfn-brand-200);
  color: var(--yfn-brand-600);
}

.cvn--warn {
  background: var(--yfn-warning-50);
  border-color: var(--yfn-warning-border);
  color: var(--yfn-warning-600);
}
</style>

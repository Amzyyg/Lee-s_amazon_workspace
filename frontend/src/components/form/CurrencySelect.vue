<script setup lang="ts">
// Shared display-currency control (original / CNY / EUR / GBP / USD).
// Enabled only when the endpoint's capability states conversion is available; otherwise disabled with an explicit reason.
import { computed, useId } from 'vue'
import { t, type MessageKey } from '../../i18n'
import { SALES_DISPLAY_CURRENCIES, type SalesDisplayCurrency } from '../../types/sales'

const props = defineProps<{
  modelValue: SalesDisplayCurrency
  capability: { state: 'available' | 'unavailable'; currencies: string[]; unavailableReason: string | null } | null
  loading?: boolean
  id?: string
  bare?: boolean
}>()
const emit = defineEmits<{ 'update:modelValue': [value: SalesDisplayCurrency] }>()

const uid = useId()
const selectId = computed(() => props.id ?? `${uid}-cur`)
const reasonId = computed(() => `${selectId.value}-reason`)
const ready = computed(() => props.capability?.state === 'available')
const shown = computed<SalesDisplayCurrency>(() => (ready.value ? props.modelValue : 'original'))
const reason = computed(() => {
  if (ready.value || (props.loading && props.capability === null)) return null
  const text = props.capability?.unavailableReason
  return text != null && text.trim() !== '' ? text : t('sales.currency.unavailable')
})
const label = (code: SalesDisplayCurrency): string => t(`sales.currency.${code}` as MessageKey)
function allowed(code: SalesDisplayCurrency): boolean {
  if (code === 'original') return true
  const cap = props.capability
  return cap?.state === 'available' && (cap.currencies.length === 0 || cap.currencies.includes(code))
}
</script>

<template>
  <span class="cursel">
    <label v-if="!bare" class="cursel__l" :for="selectId">{{ t('sales.currency') }}</label>
    <el-select
      :id="selectId"
      class="cursel__sel"
      :model-value="shown"
      :disabled="!ready"
      :aria-describedby="reason ? reasonId : undefined"
      @update:model-value="(v: SalesDisplayCurrency) => emit('update:modelValue', v)"
    >
      <el-option v-for="code in SALES_DISPLAY_CURRENCIES" :key="code" :label="label(code)" :value="code" :disabled="!allowed(code)" />
    </el-select>
    <el-tooltip v-if="reason" :content="reason" placement="bottom">
      <span :id="reasonId" class="cursel__why" tabindex="0" role="note">
        <span aria-hidden="true">!</span>
        <span class="yfn-sr-only">{{ reason }}</span>
      </span>
    </el-tooltip>
  </span>
</template>

<style scoped>
.cursel {
  display: inline-flex;
  align-items: center;
  gap: 5px;
}

.cursel__l {
  font-size: var(--yfn-fs-sm);
  font-weight: var(--yfn-fw-semibold);
  color: var(--yfn-text-secondary);
  white-space: nowrap;
}

.cursel__sel {
  width: 104px;
}

.cursel__why {
  display: inline-grid;
  place-items: center;
  width: 16px;
  height: 16px;
  border-radius: 50%;
  border: 1px solid var(--yfn-warning-border);
  background: var(--yfn-warning-50);
  color: var(--yfn-warning-600);
  font-size: 10px;
  font-weight: var(--yfn-fw-bold);
  cursor: help;
}
</style>

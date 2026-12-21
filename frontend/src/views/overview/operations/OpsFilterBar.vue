<script setup lang="ts">
// Reference filter bar: date presets (custom inclusive range, no span cap, end <= Shanghai today), fixed category and
// shop filters, CNY, reset and refresh. Segment buttons are native buttons (Tab/Enter/Space) with aria-pressed.
import { computed } from 'vue'
import { t, type MessageKey } from '../../../i18n'
import type { OpsCategory, OpsPeriodResponse, OpsShop } from '../../../types/operationsOverview'
import {
  OPS_CATEGORY_OPTIONS,
  OPS_PRESETS,
  OPS_SHOP_OPTIONS,
  opsLocalText,
  type OpsDatePreset,
  type OpsPeriodStatus,
  type OpsResolvedRange,
} from './opsModel'

const props = defineProps<{
  preset: OpsDatePreset
  customStart: string
  customEnd: string
  today: string
  range: OpsResolvedRange | null
  customIssue: MessageKey | null
  category: OpsCategory
  shop: OpsShop
  status: OpsPeriodStatus
  errorText: string | null
  data: OpsPeriodResponse | null
  anyLoading: boolean
}>()

const emit = defineEmits<{
  preset: [value: OpsDatePreset]
  custom: [which: 'start' | 'end', value: string, commit: boolean]
  category: [value: OpsCategory]
  shop: [value: OpsShop]
  reset: []
  refresh: []
  retry: []
}>()

const nonDefault = computed(() => props.preset !== 'thisMonth' || props.category !== 'all' || props.shop !== 'all')
const missingDays = computed(() => props.data?.coverage.missingDates.length ?? 0)
const dayCountText = computed(() => (props.range ? opsLocalText(`${props.range.dayCount}天`, `${props.range.dayCount}d`) : ''))
const partial = computed(() => {
  const data = props.data
  if (data === null || data.dataStatus === 'empty') return false
  return data.dataStatus === 'partial' || data.coverage.missingDates.length > 0 || data.warnings.length > 0
})

function value(event: Event): string {
  return (event.target as HTMLInputElement).value
}
</script>

<template>
  <section class="ops-panel ops-filter" :aria-label="t('opov.filter.label')">
    <div class="ops-filter__side">
      <div class="ops-seg" role="group" :aria-label="t('opov.filter.period')">
        <button v-for="opt in OPS_PRESETS" :key="opt.value" type="button" class="ops-seg__btn" :class="{ 'is-on': preset === opt.value }"
          :aria-pressed="preset === opt.value" :data-preset="opt.value" @click="emit('preset', opt.value)">{{ t(opt.labelKey) }}</button>
      </div>
      <div v-if="preset === 'custom'" class="ops-dates">
        <input type="date" class="ops-date" :class="{ 'is-invalid': customIssue !== null }" :value="customStart" :max="today"
          :aria-label="t('opov.date.start')" :aria-invalid="customIssue !== null" data-custom="start"
          @input="emit('custom', 'start', value($event), false)" @change="emit('custom', 'start', value($event), true)" />
        <span class="ops-dates__sep" aria-hidden="true">~</span>
        <input type="date" class="ops-date" :class="{ 'is-invalid': customIssue !== null }" :value="customEnd" :max="today"
          :aria-label="t('opov.date.end')" :aria-invalid="customIssue !== null" data-custom="end"
          @input="emit('custom', 'end', value($event), false)" @change="emit('custom', 'end', value($event), true)" />
      </div>
      <span v-else-if="range" class="ops-range ops-mono">{{ range.startDate }} ~ {{ range.endDate }} <span class="ops-range__days">{{ dayCountText }}</span></span>

      <span v-if="status === 'invalid'" class="ops-badge ops-badge--danger" role="alert">{{ t(customIssue ?? 'opov.date.invalid', { today }) }}</span>
      <span v-else-if="status === 'loading'" class="ops-badge ops-badge--info">{{ t('opov.state.loading') }}</span>
      <template v-else-if="status === 'error'">
        <span class="ops-badge ops-badge--danger" role="alert">{{ errorText }}</span>
        <button type="button" class="ops-btn" @click="emit('retry')">{{ t('opov.action.retry') }}</button>
      </template>
      <span v-else-if="data?.dataStatus === 'empty'" class="ops-badge">{{ t('opov.state.empty') }}</span>
      <span v-else-if="partial" class="ops-badge ops-badge--warn">
        {{ missingDays > 0 ? t('opov.state.partialDays', { count: missingDays }) : t('opov.state.partial') }}
      </span>
    </div>

    <div class="ops-filter__side">
      <div class="ops-seg" role="group" :aria-label="t('opov.filter.category')">
        <button v-for="opt in OPS_CATEGORY_OPTIONS" :key="opt.value" type="button" class="ops-seg__btn" :class="{ 'is-on': category === opt.value }"
          :aria-pressed="category === opt.value" :data-category="opt.value" @click="emit('category', opt.value)">{{ t(opt.labelKey) }}</button>
      </div>
      <div class="ops-seg" role="group" :aria-label="t('opov.filter.shop')">
        <button v-for="opt in OPS_SHOP_OPTIONS" :key="opt.value" type="button" class="ops-seg__btn" :class="{ 'is-on': shop === opt.value }"
          :aria-pressed="shop === opt.value" :data-shop="opt.value" @click="emit('shop', opt.value)">{{ t(opt.labelKey) }}</button>
      </div>
      <span class="ops-badge">CNY</span>
      <button v-if="nonDefault" type="button" class="ops-btn" @click="emit('reset')">{{ t('opov.action.reset') }}</button>
      <button type="button" class="ops-btn ops-btn--primary" data-action="refresh" :disabled="anyLoading || status === 'invalid'" @click="emit('refresh')">
        {{ anyLoading ? t('opov.state.loading') : t('opov.action.refresh') }}
      </button>
    </div>
  </section>
</template>

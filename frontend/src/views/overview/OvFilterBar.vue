<script setup lang="ts">
// Period scope only. QueryBar owns explicit apply/discard/reset and the validation summary.
import { useId } from 'vue'
import DateRangeField from '../../components/date/DateRangeField.vue'
import CurrencySelect from '../../components/form/CurrencySelect.vue'
import OptionSelect from '../../components/form/OptionSelect.vue'
import QueryBar from '../../components/layout/QueryBar.vue'
import type { QueryIssue } from '../../composables/useQueryState'
import { t } from '../../i18n'
import type { OverviewQuery } from '../../types/overview'
import type { SalesOptions } from '../../types/sales'

defineProps<{
  draft: OverviewQuery
  options: SalesOptions | null
  optionsLoading: boolean
  optionsFailed: boolean
  dirty: boolean
  issues: QueryIssue[]
  loading: boolean
}>()

const emit = defineEmits<{ apply: []; discard: []; reset: []; retryOptions: [] }>()

const uid = useId()
const id = (name: string): string => `${uid}-${name}`
</script>

<template>
  <QueryBar :dirty="dirty" :issues="issues" :loading="loading" @apply="emit('apply')" @discard="emit('discard')" @reset="emit('reset')">
    <template #primary>
      <div class="ov-field" role="group" :aria-labelledby="id('date')">
        <span :id="id('date')" class="ov-field__l">{{ t('filter.dateRange') }}</span>
        <DateRangeField
          v-model:preset="draft.preset"
          v-model:start="draft.startDate"
          v-model:end="draft.endDate"
          v-model:include-today="draft.includeToday"
          compact
          show-today
        />
      </div>
      <div class="ov-field">
        <label class="ov-field__l" :for="id('sites')">{{ t('overview.filter.marketplaces') }}</label>
        <OptionSelect
          :id="id('sites')"
          v-model="draft.siteIds"
          class="ov-field__sel"
          :option-set="options?.sites ?? null"
          :loading="optionsLoading"
          :failed="optionsFailed"
        />
      </div>
      <div class="ov-field">
        <CurrencySelect v-model="draft.displayCurrency" :capability="options?.conversion ?? null" :loading="optionsLoading" />
      </div>
      <el-button v-if="optionsFailed" size="small" @click="emit('retryOptions')">{{ t('overview.ws.retryOptions') }}</el-button>
    </template>
  </QueryBar>
</template>

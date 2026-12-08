<script setup lang="ts">
// Date controls for the campaign detail; the identity band is in the page header.
import { computed, ref } from 'vue'
import { t } from '../../../i18n'
import type { CampaignDetail } from '../../../types/advertising'
import type { CampaignAddress } from '../../../types/adsWorkflow'
import { businessToday } from '../adsDates'
import AdsDateRange from '../components/AdsDateRange.vue'
import BudgetUsageCalendar from '../components/BudgetUsageCalendar.vue'

const props = defineProps<{
  detail: CampaignDetail | null
  draftStart: string
  draftEnd: string
  appliedStart: string
  appliedEnd: string
  today: string | null
  dirty: boolean
  issues: string[]
  address: CampaignAddress
}>()
const emit = defineEmits<{ 'update:range': [value: { start: string; end: string }]; apply: []; discard: [] }>()

const identity = computed(() => props.detail?.identity ?? null)
const usageOpen = ref(false)
</script>

<template>
  <section class="cb" :aria-label="t('ads.detail.context')">
    <form class="cb__dates" :aria-label="t('filter.dateRange')" @submit.prevent="emit('apply')">
      <span class="cb__l" aria-hidden="true">{{ t('filter.dateRange') }}</span>
      <AdsDateRange :start="draftStart" :end="draftEnd" :today="businessToday(today)" @update:range="emit('update:range', $event)" />
      <el-button type="primary" size="small" native-type="submit" :disabled="!dirty || issues.length > 0">{{ t('ads.detail.applyDates') }}</el-button>
      <el-button v-if="dirty" size="small" @click="emit('discard')">{{ t('query.discard') }}</el-button>
      <span v-if="dirty" class="cb__dirty" role="status">{{ t('query.unapplied') }}</span>
      <el-tooltip :content="t('ads.detail.datesHint')" placement="bottom"><span class="cb__help" tabindex="0" :aria-label="t('ads.detail.datesHint')">?</span></el-tooltip>
    </form>
    <div v-if="identity" class="cb__tools">
      <el-popover trigger="click" placement="bottom-end" :width="340" @show="usageOpen = true">
        <template #reference><el-button size="small" native-type="button">{{ t('ads.usage.title') }}</el-button></template>
        <BudgetUsageCalendar v-if="usageOpen" :address="address" period="current" />
      </el-popover>
    </div>
  </section>
</template>

<style scoped>
.cb {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 6px 12px;
  min-width: 0;
}

.cb__dates {
  display: inline-flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--yfn-space-1) var(--yfn-space-2);
  min-width: 0;
  max-width: 100%;
}

.cb__l {
  font-size: var(--yfn-fs-xs);
  font-weight: var(--yfn-fw-semibold);
  color: var(--yfn-text-secondary);
  white-space: nowrap;
}

.cb__dirty {
  padding: 0 6px;
  border: 1px solid var(--yfn-warning-border);
  border-radius: var(--yfn-radius-sm);
  background: var(--yfn-warning-50);
  font-size: var(--yfn-fs-xs);
  font-weight: var(--yfn-fw-semibold);
  line-height: 18px;
  color: var(--yfn-warning-600);
  white-space: nowrap;
}

.cb__tools {
  display: inline-flex;
  align-items: center;
  gap: var(--yfn-space-2);
  margin-left: auto;
  padding-left: 12px;
  border-left: 1px solid var(--yfn-border-subtle);
}

.cb__help {
  display: inline-grid;
  place-items: center;
  width: 16px;
  height: 16px;
  border: 1px solid var(--yfn-border-strong);
  border-radius: 50%;
  color: var(--yfn-text-muted);
  font-size: 10px;
  font-weight: var(--yfn-fw-bold);
  cursor: help;
}

.cb__help:focus-visible {
  outline: none;
  box-shadow: var(--yfn-focus-ring);
}
</style>

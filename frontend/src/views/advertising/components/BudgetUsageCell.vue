<script setup lang="ts">
// Small budget-utilization ring on the same line as the spend amount (native SVG, no chart dependency). The row summary is
// server-computed over PAIRED days only. No standing percentage text: hover or keyboard focus shows the actual unclamped
// percentage / state in a teleported Element Plus tooltip; a click opens the daily calendar (loaded on demand). No summary = nothing is drawn (never an
// invented ratio). Unknown/no-data = dashed empty ring, zero budget = neutral solid ring, >100% = full ring in the over tone.
import { computed, ref } from 'vue'
import { t } from '../../../i18n'
import type { UsageSummary } from '../../../types/advertising'
import type { CampaignAddress } from '../../../types/adsWorkflow'
import { usageArcFraction, usageLabel, usageTone } from '../adsFormat'
import BudgetUsageCalendar from './BudgetUsageCalendar.vue'

const props = withDefaults(
  defineProps<{ usage: UsageSummary | null | undefined; address: CampaignAddress; period?: 'current' | 'previous'; mini?: boolean }>(),
  { period: 'current', mini: false },
)

const RADIUS = 6.5
const CIRCUMFERENCE = 2 * Math.PI * RADIUS

const opened = ref(false)
const ringRef = ref<HTMLButtonElement>()
const tone = computed(() => (props.usage ? usageTone(props.usage.state, props.usage.ratio) : 'none'))
const label = computed(() =>
  props.usage ? usageLabel(props.usage.state, props.usage.ratio, props.usage.sumCost.value !== null || props.usage.sumBudget.value !== null) : '',
)
const fraction = computed(() => usageArcFraction(tone.value, props.usage?.ratio ?? null))
const dash = computed(() => `${(fraction.value * CIRCUMFERENCE).toFixed(2)} ${CIRCUMFERENCE.toFixed(2)}`)
const tip = computed(() => `${props.period === 'previous' ? t('ads.usage.previousTip') : t('ads.usage.currentTip')}: ${label.value}`)
</script>

<template>
  <template v-if="usage">
    <el-popover trigger="click" placement="bottom-end" :width="340" @show="opened = true">
      <template #reference>
        <button
          ref="ringRef"
          type="button"
          class="ads-usage ads-usage--ring"
          :class="[`ads-usage--${tone}`, { 'ads-usage--mini': mini, 'ads-usage--previous': period === 'previous' }]"
          :aria-label="`${t('ads.usage.open')}: ${tip}`"
        >
          <svg class="ads-usage__ring" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
            <circle class="ads-usage__track-ring" cx="8" cy="8" :r="RADIUS" />
            <circle
              v-if="fraction > 0"
              class="ads-usage__arc"
              cx="8"
              cy="8"
              :r="RADIUS"
              :stroke-dasharray="dash"
              transform="rotate(-90 8 8)"
            />
          </svg>
        </button>
      </template>
      <BudgetUsageCalendar v-if="opened" :address="address" :period="period" />
    </el-popover>
    <!-- Teleported Element Plus tooltip bound to the same button (virtual trigger): shown on hover AND keyboard focus,
         never clipped by the scrolling table / pinned columns; it is display only (no request). -->
    <el-tooltip :content="tip" placement="top" :trigger="['hover', 'focus']" :show-after="120" virtual-triggering :virtual-ref="ringRef" />
  </template>
</template>

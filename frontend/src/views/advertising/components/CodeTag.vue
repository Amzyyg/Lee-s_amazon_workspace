<script setup lang="ts">
// Campaign state (enabled / paused / archived) and serving status as a toned label. Unknown raw values are shown verbatim.
import { computed } from 'vue'
import { t, type MessageKey } from '../../../i18n'

const props = defineProps<{ kind: 'state' | 'serving'; value: string | null | undefined }>()

type Tone = 'ok' | 'warn' | 'err' | 'idle'
const STATE: Record<string, { key: MessageKey; tone: Tone }> = {
  '0': { key: 'status.enabled', tone: 'ok' },
  enabled: { key: 'status.enabled', tone: 'ok' },
  '1': { key: 'status.paused', tone: 'warn' },
  paused: { key: 'status.paused', tone: 'warn' },
  '2': { key: 'status.archived', tone: 'idle' },
  archived: { key: 'status.archived', tone: 'idle' },
}
const SERVING: Record<string, { key: MessageKey; tone: Tone }> = {
  CAMPAIGN_STATUS_ENABLED: { key: 'ads.serving.delivering', tone: 'ok' },
  serving: { key: 'ads.serving.delivering', tone: 'ok' },
  CAMPAIGN_PAUSED: { key: 'ads.serving.paused', tone: 'idle' },
  CAMPAIGN_ARCHIVED: { key: 'ads.serving.archived', tone: 'idle' },
  ADVERTISER_PAYMENT_FAILURE: { key: 'ads.serving.payment', tone: 'err' },
  paymentFailure: { key: 'ads.serving.payment', tone: 'err' },
  CAMPAIGN_OUT_OF_BUDGET: { key: 'ads.serving.campaignBudget', tone: 'warn' },
  budgetExhausted: { key: 'ads.serving.campaignBudget', tone: 'warn' },
  ACCOUNT_OUT_OF_BUDGET: { key: 'ads.serving.accountBudget', tone: 'warn' },
}

const known = computed(() => {
  const value = props.value
  if (value === null || value === undefined || value === '') return null
  return (props.kind === 'state' ? STATE : SERVING)[value] ?? null
})
</script>

<template>
  <span v-if="value === null || value === undefined || value === ''" class="ads-dash" :title="t('value.missing')">&mdash;</span>
  <span v-else-if="known" class="ads-tone" :class="`ads-tone--${known.tone}`" :title="value">{{ t(known.key) }}</span>
  <span v-else class="ads-tone" :title="t('ads.code.raw')">{{ value }}</span>
</template>

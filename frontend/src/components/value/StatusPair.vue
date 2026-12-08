<script setup lang="ts">
// State code and delivery status are separate (AC-ADV-11); provenance is shown (AC-ADV-31).
// Unknown/raw source values are displayed verbatim, never invented.
import { computed } from 'vue'
import { t } from '../../i18n'
import type { StateProvenance } from '../../types/advertising'
import { formatTimestamp } from '../../utils/format'
import type { BadgeTone } from './badge'
import TagBadge from './TagBadge.vue'

const props = withDefaults(defineProps<{ state: StateProvenance; showDelivery?: boolean }>(), { showDelivery: true })

const stateBadge = computed<{ label: string; tone: BadgeTone }>(() => {
  const code = props.state.stateCode
  switch (code) {
    case 'enabled':
      return { label: t('status.enabled'), tone: 'success' }
    case 'paused':
      return { label: t('status.paused'), tone: 'warning' }
    case 'archived':
      return { label: t('status.archived'), tone: 'neutral' }
    case null:
      return { label: t('status.unknown'), tone: 'neutral' }
    default:
      return { label: code, tone: 'neutral' }
  }
})

const deliveryBadge = computed<{ label: string; tone: BadgeTone }>(() => {
  const code = props.state.deliveryStatus
  switch (code) {
    case 'serving':
      return { label: t('delivery.serving'), tone: 'success' }
    case 'budgetExhausted':
      return { label: t('delivery.budgetExhausted'), tone: 'warning' }
    case 'paymentFailure':
      return { label: t('delivery.paymentFailure'), tone: 'danger' }
    case null:
      return { label: t('delivery.unknown'), tone: 'neutral' }
    default:
      return { label: code, tone: 'neutral' }
  }
})

const provenance = computed(() =>
  t('status.provenance', {
    time: formatTimestamp(props.state.observedAt) ?? t('status.timeUnknown'),
    source: props.state.source ?? t('status.sourceUnknown'),
  }),
)

const parentTitle = computed(() =>
  t('status.parentOverrideTitle', {
    state: props.state.parentStateCode ?? t('status.unknown'),
    time: formatTimestamp(props.state.parentObservedAt) ?? t('status.timeUnknown'),
  }),
)
</script>

<template>
  <span class="status" :title="provenance">
    <TagBadge :label="stateBadge.label" :tone="stateBadge.tone" />
    <TagBadge v-if="showDelivery" :label="deliveryBadge.label" :tone="deliveryBadge.tone" />
    <TagBadge v-if="state.overriddenByParent" :label="t('status.parentOverride')" tone="warning" :title="parentTitle" />
    <span class="yfn-sr-only">{{ provenance }}</span>
  </span>
</template>

<style scoped>
.status {
  display: inline-flex;
  flex-wrap: wrap;
  gap: 4px;
}
</style>

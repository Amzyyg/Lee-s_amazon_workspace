<script setup lang="ts">
// Data-quality notice: a compact, always visible line (state, localized counts and reasons). The long explanation and the
// backend's own (English) notes sit in a collapsed disclosure. An incomplete or unavailable evaluation is never hidden and
// a "complete" answer that still reports unassessable items is shown as partial (see evaluationState).
import { computed } from 'vue'
import TagBadge from '../../components/value/TagBadge.vue'
import { t } from '../../i18n'
import type { AnomalyResponse } from '../../types/anomalies'
import { formatCount } from '../../utils/format'
import { evaluationState, reasonLabel } from './anomalyFormat'
import './anomalies.css'

const props = defineProps<{ response: AnomalyResponse }>()
const state = computed(() => evaluationState(props.response))
const hasDetails = computed(() => state.value !== 'complete' || props.response.warnings.length > 0)

function count(value: number): string {
  return formatCount(value) ?? String(value)
}
</script>

<template>
  <div class="an-quality" :class="{ 'an-quality--partial': state === 'partial', 'an-quality--unavailable': state === 'unavailable' }" role="status">
    <strong v-if="state !== 'complete'" class="an-quality__title">{{ state === 'partial' ? t('anomalies.quality.partialTitle') : t('anomalies.quality.unavailableTitle') }}</strong>
    <span class="an-ctx__k">{{ t('anomalies.quality.counts', { assessed: count(response.quality.assessedCount), unassessable: count(response.quality.unassessableCount) }) }}</span>
    <span v-if="state === 'complete' && response.quality.assessedCount > 0">{{ t('anomalies.quality.ok') }}</span>
    <ul v-if="response.quality.reasons.length > 0" class="an-quality__list" :aria-label="t('anomalies.quality.reasons')">
      <li class="an-quality__label">{{ t('anomalies.quality.reasons') }}:</li>
      <li v-for="code in response.quality.reasons" :key="code"><TagBadge :label="reasonLabel(code)" tone="warning" :title="code" /></li>
    </ul>
    <details v-if="hasDetails" class="an-more">
      <summary>{{ t('anomalies.quality.more') }}</summary>
      <p v-if="state !== 'complete'" class="an-quality__detail">{{ state === 'partial' ? t('anomalies.quality.partialDetail') : t('anomalies.quality.unavailableDetail') }}</p>
      <template v-if="response.warnings.length > 0">
        <span class="an-quality__label">{{ t('anomalies.quality.warnings') }}</span>
        <ul class="an-notes">
          <li v-for="(warning, index) in response.warnings" :key="index">{{ warning }}</li>
        </ul>
      </template>
    </details>
  </div>
</template>

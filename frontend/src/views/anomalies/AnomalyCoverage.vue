<script setup lang="ts">
// Evidence state of one row: complete / partial / unavailable, the missing dates and the reason codes. A non-complete state
// is never hidden: it explains why a figure is a dash. Unknown reason codes stay visible as the raw code.
import TagBadge from '../../components/value/TagBadge.vue'
import { t } from '../../i18n'
import type { AnomalyCoverage } from '../../types/anomalies'
import { coverageLabel, coverageTone, missingDatesText, reasonLabel } from './anomalyFormat'
import './anomalies.css'

defineProps<{ coverage: AnomalyCoverage }>()
</script>

<template>
  <div class="an-cov">
    <TagBadge :label="coverageLabel(coverage.state)" :tone="coverageTone(coverage.state)" />
    <span v-if="coverage.missingDates.length > 0" :title="coverage.missingDates.join(', ')">
      {{ t('anomalies.coverage.missingDates', { dates: missingDatesText(coverage.missingDates) }) }}
    </span>
    <span v-if="coverage.reasonCodes.length > 0" class="an-cov__reasons">
      <TagBadge v-for="code in coverage.reasonCodes" :key="code" :label="reasonLabel(code)" tone="neutral" :title="code" />
    </span>
  </div>
</template>

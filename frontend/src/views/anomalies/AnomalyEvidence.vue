<script setup lang="ts">
// Evidence cell of one row. The proof of each TRIGGERED rule comes first (backend ruleCoverage; for an older backend only a
// strictly explicit noSales4d compatibility proof, otherwise the row's own coverage, honestly). Whether the broader stock
// days could be computed is a separate short hint. The row's full evidence (older missing dates, reasons) is a collapsed
// disclosure (its body is built when it is opened) so it cannot read as a contradiction of an alert that is already proven.
import { computed, ref } from 'vue'
import TagBadge from '../../components/value/TagBadge.vue'
import { t } from '../../i18n'
import type { AnomalyRow } from '../../types/anomalies'
import AnomalyCoverage from './AnomalyCoverage.vue'
import { coverageLabel, coverageTone, evidenceView, missingDatesText, proofGroups, reasonLabel, ruleLabel } from './anomalyFormat'
import './anomalies.css'

const props = defineProps<{ row: AnomalyRow; endDate: string; turnover?: boolean }>()
const view = computed(() => evidenceView(props.row, props.endDate, props.turnover === true))
const groups = computed(() => proofGroups(view.value.proofs))

// The full-evidence body is built only while the native disclosure is open (toggle event: mouse, Enter or Space on the
// summary). The triggered-rule proof and the row-only (critical) coverage above are always rendered.
const moreOpen = ref(false)
function onToggle(event: Event): void {
  moreOpen.value = (event.target as HTMLDetailsElement).open === true
}
</script>

<template>
  <div class="an-ev">
    <template v-if="view.rowOnly">
      <span class="an-ev__label">{{ t('anomalies.ws.rowCoverage') }}</span>
      <AnomalyCoverage :coverage="row.coverage" />
    </template>
    <template v-else>
      <div v-for="group in groups" :key="group.ruleCodes.join('|')" class="an-ev__proof">
        <span class="an-ev__label">{{ t(group.proof.source === 'row' ? 'anomalies.ws.rowCoverage' : group.proof.source === 'derived' ? 'anomalies.ws.observedProof' : 'anomalies.ws.ruleProof') }}</span>
        <span v-if="groups.length > 1" class="an-ev__rule">{{ group.ruleCodes.map(ruleLabel).join(', ') }}</span>
        <TagBadge
          :label="coverageLabel(group.proof.state)"
          :tone="coverageTone(group.proof.state)"
          :title="group.proof.source === 'row' ? t('anomalies.ws.rowCoverage') : group.proof.source === 'derived' ? t('anomalies.evidence.derivedTitle') : t('anomalies.evidence.proofTitle', { rule: group.ruleCodes.map(ruleLabel).join(', ') })"
        />
        <span v-if="group.proof.missingDates.length > 0" class="an-ev__miss" :title="group.proof.missingDates.join(', ')">
          {{ t('anomalies.coverage.missingDates', { dates: missingDatesText(group.proof.missingDates) }) }}
        </span>
        <span v-if="group.proof.reasonCodes.length > 0" class="an-cov__reasons">
          <TagBadge v-for="code in group.proof.reasonCodes" :key="code" :label="reasonLabel(code)" tone="neutral" :title="code" />
        </span>
      </div>
    </template>
    <span v-if="view.stockDaysUnavailable" class="an-ev__hint" :title="t('anomalies.evidence.stockDaysTitle')">{{ t('anomalies.evidence.stockDays') }}</span>
    <details v-if="view.fullEvidence" class="an-ev__more" @toggle="onToggle">
      <summary>{{ t('anomalies.ws.rowCoverage') }} · {{ coverageLabel(row.coverage.state) }}</summary>
      <AnomalyCoverage v-if="moreOpen" :coverage="row.coverage" />
    </details>
  </div>
</template>

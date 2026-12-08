<script setup lang="ts">
// What-if drawer (DESIGN_APPROVAL 4.3). Read-only: no control mutates bids, budgets, keywords or ads.
// Order: request summary -> excluded items -> Run (gated) -> result.
import { computed, onMounted, watch } from 'vue'
import { runSimulation } from '../../../api/advertising'
import type { CapabilityKey } from '../../../api/endpoints'
import InspectorDrawer from '../../../components/inspector/InspectorDrawer.vue'
import CapabilityGate from '../../../components/state/CapabilityGate.vue'
import DataState from '../../../components/state/DataState.vue'
import TagBadge from '../../../components/value/TagBadge.vue'
import SimulationResultView from '../../../components/whatif/SimulationResultView.vue'
import WhatIfFrame from '../../../components/whatif/WhatIfFrame.vue'
import { useRequest } from '../../../composables/useRequest'
import { t, type MessageKey } from '../../../i18n'
import { useCapabilityStore, type GateState } from '../../../stores/capabilities'
import { useTermSelectionStore, assessSelection, buildSimulationRequest, normalizeId, simulationInputKey } from '../../../stores/termSelection'
import type { SelectionItem, SimulationType, TermExclusionReason } from '../../../types/advertising'

const props = defineProps<{
  open: boolean
  simulationType: SimulationType
  items: SelectionItem[]
  query: string | null
  scope: { startDate: string; endDate: string; shopIds: string[]; siteIds: string[] }
  marketId: string | null
  campaignId: string | null
}>()

const emit = defineEmits<{ 'update:open': [value: boolean] }>()

const capabilities = useCapabilityStore()
const selection = useTermSelectionStore()
const request = useRequest(runSimulation)

onMounted(() => capabilities.ensureLoaded())

const typeLabel = computed(() => t(`simType.${props.simulationType}` as MessageKey))
// Search-term removal is identified by (market, campaign, ad group, normalized query): Addendum A.
const searchTermRemoval = computed(
  () => props.simulationType === 'singleSearchTermRemoval' || props.simulationType === 'batchSearchTermRemoval',
)
// One applied market: the drawer's proof, else the market of the applied term scope. Normalized once.
const appliedMarket = computed(() => normalizeId(props.marketId) ?? normalizeId(selection.marketId))

// Every selected row is assessed against that one market: included or excluded with a reason, never dropped.
const assessment = computed(() => assessSelection(appliedMarket.value, props.items, props.simulationType))
const eligible = computed(() => assessment.value.eligible)
const excluded = computed(() => assessment.value.excluded)
// The request market is the assessed one, so the payload and the included rows always agree.
const requestedMarket = computed(() => assessment.value.marketId)

const EXCLUSION_KEYS: Record<TermExclusionReason, MessageKey> = {
  missingCampaign: 'whatIf.excluded.missingCampaign',
  missingAdGroup: 'whatIf.excluded.missingAdGroup',
  emptyQuery: 'whatIf.excluded.emptyQuery',
  unknownFamily: 'whatIf.excluded.unknownFamily',
  missingTargetId: 'whatIf.excludedNoTarget',
  missingMarket: 'whatIf.excluded.missingMarket',
  marketConflict: 'whatIf.excluded.marketConflict',
}

function exclusionText(reason: TermExclusionReason | null): string {
  return reason === null ? t('whatIf.excluded.other') : t(EXCLUSION_KEYS[reason])
}

const gate = computed<GateState>(() => {
  const base = capabilities.gate(`ads.sim.${props.simulationType}` as CapabilityKey)
  if (base.disabled) return base
  if (props.simulationType === 'queryCompare') {
    return props.query ? base : { disabled: true, reason: t('whatIf.needQuery') }
  }
  if (assessment.value.ambiguous) {
    return { disabled: true, reason: t('whatIf.marketAmbiguous') }
  }
  if (requestedMarket.value === null) {
    return { disabled: true, reason: t('whatIf.needMarket') }
  }
  if (eligible.value.length === 0) {
    return { disabled: true, reason: t('whatIf.noEligible') }
  }
  return base
})

// Any change that would change the request (market, campaign, per-row identity, scope) resets a held estimate,
// even when the selected itemKeys stay the same.
const inputKey = computed(() =>
  simulationInputKey({
    simulationType: props.simulationType,
    query: props.query,
    scope: props.scope,
    campaignId: props.campaignId,
    appliedMarket: appliedMarket.value,
    assessment: assessment.value,
  }),
)
watch(inputKey, () => request.reset())

// Closing the drawer abandons an estimate that is still running; its response is then ignored (AC-XC-05).
watch(
  () => props.open,
  (isOpen) => {
    if (!isOpen) request.abort()
  },
)

function run(): void {
  if (gate.value.disabled) return
  void request.run(
    buildSimulationRequest({
      simulationType: props.simulationType,
      query: props.query,
      scope: props.scope,
      campaignId: props.campaignId,
      assessment: assessment.value,
    }),
  )
}

function onChange(value: boolean): void {
  emit('update:open', value)
}
</script>

<template>
  <InspectorDrawer :model-value="open" :title="t('whatIf.drawerTitle')" wide @update:model-value="onChange">
    <WhatIfFrame :title="typeLabel">
      <section class="simd__summary">
        <h3 class="yfn-section-title">{{ t('whatIf.request') }}</h3>
        <p v-if="simulationType === 'queryCompare'">{{ t('whatIf.queryLabel', { query: query ?? '' }) }}</p>
        <p v-else class="yfn-num">
          {{ t(searchTermRemoval ? 'whatIf.itemCountsTerms' : 'whatIf.itemCounts', { total: items.length, eligible: eligible.length }) }}
        </p>
        <p class="yfn-secondary">{{ t('whatIf.scopeLine', { start: scope.startDate, end: scope.endDate }) }}</p>
      </section>

      <section v-if="excluded.length > 0" class="simd__excluded">
        <h3 class="yfn-section-title">{{ t('whatIf.excludedBefore') }}</h3>
        <ul>
          <li v-for="entry in excluded" :key="entry.item.itemKey">
            <span>{{ entry.item.text }}</span>
            <TagBadge v-if="entry.reasonCode === 'missingTargetId'" :label="t('terms.noTargetId')" tone="warning" />
            <span class="yfn-muted">{{ exclusionText(entry.reasonCode) }}</span>
          </li>
        </ul>
      </section>

      <CapabilityGate :gate="gate">
        <template #default="{ disabled, describedBy }">
          <el-button
            class="simd__run"
            :disabled="disabled"
            :loading="request.phase.value === 'loading'"
            :aria-describedby="describedBy"
            @click="run"
          >
            {{ t('whatIf.run') }}
          </el-button>
        </template>
      </CapabilityGate>

      <DataState
        v-if="request.phase.value !== 'idle'"
        :phase="request.phase.value"
        :error="request.error.value"
        :has-data="request.data.value !== null"
        :is-empty="request.data.value?.item === null"
        :meta="request.data.value"
        :empty-title="t('whatIf.noResult')"
        @retry="request.retry"
      >
        <SimulationResultView v-if="request.data.value?.item" :result="request.data.value.item" />
      </DataState>
    </WhatIfFrame>
  </InspectorDrawer>
</template>

<style scoped>
.simd__summary p,
.simd__excluded ul {
  margin: var(--yfn-space-1) 0 0;
}

.simd__excluded ul {
  padding-left: var(--yfn-space-4);
}

.simd__run {
  --el-button-bg-color: var(--yfn-whatif-600);
  --el-button-border-color: var(--yfn-whatif-600);
  --el-button-text-color: var(--yfn-text-inverse);
  --el-button-hover-bg-color: var(--yfn-whatif-600);
  --el-button-hover-border-color: var(--yfn-whatif-600);
  --el-button-hover-text-color: var(--yfn-text-inverse);
}

.simd__excluded li {
  display: flex;
  flex-wrap: wrap;
  gap: var(--yfn-space-2);
  align-items: center;
}
</style>

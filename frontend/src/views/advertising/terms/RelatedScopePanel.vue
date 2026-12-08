<script setup lang="ts">
// v1.2 Related campaign scope (DESIGN_APPROVAL_V1_2 4.1). Block 3 (scope), directly below AppliedScope and
// ProvenanceBar, following the SourceCoveragePanel precedent. Rendered from the server `relatedScope` only.
// Resolved: one summary line (button) that expands to the ASIN choices and the included-campaign table.
// Not resolved: one non-expandable line that says why; it never reads as "0 related campaigns".
import { computed, ref, useId } from 'vue'
import IdText from '../../../components/value/IdText.vue'
import StatusPair from '../../../components/value/StatusPair.vue'
import TagBadge from '../../../components/value/TagBadge.vue'
import { useBreakpoint } from '../../../composables/useBreakpoint'
import { t } from '../../../i18n'
import type { RelatedCampaign, RelatedScope } from '../../../types/adsParity'

const props = withDefaults(defineProps<{ scope: RelatedScope | null; loading?: boolean }>(), { loading: false })

const bp = useBreakpoint()
const open = ref(false)
const bodyId = `rsp-body-${useId()}`

const resolved = computed(() => props.scope?.state === 'resolved')
const tone = computed(() => {
  const state = props.scope?.state
  if (state === 'selectionRequired' || state === 'noAsin') return 'warn'
  if (state === 'unavailable') return 'off'
  return 'plain'
})

const summary = computed<string>(() => {
  const s = props.scope
  if (s === null) return props.loading ? t('related.loading') : t('related.notReported')
  switch (s.state) {
    case 'resolved':
      return t('related.resolved', { asin: s.selectedAsin ?? '?', count: s.includedCampaigns.length })
    case 'selectionRequired':
      return t('related.selectionRequired')
    case 'noAsin':
      return t('related.noAsin')
    case 'unavailable':
      return s.unavailableReason ?? t('related.unavailable')
    default:
      return ''
  }
})

function otherAsinsLabel(row: RelatedCampaign): string {
  if (row.alsoAdvertisesOtherAsins === null) return t('value.unknown')
  if (!row.alsoAdvertisesOtherAsins) return t('common.no')
  return row.otherAsinCount === null ? t('related.otherAsinsYesNoCount') : t('related.otherAsinsYes', { count: row.otherAsinCount })
}

function otherAsinsTone(row: RelatedCampaign): 'warning' | 'neutral' | 'info' {
  if (row.alsoAdvertisesOtherAsins === null) return 'warning'
  return row.alsoAdvertisesOtherAsins ? 'info' : 'neutral'
}
</script>

<template>
  <section v-if="scope === null || scope.state !== 'notApplicable'" class="rsp yfn-panel" :class="`rsp--${tone}`" :aria-label="t('related.title')">
    <button v-if="resolved" type="button" class="rsp__head" :aria-expanded="open" :aria-controls="bodyId" @click="open = !open">
      <span class="rsp__title">{{ t('related.title') }}</span>
      <span>{{ summary }}</span>
      <TagBadge
        v-if="scope?.resolution"
        :label="scope.resolution === 'auto' ? t('related.resolutionAuto') : t('related.resolutionExplicit')"
        tone="brand"
      />
      <span v-if="scope?.mixedAsinCoverage?.withOtherAsinsCount" class="rsp__mixed">
        {{ t('related.mixed', { count: scope.mixedAsinCoverage.withOtherAsinsCount }) }}
      </span>
      <span v-if="scope?.mixedAsinCoverage?.unknownCount" class="rsp__unknown">
        {{ t('related.mixedUnknown', { count: scope.mixedAsinCoverage.unknownCount }) }}
      </span>
    </button>
    <p v-else class="rsp__head rsp__head--static" role="status">
      <span class="rsp__title">{{ t('related.title') }}</span>
      <span>{{ summary }}</span>
    </p>

    <div v-if="resolved && open && scope" :id="bodyId" class="rsp__body">
      <p v-if="scope.currentCampaignAdvertisesOtherAsins !== false" class="rsp__line">
        {{ t('related.currentMixed') }}:
        {{ scope.currentCampaignAdvertisesOtherAsins === null ? t('value.unknown') : t('common.yes') }}
      </p>
      <div class="rsp__choices">
        <span class="yfn-secondary">{{ t('related.choices') }}</span>
        <TagBadge
          v-for="asin in scope.choices"
          :key="asin"
          :label="asin"
          :tone="asin === scope.selectedAsin ? 'brand' : 'neutral'"
        />
      </div>
      <p v-if="scope.includedCampaigns.length === 0" class="yfn-muted rsp__line">{{ t('related.none') }}</p>
      <el-table
        v-else
        :data="scope.includedCampaigns"
        :row-key="(row: RelatedCampaign) => `${row.marketId}:${row.campaignId}`"
        size="small"
        border
        :max-height="280"
      >
        <el-table-column :label="t('related.campaign')" min-width="240" :fixed="bp.atLeast('md') ? 'left' : false">
          <template #default="{ row }">
            <span class="yfn-cell-stack">
              <span>{{ row.name }}</span>
              <span class="rsp__ids">
                <IdText :value="row.marketId" :label="t('campaign.marketId')" :max="14" icon-copy />
                <IdText :value="row.campaignId" :label="t('campaign.campaignId')" :max="18" icon-copy />
              </span>
            </span>
          </template>
        </el-table-column>
        <el-table-column :label="t('related.stateDelivery')" min-width="200">
          <template #default="{ row }"><StatusPair :state="row.status" /></template>
        </el-table-column>
        <el-table-column :label="t('related.otherAsins')" width="170">
          <template #default="{ row }"><TagBadge :label="otherAsinsLabel(row)" :tone="otherAsinsTone(row)" /></template>
        </el-table-column>
      </el-table>
    </div>
  </section>
</template>

<style scoped>
.rsp {
  padding: var(--yfn-space-2) var(--yfn-space-3);
}

.rsp--warn {
  border-color: var(--yfn-warning-600);
  background: var(--yfn-warning-50);
}

.rsp--off {
  border-style: dashed;
  background: var(--yfn-surface-sunken);
}

.rsp__head {
  display: flex;
  flex-wrap: wrap;
  gap: var(--yfn-space-3);
  align-items: center;
  width: 100%;
  margin: 0;
  padding: 0;
  border: 0;
  background: transparent;
  font: inherit;
  text-align: left;
}

button.rsp__head {
  cursor: pointer;
}

.rsp__title {
  font-weight: var(--yfn-fw-semibold);
}

.rsp__mixed {
  color: var(--yfn-info-600);
}

.rsp__unknown {
  color: var(--yfn-warning-600);
}

.rsp__body {
  display: flex;
  flex-direction: column;
  gap: var(--yfn-space-2);
  margin-top: var(--yfn-space-2);
}

.rsp__line {
  margin: 0;
}

.rsp__choices {
  display: flex;
  flex-wrap: wrap;
  gap: var(--yfn-space-1);
  align-items: center;
}

.rsp__ids {
  display: flex;
  flex-wrap: wrap;
  gap: var(--yfn-space-2);
}

</style>

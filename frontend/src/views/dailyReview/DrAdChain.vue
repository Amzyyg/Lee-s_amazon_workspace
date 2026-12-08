<script setup lang="ts">
// The shared advertising chain of one ASIN. ONE explicit "Load advertising chain" click loads, level by level and without
// further clicks:
//   campaign budgets (G1/G2)  →  targets of the SELECTED campaign (G3/G4, C0–C3, C5: shares, daily series, placements)
//   →  search terms of the SELECTED target (C4/C4a + JEV for this campaign only).
// With no selection the first returned valid row is selected (and shown selected); no other campaign or target is requested.
// Choosing another campaign row loads its targets and the first valid target's terms; choosing another target loads its
// exact terms. Every next level is built from a returned drill with this module's exact source account; a row without a
// stable id is not drillable. Shares inside one campaign describe allocation, never proven budget "stealing"; unallocated
// campaign spend stays an explicit row; placement opportunities and external causes stay candidates. Reads stored data only;
// the paid JEV judgement below stays a separate explicit action.
import { computed } from 'vue'
import { adQueryKey, drillQuery } from '../../api/dailyReview'
import { t } from '../../i18n'
import type { DrTable, DrTableRow } from '../../types/dailyReview'
import BdErrorState from '../diagnostics/BdErrorState.vue'
import type { DrDetail } from './useDailyReviewDetail'
import DrEvidenceTable from './DrEvidenceTable.vue'
import DrSearchTermPanel from './DrSearchTermPanel.vue'
import DrJevTermsPanel from './DrJevTermsPanel.vue'
import { isRemainderRow, tableAnchor } from './drFormat'

const props = defineProps<{ detail: DrDetail; headingId: string }>()

const scope = computed(() => props.detail.scope.value)
const campaignBundle = computed(() => props.detail.bundles.value.find((bundle) => bundle.level === 'campaign') ?? null)
const targetBundle = computed(() => props.detail.bundleOf('target', props.detail.targetQuery.value))
const termBundle = computed(() => props.detail.bundleOf('searchTerm', props.detail.termQuery.value))

const tableOf = (tables: readonly DrTable[] | undefined, id: string): DrTable | null => tables?.find((table) => table.id === id) ?? null
const budget = computed(() => tableOf(campaignBundle.value?.response.tables, 'budget'))
const campaignOthers = computed(() => (campaignBundle.value?.response.tables ?? []).filter((table) => table.id !== 'budget'))
const targets = computed(() => tableOf(targetBundle.value?.response.tables, 'targets'))
const targetDaily = computed(() => tableOf(targetBundle.value?.response.tables, 'target-daily'))
const placements = computed(() => tableOf(targetBundle.value?.response.tables, 'placements'))
const targetOthers = computed(() => (targetBundle.value?.response.tables ?? []).filter((table) => !['targets', 'target-daily', 'placements', 'campaign-search-terms'].includes(table.id)))
/** Campaign-wide search terms of the WHOLE campaign for this ASIN (level=target reply), never one target's subset. */
const campaignTerms = computed(() => tableOf(targetBundle.value?.response.tables, 'campaign-search-terms'))

const canTarget = (row: DrTableRow): boolean => scope.value !== null && drillQuery(scope.value, row.drill)?.level === 'target'
const canTerm = (row: DrTableRow): boolean => scope.value !== null && drillQuery(scope.value, row.drill)?.level === 'searchTerm'

/** The row whose exact drill identity (ad type, campaign, group, family, target) equals the selected query. */
function rowOf(table: DrTable | null, selected: ReturnType<typeof adQueryKey> | null): DrTableRow | null {
  const current = scope.value
  if (!table || selected === null || current === null) return null
  return table.rows.find((row) => {
    const query = drillQuery(current, row.drill)
    return query !== null && adQueryKey(query) === selected
  }) ?? null
}
const selectedCampaign = computed(() => rowOf(budget.value, props.detail.targetQuery.value ? adQueryKey(props.detail.targetQuery.value) : null))
const selectedTarget = computed(() => rowOf(targets.value, props.detail.termQuery.value ? adQueryKey(props.detail.termQuery.value) : null))
const selectedCampaignRow = computed(() => selectedCampaign.value?.key ?? null)
const selectedTargetRow = computed(() => selectedTarget.value?.key ?? null)
const campaignName = computed(() => selectedCampaign.value?.label.trim() ?? '')
const targetName = computed(() => selectedTarget.value?.label.trim() ?? '')
const unallocated = isRemainderRow

const phase = (handle: DrDetail['campaign']): string => handle.phase.value
const tq = computed(() => props.detail.targetQuery.value)
const sq = computed(() => props.detail.termQuery.value)
const anchor = (bundleKey: string, id: string): string => tableAnchor(bundleKey, id)
const chainLoading = computed(() => phase(props.detail.campaign) === 'loading' || phase(props.detail.target) === 'loading' || phase(props.detail.term) === 'loading')
</script>

<template>
  <section class="dr-chain bd-panel" :aria-labelledby="headingId">
    <header class="bd-panel__head">
      <h3 :id="headingId" class="bd-panel__title">{{ t('dr.ads.title') }}</h3>
      <span class="bd-chip bd-chip--rule">{{ t('dr.ads.badge') }}</span>
    </header>
    <p class="bd-muted dr-chain__intro">{{ t('dr.ads.chainNote') }}</p>
    <ol class="dr-chain__crumbs" :aria-label="t('dr.ads.crumbs')">
      <li :class="{ 'is-on': campaignBundle !== null }">{{ t('dr.ads.levelCampaign') }}</li>
      <li :class="{ 'is-on': tq !== null }">{{ tq && campaignName ? t('dr.ads.levelTargetOf', { name: campaignName }) : t('dr.ads.levelTarget') }}</li>
      <li :class="{ 'is-on': sq !== null }">{{ sq && targetName ? t('dr.ads.levelTermOf', { name: targetName }) : t('dr.ads.levelTerm') }}</li>
    </ol>

    <!-- campaign level -->
    <div class="dr-chain__level">
      <h4 class="dr-detail__sub">{{ t('dr.ads.budgetTitle') }}</h4>
      <p class="bd-muted">{{ t('dr.ads.budgetNote') }}</p>
      <template v-if="campaignBundle === null">
        <BdErrorState v-if="detail.campaign.error.value" :error="detail.campaign.error.value" @retry="detail.loadChain()" />
        <div v-else-if="phase(detail.campaign) === 'loading'" class="bd-skeleton bd-skeleton--ws" aria-busy="true"><span v-for="index in 3" :key="index" class="bd-skeleton__row" /><span class="bd-sr">{{ t('dr.state.loading') }}</span></div>
        <p v-else class="dr-chain__notloaded">
          <span class="dr-state dr-state--pending">{{ t('dr.node.notLoaded') }}</span>
          <span class="bd-muted">{{ t('dr.ads.campaignIdle') }}</span>
          <el-button size="small" type="primary" :loading="chainLoading" @click="detail.loadChain()">{{ t('dr.ads.loadCampaigns') }}</el-button>
        </p>
      </template>
      <template v-else>
        <DrEvidenceTable
          v-if="budget"
          :table="budget"
          :anchor-id="anchor(campaignBundle.key, 'budget')"
          :drill-label="t('dr.ads.drillTargets')"
          :can-drill="canTarget"
          :selected-key="selectedCampaignRow"
          @drill="(row) => detail.selectCampaign(row.drill)"
        />
        <p v-else class="bd-empty">{{ t('dr.ads.noBudget') }}</p>
        <DrEvidenceTable v-for="table in campaignOthers" :key="table.id" :table="table" :anchor-id="anchor(campaignBundle.key, table.id)" />
      </template>
    </div>

    <!-- target level (one exact campaign) -->
    <div class="dr-chain__level">
      <h4 class="dr-detail__sub">{{ t('dr.ads.targetTitle') }}</h4>
      <p class="bd-muted">{{ t('dr.ads.targetNote') }}</p>
      <p v-if="tq === null" class="dr-chain__notloaded">
        <span class="dr-state dr-state--pending">{{ t('dr.node.notLoaded') }}</span>
        <span class="bd-muted">{{ campaignBundle ? t('dr.ads.pickCampaign') : t('dr.ads.needCampaign') }}</span>
      </p>
      <template v-else>
        <p class="dr-chain__scope"><span class="bd-chip bd-chip--scope">{{ tq.adType }}</span> <span class="bd-muted">{{ t('dr.id.campaign') }}</span> <strong v-if="campaignName">{{ campaignName }}</strong></p>
        <BdErrorState v-if="detail.target.error.value" :error="detail.target.error.value" @retry="detail.retryTargets()" />
        <div v-if="phase(detail.target) === 'loading' && targetBundle === null" class="bd-skeleton bd-skeleton--ws" aria-busy="true"><span v-for="index in 3" :key="index" class="bd-skeleton__row" /><span class="bd-sr">{{ t('dr.state.loading') }}</span></div>
        <template v-if="targetBundle">
          <DrEvidenceTable
            v-if="targets"
            :table="targets"
            :anchor-id="anchor(targetBundle.key, 'targets')"
            :drill-label="t('dr.ads.drillTerms')"
            :can-drill="canTerm"
            :selected-key="selectedTargetRow"
            :emphasize="unallocated"
            :emphasis-label="t('dr.row.unallocated')"
            @drill="(row) => detail.loadTerms(row.drill)"
          />
          <p v-else class="bd-empty">{{ t('dr.ads.noTargets') }}</p>
          <p class="bd-note">{{ t('dr.ads.shareCaveat') }}</p>
          <DrEvidenceTable v-if="targetDaily" :table="targetDaily" :anchor-id="anchor(targetBundle.key, 'target-daily')" />
          <p v-else class="bd-empty">{{ t('dr.ads.noTargetDaily') }}</p>
          <p class="bd-muted">{{ t('dr.ads.dailyNote') }}</p>
          <DrEvidenceTable v-if="placements" :table="placements" :anchor-id="anchor(targetBundle.key, 'placements')" />
          <p v-else class="bd-empty">{{ t('dr.ads.noPlacements') }}</p>
          <p class="bd-muted">{{ t('dr.ads.placementNote') }}</p>
          <div class="dr-chain__campaignterms">
            <h5 class="dr-detail__sub">{{ t('dr.ads.campaignTermsTitle') }}</h5>
            <p class="bd-muted">{{ t('dr.ads.campaignTermsNote') }}</p>
            <DrEvidenceTable v-if="campaignTerms" :table="campaignTerms" :anchor-id="anchor(targetBundle.key, 'campaign-search-terms')" />
            <p v-else class="bd-empty">{{ t('dr.ads.noCampaignTerms') }}</p>
            <DrJevTermsPanel
              v-if="campaignTerms && scope"
              kind="campaign"
              :table="campaignTerms"
              :query="tq"
              :day="targetBundle.response.queryEcho.endDate"
              :asin="scope.asin"
              :source-account="scope.sourceAccount"
              :signature="targetBundle.key"
            />
          </div>
          <DrEvidenceTable v-for="table in targetOthers" :key="table.id" :table="table" :anchor-id="anchor(targetBundle.key, table.id)" />
        </template>
      </template>
    </div>

    <!-- search-term level (one exact target) -->
    <div class="dr-chain__level">
      <h4 class="dr-detail__sub">{{ t('dr.ads.termTitle') }}</h4>
      <p class="bd-muted">{{ t('dr.ads.termNote') }}</p>
      <p v-if="sq === null" class="dr-chain__notloaded">
        <span class="dr-state dr-state--pending">{{ t('dr.node.notLoaded') }}</span>
        <span class="bd-muted">{{ tq ? t('dr.ads.pickTarget') : t('dr.ads.needTarget') }}</span>
      </p>
      <template v-else>
        <BdErrorState v-if="detail.term.error.value" :error="detail.term.error.value" @retry="detail.retryTerms()" />
        <div v-if="phase(detail.term) === 'loading' && termBundle === null" class="bd-skeleton bd-skeleton--ws" aria-busy="true"><span v-for="index in 3" :key="index" class="bd-skeleton__row" /><span class="bd-sr">{{ t('dr.state.loading') }}</span></div>
        <DrSearchTermPanel v-if="termBundle && scope" :bundle="termBundle" :query="sq" :asin="scope.asin" :source-account="scope.sourceAccount" :campaign-label="campaignName" :target-label="targetName" />
      </template>
    </div>
  </section>
</template>

<script setup lang="ts">
// JEV relevance panel for ONE returned term table of the daily review:
//   kind="campaign" → `campaign-search-terms` of the whole campaign for this ASIN (no group / family / target restriction);
//   kind="target"   → `search-terms` of the exact target of the search-term level.
// Nothing is requested on mount; "read cache" and the paid "judge" are separate explicit clicks of the existing JEV bar.
// The JEV scope must resolve to this module's exact source account / ad type / ASIN, otherwise it is disabled. JEV keeps its
// own selected/7/30/60 dates. The irrelevant-click share uses ALL known clicks of the whole table as denominator; unjudged
// clicks are an explicit share and rows without click evidence are reported, never counted as 0.
import { computed, watch } from 'vue'
import { useJevJudgements } from '../../composables/useJevJudgements'
import { t } from '../../i18n'
import type { DrAdQuery, DrTable } from '../../types/dailyReview'
import JevJudgementBar from '../advertising/detail/JevJudgementBar.vue'
import JevJudgementCell from '../advertising/detail/JevJudgementCell.vue'
import { fmtPct } from '../diagnostics/diagnosticsFormat'
import { cell, fmt } from './drFormat'
import { jevClickShares, jevScopeOf, jevTerms, semanticLabel, type DrJevKind } from './drJev'

const props = defineProps<{ kind: DrJevKind; table: DrTable | null; query: DrAdQuery; day: string; asin: string; sourceAccount: string; signature: string }>()

const scope = computed(() => jevScopeOf(props.kind, props.query, props.day, props.asin))
const termList = computed(() => jevTerms(props.table))

const jev = useJevJudgements(() => ({
  scope: scope.value
    ? { ...scope.value, signature: props.signature }
    : {
        address: { marketId: props.query.marketId, campaignId: props.query.campaignId ?? '', startDate: props.day, endDate: props.day, displayCurrency: props.query.displayCurrency },
        adGroupId: null, targetFamily: null, targetId: null, asin: props.asin, disabled: true, signature: props.signature,
      },
  terms: termList.value,
}))

/** The JEV scope resolved by the server must be this module's exact identity. */
const identityProblem = computed<string | null>(() => {
  if (scope.value === null) return t('dr.jev.familyUnknown')
  const options = jev.state.options
  if (options) {
    if (options.source.sourceAccount !== '' && options.source.sourceAccount !== props.sourceAccount) return t('dr.jev.accountMismatch', { expected: props.sourceAccount, actual: options.source.sourceAccount })
    if (options.source.adType !== '' && props.query.adType !== null && options.source.adType !== props.query.adType) return t('dr.jev.adTypeMismatch', { expected: props.query.adType, actual: options.source.adType })
  }
  const selected = jev.state.selectedAsin
  if (selected !== null && selected.trim().toUpperCase() !== props.asin.trim().toUpperCase()) return t('dr.jev.asinMismatch', { expected: props.asin, actual: selected })
  return null
})
watch(identityProblem, (problem) => {
  if (problem !== null && jev.state.open) jev.close()
})

const rows = computed(() =>
  (props.table?.rows ?? []).filter((row) => (row.identity?.searchTerm ?? '').trim() !== '').map((row) => ({
    key: row.key,
    term: row.identity!.searchTerm!.trim(),
    clicks: cell(row, 'clicks'),
  })))
const shares = computed(() => jevClickShares(props.table, (term) => semanticLabel(jev.state.results, term)))
const anyLabel = computed(() => Object.keys(jev.state.results).length > 0)
</script>

<template>
  <section class="dr-jev" :aria-label="kind === 'campaign' ? t('dr.jev.titleCampaign') : t('dr.jev.title')">
    <h5 class="dr-detail__sub">{{ kind === 'campaign' ? t('dr.jev.titleCampaign') : t('dr.jev.title') }}</h5>
    <p class="bd-muted">{{ kind === 'campaign' ? t('dr.jev.scopeNoteCampaign') : t('dr.jev.scopeNote') }}</p>
    <p v-if="termList.length === 0" class="bd-note">{{ t('dr.jev.noTerms') }}</p>
    <template v-else>
      <p v-if="identityProblem" class="bd-note bd-note--warn" role="note">{{ identityProblem }}</p>
      <JevJudgementBar :jev="jev" :terms="termList" :disabled="identityProblem !== null" :disabled-reason="identityProblem ?? undefined" />
      <p class="bd-muted">{{ t('dr.jev.windowsNote') }}</p>
      <div v-if="anyLabel" class="dr-etable__scroll">
        <table class="dr-table dr-table--list">
          <thead>
            <tr>
              <th scope="col">{{ t('dr.jev.term') }}</th>
              <th scope="col" class="dr-table__num">{{ t('dr.jev.clicks') }}</th>
              <th scope="col">{{ t('dr.jev.semantic') }}</th>
              <th scope="col">{{ t('dr.jev.data') }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="row in rows" :key="row.key">
              <th scope="row" class="dr-table__label"><span class="dr-table__term">{{ row.term }}</span></th>
              <td class="dr-table__num yfn-num">{{ fmt(row.clicks, 'count') }}</td>
              <td><JevJudgementCell kind="semantic" :terms="[row.term]" :results="jev.state.results" :attribution="jev.state.last?.attribution ?? null" /></td>
              <td><JevJudgementCell kind="data" :terms="[row.term]" :results="jev.state.results" :attribution="jev.state.last?.attribution ?? null" /></td>
            </tr>
          </tbody>
        </table>
      </div>
      <div class="dr-jev__shares">
        <p class="dr-detail__sub">{{ t('dr.jev.shareTitle') }}</p>
        <p v-if="shares === null" class="bd-muted">{{ t('dr.jev.noClickColumn') }}</p>
        <template v-else>
          <p class="bd-muted">{{ t('dr.jev.denominator', { clicks: fmt(String(shares.knownClicks), 'count'), rows: shares.rows }) }}</p>
          <p v-if="shares.unknownRows > 0" class="bd-note bd-note--warn">{{ t('dr.jev.unknownClicks', { count: shares.unknownRows }) }}</p>
          <p v-if="shares.irrelevant === null" class="bd-muted">{{ t('dr.jev.noClicks') }}</p>
          <ul v-else class="dr-jev__list">
            <li><span class="dr-dot dr-dot--hit" aria-hidden="true" />{{ t('dr.jev.irrelevant') }} <span class="yfn-num">{{ fmtPct(shares.irrelevant) }}</span></li>
            <li><span class="dr-dot dr-dot--clear" aria-hidden="true" />{{ t('dr.jev.relevant') }} <span class="yfn-num">{{ fmtPct(shares.relevant) }}</span></li>
            <li><span class="dr-dot dr-dot--candidate" aria-hidden="true" />{{ t('dr.jev.uncertain') }} <span class="yfn-num">{{ fmtPct(shares.uncertain) }}</span></li>
            <li><span class="dr-dot dr-dot--pending" aria-hidden="true" />{{ t('dr.jev.unjudged') }} <span class="yfn-num">{{ fmtPct(shares.unjudged) }}</span></li>
          </ul>
        </template>
        <p class="bd-muted">{{ t('dr.jev.shareNote') }}</p>
      </div>
    </template>
  </section>
</template>

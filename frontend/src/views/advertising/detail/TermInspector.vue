<script setup lang="ts">
// Term inspector: every original spelling, every contributing ad group and source target of a search-term row.
// Whole-row selection selects EVERY (spelling, ad group) pair of the row; single pairs can be added/removed here to narrow
// the simulation. A pair without an ad group ID cannot take part in the simulation and says so.
import { computed } from 'vue'
import MetricValue from '../../../components/value/MetricValue.vue'
import { t } from '../../../i18n'
import { useAdsSelectionStore } from '../../../stores/adsSelection'
import type { TermAggregateRow, TermDetailRow, TermReportRow } from '../../../types/adsWorkflow'
import { MAX_SELECTIONS, aggregatePairs, detailCandidate, termCandidate, triState } from '../selection'
import { hasText } from '../adsFormat'
import MatchChip from '../components/MatchChip.vue'
import TriCheck from '../components/TriCheck.vue'

const props = defineProps<{ row: TermReportRow }>()
const emit = defineEmits<{ openSim: [] }>()

const store = useAdsSelectionStore()
const full = computed(() => store.terms.length >= MAX_SELECTIONS)
const detail = computed<TermDetailRow | null>(() => (props.row.rowKind === 'detail' ? props.row : null))
const aggregate = computed<TermAggregateRow | null>(() => (props.row.rowKind === 'aggregate' ? props.row : null))
const candidate = computed(() => (detail.value ? detailCandidate(detail.value) : null))
const picked = computed(() => candidate.value !== null && store.termKeys.has(candidate.value.key))
const pairs = computed(() => (aggregate.value ? aggregatePairs(aggregate.value) : []))
const pairKeys = computed(() => pairs.value.map((c) => c.key))
const rowState = computed(() => triState(pairKeys.value, store.termKeys))
const pickedHere = computed(() => pairKeys.value.filter((key) => store.termKeys.has(key)).length)

function toggleCandidate(): void {
  if (!candidate.value) return
  if (picked.value) store.removeTerms([candidate.value.key])
  else store.addTerms([candidate.value])
}
function onRow(select: boolean): void {
  if (select) store.addTerms(pairs.value)
  else store.removeTerms(pairKeys.value)
}
</script>

<template>
  <div class="ti">
    <header class="ti__head">
      <span class="ads-sub">{{ aggregate ? t('ads.inspect.aggregate') : t('ads.inspect.term') }}</span>
      <h3 class="ads-q">{{ aggregate ? aggregate.displayQuery : (detail?.searchTerm ?? '—') }}</h3>
    </header>

    <template v-if="detail">
      <dl class="ads-facts">
        <dt>{{ t('ads.col.target') }}</dt><dd>{{ hasText(detail.targetText) ? detail.targetText : '—' }}</dd>
        <dt>{{ t('ads.col.matchType') }}</dt><dd><MatchChip :kind="detail.matchKind" :label="detail.matchLabel" :raw="detail.matchType" /></dd>
        <dt>{{ t('ads.col.adGroup') }}</dt>
        <dd>
          {{ detail.adGroupName ?? detail.adGroupId ?? '—' }}
          <code v-if="hasText(detail.adGroupId)" class="ads-sub">ID {{ detail.adGroupId }}</code>
          <span v-else class="ads-chip ads-chip--warn">{{ t('ads.terms.noGroup') }}</span>
        </dd>
        <dt>{{ t('ads.inspect.source') }}</dt><dd>{{ detail.sourceFamily === 'keyword' ? t('ads.family.keyword') : t('ads.family.productTarget') }}<code v-if="hasText(detail.targetId)" class="ads-sub"> ID {{ detail.targetId }}</code></dd>
        <dt>{{ t('ads.inspect.metadataDate') }}</dt><dd>{{ detail.metadataDate ?? '—' }}</dd>
      </dl>
      <div class="ti__actions">
        <p v-if="!candidate" class="ads-notice" role="note">{{ hasText(detail.adGroupId) ? t('ads.terms.noText') : t('ads.terms.noGroup') }}</p>
        <template v-else>
          <el-button size="small" :type="picked ? 'default' : 'primary'" :disabled="!picked && full" @click="toggleCandidate">{{ picked ? t('ads.inspect.removeFromSim') : t('ads.inspect.addToSim') }}</el-button>
          <span v-if="picked" class="ads-chip ads-chip--on">{{ t('ads.inspect.added') }}</span>
        </template>
        <el-button size="small" @click="emit('openSim')">{{ t('ads.inspect.viewSim') }}</el-button>
      </div>
      <p v-if="!picked && full" class="ads-notice" role="note">{{ t('ads.select.limitReached', { max: MAX_SELECTIONS }) }}</p>
    </template>

    <template v-else-if="aggregate">
      <div class="ads-tray">
        <span class="ads-chip">{{ t('ads.terms.spellings', { count: aggregate.spellings.length }) }}</span>
        <span class="ads-chip">{{ t('ads.terms.groupsCount', { count: aggregate.groups.length }) }}</span>
        <span class="ads-chip">{{ t('ads.terms.targetsCount', { count: aggregate.targets.length }) }}</span>
        <span class="ads-chip">{{ t('ads.inspect.records', { count: aggregate.recordCount }) }}</span>
        <span v-for="source in aggregate.sources" :key="source" class="ads-chip ads-chip--info" :title="t('ads.inspect.source')">{{ source }}</span>
      </div>
      <section>
        <h4>{{ t('ads.inspect.pickTitle') }}</h4>
        <p class="ads-sub">{{ t('ads.inspect.pickHint') }}</p>
        <label class="ti__all">
          <TriCheck :state="rowState" :disabled="pairs.length === 0" :label="rowState === 'all' ? t('ads.select.rowOff') : t('ads.select.rowOn')" @change="onRow" />
          <span>{{ t('ads.select.rowOn') }}</span>
          <span class="yfn-num ads-sub">{{ pickedHere }}/{{ pairs.length }}</span>
        </label>
        <fieldset v-for="(spelling, si) in aggregate.spellings" :key="si" class="ti__set">
          <legend><span class="ads-sub">{{ t('ads.inspect.spelling') }}</span> <span class="ads-q">{{ spelling.query }}</span></legend>
          <label v-for="(group, gi) in spelling.groups" :key="gi" class="ti__pair">
            <TriCheck
              :state="termCandidate(group.adGroupId, group.adGroupName, spelling.query) !== null && store.termKeys.has(termCandidate(group.adGroupId, group.adGroupName, spelling.query)!.key) ? 'all' : 'none'"
              :disabled="termCandidate(group.adGroupId, group.adGroupName, spelling.query) === null || (full && !store.termKeys.has(termCandidate(group.adGroupId, group.adGroupName, spelling.query)!.key))"
              :label="`${spelling.query} / ${group.adGroupName ?? group.adGroupId ?? '—'}`"
              @change="(select) => { const c = termCandidate(group.adGroupId, group.adGroupName, spelling.query); if (c) { select ? store.addTerms([c]) : store.removeTerms([c.key]) } }"
            />
            <span class="ti__grp">
              {{ group.adGroupName ?? group.adGroupId ?? '—' }}
              <code v-if="hasText(group.adGroupId)" class="ads-sub">ID {{ group.adGroupId }}</code>
              <span v-else class="ads-chip ads-chip--warn">{{ t('ads.terms.noGroup') }}</span>
            </span>
            <span class="yfn-num"><span class="ads-sub">{{ t('metric.clicks') }}</span> <MetricValue :metric="group.additive.clicks" format="integer" /></span>
            <span class="yfn-num"><span class="ads-sub">{{ t('metric.cost') }}</span> <MetricValue :metric="group.additive.cost" format="currency" /></span>
          </label>
        </fieldset>
        <div class="ti__actions">
          <el-button size="small" @click="emit('openSim')">{{ t('ads.inspect.viewSim') }}</el-button>
        </div>
        <p v-if="full" class="ads-notice" role="note">{{ t('ads.select.limitReached', { max: MAX_SELECTIONS }) }}</p>
      </section>
      <details>
        <summary>{{ t('ads.inspect.sourceTargets') }} <span class="ads-chip">{{ aggregate.targets.length }}</span></summary>
        <ul class="ti__targets">
          <li v-for="(target, index) in aggregate.targets" :key="index">
            <span>{{ hasText(target.text) ? target.text : '—' }}</span>
            <MatchChip :kind="target.matchKind" :label="target.matchLabel" :raw="target.matchType" />
            <span class="ads-sub">{{ target.adGroupName ?? target.adGroupId ?? '—' }}</span>
          </li>
        </ul>
      </details>
    </template>
  </div>
</template>

<style scoped>
/* Inspector: identity head (kind + term) -> label/value facts -> selection actions; aggregate spellings as sub-panels. */
.ti {
  display: flex;
  flex-direction: column;
  gap: var(--yfn-space-3);
}

.ti__head {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 6px 8px;
  border: 1px solid var(--yfn-border-subtle);
  border-radius: var(--yfn-radius-md);
  background: var(--yfn-surface-subtle);
  box-shadow: inset 3px 0 0 var(--yfn-brand-600);
}

.ti__head h3 {
  margin: 0;
  font-size: var(--yfn-fs-md);
  font-weight: var(--yfn-fw-bold);
  color: var(--yfn-text-primary);
}

.ti__actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--yfn-space-2);
}

.ti__all,
.ti__pair {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto auto;
  align-items: center;
  gap: var(--yfn-space-2);
  font-size: var(--yfn-fs-sm);
}

.ti__all {
  grid-template-columns: auto minmax(0, 1fr) auto;
}

.ti__pair + .ti__pair {
  padding-top: 3px;
  border-top: 1px solid var(--yfn-border-subtle);
}

.ti__set {
  margin: var(--yfn-space-2) 0 0;
  padding: var(--yfn-space-1) var(--yfn-space-2);
  border: 1px solid var(--yfn-border);
  border-radius: var(--yfn-radius-md);
  background: var(--yfn-surface-panel);
}

.ti h4 {
  margin: 0 0 2px;
  font-size: var(--yfn-fs-sm);
  font-weight: var(--yfn-fw-bold);
}

.ti__targets {
  margin: var(--yfn-space-1) 0 0;
  padding-left: var(--yfn-space-4);
}
</style>
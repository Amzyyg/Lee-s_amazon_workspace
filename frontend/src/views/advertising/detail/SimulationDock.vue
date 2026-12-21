<script setup lang="ts">
// Read-only removal simulation for ONE campaign (search terms: ad group + exact complete query; targets: ad group +
// family + target ID). Baselines cover all selected ad groups and all their relevant records for the dates, not only the
// visible page. Nothing is written to ads or ERP. A result is shown only while it belongs to the exact current selection.
import { computed, onMounted } from 'vue'
import CapabilityGate from '../../../components/state/CapabilityGate.vue'
import { t } from '../../../i18n'
import { useCapabilityStore } from '../../../stores/capabilities'
import { useAdsSelectionStore, type SimKind } from '../../../stores/adsSelection'
import type { CampaignAddress, CampaignSimulationResult, SimGroupResult, TargetCandidate, TermCandidate } from '../../../types/adsWorkflow'
import MatchChip from '../components/MatchChip.vue'
import { hasText } from '../adsFormat'
import { selectionKey } from '../selection'
import SimBlockTable from './SimBlockTable.vue'

const props = defineProps<{ kind: SimKind; address: CampaignAddress; scopeAdGroupId: string | null }>()

const store = useAdsSelectionStore()
const capabilities = useCapabilityStore()
onMounted(() => capabilities.ensureLoaded())

const gate = computed(() => capabilities.gate(props.kind === 'terms' ? 'ads.sim.batchSearchTermRemoval' : 'ads.sim.batchTargetRemoval'))
const simulatable = computed<(TermCandidate | TargetCandidate)[]>(() => (props.kind === 'terms' ? [...store.terms] : store.simulatableTargets))
const blocked = computed(() => (props.kind === 'targets' ? store.targets.filter((c) => !c.simulatable) : []))
const sim = computed(() => (props.kind === 'terms' ? store.termSim : store.targetSim))
const currentKey = computed(() => selectionKey(simulatable.value))
const current = computed(() => (sim.value.status !== 'idle' && sim.value.selectionKey === currentKey.value && simulatable.value.length > 0 ? sim.value : null))
const stale = computed(() => sim.value.status !== 'idle' && current.value === null && simulatable.value.length > 0)
const busy = computed(() => current.value?.status === 'loading')

interface Basket {
  adGroupId: string
  adGroupName: string | null
  items: Array<{ key: string; label: string; match?: TargetCandidate }>
}
const basket = computed<Basket[]>(() => {
  const map = new Map<string, Basket>()
  for (const candidate of simulatable.value) {
    const adGroupId = candidate.adGroupId ?? ''
    const entry = map.get(adGroupId) ?? { adGroupId, adGroupName: candidate.adGroupName, items: [] }
    if ('query' in candidate) entry.items.push({ key: candidate.key, label: candidate.query })
    else entry.items.push({ key: candidate.key, label: candidate.text ?? (candidate.targetId ? `ID ${candidate.targetId}` : '—'), match: candidate })
    map.set(adGroupId, entry)
  }
  return [...map.values()]
})

function remove(key: string): void {
  if (props.kind === 'terms') store.removeTerms([key])
  else store.removeTargets([key])
}
function clear(): void {
  if (props.kind === 'terms') store.clearTerms()
  else store.clearTargets()
}
function run(): void {
  if (gate.value.disabled || simulatable.value.length === 0) return
  void store.calculate(props.kind, props.address)
}
const result = computed<CampaignSimulationResult | null>(() => (current.value?.status === 'ready' ? (current.value.response.item ?? null) : null))
const label = (g: SimGroupResult): string => (hasText(g.adGroupName) ? g.adGroupName : (g.adGroupId ?? '—'))
</script>

<template>
  <div class="ads-dock__body">
    <p class="ads-notice ads-notice--info" role="note">{{ t('currency.simulationOriginal') }}</p>
    <section class="sd__basket" :aria-label="t('ads.sim.selected')">
      <div class="ads-tray">
        <span class="ads-chip" :class="{ 'ads-chip--on': simulatable.length > 0 }">{{ t('ads.sim.selected') }} <strong class="yfn-num">{{ simulatable.length }}</strong></span>
        <span class="ads-chip">{{ t('ads.select.groups', { count: basket.length }) }}</span>
        <el-button size="small" :disabled="simulatable.length === 0 && blocked.length === 0" @click="clear">{{ t('ads.select.clear') }}</el-button>
      </div>
      <p v-if="simulatable.length === 0" class="ads-sub">{{ kind === 'terms' ? t('ads.sim.emptyTerms') : t('ads.sim.emptyTargets') }}</p>
      <ul v-else class="sd__groups">
        <li v-for="group in basket" :key="group.adGroupId" class="sd__group">
          <div class="sd__ghead">
            <strong>{{ group.adGroupName ?? group.adGroupId }}</strong>
            <code class="ads-sub">ID {{ group.adGroupId }}</code>
            <span class="ads-chip">{{ group.items.length }}</span>
            <span v-if="scopeAdGroupId !== null && group.adGroupId !== scopeAdGroupId" class="ads-chip ads-chip--warn" :title="t('ads.sim.outOfScopeHint')">{{ t('ads.sim.outOfScope') }}</span>
          </div>
          <ul class="sd__chips">
            <li v-for="item in group.items" :key="item.key" class="sd__chip">
              <span class="ads-q">{{ item.label }}</span>
              <MatchChip v-if="item.match" :kind="item.match.matchKind" :label="item.match.matchLabel" />
              <button type="button" class="ads-link-btn" :aria-label="`${t('ads.sim.remove')} ${item.label}`" @click="remove(item.key)">×</button>
            </li>
          </ul>
        </li>
      </ul>
      <div v-if="blocked.length > 0" class="ads-notice" role="note">
        <strong>{{ t('ads.select.blocked', { count: blocked.length }) }}</strong>
        {{ t('ads.select.copyOnly') }}
        <ul class="sd__chips">
          <li v-for="item in blocked" :key="item.key" class="sd__chip"><span class="ads-q">{{ item.text ?? '—' }}</span></li>
        </ul>
      </div>
      <div class="sd__actions">
        <CapabilityGate :gate="gate" v-slot="{ disabled, describedBy }">
          <el-button type="primary" size="small" :disabled="disabled || simulatable.length === 0 || busy" :loading="busy" :aria-describedby="describedBy" @click="run">{{ t('ads.sim.run') }}</el-button>
        </CapabilityGate>
        <span v-if="stale" class="ads-sub" role="status">{{ t('ads.sim.stale') }}</span>
      </div>
      <p class="ads-sub">{{ t('ads.sim.readOnly') }}</p>
    </section>

    <section aria-live="polite">
      <p v-if="current?.status === 'loading'" class="ads-empty" role="status">
        <span class="ads-skel-bar" aria-hidden="true" />
        <span class="yfn-sr-only">{{ t('ads.sim.calculating') }}</span>
      </p>
      <div v-else-if="current?.status === 'error'" class="ads-notice ads-notice--err" role="alert">
        <strong>{{ t('ads.sim.failed') }}</strong> {{ current.message }}
        <el-button size="small" @click="run">{{ t('state.retry') }}</el-button>
      </div>
      <template v-else-if="result">
        <p class="sd__baseline">
          <span>{{ t('ads.sim.baseline') }}</span>
          <strong>{{ result.baselineName ?? (kind === 'terms' ? t('ads.sim.baselineTerms') : t('ads.sim.baselineTargets')) }}</strong>
          <span class="yfn-num">{{ address.startDate }} ~ {{ address.endDate }}</span>
        </p>
        <div v-if="result.excludedItems.length > 0" class="ads-notice" role="note">
          <strong>{{ t('ads.sim.excluded') }}</strong>
          <ul class="sd__chips">
            <li v-for="item in result.excludedItems" :key="item.itemKey">{{ item.reason }}</li>
          </ul>
        </div>
        <p v-if="result.deduplication && result.deduplication.duplicatesRemoved > 0" class="ads-sub">
          {{ t('ads.sim.dedup', { input: result.deduplication.inputCount, unique: result.deduplication.uniqueCount }) }}
        </p>
        <article class="sd__card sd__card--combined">
          <h3>{{ t('ads.sim.combined') }}</h3>
          <div class="ads-tray">
            <span class="ads-chip">{{ t('ads.select.groups', { count: result.groups.length }) }}</span>
            <span v-if="result.combined.recordCount !== null" class="ads-chip">{{ t('ads.sim.records', { count: result.combined.recordCount }) }}</span>
            <span v-if="result.combined.removedRecordCount !== null" class="ads-chip">{{ t('ads.sim.removedRecords', { count: result.combined.removedRecordCount }) }}</span>
            <span v-if="result.combined.removedRecordCount === 0" class="ads-chip ads-chip--warn">{{ t('ads.sim.noMatch') }}</span>
          </div>
          <SimBlockTable :block="result.combined" :caption="t('ads.sim.combined')" />
        </article>
        <details v-for="group in result.groups" :key="group.groupKey" class="sd__card" :open="result.groups.length <= 3">
          <summary>
            <strong>{{ label(group) }}</strong>
            <code v-if="group.adGroupId" class="ads-sub">ID {{ group.adGroupId }}</code>
            <span v-if="group.removedRecordCount === 0 || group.matchedItemCount === 0" class="ads-chip ads-chip--warn">{{ t('ads.sim.noMatch') }}</span>
            <span v-if="group.removedRecordCount !== null" class="ads-chip">{{ t('ads.sim.removedRecords', { count: group.removedRecordCount }) }}</span>
          </summary>
          <SimBlockTable :block="group.metrics" :caption="label(group)" />
        </details>
        <p v-for="warning in result.warnings" :key="warning" class="ads-sub">{{ warning }}</p>
        <p class="ads-sub">{{ t('ads.sim.cvrNote') }}</p>
      </template>
    </section>
  </div>
</template>

<style scoped>
/* What-if dock: selection basket sub-panel -> explicit run gate -> result cards (combined first, then per ad group).
   Purple marks simulated output only; nothing here writes to the advertising account. */
.sd__basket {
  display: flex;
  flex-direction: column;
  gap: var(--yfn-space-2);
  padding: var(--yfn-space-2);
  border: 1px solid var(--yfn-border);
  border-radius: var(--yfn-radius-md);
  background: var(--yfn-surface-subtle);
}

.sd__groups,
.sd__chips {
  display: flex;
  flex-direction: column;
  gap: var(--yfn-space-1);
  margin: 0;
  padding: 0;
  list-style: none;
}

.sd__group {
  padding: 4px 6px;
  border: 1px solid var(--yfn-border-subtle);
  border-radius: var(--yfn-radius-sm);
  background: var(--yfn-surface-panel);
}

.sd__ghead {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--yfn-space-2);
  margin-bottom: 4px;
  font-size: var(--yfn-fs-sm);
}

.sd__chips {
  flex-direction: row;
  flex-wrap: wrap;
}

.sd__chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 0 6px;
  border: 1px solid var(--yfn-border);
  border-radius: var(--yfn-radius-sm);
  background: var(--yfn-surface-sunken);
}

.sd__actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--yfn-space-2);
  padding-top: var(--yfn-space-2);
  border-top: 1px solid var(--yfn-border-subtle);
}

.sd__baseline {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--yfn-space-1) var(--yfn-space-2);
  margin: 0 0 var(--yfn-space-2);
  padding: 4px 8px;
  border-radius: var(--yfn-radius-sm);
  background: var(--yfn-whatif-50);
  font-size: var(--yfn-fs-sm);
}

.sd__card {
  margin-bottom: var(--yfn-space-2);
  padding: var(--yfn-space-2);
  border: 1px solid var(--yfn-whatif-100);
  border-radius: var(--yfn-radius-md);
  background: var(--yfn-surface-panel);
  box-shadow: inset 3px 0 0 var(--yfn-whatif-600);
}

.sd__card--combined {
  background: var(--yfn-whatif-50);
}

.sd__card h3 {
  margin: 0 0 var(--yfn-space-1);
  font-size: var(--yfn-fs-sm);
  font-weight: var(--yfn-fw-bold);
  color: var(--yfn-whatif-600);
}

.sd__card summary {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--yfn-space-2);
  font-size: var(--yfn-fs-sm);
  cursor: pointer;
}

.sd__card summary:focus-visible {
  outline: none;
  box-shadow: var(--yfn-focus-ring);
}
</style>
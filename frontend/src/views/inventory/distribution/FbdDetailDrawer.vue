<script setup lang="ts">
// Detail of ONE product of the confirmed snapshot: per country / disposition daily start and end balance (flows and the
// between-warehouse in-transit shown separately, never added to the end balance), the same-day arithmetic reconciliation
// returned by the server, and the movement evidence split into same-day rows and rows AFTER the snapshot (which are NOT
// included in the confirmed inventory). Movement rows are capped by the server; the reconciliation uses the complete
// evidence, so nothing here is recomputed from the shown rows. A 409 means the snapshot changed: the list must be
// refreshed first, an old list is never combined with a new detail.
import { computed, ref, watch } from 'vue'
import type { ApiError } from '../../../api/http'
import InspectorDrawer from '../../../components/inspector/InspectorDrawer.vue'
import DataState from '../../../components/state/DataState.vue'
import StateNotice from '../../../components/state/StateNotice.vue'
import IdText from '../../../components/value/IdText.vue'
import TagBadge from '../../../components/value/TagBadge.vue'
import ValueText from '../../../components/value/ValueText.vue'
import type { BadgeTone } from '../../../components/value/badge'
import type { RequestPhase } from '../../../composables/useRequest'
import { t, type MessageKey } from '../../../i18n'
import { enFbaDistribution } from '../../../i18n/en.fbaDistribution'
import { FBD_MOVEMENT_ROWS_MAX, type FbdDetail, type FbdProduct, type FbdReconState } from '../../../types/fbaDistribution'
import { formatTimestamp } from '../../../utils/format'
import QuantityCell from '../QuantityCell.vue'
import { flowKeys, hasNewerMovements, splitMovements } from './fbdModel'

const props = defineProps<{
  open: boolean
  rowKey: string
  row: FbdProduct | null
  detail: FbdDetail | null
  phase: RequestPhase
  error: ApiError | null
  waitingForList: boolean
}>()
const emit = defineEmits<{ close: []; retry: []; refreshList: [] }>()
const readings = [
  { key: 'ledger', label: 'fba.group.balance' },
  { key: 'recon', label: 'fbd.recon.title' },
  { key: 'movements', label: 'fbd.movements.title' },
] as const
const reading = ref<(typeof readings)[number]['key']>('ledger')
watch(() => props.rowKey, () => { reading.value = 'ledger' })

/** Only a reply for exactly this key is shown (a late reply of another product never renders). */
const shown = computed(() => (props.detail !== null && props.detail.queryEcho.key === props.rowKey ? props.detail : null))
const conflict = computed(() => props.error?.kind === 'http' && props.error.status === 409)
const identity = computed(() => shown.value?.identity ?? props.row?.identity ?? null)
const title = computed(() => {
  const id = identity.value
  const name = props.row?.productName
  return [t('fbd.detail.title'), id?.sku ?? id?.msku ?? id?.asin ?? null, name ?? null].filter(Boolean).join(' · ')
})
const movements = computed(() => splitMovements(shown.value?.movements ?? []))
const newer = computed(() => (shown.value ? hasNewerMovements(shown.value.scope) : false))
const coverage = computed(() => shown.value?.movementCoverage ?? null)
const coverageGap = computed(() => coverage.value !== null && (coverage.value.coveredDays < coverage.value.expectedDays || coverage.value.missingDates.length > 0))

const RECON_TONE: Record<FbdReconState, BadgeTone> = { matched: 'success', difference: 'warning', insufficient: 'neutral' }
const reconLabel = (state: FbdReconState): string => t(`fbd.recon.state.${state}` as MessageKey)

function flowLabel(key: string): string {
  const id = `fbd.flow.${key}`
  return Object.prototype.hasOwnProperty.call(enFbaDistribution, id) ? t(id as MessageKey) : key
}
const timeOf = (value: string | null): string | null => (value === null ? null : formatTimestamp(value) ?? value)
const countryText = (value: string | null): string => value ?? t('fbd.country.unspecified')
const dispositionText = (value: string | null): string => value ?? t('fbd.disposition.unspecified')
</script>

<template>
  <InspectorDrawer :model-value="open" :title="title" wide @update:model-value="(value) => { if (!value) emit('close') }">
    <section v-if="identity" class="fbd-detail__ids" :aria-label="t('fbd.detail.identity')">
      <IdText :value="identity.sourceAccount" :label="t('fbd.id.account')" :prefix="t('fbd.id.account')" :max="24" />
      <IdText :value="identity.warehouseId" :label="t('fbd.id.warehouse')" :prefix="t('fbd.id.warehouse')" :max="24" />
      <IdText :value="identity.sku" label="SKU" prefix="SKU" :max="24" icon-copy />
      <IdText :value="identity.msku" label="MSKU" prefix="MSKU" :max="24" icon-copy />
      <IdText :value="identity.asin" label="ASIN" prefix="ASIN" :max="14" icon-copy />
      <IdText :value="identity.fnsku" label="FNSKU" prefix="FNSKU" :max="16" icon-copy />
      <IdText :value="identity.sourceMsku" :label="t('fbd.id.sourceMsku')" :prefix="t('fbd.id.sourceMskuShort')" :max="24" icon-copy />
    </section>

    <StateNotice v-if="conflict" kind="stale" :title="t('fbd.snapshot.detailConflict')" :detail="t('fbd.snapshot.detailConflictDetail')">
      <template #actions>
        <el-button size="small" type="primary" @click="emit('refreshList')">{{ t('fbd.snapshot.reload') }}</el-button>
      </template>
    </StateNotice>
    <StateNotice v-else-if="waitingForList" kind="idle" :title="t('fbd.detail.waitingList')" />
    <DataState
      v-else
      :phase="phase"
      :error="error"
      :has-data="shown !== null"
      :is-empty="false"
      :meta="null"
      :skeleton-rows="4"
      @retry="emit('retry')"
    >
      <template v-if="shown">
        <p class="fbd-detail__scope">
          <span class="fb-chip fb-chip--info">{{ t('fbd.scope.reportDate') }} <strong class="yfn-num">{{ shown.scope.reportDate ?? '—' }}</strong></span>
          <span class="fb-chip">{{ t('fbd.scope.movementDate') }} <span class="yfn-num">{{ shown.scope.latestMovementDate ?? '—' }}</span></span>
          <span v-if="newer" class="fb-chip fb-chip--warn">{{ t('fbd.scope.newerNotIncluded') }}</span>
          <span class="fb-info__k">{{ t('fbd.generated') }} {{ timeOf(shown.generatedAt) }}</span>
        </p>
        <ul v-if="shown.warnings.length > 0" class="fbd-warnings">
          <li v-for="warning in shown.warnings" :key="warning">{{ warning }}</li>
        </ul>

        <div class="fbd-evidence-picks" role="group" :aria-label="t('fbw.evidence')">
          <button v-for="item in readings" :key="item.key" type="button" :aria-pressed="reading === item.key" @click="reading = item.key">{{ t(item.label) }}</button>
        </div>
        <section v-if="reading === 'ledger'" class="fbd-detail__sec" aria-labelledby="fbd-ledger-title">
          <h4 id="fbd-ledger-title" class="fbd-detail__h">{{ t('fbd.ledger.title') }}</h4>
          <p class="fbd-detail__note">{{ t('fbd.ledger.note') }}</p>
          <p v-if="shown.ledger.length === 0" class="fbd-detail__empty">{{ t('fbd.ledger.empty') }}</p>
          <el-table v-else class="fb-table" :data="shown.ledger" row-key="rowKey" size="small" border>
            <el-table-column type="expand" width="32">
              <template #default="{ row }">
                <dl class="fbd-flows" :aria-label="t('fbd.ledger.flows')">
                  <div v-for="key in flowKeys(row.flows)" :key="key" class="fbd-flows__item">
                    <dt>{{ flowLabel(key) }}</dt>
                    <dd><QuantityCell :value="row.flows[key] ?? null" /></dd>
                  </div>
                </dl>
                <p v-if="flowKeys(row.flows).length === 0" class="fbd-detail__empty">{{ t('fbd.ledger.noFlows') }}</p>
              </template>
            </el-table-column>
            <el-table-column :label="t('fbd.col.country')" min-width="80">
              <template #default="{ row }">{{ countryText(row.country) }}</template>
            </el-table-column>
            <el-table-column :label="t('fbd.col.disposition')" min-width="110">
              <template #default="{ row }">{{ dispositionText(row.disposition) }}</template>
            </el-table-column>
            <el-table-column :label="t('fbd.ledger.start')" min-width="90" align="right">
              <template #default="{ row }"><QuantityCell :value="row.startingBalance" /></template>
            </el-table-column>
            <el-table-column :label="t('fbd.ledger.end')" min-width="90" align="right">
              <template #default="{ row }"><QuantityCell :value="row.endingBalance" /></template>
            </el-table-column>
            <el-table-column :label="t('fbd.ledger.net')" min-width="90" align="right">
              <template #default="{ row }"><QuantityCell :value="row.netChange" /></template>
            </el-table-column>
            <el-table-column :label="t('fbd.ledger.inTransit')" min-width="110" align="right">
              <template #default="{ row }"><QuantityCell :value="row.inTransitBetweenWarehouses" /></template>
            </el-table-column>
          </el-table>
        </section>

        <section v-else-if="reading === 'recon'" class="fbd-detail__sec" aria-labelledby="fbd-recon-title">
          <h4 id="fbd-recon-title" class="fbd-detail__h">{{ t('fbd.recon.title') }}</h4>
          <p class="fbd-detail__note">{{ t('fbd.recon.note') }}</p>
          <p v-if="shown.reconciliation.length === 0" class="fbd-detail__empty">{{ t('fbd.recon.empty') }}</p>
          <el-table v-else class="fb-table" :data="shown.reconciliation" size="small" border>
            <el-table-column :label="t('fbd.col.country')" min-width="80">
              <template #default="{ row }">{{ countryText(row.country) }}</template>
            </el-table-column>
            <el-table-column :label="t('fbd.col.disposition')" min-width="110">
              <template #default="{ row }">{{ dispositionText(row.disposition) }}</template>
            </el-table-column>
            <el-table-column :label="t('fbd.ledger.start')" min-width="80" align="right">
              <template #default="{ row }"><QuantityCell :value="row.startingBalance" /></template>
            </el-table-column>
            <el-table-column :label="t('fbd.ledger.end')" min-width="80" align="right">
              <template #default="{ row }"><QuantityCell :value="row.endingBalance" /></template>
            </el-table-column>
            <el-table-column :label="t('fbd.recon.ledgerNet')" min-width="96" align="right">
              <template #default="{ row }"><QuantityCell :value="row.ledgerNetChange" /></template>
            </el-table-column>
            <el-table-column :label="t('fbd.recon.movementNet')" min-width="96" align="right">
              <template #default="{ row }"><QuantityCell :value="row.movementNetChange" /></template>
            </el-table-column>
            <el-table-column :label="t('fbd.recon.difference')" min-width="80" align="right">
              <template #default="{ row }"><QuantityCell :value="row.difference" /></template>
            </el-table-column>
            <el-table-column :label="t('fbd.recon.state')" min-width="90">
              <template #default="{ row }"><TagBadge :label="reconLabel(row.state)" :tone="RECON_TONE[row.state as FbdReconState]" /></template>
            </el-table-column>
          </el-table>
        </section>

        <section v-else class="fbd-detail__sec" aria-labelledby="fbd-mov-title">
          <h4 id="fbd-mov-title" class="fbd-detail__h">{{ t('fbd.movements.title') }}</h4>
          <p class="fbd-detail__note">{{ t('fbd.movements.note') }}</p>
          <p v-if="coverage" class="fbd-detail__scope">
            <span class="fb-chip" :class="{ 'fb-chip--warn': coverageGap }">
              {{ t('fbd.coverage.range', { start: coverage.startDate ?? '—', end: coverage.endDate ?? '—' }) }}
              · {{ t('fbd.coverage.days', { covered: coverage.coveredDays, expected: coverage.expectedDays }) }}
            </span>
            <span v-if="coverage.missingDates.length > 0" class="fb-chip fb-chip--warn">{{ t('fbd.coverage.missing', { dates: coverage.missingDates.join(', ') }) }}</span>
          </p>
          <StateNotice
            v-if="shown.movementsTruncated"
            kind="partial"
            variant="banner"
            :title="t('fbd.movements.truncated', { shown: shown.movements.length, total: shown.totalMovementRows })"
            :detail="t('fbw.evidence.limit', { limit: FBD_MOVEMENT_ROWS_MAX })"
          />
          <p v-else class="fbd-detail__note">{{ t('fbd.movements.count', { total: shown.totalMovementRows }) }}</p>

          <template v-for="group in (['snapshotDay', 'afterSnapshot'] as const)" :key="group">
            <h5 class="fbd-detail__sub" :class="{ 'fbd-detail__sub--after': group === 'afterSnapshot' }">
              {{ group === 'snapshotDay' ? t('fbd.movements.snapshotDay') : t('fbd.movements.afterSnapshot') }}
              <small class="yfn-num">({{ movements[group].length }})</small>
            </h5>
            <p v-if="movements[group].length === 0" class="fbd-detail__empty">{{ t('fbd.movements.none') }}</p>
            <el-table v-else class="fb-table" :class="{ 'fbd-after': group === 'afterSnapshot' }" :data="movements[group]" row-key="rowKey" size="small" border max-height="360">
              <el-table-column :label="t('fbd.movements.date')" width="96">
                <template #default="{ row }"><span class="yfn-num">{{ row.reportDate }}</span></template>
              </el-table-column>
              <el-table-column :label="t('fbd.col.country')" width="64">
                <template #default="{ row }">{{ countryText(row.country) }}</template>
              </el-table-column>
              <el-table-column :label="t('fbd.col.disposition')" min-width="96">
                <template #default="{ row }">{{ dispositionText(row.disposition) }}</template>
              </el-table-column>
              <el-table-column :label="t('fbd.movements.event')" min-width="110">
                <template #default="{ row }">
                  <span v-if="row.eventType" class="fb-clip" :title="row.eventType">{{ row.eventType }}</span>
                  <ValueText v-else state="null" />
                </template>
              </el-table-column>
              <el-table-column :label="t('fbd.movements.quantity')" width="80" align="right">
                <template #default="{ row }"><QuantityCell :value="row.quantity" /></template>
              </el-table-column>
              <el-table-column :label="t('fbd.movements.center')" width="96">
                <template #default="{ row }">
                  <span v-if="row.fulfillmentCenter" :title="t('fbd.movements.centerHint')">{{ row.fulfillmentCenter }}</span>
                  <ValueText v-else state="null" />
                </template>
              </el-table-column>
              <el-table-column :label="t('fbd.movements.reference')" min-width="120">
                <template #default="{ row }"><IdText :value="row.referenceId" :label="t('fbd.movements.reference')" :max="18" icon-copy /></template>
              </el-table-column>
              <el-table-column :label="t('fbd.movements.reason')" min-width="90">
                <template #default="{ row }">
                  <span v-if="row.reason" class="fb-clip" :title="row.reason">{{ row.reason }}</span>
                  <ValueText v-else state="null" />
                </template>
              </el-table-column>
              <el-table-column :label="t('fbd.movements.reconciled')" width="80" align="right">
                <template #default="{ row }"><QuantityCell :value="row.reconciledQuantity" /></template>
              </el-table-column>
              <el-table-column :label="t('fbd.movements.unreconciled')" width="80" align="right">
                <template #default="{ row }"><QuantityCell :value="row.unreconciledQuantity" /></template>
              </el-table-column>
            </el-table>
          </template>
          <p class="fbd-detail__note">{{ t('fbd.movements.centerNote') }}</p>
        </section>
      </template>
    </DataState>
  </InspectorDrawer>
</template>

<style scoped>
.fbd-evidence-picks {
  display: inline-flex;
  flex-wrap: wrap;
  gap: 2px;
  margin-top: 4px;
  padding: 2px;
  border: 1px solid var(--yfn-border);
  border-radius: var(--yfn-radius-md);
  background: var(--yfn-seg-track);
  align-self: flex-start;
}

.fbd-evidence-picks button {
  height: 24px;
  padding: 0 10px;
  border: 0;
  border-radius: 3px;
  background: transparent;
  color: var(--yfn-tab-fg);
  font: inherit;
  font-size: var(--yfn-fs-sm);
  font-weight: var(--yfn-fw-semibold);
  cursor: pointer;
  transition: var(--yfn-transition-colors);
}

.fbd-evidence-picks button:hover {
  color: var(--yfn-text-primary);
}

.fbd-evidence-picks button[aria-pressed='true'] {
  color: var(--yfn-brand-600);
  background: var(--yfn-surface-panel);
  box-shadow: var(--yfn-seg-shadow);
}

.fbd-evidence-picks button:focus-visible {
  outline: 2px solid var(--yfn-brand-600);
  outline-offset: -2px;
}

.fbd-detail__scope > .fb-chip {
  max-width: 100%;
  white-space: normal;
  overflow-wrap: anywhere;
}

.fbd-detail__sec {
  min-width: 0;
  margin-top: 6px;
}
</style>

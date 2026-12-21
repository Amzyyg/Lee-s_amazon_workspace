<script setup lang="ts">
// Dense report table for ad groups, targets (keyword + automatic/product) and placements.
// Server sorts the whole scoped population; the bottom total row is the WHOLE scoped population (all pages).
// Targets carry page selection (tri-state), copy-able texts and drilldown/global entry points.
import { computed } from 'vue'
import { CAMPAIGN_METRICS, metricDef } from '../../../config/metrics'
import { t, type MessageKey } from '../../../i18n'
import type { CampaignTotals } from '../../../types/advertising'
import {
  REPORT_METRICS,
  type AdGroupReportRow,
  type DrillScope,
  type PlacementReportRow,
  type ReportKind,
  type CampaignAddress,
  type TargetCandidate,
  type TargetReportRow,
} from '../../../types/adsWorkflow'
import type { SortSpec } from '../../../types/common'
import type { Conversion } from '../../../types/currency'
import { formatDecimal } from '../../../utils/format'
import { autoTargetDisplayText, hasText, placementDisplayText } from '../adsFormat'
import DeliveryPill from '../components/DeliveryPill.vue'
import MatchChip from '../components/MatchChip.vue'
import MetricCell from '../components/MetricCell.vue'
import SortHead from '../components/SortHead.vue'
import CopyButton from '../../../components/value/CopyButton.vue'
import InfoTip from '../../../components/value/InfoTip.vue'
import TriCheck from '../components/TriCheck.vue'
import { targetCandidate, triState } from '../selection'
import { useTermTranslations } from '../../../composables/useTermTranslations'
import TranslationTools from '../components/TranslationTools.vue'
import CumulativeControls from './CumulativeControls.vue'
import CumulativeMetric from './CumulativeMetric.vue'
import { CUMULATIVE_METRICS, cumulativeRange, useCumulativeComparison, type CumulativePeriod, type ExtraPeriod } from './cumulativeComparison'

const props = withDefaults(
  defineProps<{
    kind: Exclude<ReportKind, 'searchTerms'>
    rows: unknown[]
    totals: CampaignTotals | null
    sort: SortSpec<string> | null
    scope: DrillScope | null
    selectedKeys?: ReadonlySet<string>
    /** Keyword global entry exists for manual campaigns only. */
    globalEnabled?: boolean
    activeGlobalKey?: string | null
    /** True while the held result is stale: translation is suppressed and the held texts are not requested. */
    translationDisabled?: boolean
    address?: CampaignAddress
    conversion?: Conversion | null
    comparisonReady?: boolean
    revision?: number
  }>(),
  { selectedKeys: () => new Set<string>(), globalEnabled: false, activeGlobalKey: null, translationDisabled: false, comparisonReady: false, revision: 0, conversion: null },
)

const emit = defineEmits<{
  sort: [value: SortSpec<string>]
  drillGroup: [adGroupId: string, adGroupName: string | null]
  drillTarget: [row: TargetReportRow]
  addTargets: [candidates: TargetCandidate[]]
  removeTargets: [keys: string[]]
  openGlobal: [row: TargetReportRow]
}>()

const groups = computed(() => (props.kind === 'adGroups' ? (props.rows as AdGroupReportRow[]) : []))
const targets = computed(() => (props.kind === 'targets' ? (props.rows as TargetReportRow[]) : []))

// Only keyword targets carry natural-language text; automatic/product targets and ASIN-only text are never translated.
const translation = useTermTranslations(() => {
  if (props.kind !== 'targets' || props.translationDisabled) return []
  return targets.value.filter(row => row.targetFamily === 'keyword').map(row => row.text)
})
const placements = computed(() => (props.kind === 'placements' ? (props.rows as PlacementReportRow[]) : []))
const total = computed(() => props.totals?.[0] ?? null)
const moreCurrencies = computed(() => (props.totals?.length ?? 0) > 1)

const label = (field: (typeof REPORT_METRICS)[number]): string => t(metricDef(CAMPAIGN_METRICS, field).labelKey)
const comparisonLabel = (field: (typeof CUMULATIVE_METRICS)[number]): string => field === 'adOrders' ? t('metric.orders') : label(field)
const hint = (field: (typeof REPORT_METRICS)[number]): string | undefined => {
  const key = metricDef(CAMPAIGN_METRICS, field).hintKey
  return key ? t(key) : undefined
}

// ---- target selection ----
const pageCandidates = computed(() => {
  const map = new Map<string, TargetCandidate>()
  for (const row of targets.value) {
    const candidate = targetCandidate(row)
    if (candidate && !map.has(candidate.key)) map.set(candidate.key, candidate)
  }
  return [...map.values()]
})
const pageKeys = computed(() => pageCandidates.value.map((c) => c.key))
const pageState = computed(() => triState(pageKeys.value, props.selectedKeys))

function onPage(select: boolean): void {
  if (select) emit('addTargets', pageCandidates.value)
  else emit('removeTargets', pageKeys.value)
}
function onRow(row: TargetReportRow, select: boolean): void {
  const candidate = targetCandidate(row)
  if (!candidate) return
  if (select) emit('addTargets', [candidate])
  else emit('removeTargets', [candidate.key])
}

const canDrillTarget = (row: TargetReportRow): boolean => hasText(row.adGroupId) && hasText(row.targetId)
const inScopeTarget = (row: TargetReportRow): boolean =>
  props.scope?.target != null && props.scope.adGroupId === row.adGroupId && props.scope.target.family === row.targetFamily && props.scope.target.id === row.targetId
const globalKey = (row: TargetReportRow): string => JSON.stringify([row.adGroupId, row.targetId])
const canGlobal = (row: TargetReportRow): boolean => row.targetFamily === 'keyword' && canDrillTarget(row)
// Automatic/product targets carry source codes as text; show them localized (display only, payloads stay raw).
const targetText = (row: TargetReportRow): string | null => (row.targetFamily === 'keyword' ? null : autoTargetDisplayText(row.text)) ?? row.text
const leadColumns = computed(() => cumulative.enabled.value && props.kind !== 'placements' ? 1 : props.kind === 'targets' ? 6 : 2)
const cumulative = useCumulativeComparison(() => {
  if (props.kind === 'placements' || !props.address || !props.comparisonReady || !props.conversion) return null
  return { kind: props.kind, address: props.address, appliedCurrency: props.conversion.applied,
    adGroupId: props.kind === 'targets' ? props.scope?.adGroupId ?? null : null, asin: null, aggregate: false,
    rowKeys: (props.rows as Array<AdGroupReportRow | TargetReportRow>).map(row => row.rowId), relatedCampaignIds: [], revision: props.revision }
})
const periodName = (period: CumulativePeriod) => t(`ads.cumulative.${period}` as MessageKey)
const periodDates = (period: CumulativePeriod) => {
  if (!props.address) return ''
  const range = cumulativeRange(props.address.startDate, props.address.endDate, period)
  return `${range.start} ~ ${range.end}`
}
</script>

<template>
  <TranslationTools v-if="kind === 'targets'" class="rt__tools" :translation="translation" :disabled="translationDisabled" />
  <CumulativeControls v-if="kind !== 'placements'" :enabled="cumulative.enabled.value" :plus14="cumulative.plus14.value" :plus21="cumulative.plus21.value"
    :loading="cumulative.request.phase.value === 'loading'" :error="cumulative.enabled.value && comparisonReady && !conversion ? t('ads.cumulative.noCurrency') : cumulative.request.phase.value === 'error' ? cumulative.request.error.value?.reason ?? cumulative.request.error.value?.message ?? '' : null"
    @update:enabled="cumulative.toggle" @update:plus14="cumulative.plus14.value = $event" @update:plus21="cumulative.plus21.value = $event" @retry="cumulative.request.retry" />
  <div class="ads-scroll" tabindex="0" :aria-label="t('ads.report.region')">
    <table class="ads-table" :class="{ 'ads-table--comparison': cumulative.enabled.value && kind !== 'placements' }">
      <thead>
        <tr>
          <template v-if="kind === 'adGroups'">
            <SortHead field="name" :label="t('ads.col.adGroup')" :sort="sort" textual :rowspan="cumulative.enabled.value ? 2 : 1" @sort="emit('sort', $event)" />
            <th v-if="!cumulative.enabled.value" scope="col">{{ t('ads.col.delivery') }}</th>
          </template>
          <template v-else-if="kind === 'placements'">
            <SortHead field="placement" :label="t('ads.col.placement')" :sort="sort" textual @sort="emit('sort', $event)" />
            <SortHead field="bidAdjustment" :label="t('ads.col.bidAdjustment')" :sort="sort" @sort="emit('sort', $event)" />
          </template>
          <template v-else>
            <th v-if="cumulative.enabled.value" scope="col" rowspan="2"><TriCheck :state="pageState" :disabled="pageKeys.length === 0" :label="pageState === 'all' ? t('ads.select.pageOff') : t('ads.select.pageOn')" @change="onPage" /> {{ t('ads.col.target') }}</th>
            <th v-else scope="col" class="rt__check"><TriCheck :state="pageState" :disabled="pageKeys.length === 0" :label="pageState === 'all' ? t('ads.select.pageOff') : t('ads.select.pageOn')" @change="onPage" /></th>
            <SortHead v-if="!cumulative.enabled.value" field="text" :label="t('ads.col.target')" :sort="sort" textual @sort="emit('sort', $event)" />
            <th v-if="!cumulative.enabled.value" scope="col">{{ t('ads.col.delivery') }}</th>
            <SortHead v-if="!cumulative.enabled.value" field="matchKind" :label="t('ads.col.matchType')" :sort="sort" textual @sort="emit('sort', $event)" />
            <SortHead v-if="!cumulative.enabled.value" field="adGroupName" :label="t('ads.col.adGroup')" :sort="sort" textual @sort="emit('sort', $event)" />
            <SortHead v-if="!cumulative.enabled.value" field="bid" :label="t('ads.col.bid')" :hint="t('ads.bid.hint')" :sort="sort" @sort="emit('sort', $event)" />
          </template>
          <template v-if="cumulative.enabled.value && kind !== 'placements'">
            <th v-for="period in cumulative.shown.value" :key="period" scope="colgroup" :colspan="CUMULATIVE_METRICS.length" class="ads-period-head ads-period-start" :title="periodDates(period)">{{ periodName(period) }} <small>{{ periodDates(period) }}</small></th>
          </template>
          <SortHead v-else v-for="field in REPORT_METRICS" :key="field" :field="field" :label="label(field)" :hint="hint(field)" :sort="sort" @sort="emit('sort', $event)" />
          <th v-if="kind === 'targets' && globalEnabled && !cumulative.enabled.value" scope="col" class="rt__global">{{ t('ads.col.global') }}</th>
        </tr>
        <tr v-if="cumulative.enabled.value && kind !== 'placements'">
          <template v-for="period in cumulative.shown.value" :key="period">
            <template v-for="(field, index) in CUMULATIVE_METRICS" :key="`${period}-${field}`">
              <SortHead v-if="period === 'selected'" :field="field" :label="comparisonLabel(field)" :title="field === 'adOrders' ? t('metric.adOrders') : undefined" :sort="sort" :class="{ 'ads-period-start': index === 0 }" @sort="emit('sort', $event)" />
              <th v-else scope="col" class="ads-num" :class="{ 'ads-period-start': index === 0 }" :title="field === 'adOrders' ? t('metric.adOrders') : undefined">{{ comparisonLabel(field) }}</th>
            </template>
          </template>
        </tr>
      </thead>

      <tbody v-if="kind === 'adGroups'">
        <tr v-for="row in groups" :key="row.rowId" :class="{ 'is-scope': scope !== null && scope.adGroupId === row.adGroupId }">
          <td>
            <button v-if="hasText(row.adGroupId)" type="button" class="ads-link-btn" :class="{ 'is-active': scope?.adGroupId === row.adGroupId }" :aria-current="scope?.adGroupId === row.adGroupId ? 'true' : undefined" :title="t('ads.drill.group')" @click="emit('drillGroup', row.adGroupId, row.name)">
              {{ row.name ?? `ID ${row.adGroupId}` }}
            </button>
            <template v-else>
              <span v-if="hasText(row.name)">{{ row.name }}</span><span v-else class="ads-dash">&mdash;</span>
              <span class="ads-chip ads-chip--warn" :title="t('ads.drill.noId')">{{ t('ads.drill.noIdShort') }}</span>
            </template>
            <code v-if="hasText(row.adGroupId)" class="ads-sub">ID {{ row.adGroupId }}</code>
          </td>
          <td v-if="!cumulative.enabled.value"><DeliveryPill :delivery="row.delivery" /></td>
          <template v-if="cumulative.enabled.value">
            <template v-for="period in cumulative.shown.value" :key="period">
              <td v-for="(field, index) in CUMULATIVE_METRICS" :key="`${period}-${field}`" class="ads-num" :class="{ 'ads-period-start': index === 0 }">
                <MetricCell v-if="period === 'selected'" :field="field" :metric="row.metrics[field]" />
                <CumulativeMetric v-else :cell="cumulative.cell(row.rowId, period as ExtraPeriod)" :field="field" />
              </td>
            </template>
          </template>
          <td v-else v-for="field in REPORT_METRICS" :key="field" class="ads-num"><MetricCell :field="field" :metric="row.metrics[field]" /></td>
        </tr>
      </tbody>

      <tbody v-else-if="kind === 'placements'">
        <tr v-for="row in placements" :key="row.rowId">
          <td><span v-if="hasText(row.placement)" :title="placementDisplayText(row.placement) !== row.placement ? row.placement : undefined">{{ placementDisplayText(row.placement) }}</span><span v-else class="ads-dash">&mdash;</span></td>
          <td class="ads-num">
            <span v-if="hasText(row.bidAdjustment.text)">{{ row.bidAdjustment.text }}</span>
            <span v-else-if="hasText(row.bidAdjustment.raw)" :title="t('ads.bidAdj.unitUnknown')">{{ row.bidAdjustment.raw }} <span class="ads-chip ads-chip--warn">?</span></span>
            <span v-else class="ads-dash">&mdash;</span>
          </td>
          <td v-for="field in REPORT_METRICS" :key="field" class="ads-num"><MetricCell :field="field" :metric="row.metrics[field]" /></td>
        </tr>
      </tbody>

      <tbody v-else>
        <tr v-for="row in targets" :key="row.rowId" :class="{ 'is-picked': targetCandidate(row) !== null && selectedKeys.has(targetCandidate(row)!.key), 'is-scope': inScopeTarget(row) }">
          <td v-if="!cumulative.enabled.value" class="rt__check">
            <TriCheck
              :state="targetCandidate(row) !== null && selectedKeys.has(targetCandidate(row)!.key) ? 'all' : 'none'"
              :disabled="targetCandidate(row) === null"
              :label="`${t('ads.select.target')}: ${targetText(row) ?? '—'}`"
              :title="targetCandidate(row) === null ? t('ads.select.targetBlocked') : !targetCandidate(row)!.simulatable ? t('ads.select.copyOnly') : undefined"
              @change="onRow(row, $event)"
            />
          </td>
          <td>
            <div class="ads-copyline">
              <TriCheck v-if="cumulative.enabled.value" :state="targetCandidate(row) !== null && selectedKeys.has(targetCandidate(row)!.key) ? 'all' : 'none'" :disabled="targetCandidate(row) === null" :label="`${t('ads.select.target')}: ${targetText(row) ?? '—'}`" :title="targetCandidate(row) === null ? t('ads.select.targetBlocked') : !targetCandidate(row)!.simulatable ? t('ads.select.copyOnly') : undefined" @change="onRow(row, $event)" />
              <button v-if="canDrillTarget(row)" type="button" class="ads-link-btn ads-copyline__text" :class="{ 'is-active': inScopeTarget(row) }" :aria-current="inScopeTarget(row) ? 'true' : undefined" :title="t('ads.drill.target')" @click="emit('drillTarget', row)">
                {{ targetText(row) ?? `ID ${row.targetId}` }}
              </button>
              <template v-else>
                <span v-if="hasText(row.text)" class="ads-wrap ads-copyline__text" :title="targetText(row) !== row.text ? (row.text ?? undefined) : undefined">{{ targetText(row) }}</span><span v-else class="ads-dash">&mdash;</span>
              </template>
              <CopyButton v-if="hasText(row.text)" :text="row.text" :label="targetText(row) ?? row.text" icon />
              <span v-if="!canDrillTarget(row)" class="ads-chip ads-chip--warn" :title="t('ads.drill.noId')">{{ t('ads.drill.noIdShort') }}</span>
              <button v-if="cumulative.enabled.value && globalEnabled && canGlobal(row)" type="button" class="ads-link-btn" :title="t('ads.global.openHint')" @click="emit('openGlobal', row)">{{ t('ads.global.open') }}</button>
            </div>
            <span class="ads-sub">{{ row.targetFamily === 'keyword' ? t('ads.family.keyword') : t('ads.family.productTarget') }}</span>
            <div v-if="row.targetFamily === 'keyword' && translation.text(row.text)" class="ads-sub ads-wrap" :aria-label="t('translate.chinese')">{{ translation.text(row.text) }}</div>
          </td>
          <td v-if="!cumulative.enabled.value"><DeliveryPill :delivery="row.delivery" /></td>
          <td v-if="!cumulative.enabled.value"><MatchChip :kind="row.matchKind" :label="row.matchLabel" :raw="row.matchType" /></td>
          <td v-if="!cumulative.enabled.value">
            <button v-if="hasText(row.adGroupId)" type="button" class="ads-link-btn" :title="t('ads.drill.group')" @click="emit('drillGroup', row.adGroupId, row.adGroupName)">
              {{ row.adGroupName ?? `ID ${row.adGroupId}` }}
            </button>
            <span v-else class="ads-dash">&mdash;</span>
          </td>
          <td v-if="!cumulative.enabled.value" class="ads-num"><span v-if="hasText(row.bid)" class="yfn-num">{{ formatDecimal(row.bid, 'currency') }}</span><span v-else class="ads-dash">&mdash;</span></td>
          <template v-if="cumulative.enabled.value">
            <template v-for="period in cumulative.shown.value" :key="period">
              <td v-for="(field, index) in CUMULATIVE_METRICS" :key="`${period}-${field}`" class="ads-num" :class="{ 'ads-period-start': index === 0 }">
                <MetricCell v-if="period === 'selected'" :field="field" :metric="row.metrics[field]" />
                <CumulativeMetric v-else :cell="cumulative.cell(row.rowId, period as ExtraPeriod)" :field="field" />
              </td>
            </template>
          </template>
          <td v-else v-for="field in REPORT_METRICS" :key="field" class="ads-num"><MetricCell :field="field" :metric="row.metrics[field]" /></td>
          <td v-if="globalEnabled && !cumulative.enabled.value" class="rt__global">
            <button v-if="canGlobal(row)" type="button" class="ads-link-btn" :class="{ 'is-active': activeGlobalKey === globalKey(row) }" :title="t('ads.global.openHint')" @click="emit('openGlobal', row)">{{ t('ads.global.open') }}</button>
            <span v-else class="ads-sub" :title="row.targetFamily !== 'keyword' ? t('ads.global.notKeyword') : t('ads.global.noId')">&mdash;</span>
          </td>
        </tr>
      </tbody>

      <tfoot v-if="rows.length > 0">
        <tr>
          <th :colspan="leadColumns" scope="row">
            {{ t('ads.total.title') }}
            <span class="ads-sub">{{ t('ads.total.reportHint') }}<template v-if="total?.currency"> · {{ total.currency }}</template></span>
            <span v-if="moreCurrencies" class="ads-sub">{{ t('ads.total.moreCurrencies') }}</span>
            <InfoTip v-if="cumulative.enabled.value" :text="t('ads.cumulative.pageTotals')" />
          </th>
          <template v-if="cumulative.enabled.value && kind !== 'placements'">
            <template v-for="period in cumulative.shown.value" :key="period">
              <td v-for="(field, index) in CUMULATIVE_METRICS" :key="`${period}-${field}`" class="ads-num" :class="{ 'ads-period-start': index === 0 }">
                <MetricCell v-if="period === 'selected' && total" :field="field" :metric="total.metrics[field]" />
                <span v-else class="ads-dash" :title="t('ads.cumulative.pageTotals')">&mdash;</span>
              </td>
            </template>
          </template>
          <template v-else>
            <td v-for="field in REPORT_METRICS" :key="field" class="ads-num"><MetricCell v-if="total" :field="field" :metric="total.metrics[field]" /><span v-else class="ads-dash">&mdash;</span></td>
          </template>
          <td v-if="kind === 'targets' && globalEnabled && !cumulative.enabled.value" class="rt__global" />
        </tr>
      </tfoot>
    </table>
    <p v-if="rows.length === 0" class="ads-empty">{{ t('ads.report.empty') }}</p>
  </div>
</template>

<style scoped>
.rt__check {
  width: 32px;
}

.rt__tools {
  padding: 4px var(--yfn-space-3) 0;
}
.ads-table .rt__global { position: sticky; right: 0; z-index: 2; min-width: 76px; white-space: nowrap; background: var(--yfn-table-row-bg); box-shadow: -1px 0 0 var(--yfn-table-border); }
.ads-table thead .rt__global { z-index: 4; background: var(--yfn-table-head-bg); }
.ads-table tbody tr:hover .rt__global { background: var(--yfn-table-hover-bg, var(--yfn-surface-sunken)); }
.ads-table tbody tr.is-picked .rt__global, .ads-table tbody tr.is-scope .rt__global { background: var(--yfn-brand-50); }
</style>

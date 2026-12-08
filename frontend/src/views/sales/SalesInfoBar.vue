<script setup lang="ts">
// Results panel head (two compact rows):
//   1. title bar + source + row count + completeness + data-as-of | display tools (highlight, scope & source, columns)
//   2. context: date range, comparison periods, conversion / unconfirmed notes, warnings, source coverage disclosure
// Everything that was shown stays reachable: the scope chips and the full provenance live in the "scope and source" popover;
// completeness, warnings and missing-field counts stay visible (a critical gap is never hidden).
import { computed } from 'vue'
import type { ScopeChip } from '../../components/layout/scope'
import ColumnGroupChooser from '../../components/table/ColumnGroupChooser.vue'
import TagBadge from '../../components/value/TagBadge.vue'
import { SALES_METRIC_GROUPS } from '../../config/metrics'
import { t } from '../../i18n'
import type { SalesQuery, SalesResponse } from '../../types/sales'
import { formatCount, formatTimestamp } from '../../utils/format'
import SourceCoveragePanel from './SourceCoveragePanel.vue'

const props = defineProps<{ applied: SalesQuery; data: SalesResponse | null; chips: ScopeChip[]; provisional: boolean; visibleGroups: string[]; highlight: boolean }>()
const emit = defineEmits<{ 'update:visibleGroups': [value: string[]]; 'update:highlight': [value: boolean] }>()

// The applied source is named in the head (the two sources are never merged); same localized names as the header tabs.
const sourceLabel = computed(() => t(props.applied.source === 'productAnalyzeMultiIndex' ? 'sales.source.productAnalyzeMultiIndex' : 'sales.source.salesAnalysis'))

const meta = computed(() => props.data)
const comparison = computed(() => props.data?.comparison ?? null)
const isIncomplete = computed(() => meta.value !== null && meta.value.completeness !== 'complete')
const tone = computed(() => (meta.value?.completeness === 'partial' ? 'warning' : 'neutral'))
// Currency presentation is stated by the server's conversion block only; a request alone never implies a conversion.
const requestedCurrency = computed(() => props.applied.displayCurrency)
const appliedCurrency = computed(() => props.data?.conversion?.applied ?? 'original')
const conversionNote = computed<{ tone: 'info' | 'warn'; text: string } | null>(() => {
  if (props.data === null) return null
  const conversion = props.data.conversion
  if (appliedCurrency.value !== 'original') {
    const asOf = conversion?.rateAsOf ?? null
    const rate = asOf !== null && /^\d{4}-\d{2}$/.test(asOf) ? asOf : formatTimestamp(asOf)
    const base = t('sales.currency.applied', { currency: appliedCurrency.value })
    const gap = conversion?.unavailableReason?.trim()
    if (gap) return { tone: 'warn', text: t('sales.currency.partial', { currency: appliedCurrency.value, reason: gap }) }
    return { tone: 'info', text: rate ? `${base} (${t('sales.currency.rate', { asOf: rate })})` : base }
  }
  if (requestedCurrency.value === 'original') return null
  const reason = conversion?.unavailableReason?.trim()
  return { tone: 'warn', text: reason ? t('sales.currency.notAppliedReason', { reason }) : t('sales.currency.notApplied') }
})
const unconfirmedNotes = computed(() => (props.data?.unconfirmed ?? []).map((key) => t(`sales.unconfirmed.${key}`)))

const completenessLabel = computed(() =>
  meta.value?.completeness === 'complete'
    ? t('provenance.complete')
    : meta.value?.completeness === 'partial'
      ? t('provenance.partial')
      : meta.value?.completeness === 'unavailable'
        ? t('provenance.unavailable')
        : '',
)
</script>

<template>
  <header class="sl-head">
    <div class="sl-head__main">
      <h2 class="sl-head__title">{{ t('sales.results') }}</h2>
      <span class="sl-chip sl-chip--on">{{ sourceLabel }}</span>
      <template v-if="meta">
        <span class="sl-head__fact"><span class="sl-info__k">{{ t('provenance.count') }}</span> <strong class="yfn-num">{{ formatCount(meta.count) ?? t('provenance.countUnavailable') }}</strong></span>
        <TagBadge v-if="isIncomplete" :tone="tone" :label="completenessLabel" />
      </template>
    </div>
    <span class="sl-info__tools">
      <el-checkbox class="sl-hl-toggle" :model-value="highlight" :title="t('sales.highlight.hint')" @update:model-value="emit('update:highlight', $event === true)">{{ t('sales.highlight.label') }}</el-checkbox>
      <ColumnGroupChooser :groups="SALES_METRIC_GROUPS" :model-value="visibleGroups" @update:model-value="emit('update:visibleGroups', $event)" />
    </span>
  </header>
  <div class="sl-info">
    <template v-if="comparison?.enabled">
      <span v-if="comparison.currentPeriod && comparison.previousPeriod" class="sl-chip sl-chip--info yfn-num">
        {{ t('scope.comparisonPeriods', { currentStart: comparison.currentPeriod.start, currentEnd: comparison.currentPeriod.end, previousStart: comparison.previousPeriod.start, previousEnd: comparison.previousPeriod.end }) }}
      </span>
      <span v-else class="sl-chip sl-chip--warn">{{ comparison.unavailableReason ?? t('scope.comparisonUnavailable') }}</span>
    </template>
    <el-popover v-if="meta && meta.warnings.length > 0" trigger="click" placement="bottom-start" :width="360">
      <template #reference><button type="button" class="sl-chip sl-chip--warn">{{ t('provenance.warnings', { count: meta.warnings.length }) }}</button></template>
      <ul class="sl-pop"><li v-for="(warning, index) in meta.warnings" :key="index">{{ warning }}</li></ul>
    </el-popover>
    <span v-if="conversionNote" class="sl-chip sl-chip--wrap" :class="conversionNote.tone === 'warn' ? 'sl-chip--warn' : 'sl-chip--info'" role="status">{{ conversionNote.text }}</span>
    <span v-for="note in unconfirmedNotes" :key="note" class="sl-chip sl-chip--wrap sl-chip--warn" role="status">{{ note }}</span>
    <SourceCoveragePanel :coverage="data?.sourceCoverage ?? null" />
  </div>
</template>

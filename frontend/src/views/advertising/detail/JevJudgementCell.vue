<script setup lang="ts">
// One JEV column cell of a search-term row. Aggregated rows pass EVERY exact spelling: the common label is shown only when
// every requested spelling really has a successful/gated label and all labels agree. One returned spelling out of several
// never looks common; missing/failed spellings stay explicitly listed instead of becoming "different conclusions".
// A read-only cache miss (status missing, no label) is "not judged yet" and only a real failed decision is a failure.
// A code-gated decision (missing title / empty measured data) is marked as a rule result and never looks like a model answer.

import { computed } from 'vue'
import { t, type MessageKey } from '../../../i18n'
import type { JevAttribution, JevDecision, JevLabel, JevTermResult, JevWindowEvidence } from '../../../types/jevJudgement'
import { summarizeJevCell } from './jevCell'

const props = defineProps<{
  kind: 'semantic' | 'data'
  terms: Array<string | null>
  results: Record<string, JevTermResult>
  attribution?: JevAttribution | null
}>()

const summary = computed(() => summarizeJevCell(props.terms, props.results, props.kind))
const hasTerm = computed(() => summary.value.requested.length > 0)
const labeledCount = computed(() => summary.value.entries.filter((entry) => entry.decision.label !== null).length)
const differsTitle = computed(() =>
  summary.value.entries.map((entry) => `${entry.term}: ${labelText(entry.decision.label)}`).join('\n'))
const differsLabels = computed(() =>
  summary.value.entries.map((entry) => labelText(entry.decision.label)).join(' / '))

const labelText = (label: JevLabel | null): string =>
  label === null ? t('jev.cell.notJudged') : t(`jev.label.${props.kind}.${label}` as MessageKey)
const statusText = (decision: JevDecision): string => {
  if (decision.origin === 'notAttempted') return t('jev.cell.notAttempted')
  if (decision.status === 'cached') return t('jev.cell.cached')
  if (decision.status === 'gated') return t('jev.cell.gated')
  if (decision.status === 'failed') return t('jev.cell.failed')
  return decision.status
}
// Inline confidence for ONE requested spelling with ONE real model decision only: never for null confidence, a code-gated
// rule result, several aggregated spellings or a missing entry (those keep their state text and the full details below).
const confidencePercent = (decision: JevDecision): string | null =>
  decision.confidence === null || decision.status === 'gated' ? null : `${(decision.confidence * 100).toFixed(0)}%`
const commonText = computed(() => {
  const label = labelText(summary.value.common)
  const only = summary.value.requested.length === 1 && summary.value.entries.length === 1 ? summary.value.entries[0]! : null
  const percent = only === null ? null : confidencePercent(only.decision)
  return percent === null ? label : `${label}(${percent})`
})
const probabilityText = (decision: JevDecision): string =>
  decision.probabilities === null
    ? '—'
    : Object.entries(decision.probabilities)
        .map(([label, value]) => `${labelText(label as JevLabel)} ${(value * 100).toFixed(0)}%`)
        .join(' · ')
const metric = (window: JevWindowEvidence, key: string): string => window.metrics?.[key] ?? '—'
const windowLabel = (key: string): string => t(`jev.window.${key}` as MessageKey)
const coverageText = (window: JevWindowEvidence): string =>
  `${t('jev.coverage', { covered: window.coverage.coveredDays, expected: window.coverage.expectedDays })}${
    window.coverage.missingDates.length > 0 ? ` · ${window.coverage.missingDates.join(', ')}` : ''
  }`
const cellClass = (label: JevLabel | null): string =>
  label === null ? 'jev__label' : `jev__label jev__label--${label}`
</script>

<template>
  <span v-if="!hasTerm || summary.status === 'empty' || summary.status === 'pending'" class="ads-dash"
    :title="t('jev.cell.notJudged')">&mdash;</span>
  <span v-else class="jev">
    <span v-if="summary.common" :class="cellClass(summary.common)" :title="commonText">{{ commonText }}</span>
    <span v-else-if="summary.status === 'notAttempted'" class="jev__label jev__label--mixed">
      {{ t('jev.cell.notAttempted') }}
    </span>
    <span v-else-if="summary.status === 'failed'" class="jev__label jev__label--mixed">
      {{ t('jev.cell.allFailed') }}
    </span>
    <span v-else-if="summary.differs" class="jev__label jev__label--mixed" :title="differsTitle">
      {{ t('jev.cell.differs') }}
    </span>
    <span v-else class="jev__label jev__label--mixed">
      {{ t('jev.cell.partial', { judged: labeledCount, total: summary.requested.length }) }}
    </span>
    <span v-if="summary.requested.length > 1" class="ads-sub">
      {{ t('jev.cell.spellings', { count: summary.requested.length }) }}
    </span>
    <span v-if="summary.pending.length > 0" class="ads-sub">
      {{ t('jev.cell.pending', { terms: summary.pending.join(' · ') }) }}
    </span>
    <span v-if="summary.unjudged.length > 0" class="ads-sub">
      {{ t('jev.cell.unjudged', { terms: summary.unjudged.join(' · ') }) }}
    </span>
    <span v-if="summary.failed.length > 0 && summary.status !== 'failed'" class="ads-sub">
      {{ t('jev.cell.failedTerms', { terms: summary.failed.join(' · ') }) }}
    </span>
    <span v-if="summary.differs" class="ads-sub">{{ differsLabels }}</span>

    <details class="jev__details">
      <summary :title="t('jev.details')">{{ t('jev.details') }}</summary>
      <div v-for="entry in summary.entries" :key="entry.term" class="jev__entry">
        <p class="jev__term"><code>{{ entry.term }}</code> · {{ labelText(entry.decision.label) }}
          <span v-if="statusText(entry.decision) !== 'judged'" class="ads-chip">{{ statusText(entry.decision) }}</span>
        </p>
        <dl class="jev__meta">
          <div><dt>{{ t('jev.detail.origin') }}</dt><dd>{{ entry.decision.origin ?? '—' }}</dd></div>
          <div><dt>{{ t('jev.detail.confidence') }}</dt>
            <dd class="yfn-num">{{ entry.decision.confidence === null ? '—' : entry.decision.confidence.toFixed(2) }}</dd></div>
          <div><dt>{{ t('jev.detail.probabilities') }}</dt><dd>{{ probabilityText(entry.decision) }}</dd></div>
          <div><dt>{{ t('jev.detail.model') }}</dt><dd>{{ entry.decision.requestedModel ?? '—' }}</dd></div>
          <div><dt>{{ t('jev.detail.returnedModel') }}</dt><dd>{{ entry.decision.returnedModel ?? '—' }}</dd></div>
          <div><dt>{{ t('jev.detail.judgedAt') }}</dt><dd class="yfn-num">{{ entry.decision.judgedAt ?? '—' }}</dd></div>
          <div v-if="entry.decision.usage"><dt>{{ t('jev.detail.usage') }}</dt>
            <dd class="yfn-num">{{ entry.decision.usage.inputTokens ?? '—' }} / {{ entry.decision.usage.outputTokens ?? '—' }}</dd></div>
          <div v-if="entry.decision.reason"><dt>{{ t('jev.detail.reason') }}</dt>
            <dd class="ads-wrap">{{ entry.decision.reason }}</dd></div>
        </dl>
        <table class="jev__windows">
          <thead>
            <tr>
              <th>{{ t('jev.window.period') }}</th>
              <th>{{ t('jev.window.metrics') }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="window in entry.result.windows" :key="`${entry.term}-${window.key}`">
              <th scope="row">
                <strong>{{ windowLabel(window.key) }}</strong>
                <span class="yfn-num">{{ window.start }} ~ {{ window.end }}</span>
                <span class="ads-sub">{{ coverageText(window) }}</span>
              </th>
              <td>
                <span v-if="window.metrics === null" class="ads-chip">{{ t(`jev.state.${window.state}` as MessageKey) }}</span>
                <template v-else>
                  <span v-if="window.state !== 'present'" class="ads-chip">{{ t(`jev.state.${window.state}` as MessageKey) }}</span>
                  <span class="yfn-num">{{ window.currency ?? '—' }}</span>
                  <span class="ads-sub">
                    {{ t('jev.metric.impressions') }} {{ metric(window, 'impressions') }} ·
                    {{ t('jev.metric.clicks') }} {{ metric(window, 'clicks') }} ·
                    {{ t('jev.metric.cost') }} {{ metric(window, 'cost') }} ·
                    {{ t('jev.metric.adOrders') }} {{ metric(window, 'adOrders') }} ·
                    {{ t('jev.metric.adSales') }} {{ metric(window, 'adSales') }} ·
                    {{ t('jev.metric.ctr') }} {{ metric(window, 'ctr') }} ·
                    {{ t('jev.metric.cvr') }} {{ metric(window, 'cvr') }} ·
                    {{ t('jev.metric.acos') }} {{ metric(window, 'acos') }} ·
                    {{ t('jev.metric.cpc') }} {{ metric(window, 'cpc') }} ·
                    {{ t('jev.metric.roas') }} {{ metric(window, 'roas') }}
                  </span>
                  <span v-if="window.currencyMixed" class="ads-chip ads-chip--warn">{{ t('jev.currencyMixed') }}</span>
                  <span v-if="window.currencyUnknown" class="ads-chip ads-chip--warn">{{ t('jev.currencyUnknown') }}</span>
                </template>
              </td>
            </tr>
          </tbody>
        </table>
        <p class="ads-sub">
          {{ t('jev.excluded', { other: entry.result.exclusions.otherAsinGroups, unknown: entry.result.exclusions.unknownAsinGroups }) }}
        </p>
      </div>
      <p v-if="attribution" class="ads-sub">
        {{ t('jev.mixedCounts', { groups: attribution.mixedAsinGroups, campaigns: attribution.mixedAsinCampaigns, other: attribution.otherAsinGroups, unknown: attribution.unknownAsinGroups }) }}
      </p>
      <p v-if="attribution?.mixedAsinWarning" class="ads-notice" role="note">{{ t('jev.mixed') }}</p>
      <p class="ads-sub">{{ t('jev.screening') }}</p>
    </details>
  </span>
</template>

<style scoped>
.jev {
  display: inline-flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 2px 4px;
  max-width: 100%;
}

.jev__label {
  padding: 0 6px;
  border: 1px solid var(--yfn-border-strong);
  border-radius: var(--yfn-radius-sm);
  font-size: var(--yfn-fs-sm);
  font-weight: var(--yfn-fw-medium);
  line-height: 18px;
  white-space: nowrap;
}

.jev__label--relevant,
.jev__label--conversionSupported {
  border-color: var(--yfn-success-600);
  background: var(--yfn-success-50);
}

.jev__label--irrelevant,
.jev__label--wasteRisk {
  border-color: var(--yfn-danger-600);
}

.jev__label--uncertain,
.jev__label--insufficientEvidence {
  border-style: dashed;
}

.jev__label--mixed {
  border-style: dotted;
}

.jev__details {
  flex-basis: 100%;
  font-size: var(--yfn-fs-xs);
}

/* Closed: the "details" toggle sits beside the single-line label; opened: it spans the cell for the evidence. */
.jev__details:not([open]) {
  flex-basis: auto;
}

.jev__details > summary {
  cursor: pointer;
  color: var(--yfn-brand-500);
}

.jev__entry {
  margin: 2px 0 var(--yfn-space-2);
}

.jev__term {
  margin: 2px 0;
  overflow-wrap: anywhere;
}

.jev__meta {
  display: flex;
  flex-wrap: wrap;
  gap: 0 var(--yfn-space-3);
  margin: 0;
}

.jev__meta > div {
  display: inline-flex;
  gap: 4px;
}

.jev__meta dt {
  color: var(--yfn-text-muted);
}

.jev__meta dd {
  margin: 0;
  overflow-wrap: anywhere;
}

.jev__windows {
  width: 100%;
  border-collapse: collapse;
  font-size: var(--yfn-fs-xs);
}

.jev__windows th,
.jev__windows td {
  padding: 1px 4px;
  border-bottom: 1px solid var(--yfn-border);
  text-align: left;
  vertical-align: top;
}
</style>

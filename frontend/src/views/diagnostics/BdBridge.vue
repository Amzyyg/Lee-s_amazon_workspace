<script setup lang="ts">
// Profit change bridge (endDate vs previous day). The chart is the server's exact arithmetic split
// baseline net profit + volume effect + unit-economics effect = current net profit (diverging bars from zero); it is
// labelled as an arithmetic scenario, never as a cost model. Observed GMV / ad spend / units changes sit beside it, and
// the unallocated residual is shown with BOTH formulas and the explicit statement that it is not an established COGS or
// platform fee. No fee or COGS figure is invented.
import { computed } from 'vue'
import { t } from '../../i18n'
import type { BdProfitBridge } from '../../types/businessDiagnostics'
import { changeView, evidenceText, fmt, fmtSigned, toNum, tx, type ValueKind } from './diagnosticsFormat'
import InfoTip from '../../components/value/InfoTip.vue'

const props = defineProps<{ bridge: BdProfitBridge; unit: string | null }>()

const lineOf = (code: string) => props.bridge.lines.find((line) => line.code === code) ?? null
const profitLine = computed(() => lineOf('netProfitDelta'))

const steps = computed(() => {
  const ue = props.bridge.unitEconomics
  const rows = [
    { key: 'baseline', label: t('bd.bridge.baseline'), value: profitLine.value?.change.previous ?? null, total: true },
    { key: 'volume', label: t('bd.bridge.volume'), value: ue.volumeEffect, total: false },
    { key: 'unit', label: t('bd.bridge.unit'), value: ue.unitEconomicsEffect, total: false },
    { key: 'current', label: t('bd.bridge.current'), value: profitLine.value?.change.current ?? null, total: true },
  ]
  const max = Math.max(1e-9, ...rows.map((row) => Math.abs(toNum(row.value) ?? 0)))
  return rows.map((row) => {
    const n = toNum(row.value)
    return { ...row, n, width: n === null ? 0 : (Math.abs(n) / max) * 50 }
  })
})

const observed = computed(() =>
  ['salesDelta', 'adSpendDelta', 'netProfitDelta', 'unitsDelta']
    .map(lineOf)
    .filter((line): line is NonNullable<typeof line> => line !== null)
    .map((line) => {
      const kind: ValueKind = line.code === 'unitsDelta' ? 'count' : 'money'
      return { line, kind, view: changeView(line.change, kind, line.code === 'adSpendDelta' ? 'neutral' : 'higherBetter') }
    }),
)

const perUnit = computed(() => {
  const ue = props.bridge.unitEconomics
  return [
    { key: 'realized', label: t('bd.bridge.realizedPerUnit'), change: ue.realizedSalesPerUnit, polarity: 'higherBetter' as const },
    { key: 'profit', label: t('bd.bridge.profitPerUnit'), change: ue.netProfitPerUnit, polarity: 'higherBetter' as const },
    { key: 'ad', label: t('bd.bridge.adPerUnit'), change: ue.adSpendPerUnit, polarity: 'neutral' as const },
  ].map((row) => ({ ...row, view: changeView(row.change, 'money', row.polarity) }))
})

const residual = computed(() => props.bridge.unallocatedResidual)
const confirmed = computed(() => props.bridge.convention.state === 'userConfirmed' && props.bridge.convention.netProfitIncludesAdSpend === true)
const money = (value: string | null): string => `${fmtSigned(value, 'money')}${props.unit && value !== null ? ` ${props.unit}` : ''}`
</script>

<template>
  <div class="bd-bridge">
    <p class="bd-muted">
      {{ t('bd.bridge.windows', { current: bridge.current.start === bridge.current.end ? bridge.current.start : t('bd.window.range', { start: bridge.current.start, end: bridge.current.end }), baseline: bridge.baseline.start === bridge.baseline.end ? bridge.baseline.start : t('bd.window.range', { start: bridge.baseline.start, end: bridge.baseline.end }) }) }}
      <span v-if="unit" class="bd-chip bd-chip--ghost">{{ unit }}</span>
    </p>
    <div class="bd-bridge__grid">
      <figure class="bd-bridge__chart">
        <figcaption class="bd-bridge__cap">
          {{ t('bd.bridge.chart') }}
          <span class="bd-chip bd-chip--arith">{{ tx('bd.bridge.kind.arithmeticScenario', 'arithmeticScenario') }}</span>
        </figcaption>
        <ul class="bd-div" role="list">
          <li v-for="step in steps" :key="step.key" class="bd-div__row" :class="{ 'bd-div__row--total': step.total }">
            <span class="bd-div__label">{{ step.label }}</span>
            <span class="bd-div__track" aria-hidden="true">
              <span
                v-if="step.n !== null"
                class="bd-div__fill"
                :class="step.n < 0 ? 'bd-div__fill--neg' : 'bd-div__fill--pos'"
                :style="step.n < 0 ? { right: '50%', width: `${step.width}%` } : { left: '50%', width: `${step.width}%` }"
              />
            </span>
            <span class="bd-div__value" :class="{ 'bd-loss': (step.n ?? 0) < 0 }">{{ step.total ? fmt(step.value, 'money') : money(step.value) }}</span>
          </li>
        </ul>
        <p class="bd-note">{{ bridge.unitEconomics.reconciled ? t('bd.bridge.reconciled') : t('bd.bridge.notReconciled') }}</p>
      </figure>

      <div class="bd-bridge__side">
        <h5 class="bd-subtitle">{{ t('bd.bridge.observed') }}</h5>
        <ul class="bd-kv">
          <li v-for="entry in observed" :key="entry.line.code" class="bd-kv__row">
            <span class="bd-kv__k">{{ tx(`bd.bridge.line.${entry.line.code}`, entry.line.label) }}</span>
            <span class="bd-kv__v" :class="`bd-tone--${entry.view.tone}`">{{ entry.view.delta }}<small v-if="entry.view.relative"> {{ entry.view.relative }}</small></span>
            <span class="bd-kv__sub">{{ fmt(entry.line.change.previous, entry.kind) }} → {{ fmt(entry.line.change.current, entry.kind) }}</span>
          </li>
        </ul>
        <h5 class="bd-subtitle">{{ t('bd.bridge.perUnit') }}</h5>
        <ul class="bd-kv">
          <li v-for="row in perUnit" :key="row.key" class="bd-kv__row">
            <span class="bd-kv__k">{{ row.label }}</span>
            <span class="bd-kv__v" :class="`bd-tone--${row.view.tone}`">{{ row.view.delta }}</span>
            <span class="bd-kv__sub">{{ fmt(row.change.previous, 'money') }} → {{ fmt(row.change.current, 'money') }}</span>
          </li>
        </ul>
      </div>
    </div>

    <!-- The residual only makes sense under the confirmed convention (net profit is final, ads and refunds included). An older
         response that does not confirm it gets no residual/scenario numbers: unavailable, never an assumed formula. -->
    <div v-if="confirmed" class="bd-residual">
      <p class="bd-residual__head">
        <strong>{{ t('bd.bridge.residual') }}</strong> <InfoTip :text="t('bd.bridge.residualReason')" />
        <span class="bd-residual__amt">{{ money(residual.amount) }}</span>
        <span class="bd-ev" :class="`bd-ev--${residual.evidenceState}`">{{ evidenceText(residual.evidenceState) }}</span>
      </p>
      <p class="bd-note">{{ t('bd.bridge.convention.confirmed') }}</p>
    </div>
    <p v-else class="bd-note bd-note--warn">{{ t('bd.bridge.unconfirmedUnavailable') }}</p>
  </div>
</template>

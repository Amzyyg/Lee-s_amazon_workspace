<script setup lang="ts">
// Profit evidence of the loss diagnosis: the five recent-7 vs previous-7 observations the backend returns (net profit,
// profit before ads, ad spend, realised sales per unit, refund amount). They are observed changes only: no cause is inferred
// from several of them moving together, and the untyped cost details are said to be untyped.
import { computed } from 'vue'
import { t } from '../../i18n'
import type { BdProfitDiagnosis } from '../../types/businessDiagnostics'
import { profitEvidenceRows } from './asinDiagnosis'
import { changeView, moneyText } from './diagnosticsFormat'

const props = defineProps<{ diagnosis: BdProfitDiagnosis | null; unit: string }>()
const emit = defineEmits<{ bridge: [] }>()

const rows = computed(() =>
  props.diagnosis === null
    ? []
    : profitEvidenceRows(props.diagnosis).map((row) => ({
        ...row,
        current: moneyText(row.change.current, null),
        previous: moneyText(row.change.previous, null),
        view: changeView(row.change, 'money', row.polarity === 'neutral' ? 'neutral' : 'higherBetter'),
      })),
)
const windows = computed(() => {
  const d = props.diagnosis
  if (d === null) return ''
  const range = (w: { start: string; end: string }): string => t('bd.window.range', { start: w.start, end: w.end })
  return t('bd.pe.windows', { current: range(d.window), baseline: range(d.baselineWindow) })
})
const arrow = (direction: string | null): string => (direction === 'up' ? '▲ ' : direction === 'down' ? '▼ ' : '')
</script>

<template>
  <div class="bd-pe" data-section="profit-evidence">
    <p v-if="diagnosis === null" class="bd-empty">{{ t('bd.pe.unavailable') }}</p>
    <template v-else>
      <p class="bd-muted">{{ windows }} · {{ unit }}</p>
      <div class="bd-matrix" role="table" :aria-label="t('bd.pe.title')">
        <div class="bd-matrix__row bd-matrix__row--head bd-pe__row" role="row">
          <span role="columnheader" class="bd-matrix__corner">{{ t('bd.pe.col.metric') }}</span>
          <span role="columnheader" class="bd-matrix__h">{{ t('bd.pe.col.current') }}</span>
          <span role="columnheader" class="bd-matrix__h">{{ t('bd.pe.col.previous') }}</span>
          <span role="columnheader" class="bd-matrix__h">{{ t('bd.pe.col.change') }}</span>
        </div>
        <div v-for="row in rows" :key="row.key" class="bd-matrix__row bd-pe__row" role="row">
          <span role="rowheader" class="bd-matrix__k">{{ row.label }}</span>
          <span role="cell" class="bd-matrix__v" :class="{ 'bd-loss': row.polarity === 'higherBetter' && (Number(row.change.current) || 0) < 0 }"><span v-if="row.polarity === 'higherBetter' && (Number(row.change.current) || 0) < 0" aria-hidden="true" class="bd-loss-glyph">⚠</span>{{ row.current }}</span>
          <span role="cell" class="bd-matrix__v bd-muted">{{ row.previous }}</span>
          <span role="cell" class="bd-matrix__v" :class="`bd-tone--${row.view.tone}`">
            <span v-if="arrow(row.view.direction)" aria-hidden="true">{{ arrow(row.view.direction) }}</span>{{ row.view.delta }}<small v-if="row.view.relative"> {{ row.view.relative }}</small><small v-else-if="row.view.note"> {{ row.view.note }}</small>
          </span>
        </div>
      </div>
      <div class="bd-pe__more"><el-button size="small" @click="emit('bridge')">{{ t('bd.pe.bridge') }}</el-button></div>
    </template>
  </div>
</template>

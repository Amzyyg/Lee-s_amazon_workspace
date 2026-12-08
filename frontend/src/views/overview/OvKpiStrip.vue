<script setup lang="ts">
// The four period measures are also the row selector for the daily plot / dated register.
// Values come straight from the full-scope totals of the response; the margin is the server's period profit / period GMV.
import MetricValue from '../../components/value/MetricValue.vue'
import { t } from '../../i18n'
import type { OverviewTotalsLine } from '../../types/overview'
import { KPI_DEFS, type KpiDef, type KpiKey } from './overviewMetrics'

const props = defineProps<{ line: OverviewTotalsLine | null; selected: KpiKey }>()

const emit = defineEmits<{ select: [key: KpiKey] }>()

function unitOf(def: KpiDef): string {
  if (def.money) return props.line?.currency ?? ''
  if (def.key === 'netMargin') return t('overview.metric.margin.unit')
  return ''
}
</script>

<template>
  <section class="ov-measures" aria-labelledby="ov-measures-title">
    <header class="ov-measures__head">
      <h3 id="ov-measures-title">{{ t('overview.ws.salesRegister') }}</h3>
      <p>{{ t('overview.ws.salesPick') }}</p>
    </header>
    <div class="ov-kpis" role="group" :aria-label="t('overview.kpi.region')">
      <button
        v-for="def in KPI_DEFS"
        :key="def.key"
        type="button"
        class="ov-kpi"
        :class="{ 'ov-kpi--on': selected === def.key }"
        :data-metric="def.key"
        :style="{ '--ov-kpi-color': `var(${def.colorToken})` }"
        :aria-pressed="selected === def.key"
        :title="def.hintKey ? t(def.hintKey) : t('overview.kpi.pick')"
        @click="emit('select', def.key)"
      >
        <span class="ov-kpi__label">{{ t(def.labelKey) }}</span>
        <span class="ov-kpi__value"><MetricValue :metric="line?.metrics[def.key]" :format="def.format" />
          <small v-if="unitOf(def)" class="ov-kpi__unit">{{ unitOf(def) }}</small>
        </span>
      </button>
    </div>
    <p class="ov-order-context">
      {{ t('overview.kpi.ordersContext') }}
      <strong class="ov-note__value"><MetricValue :metric="line?.metrics.orders" format="integer" /></strong>
    </p>
  </section>
</template>

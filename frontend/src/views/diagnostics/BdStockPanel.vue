<script setup lang="ts">
// Compact stock snapshot of one ASIN: three labelled quantities (available / inbound / reserved), the weighted daily sales
// with its formula in a "?" tooltip, the sellable days and the five aging buckets as bars. Counts and ratios are the
// server's own; a missing bucket stays unknown (never 0) and the ratios are never re-normalised to 100 %. The snapshot date
// is an Asia/Shanghai calendar date only. Source/region/denominator detail belongs to the data-quality panel, not to this view.
import { computed } from 'vue'
import { t } from '../../i18n'
import type { BdStock } from '../../types/businessDiagnostics'
import { buildAgingView, sellableText } from './asinDiagnosis'
import { fmt, shanghaiDate } from './diagnosticsFormat'
import InfoTip from '../../components/value/InfoTip.vue'

// `endDate` is accepted for the other module that embeds this panel; the panel itself no longer prints sales-cutoff prose.
// `showSnapshot=false` lets a host that already prints "库存与售罄" + the snapshot date in ONE header (the ASIN page) own that
// date; other hosts (Daily Review) keep the default, which renders the date in the panel's own top row.
const props = withDefaults(defineProps<{ stock: BdStock; endDate?: string; asin: string; showSnapshot?: boolean }>(), { endDate: undefined, showSnapshot: true })

const snapshot = computed(() => shanghaiDate(props.stock.asOf))
const sellable = computed(() => sellableText(props.stock))
const aging = computed(() => buildAgingView(props.stock.aging))
const formula = computed(() => t('bd.stock.formula'))

const flags = computed(() => {
  const out: Array<{ key: string; text: string; tone: string }> = []
  if (props.stock.lowStock) out.push({ key: 'low', text: t('bd.stock.flag.low'), tone: 'warn' })
  if (props.stock.slowStock) out.push({ key: 'slow', text: t('bd.stock.flag.slow'), tone: 'warn' })
  if (props.stock.noSalesWithStock) out.push({ key: 'noSales', text: t('bd.stock.flag.noSales'), tone: 'bad' })
  return out
})

/** The anomalies page only knows UK / EU as region filters; anything else stays the default (all). */
const anomalyLink = computed(() => {
  const region = props.stock.linkedAnomaly.parameters.region
  return {
    name: 'overview-anomalies',
    query: { tab: 'turnover', asin: props.asin, ...(region === 'UK' || region === 'EU' ? { region } : {}) },
  }
})
</script>

<template>
  <div class="bd-stock" data-section="stock">
    <div v-if="showSnapshot || flags.length > 0" class="bd-stock__top">
      <span class="bd-stock__flags">
        <span v-for="flag in flags" :key="flag.key" class="bd-chip" :class="`bd-chip--${flag.tone}`">{{ flag.text }}</span>
      </span>
      <span v-if="showSnapshot" class="bd-stock__asof" :class="{ 'bd-muted': snapshot === null }">{{ snapshot === null ? t('bd.stock.snapshotMissing') : t('bd.stock.snapshotDate', { date: snapshot }) }}</span>
    </div>

    <dl class="bd-stock__grid">
      <div class="bd-stock__cell">
        <dt>{{ t('bd.stock.available') }}</dt>
        <dd>{{ fmt(stock.available, 'count') }}</dd>
      </div>
      <div class="bd-stock__cell">
        <dt>{{ t('bd.stock.inbound') }}</dt>
        <dd :title="stock.inbound === null ? t('bd.asin.kpi.notReturned') : undefined">{{ fmt(stock.inbound, 'count') }}</dd>
      </div>
      <div class="bd-stock__cell">
        <dt>{{ t('bd.stock.reserved') }}</dt>
        <dd :title="stock.reserved === null ? t('bd.asin.kpi.notReturned') : undefined">{{ fmt(stock.reserved, 'count') }}</dd>
      </div>
      <div class="bd-stock__cell">
        <dt>
          {{ t('bd.stock.weighted') }}
          <el-tooltip :content="formula" placement="top">
            <button type="button" class="bd-help bd-help--sm" data-help="weighted" :aria-label="formula">?</button>
          </el-tooltip>
        </dt>
        <dd>{{ fmt(stock.weightedDailyUnits, 'count') }}</dd>
      </div>
      <div class="bd-stock__cell bd-stock__cell--hero">
        <dt>{{ t('bd.stock.sellable') }}</dt>
        <dd>{{ sellable }}</dd>
      </div>
    </dl>

    <section class="bd-aging" :aria-label="t('bd.stock.aging.title')" data-section="aging">
      <header class="bd-aging__head">
        <h4 class="bd-subtitle">{{ t('bd.stock.aging.title') }} <InfoTip v-if="aging.state !== 'absent'" :text="t('bd.stock.aging.denominator', { value: aging.denominator })" /></h4>
      </header>
      <ul v-if="aging.bars.length > 0" class="bd-aging__bars">
        <li v-for="bar in aging.bars" :key="bar.key" class="bd-aging__bar" :class="{ 'bd-aging__bar--missing': bar.missing }">
          <span class="bd-aging__label">{{ bar.label }}</span>
          <span class="bd-aging__track" aria-hidden="true"><span class="bd-aging__fill" :class="{ 'bd-aging__fill--over': bar.over }" :style="{ width: `${bar.fill}%` }" /></span>
          <span class="bd-aging__qty">{{ bar.quantity }}</span>
          <span class="bd-aging__ratio">{{ bar.ratioText }}</span>
        </li>
      </ul>
      <p v-for="(warning, index) in aging.warnings" :key="index" class="bd-banner bd-banner--warn" role="note">{{ warning }}</p>
    </section>

    <router-link class="bd-link" :to="anomalyLink">{{ t('bd.stock.link') }} →</router-link>
  </div>
</template>

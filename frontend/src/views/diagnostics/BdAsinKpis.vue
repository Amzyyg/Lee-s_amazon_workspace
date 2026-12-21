<script setup lang="ts">
// Exactly four merged KPI cards of the recent 7 days (net profit + margin, units + GMV, stock + sellable days with the three
// labelled quantities, ad spend + share of GMV). The cards carry numbers only: units and meanings live in the "?" tooltip
// (hover or keyboard focus), never as provenance prose. An unknown figure is the dash, never 0.
import { t } from '../../i18n'
import type { AsinKpi } from './asinDiagnosis'

defineProps<{ cards: readonly AsinKpi[] }>()
</script>

<template>
  <section class="bd-akpis" :aria-label="t('bd.asin.kpi.label')">
    <article v-for="card in cards" :key="card.key" class="bd-akpi" :class="`bd-akpi--${card.key}`" :data-kpi="card.key">
      <header class="bd-akpi__head">
        <h3 class="bd-akpi__label">{{ card.label }}</h3>
        <el-tooltip :content="card.tip" placement="top">
          <button type="button" class="bd-help" :aria-label="card.tip">?</button>
        </el-tooltip>
      </header>
      <p class="bd-akpi__value" :class="{ 'bd-akpi__value--loss': card.loss }">
        <span v-if="card.loss" aria-hidden="true" class="bd-loss-glyph">⚠</span><span class="bd-akpi__num">{{ card.main }}</span>
        <span v-if="card.unit" class="bd-akpi__unit">{{ card.unit }}</span>
        <span class="bd-akpi__suffix">{{ card.suffix }}</span>
      </p>
      <p v-if="card.helper" class="bd-akpi__helper">{{ card.helper }}</p>
      <dl v-if="card.rows.length > 0" class="bd-akpi__rows">
        <div v-for="row in card.rows" :key="row.key" class="bd-akpi__row">
          <dt>{{ row.label }}：</dt>
          <dd :title="row.title ?? undefined">{{ row.value }}</dd>
        </div>
      </dl>
    </article>
  </section>
</template>

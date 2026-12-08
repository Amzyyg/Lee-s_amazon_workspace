<script setup lang="ts">
// The seven aging KPIs, grouped into two analytical clusters: valuation figures (total inventory, selling inventory,
// transit value; independent definitions, never shown as additive parts of one bar) and age-exposure figures
// (>90d share & SKUs, >180d share & SKUs). A tile shows a figure only when complete: an incomplete money figure says
// "Incomplete" and discloses the known partial subtotal explicitly as such; an unavailable ratio or count says
// "Unavailable". A missing figure is never rendered as 0 and a partial subtotal is never rendered as the total.
import { computed } from 'vue'
import { t } from '../../i18n'
import type { AgingKpi, AgingKpiKey } from './agingModel'
import './aging.css'

const props = defineProps<{ kpis: AgingKpi[] }>()

const MONEY_KEYS: ReadonlySet<AgingKpiKey> = new Set<AgingKpiKey>(['inventoryValue', 'sellingValue', 'transitValue'])
const OVER90_KEYS: ReadonlySet<AgingKpiKey> = new Set<AgingKpiKey>(['over90Ratio', 'over90SkuCount'])
const OVER180_KEYS: ReadonlySet<AgingKpiKey> = new Set<AgingKpiKey>(['over180Ratio', 'over180SkuCount'])

const moneyKpis = computed(() => props.kpis.filter((kpi) => MONEY_KEYS.has(kpi.key)))
const over90Kpis = computed(() => props.kpis.filter((kpi) => OVER90_KEYS.has(kpi.key)))
const over180Kpis = computed(() => props.kpis.filter((kpi) => OVER180_KEYS.has(kpi.key)))
const hasGrouped = computed(() => moneyKpis.value.length > 0 || over90Kpis.value.length > 0 || over180Kpis.value.length > 0)
</script>

<template>
  <div v-if="hasGrouped" class="ag-kpi-groups" role="region" :aria-label="t('aging.section.kpi')">
    <div v-if="moneyKpis.length > 0" class="ag-kpi-group ag-kpi-group--money">
      <ul class="ag-kpis ag-kpis--money" :aria-label="t('aging.chart.value')">
        <li v-for="kpi in moneyKpis" :key="kpi.key" class="ag-kpi" :class="[`ag-kpi--${kpi.state}`, `ag-kpi--${kpi.key}`]">
          <span class="ag-kpi__label">{{ kpi.label }}</span>
          <span class="ag-kpi__value">
            <template v-if="kpi.state === 'ok'">
              <span class="yfn-num">{{ kpi.text }}</span>
              <span v-if="kpi.unit" class="ag-kpi__unit">{{ kpi.unit }}</span>
            </template>
            <template v-else>
              <span class="ag-kpi__state">{{ kpi.state === 'incomplete' ? t('aging.incomplete') : t('aging.unavailable') }}</span>
              <span v-if="kpi.unit && kpi.state === 'incomplete'" class="ag-kpi__unit">{{ kpi.unit }}</span>
            </template>
          </span>
          <span v-if="kpi.detail" class="ag-kpi__detail" :title="kpi.detail">{{ kpi.detail }}</span>
        </li>
      </ul>
    </div>

    <div v-if="over90Kpis.length > 0 || over180Kpis.length > 0" class="ag-kpi-group ag-kpi-group--exposure">
      <div v-if="over90Kpis.length > 0" class="ag-kpi-tier ag-kpi-tier--over90">
        <ul class="ag-kpis ag-kpis--pair" :aria-label="t('aging.kpi.over90Ratio')">
          <li v-for="kpi in over90Kpis" :key="kpi.key" class="ag-kpi" :class="[`ag-kpi--${kpi.state}`, `ag-kpi--${kpi.key}`]">
            <span class="ag-kpi__label">{{ kpi.label }}</span>
            <span class="ag-kpi__value">
              <template v-if="kpi.state === 'ok'">
                <span class="yfn-num">{{ kpi.text }}</span>
                <span v-if="kpi.unit" class="ag-kpi__unit">{{ kpi.unit }}</span>
              </template>
              <template v-else>
                <span class="ag-kpi__state">{{ kpi.state === 'incomplete' ? t('aging.incomplete') : t('aging.unavailable') }}</span>
                <span v-if="kpi.unit && kpi.state === 'incomplete'" class="ag-kpi__unit">{{ kpi.unit }}</span>
              </template>
            </span>
            <span v-if="kpi.detail" class="ag-kpi__detail" :title="kpi.detail">{{ kpi.detail }}</span>
          </li>
        </ul>
      </div>

      <div v-if="over180Kpis.length > 0" class="ag-kpi-tier ag-kpi-tier--over180">
        <ul class="ag-kpis ag-kpis--pair" :aria-label="t('aging.kpi.over180Ratio')">
          <li v-for="kpi in over180Kpis" :key="kpi.key" class="ag-kpi" :class="[`ag-kpi--${kpi.state}`, `ag-kpi--${kpi.key}`]">
            <span class="ag-kpi__label">{{ kpi.label }}</span>
            <span class="ag-kpi__value">
              <template v-if="kpi.state === 'ok'">
                <span class="yfn-num">{{ kpi.text }}</span>
                <span v-if="kpi.unit" class="ag-kpi__unit">{{ kpi.unit }}</span>
              </template>
              <template v-else>
                <span class="ag-kpi__state">{{ kpi.state === 'incomplete' ? t('aging.incomplete') : t('aging.unavailable') }}</span>
                <span v-if="kpi.unit && kpi.state === 'incomplete'" class="ag-kpi__unit">{{ kpi.unit }}</span>
              </template>
            </span>
            <span v-if="kpi.detail" class="ag-kpi__detail" :title="kpi.detail">{{ kpi.detail }}</span>
          </li>
        </ul>
      </div>
    </div>
  </div>
</template>

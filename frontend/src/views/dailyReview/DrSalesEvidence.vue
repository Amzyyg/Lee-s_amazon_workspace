<script setup lang="ts">
// Sales / price / reputation evidence of the ASIN reply: the daily series (with a small per-day column view of one
// chosen numeric column), the price recommendation matrix (undefined combinations stay "no rule defined" as sent by the
// server; no advice is invented), captured review and rating observations (no paid collection; a missing comparable
// rating pair is a source gap, never a decline). Any further table of the reply is shown generically, never dropped.
import { computed, ref, watch } from 'vue'
import { t } from '../../i18n'
import type { DrTable } from '../../types/dailyReview'
import type { DrBundle } from './drGraph'
import DrEvidenceTable from './DrEvidenceTable.vue'
import { cell, fmtUnit, isNumericUnit, tableAnchor, toNum } from './drFormat'

const props = defineProps<{ bundle: DrBundle; headingId: string }>()

const tables = computed(() => props.bundle.response.tables)
const byId = (id: string): DrTable | null => tables.value.find((table) => table.id === id) ?? null
const daily = computed(() => byId('daily'))
const matrix = computed(() => byId('price-matrix'))
const reviews = computed(() => byId('reviews'))
const ratings = computed(() => byId('ratings'))
const others = computed(() => tables.value.filter((table) => !['daily', 'price-matrix', 'reviews', 'ratings'].includes(table.id)))
const anchor = (id: string): string => tableAnchor(props.bundle.key, id)

const numericColumns = computed(() => daily.value?.columns.filter((column) => isNumericUnit(column.unit)) ?? [])
const chosen = ref<string>('')
watch(numericColumns, (columns) => {
  if (!columns.some((column) => column.key === chosen.value)) chosen.value = columns[0]?.key ?? ''
}, { immediate: true })
const chosenColumn = computed(() => numericColumns.value.find((column) => column.key === chosen.value) ?? null)
const bars = computed(() => {
  const table = daily.value
  const column = chosenColumn.value
  if (!table || !column) return []
  const values = table.rows.map((row) => toNum(cell(row, column.key)))
  const max = Math.max(0, ...values.filter((value): value is number => value !== null).map(Math.abs))
  return table.rows.map((row, index) => {
    const value = values[index] ?? null
    return { key: row.key, label: row.label, value, text: fmtUnit(cell(row, column.key), column.unit), height: value === null || max === 0 ? 0 : (Math.abs(value) / max) * 100, negative: value !== null && value < 0 }
  })
})
</script>

<template>
  <section class="dr-sales bd-panel" :aria-labelledby="headingId">
    <header class="bd-panel__head">
      <h3 :id="headingId" class="bd-panel__title">{{ t('dr.sales.title') }}</h3>
      <span class="bd-chip bd-chip--rule">{{ t('dr.sales.badge') }}</span>
    </header>

    <div v-if="daily" class="dr-sales__daily">
      <div v-if="bars.length > 0 && chosenColumn" class="dr-cols" :aria-label="t('dr.sales.dailyChart', { column: chosenColumn.label })" role="group">
        <label class="dr-cols__pick">
          <span class="bd-muted">{{ t('dr.sales.column') }}</span>
          <el-select v-model="chosen" size="small" class="dr-cols__select">
            <el-option v-for="column in numericColumns" :key="column.key" :value="column.key" :label="column.label" />
          </el-select>
        </label>
        <ol class="dr-cols__bars">
          <li v-for="bar in bars" :key="bar.key" class="dr-cols__bar" :title="`${bar.label}: ${bar.text}`">
            <span class="dr-cols__track" aria-hidden="true">
              <span v-if="bar.value !== null" class="dr-cols__fill" :class="{ 'dr-cols__fill--neg': bar.negative }" :style="{ height: `${bar.height}%` }" />
              <span v-else class="dr-cols__gap" />
            </span>
            <span class="dr-cols__date">{{ bar.label }}</span>
            <span class="yfn-sr-only">{{ bar.text }}</span>
          </li>
        </ol>
        <p class="bd-muted">{{ t('dr.sales.gapNote') }}</p>
      </div>
      <DrEvidenceTable :table="daily" :anchor-id="anchor('daily')" />
    </div>
    <p v-else class="bd-empty">{{ t('dr.sales.noDaily') }}</p>

    <div class="dr-sales__grid">
      <div>
        <DrEvidenceTable v-if="matrix" :table="matrix" :anchor-id="anchor('price-matrix')" variant="matrix" />
        <p v-else class="bd-empty">{{ t('dr.sales.noMatrix') }}</p>
        <p class="bd-muted">{{ t('dr.sales.matrixNote') }}</p>
      </div>
      <div>
        <DrEvidenceTable v-if="reviews" :table="reviews" :anchor-id="anchor('reviews')" />
        <p v-else class="bd-empty">{{ t('dr.sales.noReviews') }}</p>
        <DrEvidenceTable v-if="ratings" :table="ratings" :anchor-id="anchor('ratings')" />
        <p v-if="!ratings || ratings.rows.length === 0" class="bd-note">{{ t('dr.sales.noRatingPair') }}</p>
        <p class="bd-muted">{{ t('dr.sales.reputationNote') }}</p>
      </div>
    </div>

    <details v-if="others.length > 0" class="bd-disclosure" open>
      <summary>{{ t('dr.sales.others', { count: others.length }) }}</summary>
      <DrEvidenceTable v-for="table in others" :key="table.id" :table="table" :anchor-id="anchor(table.id)" />
    </details>
  </section>
</template>

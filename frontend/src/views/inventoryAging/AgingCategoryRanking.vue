<script setup lang="ts">
// Ranked >90-day category breakdown (replaces the >90-day category doughnut ring). Lists every returned category
// without collapsing into "Others", ordered by complete >90-day quantity descending while keeping incomplete category
// rows distinct at the bottom. Share percentages and inline bars appear only when every category quantity AND the
// scope's >90-day total (`summary.over90Quantity`) are complete and the total is positive. `knownValue` is never used
// as a substitute total or bar length, and `skuCount === 0` is shown as "0" while `skuCount === null` is "–".
import { computed } from 'vue'
import { t } from '../../i18n'
import type { AgingCategory, AgingMetric } from '../../types/inventoryAging'
import { formatCount } from '../../utils/format'
import { categoryDisplayName } from '../../utils/categoryLabel'
import { categoryLabel, formatPieces, formatShare, metricComplete } from './agingModel'
import './aging.css'

const props = defineProps<{
  categories: AgingCategory[]
  total: AgingMetric
}>()

interface CategoryRankRow {
  key: string
  label: string
  rawLabel: string
  unknown: boolean
  complete: boolean
  numericQuantity: number
  quantityText: string | null
  hint: string | null
  share: string | null
  barWidth: string | null
  skuText: string | null
}

function toNumeric(metric: AgingMetric): number {
  return metric.value === null ? Number.NaN : Number(metric.value)
}

const totalComplete = computed(() => metricComplete(props.total))
const totalNumber = computed(() => (totalComplete.value ? toNumeric(props.total) : Number.NaN))
const totalText = computed(() => (totalComplete.value && props.total.value !== null ? formatPieces(props.total.value) : null))

const allCategoriesComplete = computed(
  () => props.categories.length > 0 && props.categories.every((cat) => metricComplete(cat.quantity)),
)

/** Shares exist only when every category row and the >90-day scope total are complete and positive. */
const canShowShares = computed(
  () => totalComplete.value && allCategoriesComplete.value && Number.isFinite(totalNumber.value) && totalNumber.value > 0,
)

const missingCount = computed(() => {
  const catMissing = props.categories.filter((cat) => !metricComplete(cat.quantity)).length
  return catMissing + (totalComplete.value ? 0 : 1)
})

const stateNote = computed<string | null>(() => {
  if (props.categories.length === 0) {
    if (totalComplete.value && totalNumber.value === 0) return t('aging.category.empty')
    return t('aging.category.unavailable')
  }
  if (!totalComplete.value || !allCategoriesComplete.value) {
    return t('aging.category.partial', { count: missingCount.value })
  }
  if (totalNumber.value <= 0) {
    return t('aging.category.empty')
  }
  return null
})

const rows = computed<CategoryRankRow[]>(() => {
  const unit = t('aging.unit.pcs')
  const whole = totalNumber.value

  const mapped = props.categories.map((category, index) => {
    const complete = metricComplete(category.quantity)
    const num = complete ? toNumeric(category.quantity) : Number.NaN
    const quantityText = complete && category.quantity.value !== null ? formatPieces(category.quantity.value) : null
    const known = !complete ? formatPieces(category.quantity.knownValue) : null
    const hint = complete
      ? null
      : category.quantity.missingRows > 0 && known !== null
        ? t('aging.cell.knownOnly', {
            value: known,
            unit,
            rows: formatCount(category.quantity.missingRows) ?? category.quantity.missingRows,
          })
        : t('aging.kpi.sourceMissing')

    const share = canShowShares.value && complete ? formatShare(num, whole) : null
    const rawPct = canShowShares.value && complete && whole > 0 ? Math.min(100, Math.max(0, (num / whole) * 100)) : null
    const barWidth = rawPct === null ? null : `${rawPct.toFixed(1)}%`
    const skuText = category.skuCount === null ? null : (formatCount(category.skuCount) ?? String(category.skuCount))
    const unknown = category.categoryName === null && category.categoryCode === null

    const rawLabel = categoryLabel(category)
    return {
      key: `${category.categoryCode ?? ''}\u0000${category.categoryName ?? ''}\u0000${index}`,
      index,
      label: unknown ? rawLabel : categoryDisplayName(rawLabel),
      rawLabel,
      unknown,
      complete,
      numericQuantity: num,
      quantityText,
      hint,
      share,
      barWidth,
      skuText,
    }
  })

  // Rank complete categories by quantity descending; incomplete rows stay grouped below in source order.
  return mapped.sort((a, b) => {
    if (a.complete !== b.complete) return a.complete ? -1 : 1
    if (a.complete && b.complete) {
      const diff = b.numericQuantity - a.numericQuantity
      if (diff !== 0) return diff
    }
    return a.index - b.index
  })
})
</script>

<template>
  <div class="ag-cat">
    <div v-if="totalText !== null || stateNote !== null" class="ag-cat__meta">
      <span v-if="totalText !== null" class="ag-cat__total yfn-num">
        {{ t('aging.chart.total', { value: totalText, unit: t('aging.unit.pcs') }) }}
      </span>
      <p
        v-if="stateNote !== null"
        class="ag-cat__note"
        :class="{ 'ag-cat__note--warn': !totalComplete || !allCategoriesComplete }"
        role="status"
      >
        {{ stateNote }}
      </p>
    </div>

    <div v-if="rows.length > 0" class="ag-cat__scroll">
      <table class="ag-cat__tbl">
        <caption class="yfn-sr-only">{{ t('aging.chart.category') }}</caption>
        <thead>
          <tr>
            <th scope="col" class="ag-cat__col-name">{{ t('aging.chart.category') }}</th>
            <th scope="col" class="ag-num ag-cat__col-qty">{{ t('aging.unit.pcs') }}</th>
            <th v-if="canShowShares" scope="col" class="ag-num ag-cat__col-share">%</th>
            <th scope="col" class="ag-num ag-cat__col-sku">{{ t('aging.category.skuHead') }}</th>
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="row in rows"
            :key="row.key"
            class="ag-cat__row"
            :class="{ 'ag-cat__row--incomplete': !row.complete, 'ag-cat__row--unknown': row.unknown }"
          >
            <th scope="row" class="ag-cat__name">
              <span class="ag-cat__label" :title="row.rawLabel" :aria-label="row.rawLabel">{{ row.label }}</span>
            </th>

            <td class="ag-num ag-cat__qty">
              <span v-if="row.quantityText !== null" class="yfn-num">{{ row.quantityText }}</span>
              <span v-else class="ag-incomplete" :title="row.hint ?? undefined" tabindex="0">{{ t('aging.incomplete') }}</span>
            </td>

            <td v-if="canShowShares" class="ag-num ag-cat__share">
              <div class="ag-barcell ag-barcell--compact">
                <span class="ag-barcell__track" aria-hidden="true">
                  <span
                    v-if="row.barWidth !== null"
                    class="ag-barcell__fill ag-barcell__fill--cat"
                    :style="{ width: row.barWidth }"
                  />
                </span>
                <span class="ag-barcell__pct yfn-num">{{ row.share ?? '–' }}</span>
              </div>
            </td>

            <td class="ag-num ag-cat__sku yfn-num">{{ row.skuText ?? '–' }}</td>
          </tr>
        </tbody>
      </table>
    </div>
  </div>
</template>

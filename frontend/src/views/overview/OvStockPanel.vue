<script setup lang="ts" generic="K extends string">
// Source balances are the register rows, not components of a total. Inspect one field across
// the category buckets of THIS snapshot only; mixed/missing units cannot yield a quantity.
import { computed, ref } from 'vue'
import EChart from '../../components/metrics/EChart.vue'
import { useBreakpoint } from '../../composables/useBreakpoint'
import { t } from '../../i18n'
import type { OverviewStockPosition } from '../../types/overview'
import { formatCount } from '../../utils/format'
import OvBandHead from './OvBandHead.vue'
import OvBlockNotice from './OvBlockNotice.vue'
import {
  BAR_BOX_MAX_PX,
  barChartHeight,
  horizontalBarOption,
  stockBalanceBars,
  stockCategoryBars,
  tokenColor,
} from './overviewCharts'
import { reasonText, type BalanceDef } from './overviewMetrics'

const props = defineProps<{
  headingId: string
  kind: 'fba' | 'domestic'
  title: string
  hint: string
  position: OverviewStockPosition<K>
  balances: readonly BalanceDef<K>[]
  /** CSS custom property (overview.css) that carries this position's colour identity. */
  colorToken: string
}>()

const bp = useBreakpoint()
const color = computed(() => tokenColor(props.colorToken))
const display = ref<'register' | 'chart'>('register')
const categoryOpen = ref(false)

const unitsKnown = computed(() => props.position.unitState === 'single')
const balanceBars = computed(() => stockBalanceBars(props.balances, props.position.totals, color.value))
const anyBalanceKnown = computed(() => balanceBars.value.some((row) => row.value !== null))
const showsBalances = computed(() => props.position.state === 'available' && unitsKnown.value && anyBalanceKnown.value)
const unknownReason = computed(() => {
  if (!unitsKnown.value) return reasonText(props.position.unitReasonCode) ?? t('overview.stock.unitUnconfirmed')
  return t('overview.stock.balancesMissing')
})
const variants = computed(() =>
  props.position.unitState === 'mixed' && props.position.unitVariants !== null
    ? t('overview.stock.unitVariants', { count: props.position.unitVariants })
    : null,
)

const labelWidth = computed(() => (bp.below('sm') ? 110 : 170))
const balanceOption = computed(() => horizontalBarOption(balanceBars.value, labelWidth.value))
const balanceHeight = computed(() => `${barChartHeight(props.balances.length)}px`)

// By-category view: one picked balance across the category buckets of the same snapshot.
const picked = ref<string>('')
const balance = computed(() => (props.balances.some((def) => def.key === picked.value) ? picked.value : (props.balances[0]?.key ?? '')))
const balanceLabel = computed(() => {
  const def = props.balances.find((entry) => entry.key === balance.value)
  return def === undefined ? '' : t(def.labelKey)
})
const categoryBars = computed(() =>
  stockCategoryBars(props.position.byCategory, balance.value as K, balanceLabel.value, color.value),
)
const categoryOption = computed(() => horizontalBarOption(categoryBars.value, labelWidth.value))
const categoryHeight = computed(() => `${barChartHeight(categoryBars.value.length)}px`)
const categoryScrolls = computed(() => barChartHeight(categoryBars.value.length) > BAR_BOX_MAX_PX)
const rowsText = computed(() => {
  const count = formatCount(props.position.rows)
  return count === null ? null : t('overview.stock.rows', { count })
})

function inspectBalance(key: string): void {
  const alreadyOpen = categoryOpen.value && balance.value === key
  picked.value = key
  categoryOpen.value = !alreadyOpen
}

function onCategoryToggle(event: Event): void {
  categoryOpen.value = (event.currentTarget as HTMLDetailsElement).open
}
</script>

<template>
  <section
    class="ov-stock"
    :class="`ov-stock--${kind}`"
    :style="{ '--ov-stock-color': `var(${colorToken})` }"
    :aria-labelledby="headingId"
  >
    <OvBandHead
      :heading-id="headingId"
      :level="3"
      :title="title"
      :hint="hint"
      :source="`${position.source} \u00b7 ${position.dataset}`"
      :state="position.state"
      :as-of="position.asOf"
      :as-of-label="t('overview.asOf.snapshot')"
    />
    <OvBlockNotice
      :state="position.state"
      :reason="t('overview.stock.unavailable.detail')"
      :empty-title="t('overview.stock.empty.title')"
      :empty-detail="t('overview.stock.empty.detail')"
    />
    <template v-if="position.state === 'available'">
      <div class="ov-stock__toolbar">
        <h4>{{ t('overview.stock.aria', { position: title }) }}</h4>
        <span v-if="rowsText" class="ov-note">{{ rowsText }}</span>
        <div v-if="showsBalances" class="ov-display" role="group" :aria-label="t('overview.stock.aria', { position: title })">
          <button type="button" :aria-pressed="display === 'register'" @click="display = 'register'">{{ t('overview.ws.balanceRegister') }}</button>
          <button type="button" :aria-pressed="display === 'chart'" @click="display = 'chart'">{{ t('overview.ws.balancePlot') }}</button>
        </div>
      </div>
      <div v-if="!showsBalances" class="ov-unknown" role="status">
        <strong>{{ t('overview.stock.unknown.title') }}</strong>
        <p class="ov-unknown__detail">{{ unknownReason }}</p>
        <p v-if="variants" class="ov-unknown__detail">{{ variants }}</p>
      </div>

      <div v-if="display === 'register' || !showsBalances" class="ov-register-scroll" tabindex="0" role="region" :aria-label="t('overview.stock.aria', { position: title })">
        <table class="ov-register ov-balances">
          <caption class="yfn-sr-only">{{ t('overview.stock.aria', { position: title }) }}</caption>
          <thead><tr><th scope="col">{{ t('overview.stock.balancePick') }}</th><th scope="col">{{ t('overview.ws.balanceValue') }}</th></tr></thead>
          <tbody><tr v-for="row in balanceBars" :key="row.id" :data-balance="row.id" :class="{ 'ov-balances__selected': categoryOpen && row.id === balance }">
            <th scope="row">
              <button v-if="position.byCategory.length" type="button" class="ov-balance-pick"
                :aria-label="t('overview.stock.categoryAria', { position: title, balance: row.label })" :aria-controls="`${headingId}-categories`"
                :aria-expanded="categoryOpen && row.id === balance" @click="inspectBalance(row.id)">
                {{ row.label }} <span aria-hidden="true">›</span>
              </button>
              <template v-else>{{ row.label }}</template>
            </th>
            <td>{{ unitsKnown ? row.text : t('overview.value.unknown') }}</td>
          </tr></tbody>
        </table>
      </div>
      <EChart v-else :option="balanceOption" :height="balanceHeight" :label="t('overview.stock.aria', { position: title })" />
      <p class="ov-stock__note">{{ t('overview.ws.balanceNote') }}</p>

      <details v-if="position.byCategory.length > 0" :id="`${headingId}-categories`" class="ov-stock__cat" :open="categoryOpen" @toggle="onCategoryToggle">
        <summary>{{ t('overview.stock.byCategory') }} · {{ balanceLabel }}</summary>
        <div v-if="categoryOpen" class="ov-stock__detail">
          <label class="ov-field">
            <span class="ov-field__l">{{ t('overview.stock.balancePick') }}</span>
            <el-select :model-value="balance" size="small" class="ov-field__sel" :aria-label="t('overview.stock.balancePick')" @update:model-value="(value: string) => (picked = value)">
              <el-option v-for="def in balances" :key="def.key" :label="t(def.labelKey)" :value="def.key" />
            </el-select>
          </label>
          <div class="ov-scroll" :class="{ 'ov-scroll--on': categoryScrolls }" :tabindex="categoryScrolls ? 0 : undefined">
            <EChart :option="categoryOption" :height="categoryHeight" :label="t('overview.stock.categoryAria', { position: title, balance: balanceLabel })" />
          </div>
          <p class="ov-note">{{ t('overview.bucket.noteStock') }}</p>
        </div>
      </details>
    </template>
  </section>
</template>

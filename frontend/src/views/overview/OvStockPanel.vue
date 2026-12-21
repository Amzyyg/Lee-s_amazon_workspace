<script setup lang="ts" generic="K extends string">
// Source balances are the register rows, not components of a total. Inspect per-unit balances from
// byUnit or one field across byCategory of THIS snapshot only; mixed/missing units never sum quantities.
import { computed, ref } from 'vue'
import type { RouteLocationRaw } from 'vue-router'
import type { ReconciliationUnit } from '../../api/inventoryReconciliation'
import EChart from '../../components/metrics/EChart.vue'
import { useBreakpoint } from '../../composables/useBreakpoint'
import { t } from '../../i18n'
import type { MetricMap } from '../../types/common'
import type { OverviewStockPosition, OverviewStockUnit } from '../../types/overview'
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
import {
  formatReconQty,
  isPositiveQty,
  isZeroQty,
  parseUnitKey,
  reasonText,
  UNIT_KEY_ALL,
  unitKeyOf,
  type BalanceDef,
} from './overviewMetrics'

const props = defineProps<{
  headingId: string
  kind: 'fba' | 'domestic'
  title: string
  hint: string
  position: OverviewStockPosition<K>
  balances: readonly BalanceDef<K>[]
  /** CSS custom property (overview.css) that carries this position's colour identity. */
  colorToken: string
  selectedUnitKey?: string
  reconciliationUnit?: ReconciliationUnit | null
  inventoryLinks?: ReadonlyArray<{ label: string; to: RouteLocationRaw }>
}>()

const emit = defineEmits<{ 'update:selectedUnitKey': [value: string] }>()

const bp = useBreakpoint()
const color = computed(() => tokenColor(props.colorToken))
const display = ref<'register' | 'chart'>('register')
const categoryOpen = ref(false)
const localUnitKey = ref<string>('')

const unitBuckets = computed<OverviewStockUnit<K>[]>(() => {
  const real = props.position.byUnit.filter((b) => b.unit !== null)
  const missing = props.position.byUnit.filter((b) => b.unit === null)
  return [...real, ...missing]
})

const defaultUnitKey = computed(() => {
  const first = unitBuckets.value[0]
  return first !== undefined ? unitKeyOf(first.unit) : UNIT_KEY_ALL
})

const activeUnitKey = computed(() => {
  if (props.selectedUnitKey !== undefined && props.selectedUnitKey !== '') return props.selectedUnitKey
  if (localUnitKey.value !== '') return localUnitKey.value
  return defaultUnitKey.value
})

function selectUnit(key: string): void {
  localUnitKey.value = key
  emit('update:selectedUnitKey', key)
}

const parsedUnit = computed(() => parseUnitKey(activeUnitKey.value))

const activeUnitBucket = computed<OverviewStockUnit<K> | null>(() => {
  const p = parsedUnit.value
  if (p.kind === 'all') return null
  if (p.kind === 'missing') return props.position.byUnit.find((b) => b.unit === null) ?? null
  return props.position.byUnit.find((b) => b.unit === p.unit) ?? null
})

const unitAbsent = computed(() => parsedUnit.value.kind !== 'all' && activeUnitBucket.value === null)
const activeUnitLabel = computed(() => (parsedUnit.value.kind === 'unit' ? parsedUnit.value.unit : null))
const activeUnitState = computed(() =>
  parsedUnit.value.kind === 'all' ? props.position.unitState : (activeUnitBucket.value?.unitState ?? null),
)
const activeTotals = computed<MetricMap<K>>(() =>
  parsedUnit.value.kind === 'all' ? props.position.totals : (activeUnitBucket.value?.totals ?? {}),
)
const activeRowsCount = computed(() =>
  parsedUnit.value.kind === 'all' ? props.position.rows : (activeUnitBucket.value?.rows ?? null),
)
const missingBucket = computed(() => props.position.byUnit.find((b) => b.unit === null) ?? null)

const unitsKnown = computed(() => !unitAbsent.value && activeUnitState.value === 'single')
const balanceBars = computed(() => stockBalanceBars(props.balances, activeTotals.value, color.value))
const anyBalanceKnown = computed(() => balanceBars.value.some((row) => row.value !== null))
const showsBalances = computed(() => props.position.state === 'available' && unitsKnown.value && anyBalanceKnown.value)
const unknownReason = computed(() => {
  if (unitAbsent.value) {
    return parsedUnit.value.kind === 'unit'
      ? t('overview.stock.noUnitRows', { unit: parsedUnit.value.unit })
      : t('overview.stock.noMissingRows')
  }
  if (parsedUnit.value.kind === 'missing') {
    return t('overview.stock.unitMissingRows', { count: formatCount(activeRowsCount.value) ?? '0' })
  }
  if (!unitsKnown.value) return reasonText(props.position.unitReasonCode) ?? t('overview.stock.unitUnconfirmed')
  return t('overview.stock.balancesMissing')
})
const variants = computed(() =>
  parsedUnit.value.kind === 'all' && props.position.unitState === 'mixed' && props.position.unitVariants !== null
    ? t('overview.stock.unitVariants', { count: props.position.unitVariants })
    : null,
)

const labelWidth = computed(() => (bp.below('sm') ? 110 : 170))
const balanceOption = computed(() => horizontalBarOption(balanceBars.value, labelWidth.value))
const balanceHeight = computed(() => `${barChartHeight(props.balances.length)}px`)

const picked = ref<string>('')
const balance = computed(() => (props.balances.some((def) => def.key === picked.value) ? picked.value : (props.balances[0]?.key ?? '')))
const balanceLabel = computed(() => {
  const def = props.balances.find((entry) => entry.key === balance.value)
  return def === undefined ? '' : t(def.labelKey)
})
const defMap = computed(() => new Map(props.balances.map((d) => [d.key as string, d])))
const categoryBars = computed(() =>
  stockCategoryBars(props.position.byCategory, balance.value as K, balanceLabel.value, color.value),
)
const categoryOption = computed(() => horizontalBarOption(categoryBars.value, labelWidth.value))
const categoryHeight = computed(() => `${barChartHeight(categoryBars.value.length)}px`)
const categoryScrolls = computed(() => barChartHeight(categoryBars.value.length) > BAR_BOX_MAX_PX)
const rowsText = computed(() => {
  if (unitAbsent.value) return null
  const count = formatCount(activeRowsCount.value)
  if (count === null) return null
  if (parsedUnit.value.kind === 'unit') return t('overview.stock.unitRows', { unit: parsedUnit.value.unit, count })
  if (parsedUnit.value.kind === 'missing') return t('overview.stock.unitMissingRows', { count })
  return t('overview.stock.rows', { count })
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
      <div v-if="unitBuckets.length > 0 || (inventoryLinks && inventoryLinks.length > 0)" class="ov-stock__unitbar">
        <div v-if="unitBuckets.length > 0" class="ov-unit-pills" role="group" :aria-label="`${title} · ${t('overview.stock.unitBarLabel')}`">
          <button
            v-for="b in unitBuckets"
            :key="unitKeyOf(b.unit)"
            type="button"
            class="ov-unit-pill"
            :class="{ 'is-missing': b.unit === null }"
            :data-panel-unit="unitKeyOf(b.unit)"
            :aria-pressed="activeUnitKey === unitKeyOf(b.unit)"
            @click="selectUnit(unitKeyOf(b.unit))"
          >
            <span>{{ b.unit ?? t('overview.stock.unitMissing') }}</span>
            <small v-if="b.rows !== null">{{ formatCount(b.rows) }}</small>
          </button>
          <button
            type="button"
            class="ov-unit-pill"
            :data-panel-unit="UNIT_KEY_ALL"
            :aria-pressed="activeUnitKey === UNIT_KEY_ALL"
            @click="selectUnit(UNIT_KEY_ALL)"
          >
            {{ t('overview.stock.unitAll') }}
          </button>
        </div>
        <div v-if="inventoryLinks && inventoryLinks.length > 0" class="ov-stock__links">
          <RouterLink v-for="link in inventoryLinks" :key="link.label" :to="link.to" class="ov-link">
            {{ link.label }} <span aria-hidden="true">→</span>
          </RouterLink>
        </div>
      </div>

      <div class="ov-stock__toolbar">
        <h4>{{ t('overview.stock.aria', { position: title }) }}</h4>
        <span v-if="rowsText" class="ov-note">{{ rowsText }}</span>
        <div v-if="showsBalances" class="ov-display" role="group" :aria-label="t('overview.stock.aria', { position: title })">
          <button type="button" :aria-pressed="display === 'register'" @click="display = 'register'">{{ t('overview.ws.balanceRegister') }}</button>
          <button type="button" :aria-pressed="display === 'chart'" @click="display = 'chart'">{{ t('overview.ws.balancePlot') }}</button>
        </div>
      </div>
      <div v-if="!showsBalances" class="ov-unknown" role="status">
        <strong>{{ unitAbsent ? t('overview.stock.dashNoUnit') : t('overview.stock.unknown.title') }}</strong>
        <p class="ov-unknown__detail">{{ unknownReason }}</p>
        <p v-if="variants" class="ov-unknown__detail">{{ variants }}</p>
      </div>

      <div v-if="display === 'register' || !showsBalances" class="ov-register-scroll" tabindex="0" role="region" :aria-label="t('overview.stock.aria', { position: title })">
        <table class="ov-register ov-balances">
          <caption class="yfn-sr-only">{{ t('overview.stock.aria', { position: title }) }}</caption>
          <thead>
            <tr>
              <th scope="col">{{ t('overview.stock.balancePick') }}</th>
              <th scope="col" class="ov-col-num">{{ t('overview.ws.balanceValue') }}<template v-if="activeUnitLabel">（{{ activeUnitLabel }}）</template></th>
              <th scope="col" class="ov-col-hint">{{ t('overview.stock.balanceHintCol') }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="row in balanceBars" :key="row.id" :data-balance="row.id" :class="{ 'ov-balances__selected': categoryOpen && row.id === balance }">
              <th scope="row">
                <span class="ov-stage-dot" :class="`ov-stage-dot--${defMap.get(row.id)?.stageGroup ?? 'stock'}`" aria-hidden="true" />
                <button v-if="position.byCategory.length" type="button" class="ov-balance-pick"
                  :aria-label="t('overview.stock.categoryAria', { position: title, balance: row.label })" :aria-controls="`${headingId}-categories`"
                  :aria-expanded="categoryOpen && row.id === balance" @click="inspectBalance(row.id)">
                  {{ row.label }} <span aria-hidden="true">›</span>
                </button>
                <template v-else>{{ row.label }}</template>
              </th>
              <td class="ov-col-num">
                <span v-if="unitAbsent" class="ov-tag ov-tag--muted">{{ t('overview.stock.dashNoUnit') }}</span>
                <span v-else-if="!unitsKnown || row.value === null" class="ov-tag ov-tag--unknown">{{ t('overview.value.unknown') }}</span>
                <span v-else class="ov-qty-cell"><strong>{{ row.text }}</strong><small v-if="activeUnitLabel">{{ activeUnitLabel }}</small></span>
              </td>
              <td class="ov-col-hint">{{ defMap.get(row.id)?.hintKey ? t(defMap.get(row.id)!.hintKey!) : '' }}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <EChart v-else :option="balanceOption" :height="balanceHeight" :label="t('overview.stock.aria', { position: title })" />

      <div v-if="parsedUnit.kind === 'unit' && reconciliationUnit" class="ov-recon-inline">
        <div class="ov-recon-inline__head">
          <strong>同单位单据对账速览（{{ parsedUnit.unit }}）</strong>
          <span class="ov-tag ov-tag--info">{{ kind === 'domestic' ? '按账号与 SKU 核对已有订单' : '按授权仓核对已有货件' }}</span>
          <span class="ov-note">库存记录组数 {{ formatCount(reconciliationUnit.stockKeys) }}（无单据 {{ formatCount(reconciliationUnit.unmatchedKeys) }}）</span>
        </div>
        <div class="ov-recon-inline__kvs">
          <div class="ov-mini-kv">
            <span>{{ kind === 'domestic' ? 'ERP 采购订单' : 'ERP 在途' }}</span>
            <strong>{{ formatReconQty(reconciliationUnit.erpQuantity) ?? '未知' }}</strong>
          </div>
          <div class="ov-mini-kv">
            <span>{{ kind === 'domestic' ? '单据未交（观察）' : '活动货件未收' }}</span>
            <strong v-if="reconciliationUnit.observedQuantity === null" class="ov-txt-warn">未知</strong>
            <strong v-else-if="isZeroQty(reconciliationUnit.observedQuantity) && reconciliationUnit.evidenceRows > 0">0（确认为 0）</strong>
            <strong v-else>{{ formatReconQty(reconciliationUnit.observedQuantity) }}</strong>
          </div>
          <div v-if="kind === 'domestic'" class="ov-mini-kv">
            <span>已交未入库 / 已入库(历史)</span>
            <strong>{{ formatReconQty(reconciliationUnit.deliveredNotReceivedQuantity) ?? '未知' }} / {{ formatReconQty(reconciliationUnit.receivedQuantity) ?? '未知' }}</strong>
          </div>
          <div v-else class="ov-mini-kv">
            <span>货件待发 / 阶段待核 / 超收</span>
            <strong>{{ formatReconQty(reconciliationUnit.pendingShipment) ?? '未知' }} / {{ formatReconQty(reconciliationUnit.unknownStage) ?? '未知' }} / {{ isPositiveQty(reconciliationUnit.overReceived) ? `+${formatReconQty(reconciliationUnit.overReceived)}` : (formatReconQty(reconciliationUnit.overReceived) ?? '未知') }}</strong>
          </div>
          <div class="ov-mini-kv">
            <span>待核正差额 / 单据超出</span>
            <span>
              <strong :class="{ 'ov-txt-danger': isPositiveQty(reconciliationUnit.positiveGap) }">{{ formatReconQty(reconciliationUnit.positiveGap) ?? '未知' }}</strong>
              /
              <strong :class="{ 'ov-txt-purple': isPositiveQty(reconciliationUnit.excess) }">{{ isPositiveQty(reconciliationUnit.excess) ? `+${formatReconQty(reconciliationUnit.excess)}` : (formatReconQty(reconciliationUnit.excess) ?? '未知') }}</strong>
            </span>
          </div>
        </div>
      </div>

      <p v-if="parsedUnit.kind === 'unit' && missingBucket && (missingBucket.rows ?? 0) > 0" class="ov-stock__note ov-note--warn">
        {{ t('overview.stock.missingAside', { count: formatCount(missingBucket.rows) ?? '0', unit: parsedUnit.unit }) }}
      </p>
      <p class="ov-stock__note">{{ t('overview.ws.balanceNote') }}</p>

      <details v-if="position.byCategory.length > 0" :id="`${headingId}-categories`" class="ov-stock__cat" :open="categoryOpen" @toggle="onCategoryToggle">
        <summary>{{ t('overview.stock.byCategory') }} · {{ balanceLabel }}</summary>
        <div v-if="categoryOpen" class="ov-stock__detail">
          <p class="ov-note">{{ t('overview.stock.categoryIndependent') }}</p>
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

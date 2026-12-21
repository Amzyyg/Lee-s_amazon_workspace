<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { fmt } from './baFormat'
import BaBadge from './components/BaBadge.vue'
import BaChart from './components/BaChart.vue'
import BaNote from './components/BaNote.vue'
import {
  BREAKEVEN_LIGHT_META,
  buildSimCurveOption,
  buildUnitCostBarOption,
  type BreakevenLight,
  type BreakevenRow,
} from './tab-breakeven'

const props = defineProps<{
  rows: readonly BreakevenRow[]
  row: BreakevenRow | null
  commRate: number
  marginLine: number
  feedbackText?: string
}>()

const emit = defineEmits<{
  pick: [row: BreakevenRow]
}>()

const simPrice = ref(0)
const simTacos = ref(0)

const initTacos = computed(() => (props.row ? Number((props.row.tacosNow * 100).toFixed(1)) : 0))
const tacosMax = computed(() => Math.max(40, Math.ceil(initTacos.value + 2)))

watch(
  () => props.row,
  (next) => {
    simPrice.value = 0
    simTacos.value = next ? Number((next.tacosNow * 100).toFixed(1)) : 0
  },
  { immediate: true },
)

const selectOptions = computed(() => {
  const head = props.rows.slice(0, 60)
  if (props.row && !head.includes(props.row)) return [...head, props.row]
  return head
})

function onSelectChange(ev: Event): void {
  const val = (ev.target as HTMLSelectElement).value
  const found = props.rows.find((r) => `${r.sku}|${r.site}` === val)
  if (found) emit('pick', found)
}

function resetSim(): void {
  simPrice.value = 0
  simTacos.value = initTacos.value
}

const simOutcome = computed(() => {
  const r = props.row
  if (!r) return null
  const delta = simPrice.value / 100
  const newSales = r.sales * (1 + delta)
  const newProfit =
    r.profit +
    (newSales - r.sales) * (1 - props.commRate - r.vatFactor) -
    ((simTacos.value / 100) * newSales - r.ad)
  const newMargin = newSales > 0 ? newProfit / newSales : 0
  const newLight: BreakevenLight = newMargin >= props.marginLine ? 'healthy' : newMargin >= 0 ? 'thin' : 'loss'
  return {
    delta,
    newSales,
    newProfit,
    newMargin,
    lm: BREAKEVEN_LIGHT_META[newLight],
    priceLabel: `${simPrice.value > 0 ? '+' : ''}${simPrice.value}% (${fmt.cny(r.price * (1 + delta))})`,
    tacosLabel: `${simTacos.value.toFixed(1)}% (现 ${fmt.pct(r.tacosNow)})`,
  }
})
</script>

<template>
  <BaNote v-if="!row" text="当前筛选条件下没有在投广告商品可供试算。" />
  <div v-else>
    <div v-if="feedbackText" class="yfn-banner" style="margin-bottom: 8px">
      <span>{{ feedbackText }}</span>
    </div>

    <div class="yfn-toolbar-group" style="margin-bottom: 8px">
      <span class="yfn-note">当前试算单品</span>
      <select class="yfn-select" style="flex: 1 1 200px" :value="`${row.sku}|${row.site}`" @change="onSelectChange">
        <option v-for="r in selectOptions" :key="`${r.sku}|${r.site}`" :value="`${r.sku}|${r.site}`">
          {{ r.sku }}·{{ r.site }} [{{ BREAKEVEN_LIGHT_META[r.light].label }} 利{{ fmt.pct(r.margin) }}]
        </option>
      </select>
    </div>

    <template v-if="row.units > 0 && row.price > 0">
      <div v-if="!row.hasCost" class="yfn-banner" style="margin-bottom: 6px">
        缺成本：该 SKU 缺少采购/头程/FBA 成本，灰色段为未拆解成本。
      </div>
      <BaNote :text="`单件均价 ${fmt.cny(row.price)}（共 ${fmt.int(row.units)} 件）成本构成（元/件）：`" />
      <BaChart :option="(p) => buildUnitCostBarOption(row!, commRate, p)" height="108px" label="单件成本构成" />
    </template>

    <div class="yfn-mcard-grid" style="margin: 8px 0">
      <div class="yfn-mcard" style="padding: 7px 9px">
        <div class="yfn-note">最低售价(估算)·不投广告</div>
        <div class="yfn-mcard-title">{{ row.hasCost ? fmt.cny(row.minPriceNoAd) : '缺成本' }}</div>
      </div>
      <div class="yfn-mcard" style="padding: 7px 9px">
        <div class="yfn-note">最低售价(估算)·现广告占比(TACoS) {{ fmt.pct(row.tacosNow) }}</div>
        <div class="yfn-mcard-title" :class="{ 'yfn-num-neg': row.hasCost && row.adRatioTooHigh }">
          {{ !row.hasCost ? '缺成本' : row.adRatioTooHigh ? '广告占比过高' : fmt.cny(row.minPriceCurAd) }}
        </div>
      </div>
    </div>
    <BaNote text="最低售价按 15% 平台佣金 + 站点增值税率估算；成本只覆盖约 85% 的 SKU，正式版用财务口径替换" />

    <div v-if="simOutcome" class="yfn-mcard" style="margin-top: 8px">
      <div class="yfn-mcard-kv">
        <span class="yfn-note">售价变动（−30% ~ +30%，假设销量不变）</span>
        <span class="yfn-mono">{{ simOutcome.priceLabel }}</span>
      </div>
      <input v-model.number="simPrice" type="range" min="-30" max="30" step="1" style="width: 100%; accent-color: var(--yfn-brand-600)" />

      <div class="yfn-mcard-kv">
        <span class="yfn-note">目标广告占总销售 TACoS（0% ~ {{ tacosMax }}%）</span>
        <span class="yfn-mono">{{ simOutcome.tacosLabel }}</span>
      </div>
      <input v-model.number="simTacos" type="range" min="0" :max="tacosMax" step="0.5" style="width: 100%; accent-color: var(--yfn-brand-600)" />

      <div class="yfn-mcard-grid">
        <div class="yfn-mcard-kv"><span class="yfn-mcard-k">模拟销售</span><span class="yfn-mcard-v">{{ fmt.cny(simOutcome.newSales) }}</span></div>
        <div class="yfn-mcard-kv"><span class="yfn-mcard-k">模拟净利(估算)</span><span class="yfn-mcard-v" :class="simOutcome.newProfit >= 0 ? 'yfn-num-pos' : 'yfn-num-neg'">{{ fmt.cny(simOutcome.newProfit) }}</span></div>
        <div class="yfn-mcard-kv"><span class="yfn-mcard-k">模拟利润率(估算)</span><span class="yfn-mcard-v" :class="simOutcome.newProfit >= 0 ? 'yfn-num-pos' : 'yfn-num-neg'">{{ fmt.pct(simOutcome.newMargin) }}</span></div>
        <div class="yfn-mcard-kv"><span class="yfn-mcard-k">状态灯(估算)</span><BaBadge :text="`${simOutcome.lm.label} · ${simOutcome.lm.desc}`" :tone="simOutcome.lm.tone" /></div>
      </div>
      <button type="button" class="yfn-btn" style="align-self: flex-start" @click="resetSim">重置当前值</button>
      <BaNote text="估算净利随广告占总销售(TACoS)变化曲线（圆点 = 当前滑块位置）：" />
      <BaChart :option="(p) => buildSimCurveOption(row!, commRate, marginLine, simPrice, simTacos, p)" height="185px" label="利润试算曲线" />
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed as vueComputed, ref, watch } from 'vue'
import { fmt } from './baFormat'
import type { BaKpiItem, BaTableColumn } from './baUiTypes'
import BaActionsPanel from './components/BaActionsPanel.vue'
import BaAsinLinks from './components/BaAsinLinks.vue'
import BaBadge from './components/BaBadge.vue'
import BaCollapsible from './components/BaCollapsible.vue'
import BaDataTable from './components/BaDataTable.vue'
import BaKpiGrid from './components/BaKpiGrid.vue'
import BaVerdict from './components/BaVerdict.vue'
import type { BaTabProps } from './tabRegistry'
import DecompCharts from './DecompCharts.vue'
import {
  buildDecompActions,
  DECOMP_PART_META,
  type DecompComputed,
  type DecompRow,
} from './tab-decomp'

const props = defineProps<BaTabProps<DecompComputed, 'decomp'>>()

const detailOpen = ref(props.computed.isSkuDrill)

watch(
  () => props.computed.isSkuDrill,
  (isSku) => {
    if (isSku) detailOpen.value = true
  },
)

const winShort = vueComputed(() =>
  props.state.window === '3m' ? '近3月' : props.state.window === '12m' ? '近12月' : '近6月',
)
const winSpaced = vueComputed(() =>
  props.state.window === '3m' ? '近 3 月' : props.state.window === '12m' ? '近 12 月' : '近 6 月',
)

const delta = vueComputed(() => props.computed.cur - props.computed.prev)
const yoy = vueComputed(() => (props.computed.prev > 0 ? props.computed.cur / props.computed.prev - 1 : null))

const verdictText = vueComputed(() => {
  const res = props.computed
  const d = delta.value
  const posDrv = DECOMP_PART_META.map((pm) => ({
    label: pm.key === 'price' ? '提价' : pm.label,
    v: res.parts[pm.key],
  }))
    .filter((x) => x.v > 0)
    .sort((a, b) => b.v - a.v)
  const negDrv = DECOMP_PART_META.map((pm) => ({
    label: pm.key === 'price' ? '降价' : pm.label,
    v: res.parts[pm.key],
  }))
    .filter((x) => x.v < 0)
    .sort((a, b) => a.v - b.v)
  const posStr = posDrv.slice(0, 2).map((x) => `${x.label} ${fmt.signedWan(x.v)}`).join('、')
  const negStr = negDrv.slice(0, 2).map((x) => `${x.label} ${fmt.wan(x.v)}`).join('、')

  return d >= 0
    ? `${winSpaced.value}销售额同比净增 ${fmt.signedWan(d)}（${fmt.signedPct(yoy.value)}）：主要靠${posStr || '增量'}拉动${negStr ? `，同时被${negStr}抵消一部分。` : '。'}`
    : `${winSpaced.value}销售额同比减少 ${fmt.wan(d)}（${fmt.signedPct(yoy.value)}）：主要受${negStr || '减量'}拖累${posStr ? `，${posStr}对冲了部分跌幅。` : '。'}`
})

const verdictMeta = vueComputed(() => {
  const curWin = props.data.meta.windows.cur
  const range = curWin && curWin.length === 2 ? `（${curWin[0]}~${curWin[1]}）` : ''
  return `经营口径${range} · ${props.computed.scopeLabel}`
})

const kpis = vueComputed<BaKpiItem[]>(() => {
  const res = props.computed
  const d = delta.value
  const ordYoy = res.orders[0] > 0 ? res.orders[1] / res.orders[0] - 1 : null
  return [
    {
      label: `本期销售额(${winShort.value})`,
      value: fmt.wan(res.cur),
      sub: `去年同期 ${fmt.wan(res.prev)}`,
      tone: 'pos',
      statusWord: '本期',
    },
    {
      label: '销售额净变化',
      value: fmt.signedWan(d),
      sub: `同比 ${fmt.signedPct(yoy.value)}`,
      tone: d >= 0 ? 'pos' : 'neg',
      statusWord: d >= 0 ? '增长' : '下滑',
    },
    {
      label: '总订单数',
      value: fmt.int(res.orders[1]),
      sub: `去年 ${fmt.int(res.orders[0])} (${fmt.signedPct(ordYoy)})`,
      tone: res.orders[1] >= res.orders[0] ? 'pos' : 'neg',
      statusWord: res.orders[1] >= res.orders[0] ? '单增' : '单减',
    },
    {
      label: '广告单 / 自然单',
      value: `${fmt.int(res.adOrders[1])} / ${fmt.int(res.organicOrders[1])}`,
      sub: `去年 ${fmt.int(res.adOrders[0])} / ${fmt.int(res.organicOrders[0])}`,
    },
  ]
})

const actions = vueComputed(() => buildDecompActions(props.computed, props.go))
const countText = vueComputed(
  () => `共展示前 ${props.computed.top20.length} 条（总计 ${fmt.int(props.computed.totalRows)} 条）`,
)

const columns: ReadonlyArray<BaTableColumn<DecompRow>> = [
  { key: 'sku', label: 'SKU', sortable: true },
  { key: 'site', label: '站点', align: 'center', sortable: true },
  { key: 'asins', label: 'ASIN' },
  { key: 'prev', label: '去年同期', align: 'right', sortable: true, format: (v) => fmt.cny(v as number) },
  { key: 'cur', label: '本期销售', align: 'right', sortable: true, format: (v) => fmt.cny(v as number) },
  { key: 'delta', label: '销售变化', align: 'right', sortable: true, format: (v) => fmt.signedCny(v as number) },
  { key: 'reason', label: '主因', align: 'center', sortable: true },
  { key: 'reasonVal', label: '主因影响额', align: 'right', sortable: true, format: (v) => fmt.signedCny(v as number) },
]
</script>

<template>
  <div style="display: flex; flex-direction: column; gap: inherit; min-width: 0">
    <BaVerdict
      :text="verdictText"
      :tone="delta >= 0 ? 'pos' : 'neg'"
      :status-text="delta >= 0 ? '同比净增' : '同比下滑'"
      :meta="verdictMeta"
    />

    <div v-if="computed.isDrilled" class="yfn-banner">
      <span>当前下钻范围：{{ computed.scopeLabel }}</span>
      <button type="button" class="yfn-btn" @click="go('decomp', {})">返回全部范围</button>
    </div>

    <BaKpiGrid :items="kpis" />

    <DecompCharts :computed="computed" :win-short="winShort" :is-mobile="isMobile" :go="go" />

    <BaActionsPanel :items="actions" />

    <BaCollapsible
      v-model:open="detailOpen"
      title="贡献排行 Top 20 明细清单（点行下钻单品）"
      :count-text="countText"
    >
      <BaDataTable
        :columns="columns"
        :rows="computed.top20"
        :page-size="20"
        :sort="{ key: 'absDelta', dir: 'desc' }"
        :is-mobile="isMobile"
        row-clickable
        @row-click="(r) => go('decomp', { sku: r.sku, site: r.site })"
      >
        <template #cell="{ col, row, formatted }">
          <BaAsinLinks
            v-if="col.key === 'asins'"
            :asins="row.asins"
            :max-show="2"
            @pick="(a) => go('pareto', { q: a })"
          />
          <span v-else-if="col.key === 'delta'" :class="row.delta >= 0 ? 'yfn-num-pos' : 'yfn-num-neg'">
            {{ fmt.signedCny(row.delta) }}
          </span>
          <BaBadge
            v-else-if="col.key === 'reason'"
            :text="row.reason"
            :tone="row.reasonVal >= 0 ? 'pos' : 'neg'"
          />
          <template v-else>{{ formatted }}</template>
        </template>
      </BaDataTable>
    </BaCollapsible>
  </div>
</template>

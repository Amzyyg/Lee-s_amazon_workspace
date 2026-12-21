<script setup lang="ts">
import { computed as vueComputed, ref, watch } from 'vue'
import { fmt } from './baFormat'
import type { BaKpiItem } from './baUiTypes'
import BaKpiGrid from './components/BaKpiGrid.vue'
import BaVerdict from './components/BaVerdict.vue'
import type { BaTabProps } from './tabRegistry'
import ParetoCharts from './ParetoCharts.vue'
import ParetoDetailSection from './ParetoDetailSection.vue'
import {
  buildParetoActions,
  formatMonthSpanShort,
  type ParetoClass,
  type ParetoComputed,
  type ParetoFilterPatch,
  type ParetoLossCause,
} from './tab-pareto'

const props = defineProps<BaTabProps<ParetoComputed, 'pareto'>>()

const detailSectionRef = ref<InstanceType<typeof ParetoDetailSection> | null>(null)
const filterCls = ref<ParetoClass | null>(null)
const filterProf = ref<'pos' | 'neg' | null>(null)
const filterCauses = ref<ParetoLossCause[]>([])
const filterFlag = ref<'clearance' | 'hidden' | null>(null)
const pinnedQ = ref(props.state.params.q ?? '')

watch(
  () => props.state.params.q,
  (q) => {
    pinnedQ.value = q ?? ''
  },
)

watch(
  () => [props.state.site, props.state.params.manager] as const,
  () => {
    filterCls.value = null
    filterProf.value = null
    filterCauses.value = []
    filterFlag.value = null
  },
)

const shortSpan = vueComputed(() => formatMonthSpanShort(props.computed.clearanceMonths))

const verdictText = vueComputed(() => {
  const res = props.computed
  if (res.items.length === 0) return '当前筛选条件下暂无近 12 个月商品销售数据。'
  const aShare = res.totalSales > 0 ? res.summary.A.sales / res.totalSales : 0
  const cAlways = res.items.filter((it) => it.cls === 'C' && it.cause === '怎么都亏').length
  const cTail =
    res.summary.C.loss > 0
      ? `但 C 类长尾有 ${res.summary.C.loss} 个在亏（${cAlways} 个怎么都亏），`
      : 'C 类长尾无亏损商品，'
  return (
    `前 ${res.summary.A.count} 个 A 类主力撑起 ${fmt.pct(aShare, 0)} 销售（${fmt.wan(res.summary.A.sales)}）` +
    `并赚回 ${fmt.wan(res.summary.A.profit)}；${cTail}共有 ${res.summary.clearance} 条站点记录连续 3 月净亏待清仓。`
  )
})

const verdictStatus = vueComputed(() => {
  const res = props.computed
  if (res.totalProfit < 0) return '整体亏损'
  return res.summary.C.loss > 0 ? '主力赚钱 · 长尾失血' : '主力赚钱'
})

const verdictMeta = vueComputed(() => {
  const win = props.data.meta.windows.pareto_12m
  const range = win && win.length === 2 ? ` ${win[0]}~${win[1]}` : ''
  return `经营口径（近 12 个月${range} · ASIN 维度）`
})

function applyQuickFilter(patch: ParetoFilterPatch): void {
  filterCls.value = patch.cls ?? null
  filterProf.value = patch.prof ?? null
  filterCauses.value = patch.causes ? [...patch.causes] : []
  filterFlag.value = patch.flag ?? null
  pinnedQ.value = ''
  if (props.state.params.q) props.setParams({ q: null })
  detailSectionRef.value?.openAndScroll()
}

function resetAllFilters(): void {
  filterCls.value = null
  filterProf.value = null
  filterCauses.value = []
  filterFlag.value = null
  pinnedQ.value = ''
  if (props.state.params.q) props.setParams({ q: null })
}

function onCausePick(cause: ParetoLossCause, cls: ParetoClass | null): void {
  if (filterCauses.value.length === 1 && filterCauses.value[0] === cause) {
    applyQuickFilter({})
  } else {
    applyQuickFilter({ cls, prof: 'neg', causes: [cause] })
  }
}

function onManagerChange(ev: Event): void {
  const val = (ev.target as HTMLSelectElement).value
  props.setParams({ manager: val || null })
}

const kpis = vueComputed<BaKpiItem[]>(() => {
  const res = props.computed
  const totalLossCnt = res.summary.A.loss + res.summary.B.loss + res.summary.C.loss
  const list: BaKpiItem[] = [
    {
      label: '近 12 月销售额',
      value: fmt.wan(res.totalSales),
      sub: `共 ${fmt.int(res.items.length)} 个 ASIN · 前 ${res.n50} 个占 50%`,
      tone: 'pos',
      statusWord: '主力集中',
    },
    {
      label: 'ERP 净利润',
      value: fmt.wan(res.totalProfit),
      sub: `利润率 ${fmt.pct(res.totalSales > 0 ? res.totalProfit / res.totalSales : null)} · Top3占 ${fmt.pct(res.top3Share, 0)}`,
      tone: res.totalProfit >= 0 ? 'pos' : 'neg',
      statusWord: res.totalProfit >= 0 ? '赚钱' : '亏损',
    },
    {
      label: '清仓候选(站×品)',
      value: `${fmt.int(res.summary.clearance)} 条`,
      sub: `数据不全 ${fmt.int(res.summary.incomplete)} 条 · 点击筛选`,
      tone: res.summary.clearance > 0 ? 'neg' : 'pos',
      statusWord: res.summary.clearance > 0 ? '待清仓' : '无',
      selected: filterFlag.value === 'clearance',
      onClick: () => applyQuickFilter({ flag: filterFlag.value === 'clearance' ? null : 'clearance' }),
    },
  ]
  if (res.site === 'ALL') {
    list.push({
      label: '整体赚此站亏',
      value: fmt.wan(res.summary.hiddenLoss),
      sub: `${res.hiddenAsinCount} 品 / ${res.hiddenSiteCount} 站 · 点击筛选`,
      tone: res.summary.hiddenLoss < 0 ? 'neg' : 'pos',
      statusWord: res.summary.hiddenLoss < 0 ? '单站失血' : '正常',
      selected: filterFlag.value === 'hidden',
      onClick: () => applyQuickFilter({ flag: filterFlag.value === 'hidden' ? null : 'hidden' }),
    })
  } else {
    list.push({
      label: '亏损商品数',
      value: `${totalLossCnt} 个`,
      sub: `A亏 ${res.summary.A.loss} / B亏 ${res.summary.B.loss} / C亏 ${res.summary.C.loss}`,
      tone: totalLossCnt > 0 ? 'warn' : 'pos',
      statusWord: totalLossCnt > 0 ? '长尾亏' : '全盈',
    })
  }
  return list
})

const actions = vueComputed(() => buildParetoActions(props.computed, applyQuickFilter, props.go))
</script>

<template>
  <div style="display: flex; flex-direction: column; gap: inherit; min-width: 0">
    <BaVerdict
      :text="verdictText"
      :tone="computed.summary.clearance > 0 ? 'warn' : 'pos'"
      :status-text="verdictStatus"
      :meta="verdictMeta"
    />

    <div class="yfn-toolbar">
      <div class="yfn-toolbar-group">
        <span class="yfn-note">负责人</span>
        <select class="yfn-select" :value="computed.manager" @change="onManagerChange">
          <option value="">全部负责人</option>
          <option v-for="m in computed.managers" :key="m" :value="m">{{ m }}</option>
        </select>
        <label class="yfn-note" style="display: inline-flex; align-items: center; gap: 4px">
          <input type="checkbox" disabled />
          <span>淡季（12–2 月）亏损不计入 · 待定（{{ shortSpan }}判断不受影响）</span>
        </label>
      </div>
    </div>

    <BaKpiGrid :items="kpis" />

    <ParetoCharts
      :computed="computed"
      :selected-cls="filterCls"
      :selected-prof="filterProf"
      @pick-matrix="(cls, prof) => applyQuickFilter({ cls, prof })"
      @pick-cause="onCausePick"
    />

    <ParetoDetailSection
      ref="detailSectionRef"
      :computed="computed"
      :actions="actions"
      :filter-cls="filterCls"
      :filter-prof="filterProf"
      :filter-causes="filterCauses"
      :filter-flag="filterFlag"
      :pinned-q="pinnedQ"
      :is-mobile="isMobile"
      :go="go"
      @reset-filter="resetAllFilters"
      @update-query="(q) => (pinnedQ = q)"
    />
  </div>
</template>

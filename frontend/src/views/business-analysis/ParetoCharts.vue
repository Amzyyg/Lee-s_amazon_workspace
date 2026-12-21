<script setup lang="ts">
import { computed as vueComputed, ref } from 'vue'
import type { ECElementEvent } from 'echarts/core'
import { fmt } from './baFormat'
import type { BaChartOptionInput } from './baUiTypes'
import BaBadge from './components/BaBadge.vue'
import BaChart from './components/BaChart.vue'
import BaPanel from './components/BaPanel.vue'
import {
  PARETO_CAUSES,
  type ParetoClass,
  type ParetoComputed,
  type ParetoLossCause,
} from './tab-pareto'

const props = defineProps<{
  computed: ParetoComputed
  selectedCls: ParetoClass | null
  selectedProf: 'pos' | 'neg' | null
}>()

const emit = defineEmits<{
  pickMatrix: [cls: ParetoClass | null, prof: 'pos' | 'neg' | null]
  pickCause: [cause: ParetoLossCause, cls: ParetoClass | null]
}>()

const CLASSES: readonly ParetoClass[] = ['A', 'B', 'C']
const CAUSE_TABS: ReadonlyArray<ParetoClass | 'ALL'> = ['C', 'B', 'A', 'ALL']
const causeCls = ref<ParetoClass | 'ALL'>('C')

const paretoChartOption = vueComputed<BaChartOptionInput>(() => {
  const items = props.computed.items
  const totalProfit = props.computed.totalProfit
  const labels = items.map((it) => it.asin)
  const cumSales: number[] = []
  const cumProfit: number[] = []
  const barsA: Array<number | null> = []
  const barsB: Array<number | null> = []
  const barsC: Array<number | null> = []
  let runP = 0
  let peakIdx = 0
  let peakPct = -Infinity
  const hasPosTotalProfit = totalProfit > 0

  for (let i = 0; i < items.length; i += 1) {
    const it = items[i]!
    runP += it.profit
    cumSales.push(Number((it.cumShare * 100).toFixed(1)))
    const cp = hasPosTotalProfit
      ? Number(((runP / totalProfit) * 100).toFixed(1))
      : Number((runP / 10000).toFixed(1))
    cumProfit.push(cp)
    if (cp > peakPct) {
      peakPct = cp
      peakIdx = i
    }
    barsA.push(it.cls === 'A' ? Math.round(it.sales) : null)
    barsB.push(it.cls === 'B' ? Math.round(it.sales) : null)
    barsC.push(it.cls === 'C' ? Math.round(it.sales) : null)
  }
  const hasZoom = items.length > 32
  const profitSeriesName = hasPosTotalProfit ? '累计利润%' : '累计利润(万)'

  return (palette) => ({
    tooltip: {
      trigger: 'axis',
      axisPointer: { type: 'cross' },
      formatter: (raw: unknown) => {
        const ps = Array.isArray(raw) ? (raw as Array<{ dataIndex?: number }>) : []
        if (ps.length === 0) return ''
        const idx = ps[0]?.dataIndex ?? -1
        const it = items[idx]
        const cpVal = cumProfit[idx]
        if (!it || cpVal === undefined) return ''
        const cpTxt = hasPosTotalProfit ? `${cpVal.toFixed(1)}%` : `${cpVal.toFixed(1)}万`
        return (
          `<b>#${idx + 1} ${it.asin}</b> [${it.cls}类 · ${it.profit >= 0 ? '赚钱' : '亏损'}]<br/>` +
          `销售额：${fmt.cny(it.sales)}（累计 ${fmt.pct(it.cumShare)}）<br/>` +
          `净利润：${fmt.cny(it.profit)}（累计 ${cpTxt}）`
        )
      },
    },
    axisPointer: { link: [{ xAxisIndex: 'all' }] },
    legend: {
      top: 0,
      left: 0,
      itemWidth: 10,
      itemHeight: 8,
      textStyle: { color: palette.text },
      data: ['累计销售%', profitSeriesName, 'A类', 'B类', 'C类'],
    },
    grid: [
      { left: 46, right: 14, top: 34, height: '41%' },
      { left: 46, right: 14, top: '57%', bottom: hasZoom ? 34 : 22 },
    ],
    dataZoom: hasZoom
      ? [
          { type: 'inside', xAxisIndex: [0, 1] },
          { type: 'slider', xAxisIndex: [0, 1], height: 13, bottom: 4, start: 0, end: 100 },
        ]
      : [],
    xAxis: [
      { type: 'category', gridIndex: 0, data: labels, axisLabel: { show: false }, axisTick: { show: false } },
      {
        type: 'category',
        gridIndex: 1,
        data: labels,
        axisLabel: { show: items.length <= 18, rotate: 28, fontSize: 10, color: palette.text },
      },
    ],
    yAxis: [
      {
        type: 'value',
        gridIndex: 0,
        axisLabel: { formatter: hasPosTotalProfit ? '{value}%' : '{value}', color: palette.text },
        splitLine: { lineStyle: { color: palette.grid } },
      },
      {
        type: 'value',
        gridIndex: 1,
        axisLabel: { formatter: (v: number) => fmt.axisCny(v), color: palette.text },
        splitLine: { lineStyle: { color: palette.grid } },
      },
    ],
    series: [
      {
        name: '累计销售%',
        type: 'line',
        xAxisIndex: 0,
        yAxisIndex: 0,
        data: cumSales,
        showSymbol: false,
        lineStyle: { color: palette.pos, width: 2.2 },
        itemStyle: { color: palette.pos },
        markLine: hasPosTotalProfit
          ? {
              silent: true,
              symbol: 'none',
              lineStyle: { type: 'dashed', color: palette.neutral },
              label: { formatter: '{b}', position: 'insideEndTop', fontSize: 10, color: palette.text },
              data: [
                { name: 'A/B 80%', yAxis: 80 },
                { name: 'B/C 95%', yAxis: 95 },
              ],
            }
          : undefined,
      },
      {
        name: profitSeriesName,
        type: 'line',
        xAxisIndex: 0,
        yAxisIndex: 0,
        data: cumProfit,
        showSymbol: false,
        lineStyle: { color: palette.warn, width: 2 },
        itemStyle: { color: palette.warn },
        markPoint:
          hasPosTotalProfit && peakPct > 101 && items.length > 2
            ? {
                symbolSize: 34,
                itemStyle: { color: palette.warn },
                label: { fontSize: 9.5, color: '#ffffff', formatter: () => `${Math.round(peakPct)}%` },
                data: [{ coord: [peakIdx, peakPct], name: '利润峰值' }],
              }
            : undefined,
      },
      { name: 'A类', type: 'bar', stack: 's', xAxisIndex: 1, yAxisIndex: 1, data: barsA, barMaxWidth: 10, itemStyle: { color: palette.series[0] } },
      { name: 'B类', type: 'bar', stack: 's', xAxisIndex: 1, yAxisIndex: 1, data: barsB, barMaxWidth: 10, itemStyle: { color: palette.series[1] } },
      { name: 'C类', type: 'bar', stack: 's', xAxisIndex: 1, yAxisIndex: 1, data: barsC, barMaxWidth: 10, itemStyle: { color: palette.series[2] } },
    ],
  })
})

const siteMixHeight = vueComputed(() => `${Math.max(220, props.computed.siteMix.length * 24 + 62)}px`)

const siteMixOption = vueComputed<BaChartOptionInput>(() => {
  const list = props.computed.siteMix
  const curSite = props.computed.site
  return (palette) => {
    const classes: ReadonlyArray<{ key: ParetoClass; name: string; color: string }> = [
      { key: 'A', name: 'A类主力', color: palette.series[0] },
      { key: 'B', name: 'B类腰部', color: palette.series[1] },
      { key: 'C', name: 'C类长尾', color: palette.series[2] },
    ]
    return {
      tooltip: {
        trigger: 'axis',
        axisPointer: { type: 'shadow' },
        formatter: (raw: unknown) => {
          const ps = Array.isArray(raw) ? (raw as Array<{ dataIndex?: number }>) : []
          const s = list[ps[0]?.dataIndex ?? -1]
          if (!s) return ''
          const lines = [`<b>${s.site}</b> · 总销 ${fmt.wan(s.total)} · 净利 ${fmt.wan(s.profit)}`]
          for (const c of classes) {
            const v = s[c.key]
            lines.push(`${c.name}：${fmt.wan(v)}（${fmt.pct(s.total > 0 ? v / s.total : 0)}）`)
          }
          return lines.join('<br/>')
        },
      },
      legend: { top: 0, left: 0, itemWidth: 10, itemHeight: 8, textStyle: { color: palette.text }, data: classes.map((c) => c.name) },
      grid: { left: 42, right: 18, top: 30, bottom: 24 },
      xAxis: { type: 'value', axisLabel: { formatter: (v: number) => fmt.axisCny(v), color: palette.text }, splitLine: { lineStyle: { color: palette.grid } } },
      yAxis: {
        type: 'category',
        inverse: true,
        data: list.map((s) => (curSite !== 'ALL' && s.site === curSite ? `▶ ${s.site}` : s.site)),
        axisLabel: { fontWeight: 600, color: palette.text },
      },
      series: classes.map((c) => ({
        name: c.name,
        type: 'bar',
        stack: 'abc',
        barMaxWidth: 15,
        itemStyle: { color: c.color, borderColor: palette.surface, borderWidth: 1.5, borderRadius: 2 },
        data: list.map((s) => Math.round(s[c.key])),
      })),
    }
  }
})

const causeStats = vueComputed(() => {
  const chosen = causeCls.value
  const scoped = props.computed.items.filter((it) => it.profit < 0 && (chosen === 'ALL' || it.cls === chosen))
  return PARETO_CAUSES.map((cause) => {
    const list = scoped.filter((it) => it.cause === cause)
    let loss = 0
    for (const row of list) loss += Math.abs(row.profit)
    return { cause, count: list.length, loss }
  })
})

const causeOption = vueComputed<BaChartOptionInput>(() => {
  const stats = causeStats.value
  return (palette) => {
    const barColor = (cause: ParetoLossCause): string =>
      cause === '怎么都亏' ? palette.neg : cause === '两者都要改' ? palette.warn : palette.series[3]
    return {
      tooltip: {
        trigger: 'item',
        formatter: (raw: unknown) => {
          const p = raw as { dataIndex?: number }
          const s = stats[p.dataIndex ?? -1]
          if (!s) return ''
          return (
            `<b>${s.cause}</b><br/>亏损总额：<b>${fmt.cny(-s.loss)}</b><br/>亏损商品：${s.count} 个` +
            `<br/><span style="color:${palette.pos}">点击筛选下方明细</span>`
          )
        },
      },
      grid: { left: 82, right: 98, top: 8, bottom: 20 },
      xAxis: { type: 'value', axisLabel: { formatter: (v: number) => fmt.axisCny(v), color: palette.text }, splitLine: { lineStyle: { color: palette.grid } } },
      yAxis: { type: 'category', inverse: true, data: stats.map((s) => s.cause), axisLabel: { fontSize: 11, color: palette.text } },
      series: [
        {
          type: 'bar',
          barMaxWidth: 15,
          data: stats.map((s) => ({
            value: Math.round(s.loss),
            itemStyle: { color: barColor(s.cause), borderRadius: [0, 3, 3, 0] },
          })),
          label: {
            show: true,
            position: 'right',
            fontSize: 10.5,
            color: palette.text,
            formatter: (raw: unknown) => {
              const p = raw as { dataIndex?: number }
              const s = stats[p.dataIndex ?? -1]
              if (!s) return ''
              return `${s.loss > 0 ? `-${fmt.axisCny(s.loss)}` : '¥0'} (${s.count}个)`
            },
          },
        },
      ],
    }
  }
})

function onMatrixCellClick(cls: ParetoClass, prof: 'pos' | 'neg'): void {
  if (props.selectedCls === cls && props.selectedProf === prof) {
    emit('pickMatrix', null, null)
  } else {
    causeCls.value = cls
    emit('pickMatrix', cls, prof)
  }
}

function onCauseClick(ev: ECElementEvent): void {
  const s = causeStats.value[ev.dataIndex ?? -1]
  if (!s) return
  emit('pickCause', s.cause, causeCls.value === 'ALL' ? null : causeCls.value)
}
</script>

<template>
  <BaPanel
    title="多少头部商品撑起了销量与利润？"
    note="上图：累计销售%与累计利润%（同轴%，峰值超100%后回落=长尾吃利润）；下图：单品销售额（人民币）"
  >
    <BaChart height="310px" :option="paretoChartOption" label="二八曲线与单品销售柱状图" />
  </BaPanel>

  <div class="yfn-story-grid">
    <BaPanel
      title="各站点的主力与长尾结构如何？"
    >
      <BaChart :height="siteMixHeight" :option="siteMixOption" label="站点主力与长尾结构" />
      <div style="margin-top: 10px">
        <table class="yfn-matrix">
          <thead>
            <tr>
              <th>分级</th>
              <th>赚钱（净利≥0）</th>
              <th>亏损（净利&lt;0）</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="c in CLASSES" :key="c">
              <th>{{ c }} 级</th>
              <td
                v-for="p in (['pos', 'neg'] as const)"
                :key="p"
                class="yfn-matrix-cell"
                :class="{ 'is-selected': selectedCls === c && selectedProf === p }"
                @click="onMatrixCellClick(c, p)"
              >
                <div>{{ computed.matrix[c][p].count }} 个 · 销 {{ fmt.wan(computed.matrix[c][p].sales) }}</div>
                <div :class="p === 'pos' ? 'yfn-num-pos' : 'yfn-num-neg'">利 {{ fmt.wan(computed.matrix[c][p].profit) }}</div>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </BaPanel>

    <BaPanel
      title="亏损品的钱都被谁吃掉了？"
    >
      <template #actions>
        <BaBadge text="偏乐观" tone="warn" />
        <div class="yfn-seg">
          <button
            v-for="tab in CAUSE_TABS"
            :key="tab"
            type="button"
            class="yfn-seg-btn"
            :class="{ 'is-active': causeCls === tab }"
            @click="causeCls = tab"
          >
            {{ tab === 'ALL' ? '全部' : `${tab}级` }}
          </button>
        </div>
      </template>
      <BaChart height="195px" :option="causeOption" label="亏损原因金额分布" @chart-click="onCauseClick" />
    </BaPanel>
  </div>
</template>

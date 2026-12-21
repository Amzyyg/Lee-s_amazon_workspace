<script setup lang="ts">
import { computed as vueComputed, ref } from 'vue'
import type { ECElementEvent } from 'echarts/core'
import type { BaTabId } from '../../api/businessAnalysis'
import { fmt } from './baFormat'
import type { BaChartOptionInput } from './baUiTypes'
import BaChart from './components/BaChart.vue'
import BaPanel from './components/BaPanel.vue'
import type { BaNavParams } from './tabRegistry'
import {
  fmtRelBench,
  groupColor,
  QUADRANT_GROUP_MAP,
  QUADRANT_GROUPS,
  type QuadrantComputed,
  type QuadrantGroupId,
  type QuadrantItem,
} from './tab-quadrant'

const props = defineProps<{
  computed: QuadrantComputed
  isMobile: boolean
  go: (tab: BaTabId, params?: BaNavParams) => void
}>()

const zoomTick = ref(0)
const tappedBubbleKey = ref<string | null>(null)
const tappedMoverIdx = ref<number>(-1)

function clip(v: number | null | undefined, lo: number, hi: number): { val: number; clipped: boolean } {
  const n = v ?? 0
  if (n < lo) return { val: lo, clipped: true }
  if (n > hi) return { val: hi, clipped: true }
  return { val: n, clipped: false }
}

function bubbleSize(sales: number, maxSales: number): number {
  if (!maxSales || sales <= 0) return 7
  return Math.round(7 + Math.sqrt(sales / maxSales) * 28)
}

function resetZoom(): void {
  zoomTick.value += 1
}

const mainBubbleOption = vueComputed<BaChartOptionInput>(() => {
  void zoomTick.value
  const items = props.computed.items
  const marginLine = props.computed.marginLine
  const plotIds: readonly QuadrantGroupId[] = ['star', 'cow', 'potential', 'dog']
  let maxSales = 0
  for (const it of items) {
    if (plotIds.includes(it.group) && it.cur_sales > maxSales) maxSales = it.cur_sales
  }
  const linePct = Number((marginLine * 100).toFixed(0))

  return (palette) => {
    const series = plotIds.map((gid, sIdx) => {
      const col = groupColor(gid, palette)
      const pts = items
        .filter((it) => it.group === gid)
        .sort((a, b) => b.cur_sales - a.cur_sales)
        .map((it) => {
          const cx = clip(it.growth, -1, 3)
          const cy = clip(it.margin, -0.5, 0.5)
          const isClipped = cx.clipped || cy.clipped
          return {
            value: [Number((cx.val * 100).toFixed(1)), Number((cy.val * 100).toFixed(1)), it.cur_sales],
            symbol: isClipped ? 'diamond' : 'circle',
            symbolSize: bubbleSize(it.cur_sales, maxSales),
            itemStyle: {
              color: col,
              opacity: 0.74,
              borderColor: isClipped ? palette.ink : col,
              borderWidth: isClipped ? 1.5 : 1,
            },
            _it: it,
            _clipped: isClipped,
          }
        })
      return {
        name: `${QUADRANT_GROUP_MAP[gid].label}·${QUADRANT_GROUP_MAP[gid].statusWord}`,
        type: 'scatter',
        data: pts,
        ...(sIdx === 0
          ? {
              markLine: {
                silent: true,
                symbol: 'none',
                lineStyle: { type: 'dashed', color: palette.neutral, width: 1.3 },
                data: [
                  { xAxis: 0, label: { formatter: '同比 0%', position: 'insideEndTop', fontSize: 10, color: palette.text } },
                  {
                    yAxis: linePct,
                    label: { formatter: `利润率 ${linePct}%`, position: 'insideEndTop', fontSize: 10, color: palette.text },
                  },
                ],
              },
            }
          : {}),
      }
    })

    return {
      tooltip: {
        trigger: 'item',
        formatter: (raw: unknown) => {
          const p = raw as { data?: { _it?: QuadrantItem; _clipped?: boolean } }
          const it = p.data?._it
          if (!it) return ''
          return (
            `<b>${it.sku} · ${it.site}</b> [${it.groupLabel}]${p.data?._clipped ? '（超界截断）' : ''}<br/>` +
            `本期销售：${fmt.cny(it.cur_sales)}（去年 ${fmt.cny(it.prev_sales)}）<br/>` +
            `同比增速：${fmt.signedPct(it.growth)} · 利润率：${fmt.pct(it.margin)}<br/>` +
            `主要问题：${it.issue}<br/>` +
            `<span style="color:${palette.pos}">再点气泡跳销量拆解</span>`
          )
        },
      },
      legend: { top: 0, left: 0, itemWidth: 9, itemHeight: 9, textStyle: { fontSize: 10.5, color: palette.text } },
      grid: { left: 46, right: 16, top: 36, bottom: 34 },
      dataZoom: [
        { type: 'inside', xAxisIndex: 0, filterMode: 'none', start: 0, end: 100 },
        { type: 'inside', yAxisIndex: 0, filterMode: 'none', start: 0, end: 100 },
      ],
      xAxis: {
        type: 'value',
        name: '同比增速%',
        nameLocation: 'middle',
        nameGap: 20,
        min: -100,
        max: 300,
        axisLabel: { formatter: '{value}%', fontSize: 10, color: palette.text },
        splitLine: { lineStyle: { color: palette.grid } },
      },
      yAxis: {
        type: 'value',
        name: '利润率%',
        min: -50,
        max: 50,
        axisLabel: { formatter: '{value}%', fontSize: 10, color: palette.text },
        splitLine: { lineStyle: { color: palette.grid } },
      },
      series,
    }
  }
})

const obsCount = vueComputed(
  () => props.computed.items.filter((it) => it.group === 'new' && it.relGrowth == null).length,
)

const newStripOption = vueComputed<BaChartOptionInput>(() => {
  const newItems = props.computed.items
    .filter((it) => it.group === 'new' && it.relGrowth != null)
    .sort((a, b) => b.cur_sales - a.cur_sales)
  let maxSales = 0
  for (const it of newItems) if (it.cur_sales > maxSales) maxSales = it.cur_sales
  const linePct = Number((props.computed.marginLine * 100).toFixed(0))

  return (palette) => {
    const mapPt = (it: QuadrantItem, borderColor: string) => {
      const cx = clip(it.relGrowth, -1, 3)
      const cy = clip(it.margin ?? 0, -0.5, 0.5)
      const isClipped = cx.clipped || cy.clipped
      return {
        value: [Number((cx.val * 100).toFixed(1)), Number((cy.val * 100).toFixed(1)), it.cur_sales],
        symbol: isClipped ? 'diamond' : 'circle',
        symbolSize: bubbleSize(it.cur_sales, maxSales),
        itemStyle: { color: 'rgba(255,255,255,0.12)', borderColor, borderWidth: 2 },
        _it: it,
      }
    }
    const normalNew = newItems.filter((it) => !it.isRelisted).map((it) => mapPt(it, palette.pos))
    const relistedNew = newItems.filter((it) => it.isRelisted).map((it) => mapPt(it, palette.warn))

    return {
      tooltip: {
        trigger: 'item',
        formatter: (raw: unknown) => {
          const p = raw as { data?: { _it?: QuadrantItem } }
          const it = p.data?._it
          if (!it) return ''
          return (
            `<b>${it.sku} · ${it.site}</b> [${it.isRelisted ? '老品重上' : '新品'}]<br/>` +
            `首单日：${it.first_sale || '—'} · ${fmtRelBench(it.relGrowth)}<br/>` +
            `销售额：${fmt.cny(it.cur_sales)} · 利润率：${fmt.pct(it.margin)}`
          )
        },
      },
      legend: { top: 0, left: 0, itemWidth: 9, itemHeight: 9, textStyle: { color: palette.text } },
      grid: { left: 46, right: 16, top: 32, bottom: 34 },
      dataZoom: [
        { type: 'inside', xAxisIndex: 0, filterMode: 'none' },
        { type: 'inside', yAxisIndex: 0, filterMode: 'none' },
      ],
      xAxis: {
        type: 'value',
        name: '相对同站大盘增速%',
        nameLocation: 'middle',
        nameGap: 20,
        min: -100,
        max: 300,
        axisLabel: { formatter: '{value}%', fontSize: 10, color: palette.text },
        splitLine: { lineStyle: { color: palette.grid } },
      },
      yAxis: {
        type: 'value',
        name: '利润率%',
        min: -50,
        max: 50,
        axisLabel: { formatter: '{value}%', fontSize: 10, color: palette.text },
        splitLine: { lineStyle: { color: palette.grid } },
      },
      series: [
        {
          name: '新品（空心）',
          type: 'scatter',
          data: normalNew,
          markLine: {
            silent: true,
            symbol: 'none',
            lineStyle: { type: 'dashed', color: palette.neutral },
            data: [
              { xAxis: 0, label: { formatter: '大盘线', fontSize: 10, color: palette.text } },
              { yAxis: linePct, label: { formatter: `${linePct}%`, fontSize: 10, color: palette.text } },
            ],
          },
        },
        { name: '老品重上（空心）', type: 'scatter', data: relistedNew },
      ],
    }
  }
})

const moversList = vueComputed<QuadrantItem[]>(() => {
  const ups = props.computed.items
    .filter((it) => it.delta > 0)
    .sort((a, b) => b.delta - a.delta)
    .slice(0, 7)
  const downs = props.computed.items
    .filter((it) => it.delta < 0)
    .sort((a, b) => a.delta - b.delta)
    .slice(0, 7)
  return [...ups, ...downs].sort((a, b) => b.delta - a.delta)
})

const moversHeight = vueComputed(() => `${Math.max(260, moversList.value.length * 24 + 62)}px`)

const moversOption = vueComputed<BaChartOptionInput>(() => {
  const list = moversList.value
  const labels = list.map((it) => `${it.sku}·${it.site}`)
  const usedGroups = QUADRANT_GROUPS.filter((g) => list.some((it) => it.group === g.id))

  return (palette, isNarrow) => ({
    tooltip: {
      trigger: 'axis',
      axisPointer: { type: 'shadow' },
      formatter: (raw: unknown) => {
        const ps = Array.isArray(raw) ? (raw as Array<{ dataIndex?: number }>) : []
        const it = list[ps[0]?.dataIndex ?? -1]
        if (!it) return ''
        return (
          `<b>${it.sku}·${it.site}</b> [${it.groupLabel}]<br/>` +
          `销售增减：<b>${fmt.signedCny(it.delta)}</b><br/>` +
          `去年 ${fmt.cny(it.prev_sales)} → 本期 ${fmt.cny(it.cur_sales)}<br/>` +
          `利润率：${fmt.pct(it.margin)}<br/><span style="color:${palette.pos}">点击柱条看拆解</span>`
        )
      },
    },
    legend: { top: 0, left: 0, itemWidth: 9, itemHeight: 9, textStyle: { color: palette.text }, data: usedGroups.map((g) => g.label) },
    grid: { left: isNarrow ? 20 : 48, right: 62, top: 32, bottom: 22, containLabel: true },
    xAxis: {
      type: 'value',
      min: (ext: { min: number }) => (ext.min < 0 ? Math.floor(ext.min * 1.35) : 0),
      axisLabel: { formatter: (v: number) => fmt.axisCny(v), fontSize: 10, color: palette.text },
      splitLine: { lineStyle: { color: palette.grid } },
    },
    yAxis: {
      type: 'category',
      inverse: true,
      data: labels,
      axisLabel: { fontSize: 10, fontFamily: palette.fontMono, color: palette.text },
    },
    series: usedGroups.map((g) => ({
      name: g.label,
      type: 'bar',
      stack: 'mv',
      barMaxWidth: 13,
      itemStyle: { color: groupColor(g.id, palette) },
      data: list.map((it) => {
        if (it.group !== g.id) return null
        const d = Math.round(it.delta)
        return {
          value: d,
          itemStyle: { borderRadius: d >= 0 ? [0, 3, 3, 0] : [3, 0, 0, 3] },
          label: {
            show: true,
            position: d >= 0 ? 'right' : 'left',
            fontSize: 9.5,
            color: palette.text,
            formatter: () => fmt.signedWan(d),
          },
        }
      }),
    })),
  })
})

function onBubbleClick(ev: ECElementEvent): void {
  const data = ev.data as { _it?: QuadrantItem } | undefined
  const it = data?._it
  if (!it) return
  const key = `${it.sku}|${it.site}`
  if (!props.isMobile || tappedBubbleKey.value === key) {
    props.go('decomp', { sku: it.sku, site: it.site })
  } else {
    tappedBubbleKey.value = key
  }
}

function onMoversClick(ev: ECElementEvent): void {
  const idx = ev.dataIndex ?? -1
  const it = moversList.value[idx]
  if (!it) return
  if (!props.isMobile || tappedMoverIdx.value === idx) {
    props.go('decomp', { sku: it.sku, site: it.site })
  } else {
    tappedMoverIdx.value = idx
  }
}
</script>

<template>
  <div class="yfn-story-grid">
    <BaPanel
      title="在售老品谁在高速赚钱、谁在赔本冲量？"
    >
      <template #actions>
        <button type="button" class="yfn-btn" @click="resetZoom">重置缩放</button>
      </template>
      <BaChart height="280px" :option="mainBubbleOption" label="在售老品增长四象限气泡图" @chart-click="onBubbleClick" />
    </BaPanel>

    <BaPanel
      title="新品上架后跑赢同站点大盘了吗？"
      :note="`空心圆=新品，横轴为相对同站大盘增速(%)，纵轴利润率(%)；观察期 ${obsCount} 条暂不作判定`"
    >
      <BaChart height="280px" :option="newStripOption" label="新品相对同站点大盘增速图" />
    </BaPanel>
  </div>

  <BaPanel
    title="哪几个单品是今年最大的增长引擎和失血点？"
    note="销售额同比增减前 7 与后 7（人民币） · 点柱条查看提示，再点下钻拆解"
  >
    <BaChart :height="moversHeight" :option="moversOption" label="单品销售额同比增减榜" @chart-click="onMoversClick" />
  </BaPanel>
</template>

<script setup lang="ts">
import { computed as vueComputed, ref } from 'vue'
import type { ECElementEvent } from 'echarts/core'
import type { BaTabId } from '../../api/businessAnalysis'
import { fmt } from './baFormat'
import type { BaChartOptionInput } from './baUiTypes'
import BaChart from './components/BaChart.vue'
import BaNote from './components/BaNote.vue'
import BaPanel from './components/BaPanel.vue'
import type { BaNavParams } from './tabRegistry'
import {
  DECOMP_PART_META,
  partColor,
  reasonColor,
  type DecompComputed,
  type DecompRow,
} from './tab-decomp'

const props = defineProps<{
  computed: DecompComputed
  winShort: string
  isMobile: boolean
  go: (tab: BaTabId, params?: BaNavParams) => void
}>()

const tapContribIdx = ref(-1)

const waterfallModel = vueComputed(() => {
  const res = props.computed
  const labels: string[] = ['去年同期']
  const basePos: number[] = [0]
  const baseNeg: number[] = [0]
  const totalData: Array<number | '-'> = [Math.round(res.prev)]
  const posUp: Array<number | '-'> = ['-']
  const negUp: Array<number | '-'> = ['-']
  const posDn: Array<number | '-'> = ['-']
  const negDn: Array<number | '-'> = ['-']
  const signedVals: number[] = [res.prev]

  let running = res.prev
  for (const pm of DECOMP_PART_META) {
    const v = res.parts[pm.key]
    if (Math.abs(v) < 0.5) continue
    const next = running + v
    labels.push(pm.label)
    signedVals.push(v)
    totalData.push('-')
    const lo = Math.min(running, next)
    const hi = Math.max(running, next)
    const upBase = Math.max(0, lo)
    const upSpan = Math.max(0, hi) - upBase
    const dnBase = Math.min(0, hi)
    const dnSpan = Math.min(0, lo) - dnBase
    basePos.push(Math.round(upBase))
    baseNeg.push(Math.round(dnBase))
    posUp.push(v >= 0 && upSpan > 0 ? Math.round(upSpan) : '-')
    negUp.push(v < 0 && upSpan > 0 ? Math.round(upSpan) : '-')
    posDn.push(v >= 0 && dnSpan < 0 ? Math.round(dnSpan) : '-')
    negDn.push(v < 0 && dnSpan < 0 ? Math.round(dnSpan) : '-')
    running = next
  }

  labels.push(`本期(${props.winShort})`)
  signedVals.push(res.cur)
  basePos.push(0)
  baseNeg.push(0)
  totalData.push(Math.round(res.cur))
  posUp.push('-')
  negUp.push('-')
  posDn.push('-')
  negDn.push('-')

  return { labels, basePos, baseNeg, totalData, posUp, negUp, posDn, negDn, signedVals }
})

const waterfallHeight = vueComputed(() => `${Math.max(250, waterfallModel.value.labels.length * 28 + 64)}px`)

const waterfallOption = vueComputed<BaChartOptionInput>(() => {
  const m = waterfallModel.value
  const lblFmt = (raw: unknown): string => {
    const p = raw as { dataIndex?: number }
    const idx = p.dataIndex ?? 0
    const sv = m.signedVals[idx] ?? 0
    if (idx === 0 || idx === m.labels.length - 1) return fmt.wan(sv)
    return fmt.signedWan(sv)
  }

  return (palette) => {
    const lblRight = { show: true, position: 'right' as const, color: palette.ink, fontSize: 10.5, fontWeight: 600, formatter: lblFmt }
    const lblLeft = { show: true, position: 'left' as const, color: palette.ink, fontSize: 10.5, fontWeight: 600, formatter: lblFmt }
    return {
      tooltip: {
        trigger: 'axis',
        axisPointer: { type: 'shadow' },
        formatter: (raw: unknown) => {
          const ps = Array.isArray(raw) ? (raw as Array<{ dataIndex?: number }>) : []
          const idx = ps[0]?.dataIndex ?? 0
          const sv = m.signedVals[idx] ?? 0
          const isMid = idx > 0 && idx < m.labels.length - 1
          return `<b>${m.labels[idx] ?? ''}</b><br/>金额：<b>${isMid ? fmt.signedCny(sv) : fmt.cny(sv)}</b>（${isMid ? fmt.signedWan(sv) : fmt.wan(sv)}）`
        },
      },
      legend: { top: 0, left: 0, itemWidth: 10, itemHeight: 8, textStyle: { color: palette.text }, data: ['期初/期末', '正向拉动', '负向拖累'] },
      grid: { left: 74, right: 74, top: 32, bottom: 22 },
      xAxis: { type: 'value', axisLabel: { formatter: (v: number) => fmt.axisCny(v), fontSize: 10, color: palette.text }, splitLine: { lineStyle: { color: palette.grid } } },
      yAxis: { type: 'category', inverse: true, data: m.labels, axisLabel: { fontSize: 11, fontWeight: 600, color: palette.text } },
      series: [
        { name: '辅助底正', type: 'bar', stack: 'wf', silent: true, itemStyle: { color: 'transparent' }, emphasis: { disabled: true }, data: m.basePos },
        { name: '期初/期末', type: 'bar', stack: 'wf', barMaxWidth: 16, itemStyle: { color: palette.info, borderRadius: 3 }, label: lblRight, labelLayout: { hideOverlap: false }, data: m.totalData },
        { name: '正向拉动', type: 'bar', stack: 'wf', barMaxWidth: 16, itemStyle: { color: palette.pos, borderRadius: 3 }, label: lblRight, labelLayout: { hideOverlap: false }, data: m.posUp },
        { name: '负向拖累', type: 'bar', stack: 'wf', barMaxWidth: 16, itemStyle: { color: palette.neg, borderRadius: 3 }, label: lblRight, labelLayout: { hideOverlap: false }, data: m.negUp },
        { name: '辅助底负', type: 'bar', stack: 'wf', silent: true, itemStyle: { color: 'transparent' }, emphasis: { disabled: true }, data: m.baseNeg },
        { name: '正向拉动', type: 'bar', stack: 'wf', barMaxWidth: 16, itemStyle: { color: palette.pos, borderRadius: 3 }, label: lblLeft, labelLayout: { hideOverlap: false }, data: m.posDn },
        { name: '负向拖累', type: 'bar', stack: 'wf', barMaxWidth: 16, itemStyle: { color: palette.neg, borderRadius: 3 }, label: lblLeft, labelLayout: { hideOverlap: false }, data: m.negDn },
      ],
    }
  }
})

const validStages = vueComputed(() => {
  const res = props.computed
  const stages = [
    { name: '广告曝光', prev: res.impressions[0], cur: res.impressions[1] },
    { name: '广告点击', prev: res.clicks[0], cur: res.clicks[1] },
    { name: '广告订单', prev: res.adOrders[0], cur: res.adOrders[1] },
    { name: '自然订单', prev: res.organicOrders[0], cur: res.organicOrders[1] },
  ]
  return stages.filter((s) => s.prev > 0)
})

const funnelOption = vueComputed<BaChartOptionInput>(() => {
  const valid = validStages.value
  const winLbl = props.winShort
  return (palette) => ({
    tooltip: {
      trigger: 'axis',
      axisPointer: { type: 'shadow' },
      formatter: (raw: unknown) => {
        const ps = Array.isArray(raw) ? (raw as Array<{ dataIndex?: number }>) : []
        const st = valid[ps[0]?.dataIndex ?? -1]
        if (!st) return ''
        const yoy = st.prev > 0 ? fmt.signedPct(st.cur / st.prev - 1) : '—'
        return `<b>${st.name}</b><br/>去年同期：${fmt.int(st.prev)}<br/>本期（${winLbl}）：<b>${fmt.int(st.cur)}</b>（${yoy}）`
      },
    },
    grid: { left: 66, right: 78, top: 14, bottom: 22 },
    xAxis: { type: 'value', name: '去年=100%', axisLabel: { formatter: '{value}%', fontSize: 10, color: palette.text }, splitLine: { lineStyle: { color: palette.grid } } },
    yAxis: { type: 'category', inverse: true, data: valid.map((s) => s.name), axisLabel: { fontSize: 11, fontWeight: 600, color: palette.text } },
    series: [
      {
        name: '本期同比指数',
        type: 'bar',
        barMaxWidth: 15,
        markLine: {
          silent: true,
          symbol: 'none',
          lineStyle: { type: 'dashed', color: palette.neutral },
          data: [{ xAxis: 100, label: { formatter: '去年 100%', fontSize: 10, color: palette.text } }],
        },
        data: valid.map((st) => {
          const idxVal = Number(((st.cur / st.prev) * 100).toFixed(1))
          const diff = st.cur / st.prev - 1
          return {
            value: idxVal,
            itemStyle: { color: diff >= 0 ? palette.pos : palette.neg, borderRadius: [0, 3, 3, 0] },
            label: {
              show: true,
              position: 'right',
              fontSize: 10.5,
              fontWeight: 600,
              color: palette.text,
              formatter: () => fmt.signedPct(diff),
            },
          }
        }),
      },
    ],
  })
})

const funnelRates = vueComputed<ReadonlyArray<[string, string]>>(() => {
  const res = props.computed
  const pCtr = res.impressions[0] > 0 ? res.clicks[0] / res.impressions[0] : null
  const cCtr = res.impressions[1] > 0 ? res.clicks[1] / res.impressions[1] : null
  const pCvr = res.clicks[0] > 0 ? res.adOrders[0] / res.clicks[0] : null
  const cCvr = res.clicks[1] > 0 ? res.adOrders[1] / res.clicks[1] : null
  return [
    ['广告曝光', `${fmt.int(res.impressions[0])} → ${fmt.int(res.impressions[1])}`],
    ['点击率 CTR', `${fmt.pct(pCtr, 2)} → ${fmt.pct(cCtr, 2)}`],
    ['广告点击', `${fmt.int(res.clicks[0])} → ${fmt.int(res.clicks[1])}`],
    ['广告转化 CVR', `${fmt.pct(pCvr, 2)} → ${fmt.pct(cCvr, 2)}`],
    ['广告订单', `${fmt.int(res.adOrders[0])} → ${fmt.int(res.adOrders[1])}`],
    ['自然订单', `${fmt.int(res.organicOrders[0])} → ${fmt.int(res.organicOrders[1])}`],
  ]
})

const siteDriversHeight = vueComputed(() => `${Math.max(240, props.computed.siteDrivers.length * 26 + 76)}px`)

const siteDriversOption = vueComputed<BaChartOptionInput>(() => {
  const siteDrivers = props.computed.siteDrivers
  const hasOther = siteDrivers.some((s) => Math.abs(s.parts.other) >= 0.5)
  const activeParts = DECOMP_PART_META.filter((pm) => pm.key !== 'other' || hasOther)
  const sites = siteDrivers.map((s) => s.site)

  return (palette) => ({
    tooltip: {
      trigger: 'axis',
      axisPointer: { type: 'shadow' },
      formatter: (raw: unknown) => {
        const ps = Array.isArray(raw) ? (raw as Array<{ dataIndex?: number }>) : []
        const s = siteDrivers[ps[0]?.dataIndex ?? -1]
        if (!s) return ''
        const yoy = s.prev > 0 ? fmt.signedPct(s.cur / s.prev - 1) : '—'
        const lines = [`<b>${s.site}</b> · 净变化 <b>${fmt.signedWan(s.delta)}</b>（${yoy}）`]
        for (const pm of activeParts) {
          const v = s.parts[pm.key]
          if (Math.abs(v) >= 500) lines.push(`${pm.label}：${fmt.signedCny(v)}`)
        }
        return lines.join('<br/>')
      },
    },
    legend: {
      top: 0,
      left: 0,
      type: 'scroll',
      itemWidth: 9,
      itemHeight: 8,
      textStyle: { color: palette.text },
      data: [...activeParts.map((pm) => pm.label), '净变化'],
    },
    grid: { left: 40, right: 18, top: 34, bottom: 24 },
    xAxis: { type: 'value', axisLabel: { formatter: (v: number) => fmt.axisCny(v), fontSize: 10, color: palette.text }, splitLine: { lineStyle: { color: palette.grid } } },
    yAxis: { type: 'category', inverse: true, data: sites, axisLabel: { fontWeight: 600, color: palette.text } },
    series: [
      ...activeParts.map((pm) => ({
        name: pm.label,
        type: 'bar',
        stack: 'drv',
        barMaxWidth: 15,
        itemStyle: { color: partColor(pm.key, palette), borderColor: palette.surface, borderWidth: 1.5, borderRadius: 2 },
        data: siteDrivers.map((s) => Math.round(s.parts[pm.key])),
      })),
      {
        name: '净变化',
        type: 'scatter',
        z: 10,
        symbol: 'diamond',
        symbolSize: 9,
        itemStyle: { color: palette.ink, borderColor: palette.surface, borderWidth: 1.5 },
        data: siteDrivers.map((s, idx) => [Math.round(s.delta), idx]),
      },
    ],
  })
})

const top14List = vueComputed<DecompRow[]>(() =>
  props.computed.top20.slice(0, 14).sort((a, b) => b.delta - a.delta),
)

const topContribHeight = vueComputed(() => `${Math.max(250, top14List.value.length * 24 + 62)}px`)

const topContribOption = vueComputed<BaChartOptionInput>(() => {
  const list = top14List.value
  const labels = list.map((r) => `${r.sku}·${r.site}`)
  const reasons = DECOMP_PART_META.map((pm) => pm.label).filter((lbl) => list.some((r) => r.reason === lbl))

  return (palette, isNarrow) => ({
    tooltip: {
      trigger: 'axis',
      axisPointer: { type: 'shadow' },
      formatter: (raw: unknown) => {
        const ps = Array.isArray(raw) ? (raw as Array<{ dataIndex?: number }>) : []
        const r = list[ps[0]?.dataIndex ?? -1]
        if (!r) return ''
        return (
          `<b>${r.sku}·${r.site}</b> [${r.reason}]<br/>` +
          `销售变化：<b>${fmt.signedCny(r.delta)}</b><br/>` +
          `主因影响：${r.reason} ${fmt.signedCny(r.reasonVal)}<br/>` +
          `<span style="color:${palette.pos}">再点柱条下钻单品</span>`
        )
      },
    },
    legend: { top: 0, left: 0, itemWidth: 9, itemHeight: 8, textStyle: { color: palette.text }, data: reasons },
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
    series: reasons.map((lbl) => ({
      name: lbl,
      type: 'bar',
      stack: 't14',
      barMaxWidth: 13,
      itemStyle: { color: reasonColor(lbl, palette) },
      data: list.map((r) => {
        if (r.reason !== lbl) return null
        const d = Math.round(r.delta)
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

function onTopContribClick(ev: ECElementEvent): void {
  const idx = ev.dataIndex ?? -1
  const r = top14List.value[idx]
  if (!r) return
  if (!props.isMobile || tapContribIdx.value === idx) {
    props.go('decomp', { sku: r.sku, site: r.site })
  } else {
    tapContribIdx.value = idx
  }
}
</script>

<template>
  <div class="yfn-story-grid">
    <BaPanel
      title="多卖（或少卖）的钱究竟从哪几块来？"
      note="横向闭合瀑布图（人民币）：各项数值标签全部直接显示，相加严格等于本期销售额"
    >
      <BaChart :height="waterfallHeight" :option="waterfallOption" label="销量变化闭合瀑布图" />
    </BaPanel>

    <BaPanel
      title="广告流量漏斗和自然单比去年变好了吗？"
    >
      <BaChart v-if="validStages.length > 0" height="195px" :option="funnelOption" label="广告漏斗与自然单同比指数" />
      <div
        class="yfn-mcard-grid"
        style="margin-top: 8px; padding: 8px; border: 1px solid var(--yfn-border-subtle); border-radius: var(--yfn-radius-sm); background: var(--yfn-surface-subtle)"
      >
        <div v-for="[k, v] in funnelRates" :key="k" class="yfn-mcard-kv">
          <span class="yfn-mcard-k">{{ k }}</span>
          <span class="yfn-mcard-v">{{ v }}</span>
        </div>
      </div>
      <BaNote style="margin-top: 6px" text="访问量与整体转化率：第二步接入" />
    </BaPanel>
  </div>

  <div v-if="computed.siteDrivers.length > 0 || computed.top20.length > 0" class="yfn-story-grid">
    <BaPanel
      v-if="computed.siteDrivers.length > 0"
      title="各站点的涨跌分别由什么因素驱动？"
      note="单位：人民币 · 向右为正向拉动，向左为负向拖累，深色菱形=站点净变化"
    >
      <BaChart :height="siteDriversHeight" :option="siteDriversOption" label="各站点涨跌驱动因素" />
    </BaPanel>

    <BaPanel
      v-if="computed.top20.length > 0"
      title="哪几个单品拉动或拖累了大盘最多？"
    >
      <BaChart :height="topContribHeight" :option="topContribOption" label="贡献绝对值前14名单品" @chart-click="onTopContribClick" />
    </BaPanel>
  </div>
</template>

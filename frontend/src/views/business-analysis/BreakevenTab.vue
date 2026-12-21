<script setup lang="ts">
import type { ECElementEvent } from 'echarts/core'
import { computed, ref, watch } from 'vue'
import type { BaTabResponseMap } from '../../api/businessAnalysis'
import { fmt } from './baFormat'
import BaActionsPanel from './components/BaActionsPanel.vue'
import BaAsinLinks from './components/BaAsinLinks.vue'
import BaBadge from './components/BaBadge.vue'
import BaChart from './components/BaChart.vue'
import BaCollapsible from './components/BaCollapsible.vue'
import BaDataTable from './components/BaDataTable.vue'
import BaKpiGrid from './components/BaKpiGrid.vue'
import BaNote from './components/BaNote.vue'
import BaPanel from './components/BaPanel.vue'
import BaVerdict from './components/BaVerdict.vue'
import type { BaKpiItem, BaTableColumn } from './baUiTypes'
import type { BaTabProps } from './tabRegistry'
import BreakevenSimulator from './BreakevenSimulator.vue'
import {
  BREAKEVEN_LIGHT_META,
  buildBreakevenActions,
  buildScatterOption,
  buildTopExcessOption,
  buildTopSellersCostOption,
  type BreakevenComputed,
  type BreakevenLight,
  type BreakevenRow,
} from './tab-breakeven'

const props = defineProps<BaTabProps<BreakevenComputed, 'breakeven'>>()

const activeLight = ref<'all' | BreakevenLight>('all')
const selectedRow = ref<BreakevenRow | null>(props.computed.rows[0] ?? null)
const lastChartTapKey = ref('')
const chartTapHint = ref<{ source: 'scatter' | 'excess'; row: BreakevenRow } | null>(null)
const simFeedback = ref('')
const simWrapEl = ref<HTMLDivElement | null>(null)
const detailRef = ref<InstanceType<typeof BaCollapsible> | null>(null)

watch(
  () => props.computed.rows,
  (rows) => {
    chartTapHint.value = null
    lastChartTapKey.value = ''
    simFeedback.value = ''
    if (!rows.length) {
      selectedRow.value = null
      return
    }
    const cur = selectedRow.value
    const keep = cur ? rows.find((r) => r.sku === cur.sku && r.site === cur.site) : undefined
    selectedRow.value = keep ?? rows[0] ?? null
  },
)

const qStr = computed(() => (props.state.params.q ? String(props.state.params.q).trim() : ''))

const windowMetaText = computed(() => {
  const curWin = (props.data as BaTabResponseMap['breakeven']).meta.windows?.cur
  const span = curWin && curWin.length === 2 ? `${curWin[0]} ~ ${curWin[1]}` : '近 6 个月'
  return `经营口径（${span} · 有广告且有销量 SKU×站点）`
})

const verdictText = computed(() => {
  const s = props.computed.summary
  const totalCnt = s.healthy.count + s.thin.count + s.loss.count
  if (!totalCnt) {
    return qStr.value
      ? `所搜商品「${qStr.value}」在统计窗口内未投广告或无销量，不在广告盈亏平衡范围内。`
      : '当前筛选条件下暂无在投广告商品。'
  }
  return `在投广告的 ${fmt.int(totalCnt)} 个商品里有 ${fmt.int(s.loss.count)} 个亏损（净亏 ${fmt.wan(s.loss.profit)}），超出保本红线的广告费上限达 ${fmt.wan(s.loss.excess)}；另有 ${fmt.int(s.thin.count)} 个薄利商品距 10% 线超投 ${fmt.wan(s.thin.excess)}。`
})

function scrollToSim(): void {
  simWrapEl.value?.scrollIntoView({ behavior: 'smooth', block: 'start' })
}

function pickForSim(row: BreakevenRow, shouldScroll: boolean): void {
  selectedRow.value = row
  if (shouldScroll) {
    simFeedback.value = `当前试算：${row.sku}·${row.site}（${BREAKEVEN_LIGHT_META[row.light].label} · 利润率 ${fmt.pct(row.margin)}）`
    scrollToSim()
  }
}

function onChartTap(source: 'scatter' | 'excess', ev: ECElementEvent): void {
  const dataObj = ev.data as { row?: BreakevenRow } | null | undefined
  const row = dataObj?.row
  if (!row) return
  const key = `${source}|${row.sku}|${row.site}`
  selectedRow.value = row
  chartTapHint.value = { source, row }
  if (lastChartTapKey.value === key) {
    simFeedback.value = `已从图表定位：${row.sku}·${row.site}`
    scrollToSim()
  } else {
    lastChartTapKey.value = key
  }
}

const kpiItems = computed<BaKpiItem[]>(() => {
  const s = props.computed.summary
  const totSales = s.healthy.sales + s.thin.sales + s.loss.sales
  return [
    {
      key: 'all',
      label: '在投广告销售额',
      value: fmt.wan(totSales),
      sub: `健康 ${s.healthy.count} · 薄利 ${s.thin.count} · 亏损 ${s.loss.count}`,
      tone: 'pos',
      statusWord: '全部',
      selected: activeLight.value === 'all',
      onClick: () => { activeLight.value = 'all' },
    },
    {
      key: 'loss',
      label: '亏损品及净亏',
      value: `${fmt.int(s.loss.count)} 个`,
      sub: `净利 ${fmt.wan(s.loss.profit)} · 点此只看亏损`,
      tone: s.loss.count > 0 ? 'neg' : 'pos',
      statusWord: '亏损',
      selected: activeLight.value === 'loss',
      onClick: () => {
        activeLight.value = activeLight.value === 'loss' ? 'all' : 'loss'
        detailRef.value?.setOpen(true)
      },
    },
    {
      key: 'excess',
      label: '超保本线广告',
      value: fmt.wan(s.loss.excess),
      sub: `亏损广告费 ${fmt.wan(s.loss.ad)}（理论上界）`,
      tone: s.loss.excess > 0 ? 'neg' : 'pos',
      statusWord: '超红线',
    },
    {
      key: 'thin',
      label: '薄利超10%线广告',
      value: fmt.wan(s.thin.excess),
      sub: `薄利 ${s.thin.count} 个 · 点此只看薄利`,
      tone: s.thin.count > 0 ? 'warn' : 'pos',
      statusWord: '薄利',
      selected: activeLight.value === 'thin',
      onClick: () => {
        activeLight.value = activeLight.value === 'thin' ? 'all' : 'thin'
        detailRef.value?.setOpen(true)
      },
    },
  ]
})

const hasExcessRows = computed(() => props.computed.rows.some((r) => r.excess > 0))
const hasTopCostRows = computed(() => props.computed.rows.some((r) => r.units > 0 && r.price > 0))
const actions = computed(() => buildBreakevenActions(props.computed, (r) => pickForSim(r, true)))

const filteredRows = computed(() =>
  activeLight.value === 'all' ? props.computed.rows : props.computed.rows.filter((r) => r.light === activeLight.value),
)
const detailCountText = computed(() =>
  `${activeLight.value === 'all' ? '共 ' : `仅看${BREAKEVEN_LIGHT_META[activeLight.value].label} `}${fmt.int(filteredRows.value.length)} 条`,
)

function formatMinPrice(r: BreakevenRow): string {
  if (!r.hasCost) return '缺成本'
  return `${fmt.cny(r.minPriceNoAd)} / ${r.adRatioTooHigh ? '广告占比过高' : fmt.cny(r.minPriceCurAd)}`
}

const columns: ReadonlyArray<BaTableColumn<BreakevenRow>> = [
  { key: 'sku', label: 'SKU', sortable: true },
  { key: 'site', label: '站点', align: 'center', sortable: true },
  { key: 'asins', label: 'ASIN', wrapCard: true },
  { key: 'light', label: '状态灯', sortable: true, wrapCard: true, format: (v) => BREAKEVEN_LIGHT_META[v as BreakevenLight].label },
  { key: 'sales', label: '销售额', align: 'right', sortable: true, format: (v) => fmt.cny(v as number) },
  { key: 'margin', label: '利润率', align: 'right', sortable: true, format: (v) => fmt.pct(v as number) },
  { key: 'tacosNow', label: '广告占总销售(TACoS)', align: 'right', sortable: true, format: (v) => fmt.pct(v as number) },
  { key: 'tacosBe', label: '保本 TACoS', align: 'right', sortable: true, wrapCard: true, format: (v) => ((v as number) < 0 ? '不投也亏' : fmt.pct(v as number)) },
  { key: 'tacos10', label: '保 10% TACoS', align: 'right', sortable: true, wrapCard: true, format: (v) => ((v as number) < 0 ? '不投广告也到不了 10%' : fmt.pct(v as number)) },
  { key: 'acosNow', label: '广告占广告销售(ACoS)', align: 'right', sortable: true, format: (v) => (v == null ? '—' : fmt.pct(v as number)) },
  { key: 'acosBe', label: '保本 ACoS', align: 'right', sortable: true, wrapCard: true, format: (v) => (v == null ? '—' : (v as number) < 0 ? '不投也亏' : fmt.pct(v as number)) },
  { key: 'excess', label: '超线广告', align: 'right', sortable: true, format: (v) => fmt.cny(v as number) },
  { key: 'minPriceCurAd', label: '最低售价(估算)', align: 'right', sortable: true, wrapCard: true, format: (_v, r) => formatMinPrice(r) },
]
</script>

<template>
  <BaVerdict
    :text="verdictText"
    :tone="props.computed.summary.loss.count > 0 ? 'neg' : 'pos'"
    :status-text="props.computed.summary.loss.count > 0 ? '广告超线预警' : '投放健康'"
    :meta="windowMetaText"
  />

  <div v-if="qStr" class="yfn-banner">
    <span>当前搜索筛选：{{ qStr }}（匹配 {{ props.computed.rows.length }} 条）</span>
    <button type="button" class="yfn-btn" @click="go('breakeven', {})">清除搜索</button>
  </div>

  <BaKpiGrid :items="kpiItems" />

  <div class="yfn-story-grid">
    <BaPanel
      title="哪些商品的广告占比越过了保本红线？"
    >
      <BaNote v-if="!props.computed.rows.length" text="当前筛选条件下暂无在投广告商品。" />
      <template v-else>
        <BaChart
          class="yfn-chart--bubble"
          :option="(p) => buildScatterOption(props.computed.rows, p)"
          label="广告盈亏平衡散点图"
          @chart-click="(ev) => onChartTap('scatter', ev)"
        />
        <div v-if="chartTapHint?.source === 'scatter'" class="yfn-banner" style="margin-top: 6px">
          <span>已载入「{{ chartTapHint.row.sku }}·{{ chartTapHint.row.site }}」到试算器（再点一次气泡或点右侧按钮直达）</span>
          <button type="button" class="yfn-btn yfn-btn--primary" @click="pickForSim(chartTapHint.row, true)">去试算器 ↓</button>
        </div>
      </template>
    </BaPanel>

    <BaPanel
      title="超线广告费最多花在了哪几个商品上？"
      note="压广告也会少单，这是上限，不是能挽回的钱（单位：人民币，点柱条载入试算器，再点直达）"
    >
      <BaNote v-if="!hasExcessRows" text="当前无超线广告商品。" />
      <template v-else>
        <BaChart
          class="yfn-chart--bubble"
          :option="(p) => buildTopExcessOption(props.computed.rows, p).option"
          label="超线广告商品排行"
          @chart-click="(ev) => onChartTap('excess', ev)"
        />
        <div v-if="chartTapHint?.source === 'excess'" class="yfn-banner" style="margin-top: 6px">
          <span>已载入「{{ chartTapHint.row.sku }}·{{ chartTapHint.row.site }}」到试算器（再点一次柱条或点右侧按钮直达）</span>
          <button type="button" class="yfn-btn yfn-btn--primary" @click="pickForSim(chartTapHint.row, true)">去试算器 ↓</button>
        </div>
      </template>
    </BaPanel>
  </div>

  <div class="yfn-story-grid">
    <BaPanel
      title="热销主力每卖一件钱都花在哪了？"
      note="销售额 Top 8 单件成本构成（单位：人民币元/件，带 * 号为缺采购/头程/FBA成本）"
    >
      <BaNote v-if="!hasTopCostRows" text="当前筛选条件下暂无可拆解单品。" />
      <BaChart
        v-else
        :option="(p) => buildTopSellersCostOption(props.computed.rows, props.computed.commRate, p)?.option ?? {}"
        label="热销主力单件成本构成"
      />
    </BaPanel>

    <div ref="simWrapEl" style="scroll-margin-top: 92px; min-width: 0">
      <BaPanel
        title="调售价或压广告后，单品怎样才能回到保本线？"
        note="单件成本拆解 + 最低保本售价（估算）+ 静态调价/TACoS 利润试算器"
      >
        <BreakevenSimulator
          :rows="props.computed.rows"
          :row="selectedRow"
          :comm-rate="props.computed.commRate"
          :margin-line="props.computed.marginLine"
          :feedback-text="simFeedback"
          @pick="(r) => pickForSim(r, false)"
        />
      </BaPanel>
    </div>
  </div>

  <BaActionsPanel :items="actions" />

  <BaCollapsible ref="detailRef" title="全部在投广告红线清单（点行载入上方试算器）" :count-text="detailCountText" :open="Boolean(qStr)">
    <BaDataTable
      :columns="columns"
      :rows="filteredRows"
      :page-size="15"
      :sort="{ key: 'excess', dir: 'desc' }"
      :is-mobile="isMobile"
      row-clickable
      @row-click="(r) => pickForSim(r as BreakevenRow, true)"
    >
      <template #cell="{ col, row, formatted }">
        <BaAsinLinks v-if="col.key === 'asins'" :asins="(row as BreakevenRow).asins" :max-show="2" @pick="(a) => go('pareto', { q: a })" />
        <BaBadge v-else-if="col.key === 'light'" :text="BREAKEVEN_LIGHT_META[(row as BreakevenRow).light].label" :tone="BREAKEVEN_LIGHT_META[(row as BreakevenRow).light].tone" />
        <template v-else>{{ formatted }}</template>
      </template>
      <template #card="{ row }">
        <div class="yfn-mcard is-clickable" @click="pickForSim(row as BreakevenRow, true)">
          <div class="yfn-mcard-head">
            <div class="yfn-mcard-title">{{ (row as BreakevenRow).sku }} · {{ (row as BreakevenRow).site }}</div>
            <div class="yfn-flags">
              <BaBadge :text="BREAKEVEN_LIGHT_META[(row as BreakevenRow).light].label" :tone="BREAKEVEN_LIGHT_META[(row as BreakevenRow).light].tone" />
            </div>
          </div>
          <div class="yfn-mcard-grid">
            <div class="yfn-mcard-kv"><span class="yfn-mcard-k">销售额</span><span class="yfn-mcard-v">{{ fmt.cny((row as BreakevenRow).sales) }}</span></div>
            <div class="yfn-mcard-kv"><span class="yfn-mcard-k">利润率</span><span class="yfn-mcard-v" :class="(row as BreakevenRow).profit < 0 ? 'yfn-num-neg' : 'yfn-num-pos'">{{ fmt.pct((row as BreakevenRow).margin) }}</span></div>
            <div class="yfn-mcard-kv"><span class="yfn-mcard-k">现TACoS</span><span class="yfn-mcard-v">{{ fmt.pct((row as BreakevenRow).tacosNow) }}</span></div>
            <div class="yfn-mcard-kv"><span class="yfn-mcard-k">超线广告</span><span class="yfn-mcard-v" :class="(row as BreakevenRow).excess > 0 ? 'yfn-num-neg' : ''">{{ fmt.cny((row as BreakevenRow).excess) }}</span></div>
            <div class="yfn-mcard-kv"><span class="yfn-mcard-k">保本TACoS</span><span class="yfn-mcard-v is-wrap">{{ (row as BreakevenRow).tacosBe < 0 ? '不投也亏' : fmt.pct((row as BreakevenRow).tacosBe) }}</span></div>
            <div class="yfn-mcard-kv"><span class="yfn-mcard-k">保10%线</span><span class="yfn-mcard-v is-wrap">{{ (row as BreakevenRow).tacos10 < 0 ? '不投广告也到不了 10%' : fmt.pct((row as BreakevenRow).tacos10) }}</span></div>
          </div>
          <div class="yfn-mcard-foot">
            <span>最低售价(估算)：<strong class="yfn-mono">{{ formatMinPrice(row as BreakevenRow) }}</strong></span>
            <BaAsinLinks :asins="(row as BreakevenRow).asins" :max-show="2" @pick="(a) => go('pareto', { q: a })" />
          </div>
        </div>
      </template>
    </BaDataTable>
  </BaCollapsible>
</template>

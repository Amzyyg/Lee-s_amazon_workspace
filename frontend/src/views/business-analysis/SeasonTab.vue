<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'
import { fmt } from './baFormat'
import BaActionsPanel from './components/BaActionsPanel.vue'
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
import {
  SEASON_SITE_CN,
  SEASON_SITE_LABELS,
  buildCatHeatmapOption,
  buildCurveOption,
  buildHeadlineText,
  buildSeasonActions,
  buildSiteHeatmapOption,
  buildTimeline,
  buildTimelineOption,
  computeSeasonSeries,
  topSeasonCategories,
  type SeasonComputed,
  type SeasonPeakItem,
  type SeasonTimelineRow,
} from './tab-season'

const props = defineProps<BaTabProps<SeasonComputed, 'season'>>()

const selectedCat = ref('ALL')
const curveMode = ref<'amount' | 'pct'>('amount')
const heatMode = ref<'site' | 'cat'>('site')
const baseProdDays = ref(props.computed.prodDays)
const catProdOverrides = reactive<Record<string, number>>({})
const transitKey = ref<'p90' | 'p50'>('p90')
const peaks = ref<SeasonPeakItem[]>(props.computed.peaks.map((p) => ({ site: p.site, month: p.month })))

const activeSite = computed(() => props.computed.site)
const siteLabel = computed(() => SEASON_SITE_LABELS[activeSite.value] || activeSite.value)
const period = computed(() => props.computed.period)
const curYearLabel = computed(() =>
  period.value.curEndMonth >= 12 ? `${period.value.curYear}全年` : `${period.value.curYear}(1-${period.value.curEndMonth}月)`,
)

const categories = computed(() => topSeasonCategories(props.data, activeSite.value))

watch(categories, (list) => {
  if (selectedCat.value !== 'ALL' && !list.some((c) => c.category === selectedCat.value)) {
    selectedCat.value = 'ALL'
  }
})

const effectiveProdDays = computed(() => {
  if (selectedCat.value !== 'ALL' && catProdOverrides[selectedCat.value] !== undefined) {
    return catProdOverrides[selectedCat.value]!
  }
  return baseProdDays.value
})

function onBaseProdChange(ev: Event): void {
  const n = Number((ev.target as HTMLInputElement).value)
  baseProdDays.value = Math.max(0, Math.round(Number.isFinite(n) ? n : 0))
}

function onCatProdChange(ev: Event): void {
  if (selectedCat.value === 'ALL') return
  const raw = (ev.target as HTMLInputElement).value.trim()
  if (raw === '') delete catProdOverrides[selectedCat.value]
  else {
    const n = Number(raw)
    catProdOverrides[selectedCat.value] = Math.max(0, Math.round(Number.isFinite(n) ? n : 0))
  }
}

function resetPeaks(): void {
  peaks.value = props.computed.peaks.map((p) => ({ site: p.site, month: p.month }))
}

function onPeakChange(idx: number, ev: Event): void {
  const m = Number((ev.target as HTMLSelectElement).value)
  if (peaks.value[idx] && m >= 1 && m <= 12) {
    peaks.value[idx] = { site: peaks.value[idx]!.site, month: m }
  }
}

const seriesData = computed(() => computeSeasonSeries(props.data, activeSite.value, selectedCat.value, period.value))
const tlRows = computed(() =>
  buildTimeline(
    props.data,
    activeSite.value,
    peaks.value,
    effectiveProdDays.value,
    transitKey.value,
    props.computed.today,
    period.value.prevYear,
  ),
)

const urgentCnt = computed(() => tlRows.value.filter((r) => r.status === 'urgent').length)
const missedCnt = computed(() => tlRows.value.filter((r) => r.status === 'missed').length)
const nextRow = computed(() => {
  const sorted = tlRows.value.slice().sort((a, b) => a.daysLeft - b.daysLeft)
  return sorted.find((r) => r.daysLeft >= 0) ?? sorted[0] ?? null
})
const countdownRows = computed(() =>
  tlRows.value.slice().sort((a, b) => a.daysLeft - b.daysLeft || a.site.localeCompare(b.site)),
)

const kpiItems = computed<BaKpiItem[]>(() => {
  const nr = nextRow.value
  return [
    {
      key: 'next',
      label: '最近截单倒计时',
      value: nr ? (nr.daysLeft < 0 ? `已过 ${Math.abs(nr.daysLeft)}天` : `剩 ${nr.daysLeft} 天`) : '—',
      sub: nr ? `${nr.site} ${nr.peakMonth}月${nr.modeLabel} · ${fmt.date(nr.orderBy)}` : '—',
      tone: nr && nr.daysLeft <= 14 ? 'neg' : 'pos',
      statusWord: nr && nr.daysLeft <= 14 ? (nr.daysLeft < 0 ? '已错过' : '临期') : '正常',
    },
    {
      key: 'urgent',
      label: '临期 / 已错过',
      value: `${urgentCnt.value} / ${missedCnt.value} 条`,
      sub: `共 ${tlRows.value.length} 条备货计划（≤14天标红）`,
      tone: urgentCnt.value > 0 ? 'neg' : missedCnt.value > 0 ? 'warn' : 'pos',
      statusWord: urgentCnt.value > 0 ? '预警' : '可控',
    },
    {
      key: 'prevYr',
      label: `${period.value.prevYear} 全年销售`,
      value: fmt.wan(seriesData.value.sum25),
      sub: `${siteLabel.value} · ${selectedCat.value === 'ALL' ? '全部品类' : selectedCat.value}`,
      tone: 'pos',
      statusWord: '全年基数',
    },
    {
      key: 'curYr',
      label: `${curYearLabel.value}销售`,
      value: fmt.wan(seriesData.value.sum26),
      sub: `生产 ${effectiveProdDays.value}天 · ${transitKey.value === 'p90' ? '慢时效P90' : '一般P50'}`,
    },
  ]
})

const hasCatHeatmap = computed(() => {
  const prevStr = String(period.value.prevYear)
  return (props.data.site_category_month || []).some(
    (r) => (activeSite.value === 'ALL' || r.site === activeSite.value) && String(r.month).slice(0, 4) === prevStr,
  )
})

const heatmapCount = computed(() => {
  if (heatMode.value === 'site') return 10
  const prevStr = String(period.value.prevYear)
  const set = new Set<string>()
  for (const r of props.data.site_category_month || []) {
    if ((activeSite.value === 'ALL' || r.site === activeSite.value) && String(r.month).slice(0, 4) === prevStr) {
      set.add(r.category)
    }
  }
  return Math.min(12, set.size)
})

const actions = computed(() => buildSeasonActions(tlRows.value, period.value.prevYear))

const detailColumns: ReadonlyArray<BaTableColumn<SeasonTimelineRow>> = [
  { key: 'site', label: '站点', sortable: true },
  { key: 'peakMonth', label: '旺季月', align: 'right', sortable: true, format: (v) => `${v}月` },
  { key: 'modeLabel', label: '运输', sortable: true },
  { key: 'orderBy', label: '最晚下单', align: 'right', sortable: true, wrapCard: true, format: (v) => `${v} (${fmt.date(v as string)})` },
  { key: 'shipBy', label: '最晚发货', align: 'right', sortable: true },
  { key: 'arriveBy', label: '目标到仓', align: 'right', sortable: true },
  {
    key: 'daysLeft',
    label: '距今天',
    align: 'right',
    sortable: true,
    format: (v) => `${(v as number) < 0 ? `过 ${Math.abs(v as number)}` : `剩 ${v}`} 天`,
  },
  {
    key: 'status',
    label: '状态',
    sortable: true,
    format: (v) => (v === 'missed' ? '已错过' : v === 'urgent' ? '临期' : '正常'),
  },
]
</script>

<template>
  <BaVerdict
    :text="buildHeadlineText(tlRows)"
    :tone="urgentCnt > 0 ? 'neg' : missedCnt > 0 ? 'warn' : 'pos'"
    :status-text="urgentCnt > 0 ? '临期红线(≤14天)' : missedCnt > 0 ? '部分已过截单' : '排期正常'"
    :meta="`经营口径 · 数据截至 ${data.meta.data_as_of} · 倒推基准日 ${props.computed.today}`"
  />

  <div v-if="props.computed.isMinorSite" class="yfn-banner">
    <span class="yfn-note">
      当前顶部站点 {{ state.site }}（{{ SEASON_SITE_CN[state.site] || state.site }}）季节样本少，本页回退展示全欧洲
    </span>
  </div>

  <div class="yfn-toolbar">
    <div class="yfn-toolbar-group">
      <span class="yfn-note">当前站点：{{ siteLabel }}（跟随顶部站点栏）</span>
    </div>
    <div class="yfn-toolbar-group">
      <span class="yfn-note">品类</span>
      <select v-model="selectedCat" class="yfn-select" style="max-width: 240px">
        <option value="ALL">全部品类</option>
        <option v-for="c in categories" :key="c.category" :value="c.category">
          {{ c.category }} ({{ fmt.wan(c.sales) }})
        </option>
      </select>
    </div>
  </div>

  <BaCollapsible
    title="备货倒推参数设置（生产周期默认 20 天 · 慢时效 P90 · 旺季月份）"
    count-text="点此调整生产天数、物流分位与各站旺季起始月"
    :open="false"
  >
    <div class="yfn-mcards">
      <div class="yfn-mcard">
        <div class="yfn-mcard-kv">
          <span class="yfn-note">默认生产周期（天）</span>
          <input type="number" class="yfn-input" min="0" max="180" style="width: 72px" :value="baseProdDays" @change="onBaseProdChange" />
        </div>
        <div class="yfn-mcard-kv">
          <span class="yfn-note">{{ selectedCat === 'ALL' ? '单品类生产覆盖(先选品类)' : `「${selectedCat}」生产天数` }}</span>
          <input
            type="number"
            class="yfn-input"
            min="0"
            max="180"
            style="width: 72px"
            placeholder="默认"
            :disabled="selectedCat === 'ALL'"
            :value="selectedCat !== 'ALL' && catProdOverrides[selectedCat] !== undefined ? catProdOverrides[selectedCat] : ''"
            @change="onCatProdChange"
          />
        </div>
        <div class="yfn-mcard-kv">
          <span class="yfn-note">运输时效口径</span>
          <div class="yfn-seg">
            <button type="button" class="yfn-seg-btn" :class="{ 'is-active': transitKey === 'p90' }" @click="transitKey = 'p90'">慢的时候(P90)</button>
            <button type="button" class="yfn-seg-btn" :class="{ 'is-active': transitKey === 'p50' }" @click="transitKey = 'p50'">一般(P50)</button>
          </div>
        </div>
      </div>

      <div class="yfn-mcard">
        <div class="yfn-mcard-head">
          <span class="yfn-note">各站旺季起始月（1日前到仓）</span>
          <button type="button" class="yfn-btn" @click="resetPeaks">恢复默认</button>
        </div>
        <div class="yfn-mcard-grid">
          <div v-for="(pk, idx) in peaks" :key="`${pk.site}-${idx}`" class="yfn-mcard-kv">
            <span class="yfn-mcard-k">{{ pk.site }}</span>
            <select class="yfn-select" style="height: 26px" :value="pk.month" @change="onPeakChange(idx, $event)">
              <option v-for="m in 12" :key="m" :value="m">{{ m }}月</option>
            </select>
          </div>
        </div>
      </div>
    </div>
  </BaCollapsible>

  <BaKpiGrid :items="kpiItems" />

  <BaPanel
    title="哪些旺季备货已经到了必须下单的红线？"
  >
    <div class="yfn-mcards">
      <div
        v-for="r in countdownRows"
        :key="`${r.site}-${r.peakMonth}-${r.mode}`"
        class="yfn-action-row"
        :class="{ 'yfn-action-row--neg': r.status === 'urgent' }"
        :style="r.status === 'missed' ? { borderLeftColor: 'var(--yfn-border)', opacity: 0.82 } : undefined"
      >
        <div class="yfn-action-head">
          <div class="yfn-action-tags">
            <BaBadge
              :text="r.status === 'missed' ? '已错过' : r.status === 'urgent' ? '临期 ≤14天' : '正常'"
              :tone="r.status === 'missed' ? undefined : r.status === 'urgent' ? 'neg' : 'pos'"
            />
            <span class="yfn-mcard-title">{{ r.site }} {{ r.peakMonth }}月旺季 · {{ r.modeLabel }}</span>
          </div>
          <span :class="r.status === 'urgent' ? 'yfn-num-neg' : r.status === 'missed' ? 'yfn-note' : 'yfn-num-pos'">
            {{ r.daysLeft < 0 ? `已过 ${Math.abs(r.daysLeft)} 天` : `还剩 ${r.daysLeft} 天` }}
          </span>
        </div>
        <div class="yfn-action-detail">
          最晚下单 {{ r.orderBy }}（{{ fmt.date(r.orderBy) }}） → 最晚发货 {{ r.shipBy.slice(5) }} → 到仓 {{ r.arriveBy.slice(5) }}
        </div>
      </div>
    </div>
  </BaPanel>

  <div class="yfn-story-grid">
    <BaPanel
      title="各站点（或品类）一年里哪几个月是真旺季？"
    >
      <template #actions>
        <div class="yfn-seg">
          <button type="button" class="yfn-seg-btn" :class="{ 'is-active': heatMode === 'site' }" @click="heatMode = 'site'">站点×月</button>
          <button type="button" class="yfn-seg-btn" :class="{ 'is-active': heatMode === 'cat' }" @click="heatMode = 'cat'">品类×月</button>
        </div>
      </template>
      <BaChart
        v-if="heatMode === 'site'"
        :option="(p, narrow) => buildSiteHeatmapOption(data, period.prevYear, p, narrow).option"
        :height="`${Math.max(230, heatmapCount * 23 + 42)}px`"
        label="站点月度销售热力图"
      />
      <BaChart
        v-else-if="hasCatHeatmap"
        :option="(p, narrow) => buildCatHeatmapOption(data, activeSite, period.prevYear, p, narrow).option ?? {}"
        :height="`${Math.max(230, heatmapCount * 23 + 42)}px`"
        label="品类月度销售热力图"
      />
      <BaNote v-else :text="`当前站点暂无 ${period.prevYear} 年品类月度数据。`" />
    </BaPanel>

    <BaPanel
      title="今年和去年的旺季波峰一致吗？（万元·%）"
      :note="`${siteLabel} · ${selectedCat === 'ALL' ? '全部品类' : selectedCat}（单位：人民币万元 / 占全年%，${period.curYear} 截至 ${period.curEndMonth} 月）`"
    >
      <template #actions>
        <div class="yfn-seg">
          <button type="button" class="yfn-seg-btn" :class="{ 'is-active': curveMode === 'amount' }" @click="curveMode = 'amount'">金额(万)</button>
          <button type="button" class="yfn-seg-btn" :class="{ 'is-active': curveMode === 'pct' }" @click="curveMode = 'pct'">占全年%</button>
        </div>
      </template>
      <BaChart
        :option="(p, narrow) => buildCurveOption(seriesData, curveMode, activeSite, peaks, period, p, narrow)"
        label="两年季节走势对比"
      />
    </BaPanel>
  </div>

  <BaPanel
    :title="`生产加运输倒推，今天（${fmt.date(props.computed.today)}）卡在哪一段？`"
    :note="`红竖线=今天 ${props.computed.today}；深色=生产周期，浅色=运输周期（红=临期，灰=已错过，蓝=正常）`"
  >
    <BaChart
      :option="(p) => buildTimelineOption(tlRows, props.computed.today, p)"
      :height="`${Math.max(220, tlRows.length * 23 + 64)}px`"
      label="旺季备货倒推时间轴"
    />
  </BaPanel>

  <BaActionsPanel :items="actions" />

  <BaCollapsible title="全部旺季倒推排期明细清单" :count-text="`共 ${tlRows.length} 条备货倒推计划`" :open="false">
    <BaDataTable
      :columns="detailColumns"
      :rows="tlRows"
      :page-size="20"
      :sort="{ key: 'orderBy', dir: 'asc' }"
      :is-mobile="isMobile"
    >
      <template #cell="{ col, row, formatted }">
        <BaBadge
          v-if="col.key === 'status'"
          :text="(row as SeasonTimelineRow).status === 'missed' ? '已错过' : (row as SeasonTimelineRow).status === 'urgent' ? '临期' : '正常'"
          :tone="(row as SeasonTimelineRow).status === 'missed' ? undefined : (row as SeasonTimelineRow).status === 'urgent' ? 'neg' : 'pos'"
        />
        <template v-else>{{ formatted }}</template>
      </template>
    </BaDataTable>
    <BaNote
      style="margin-top: 8px"
      text="单品旺季不稳定（两年都卖的 53 个里只有 15 个旺季同月），按国家 + 品类规划；单品参考下一步做"
    />
  </BaCollapsible>
</template>

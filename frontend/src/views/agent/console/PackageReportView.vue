<script setup lang="ts">
import { computed, ref } from 'vue'
import type {
  PackageReport,
  PackageResultBlock,
  PackageRunMode,
  PackageRunState,
  PackageRunStep,
  ReportCell,
} from './packageTypes'

const props = withDefaults(
  defineProps<{
    report: PackageReport
    steps?: readonly PackageRunStep[]
    runState?: PackageRunState | null
    runGaps?: readonly string[]
    mode?: PackageRunMode
    updatedAt?: string
    initialView?: 'overview' | 'full'
  }>(),
  {
    steps: () => [],
    runState: null,
    runGaps: () => [],
    mode: 'run',
    updatedAt: '',
    initialView: 'full',
  },
)

const emit = defineEmits<{
  (e: 'locate-step', stepId: string): void
}>()

const viewMode = ref<'overview' | 'full'>(props.initialView)
const activePointByBlock = ref<Record<number, number | null>>({})

const OVERVIEW_ROW_LIMIT = 8
const SVG_W = 640
const SVG_H = 220
const PAD_L = 54
const PAD_R = 18
const PAD_T = 22
const PAD_B = 40
const PLOT_W = SVG_W - PAD_L - PAD_R
const PLOT_H = SVG_H - PAD_T - PAD_B

interface MetricCardItem {
  label: string
  valueText: string
  changeText: string
}

interface ChartPoint {
  index: number
  xLabel: string
  value: number | null
  valueText: string
  partialDays: number | null
  isPartial: boolean
  cx: number
  cy: number | null
  barX: number
  barW: number
  barY: number
  barH: number
}

interface ChartModel {
  xTitle: string
  yTitle: string
  points: ChartPoint[]
  yTicks: Array<{ y: number; label: string }>
  baselineY: number
  hasPartial: boolean
  hasUnknown: boolean
  lineSegments: string[]
  dashedSegments: Array<{ x1: number; y1: number; x2: number; y2: number }>
  tickStep: number
}

const stepTitleMap = computed<Record<string, string>>(() => {
  const map: Record<string, string> = {}
  for (const st of props.steps) map[st.id] = st.title || st.id
  return map
})

const hasOverviewToggle = computed(() =>
  props.report.blocks.some((b) => b.type === 'table' && b.rows.length > OVERVIEW_ROW_LIMIT) ||
  props.report.blocks.length > 3,
)

const visibleBlocks = computed<Array<{ block: PackageResultBlock; idx: number }>>(() => {
  const indexed = props.report.blocks.map((block, idx) => ({ block, idx }))
  if (viewMode.value === 'full') return indexed
  const metrics = indexed.filter((item) => item.block.type === 'metric')
  const nonMetrics = indexed.filter((item) => item.block.type !== 'metric').slice(0, 3)
  return [...metrics, ...nonMetrics]
})

const hiddenBlockCount = computed(() =>
  Math.max(0, props.report.blocks.length - visibleBlocks.value.length),
)

const isPartialRun = computed(
  () => props.runState === 'partial' || props.runGaps.length > 0,
)

function formatCell(cell: ReportCell | undefined): string {
  if (cell === null || cell === undefined) return '未知'
  if (typeof cell === 'boolean') return cell ? '是' : '否'
  if (typeof cell === 'number') {
    if (!Number.isFinite(cell)) return '未知'
    return Number.isInteger(cell) ? cell.toLocaleString('zh-CN') : cell.toLocaleString('zh-CN', { maximumFractionDigits: 4 })
  }
  const trimmed = cell.trim()
  return trimmed === '' ? '未知' : trimmed
}

function toFiniteNumber(cell: ReportCell | undefined): number | null {
  if (typeof cell === 'number' && Number.isFinite(cell)) return cell
  if (typeof cell === 'string' && /^-?\d+(?:\.\d+)?$/.test(cell.trim())) {
    const n = Number(cell.trim())
    return Number.isFinite(n) ? n : null
  }
  return null
}

function isNumericCell(cell: ReportCell | undefined): boolean {
  return typeof cell === 'number' && Number.isFinite(cell)
}

function formatAxisNum(n: number): string {
  const abs = Math.abs(n)
  if (abs >= 100000) return `${(n / 10000).toFixed(1)}万`
  if (Number.isInteger(n)) return n.toLocaleString('zh-CN')
  return n.toLocaleString('zh-CN', { maximumFractionDigits: 2 })
}

function extractMetricCards(block: PackageResultBlock): MetricCardItem[] {
  const { columns, rows } = block
  if (rows.length === 0) {
    return [{ label: columns[0] || block.title, valueText: '未知', changeText: '' }]
  }
  if (rows.length === 1) {
    const firstRow = rows[0] ?? []
    if (columns.length <= 1) {
      return [{ label: columns[0] || block.title, valueText: formatCell(firstRow[0]), changeText: '' }]
    }
    return columns.map((col, idx) => ({
      label: col || `指标 ${idx + 1}`,
      valueText: formatCell(firstRow[idx]),
      changeText: '',
    }))
  }
  if (columns.length >= 2) {
    return rows.map((row) => ({
      label: formatCell(row[0]),
      valueText: formatCell(row[1]),
      changeText: row.length >= 3 && row[2] !== null && row[2] !== undefined ? formatCell(row[2]) : '',
    }))
  }
  return rows.map((row, idx) => ({
    label: columns[0] ? `${columns[0]} ${idx + 1}` : `指标 ${idx + 1}`,
    valueText: formatCell(row[0]),
    changeText: '',
  }))
}

function buildChartModel(block: PackageResultBlock): ChartModel {
  const xTitle = block.columns[0] || ''
  const yTitle = block.columns[1] || ''
  const rawPoints = block.rows.map((row, index) => {
    const num = toFiniteNumber(row[1])
    const rawPartial = block.partialDays?.[index]
    const partialDays =
      typeof rawPartial === 'number' && Number.isInteger(rawPartial) && rawPartial > 0 && rawPartial < 7
        ? rawPartial
        : null
    return {
      index,
      xLabel: formatCell(row[0]),
      value: num,
      valueText: num === null ? '未知' : formatCell(row[1]),
      partialDays,
      isPartial: partialDays !== null,
    }
  })

  const nums = rawPoints.map((p) => p.value).filter((v): v is number => v !== null)
  const rawMin = nums.length > 0 ? Math.min(0, ...nums) : 0
  const rawMax = nums.length > 0 ? Math.max(0, ...nums) : 1
  const span = rawMax - rawMin || 1
  const minVal = rawMin < 0 ? rawMin - span * 0.08 : 0
  const maxVal = rawMax + span * 0.14
  const range = maxVal - minVal || 1

  const toY = (v: number): number => PAD_T + PLOT_H * (1 - (v - minVal) / range)
  const baselineY = toY(0)
  const count = Math.max(1, rawPoints.length)
  const slotW = PLOT_W / count
  const barW = Math.max(8, Math.min(34, slotW * 0.58))

  const points: ChartPoint[] = rawPoints.map((p, idx) => {
    const cx = PAD_L + slotW * idx + slotW / 2
    const cy = p.value === null ? null : toY(p.value)
    const barX = cx - barW / 2
    const barY = cy === null ? baselineY : Math.min(cy, baselineY)
    const barH = cy === null ? 0 : Math.max(2, Math.abs(baselineY - cy))
    return { ...p, cx, cy, barX, barW, barY, barH }
  })

  const yTicks = [0, 0.25, 0.5, 0.75, 1].map((ratio) => {
    const val = minVal + range * ratio
    return { y: toY(val), label: formatAxisNum(val) }
  })

  const lineSegments: string[] = []
  const dashedSegments: Array<{ x1: number; y1: number; x2: number; y2: number }> = []
  let currentSeg: string[] = []
  let prevValid: ChartPoint | null = null
  for (const pt of points) {
    if (pt.cy === null) {
      if (currentSeg.length >= 2) lineSegments.push(currentSeg.join(' '))
      currentSeg = []
      prevValid = null
      continue
    }
    if (prevValid && prevValid.cy !== null && (prevValid.isPartial || pt.isPartial)) {
      if (currentSeg.length >= 2) lineSegments.push(currentSeg.join(' '))
      currentSeg = [`${pt.cx.toFixed(1)},${pt.cy.toFixed(1)}`]
      dashedSegments.push({ x1: prevValid.cx, y1: prevValid.cy, x2: pt.cx, y2: pt.cy })
    } else {
      currentSeg.push(`${pt.cx.toFixed(1)},${pt.cy.toFixed(1)}`)
    }
    prevValid = pt
  }
  if (currentSeg.length >= 2) lineSegments.push(currentSeg.join(' '))

  return {
    xTitle,
    yTitle,
    points,
    yTicks,
    baselineY,
    hasPartial: points.some((p) => p.isPartial),
    hasUnknown: points.some((p) => p.value === null),
    lineSegments,
    dashedSegments,
    tickStep: count > 14 ? Math.ceil(count / 8) : count > 8 ? 2 : 1,
  }
}

function visibleRows(block: PackageResultBlock): ReportCell[][] {
  if (viewMode.value === 'overview' && block.type === 'table') {
    return block.rows.slice(0, OVERVIEW_ROW_LIMIT)
  }
  return block.rows
}

function setActivePoint(blockIdx: number, pointIdx: number | null): void {
  activePointByBlock.value = { ...activePointByBlock.value, [blockIdx]: pointIdx }
}

function getActivePoint(blockIdx: number, model: ChartModel): ChartPoint | null {
  const idx = activePointByBlock.value[blockIdx]
  if (idx === null || idx === undefined) return null
  return model.points[idx] ?? null
}

const DATASET_ZH_TITLES: Record<string, string> = {
  shops: '店铺清单',
  overview: '经营总览',
  sales: '商品销售',
  diagnostics: '店铺经营诊断',
  asin_diagnostics: '单品经营诊断',
  order_time: '出单时间',
  ads: '广告总览',
  ads_campaigns: '广告活动列表',
  ads_campaign_detail: '广告活动明细',
  domestic_inventory: '国内库存',
  domestic_inventory_skus: '国内库存按 SKU',
  fba_current: 'FBA 库存',
  inventory_aging: '库存库龄',
  inventory_evidence: '库存单据依据',
  inventory_reconciliation: '库存对账',
  fba_transit: 'FBA 头程时效',
  fba_daily_ledger: 'FBA 每日台账',
  fba_movements: 'FBA 库存流水',
  promotion_calendar: '促销活动日历',
  after_sales_returns: '售后退货',
  after_sales_reviews: '售后评论',
  after_sales_buyer_voice: '买家之声',
  domestic_inventory_daily: '国内库存每日留存',
  fba_inventory_age_daily: 'FBA 库龄每日留存',
  buyer_voice_daily: '买家之声每日留存',
}

function formatDisplayTime(raw: string | null | undefined): string {
  if (!raw) return '未知'
  const text = raw.trim()
  if (!text) return '未知'
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return text
  const ms = Date.parse(text)
  if (!Number.isFinite(ms)) return text
  const shanghai = new Date(ms + 8 * 3600_000)
  return shanghai.toISOString().slice(0, 16).replace('T', ' ')
}

function datasetDisplayTitle(id: string, version: number): string {
  const base = DATASET_ZH_TITLES[id] ?? id
  return version > 1 ? `${base}（第 ${version} 版）` : base
}

function sourceStepLabel(block: PackageResultBlock): string {
  const stepName = stepTitleMap.value[block.stepId]
  return stepName || block.stepId
}
</script>

<template>
  <article class="rep-sheet pr-sheet" aria-label="功能包分析报告">
    <header class="rep-block pr-head">
      <div class="pr-head-row">
        <div class="pr-head-main">
          <h2 v-if="mode === 'trial'" class="rep-h2">{{ report.title }}</h2>
          <div class="rep-meta">
            <span class="tag">{{ mode === 'trial' ? '草稿试跑' : '已保存报告' }}</span>
            <span v-if="updatedAt">时间：<span class="num">{{ formatDisplayTime(updatedAt) }}</span></span>
            <span>{{ report.blocks.length }} 个结果块</span>
          </div>
        </div>

        <div v-if="hasOverviewToggle" class="seg" role="tablist" aria-label="报告详略切换">
          <button
            type="button"
            role="tab"
            class="seg-item"
            :aria-selected="viewMode === 'overview' ? 'true' : 'false'"
            @click="viewMode = 'overview'"
          >
            摘要视图
          </button>
          <button
            type="button"
            role="tab"
            class="seg-item"
            :aria-selected="viewMode === 'full' ? 'true' : 'false'"
            @click="viewMode = 'full'"
          >
            完整报告
          </button>
        </div>
      </div>

      <div v-if="isPartialRun" class="inline-banner pr-banner" role="status">
        <strong>部分结果提醒</strong>
        <span>本次运行存在缺失或未完整返回的步骤，下列空值均标为“未知”，请结合数据限制判断。</span>
        <ul v-if="runGaps.length > 0" class="pr-gap-list">
          <li v-for="(gap, idx) in runGaps" :key="idx">{{ gap }}</li>
        </ul>
      </div>
    </header>

    <div v-if="visibleBlocks.length === 0" class="rep-block pr-empty" role="status">
      本次报告暂无可展示的结果块。
    </div>

    <section
      v-for="{ block, idx } in visibleBlocks"
      :key="`${block.stepId}-${idx}`"
      class="rep-block pr-block"
    >
      <header class="pr-block-hd">
        <div class="pr-block-title-wrap">
          <h3 class="pr-block-title">{{ block.title }}</h3>
          <span v-if="block.truncated" class="chip chip-warn">已截断</span>
        </div>

        <div class="pr-source-meta">
          <button
            type="button"
            class="pr-source-btn"
            :title="`查看步骤明细（${block.dataset.id}@${block.dataset.version} · ${block.stepId}）`"
            @click="emit('locate-step', block.stepId)"
          >
            <span>{{ datasetDisplayTitle(block.dataset.id, block.dataset.version) }}</span>
            <span class="pr-source-sep" aria-hidden="true">·</span>
            <span>{{ sourceStepLabel(block) }}</span>
          </button>
          <span class="pr-cutoff num" :title="block.asOf ?? undefined">
            截止：{{ formatDisplayTime(block.asOf) }}
          </span>
        </div>
      </header>

      <div v-if="block.gaps.length > 0" class="inline-banner pr-block-gaps" role="status">
        <ul class="pr-gap-list">
          <li v-for="(gap, gIdx) in block.gaps" :key="gIdx">{{ gap }}</li>
        </ul>
      </div>

      <div v-if="block.type === 'metric'" class="pr-kpi-grid">
        <div v-for="(card, cIdx) in extractMetricCards(block)" :key="cIdx" class="pr-kpi-card">
          <span class="kpi-k">{{ card.label }}</span>
          <strong class="kpi-v num">{{ card.valueText }}</strong>
          <span class="kpi-s num">{{ card.changeText || `截止：${formatDisplayTime(block.asOf)}` }}</span>
        </div>
      </div>

      <div v-else-if="block.type === 'table'" class="pr-table-sec">
        <div class="pr-table-wrap">
          <table class="pr-table">
            <thead>
              <tr>
                <th v-for="(col, cIdx) in block.columns" :key="cIdx" scope="col">{{ col }}</th>
              </tr>
            </thead>
            <tbody>
              <tr v-if="visibleRows(block).length === 0">
                <td :colspan="Math.max(1, block.columns.length)" class="pr-td-empty">暂无数据</td>
              </tr>
              <tr v-for="(row, rIdx) in visibleRows(block)" :key="rIdx">
                <td
                  v-for="(col, cIdx) in block.columns"
                  :key="`${rIdx}-${cIdx}-${col}`"
                  :class="{ num: isNumericCell(row[cIdx]) }"
                >
                  {{ formatCell(row[cIdx]) }}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <div v-if="viewMode === 'overview' && block.rows.length > OVERVIEW_ROW_LIMIT" class="pr-more-row">
          <span class="pr-more-note num">当前显示前 {{ OVERVIEW_ROW_LIMIT }} / {{ block.rows.length }} 行</span>
          <button type="button" class="btn btn-sm" @click="viewMode = 'full'">切换完整报告查看全部</button>
        </div>
      </div>

      <div
        v-else-if="block.type === 'bar' || block.type === 'line'"
        class="pr-chart-sec"
      >
        <template v-for="chart in [buildChartModel(block)]" :key="`${idx}-chart`">
          <div class="pr-chart-meta">
            <span class="pr-chart-axis">{{ chart.yTitle || '数值' }} / {{ chart.xTitle || '类目' }}</span>
            <span v-if="chart.hasPartial" class="pr-chart-legend">
              <span class="pr-hatch-swatch" aria-hidden="true"></span>
              <span>斜纹与“N天”表示已确认不满一周的数据</span>
            </span>
            <span v-if="chart.hasUnknown" class="pr-chart-legend">空缺值标为“未知”，不按 0 处理</span>
          </div>

          <div v-if="chart.points.length === 0" class="pr-empty">暂无图表数据</div>

          <div v-else class="pr-svg-wrap">
            <svg
              class="pr-svg"
              :viewBox="`0 0 ${SVG_W} ${SVG_H}`"
              role="img"
              :aria-label="`${block.title}图表`"
            >
              <defs>
                <pattern
                  :id="`pr-hatch-${idx}`"
                  width="6"
                  height="6"
                  patternUnits="userSpaceOnUse"
                  patternTransform="rotate(45)"
                >
                  <rect width="6" height="6" class="pr-hatch-bg" />
                  <line x1="0" y1="0" x2="0" y2="6" class="pr-hatch-line" stroke-width="2" />
                </pattern>
              </defs>

              <g class="pr-grid">
                <template v-for="(tick, tIdx) in chart.yTicks" :key="tIdx">
                  <line :x1="PAD_L" :y1="tick.y" :x2="SVG_W - PAD_R" :y2="tick.y" class="pr-grid-line" />
                  <text :x="PAD_L - 6" :y="tick.y + 3.5" text-anchor="end" class="pr-tick-lbl num">
                    {{ tick.label }}
                  </text>
                </template>
                <line :x1="PAD_L" :y1="chart.baselineY" :x2="SVG_W - PAD_R" :y2="chart.baselineY" class="pr-axis-line" />
              </g>

              <g v-if="block.type === 'bar'">
                <template v-for="pt in chart.points" :key="pt.index">
                  <g
                    class="pr-pt-grp"
                    tabindex="0"
                    :aria-label="`${pt.xLabel}：${pt.valueText}${pt.partialDays ? `（${pt.partialDays}天）` : ''}`"
                    @mouseenter="setActivePoint(idx, pt.index)"
                    @mouseleave="setActivePoint(idx, null)"
                    @focus="setActivePoint(idx, pt.index)"
                    @blur="setActivePoint(idx, null)"
                  >
                    <rect
                      v-if="pt.cy !== null"
                      :x="pt.barX"
                      :y="pt.barY"
                      :width="pt.barW"
                      :height="pt.barH"
                      rx="2"
                      :fill="pt.isPartial ? `url(#pr-hatch-${idx})` : undefined"
                      :class="pt.isPartial ? 'pr-bar pr-bar--partial' : 'pr-bar'"
                    />
                    <text
                      v-if="pt.cy === null"
                      :x="pt.cx"
                      :y="chart.baselineY - 6"
                      text-anchor="middle"
                      class="pr-unk-lbl"
                    >
                      未知
                    </text>
                    <text
                      v-else-if="pt.partialDays"
                      :x="pt.cx"
                      :y="Math.max(12, pt.barY - 5)"
                      text-anchor="middle"
                      class="pr-partial-lbl num"
                    >
                      {{ pt.partialDays }}天
                    </text>
                    <text
                      v-else-if="chart.points.length <= 10"
                      :x="pt.cx"
                      :y="Math.max(12, pt.barY - 4)"
                      text-anchor="middle"
                      class="pr-val-lbl num"
                    >
                      {{ pt.valueText }}
                    </text>
                  </g>
                </template>
              </g>

              <g v-else>
                <polyline
                  v-for="(seg, sIdx) in chart.lineSegments"
                  :key="`solid-${sIdx}`"
                  :points="seg"
                  fill="none"
                  class="pr-line"
                />
                <line
                  v-for="(seg, dIdx) in chart.dashedSegments"
                  :key="`dash-${dIdx}`"
                  :x1="seg.x1"
                  :y1="seg.y1"
                  :x2="seg.x2"
                  :y2="seg.y2"
                  class="pr-line pr-line--partial"
                />
                <template v-for="pt in chart.points" :key="pt.index">
                  <g
                    v-if="pt.cy !== null"
                    class="pr-pt-grp"
                    tabindex="0"
                    :aria-label="`${pt.xLabel}：${pt.valueText}${pt.partialDays ? `（${pt.partialDays}天）` : ''}`"
                    @mouseenter="setActivePoint(idx, pt.index)"
                    @mouseleave="setActivePoint(idx, null)"
                    @focus="setActivePoint(idx, pt.index)"
                    @blur="setActivePoint(idx, null)"
                  >
                    <circle
                      :cx="pt.cx"
                      :cy="pt.cy"
                      :r="pt.isPartial ? 5 : 3.6"
                      :fill="pt.isPartial ? `url(#pr-hatch-${idx})` : undefined"
                      :class="pt.isPartial ? 'pr-dot pr-dot--partial' : 'pr-dot'"
                    />
                    <text
                      v-if="pt.partialDays"
                      :x="pt.cx"
                      :y="Math.max(12, pt.cy - 8)"
                      text-anchor="middle"
                      class="pr-partial-lbl num"
                    >
                      {{ pt.partialDays }}天
                    </text>
                    <text
                      v-else-if="chart.points.length <= 10"
                      :x="pt.cx"
                      :y="Math.max(12, pt.cy - 7)"
                      text-anchor="middle"
                      class="pr-val-lbl num"
                    >
                      {{ pt.valueText }}
                    </text>
                  </g>
                </template>
              </g>

              <g class="pr-x-axis">
                <template v-for="pt in chart.points" :key="`x-${pt.index}`">
                  <text
                    v-if="pt.index % chart.tickStep === 0 || pt.index === chart.points.length - 1"
                    :x="pt.cx"
                    :y="SVG_H - 12"
                    text-anchor="middle"
                    class="pr-tick-lbl"
                  >
                    {{ pt.xLabel }}
                  </text>
                </template>
              </g>
            </svg>
          </div>

          <div class="pr-readout" aria-live="polite">
            <template v-if="getActivePoint(idx, chart)">
              <span>{{ chart.xTitle || '项目' }}：<strong>{{ getActivePoint(idx, chart)!.xLabel }}</strong></span>
              <span>{{ chart.yTitle || '数值' }}：<strong class="num">{{ getActivePoint(idx, chart)!.valueText }}</strong></span>
              <span v-if="getActivePoint(idx, chart)!.partialDays" class="tag tag-warn">
                不满一周（{{ getActivePoint(idx, chart)!.partialDays }}天）
              </span>
            </template>
            <span v-else class="pr-readout-hint">悬停或选中图表节点可查看精确数值与周期说明</span>
          </div>
        </template>
      </div>
    </section>

    <div v-if="hiddenBlockCount > 0" class="rep-block pr-more-row">
      <span class="pr-more-note">摘要视图已折叠其余 {{ hiddenBlockCount }} 个结果块</span>
      <button type="button" class="btn btn-sm" @click="viewMode = 'full'">展开完整报告</button>
    </div>

    <footer v-if="report.limits.length > 0" class="rep-block pr-limits">
      <h3 class="pr-limits-title">口径与数据限制</h3>
      <ul class="pr-gap-list">
        <li v-for="(limit, lIdx) in report.limits" :key="lIdx">{{ limit }}</li>
      </ul>
    </footer>
  </article>
</template>

<style scoped>
.pr-sheet {
  width: 100%;
}

.pr-head-row {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 10px 14px;
}

.pr-head-main {
  flex: 1 1 260px;
  min-width: 0;
}

.pr-banner {
  margin-top: 10px;
}

.pr-gap-list {
  margin: 4px 0 0;
  padding-left: 18px;
  font-size: var(--yfn-fs-xs);
  color: var(--yfn-text-secondary);
}

.pr-empty {
  color: var(--yfn-text-secondary);
  font-size: var(--yfn-fs-base);
}

.pr-block {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.pr-block-hd {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 6px 12px;
}

.pr-block-title-wrap {
  display: inline-flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
}

.pr-block-title {
  margin: 0;
  font-size: var(--yfn-fs-md);
  font-weight: var(--yfn-fw-bold);
  color: var(--yfn-text-primary);
}

.pr-source-meta {
  display: inline-flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px 10px;
  font-size: var(--yfn-fs-xs);
  color: var(--yfn-text-secondary);
}

.pr-source-btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 7px;
  border-radius: var(--yfn-radius-sm);
  border: 1px solid var(--yfn-brand-200);
  background: var(--yfn-brand-50);
  color: var(--yfn-brand-700);
  font-size: var(--yfn-fs-xs);
  font-weight: var(--yfn-fw-semibold);
  cursor: pointer;
  transition: var(--yfn-transition-colors);
}

.pr-source-btn:hover {
  border-color: var(--yfn-brand-600);
  background: var(--yfn-table-row-hover);
}

.pr-source-sep {
  opacity: 0.65;
}

.pr-cutoff {
  color: var(--yfn-text-secondary);
}

.pr-kpi-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
  gap: 8px;
}

.pr-kpi-card {
  padding: 10px 12px;
  border: 1px solid var(--yfn-border);
  border-radius: var(--yfn-radius-md);
  background: var(--yfn-surface-head);
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.pr-table-sec {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.pr-table-wrap {
  width: 100%;
  overflow-x: auto;
  border: 1px solid var(--yfn-table-border);
  border-radius: var(--yfn-radius-sm);
  background: var(--yfn-table-row-bg);
}

.pr-table {
  width: 100%;
  border-collapse: collapse;
  font-size: var(--yfn-fs-xs);
}

.pr-table th,
.pr-table td {
  padding: 6px 9px;
  border-bottom: 1px solid var(--yfn-table-cell-divider);
  text-align: left;
  color: var(--yfn-text-body);
  white-space: nowrap;
}

.pr-table th {
  background: var(--yfn-table-head-bg);
  color: var(--yfn-table-head-fg);
  font-weight: var(--yfn-fw-semibold);
}

.pr-table tbody tr:last-child td {
  border-bottom: 0;
}

.pr-table tbody tr:hover td {
  background: var(--yfn-table-row-hover);
}

.pr-td-empty {
  text-align: center;
  color: var(--yfn-text-muted);
}

.pr-chart-sec {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.pr-chart-meta {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px 14px;
  font-size: var(--yfn-fs-xs);
  color: var(--yfn-text-secondary);
}

.pr-chart-legend {
  display: inline-flex;
  align-items: center;
  gap: 5px;
}

.pr-hatch-swatch {
  width: 12px;
  height: 12px;
  border-radius: 2px;
  border: 1px solid var(--yfn-warning-600);
  background: repeating-linear-gradient(
    45deg,
    var(--yfn-warning-50),
    var(--yfn-warning-50) 2px,
    var(--yfn-warning-600) 2px,
    var(--yfn-warning-600) 4px
  );
}

.pr-svg-wrap {
  width: 100%;
  overflow-x: auto;
  border: 1px solid var(--yfn-border-subtle);
  border-radius: var(--yfn-radius-md);
  background: var(--yfn-surface-panel);
  padding: 6px;
}

.pr-svg {
  display: block;
  width: 100%;
  min-width: 440px;
  height: auto;
}

.pr-hatch-bg { fill: var(--yfn-warning-50); }
.pr-hatch-line { stroke: var(--yfn-warning-600); }
.pr-grid-line { stroke: var(--yfn-border-subtle); stroke-width: 1; }
.pr-axis-line { stroke: var(--yfn-border-strong); stroke-width: 1; }
.pr-tick-lbl { fill: var(--yfn-text-secondary); font-size: 10px; }
.pr-val-lbl { fill: var(--yfn-text-primary); font-size: 10px; font-weight: 600; }
.pr-partial-lbl { fill: var(--yfn-ochre-hi); font-size: 10px; font-weight: 700; }
.pr-unk-lbl { fill: var(--yfn-text-muted); font-size: 10px; }
.pr-bar { fill: var(--yfn-brand-600); }
.pr-bar--partial { stroke: var(--yfn-warning-600); stroke-width: 1.4; }
.pr-line { stroke: var(--yfn-brand-600); stroke-width: 2; stroke-linejoin: round; stroke-linecap: round; }
.pr-line--partial { stroke: var(--yfn-warning-600); stroke-dasharray: 4 3; }
.pr-dot { fill: var(--yfn-brand-600); stroke: var(--yfn-surface-pure); stroke-width: 1.5; }
.pr-dot--partial { stroke: var(--yfn-warning-600); stroke-width: 1.8; }
.pr-pt-grp { cursor: pointer; outline: none; }
.pr-pt-grp:focus-visible rect,
.pr-pt-grp:focus-visible circle { stroke: var(--yfn-focus-outline); stroke-width: 2; }

.pr-readout {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px 14px;
  min-height: 24px;
  padding: 4px 9px;
  border-radius: var(--yfn-radius-sm);
  background: var(--yfn-surface-head);
  font-size: var(--yfn-fs-xs);
  color: var(--yfn-text-primary);
}

.pr-readout-hint { color: var(--yfn-text-muted); }
.pr-more-row { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; }
.pr-more-note { font-size: var(--yfn-fs-xs); color: var(--yfn-text-secondary); }
.pr-limits-title { margin: 0; font-size: var(--yfn-fs-base); font-weight: var(--yfn-fw-bold); color: var(--yfn-text-primary); }
</style>

<script setup lang="ts">
import { computed, ref } from 'vue'
import {
  describeCountryOption,
  formatSiteBeijingSlot,
  type OrderTimeBlock,
  type OrderTimeDisplay,
  type OrderTimeHeatView,
  type OrderTimeMetric,
  type OrderTimeMultiMode,
  type OrderTimeSiteBlock,
} from '../../../api/salesOrderTime'
import { t, type MessageKey } from '../../../i18n'
import './orderTimeChart.css'

const props = defineProps<{
  current: OrderTimeBlock
  comparison: OrderTimeBlock | null
  sites: readonly OrderTimeSiteBlock[]
  metric: OrderTimeMetric
  display: OrderTimeDisplay
  multiMode: OrderTimeMultiMode
  heatView: OrderTimeHeatView
  selectedCell: { weekday: number; hour: number; siteCode: string | null } | null
}>()

const emit = defineEmits<{
  selectCell: [payload: { weekday: number; hour: number; siteCode: string | null }]
}>()

const HOURS = Array.from({ length: 24 }, (_, i) => String(i).padStart(2, '0'))
const SEQ_CLASSES = ['otc-l0', 'otc-l1', 'otc-l2', 'otc-l3', 'otc-l4', 'otc-l5'] as const
const DIV_CLASSES = ['otc-dn3', 'otc-dn2', 'otc-dn1', 'otc-d0', 'otc-dp1', 'otc-dp2', 'otc-dp3'] as const

const isUnits = computed(() => props.metric === 'units')
const unitWord = computed(() => (isUnits.value ? t('orderTime.unit.units') : t('orderTime.unit.orders')))
const isSplit = computed(() => props.sites.length >= 2 && props.multiMode === 'split')
const isDiff = computed(() => props.comparison !== null && props.heatView === 'diff')
const refYear = computed(() => Number(props.current.period.start?.slice(0, 4)) || 2026)

function dayName(d: number): string {
  return t(`orderTime.day.${d}` as MessageKey)
}

function fmtInt(n: number): string {
  return Math.round(n).toLocaleString('zh-CN')
}

function fmtSharePct(pct: number, validDenom = true): string {
  if (!validDenom) return '—'
  if (pct <= 0) return '0.0%'
  if (pct >= 99.95) return '100%'
  if (pct < 0.05) return '<0.1%'
  return `${pct.toFixed(1)}%`
}

function fmtPp(pp: number, digits = 2): string {
  if (Math.abs(pp) < 0.005) return `0.${'0'.repeat(digits)}pp`
  return `${pp > 0 ? '+' : ''}${pp.toFixed(digits)}pp`
}

function seqLevelClass(val: number, maxVal: number): string {
  if (val <= 0 || maxVal <= 0) return 'otc-l0'
  const r = val / maxVal
  if (r <= 0.2) return 'otc-l1'
  if (r <= 0.4) return 'otc-l2'
  if (r <= 0.6) return 'otc-l3'
  if (r <= 0.8) return 'otc-l4'
  return 'otc-l5'
}

function divLevelClass(pp: number, maxAbs: number): string {
  if (maxAbs <= 0 || Math.abs(pp) < 0.015) return 'otc-d0'
  const r = pp / maxAbs
  if (r >= 0.66) return 'otc-dp3'
  if (r >= 0.33) return 'otc-dp2'
  if (r > 0.05) return 'otc-dp1'
  if (r <= -0.66) return 'otc-dn3'
  if (r <= -0.33) return 'otc-dn2'
  if (r < -0.05) return 'otc-dn1'
  return 'otc-d0'
}

const mergedModel = computed(() => {
  const cur = props.current
  const cmp = props.comparison
  const pick = (c: { orders: number; units: number }): number => (isUnits.value ? c.units : c.orders)
  const dowCounts = cur.period.weekdayCounts
  const calendarDays = cur.period.calendarDays
  const curDenom = pick(cur.total)
  const cmpDenom = cmp ? pick(cmp.total) : 0

  let maxCellShare = 0
  let maxCellCount = 0
  let maxCellDaily = 0
  let maxAbsCellPp = 0

  const grid = Array.from({ length: 7 }, (_, d) => {
    const occ = dowCounts[d] ?? 0
    return Array.from({ length: 24 }, (__, h) => {
      const cell = cur.cells[d]?.[h] ?? { orders: 0, units: 0 }
      const val = pick(cell)
      const share = curDenom > 0 ? (val / curDenom) * 100 : 0
      const daily = occ > 0 ? val / occ : 0
      const pCell = cmp?.cells[d]?.[h] ?? { orders: 0, units: 0 }
      const pVal = cmp ? pick(pCell) : 0
      const pShare = cmpDenom > 0 ? (pVal / cmpDenom) * 100 : 0
      const deltaPp = share - pShare
      if (occ > 0) {
        if (share > maxCellShare) maxCellShare = share
        if (val > maxCellCount) maxCellCount = val
        if (daily > maxCellDaily) maxCellDaily = daily
      }
      if (cmp && Math.abs(deltaPp) > maxAbsCellPp) maxAbsCellPp = Math.abs(deltaPp)
      return { val, share, daily, pVal, pShare, deltaPp, orders: cell.orders, units: cell.units, occ }
    })
  })

  const hours = Array.from({ length: 24 }, (_, h) => {
    const hc = cur.byHour[h] ?? { orders: 0, units: 0 }
    const val = pick(hc)
    const share = curDenom > 0 ? (val / curDenom) * 100 : 0
    const daily = calendarDays > 0 ? val / calendarDays : 0
    const pVal = cmp ? pick(cmp.byHour[h] ?? { orders: 0, units: 0 }) : 0
    const pShare = cmpDenom > 0 ? (pVal / cmpDenom) * 100 : 0
    const deltaPp = share - pShare
    return { val, share, daily, deltaPp, orders: hc.orders, units: hc.units }
  })

  const dows = Array.from({ length: 7 }, (_, d) => {
    const occ = dowCounts[d] ?? 0
    const dc = cur.byWeekday[d] ?? { orders: 0, units: 0 }
    const val = pick(dc)
    const share = curDenom > 0 ? (val / curDenom) * 100 : 0
    const daily = occ > 0 ? val / occ : 0
    const pVal = cmp ? pick(cmp.byWeekday[d] ?? { orders: 0, units: 0 }) : 0
    const pShare = cmpDenom > 0 ? (pVal / cmpDenom) * 100 : 0
    const deltaPp = share - pShare
    return { val, share, daily, deltaPp, orders: dc.orders, units: dc.units, occ }
  })

  const maxHourVal = Math.max(0, ...hours.map((x) => x.val))
  const maxHourDaily = Math.max(0, ...hours.map((x) => x.daily))
  const maxAbsHourPp = Math.max(0, ...hours.map((x) => Math.abs(x.deltaPp)))
  const maxDowVal = Math.max(0, ...dows.map((x) => x.val))
  const maxDowDaily = Math.max(0, ...dows.map((x) => x.daily))
  const maxAbsDowPp = Math.max(0, ...dows.map((x) => Math.abs(x.deltaPp)))

  return {
    dowCounts,
    calendarDays,
    curDenom,
    cmpDenom,
    grid,
    hours,
    dows,
    maxCellShare,
    maxCellCount,
    maxCellDaily,
    maxAbsCellPp,
    maxHourVal,
    maxHourDaily,
    maxAbsHourPp,
    maxDowVal,
    maxDowDaily,
    maxAbsDowPp,
  }
})

const splitModel = computed(() => {
  const pick = (c: { orders: number; units: number }): number => (isUnits.value ? c.units : c.orders)
  const dowCounts = props.current.period.weekdayCounts
  const calendarDays = props.current.period.calendarDays
  const mergedTotal = pick(props.current.total)
  const cmpOn = props.comparison !== null

  let maxShare = 0
  let maxCount = 0
  let maxDaily = 0
  let maxAbsPp = 0

  const cards = props.sites.map((site) => {
    const siteDenom = pick(site.current.total)
    const pSiteDenom = site.comparison ? pick(site.comparison.total) : 0
    const cells = Array.from({ length: 7 }, (_, d) => {
      const occ = dowCounts[d] ?? 0
      return Array.from({ length: 24 }, (__, h) => {
        const c = site.current.cells[d]?.[h] ?? { orders: 0, units: 0 }
        const val = pick(c)
        const share = siteDenom > 0 ? (val / siteDenom) * 100 : 0
        const daily = occ > 0 ? val / occ : 0
        const pc = site.comparison?.cells[d]?.[h] ?? { orders: 0, units: 0 }
        const pVal = site.comparison ? pick(pc) : 0
        const pShare = pSiteDenom > 0 ? (pVal / pSiteDenom) * 100 : 0
        const deltaPp = share - pShare
        if (occ > 0) {
          if (share > maxShare) maxShare = share
          if (val > maxCount) maxCount = val
          if (daily > maxDaily) maxDaily = daily
        }
        if (cmpOn && Math.abs(deltaPp) > maxAbsPp) maxAbsPp = Math.abs(deltaPp)
        return { val, share, daily, pVal, pShare, deltaPp, orders: c.orders, units: c.units, occ }
      })
    })

    const title = describeCountryOption(site.code, site.label).display
    const shareOfMerged = fmtSharePct(mergedTotal > 0 ? (siteDenom / mergedTotal) * 100 : 0, mergedTotal > 0)
    const dailyTotal = calendarDays > 0 ? (siteDenom / calendarDays).toFixed(1) : '0.0'
    const summaryText =
      props.display === 'share'
        ? t('orderTime.split.siteSummaryShare', { val: fmtInt(siteDenom), unit: unitWord.value, share: shareOfMerged })
        : props.display === 'daily'
          ? t('orderTime.split.siteSummaryDaily', { daily: dailyTotal, unit: unitWord.value, val: fmtInt(siteDenom) })
          : t('orderTime.split.siteSummaryCount', { val: fmtInt(siteDenom), unit: unitWord.value })

    let deltaText: string | null = null
    let deltaTone: 'up' | 'down' | 'flat' = 'flat'
    if (cmpOn) {
      if (pSiteDenom <= 0) {
        deltaText = siteDenom > 0 ? t('orderTime.kpi.fromZero') : '0.0%'
        deltaTone = siteDenom > 0 ? 'up' : 'flat'
      } else {
        const pct = ((siteDenom - pSiteDenom) / pSiteDenom) * 100
        deltaText = `${pct > 0 ? '+' : ''}${pct.toFixed(1)}%`
        deltaTone = pct > 0.5 ? 'up' : pct < -0.5 ? 'down' : 'flat'
      }
    }

    return { site, title, siteDenom, pSiteDenom, summaryText, deltaText, deltaTone, cells }
  })

  return { cards, maxShare, maxCount, maxDaily, maxAbsPp }
})

function mergedCellClass(d: number, h: number): string {
  const m = mergedModel.value
  const cell = m.grid[d]![h]!
  if (isDiff.value) return divLevelClass(cell.deltaPp, m.maxAbsCellPp)
  if (cell.occ <= 0) return 'otc-l0'
  if (props.display === 'daily') return seqLevelClass(cell.daily, m.maxCellDaily)
  if (props.display === 'count') return seqLevelClass(cell.val, m.maxCellCount)
  return seqLevelClass(cell.share, m.maxCellShare)
}

function mergedCellText(d: number, h: number): string {
  const m = mergedModel.value
  const cell = m.grid[d]![h]!
  if (isDiff.value) {
    if (cell.occ <= 0 && (props.comparison?.period.weekdayCounts[d] ?? 0) <= 0) return '—'
    if (Math.abs(cell.deltaPp) < 0.05) return '0.0'
    return `${cell.deltaPp > 0 ? '+' : ''}${cell.deltaPp.toFixed(1)}`
  }
  if (cell.occ <= 0 || cell.val <= 0) return '—'
  if (props.display === 'count') return fmtInt(cell.val)
  if (props.display === 'daily') return cell.daily.toFixed(1)
  return fmtSharePct(cell.share, m.curDenom > 0)
}

function splitCellClass(cardIdx: number, d: number, h: number): string {
  const sm = splitModel.value
  const cell = sm.cards[cardIdx]!.cells[d]![h]!
  if (isDiff.value) return divLevelClass(cell.deltaPp, sm.maxAbsPp)
  if (cell.occ <= 0) return 'otc-l0'
  if (props.display === 'daily') return seqLevelClass(cell.daily, sm.maxDaily)
  if (props.display === 'count') return seqLevelClass(cell.val, sm.maxCount)
  return seqLevelClass(cell.share, sm.maxShare)
}

function hourBarText(h: number): string {
  const m = mergedModel.value
  const hr = m.hours[h]!
  if (isDiff.value) return `${hr.deltaPp > 0 ? '+' : ''}${hr.deltaPp.toFixed(1)}`
  if (props.display === 'count') return fmtInt(hr.val)
  if (props.display === 'daily') return hr.daily.toFixed(1)
  return fmtSharePct(hr.share, m.curDenom > 0)
}

function hourBarHeight(h: number): string {
  const m = mergedModel.value
  const hr = m.hours[h]!
  if (isDiff.value) {
    if (m.maxAbsHourPp <= 0 || Math.abs(hr.deltaPp) < 0.01) return '0%'
    return `${Math.max(5, Math.round((Math.abs(hr.deltaPp) / m.maxAbsHourPp) * 100))}%`
  }
  if (props.display === 'daily') {
    if (m.maxHourDaily <= 0 || hr.daily <= 0) return '0%'
    return `${Math.max(4, Math.round((hr.daily / m.maxHourDaily) * 100))}%`
  }
  if (m.maxHourVal <= 0 || hr.val <= 0) return '0%'
  return `${Math.max(4, Math.round((hr.val / m.maxHourVal) * 100))}%`
}

function dowBarText(d: number): string {
  const m = mergedModel.value
  const dw = m.dows[d]!
  if (isDiff.value) return fmtPp(dw.deltaPp, 1)
  if (dw.occ <= 0) return t('orderTime.grid.missingDay', { day: dayName(d) })
  if (props.display === 'count') return fmtInt(dw.val)
  if (props.display === 'daily') return dw.daily.toFixed(1)
  return fmtSharePct(dw.share, m.curDenom > 0)
}

function dowBarWidth(d: number): string {
  const m = mergedModel.value
  const dw = m.dows[d]!
  if (isDiff.value) {
    if (m.maxAbsDowPp <= 0 || Math.abs(dw.deltaPp) < 0.01) return '0%'
    return `${Math.max(3, Math.round((Math.abs(dw.deltaPp) / m.maxAbsDowPp) * 100))}%`
  }
  if (dw.occ <= 0) return '0%'
  if (props.display === 'daily') {
    if (m.maxDowDaily <= 0 || dw.daily <= 0) return '0%'
    return `${Math.max(2, Math.round((dw.daily / m.maxDowDaily) * 100))}%`
  }
  if (m.maxDowVal <= 0 || dw.val <= 0) return '0%'
  return `${Math.max(2, Math.round((dw.val / m.maxDowVal) * 100))}%`
}

const legendMaxLabel = computed<string>(() => {
  if (isDiff.value) {
    const peak = isSplit.value ? splitModel.value.maxAbsPp : mergedModel.value.maxAbsCellPp
    return peak.toFixed(2)
  }
  if (props.display === 'count') {
    const peak = isSplit.value ? splitModel.value.maxCount : mergedModel.value.maxCellCount
    return `${fmtInt(peak)} ${unitWord.value}`
  }
  if (props.display === 'daily') {
    const peak = isSplit.value ? splitModel.value.maxDaily : mergedModel.value.maxCellDaily
    return `${peak.toFixed(1)} ${unitWord.value}`
  }
  const peak = isSplit.value ? splitModel.value.maxShare : mergedModel.value.maxCellShare
  return `${peak.toFixed(1)}%`
})

const axisFocus = ref<{ kind: 'hour' | 'day'; index: number } | null>(null)

function toggleAxisFocus(kind: 'hour' | 'day', index: number): void {
  const cur = axisFocus.value
  if (cur && cur.kind === kind && cur.index === index) axisFocus.value = null
  else axisFocus.value = { kind, index }
}

const axisFocusText = computed<string | null>(() => {
  const f = axisFocus.value
  if (!f || isSplit.value) return null
  const m = mergedModel.value
  if (f.kind === 'hour') {
    const hr = m.hours[f.index]!
    const base = `${HOURS[f.index]}:00–${HOURS[f.index]}:59 · ${fmtInt(hr.orders)} ${t('orderTime.unit.orders')} / ${fmtInt(hr.units)} ${t('orderTime.unit.units')} · ${fmtSharePct(hr.share, m.curDenom > 0)}`
    return props.comparison ? `${base} (${fmtPp(hr.deltaPp)})` : base
  }
  const dw = m.dows[f.index]!
  if (dw.occ <= 0) return `${dayName(f.index)} · ${t('orderTime.grid.missingDay', { day: dayName(f.index) })}`
  const base = `${dayName(f.index)} (×${dw.occ}) · ${fmtInt(dw.orders)} ${t('orderTime.unit.orders')} / ${fmtInt(dw.units)} ${t('orderTime.unit.units')} · ${fmtSharePct(dw.share, m.curDenom > 0)} · ${dw.daily.toFixed(1)}/${dayName(f.index)}`
  return props.comparison ? `${base} (${fmtPp(dw.deltaPp)})` : base
})

interface TipTarget {
  x: number
  y: number
  weekday: number
  hour: number
  siteCode: string | null
}

const tipTarget = ref<TipTarget | null>(null)

function positionAt(clientX: number, clientY: number): { x: number; y: number } {
  const vw = typeof window !== 'undefined' ? window.innerWidth : 1440
  const vh = typeof window !== 'undefined' ? window.innerHeight : 900
  const w = 322
  const h = 210
  let x = clientX + 14
  let y = clientY + 14
  if (x + w > vw - 10) x = clientX - w - 14
  if (y + h > vh - 10) y = clientY - h - 14
  return { x: Math.max(8, x), y: Math.max(8, y) }
}

function showCellTipFromMouse(event: MouseEvent, weekday: number, hour: number, siteCode: string | null): void {
  const pos = positionAt(event.clientX, event.clientY)
  tipTarget.value = { ...pos, weekday, hour, siteCode }
}

function showCellTipFromFocus(event: FocusEvent, weekday: number, hour: number, siteCode: string | null): void {
  const el = event.currentTarget as HTMLElement | null
  if (!el) return
  const rect = el.getBoundingClientRect()
  const pos = positionAt(rect.right, rect.bottom)
  tipTarget.value = { ...pos, weekday, hour, siteCode }
}

function hideTip(): void {
  tipTarget.value = null
}

function isSelected(d: number, h: number, siteCode: string | null): boolean {
  const s = props.selectedCell
  return Boolean(s && s.weekday === d && s.hour === h && s.siteCode === siteCode)
}

const tipViewModel = computed(() => {
  const tt = tipTarget.value
  if (!tt) return null
  const { weekday: d, hour: h, siteCode } = tt
  const occ = props.current.period.weekdayCounts[d] ?? 0
  const cmpOn = props.comparison !== null

  if (siteCode !== null) {
    const card = splitModel.value.cards.find((c) => c.site.code === siteCode)
    if (!card) return null
    const cell = card.cells[d]![h]!
    const bjLines = [formatSiteBeijingSlot(card.site.code, card.site.timeZones, h, refYear.value)]
    return {
      x: tt.x,
      y: tt.y,
      title: `${card.site.code} · ${dayName(d)} ${HOURS[h]}:00–${HOURS[h]}:59`,
      bjLines,
      moreSitesCount: 0,
      orders: fmtInt(cell.orders),
      units: fmtInt(cell.units),
      share: fmtSharePct(cell.share, card.siteDenom > 0),
      occ,
      daily: occ > 0 ? `${cell.daily.toFixed(2)} ${unitWord.value}` : '—',
      cmpOn,
      cmpShare: cmpOn ? fmtSharePct(cell.pShare, card.pSiteDenom > 0) : null,
      deltaPp: cmpOn ? fmtPp(cell.deltaPp) : null,
      deltaPositive: cell.deltaPp >= 0,
    }
  }

  const m = mergedModel.value
  const cell = m.grid[d]![h]!
  const siteList = props.sites
  const bjSites = siteList.slice(0, 4)
  const bjLines =
    bjSites.length > 0
      ? bjSites.map((s) => formatSiteBeijingSlot(s.code, s.timeZones, h, refYear.value))
      : [formatSiteBeijingSlot('ALL', [], h, refYear.value)]
  const prefix = siteList.length === 1 ? `${siteList[0]!.code} · ` : ''

  return {
    x: tt.x,
    y: tt.y,
    title: `${prefix}${dayName(d)} ${HOURS[h]}:00–${HOURS[h]}:59`,
    bjLines,
    moreSitesCount: Math.max(0, siteList.length - 4),
    orders: fmtInt(cell.orders),
    units: fmtInt(cell.units),
    share: fmtSharePct(cell.share, m.curDenom > 0),
    occ,
    daily: occ > 0 ? `${cell.daily.toFixed(2)} ${unitWord.value}` : '—',
    cmpOn,
    cmpShare: cmpOn ? fmtSharePct(cell.pShare, m.cmpDenom > 0) : null,
    deltaPp: cmpOn ? fmtPp(cell.deltaPp) : null,
    deltaPositive: cell.deltaPp >= 0,
  }
})

const rightHeaderTitle = computed(() => t('orderTime.grid.dayTotal'))
const rightHeaderSub = computed(() => {
  if (isDiff.value) return t('orderTime.grid.dayDiffSub')
  if (props.display === 'daily') return t('orderTime.grid.dayDailySub')
  return t('orderTime.grid.dayShareSub')
})
const rightAxisLabel = computed(() => {
  if (isDiff.value) return t('orderTime.heatView.diff')
  if (props.display === 'daily') return isUnits.value ? t('orderTime.display.dailyUnits') : t('orderTime.display.dailyOrders')
  if (props.display === 'count') return isUnits.value ? t('orderTime.filter.metricUnits') : t('orderTime.filter.metricOrders')
  return t('orderTime.display.share')
})
const hourCornerLabel = computed(() => {
  if (isDiff.value) return t('orderTime.grid.hourDiff')
  if (props.display === 'daily') return t('orderTime.grid.hourDaily')
  return t('orderTime.grid.hourTotal')
})
</script>

<template>
  <div class="otc" @mouseleave="hideTip">
    <!-- Subbar: interaction hint / axis focus readout + scale legend -->
    <div class="otc-subbar">
      <div class="otc-subbar__left">
        <span v-if="axisFocusText" class="otc-subbar__focus">{{ axisFocusText }}</span>
        <span v-else>{{ t('orderTime.chart.hint') }}</span>
      </div>

      <div class="otc-legend" aria-hidden="true">
        <template v-if="isDiff">
          <span>{{ t('orderTime.legend.down') }}</span>
          <span class="otc-legend__swatches">
            <span v-for="cls in DIV_CLASSES" :key="cls" class="otc-legend__sw" :class="cls" />
          </span>
          <span>{{ t('orderTime.legend.up', { max: legendMaxLabel }) }}</span>
        </template>
        <template v-else>
          <span>{{ t('orderTime.legend.low') }}</span>
          <span class="otc-legend__swatches">
            <span v-for="cls in SEQ_CLASSES" :key="cls" class="otc-legend__sw" :class="cls" />
          </span>
          <span>
            {{ t('orderTime.legend.high') }} ·
            {{ isSplit ? t('orderTime.legend.sharedScale', { max: legendMaxLabel }) : t('orderTime.legend.maxScale', { max: legendMaxLabel }) }}
          </span>
        </template>
      </div>
    </div>

    <!-- Split Small-Multiple Heatmaps (all selected sites, shared scale) -->
    <div v-if="isSplit" class="otc-sm-grid">
      <article v-for="(card, cIdx) in splitModel.cards" :key="card.site.code" class="otc-sm-card">
        <header class="otc-sm-head">
          <div class="otc-sm-title">
            <span>{{ card.title }}</span>
            <span v-if="card.site.timeZones.length > 0" class="otc-sm-zone">{{ card.site.timeZones.join(' / ') }}</span>
          </div>
          <div class="otc-sm-meta">
            <span>{{ card.summaryText }}</span>
            <span
              v-if="card.deltaText !== null"
              class="otc-sm-delta"
              :class="{ 'otc-sm-delta--down': card.deltaTone === 'down', 'otc-sm-delta--flat': card.deltaTone === 'flat' }"
            >
              {{ card.deltaText }}
            </span>
          </div>
        </header>

        <div class="otc-sm-mini">
          <div class="otc-sm-h" />
          <div v-for="(hr, h) in HOURS" :key="`sh-${h}`" class="otc-sm-h">{{ h % 3 === 0 ? hr : '' }}</div>

          <template v-for="(_, d) in 7" :key="`sd-${d}`">
            <div class="otc-sm-d">{{ dayName(d) }}</div>
            <button
              v-for="(__, h) in HOURS"
              :key="`sc-${d}-${h}`"
              type="button"
              class="otc-sm-cell"
              :class="[splitCellClass(cIdx, d, h), { 'is-selected': isSelected(d, h, card.site.code) }]"
              :aria-label="`${card.site.code} ${dayName(d)} ${HOURS[h]}:00`"
              @mousemove="showCellTipFromMouse($event, d, h, card.site.code)"
              @focus="showCellTipFromFocus($event, d, h, card.site.code)"
              @blur="hideTip"
              @click="hideTip(); emit('selectCell', { weekday: d, hour: h, siteCode: card.site.code })"
            />
          </template>
        </div>
      </article>
    </div>

    <!-- Merged / Single-site 26-Column Heatmap -->
    <div v-else class="otc-wrap">
      <div class="otc-scroll">
        <div class="otc-grid" role="region" :aria-label="t('orderTime.sheet.title')">
          <div class="otc-sticky-rail" aria-hidden="true" />

          <div class="otc-corner otc-sticky" style="grid-row: 1">{{ hourCornerLabel }}</div>
          <button
            v-for="(_, h) in HOURS"
            :key="`hb-${h}`"
            type="button"
            class="otc-hbar"
            :class="{ 'is-hl': axisFocus?.kind === 'hour' && axisFocus.index === h }"
            @mouseenter="axisFocus = { kind: 'hour', index: h }"
            @mouseleave="axisFocus = null"
            @focus="axisFocus = { kind: 'hour', index: h }"
            @blur="axisFocus = null"
            @click="toggleAxisFocus('hour', h)"
          >
            <span class="otc-hbar__val">{{ hourBarText(h) }}</span>
            <span class="otc-hbar__track">
              <span
                class="otc-hbar__fill"
                :class="{ 'otc-hbar__fill--neg': isDiff && (mergedModel.hours[h]?.deltaPp ?? 0) < 0 }"
                :style="{ height: hourBarHeight(h) }"
              />
            </span>
          </button>
          <div class="otc-corner otc-corner--right">
            <span>{{ rightHeaderTitle }}</span>
            <span>{{ rightHeaderSub }}</span>
          </div>

          <div class="otc-corner otc-corner--axis otc-sticky" style="grid-row: 2">{{ t('orderTime.grid.axisCorner') }}</div>
          <div
            v-for="(hr, h) in HOURS"
            :key="`ha-${h}`"
            class="otc-haxis"
            :class="{ 'is-hl': axisFocus?.kind === 'hour' && axisFocus.index === h }"
          >
            {{ hr }}
          </div>
          <div class="otc-haxis otc-haxis--right">
            <span>{{ t('orderTime.grid.dayBars') }}</span>
            <span>{{ rightAxisLabel }}</span>
          </div>

          <template v-for="(_, d) in 7" :key="`row-${d}`">
            <button
              type="button"
              class="otc-dlabel otc-sticky"
              :class="{ 'otc-dlabel--wknd': d >= 5, 'is-hl': axisFocus?.kind === 'day' && axisFocus.index === d }"
              :style="{ gridRow: d + 3 }"
              @mouseenter="axisFocus = { kind: 'day', index: d }"
              @mouseleave="axisFocus = null"
              @focus="axisFocus = { kind: 'day', index: d }"
              @blur="axisFocus = null"
              @click="toggleAxisFocus('day', d)"
            >
              {{ dayName(d) }}
            </button>

            <button
              v-for="(__, h) in HOURS"
              :key="`c-${d}-${h}`"
              type="button"
              class="otc-cell"
              :class="[
                mergedCellClass(d, h),
                {
                  'is-selected': isSelected(d, h, null),
                  'is-cross': (axisFocus?.kind === 'hour' && axisFocus.index === h) || (axisFocus?.kind === 'day' && axisFocus.index === d),
                },
              ]"
              :aria-label="`${dayName(d)} ${HOURS[h]}:00 ${mergedCellText(d, h)}`"
              @mousemove="showCellTipFromMouse($event, d, h, null)"
              @focus="showCellTipFromFocus($event, d, h, null)"
              @blur="hideTip"
              @click="hideTip(); emit('selectCell', { weekday: d, hour: h, siteCode: null })"
            >
              {{ mergedCellText(d, h) }}
            </button>

            <button
              type="button"
              class="otc-dbar"
              :class="{ 'is-hl': axisFocus?.kind === 'day' && axisFocus.index === d }"
              @mouseenter="axisFocus = { kind: 'day', index: d }"
              @mouseleave="axisFocus = null"
              @focus="axisFocus = { kind: 'day', index: d }"
              @blur="axisFocus = null"
              @click="toggleAxisFocus('day', d)"
            >
              <span class="otc-dbar__track">
                <span
                  class="otc-dbar__fill"
                  :class="{ 'otc-dbar__fill--neg': isDiff && (mergedModel.dows[d]?.deltaPp ?? 0) < 0 }"
                  :style="{ width: dowBarWidth(d) }"
                />
              </span>
              <span class="otc-dbar__txt">{{ dowBarText(d) }}</span>
            </button>
          </template>
        </div>
      </div>
    </div>

    <!-- Floating Beijing Time & DST Tooltip -->
    <Teleport to="body">
      <div
        v-if="tipViewModel !== null"
        class="ot-theme otc-tip"
        :style="{ left: `${tipViewModel.x}px`, top: `${tipViewModel.y}px` }"
        role="tooltip"
      >
        <div class="otc-tip__title">
          <span>{{ tipViewModel.title }}</span>
          <span class="otc-tip__tag">{{ t('orderTime.tooltip.localTime') }}</span>
        </div>
        <div class="otc-tip__bj">
          <div v-for="(line, idx) in tipViewModel.bjLines" :key="idx">{{ line }}</div>
          <div v-if="tipViewModel.moreSitesCount > 0" class="otc-tip__more">
            {{ t('orderTime.tooltip.moreSites', { count: tipViewModel.moreSitesCount }) }}
          </div>
        </div>
        <div class="otc-tip__grid">
          <span class="otc-tip__k">{{ t('orderTime.tooltip.ordersUnits') }}</span>
          <span class="otc-tip__v">{{ t('orderTime.tooltip.ordersUnitsVal', { orders: tipViewModel.orders, units: tipViewModel.units }) }}</span>
          <span class="otc-tip__k">{{ t('orderTime.tooltip.share') }}</span>
          <span class="otc-tip__v">{{ tipViewModel.share }}</span>
          <span class="otc-tip__k">{{ t('orderTime.tooltip.daily', { unit: unitWord, days: tipViewModel.occ, day: dayName(tipTarget?.weekday ?? 0) }) }}</span>
          <span class="otc-tip__v">{{ tipViewModel.daily }}</span>
          <template v-if="tipViewModel.cmpOn && tipViewModel.cmpShare !== null && tipViewModel.deltaPp !== null">
            <span class="otc-tip__k">{{ t('orderTime.tooltip.cmpShare') }}</span>
            <span class="otc-tip__v">{{ tipViewModel.cmpShare }}</span>
            <span class="otc-tip__k">{{ t('orderTime.tooltip.deltaPp') }}</span>
            <span class="otc-tip__v" :class="tipViewModel.deltaPositive ? 'otc-tip__v--up' : 'otc-tip__v--down'">{{ tipViewModel.deltaPp }}</span>
          </template>
        </div>
        <div class="otc-tip__hint">{{ t('orderTime.tooltip.clickHint') }}</div>
      </div>
    </Teleport>
  </div>
</template>

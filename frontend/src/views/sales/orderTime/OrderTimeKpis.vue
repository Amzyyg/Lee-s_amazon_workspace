<script setup lang="ts">
import { computed } from 'vue'
import type { OrderTimeBlock, OrderTimeCompareMode, OrderTimeMetric } from '../../../api/salesOrderTime'
import { t, type MessageKey } from '../../../i18n'

const props = defineProps<{
  current: OrderTimeBlock
  comparison: OrderTimeBlock | null
  compare: OrderTimeCompareMode
  metric: OrderTimeMetric
}>()

const emit = defineEmits<{
  selectSlot: [payload: { weekday: number; hour: number }]
}>()

const HOURS = Array.from({ length: 24 }, (_, i) => String(i).padStart(2, '0'))
const isUnits = computed(() => props.metric === 'units')
const unitWord = computed(() => (isUnits.value ? t('orderTime.unit.units') : t('orderTime.unit.orders')))
const cmpOn = computed(() => props.comparison !== null && props.compare !== 'none')
const cmpLabel = computed(() =>
  props.compare === 'lastYear' ? t('orderTime.filter.cmpLastYear') : t('orderTime.filter.cmpPrevious'),
)

function dayName(d: number): string {
  return t(`orderTime.day.${d}` as MessageKey)
}

function fmtInt(n: number): string {
  return Math.round(n).toLocaleString('zh-CN')
}

function fmtPct(pct: number, valid = true): string {
  if (!valid) return '—'
  if (pct <= 0) return '0.0%'
  if (pct >= 99.95) return '100%'
  if (pct < 0.05) return '<0.1%'
  return `${pct.toFixed(1)}%`
}

function fmtPp(pp: number): string {
  if (Math.abs(pp) < 0.005) return '0.00pp'
  return `${pp > 0 ? '+' : ''}${pp.toFixed(2)}pp`
}

function ppTone(pp: number): 'up' | 'down' | 'flat' {
  if (pp > 0.05) return 'up'
  if (pp < -0.05) return 'down'
  return 'flat'
}

const kpis = computed(() => {
  const cur = props.current
  const cmp = props.comparison
  const pick = (c: { orders: number; units: number }): number => (isUnits.value ? c.units : c.orders)

  const curTotal = pick(cur.total)
  const cmpTotal = cmp ? pick(cmp.total) : 0
  const curDays = cur.period.calendarDays
  const cmpDays = cmp?.period.calendarDays ?? 0

  // Card 1: Total + relative delta
  let totalDelta: { text: string; tone: 'up' | 'down' | 'flat' } | null = null
  if (cmpOn.value) {
    if (cmpTotal <= 0) {
      totalDelta = { text: curTotal > 0 ? t('orderTime.kpi.fromZero') : '0.0%', tone: curTotal > 0 ? 'up' : 'flat' }
    } else {
      const pct = ((curTotal - cmpTotal) / cmpTotal) * 100
      totalDelta = {
        text: `${pct > 0 ? '+' : ''}${pct.toFixed(1)}%`,
        tone: pct > 0.5 ? 'up' : pct < -0.5 ? 'down' : 'flat',
      }
    }
  }
  const curDaily = curDays > 0 ? (curTotal / curDays).toFixed(1) : '0.0'
  const cmpDaily = cmpDays > 0 ? (cmpTotal / cmpDays).toFixed(1) : '0.0'

  // Card 2: Top 3 peak slots (strictly val > 0 — never recommend 0-order slots!)
  const positiveSlots: Array<{
    d: number
    h: number
    val: number
    share: number
    deltaPp: number
    tone: 'up' | 'down' | 'flat'
  }> = []
  for (let d = 0; d < 7; d++) {
    if ((cur.period.weekdayCounts[d] ?? 0) <= 0) continue
    for (let h = 0; h < 24; h++) {
      const val = pick(cur.cells[d]?.[h] ?? { orders: 0, units: 0 })
      if (val <= 0) continue
      const share = curTotal > 0 ? (val / curTotal) * 100 : 0
      const pVal = cmp ? pick(cmp.cells[d]?.[h] ?? { orders: 0, units: 0 }) : 0
      const pShare = cmpTotal > 0 ? (pVal / cmpTotal) * 100 : 0
      const deltaPp = share - pShare
      positiveSlots.push({ d, h, val, share, deltaPp, tone: ppTone(deltaPp) })
    }
  }
  positiveSlots.sort((a, b) => b.val - a.val || a.d - b.d || a.h - b.h)
  const top3 = positiveSlots.slice(0, 3)

  // Card 3: Busiest / quietest weekday (among weekdays with occurrences > 0)
  const activeDows = [0, 1, 2, 3, 4, 5, 6].filter((d) => (cur.period.weekdayCounts[d] ?? 0) > 0)
  let maxD = activeDows[0] ?? 0
  let minD = activeDows[0] ?? 0
  for (const d of activeDows) {
    const v = pick(cur.byWeekday[d] ?? { orders: 0, units: 0 })
    if (v > pick(cur.byWeekday[maxD] ?? { orders: 0, units: 0 })) maxD = d
    if (v < pick(cur.byWeekday[minD] ?? { orders: 0, units: 0 })) minD = d
  }
  const dowShare = (block: OrderTimeBlock | null, denom: number, d: number): number =>
    block && denom > 0 ? (pick(block.byWeekday[d] ?? { orders: 0, units: 0 }) / denom) * 100 : 0
  const maxDShare = dowShare(cur, curTotal, maxD)
  const minDShare = dowShare(cur, curTotal, minD)
  const maxDPp = maxDShare - dowShare(cmp, cmpTotal, maxD)
  const minDPp = minDShare - dowShare(cmp, cmpTotal, minD)
  const maxDDaily = ((pick(cur.byWeekday[maxD] ?? { orders: 0, units: 0 })) / Math.max(1, cur.period.weekdayCounts[maxD] ?? 1)).toFixed(1)
  const minDDaily = ((pick(cur.byWeekday[minD] ?? { orders: 0, units: 0 })) / Math.max(1, cur.period.weekdayCounts[minD] ?? 1)).toFixed(1)
  let cmpMaxD = 0
  if (cmp) {
    for (let d = 1; d < 7; d++) {
      if (pick(cmp.byWeekday[d] ?? { orders: 0, units: 0 }) > pick(cmp.byWeekday[cmpMaxD] ?? { orders: 0, units: 0 })) cmpMaxD = d
    }
  }

  // Card 4: Night 00–06 share
  let nightVal = 0
  let cmpNightVal = 0
  for (let h = 0; h < 6; h++) {
    nightVal += pick(cur.byHour[h] ?? { orders: 0, units: 0 })
    if (cmp) cmpNightVal += pick(cmp.byHour[h] ?? { orders: 0, units: 0 })
  }
  const nightShare = curTotal > 0 ? (nightVal / curTotal) * 100 : 0
  const cmpNightShare = cmpTotal > 0 ? (cmpNightVal / cmpTotal) * 100 : 0
  const nightPp = nightShare - cmpNightShare

  // Card 5: Weekend vs Workday daily avg
  const calcGroupDaily = (block: OrderTimeBlock | null) => {
    if (!block) return { wd: 0, wk: 0, wdDays: 0, wkDays: 0, gapPct: 0 }
    let wdSum = 0, wdDays = 0, wkSum = 0, wkDays = 0
    for (let d = 0; d < 7; d++) {
      const v = pick(block.byWeekday[d] ?? { orders: 0, units: 0 })
      const occ = block.period.weekdayCounts[d] ?? 0
      if (d < 5) { wdSum += v; wdDays += occ }
      else { wkSum += v; wkDays += occ }
    }
    const wd = wdDays > 0 ? wdSum / wdDays : 0
    const wk = wkDays > 0 ? wkSum / wkDays : 0
    const gapPct = wd > 0 ? ((wk - wd) / wd) * 100 : 0
    return { wd, wk, wdDays, wkDays, gapPct }
  }
  const curGrp = calcGroupDaily(cur)
  const cmpGrp = calcGroupDaily(cmp)
  const wkndGapDeltaPp = curGrp.gapPct - cmpGrp.gapPct

  return {
    curTotal, cmpTotal, curDays, curDaily, cmpDaily, totalDelta,
    top3,
    maxD, minD, maxDShare, minDShare, maxDPp, minDPp, maxDDaily, minDDaily, cmpMaxD,
    nightVal, cmpNightVal, nightShare, cmpNightShare, nightPp,
    curGrp, cmpGrp, wkndGapDeltaPp,
  }
})
</script>

<template>
  <section class="otk-row" :aria-label="t('orderTime.title')">
    <!-- Card 1: Total Orders / Units + Delta -->
    <article class="otk-card">
      <div class="otk-card__head">
        <span>{{ isUnits ? t('orderTime.kpi.totalUnits') : t('orderTime.kpi.totalOrders') }}</span>
        <span v-if="cmpOn">{{ t('orderTime.kpi.vsPrev', { cmp: cmpLabel }) }}</span>
      </div>
      <div class="otk-card__val">
        <span>{{ fmtInt(kpis.curTotal) }}</span>
        <span
          v-if="kpis.totalDelta !== null"
          class="otk-delta"
          :class="`otk-delta--${kpis.totalDelta.tone}`"
        >
          {{ kpis.totalDelta.text }}
        </span>
      </div>
      <div class="otk-card__sub">
        {{ t('orderTime.kpi.totalSub', { daily: kpis.curDaily, unit: unitWord, days: kpis.curDays }) }}
      </div>
      <div v-if="cmpOn" class="otk-card__sub otk-card__sub--muted">
        {{ t('orderTime.kpi.totalCmpSub', { total: fmtInt(kpis.cmpTotal), unit: unitWord, daily: kpis.cmpDaily }) }}
      </div>
    </article>

    <!-- Card 2: Top 3 Peak Slots (no recommendations when empty, includes pp delta when comparing) -->
    <article class="otk-card">
      <div class="otk-card__head">
        <span>{{ t('orderTime.kpi.topSlots') }}</span>
        <span v-if="kpis.top3.length > 0" class="otk-card__link">{{ t('orderTime.kpi.drillHint') }}</span>
      </div>
      <div v-if="kpis.top3.length === 0" class="otk-empty">{{ t('orderTime.kpi.noTopSlots') }}</div>
      <div v-else class="otk-top3">
        <button
          v-for="(slot, idx) in kpis.top3"
          :key="`${slot.d}-${slot.h}`"
          type="button"
          class="otk-top3__item"
          @click="emit('selectSlot', { weekday: slot.d, hour: slot.h })"
        >
          <span class="otk-top3__left">
            <span class="otk-top3__rank">{{ idx + 1 }}</span>
            <span>{{ t('orderTime.kpi.slotRange', { day: dayName(slot.d), start: HOURS[slot.h]!, end: HOURS[(slot.h + 1) % 24]! }) }}</span>
          </span>
          <span class="otk-top3__right">
            <strong>{{ fmtPct(slot.share, kpis.curTotal > 0) }}</strong>
            <span v-if="cmpOn" class="otk-delta otk-delta--xs" :class="`otk-delta--${slot.tone}`">{{ fmtPp(slot.deltaPp) }}</span>
          </span>
        </button>
      </div>
    </article>

    <!-- Card 3: Busiest / Quietest Weekday + Delta -->
    <article class="otk-card">
      <div class="otk-card__head">
        <span>{{ t('orderTime.kpi.weekdayTitle') }}</span>
        <span>{{ t('orderTime.kpi.weekdayHint') }}</span>
      </div>
      <div class="otk-card__val">
        <span>{{ dayName(kpis.maxD) }} <span class="otk-card__accent">{{ fmtPct(kpis.maxDShare, kpis.curTotal > 0) }}</span></span>
        <span class="otk-card__minor">/ {{ dayName(kpis.minD) }} {{ fmtPct(kpis.minDShare, kpis.curTotal > 0) }}</span>
        <span v-if="cmpOn" class="otk-delta" :class="`otk-delta--${ppTone(kpis.maxDPp)}`">{{ fmtPp(kpis.maxDPp) }}</span>
      </div>
      <div class="otk-card__sub">
        {{ t('orderTime.kpi.weekdaySub', { maxDaily: kpis.maxDDaily, unit: unitWord, minDaily: kpis.minDDaily }) }}
      </div>
      <div v-if="cmpOn" class="otk-card__sub otk-card__sub--muted">
        {{ t('orderTime.kpi.weekdayCmpSub', { delta: fmtPp(kpis.minDPp), cmpDay: dayName(kpis.cmpMaxD) }) }}
      </div>
    </article>

    <!-- Card 4: Night 00–06 Share + Delta -->
    <article class="otk-card">
      <div class="otk-card__head">
        <span>{{ t('orderTime.kpi.nightTitle') }}</span>
        <span>{{ t('orderTime.kpi.nightHint') }}</span>
      </div>
      <div class="otk-card__val">
        <span>{{ fmtPct(kpis.nightShare, kpis.curTotal > 0) }}</span>
        <span v-if="cmpOn" class="otk-delta" :class="`otk-delta--${ppTone(kpis.nightPp)}`">{{ fmtPp(kpis.nightPp) }}</span>
      </div>
      <div class="otk-card__sub">{{ t('orderTime.kpi.nightSub', { count: fmtInt(kpis.nightVal), unit: unitWord }) }}</div>
      <div v-if="cmpOn" class="otk-card__sub otk-card__sub--muted">
        {{ t('orderTime.kpi.nightCmpSub', { share: fmtPct(kpis.cmpNightShare, kpis.cmpTotal > 0), count: fmtInt(kpis.cmpNightVal), unit: unitWord }) }}
      </div>
    </article>

    <!-- Card 5: Weekend vs Workday Daily Avg + Delta -->
    <article class="otk-card">
      <div class="otk-card__head">
        <span>{{ t('orderTime.kpi.wkndTitle') }}</span>
        <span>{{ kpis.curGrp.gapPct >= 0 ? t('orderTime.kpi.wkndHigher') : t('orderTime.kpi.wdHigher') }}</span>
      </div>
      <div class="otk-card__val">
        <span>{{ kpis.curGrp.wkDays > 0 ? kpis.curGrp.wk.toFixed(1) : '—' }}</span>
        <span class="otk-card__minor">
          {{ t('orderTime.kpi.perDay', { wd: kpis.curGrp.wdDays > 0 ? kpis.curGrp.wd.toFixed(1) : '—', unit: unitWord }) }}
        </span>
        <span v-if="cmpOn" class="otk-delta" :class="`otk-delta--${ppTone(kpis.wkndGapDeltaPp)}`">
          {{ fmtPp(kpis.wkndGapDeltaPp) }}
        </span>
      </div>
      <div class="otk-card__sub">
        {{ t('orderTime.kpi.wkndSub', { pct: `${kpis.curGrp.gapPct >= 0 ? '+' : ''}${kpis.curGrp.gapPct.toFixed(1)}%` }) }}
      </div>
      <div v-if="cmpOn" class="otk-card__sub otk-card__sub--muted">
        {{ t('orderTime.kpi.wkndCmpSub', { wknd: kpis.cmpGrp.wk.toFixed(1), wd: kpis.cmpGrp.wd.toFixed(1), unit: unitWord }) }}
      </div>
    </article>
  </section>
</template>

<style scoped>
.otk-row {
  display: grid;
  grid-template-columns: repeat(5, minmax(0, 1fr));
  gap: 8px;
}
@media (max-width: 1260px) { .otk-row { grid-template-columns: repeat(3, minmax(0, 1fr)); } }
@media (max-width: 780px) { .otk-row { grid-template-columns: 1fr; } }

.otk-card {
  background: var(--yfn-surface-panel);
  border: 1px solid var(--yfn-border);
  border-radius: var(--yfn-radius-panel);
  box-shadow: var(--yfn-shadow-panel);
  padding: 8px 11px;
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
}
.otk-card__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  font-size: var(--yfn-fs-xs);
  font-weight: var(--yfn-fw-semibold);
  color: var(--yfn-text-muted);
}
.otk-card__link { color: var(--ot-blue-600); }
.otk-card__val {
  font-size: var(--yfn-fs-xl);
  font-weight: var(--yfn-fw-bold);
  color: var(--yfn-text-primary);
  font-family: var(--yfn-font-mono);
  line-height: 1.2;
  display: flex;
  align-items: baseline;
  gap: 6px;
  flex-wrap: wrap;
}
.otk-card__accent { font-size: 13px; color: var(--ot-blue-700); }
.otk-card__minor { font-size: 12px; color: var(--yfn-text-muted); font-weight: var(--yfn-fw-medium); }
.otk-card__sub { font-size: var(--yfn-fs-xs); color: var(--yfn-text-secondary); line-height: 1.35; }
.otk-card__sub--muted { color: var(--yfn-text-muted); }

.otk-delta {
  font-size: 11px;
  font-weight: var(--yfn-fw-semibold);
  padding: 0 5px;
  border-radius: 3px;
  font-family: var(--yfn-font-mono);
  white-space: nowrap;
}
.otk-delta--xs { font-size: 10px; padding: 0 4px; }
.otk-delta--up { background: var(--ot-blue-50); color: var(--ot-blue-700); border: 1px solid var(--ot-blue-200); }
.otk-delta--down { background: var(--ot-orange-bg); color: var(--ot-orange-fg); border: 1px solid var(--ot-orange-border); }
.otk-delta--flat { background: var(--yfn-surface-sunken); color: var(--yfn-text-muted); border: 1px solid var(--yfn-border-subtle); }

.otk-top3 { display: flex; flex-direction: column; gap: 3px; margin-top: 1px; }
.otk-top3__item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  padding: 2px 6px;
  border-radius: 4px;
  background: var(--yfn-surface-subtle);
  border: 1px solid var(--yfn-border-subtle);
  font: inherit;
  font-size: var(--yfn-fs-xs);
  cursor: pointer;
  text-align: left;
  color: var(--yfn-text-primary);
}
.otk-top3__item:hover { background: var(--ot-blue-50); border-color: var(--ot-blue-200); color: var(--ot-blue-700); }
.otk-top3__left { display: inline-flex; align-items: center; gap: 5px; min-width: 0; }
.otk-top3__right { display: inline-flex; align-items: center; gap: 4px; font-family: var(--yfn-font-mono); flex: none; }
.otk-top3__rank {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 14px;
  height: 14px;
  border-radius: 3px;
  background: var(--ot-blue-600);
  color: var(--yfn-text-inverse);
  font-size: 10px;
  font-weight: var(--yfn-fw-bold);
  flex: none;
}
.otk-empty { font-size: var(--yfn-fs-xs); color: var(--yfn-text-muted); padding: 4px 0; }
</style>

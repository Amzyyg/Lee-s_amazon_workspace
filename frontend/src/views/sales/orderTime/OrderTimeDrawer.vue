<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted } from 'vue'
import type { ApiError } from '../../../api/http'
import {
  describeCountryOption,
  formatSiteBeijingSlot,
  type OrderTimeBlock,
  type OrderTimeCellResponse,
  type OrderTimeMetric,
  type OrderTimeSiteBlock,
} from '../../../api/salesOrderTime'
import StateNotice from '../../../components/state/StateNotice.vue'
import { t, type MessageKey } from '../../../i18n'

const props = defineProps<{
  target: { weekday: number; hour: number; siteCode: string | null } | null
  current: OrderTimeBlock | null
  comparison: OrderTimeBlock | null
  sites: readonly OrderTimeSiteBlock[]
  metric: OrderTimeMetric
  loading: boolean
  error: ApiError | null
  data: OrderTimeCellResponse | null
}>()

const emit = defineEmits<{
  close: []
  retry: []
  changeSiteScope: [siteCode: string | null]
}>()

const HOURS = Array.from({ length: 24 }, (_, i) => String(i).padStart(2, '0'))
const isUnits = computed(() => props.metric === 'units')
const unitWord = computed(() => (isUnits.value ? t('orderTime.unit.units') : t('orderTime.unit.orders')))
const refYear = computed(() => Number(props.current?.period.start?.slice(0, 4)) || 2026)

function dayName(d: number): string {
  return t(`orderTime.day.${d}` as MessageKey)
}

function fmtInt(n: number): string {
  return Math.round(n).toLocaleString('zh-CN')
}

function fmtPct(part: number, whole: number): string {
  if (whole <= 0) return '—'
  if (part <= 0) return '0.0%'
  const pct = (part / whole) * 100
  if (pct >= 99.95) return '100%'
  if (pct < 0.05) return '<0.1%'
  return `${pct.toFixed(1)}%`
}

function fmtPp(pp: number): string {
  if (Math.abs(pp) < 0.005) return '0.00pp'
  return `${pp > 0 ? '+' : ''}${pp.toFixed(2)}pp`
}

const focusSiteBlock = computed<OrderTimeSiteBlock | null>(() => {
  const code = props.target?.siteCode
  if (!code) return null
  return props.sites.find((s) => s.code === code) ?? null
})

const siteZonesMap = computed(() => {
  const map = new Map<string, readonly string[]>()
  for (const s of props.sites) map.set(s.code, s.timeZones)
  return map
})

const summaryModel = computed(() => {
  const tgt = props.target
  const cur = props.current
  if (!tgt || !cur) return null
  const { weekday: d, hour: h, siteCode } = tgt
  const occ = cur.period.weekdayCounts[d] ?? 0
  const fs = focusSiteBlock.value

  const boardCell = fs ? (fs.current.cells[d]?.[h] ?? { orders: 0, units: 0 }) : (cur.cells[d]?.[h] ?? { orders: 0, units: 0 })
  const orders = props.data ? props.data.total.orders : boardCell.orders
  const units = props.data ? props.data.total.units : boardCell.units
  const curVal = isUnits.value ? boardCell.units : boardCell.orders
  const curDenom = fs
    ? (isUnits.value ? fs.current.total.units : fs.current.total.orders)
    : (isUnits.value ? cur.total.units : cur.total.orders)
  const share = fmtPct(curVal, curDenom)
  const daily = occ > 0 ? `${(curVal / occ).toFixed(1)} ${unitWord.value}` : '—'

  let deltaPp: string | null = null
  let deltaUp = true
  if (props.comparison !== null) {
    const pCell = fs
      ? (fs.comparison?.cells[d]?.[h] ?? { orders: 0, units: 0 })
      : (props.comparison.cells[d]?.[h] ?? { orders: 0, units: 0 })
    const pDenom = fs
      ? (fs.comparison ? (isUnits.value ? fs.comparison.total.units : fs.comparison.total.orders) : 0)
      : (isUnits.value ? props.comparison.total.units : props.comparison.total.orders)
    const pVal = isUnits.value ? pCell.units : pCell.orders
    const curSh = curDenom > 0 ? (curVal / curDenom) * 100 : 0
    const cmpSh = pDenom > 0 ? (pVal / pDenom) * 100 : 0
    const diff = curSh - cmpSh
    deltaPp = fmtPp(diff)
    deltaUp = diff >= 0
  }

  const prefix = siteCode
    ? `${siteCode} · `
    : props.sites.length > 1
      ? t('orderTime.drawer.mergedPrefix', { count: props.sites.length })
      : props.sites[0]
        ? `${props.sites[0].code} · `
        : ''
  const title = `${prefix}${dayName(d)} ${HOURS[h]}:00–${HOURS[h]}:59`

  const bjSource = fs ? [fs] : props.sites.slice(0, 3)
  const bjLines = bjSource.map((s) => formatSiteBeijingSlot(s.code, s.timeZones, h, refYear.value))
  const subtitle = bjLines.join('；') + (!fs && props.sites.length > 3 ? ` (+${props.sites.length - 3})` : '')

  return { orders, units, share, daily, deltaPp, deltaUp, title, subtitle, hourStr: HOURS[h]! }
})

function onKeydown(event: KeyboardEvent): void {
  if (event.key === 'Escape' && props.target !== null) {
    emit('close')
  }
}

onMounted(() => window.addEventListener('keydown', onKeydown))
onBeforeUnmount(() => window.removeEventListener('keydown', onKeydown))
</script>

<template>
  <Teleport to="body">
    <template v-if="target !== null && summaryModel !== null">
      <div class="ot-theme otd-scrim" @click="emit('close')" />
      <aside class="ot-theme otd" role="dialog" aria-modal="true" :aria-label="summaryModel.title">
        <header class="otd__head">
          <div class="otd__head-text">
            <h3 class="otd__title">{{ summaryModel.title }}</h3>
            <div class="otd__sub">{{ summaryModel.subtitle }}</div>
          </div>
          <button type="button" class="otd__close" :aria-label="t('common.dismiss')" @click="emit('close')">×</button>
        </header>

        <div class="otd__body">
          <div class="otd-stats">
            <div class="otd-stat">
              <div class="otd-stat__k">{{ t('orderTime.drawer.statOrders') }}</div>
              <div class="otd-stat__v">{{ fmtInt(summaryModel.orders) }}</div>
            </div>
            <div class="otd-stat">
              <div class="otd-stat__k">{{ t('orderTime.drawer.statUnits') }}</div>
              <div class="otd-stat__v">{{ fmtInt(summaryModel.units) }}</div>
            </div>
            <div class="otd-stat">
              <div class="otd-stat__k">{{ t('orderTime.drawer.statShare') }}</div>
              <div class="otd-stat__v otd-stat__v--blue">{{ summaryModel.share }}</div>
            </div>
            <div class="otd-stat">
              <div class="otd-stat__k">{{ t('orderTime.drawer.statDaily') }}</div>
              <div class="otd-stat__v">
                <span>{{ summaryModel.daily }}</span>
                <span
                  v-if="summaryModel.deltaPp !== null"
                  class="otd-stat__delta"
                  :class="summaryModel.deltaUp ? 'otd-stat__delta--up' : 'otd-stat__delta--down'"
                >
                  {{ summaryModel.deltaPp }}
                </span>
              </div>
            </div>
          </div>

          <div v-if="error !== null">
            <StateNotice kind="error" :title="t('state.error.generic')" :detail="error.detail ?? error.reason ?? error.message">
              <template #actions>
                <button type="button" class="otd-btn" @click="emit('retry')">{{ t('state.retry') }}</button>
              </template>
            </StateNotice>
          </div>

          <div v-else-if="loading || data === null" class="otd-loading" aria-busy="true">
            <div class="otd-loading__txt">{{ t('orderTime.drawer.loading') }}</div>
            <div v-for="r in 5" :key="r" class="otd-loading__bar" />
          </div>

          <template v-else>
            <!-- Top ASINs Section -->
            <section class="otd-sec">
              <div class="otd-sec__head">
                <span class="otd-sec__title">{{ t('orderTime.drawer.topAsins') }}</span>
                <span class="otd-sec__hint">{{ t('orderTime.drawer.asinShareHint') }}</span>
              </div>

              <table class="otd-table">
                <thead>
                  <tr>
                    <th>{{ t('orderTime.drawer.colAsin') }}</th>
                    <th class="num">{{ t('orderTime.drawer.colOrders') }}</th>
                    <th class="num">{{ t('orderTime.drawer.colUnits') }}</th>
                    <th class="num">{{ t('orderTime.drawer.colShare') }}</th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-if="data.asins.length === 0 && data.otherAsins.orders === 0">
                    <td colspan="4" class="otd-empty">{{ t('orderTime.drawer.noAsins') }}</td>
                  </tr>
                  <tr v-for="a in data.asins" :key="a.asin">
                    <td>
                      <span class="otd-asin">{{ a.asin }}</span>
                      <span v-if="a.title" class="otd-asin-title" :title="a.title">{{ a.title }}</span>
                    </td>
                    <td class="num">{{ fmtInt(a.orders) }}</td>
                    <td class="num">{{ fmtInt(a.units) }}</td>
                    <td class="num">
                      <span class="otd-mbar">
                        <span
                          class="otd-mbar__fill"
                          :style="{ width: `${data.total.orders > 0 ? Math.min(100, (a.orders / data.total.orders) * 100) : 0}%` }"
                        />
                      </span>
                      {{ fmtPct(a.orders, data.total.orders) }}
                    </td>
                  </tr>
                  <tr v-if="data.otherAsins.orders > 0 || data.otherAsins.units > 0" class="otd-row--other">
                    <td><strong>{{ t('orderTime.drawer.otherAsins') }}</strong></td>
                    <td class="num">{{ fmtInt(data.otherAsins.orders) }}</td>
                    <td class="num">{{ fmtInt(data.otherAsins.units) }}</td>
                    <td class="num">{{ fmtPct(data.otherAsins.orders, data.total.orders) }}</td>
                  </tr>
                </tbody>
              </table>
              <p class="otd-note">{{ t('orderTime.drawer.multiAsinNote') }}</p>
            </section>

            <!-- Site Breakdown Section -->
            <section class="otd-sec">
              <div class="otd-sec__head">
                <span class="otd-sec__title">{{ t('orderTime.drawer.siteSplit', { hour: summaryModel.hourStr }) }}</span>
                <button
                  v-if="target.siteCode !== null && sites.length > 1"
                  type="button"
                  class="otd-link"
                  @click="emit('changeSiteScope', null)"
                >
                  {{ t('orderTime.drawer.allSitesBtn') }}
                </button>
              </div>

              <table class="otd-table">
                <thead>
                  <tr>
                    <th>{{ t('orderTime.drawer.colSite') }}</th>
                    <th class="num">{{ t('orderTime.drawer.colOrders') }}</th>
                    <th class="num">{{ t('orderTime.drawer.colUnits') }}</th>
                    <th class="num">{{ t('orderTime.drawer.colShare') }}</th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-if="data.sites.length === 0">
                    <td colspan="4" class="otd-empty">{{ t('orderTime.drawer.noAsins') }}</td>
                  </tr>
                  <tr
                    v-for="s in data.sites"
                    :key="s.code"
                    :class="{ 'is-focused': target.siteCode === s.code, 'is-clickable': sites.length > 1 }"
                    @click="sites.length > 1 && emit('changeSiteScope', target.siteCode === s.code ? null : s.code)"
                  >
                    <td>
                      <strong>{{ describeCountryOption(s.code, s.label).display }}</strong>
                      <span class="otd-asin-title">{{ formatSiteBeijingSlot(s.code, siteZonesMap.get(s.code) ?? [], target.hour, refYear) }}</span>
                    </td>
                    <td class="num">{{ fmtInt(s.orders) }}</td>
                    <td class="num">{{ fmtInt(s.units) }}</td>
                    <td class="num">{{ fmtPct(s.orders, data.total.orders) }}</td>
                  </tr>
                </tbody>
              </table>
            </section>
          </template>
        </div>
      </aside>
    </template>
  </Teleport>
</template>

<style scoped>
.otd-scrim {
  position: fixed;
  inset: 0;
  z-index: 95;
  background: var(--yfn-scrim);
}
.otd {
  position: fixed;
  top: 0;
  right: 0;
  bottom: 0;
  z-index: 100;
  width: 452px;
  max-width: 96vw;
  background: var(--yfn-surface-panel);
  border-left: 1px solid var(--yfn-border-strong);
  box-shadow: var(--ot-drawer-shadow);
  display: flex;
  flex-direction: column;
}
.otd__head {
  padding: 10px 14px;
  background: var(--yfn-surface-head);
  border-bottom: 1px solid var(--yfn-border);
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 10px;
}
.otd__head-text { min-width: 0; }
.otd__title { margin: 0; font-size: var(--yfn-fs-lg); font-weight: var(--yfn-fw-bold); color: var(--yfn-text-primary); }
.otd__sub { font-size: var(--yfn-fs-xs); color: var(--ot-blue-700); margin-top: 2px; line-height: 1.4; }
.otd__close {
  flex: none;
  width: 26px;
  height: 26px;
  border: 1px solid var(--yfn-border-control);
  border-radius: var(--yfn-radius-sm);
  background: var(--yfn-surface-panel);
  color: var(--yfn-text-secondary);
  cursor: pointer;
  font-size: 15px;
  line-height: 1;
}
.otd__close:hover { border-color: var(--ot-blue-600); color: var(--ot-blue-700); background: var(--ot-blue-50); }
.otd__body {
  flex: 1;
  overflow-y: auto;
  padding: 12px 14px 18px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.otd-stats { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 6px; }
.otd-stat {
  background: var(--yfn-surface-subtle);
  border: 1px solid var(--yfn-border);
  border-radius: var(--yfn-radius-md);
  padding: 6px 8px;
  min-width: 0;
}
.otd-stat__k { font-size: 10.5px; color: var(--yfn-text-muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.otd-stat__v {
  font-family: var(--yfn-font-mono);
  font-size: 13px;
  font-weight: var(--yfn-fw-bold);
  color: var(--yfn-text-primary);
  margin-top: 2px;
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 4px;
}
.otd-stat__v--blue { color: var(--ot-blue-700); }
.otd-stat__delta { font-size: 10.5px; font-weight: var(--yfn-fw-semibold); }
.otd-stat__delta--up { color: var(--ot-blue-700); }
.otd-stat__delta--down { color: var(--ot-orange-fg); }

.otd-sec { display: flex; flex-direction: column; gap: 6px; }
.otd-sec__head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.otd-sec__title { font-size: var(--yfn-fs-base); font-weight: var(--yfn-fw-bold); color: var(--yfn-text-primary); }
.otd-sec__hint { font-size: var(--yfn-fs-xs); color: var(--yfn-text-muted); }
.otd-link {
  border: 0;
  background: transparent;
  padding: 0;
  color: var(--ot-blue-600);
  font: inherit;
  font-size: var(--yfn-fs-xs);
  font-weight: var(--yfn-fw-semibold);
  cursor: pointer;
}
.otd-link:hover { text-decoration: underline; }

.otd-table {
  width: 100%;
  border-collapse: collapse;
  background: var(--yfn-surface-panel);
  border: 1px solid var(--yfn-border);
  border-radius: var(--yfn-radius-md);
  overflow: hidden;
}
.otd-table th,
.otd-table td {
  padding: 5px 7px;
  border-bottom: 1px solid var(--yfn-border-subtle);
  font-size: var(--yfn-fs-sm);
  text-align: left;
  vertical-align: middle;
}
.otd-table th { background: var(--yfn-surface-head); color: var(--yfn-text-secondary); font-weight: var(--yfn-fw-semibold); }
.otd-table tr:last-child td { border-bottom: 0; }
.otd-table th.num,
.otd-table td.num { text-align: right; font-family: var(--yfn-font-mono); white-space: nowrap; }
.otd-table tr.is-clickable { cursor: pointer; }
.otd-table tr.is-clickable:hover { background: var(--ot-blue-50); }
.otd-table tr.is-focused { background: var(--ot-blue-50); }
.otd-row--other { background: var(--yfn-surface-subtle); }
.otd-asin { font-family: var(--yfn-font-mono); font-weight: var(--yfn-fw-semibold); color: var(--ot-blue-700); display: block; }
.otd-asin-title { display: block; color: var(--yfn-text-secondary); font-size: var(--yfn-fs-xs); max-width: 196px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.otd-mbar { width: 42px; height: 6px; background: var(--yfn-surface-sunken); border-radius: 3px; overflow: hidden; display: inline-block; vertical-align: middle; margin-right: 4px; }
.otd-mbar__fill { height: 100%; background: var(--ot-blue-600); display: block; }
.otd-empty { text-align: center !important; color: var(--yfn-text-muted); padding: 12px !important; }
.otd-note { margin: 0; font-size: 10.5px; color: var(--yfn-text-muted); line-height: 1.4; }
.otd-btn {
  height: 25px;
  padding: 0 10px;
  border: 1px solid var(--yfn-border-control);
  border-radius: var(--yfn-radius-md);
  background: var(--yfn-surface-panel);
  color: var(--yfn-text-primary);
  font: inherit;
  font-size: var(--yfn-fs-sm);
  cursor: pointer;
}
.otd-loading { display: flex; flex-direction: column; gap: 6px; padding: 8px 0; }
.otd-loading__txt { font-size: var(--yfn-fs-xs); color: var(--yfn-text-muted); }
.otd-loading__bar { height: 28px; border-radius: var(--yfn-radius-sm); background: var(--yfn-skel-base); }
</style>

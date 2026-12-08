<script setup lang="ts">
// 固定ASIN / Fixed ASIN: one row per observed ASIN x the 24 hours of one stored day. Each ranked cell is compared with the
// SAME ASIN in the IMMEDIATELY preceding hour only (same keyword, site, day and scope): better = green ▲, worse = red ▼,
// unchanged / gap / partial / unknown page / hour 0 = neutral (no midnight fallback, no absolute rank tint). Sponsored and
// all positions restart per page, so they compare as (page, position) and show a compact page tag. Presentational only.
import { t } from '../../../i18n'
import type { AmzKeywordMatrixRow, AmzScope } from '../../../types/amazonMonitor'
import AmzHourHead from './AmzHourHead.vue'
import AmzImage from './AmzImage.vue'
import { hourLabel, orDash, pageTag, placementLabel, placementShort, rankPhrase, shortTitle, usesPages, type CellView, type HourColumn } from './amazonMonitorModel'

const props = defineProps<{
  columns: HourColumn[]
  rows: { row: AmzKeywordMatrixRow; cells: CellView[] }[]
  total: number
  selectedHour: number | null
  highlightAsin: string | null
  scope: AmzScope
  topN: number
  step: number
  hasPartial: boolean
}>()
const emit = defineEmits<{ hour: [hour: number]; highlight: [asin: string]; more: [] }>()

function cellText(cell: CellView): string {
  if (cell.kind === 'ranked') return String(cell.rank)
  if (cell.kind === 'observedNoRank') return '•'
  return cell.kind === 'missingHour' ? '' : '·'
}
function trendText(cell: CellView): string {
  if (cell.kind !== 'ranked') return ''
  if (cell.trend === 'none' || cell.fromRank === null) return t('amz.kw.trend.none')
  if (cell.trend === 'same') return t('amz.kw.trend.same')
  const from = rankPhrase(props.scope, cell.fromRank, cell.fromPage)
  return t(cell.trend === 'up' ? 'amz.kw.trend.up' : 'amz.kw.trend.down', { from })
}
function cellTitle(cell: CellView): string {
  const hourText = hourLabel(cell.hour)
  if (cell.kind === 'missingHour') return t('amz.kw.cell.missingHour', { hour: hourText })
  if (cell.kind === 'notObserved') return t('amz.kw.cell.notObserved', { hour: hourText, topN: props.topN })
  if (cell.kind === 'observedNoRank') return t('amz.kw.cell.observedNoRank', { hour: hourText })
  const placements = cell.placements.map(placementLabel).join(' / ')
  return [`${hourText} · ${rankPhrase(props.scope, cell.rank ?? 0, cell.pageNumber)}`, placements, trendText(cell)].filter(Boolean).join(' · ')
}
/** Placement marks only where they add information: an organic-scope cell that is organic needs no mark. */
function marks(cell: CellView): string[] {
  if (cell.placements.length === 0) return []
  if (props.scope !== 'all' && cell.placements.every((value) => value.trim().toLowerCase() === props.scope)) return []
  return [...new Set(cell.placements.map(placementShort))]
}
</script>

<template>
  <section class="mx" :aria-label="t('amz.kw.mode.asin')">
    <ul class="mx__legend" :aria-label="t('amz.kw.legend')">
      <li><span class="mx-key mx-key--up">5▲</span>{{ t('amz.kw.legend.up') }}</li>
      <li><span class="mx-key mx-key--down">8▼</span>{{ t('amz.kw.legend.down') }}</li>
      <li v-if="usesPages(scope)"><span class="mx-key">P2</span>{{ t('amz.kw.legend.page') }}</li>
      <li><span class="mx-key">•</span>{{ t('amz.kw.legend.noRank') }}</li>
      <li><span class="mx-key mx-key--none">·</span>{{ t('amz.kw.legend.notObserved') }}</li>
      <li><span class="mx-key mx-key--missing" />{{ t('amz.kw.legend.missingHour') }}</li>
      <li v-if="hasPartial"><span class="mx-key mx-key--partial">!</span>{{ t('amz.kw.legend.partial') }}</li>
      <li><span class="mx-key mx-key--focus">★</span>{{ t('amz.kw.legend.focused') }}</li>
    </ul>

    <div class="mx__scroll" tabindex="0" role="region" :aria-label="t('amz.kw.mode.asin')">
      <table class="mx__table">
        <colgroup><col class="mx__col-asin" /><col v-for="column in columns" :key="column.hour" /></colgroup>
        <thead>
          <tr>
            <th class="mx__asin" scope="col">{{ t('amz.kw.asinCol') }}</th>
            <AmzHourHead :columns="columns" :selected-hour="selectedHour" @hour="emit('hour', $event)" />
          </tr>
        </thead>
        <tbody>
          <tr v-if="rows.length === 0"><td :colspan="columns.length + 1" class="mx__empty">{{ t('amz.kw.matrixEmpty') }}</td></tr>
          <tr v-for="item in rows" :key="item.row.asin" class="mx__row" :class="{ 'mx__row--focus': item.row.focused, 'mx__row--hl': item.row.asin === highlightAsin }">
            <th class="mx__asin" scope="row">
              <button type="button" class="mx__abtn" :aria-pressed="item.row.asin === highlightAsin" :title="item.row.title ?? item.row.asin" @click="emit('highlight', item.row.asin)">
                <AmzImage :src="item.row.imageUrl" :size="22" />
                <span class="mx__atext">
                  <span class="mx__aid">{{ item.row.asin }}<span v-if="item.row.focused" class="mx__star" aria-hidden="true">★</span><span v-if="item.row.focused" class="yfn-sr-only">{{ t('amz.kw.focused') }}</span></span>
                  <span class="mx__atitle" aria-hidden="true">{{ item.row.title === null ? orDash(null) : shortTitle(item.row.title, 24) }}</span>
                  <span v-if="item.row.title" class="yfn-sr-only">{{ item.row.title }}</span>
                </span>
              </button>
            </th>
            <td
              v-for="cell in item.cells"
              :key="cell.hour"
              class="mx-cell"
              :class="[`mx-cell--${cell.kind}`, `mx-cell--${cell.trend}`, { 'mx-cell--partial': cell.hourState === 'partial', 'mx-cell--sel': cell.hour === selectedHour }]"
              :title="cellTitle(cell)"
            >
              <span class="yfn-sr-only">{{ cellTitle(cell) }}</span>
              <span v-if="cell.kind === 'ranked' && pageTag(scope, cell.pageNumber)" class="mx-cell__pg" aria-hidden="true">{{ pageTag(scope, cell.pageNumber) }}</span>
              <span class="mx-cell__v" aria-hidden="true">{{ cellText(cell) }}<span v-if="cell.trend === 'up'" class="mx-cell__arr">▲</span><span v-else-if="cell.trend === 'down'" class="mx-cell__arr">▼</span></span>
              <span v-if="marks(cell).length > 0" class="mx-cell__pl" aria-hidden="true">{{ marks(cell).join(' ') }}</span>
            </td>
          </tr>
        </tbody>
      </table>
    </div>

    <p class="mx__foot">
      <span>{{ t('amz.kw.matrixShown', { shown: rows.length, total }) }}</span>
      <el-button v-if="rows.length < total" link type="primary" data-amz="matrix-more" @click="emit('more')">{{ t('amz.kw.showMore', { step }) }}</el-button>
    </p>
  </section>
</template>

<style scoped>
.mx { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
.mx__legend { display: flex; flex-wrap: wrap; gap: 4px 12px; margin: 0; padding: 0; list-style: none; color: var(--yfn-text-secondary); font-size: 11px; }
.mx__legend li { display: inline-flex; align-items: center; gap: 4px; }
.mx-key { display: inline-flex; align-items: center; justify-content: center; min-width: 20px; height: 17px; padding: 0 4px; border: 1px solid var(--yfn-border); border-radius: var(--yfn-radius-sm); background: var(--yfn-surface-panel); color: var(--yfn-text-body); font-size: 10px; font-weight: var(--yfn-fw-semibold); font-variant-numeric: tabular-nums; }
.mx-key--up { border-color: var(--yfn-success-border); background: var(--yfn-trend-up-bg); color: var(--yfn-trend-up-fg); }
.mx-key--down { border-color: var(--yfn-danger-border); background: var(--yfn-trend-down-bg); color: var(--yfn-trend-down-fg); }
.mx-key--none { color: var(--yfn-text-muted); }
.mx-key--missing { background: repeating-linear-gradient(45deg, var(--yfn-surface-subtle), var(--yfn-surface-subtle) 3px, var(--yfn-gray-100) 3px, var(--yfn-gray-100) 6px); }
.mx-key--partial { border-color: var(--yfn-warning-border); background: var(--yfn-warning-50); color: var(--yfn-warning-600); }
.mx-key--focus { border-color: transparent; color: var(--yfn-rating-star); font-size: 12px; }

.mx__scroll { overflow: auto; max-width: 100%; max-height: min(64vh, 660px); border: 1px solid var(--yfn-border); border-radius: var(--yfn-radius-panel); background: var(--yfn-surface-panel); }
.mx__scroll:focus-visible { outline: none; box-shadow: var(--yfn-focus-ring); }
/* Fixed layout: a narrow ASIN column, the 24 hours share all remaining width (local horizontal scroll below ~1060px). */
.mx__table { width: 100%; min-width: 1040px; table-layout: fixed; border-collapse: separate; border-spacing: 0; font-family: var(--yfn-font-table); font-size: var(--yfn-fs-xs); }
.mx__col-asin { width: 148px; }
.mx__table tbody th, .mx__table td { border-bottom: 1px solid var(--yfn-table-border); background: var(--yfn-surface-panel); }
.mx__table td + td, .mx__table th + td { border-left: 1px solid var(--yfn-table-cell-divider); }
.mx__asin { position: sticky; left: 0; z-index: 1; padding: 0 8px !important; text-align: left; border-right: 1px solid var(--yfn-table-pin-edge); }
.mx__table thead .mx__asin { top: 0; z-index: 3; background: var(--yfn-table-head-bg); border-bottom: 1px solid var(--yfn-table-head-border); color: var(--yfn-table-head-fg); font-size: 11px; font-weight: var(--yfn-fw-semibold); }

.mx__abtn { display: flex; align-items: center; gap: 6px; width: 100%; min-height: 30px; padding: 2px 0; border: 0; background: transparent; color: inherit; font: inherit; text-align: left; cursor: pointer; }
.mx__abtn:focus-visible { outline: none; box-shadow: var(--yfn-focus-ring-inset); border-radius: var(--yfn-radius-sm); }
.mx__atext { display: flex; flex-direction: column; min-width: 0; }
.mx__aid { color: var(--yfn-text-primary); font-family: var(--yfn-font-table-mono); font-size: 11px; font-weight: var(--yfn-fw-semibold); white-space: nowrap; }
.mx__star { margin-left: 3px; color: var(--yfn-rating-star); }
.mx__atitle { overflow: hidden; color: var(--yfn-text-muted); font-size: 10px; text-overflow: ellipsis; white-space: nowrap; }
.mx__row--focus > .mx__asin { box-shadow: inset 3px 0 0 var(--yfn-rating-star); }
.mx__row--hl > th, .mx__row--hl > td { background: var(--yfn-brand-50); }
.mx__row--hl > .mx__asin { box-shadow: inset 3px 0 0 var(--yfn-brand-600); }
.mx__row:hover > td, .mx__row:hover > th { background: var(--yfn-table-row-hover); }
.mx__empty { padding: 16px 12px; color: var(--yfn-text-muted); text-align: center; }

.mx-cell { position: relative; height: 32px; padding: 0; color: var(--yfn-text-body); text-align: center; font-variant-numeric: tabular-nums; }
.mx-cell__v { font-size: 11.5px; }
.mx-cell--ranked { color: var(--yfn-text-primary); font-weight: var(--yfn-fw-semibold); }
.mx-cell--up { background: var(--yfn-trend-up-bg) !important; color: var(--yfn-trend-up-fg); }
.mx-cell--down { background: var(--yfn-trend-down-bg) !important; color: var(--yfn-trend-down-fg); }
.mx-cell__arr { margin-left: 1px; font-size: 8px; vertical-align: 1px; }
.mx-cell__pg { position: absolute; top: 1px; left: 2px; color: var(--yfn-text-muted); font-size: 8.5px; font-weight: var(--yfn-fw-bold); line-height: 1; }
.mx-cell--observedNoRank { color: var(--yfn-text-muted); }
.mx-cell--notObserved { color: var(--yfn-gray-300); }
.mx-cell--missingHour { background: repeating-linear-gradient(45deg, var(--yfn-surface-subtle), var(--yfn-surface-subtle) 3px, var(--yfn-gray-100) 3px, var(--yfn-gray-100) 6px) !important; }
.mx-cell--partial:not(.mx-cell--missingHour) { box-shadow: inset 0 -2px 0 var(--yfn-warning-50); }
.mx-cell--sel:not(.mx-cell--missingHour) { box-shadow: inset 1px 0 0 var(--yfn-brand-200), inset -1px 0 0 var(--yfn-brand-200); }
.mx-cell__pl { position: absolute; top: 1px; right: 2px; color: var(--yfn-text-muted); font-size: 8.5px; font-weight: var(--yfn-fw-bold); line-height: 1; }

.mx__foot { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 10px; margin: 0; color: var(--yfn-text-muted); font-size: 11px; font-variant-numeric: tabular-nums; }
@media (max-width: 767px) { .mx__col-asin { width: 124px; } .mx__scroll { max-height: 70vh; } }
</style>

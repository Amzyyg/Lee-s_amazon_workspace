<script setup lang="ts">
// 固定关键词 / Fixed keyword: a genuine pivot of the selected keyword. Rows = the actual rank keys observed in the rank
// slots (organic position; or page + position for sponsored / all, because those positions restart per page), columns =
// 24 hours, cells = EVERY ASIN that occupied that rank in that hour (ties and repeat ASINs at several ranks are kept).
// Clicking an ASIN highlights all of its placements. No invented rows; built from rankSlots only. Presentational only.
import { t } from '../../../i18n'
import type { AmzScope } from '../../../types/amazonMonitor'
import AmzHourHead from './AmzHourHead.vue'
import AmzImage from './AmzImage.vue'
import { hourLabel, placementLabel, rankPhrase, usesPages, type HourColumn, type PivotCell, type PivotOccupant, type PivotRow } from './amazonMonitorModel'

const props = defineProps<{
  columns: HourColumn[]
  rows: PivotRow[]
  total: number
  selectedHour: number | null
  highlightAsin: string | null
  focusedAsins: Set<string>
  productsByAsin: ReadonlyMap<string, { title: string | null; imageUrl: string | null }>
  scope: AmzScope
  step: number
  hasPartial: boolean
}>()
const emit = defineEmits<{ hour: [hour: number]; highlight: [asin: string]; more: [] }>()

function occupantTitle(row: PivotRow, cell: PivotCell, occupant: PivotOccupant): string {
  const title = props.productsByAsin.get(occupant.asin)?.title
  return [`${hourLabel(cell.hour)} · ${rankPhrase(props.scope, row.rank, row.pageNumber)}`, occupant.asin, placementLabel(occupant.placement), title ?? ''].filter(Boolean).join(' · ')
}
function emptyTitle(row: PivotRow, cell: PivotCell): string {
  if (cell.state === 'missingHour') return t('amz.kw.cell.missingHour', { hour: hourLabel(cell.hour) })
  return t('amz.kw.pivot.empty', { hour: hourLabel(cell.hour), rank: rankPhrase(props.scope, row.rank, row.pageNumber) })
}
</script>

<template>
  <section class="pv" :aria-label="t('amz.kw.mode.keyword')">
    <ul class="pv__legend" :aria-label="t('amz.kw.legend')">
      <li><span class="pv-key">#5</span>{{ t('amz.kw.pivot.legendRank') }}</li>
      <li v-if="usesPages(scope)"><span class="pv-key">P2 · 5</span>{{ t('amz.kw.pivot.legendPage') }}</li>
      <li><span class="pv-key pv-key--hl">B0…</span>{{ t('amz.kw.pivot.legendClick') }}</li>
      <li><span class="pv-key pv-key--missing" />{{ t('amz.kw.legend.missingHour') }}</li>
      <li v-if="hasPartial"><span class="pv-key pv-key--partial">!</span>{{ t('amz.kw.legend.partial') }}</li>
      <li><span class="pv-key pv-key--focus">★</span>{{ t('amz.kw.legend.focused') }}</li>
    </ul>

    <div class="pv__scroll" tabindex="0" role="region" :aria-label="t('amz.kw.mode.keyword')">
      <table class="pv__table">
        <thead>
          <tr>
            <th class="pv__rank" scope="col">{{ t('amz.kw.pivot.rankCol') }}</th>
            <AmzHourHead :columns="columns" :selected-hour="selectedHour" @hour="emit('hour', $event)" />
          </tr>
        </thead>
        <tbody>
          <tr v-if="rows.length === 0"><td :colspan="columns.length + 1" class="pv__empty">{{ t('amz.kw.pivot.none') }}</td></tr>
          <tr v-for="row in rows" :key="row.key" class="pv__row" :data-amz-rank="row.key">
            <th class="pv__rank" scope="row" :title="rankPhrase(scope, row.rank, row.pageNumber)">
              <span class="yfn-sr-only">{{ rankPhrase(scope, row.rank, row.pageNumber) }}</span>
              <span aria-hidden="true">
                <span v-if="usesPages(scope)" class="pv__pg">{{ row.pageNumber === null ? 'P?' : `P${row.pageNumber}` }}</span>
                <span class="pv__num">{{ usesPages(scope) ? row.rank : `#${row.rank}` }}</span>
              </span>
            </th>
            <td
              v-for="cell in row.cells"
              :key="cell.hour"
              class="pv-cell"
              :class="[`pv-cell--${cell.state}`, { 'pv-cell--partial': cell.hourState === 'partial', 'pv-cell--sel': cell.hour === selectedHour }]"
              :title="cell.state === 'occupied' ? undefined : emptyTitle(row, cell)"
            >
              <template v-if="cell.state === 'occupied'">
                <button
                  v-for="(occupant, index) in cell.occupants"
                  :key="`${occupant.asin}-${index}`"
                  type="button"
                  class="pv-asin"
                  :class="{ 'pv-asin--hl': occupant.asin === highlightAsin, 'pv-asin--focus': focusedAsins.has(occupant.asin) }"
                  :data-amz-occupant="occupant.asin"
                  :aria-pressed="occupant.asin === highlightAsin"
                  :aria-label="occupantTitle(row, cell, occupant)"
                  :title="occupantTitle(row, cell, occupant)"
                  @click="emit('highlight', occupant.asin)"
                >
                  <AmzImage :src="productsByAsin.get(occupant.asin)?.imageUrl ?? null" :size="36" />
                  <span class="pv-asin__id">{{ occupant.asin }}</span>
                  <span v-if="focusedAsins.has(occupant.asin)" class="pv-asin__star" aria-hidden="true">★</span>
                  <span class="pv-asin__pl" :class="{ 'pv-asin__pl--ad': occupant.placement === 'sponsored' }">{{ placementLabel(occupant.placement) || '—' }}</span>
                </button>
              </template>
              <template v-else>
                <span class="yfn-sr-only">{{ emptyTitle(row, cell) }}</span>
                <span v-if="cell.state === 'empty'" class="pv-cell__dot" aria-hidden="true">·</span>
              </template>
            </td>
          </tr>
        </tbody>
      </table>
    </div>

    <p class="pv__foot">
      <span>{{ t('amz.kw.pivot.shown', { shown: rows.length, total }) }}</span>
      <el-button v-if="rows.length < total" link type="primary" data-amz="pivot-more" @click="emit('more')">{{ t('amz.kw.showMore', { step }) }}</el-button>
    </p>
  </section>
</template>

<style scoped>
.pv { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
.pv__legend { display: flex; flex-wrap: wrap; gap: 4px 12px; margin: 0; padding: 0; list-style: none; color: var(--yfn-text-secondary); font-size: 11px; }
.pv__legend li { display: inline-flex; align-items: center; gap: 4px; }
.pv-key { display: inline-flex; align-items: center; justify-content: center; min-width: 20px; height: 17px; padding: 0 4px; border: 1px solid var(--yfn-border); border-radius: var(--yfn-radius-sm); background: var(--yfn-surface-panel); color: var(--yfn-text-body); font-size: 10px; font-weight: var(--yfn-fw-semibold); }
.pv-key--hl { border-color: var(--yfn-brand-600); background: var(--yfn-brand-600); color: var(--yfn-text-inverse); font-family: var(--yfn-font-table-mono); }
.pv-key--missing { background: repeating-linear-gradient(45deg, var(--yfn-surface-subtle), var(--yfn-surface-subtle) 3px, var(--yfn-gray-100) 3px, var(--yfn-gray-100) 6px); }
.pv-key--partial { border-color: var(--yfn-warning-border); background: var(--yfn-warning-50); color: var(--yfn-warning-600); }
.pv-key--focus { border-color: transparent; color: var(--yfn-rating-star); font-size: 12px; }

.pv__scroll { overflow: auto; max-width: 100%; max-height: min(64vh, 660px); border: 1px solid var(--yfn-border); border-radius: var(--yfn-radius-panel); background: var(--yfn-surface-panel); }
.pv__scroll:focus-visible { outline: none; box-shadow: var(--yfn-focus-ring); }
/* A rank column + 24 ASIN-wide hour columns: wider than the page on purpose, scrolled locally. */
.pv__table { width: max-content; min-width: 100%; table-layout: fixed; border-collapse: separate; border-spacing: 0; font-family: var(--yfn-font-table); font-size: 11px; }
.pv__table :deep(th.hh) { width: 78px; min-width: 78px; }
.pv__table tbody th, .pv__table td { border-bottom: 1px solid var(--yfn-table-border); background: var(--yfn-surface-panel); }
.pv__table td + td, .pv__table th + td { border-left: 1px solid var(--yfn-table-cell-divider); }
.pv__rank { position: sticky; left: 0; z-index: 1; width: 58px; min-width: 58px; padding: 0 7px !important; text-align: right; white-space: nowrap; border-right: 1px solid var(--yfn-table-pin-edge); }
.pv__table thead .pv__rank { top: 0; z-index: 3; background: var(--yfn-table-head-bg); border-bottom: 1px solid var(--yfn-table-head-border); color: var(--yfn-table-head-fg); font-size: 11px; font-weight: var(--yfn-fw-semibold); }
.pv__pg { margin-right: 3px; color: var(--yfn-text-muted); font-size: 9.5px; font-weight: var(--yfn-fw-bold); }
.pv__num { color: var(--yfn-text-primary); font-size: 11.5px; font-weight: var(--yfn-fw-bold); font-variant-numeric: tabular-nums; }
.pv__row:hover > td, .pv__row:hover > th { background: var(--yfn-table-row-hover); }
.pv__empty { padding: 16px 12px; color: var(--yfn-text-muted); text-align: center; }

.pv-cell { height: 28px; padding: 2px 3px; text-align: center; vertical-align: middle; }
.pv-cell--missingHour { background: repeating-linear-gradient(45deg, var(--yfn-surface-subtle), var(--yfn-surface-subtle) 3px, var(--yfn-gray-100) 3px, var(--yfn-gray-100) 6px) !important; }
.pv-cell--partial:not(.pv-cell--missingHour) { box-shadow: inset 0 -2px 0 var(--yfn-warning-50); }
.pv-cell--sel:not(.pv-cell--missingHour) { box-shadow: inset 1px 0 0 var(--yfn-brand-200), inset -1px 0 0 var(--yfn-brand-200); }
.pv-cell__dot { color: var(--yfn-gray-300); }
.pv-asin { position: relative; display: flex; flex-direction: column; align-items: center; gap: 2px; width: 100%; margin: 1px 0; padding: 3px 2px; border: 1px solid var(--yfn-border-subtle); border-radius: var(--yfn-radius-sm); background: var(--yfn-surface-subtle); color: var(--yfn-text-body); font: inherit; cursor: pointer; }
.pv-asin__id { font-family: var(--yfn-font-table-mono); font-size: 10px; letter-spacing: -0.01em; line-height: 13px; white-space: nowrap; }
.pv-asin:hover { border-color: var(--yfn-brand-500); }
.pv-asin:focus-visible { outline: none; box-shadow: var(--yfn-focus-ring); }
.pv-asin--focus { border-color: var(--yfn-warning-border); background: var(--yfn-warning-50); color: var(--yfn-warning-600); }
.pv-asin--hl { border-color: var(--yfn-brand-600); background: var(--yfn-brand-600); color: var(--yfn-text-inverse); }
.pv-asin__star { position: absolute; top: 2px; left: 3px; color: var(--yfn-rating-star); font-size: 10px; }
.pv-asin__pl { padding: 0 4px; border-radius: var(--yfn-radius-sm); background: var(--yfn-brand-50); color: var(--yfn-brand-700); font-size: 9.5px; font-weight: var(--yfn-fw-semibold); line-height: 14px; }
.pv-asin__pl--ad { background: var(--yfn-warning-50); color: var(--yfn-warning-600); }
.pv__foot { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 10px; margin: 0; color: var(--yfn-text-muted); font-size: 11px; font-variant-numeric: tabular-nums; }
</style>

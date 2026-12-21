<script setup lang="ts">
// Selected-hour results of the keyword desk: the hour's actual result rows (same scope, stable server paging, not truncated
// to the grid Top N), with page + position because sponsored / all positions restart on every page. Missing hour, no rows in
// scope and a partial hour stay distinct and short. Presentational: paging is emitted to the desk's single request.
import TablePager from '../../../components/table/TablePager.vue'
import StateNotice from '../../../components/state/StateNotice.vue'
import { t } from '../../../i18n'
import type { AmzKeywordHour, AmzKeywords } from '../../../types/amazonMonitor'
import AmzImage from './AmzImage.vue'
import { RESULT_PAGE_SIZES, cleanSourceText, hasValue, hourLabel, orDash, placementLabel, priceText, ratingText, safeHttpUrl, shortTitle, type HourDetailState } from './amazonMonitorModel'

defineProps<{
  data: AmzKeywords
  selectedHour: number | null
  selectedEntry: AmzKeywordHour | null
  detailState: HourDetailState
  highlightAsin: string | null
  focusedAsins: Set<string>
  loading: boolean
}>()
const emit = defineEmits<{ 'update:page': [page: number]; 'update:pageSize': [size: number]; highlight: [asin: string] }>()

function placementKind(value: string): string {
  const key = value.trim().toLowerCase()
  return key === 'organic' || key === 'sponsored' ? key : 'other'
}
</script>

<template>
  <section class="hr" :aria-label="t('amz.kw.hourDetail')">
    <header class="hr__head">
      <h2 class="hr__h">
        {{ t('amz.kw.hourDetail') }}
        <span v-if="selectedHour !== null" class="hr__hour">{{ hourLabel(selectedHour) }}</span>
        <span class="hr__scope">{{ t(`amz.scope.${data.scope}`) }}</span>
        <span v-if="selectedEntry" class="hr__count">{{ t('amz.kw.hour.rows', { count: selectedEntry.resultCount }) }}</span>
      </h2>
      <p v-if="selectedEntry && !selectedEntry.complete" class="hr__partial" role="status">{{ t('amz.kw.hour.partialShort') }}</p>
    </header>

    <StateNotice v-if="detailState === 'noHours'" kind="empty" :title="t('amz.kw.noHours')" :detail="t('amz.kw.noHoursDetail')" />
    <StateNotice v-else-if="detailState === 'missingHour' && selectedHour !== null" kind="info" :title="t('amz.kw.hour.missingTitle', { hour: hourLabel(selectedHour) })" :detail="t('amz.kw.hour.missingDetail')" />
    <template v-else>
      <p v-if="data.selectedRun && data.selectedRun.error" class="hr__error">{{ data.selectedRun.error }}</p>
      <StateNotice v-if="detailState === 'noResults'" kind="empty" :title="t('amz.kw.noResults')" :detail="t('amz.kw.noResultsDetail', { scope: t(`amz.scope.${data.scope}`) })" />
      <template v-else-if="detailState === 'results'">
        <div class="hr__scroll" role="region" tabindex="0" :aria-label="t('amz.kw.hourDetail')">
          <table class="hr__table">
            <thead>
              <tr>
                <th scope="col" class="hr__r">{{ t('amz.kw.col.page') }}</th>
                <th scope="col" class="hr__r hr__pos">{{ t('amz.kw.col.position') }}</th>
                <th scope="col" class="hr__r">{{ t('amz.kw.col.organic') }}</th>
                <th scope="col">{{ t('amz.kw.col.placement') }}</th>
                <th scope="col" class="hr__prod">{{ t('amz.col.product') }}</th>
                <th scope="col" class="hr__r">{{ t('amz.col.price') }}</th>
                <th scope="col" class="hr__r">{{ t('amz.col.rating') }}</th>
                <th scope="col">{{ t('amz.kw.col.deal') }}</th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="(row, index) in data.results"
                :key="`${row.asin}-${row.pageNumber ?? '-'}-${row.position}-${index}`"
                :class="{ 'hr__row--hl': row.asin === highlightAsin, 'hr__row--focus': row.asin !== highlightAsin && focusedAsins.has(row.asin) }"
              >
                <td class="hr__r hr__num">{{ orDash(row.pageNumber) }}</td>
                <td class="hr__r hr__pos"><span class="hr__rank">{{ row.position }}</span></td>
                <td class="hr__r hr__num">{{ orDash(row.organicPosition) }}</td>
                <td><span class="hr__pl" :class="`hr__pl--${placementKind(row.placement)}`">{{ placementLabel(row.placement) }}</span></td>
                <td class="hr__prod">
                  <div class="hr__item">
                    <AmzImage :src="row.imageUrl" :size="32" />
                    <div class="hr__itemtext">
                      <span class="hr__title" :title="row.title ?? undefined">{{ row.title === null ? orDash(null) : shortTitle(row.title, 60) }}</span>
                      <span class="hr__meta">
                        <button type="button" class="hr__asin" :aria-pressed="row.asin === highlightAsin" :title="t('amz.kw.highlight')" @click="emit('highlight', row.asin)">{{ row.asin }}</button>
                        <span v-if="focusedAsins.has(row.asin)" class="hr__star" :title="t('amz.kw.focused')">★<span class="yfn-sr-only">{{ t('amz.kw.focused') }}</span></span>
                        <a v-if="safeHttpUrl(row.url)" class="hr__ext" :href="safeHttpUrl(row.url) ?? undefined" target="_blank" rel="noopener noreferrer nofollow" :aria-label="t('amz.products.openSourceOf', { asin: row.asin })">↗</a>
                      </span>
                    </div>
                  </div>
                </td>
                <td class="hr__r">
                  <span class="hr__price">{{ priceText(row.price, row.currency) }}</span>
                  <s v-if="hasValue(row.listPrice)" class="hr__sub">{{ row.listPrice }}</s>
                </td>
                <td class="hr__r hr__num">{{ ratingText(row.rating, row.reviewsCount) }}</td>
                <td class="hr__deal" :title="row.deal ?? undefined">{{ row.deal === null ? '—' : cleanSourceText(row.deal) || '—' }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <TablePager :page="data.page" :page-size="data.pageSize" :count="data.total" :rows-on-page="data.results.length" :page-sizes="RESULT_PAGE_SIZES" :disabled="loading" @update:page="emit('update:page', $event)" @update:page-size="emit('update:pageSize', $event)" />
      </template>
    </template>
  </section>
</template>

<style scoped>
.hr { display: flex; flex-direction: column; gap: 8px; min-width: 0; }
.hr__head { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 6px 12px; min-width: 0; margin: calc(var(--yfn-panel-pad) * -1) calc(var(--yfn-panel-pad) * -1) 0; padding: 7px 12px; background: var(--yfn-surface-head); border-bottom: 1px solid var(--yfn-border); }
.hr__h { display: inline-flex; flex-wrap: wrap; align-items: center; gap: 6px; margin: 0; color: var(--yfn-text-primary); font-size: var(--yfn-panel-title-fs); font-weight: var(--yfn-fw-semibold); }
.hr__h::before { content: ''; width: 3px; height: 12px; border-radius: 2px; background: var(--yfn-brand-600); }
.hr__hour { padding: 0 6px; border-radius: var(--yfn-radius-sm); background: var(--yfn-brand-600); color: var(--yfn-text-inverse); font-size: 11.5px; line-height: 19px; font-variant-numeric: tabular-nums; }
.hr__scope, .hr__count { padding: 0 6px; border: 1px solid var(--yfn-border); border-radius: var(--yfn-radius-sm); background: var(--yfn-surface-panel); color: var(--yfn-text-secondary); font-size: 11px; font-weight: var(--yfn-fw-medium); line-height: 18px; }
.hr__num { font-family: var(--yfn-font-table); font-variant-numeric: tabular-nums; }
.hr__error { margin: 0; padding: 5px 10px; border: 1px solid var(--yfn-danger-border); border-radius: var(--yfn-radius-sm); background: var(--yfn-danger-50); color: var(--yfn-danger-600); font-size: var(--yfn-fs-xs); overflow-wrap: anywhere; }
.hr__partial { margin: 0; padding: 1px 8px; border: 1px solid var(--yfn-warning-border); border-radius: var(--yfn-radius-sm); background: var(--yfn-warning-50); color: var(--yfn-warning-600); font-size: 11px; font-weight: var(--yfn-fw-semibold); }

.hr__scroll { overflow: auto; max-width: 100%; max-height: var(--yfn-table-max-h); border: 1px solid var(--yfn-border); border-radius: var(--yfn-radius-panel); background: var(--yfn-surface-panel); }
.hr__scroll:focus-visible { outline: none; box-shadow: var(--yfn-focus-ring); }
.hr__table { width: 100%; min-width: 900px; border-collapse: separate; border-spacing: 0; font-family: var(--yfn-font-table); font-size: var(--yfn-fs-xs); line-height: 1.35; }
.hr__table th { position: sticky; top: 0; z-index: 2; padding: 6px 8px; background: var(--yfn-table-head-bg); border-bottom: 1px solid var(--yfn-table-head-border); border-right: 1px solid var(--yfn-table-cell-divider); color: var(--yfn-table-head-fg); font-size: 11px; font-weight: var(--yfn-fw-semibold); text-align: left; white-space: nowrap; }
.hr__table th:last-child { border-right: 0; }
.hr__table td { padding: 6px 8px; border-bottom: 1px solid var(--yfn-table-border); border-right: 1px solid var(--yfn-table-cell-divider); background: var(--yfn-surface-panel); color: var(--yfn-text-body); vertical-align: top; }
.hr__table :is(th, td):first-child { position: sticky; left: 0; z-index: 1; width: 44px; min-width: 44px; }
.hr__table :is(th, td).hr__pos { position: sticky; left: 44px; z-index: 1; box-shadow: var(--yfn-table-pin-edge), var(--yfn-table-pin-shadow); }
.hr__table thead th:first-child, .hr__table thead th.hr__pos { z-index: 3; }
.hr__table td:last-child { border-right: 0; }
.hr__table tbody tr:last-child td { border-bottom: 0; }
.hr__table tbody tr:hover td { background: var(--yfn-table-row-hover); }
.hr__row--hl td { background: var(--yfn-brand-50) !important; }
.hr__row--hl td:first-child { box-shadow: inset 3px 0 0 var(--yfn-brand-600); }
.hr__row--focus td:first-child { box-shadow: inset 3px 0 0 var(--yfn-rating-star); }
.hr__r { text-align: right !important; }
.hr__pos { width: 52px; min-width: 52px; }
.hr__rank { color: var(--yfn-text-primary); font-size: 13px; font-weight: var(--yfn-fw-bold); font-variant-numeric: tabular-nums; }
.hr__pl { display: inline-block; padding: 0 5px; border-radius: var(--yfn-radius-sm); font-size: 10.5px; font-weight: var(--yfn-fw-semibold); line-height: 17px; white-space: nowrap; }
.hr__pl--organic { border: 1px solid var(--yfn-border-strong); background: var(--yfn-surface-panel); color: var(--yfn-text-body); }
.hr__pl--sponsored { border: 1px solid var(--yfn-warning-border); background: var(--yfn-warning-50); color: var(--yfn-warning-600); }
.hr__pl--other { border: 1px solid var(--yfn-border); background: var(--yfn-surface-sunken); color: var(--yfn-text-secondary); }
.hr__prod { min-width: 260px; }
.hr__item { display: flex; align-items: flex-start; gap: 8px; min-width: 0; }
.hr__itemtext { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.hr__title { overflow: hidden; color: var(--yfn-text-primary); text-overflow: ellipsis; white-space: nowrap; }
.hr__meta { display: inline-flex; flex-wrap: wrap; align-items: center; gap: 4px 8px; }
.hr__asin { padding: 0; border: 0; background: transparent; color: var(--yfn-text-secondary); font-family: var(--yfn-font-table-mono); font-size: 11px; font-weight: var(--yfn-fw-semibold); cursor: pointer; }
.hr__asin:hover, .hr__asin[aria-pressed="true"] { color: var(--yfn-brand-700); text-decoration: underline; }
.hr__asin:focus-visible, .hr__ext:focus-visible { outline: none; box-shadow: var(--yfn-focus-ring); border-radius: var(--yfn-radius-sm); }
.hr__star { color: var(--yfn-rating-star); }
.hr__ext { color: var(--yfn-brand-600); font-size: 12px; font-weight: var(--yfn-fw-bold); text-decoration: none; }
.hr__price { display: block; color: var(--yfn-text-primary); font-weight: var(--yfn-fw-bold); font-variant-numeric: tabular-nums; white-space: nowrap; }
.hr__sub { display: block; color: var(--yfn-text-muted); font-size: 11px; }
.hr__deal { max-width: 180px; overflow-wrap: anywhere; }
</style>

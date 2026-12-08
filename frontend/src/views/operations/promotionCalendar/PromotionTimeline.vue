<script setup lang="ts">
// Date-lane scheduler: one track per shop+ASIN group, one lane row per distinct activity, fixed-width day columns
// (fills wider containers), sticky day axis over sticky identity cells. Undated / outside-window activities stay
// reachable as chips in the track instead of fabricated bars. Pure presentation: never changes query or request.
import { computed } from 'vue'
import { PROMOTION_KINDS, type PromotionEvent, type PromotionGroup } from '../../../api/promotionCalendar'
import { t } from '../../../i18n'
import { calendarDays, statusLabel, statusTone, trackLayout, weekday } from './calendar'
import PromotionImage from './PromotionImage.vue'

const props = defineProps<{ groups: PromotionGroup[]; startDay: string; endDay: string; businessDate: string; selected: PromotionEvent | null }>()
const emit = defineEmits<{ select: [event: PromotionEvent] }>()
const days = computed(() => calendarDays(props.startDay, props.endDay))
const weekdays = computed(() => t('promo.weekdays').split(','))
const tracks = computed(() => props.groups.map(group => ({ group, ...trackLayout(group, days.value) })))
const flagged = computed(() => {
  const seen = new Map<ReturnType<typeof statusTone>, string | null>()
  for (const track of tracks.value) for (const event of [...track.bars.map(b => b.event), ...track.undated, ...track.outside]) {
    const tone = statusTone(event.status)
    if (tone !== 'normal' && !seen.has(tone)) seen.set(tone, event.status)
  }
  return [...seen.entries()]
})
const isSelected = (event: PromotionEvent) => props.selected !== null && props.selected.activityKey === event.activityKey && props.selected.asin === event.asin
const mark = (event: PromotionEvent) => statusTone(event.status) === 'normal' ? '' : statusTone(event.status) === 'unknown' ? '?' : '!'
const dayLabel = (day: string, i: number) => i === 0 || day.endsWith('-01') ? `${Number(day.slice(5, 7))}/${Number(day.slice(8))}` : String(Number(day.slice(8)))
function describe(event: PromotionEvent): string {
  return `${t(`promo.${event.kind}`)} · ${event.name ?? event.sourceId} · ${statusLabel(event.status)} · ${event.startsAt ?? '—'} → ${event.endsAt ?? '—'}`
}
/** Shared by the axis cells and the date canvas columns so header and lane marks always line up. */
function dayClass(day: string, i: number): Record<string, boolean> {
  const wd = weekday(day)
  return { 'is-weekend': wd === 0 || wd === 6, 'is-week': i > 0 && wd === 1, 'is-month': i > 0 && day.endsWith('-01'), 'is-today': day === props.businessDate }
}
</script>

<template>
  <div class="pc-sheet">
    <div class="pc-legend">
      <span class="pc-legend__title">{{ t('promo.calendar') }}</span>
      <span class="pc-legend__sep" aria-hidden="true" />
      <span class="pc-legend__label">{{ t('promo.kindLegend') }}</span>
      <span v-for="kind in PROMOTION_KINDS" :key="kind" class="pc-key" :class="`pc-${kind}`"><i class="pc-swatch" aria-hidden="true" />{{ t(`promo.${kind}`) }}</span>
      <template v-if="flagged.length">
        <span class="pc-legend__label pc-legend__label--gap">{{ t('promo.statusLegend') }}</span>
        <span v-for="[tone, status] in flagged" :key="tone" class="pc-key pc-key--state" :class="`pc-state-${tone}`">
          <b aria-hidden="true">{{ tone === 'unknown' ? '?' : '!' }}</b>{{ statusLabel(status) }}
        </span>
      </template>
    </div>
    <div class="pc-scroll" tabindex="0" role="region" :aria-label="`${t('promo.calendar')} ${startDay} — ${endDay}`">
      <div class="pc-timeline" :style="{ '--days': days.length }">
        <div class="pc-axis">
          <div class="pc-identity pc-identity--head">{{ t('promo.shop') }} / ASIN</div>
          <div class="pc-days">
            <span v-for="(day, i) in days" :key="day" class="pc-day" :class="dayClass(day, i)" :title="day">
              <small>{{ weekdays[weekday(day)] }}</small><b class="yfn-num">{{ dayLabel(day, i) }}</b>
              <span v-if="day === businessDate" class="yfn-sr-only">{{ t('promo.today') }}</span>
            </span>
          </div>
        </div>
        <div class="pc-body">
          <div class="pc-canvas" aria-hidden="true" data-pc="date-canvas"><span v-for="(day, i) in days" :key="day" class="pc-col" :class="dayClass(day, i)" /></div>
          <div v-for="track in tracks" :key="track.group.key" class="pc-track">
            <div class="pc-identity">
              <PromotionImage :src="track.group.imageUrl" :asin="track.group.asin" />
              <div class="pc-id-text">
                <span class="pc-asin">{{ track.group.asin ?? t('promo.noAsin') }}</span>
                <span class="pc-id-shop" :title="track.group.shopName ?? track.group.marketId ?? ''">{{ track.group.shopName ?? track.group.marketId ?? '—' }} · {{ track.group.country ?? '—' }}</span>
                <small class="yfn-num">{{ t('promo.groupEvents', { count: track.bars.length + track.undated.length + track.outside.length }) }}</small>
              </div>
            </div>
            <div class="pc-lanes">
              <button v-for="(bar, i) in track.bars" :key="bar.event.activityKey" type="button" class="pc-bar"
                :class="[`pc-${bar.event.kind}`, `pc-state-${statusTone(bar.event.status)}`, { 'pc-bar--flagged': mark(bar.event), 'pc-bar--clip-start': bar.clippedStart, 'pc-bar--clip-end': bar.clippedEnd }]"
                :style="{ gridColumn: `${bar.start} / span ${bar.span}`, gridRow: `${i + 1}` }"
                :aria-pressed="isSelected(bar.event)" :aria-label="describe(bar.event)"
                :title="`${describe(bar.event)}${bar.clippedStart ? `\n${t('promo.clippedStart')}` : ''}${bar.clippedEnd ? `\n${t('promo.clippedEnd')}` : ''}`"
                @click="emit('select', bar.event)">
                <span v-if="bar.clippedStart" class="pc-clip" aria-hidden="true">‹</span>
                <b v-if="mark(bar.event)" class="pc-status-mark" aria-hidden="true">{{ mark(bar.event) }}</b>
                <span class="pc-bar-text"><strong v-if="mark(bar.event)">{{ statusLabel(bar.event.status) }} · </strong>{{ t(`promo.${bar.event.kind}`) }} · {{ bar.event.name ?? bar.event.sourceId }}</span>
                <span v-if="bar.clippedEnd" class="pc-clip pc-clip--end" aria-hidden="true">›</span>
              </button>
              <div v-if="track.undated.length || track.outside.length" class="pc-offgrid" :style="{ gridRow: `${Math.max(track.bars.length, 1) + 1}` }">
                <div class="pc-offgrid__inner">
                  <template v-if="track.undated.length">
                    <span class="pc-offgrid__label">{{ t('promo.undatedRow') }}</span>
                    <button v-for="event in track.undated" :key="event.activityKey" type="button" class="pc-chip" :class="`pc-${event.kind}`"
                      :aria-pressed="isSelected(event)" :aria-label="`${t('promo.undatedRow')}: ${describe(event)}`" :title="`${describe(event)}\n${event.dateIssue ? t(`promo.${event.dateIssue}`) : ''}`"
                      @click="emit('select', event)"><b v-if="mark(event)" aria-hidden="true">{{ mark(event) }}</b>{{ t(`promo.${event.kind}`) }} · {{ event.name ?? event.sourceId }}</button>
                  </template>
                  <template v-if="track.outside.length">
                    <span class="pc-offgrid__label">{{ t('promo.outsideRow') }}</span>
                    <button v-for="event in track.outside" :key="event.activityKey" type="button" class="pc-chip" :class="`pc-${event.kind}`"
                      :aria-pressed="isSelected(event)" :aria-label="`${t('promo.outsideRow')}: ${describe(event)}`" :title="describe(event)"
                      @click="emit('select', event)">{{ t(`promo.${event.kind}`) }} · {{ event.name ?? event.sourceId }} <span class="yfn-num">{{ event.startDay }}→{{ event.endDay }}</span></button>
                  </template>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.pc-sheet { border: 1px solid var(--yfn-border); border-radius: var(--yfn-radius-panel); background: var(--yfn-surface-panel); overflow: hidden; }
.pc-legend { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 8px; padding: 6px 10px; background: var(--yfn-surface-head); border-bottom: 1px solid var(--yfn-border); font-size: var(--yfn-fs-xs); color: var(--yfn-text-secondary); }
.pc-legend__title { display: inline-flex; align-items: center; gap: 6px; font-weight: var(--yfn-fw-semibold); color: var(--yfn-text-primary); }
.pc-legend__title::before { content: ''; width: 3px; height: 11px; border-radius: 2px; background: var(--yfn-brand-600); }
.pc-legend__sep { width: 1px; height: 12px; background: var(--yfn-border); }
.pc-legend__label { color: var(--yfn-text-muted); }
.pc-legend__label--gap { margin-left: 6px; }
.pc-key { display: inline-flex; align-items: center; gap: 4px; font-weight: var(--yfn-fw-medium); background: transparent; }
.pc-swatch { width: 8px; height: 8px; border: 1px solid currentColor; border-radius: 2px; background: currentColor; opacity: 0.7; }
.pc-key--state { padding: 0 5px; height: 18px; border: 1px solid currentColor; border-radius: var(--yfn-radius-sm); }
/* Bounded scheduler box; the day axis is its sticky header and stays above the pinned identity column. */
.pc-scroll { position: relative; overflow: auto; max-width: 100%; max-height: var(--yfn-table-max-h); background: var(--yfn-surface-panel); }
.pc-timeline { --pc-id-w: 204px; --pc-day-w: 28px; min-width: calc(var(--pc-id-w) + var(--days) * var(--pc-day-w)); }
.pc-axis, .pc-track { display: grid; grid-template-columns: var(--pc-id-w) minmax(0, 1fr); }
.pc-axis { position: sticky; top: 0; z-index: 5; background: var(--yfn-table-head-bg); border-bottom: 1px solid var(--yfn-table-head-border); font-size: var(--yfn-fs-xs); }
.pc-identity { position: sticky; left: 0; z-index: 3; display: flex; align-items: center; gap: 7px; min-width: 0; padding: 4px 8px; background: var(--yfn-surface-panel); border-right: 1px solid var(--yfn-table-pin-edge); }
.pc-identity--head { color: var(--yfn-table-head-fg); font-weight: var(--yfn-fw-semibold); background: var(--yfn-table-head-bg); }
.pc-id-text { display: flex; flex-direction: column; min-width: 0; line-height: 14px; }
.pc-asin { font-family: var(--yfn-font-mono); font-size: var(--yfn-fs-xs); font-weight: var(--yfn-fw-semibold); color: var(--yfn-text-primary); }
.pc-id-shop { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 11px; color: var(--yfn-text-secondary); }
.pc-id-text small { font-size: 10px; color: var(--yfn-text-muted); }
.pc-days, .pc-lanes { display: grid; grid-template-columns: repeat(var(--days), minmax(var(--pc-day-w), 1fr)); }
.pc-day { display: flex; flex-direction: column; align-items: center; padding: 3px 0; border-left: 1px solid var(--yfn-table-cell-divider); line-height: 12px; }
.pc-day small { color: var(--yfn-text-muted); font-size: 10px; }
.pc-day b { font-weight: var(--yfn-fw-semibold); color: var(--yfn-table-head-fg); }
.pc-day.is-weekend b { color: var(--yfn-text-muted); }
.pc-day.is-week { border-left-color: var(--yfn-border-strong); }
.pc-day.is-month { border-left: 2px solid var(--yfn-ink-700); }
.pc-day.is-today { background: var(--yfn-brand-600); }
.pc-day.is-today b, .pc-day.is-today small { color: var(--yfn-text-inverse); font-weight: var(--yfn-fw-semibold); }
/* Date canvas: one pale layer behind every track (day lines, stronger week/month starts, weekend and business-date columns). */
.pc-body { position: relative; }
.pc-canvas { position: absolute; top: 0; bottom: 0; left: var(--pc-id-w); right: 0; z-index: 0; display: grid; grid-template-columns: repeat(var(--days), minmax(var(--pc-day-w), 1fr)); background: var(--yfn-surface-panel); pointer-events: none; }
.pc-col { border-left: 1px solid var(--yfn-table-cell-divider); }
.pc-col.is-weekend { background: var(--yfn-surface-subtle); }
.pc-col.is-week { border-left-color: var(--yfn-border); }
.pc-col.is-month { border-left: 2px solid var(--yfn-border-strong); }
.pc-col.is-today { background: var(--yfn-brand-50); border-left: 1px solid var(--yfn-brand-200); border-right: 1px solid var(--yfn-brand-200); }
.pc-track { position: relative; z-index: 1; border-top: 1px solid var(--yfn-border-subtle); }
.pc-track:first-of-type { border-top: 0; }
.pc-track:hover .pc-identity { background: var(--yfn-table-row-hover); }
.pc-lanes { position: relative; grid-auto-rows: 20px; row-gap: 3px; align-content: center; min-height: 40px; padding: 4px 0; }
.pc-bar { position: relative; z-index: 1; display: flex; align-items: center; gap: 4px; min-width: 0; height: 20px; margin: 0 1px; padding: 0 6px; border: 1px solid currentColor; border-radius: var(--yfn-radius-sm); font: inherit; font-size: 11px; line-height: 18px; text-align: left; white-space: nowrap; overflow: hidden; cursor: pointer; }
.pc-bar:hover { filter: brightness(0.97); }
.pc-bar:focus-visible, .pc-chip:focus-visible { outline: 2px solid var(--yfn-brand-600); outline-offset: 1px; }
.pc-bar[aria-pressed='true'], .pc-chip[aria-pressed='true'] { box-shadow: 0 0 0 2px var(--yfn-brand-600); z-index: 2; }
.pc-bar--clip-start { border-top-left-radius: 0; border-bottom-left-radius: 0; border-left-style: dashed; }
.pc-bar--clip-end { border-top-right-radius: 0; border-bottom-right-radius: 0; border-right-style: dashed; }
.pc-bar--flagged { border-left-width: 3px; }
.pc-bar-text { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; }
.pc-clip { flex: 0 0 auto; font-weight: var(--yfn-fw-semibold); }
.pc-status-mark { flex: 0 0 auto; }
/* Type colours for normal statuses; status tones below win (declared later, same specificity). */
.pc-coupon { color: var(--yfn-success-600); background: var(--yfn-success-50); }
.pc-deal { color: var(--yfn-brand-700); background: var(--yfn-brand-50); }
.pc-prime { color: var(--yfn-warning-600); background: var(--yfn-warning-50); }
.pc-promotion { color: var(--yfn-text-secondary); background: var(--yfn-surface-sunken); }
.pc-key.pc-coupon, .pc-key.pc-deal, .pc-key.pc-prime, .pc-key.pc-promotion { background: transparent; }
.pc-state-warning { color: var(--yfn-warning-600); background: var(--yfn-warning-50); }
.pc-state-danger { color: var(--yfn-danger-600); background: var(--yfn-danger-50); }
.pc-state-draft { color: var(--yfn-text-secondary); background: var(--yfn-surface-sunken); border-style: dashed; }
.pc-state-unknown { color: var(--yfn-whatif-600); background: var(--yfn-whatif-50); border-style: dashed; }
.pc-offgrid { grid-column: 1 / -1; z-index: 1; min-width: 0; }
.pc-offgrid__inner { position: sticky; left: var(--pc-id-w); display: inline-flex; flex-wrap: wrap; align-items: center; gap: 4px; max-width: 100%; padding: 0 6px; }
.pc-offgrid__label { font-size: 11px; color: var(--yfn-text-muted); }
.pc-chip { display: inline-flex; align-items: center; gap: 3px; max-width: 260px; height: 19px; padding: 0 5px; border: 1px dashed currentColor; border-radius: var(--yfn-radius-sm); font: inherit; font-size: 11px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; cursor: pointer; }
@media (max-width: 767px) { .pc-timeline { --pc-id-w: 168px; --pc-day-w: 24px; } .pc-legend { gap: 2px 6px; padding: 5px 8px; } .pc-legend__label, .pc-legend__sep { display: none; } }
@media (prefers-reduced-motion: reduce) { .pc-bar, .pc-chip { transition: none; } }
</style>

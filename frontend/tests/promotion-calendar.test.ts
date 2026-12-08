import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { calendarEvents, currentMonth, eventSpan, monthDays, shiftMonth, calendarDays, statusLabel, statusTone, trackLayout, weekday } from '../src/views/operations/promotionCalendar/calendar'
import { parsePromotionEvent, PROMOTION_STATUSES, type PromotionGroup, type PromotionQuery } from '../src/api/promotionCalendar'
import { ANOMALY_STATUSES, applyFilters, clearFilters, initialState, isAnomaly, isValidMonth, normalStatuses, pendingFields, resolveSelection,
  setAnomaly, setKind, setPage, setPageSize, setPeriod, spanDays, type FilterDrafts, type WorkspaceState } from '../src/views/operations/promotionCalendar/workspace'
import { NAVIGATION } from '../src/config/navigation'

const event = parsePromotionEvent({ key: 'row-1', activityKey: 'account-shop-coupon-1', kind: 'coupon', sourceId: '1',
  sourceAccount: 'account', asin: 'B0TEST0001', startDay: '2026-09-28', endDay: '2026-10-03', dateIssue: null,
  discount: '0', discountType: 'percent', mappingConfirmed: true, statusGroup: 'active', imageUrl: 'https://example.com/product.jpg' })

test('calendar month arithmetic crosses years and preserves leap days', () => {
  assert.equal(shiftMonth('2026-12', 1), '2027-01')
  assert.equal(shiftMonth('2026-01', -1), '2025-12')
  assert.equal(monthDays('2028-02').length, 29)
  assert.match(currentMonth(), /^\d{4}-\d{2}$/)
})
test('cross-month activity is clipped, with both source calendar endpoints included', () => {
  assert.deepEqual(eventSpan(event, monthDays('2026-10')), { start: 1, span: 3 })
  assert.equal(eventSpan(event, monthDays('2026-11')), null)
  assert.equal(eventSpan({ ...event, dateIssue: 'missingDate', startDay: null }, monthDays('2026-10')), null)
})
test('same activity/ASIN has one bar while distinct activities remain separate', () => {
  const group: PromotionGroup = { key: 'g', sourceAccount: 'account', marketId: '1', shopName: 'shop', country: 'DE', imageUrl: event.imageUrl,
    asin: 'B0TEST0001', events: [event, { ...event, key: 'row-2', msku: 'second' },
      { ...event, key: 'row-3', activityKey: 'account-shop-deal-1', kind: 'deal' }] }
  assert.equal(calendarEvents(group).length, 2)
  assert.equal(group.events.length, 3)
})
test('response mapping preserves zero discount and missing values', () => {
  assert.equal(event.discount, '0')
  assert.equal(event.discountCurrency, null)
  assert.equal(event.status, null)
})
test('promotion calendar is its own operations navigation and static route', () => {
  const operations = NAVIGATION.find(g => g.labelKey === 'nav.group.operations')!
  assert.ok(operations.entries.some(e => 'routeName' in e && e.routeName === 'promotion-calendar'))
  const routes = readFileSync('src/router/index.ts', 'utf8')
  assert.ok(routes.includes("path: '/operations/promotion-calendar'"))
  assert.ok(routes.includes('PromotionCalendarView.vue'))
})
test('rolling calendar has 30 days across month and year boundaries', () => {
  const days = calendarDays('2026-12-31', '2027-01-29')
  assert.equal(days.length, 30)
  assert.equal(days[1], '2027-01-01')
  assert.deepEqual(eventSpan({ ...event, startDay: '2026-12-30', endDay: '2027-01-02' }, days), { start: 1, span: 3 })
})
test('real source statuses have Chinese labels and the real image URL is preserved', () => {
  assert.equal(statusLabel('Running'), '活跃')
  assert.equal(statusLabel('APPROVED'), '等待开始（已批准）')
  assert.equal(statusLabel('ACTIVE_WITH_SUPPRESSIONS'), '活跃（部分受限）')
  assert.equal(statusLabel('SUPPRESSED'), '受限（需要注意）')
  assert.equal(statusLabel('CANCELLED'), '已取消')
  assert.equal(statusLabel(null), '状态未确认')
  assert.equal(event.imageUrl, 'https://example.com/product.jpg')
})
test('calendar highlights non-normal source statuses without changing normal activity colors', () => {
  for (const status of ['Running', 'ACTIVE', 'APPROVED']) assert.equal(statusTone(status), 'normal')
  assert.equal(statusTone('ACTIVE_WITH_SUPPRESSIONS'), 'warning')
  assert.equal(statusTone('SUPPRESSED'), 'danger')
  assert.equal(statusTone('DRAFT'), 'draft')
  assert.equal(statusTone(null), 'unknown')
  assert.equal(statusTone('unrecognized'), 'unknown')
})

// ---- workspace state machine: mirrors the view (commit replaces state; a new `applied` object = exactly one GET).
function harness(start: WorkspaceState = initialState()) {
  const gets: PromotionQuery[] = []
  let state = start
  const commit = (next: WorkspaceState | null | { error: string }) => {
    if (!next || 'error' in next || next === state) return
    if (next.applied !== state.applied) gets.push(next.applied)
    state = next
  }
  return { gets, commit, get state() { return state } }
}
const shop = { sourceAccount: 'acct', marketId: '7' }
const scoped = (): WorkspaceState => ({ applied: { month: '2026-11', kind: 'coupon', statuses: 'active,draft', sourceAccount: 'acct', marketId: '7', asin: 'B0X', page: 3, pageSize: 50 }, restoreStatuses: null })

test('anomalies only ON: one GET, statuses=attention, page 1, every other applied field kept', () => {
  const h = harness(scoped())
  h.commit(setAnomaly(h.state, true))
  assert.equal(h.gets.length, 1)
  assert.deepEqual(h.gets[0], { month: '2026-11', kind: 'coupon', statuses: 'attention', sourceAccount: 'acct', marketId: '7', asin: 'B0X', page: 1, pageSize: 50 })
  assert.equal(isAnomaly(h.state), true)
  assert.equal(normalStatuses(h.state), 'active,draft')
  h.commit(setAnomaly(h.state, true))
  assert.equal(h.gets.length, 1, 'switching ON again is a no-op')
})
test('anomalies only OFF: one GET restoring the normal applied statuses (not drafts), page 1', () => {
  const h = harness(scoped())
  h.commit(setAnomaly(h.state, true))
  h.commit(setPage(h.state, 2))
  h.commit(setAnomaly(h.state, false))
  assert.equal(h.gets.length, 3)
  assert.deepEqual(h.gets[2], { ...scoped().applied, page: 1 })
  assert.equal(isAnomaly(h.state), false)
})
test('anomaly mode never auto-applies or discards drafts; drafts stay pending across ON/OFF', () => {
  const drafts: FilterDrafts = { statuses: ['waiting'], shop: null, asin: ' B0NEW ' }
  const h = harness(scoped())
  assert.deepEqual(pendingFields(h.state, drafts), ['shop', 'asin', 'statuses'])
  h.commit(setAnomaly(h.state, true))
  assert.equal(h.gets[0]!.asin, 'B0X')
  assert.deepEqual(pendingFields(h.state, drafts), ['shop', 'asin', 'statuses'], 'status draft compared with the restorable normal statuses')
  h.commit(setAnomaly(h.state, false))
  assert.deepEqual(pendingFields(h.state, drafts), ['shop', 'asin', 'statuses'])
})
test('apply in anomaly mode applies shop/ASIN only; statuses stay attention and the status draft stays pending', () => {
  const h = harness(scoped())
  h.commit(setAnomaly(h.state, true))
  const drafts: FilterDrafts = { statuses: [], shop, asin: ' b0y ' }
  h.commit(applyFilters(h.state, drafts))
  assert.equal(h.gets.length, 2)
  assert.equal(h.gets[1]!.statuses, ANOMALY_STATUSES)
  assert.equal(h.gets[1]!.asin, 'b0y')
  assert.deepEqual(pendingFields(h.state, drafts), ['statuses'])
  assert.deepEqual(applyFilters(setAnomaly(h.state, false), drafts), { error: 'statusRequired' }, 'normal mode still needs one status')
})
test('normal apply, kind, paging and period each issue one GET; no-ops issue none', () => {
  const h = harness()
  h.commit(applyFilters(h.state, { statuses: ['draft', 'active'], shop, asin: '' }))
  assert.equal(h.gets.at(-1)!.statuses, 'active,draft', 'contract order, de-duplicated')
  h.commit(applyFilters(h.state, { statuses: ['active', 'draft'], shop, asin: '' }))
  assert.equal(h.gets.length, 1, 'identical apply is a no-op')
  h.commit(setKind(h.state, 'deal')); h.commit(setPage(h.state, 4)); h.commit(setPage(h.state, 4))
  h.commit(setPageSize(h.state, 100)); h.commit(setPageSize(h.state, 30))
  assert.equal(h.gets.length, 4)
  assert.deepEqual([h.state.applied.kind, h.state.applied.page, h.state.applied.pageSize], ['deal', 1, 100])
  assert.equal(setPeriod(h.state, '2026-13'), null)
  assert.equal(setPeriod(h.state, '1899-12'), null)
  h.commit(setPeriod(h.state, '9998-12')); h.commit(setPeriod(h.state, ''))
  assert.equal(h.gets.length, 6)
  assert.equal(h.state.applied.month, '')
})
test('anomaly ON when the normal query already is attention-only on page 1 needs no new GET', () => {
  const h = harness({ applied: { ...initialState().applied, statuses: 'attention' }, restoreStatuses: null })
  h.commit(setAnomaly(h.state, true))
  assert.equal(h.gets.length, 0)
  assert.equal(isAnomaly(h.state), true)
})
test('kind / period / paging changes inside anomaly mode keep statuses=attention; clear keeps the mode', () => {
  const h = harness(scoped())
  h.commit(setAnomaly(h.state, true))
  h.commit(setKind(h.state, 'all')); h.commit(setPeriod(h.state, '')); h.commit(setPageSize(h.state, 25))
  assert.ok(h.gets.every(q => q.statuses === ANOMALY_STATUSES))
  h.commit(clearFilters(h.state))
  assert.equal(h.state.applied.statuses, ANOMALY_STATUSES)
  assert.equal(h.state.applied.sourceAccount, '')
  assert.equal(normalStatuses(h.state), 'active,waiting,attention')
})
test('anomaly statuses use the existing backend group only (suppressed + partially suppressed, not draft/unknown)', () => {
  assert.ok((PROMOTION_STATUSES as readonly string[]).includes(ANOMALY_STATUSES))
  assert.ok(!['draft', 'unknown'].includes(ANOMALY_STATUSES))
  assert.equal(statusTone('SUPPRESSED'), 'danger')
  assert.equal(statusTone('ACTIVE_WITH_SUPPRESSIONS'), 'warning')
})
test('month validation bounds', () => {
  for (const ok of ['1900-01', '2026-02', '9998-12']) assert.equal(isValidMonth(ok), true, ok)
  for (const bad of ['', '1899-12', '9999-01', '2026-00', '2026-1', 'abcd-ef']) assert.equal(isValidMonth(bad), false, bad)
})
test('selection identity is the source-row key and survives a refreshed response', () => {
  const rows = [event, { ...event, key: 'row-2' }]
  assert.equal(resolveSelection('row-2', rows)?.key, 'row-2')
  assert.equal(resolveSelection('row-2', [{ ...event, key: 'row-2', name: 'fresh' }])?.name, 'fresh')
  assert.equal(resolveSelection('gone', rows), null)
  assert.equal(resolveSelection(null, rows), null)
})
test('track layout: no fabricated bars; undated and outside-window activities stay reachable; clipping flags', () => {
  const days = monthDays('2026-10')
  const group: PromotionGroup = { key: 'g', sourceAccount: 'account', marketId: '1', shopName: 's', country: 'DE', asin: 'B0TEST0001', imageUrl: null, events: [
    event,
    { ...event, key: 'u', activityKey: 'undated', dateIssue: 'missingDate', startDay: null, endDay: null },
    { ...event, key: 'o', activityKey: 'outside', startDay: '2026-12-01', endDay: '2026-12-05' },
    { ...event, key: 'x', activityKey: 'inside', startDay: '2026-10-30', endDay: '2026-11-04' },
  ] }
  const layout = trackLayout(group, days)
  assert.deepEqual(layout.bars.map(b => [b.event.activityKey, b.start, b.span, b.clippedStart, b.clippedEnd]),
    [['account-shop-coupon-1', 1, 3, true, false], ['inside', 30, 2, false, true]])
  assert.deepEqual(layout.undated.map(e => e.key), ['u'])
  assert.deepEqual(layout.outside.map(e => e.key), ['o'])
  assert.equal(spanDays(event), 6)
  assert.equal(spanDays(layout.undated[0]!), null)
  assert.equal(weekday('2026-11-18'), 3)
})
test('view wiring: real switch, server-side anomaly filter, no local row filtering', () => {
  const view = readFileSync('src/views/operations/promotionCalendar/PromotionCalendarView.vue', 'utf8')
  assert.match(view, /role="switch"[^>]*:aria-checked="anomaly"/)
  assert.ok(view.includes('data-pc="anomaly-switch"') && view.includes('commit(setAnomaly(ws.value, on))'))
  assert.ok(view.includes(':disabled="anomaly"'), 'status selector locked while anomaly mode is on')
  assert.doesNotMatch(view, /rows\.filter\(|events\.value\.filter\(e => [^)]*status/, 'rows are never status-filtered locally')
  for (const hook of ['data-pc="apply"', 'data-pc="prev"', 'data-pc="next"', 'data-pc="reset-range"', 'data-pc="empty-anomaly-exit"', 'data-pc="anomaly-exit"'])
    assert.ok(view.includes(hook), hook)
})
test('narrow widths: collapsed-by-default accessible filter/source disclosures that keep drafts; schedule-first copy', () => {
  const view = readFileSync('src/views/operations/promotionCalendar/PromotionCalendarView.vue', 'utf8')
  assert.match(view, /const filtersOpen = ref\(false\)/)
  assert.match(view, /const sourcesOpen = ref\(false\)/)
  assert.match(view, /:aria-expanded="filtersOpen" aria-controls="pc-filter-panel" data-pc="filters-toggle"/)
  assert.match(view, /:aria-expanded="sourcesOpen" aria-controls="pc-source-panel" data-pc="sources-toggle"/)
  assert.match(view, /<form v-show="showFilters" id="pc-filter-panel"/, 'v-show (not v-if): same form/draft state across resizes')
  assert.match(view, /<section v-show="showSources" id="pc-source-panel"/)
  assert.ok(view.includes('data-pc="filters-pending"'), 'pending drafts visible on the collapsed trigger')
  assert.match(view, /track\('\(max-width: 1023px\)', narrow\)/)
  assert.ok(!view.includes('pc-note--info'), 'no permanent schema banner above the schedule')
  const zh = readFileSync('src/i18n/zh-CN.promotions.ts', 'utf8'), en = readFileSync('src/i18n/en.promotions.ts', 'utf8')
  assert.doesNotMatch(zh.match(/'promo\.undated': '[^']*'/)![0], /仅在列表/)
  assert.doesNotMatch(en.match(/'promo\.undated': '[^']*'/)![0], /list only/)
})

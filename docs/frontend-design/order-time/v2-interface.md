# 出单时间分布 v2 · Frontend/backend interface (shared, 2026-12-12)

Both sides build against this file only. Existing behaviour not mentioned here stays as today (`backend/Modules/SalesOrderTimeQueries.cs`, `frontend/src/api/salesOrderTime.ts`).

## Common filter (body of every POST)
- `countryCodes: string[]` — `[]` = all sites; else distinct codes from `options.countries`. Replaces `countryCode`.
- `target`, `value`, `periodMode`, `weeks`, `from`, `to` — unchanged.
- `excludePromotions: boolean` — true: drop every local purchase day that falls in any `options.promotions` window whose `countryCodes` intersect the selected sites, from the current AND the comparison period. Optional `promotionIds: string[]` limits exclusions to checked events (omitted = all, [] = none). Apply one common calendar to all selected sites, including site cell drilldown. Use European reference dates for all ten sites DE UK FR IT ES NL BE SE PL IE, inclusive, label as reference dates. Prime Day 2025-07-08..11, 2026-06-23..26, Prime Big Deal Days 2025-10-07..08, 2026-10-06..07, Black Friday Week 2025-11-20..12-01, 2026-11-19..30. No guessed dates for other years.

## 1. GET /api/sales/order-time/options?countryCodes=DE,US   (missing/empty = all)
Today's fields, with bounds and `timeZones` computed over the selected set, plus
`promotions: [{ id: string, name: string, countryCodes: string[], start: 'YYYY-MM-DD', end: 'YYYY-MM-DD' }]` sorted by start (platform big-sale windows; source decided in the backend card).

## 2. POST /api/sales/order-time/query   body = filter + `compare: 'none' | 'previous' | 'lastYear'`
```
{ current: Block, comparison: Block | null,          // null when compare = 'none'
  sites: Site[],                                      // every selected site that has shops, ordered by current.total.orders desc
  coverage, timeZones, asOf }                         // as today
Block = { cells: Count[7][24], byHour: Count[24], byWeekday: Count[7], total: Count, missingHour: Count, period: Period }
Period = today's Period + excludedDates: string[]     // local dates removed by excludePromotions inside this period;
                                                      // calendarDays and weekdayCounts count only the remaining days
Site = { code, label, timeZones: string[],
         current: { cells, total, missingHour }, comparison: { cells, total, missingHour } | null }
Count = { orders, units }
```
Comparison period: week mode — previous = the N weeks right before; lastYear = the same weeks shifted back 364 days. Month/year mode — start = current effective start shifted back (previous: by the number of months/years in the requested range; lastYear: by one calendar year, Feb 29 → Feb 28), end = last day of the corresponding range if complete, otherwise match elapsed days capped at that range end (before exclusions). A comparison range before the observed data simply returns zero counts.

## 3. POST /api/sales/order-time/category-counts   body = filter without target/value
`{ periodStart, periodEnd, items: [{ id, orders }] }` — current-period orders of every category option id (incl. `__uncategorized__`), same eligibility and category matching as the query; an id not listed has 0. May be slow; the frontend shows it loading and never blocks the board on it.

## 4. POST /api/sales/order-time/cell   body = filter + `weekday` (0 = Monday … 6) + `hour` (0–23)
Optional `siteCode: string` for a per-site cell must be in the selected set. Preserve `countryCodes` for shared period/date resolution, scope only the returned rows to siteCode. Omit for merged.
`{ total: Count, asins: [{ asin, title: string | null, orders, units }], otherAsins: Count, sites: [{ code, label, orders, units }] }`
Current period only. `asins` = top 10 by orders (ties by asin) of the matched order lines in that cell; an order with several matched ASINs counts once under each, so `asins` + `otherAsins` may exceed `total` (UI says so). `sites` sums to `total`.

## Frontend-only (no API)
Beijing-time slots and DST notes from IANA zones via `Intl`; 日均单 = cell ÷ `weekdayCounts[weekday]`; shares use one denominator per block (site blocks use their own total); change view = share(current) − share(comparison) in percentage points.

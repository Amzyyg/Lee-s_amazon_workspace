# Competitor cards and keyword pair matrix — frontend delivery note

Local source only. No browser validation, no deployment, no live API or provider call. The backend migrations 0023/0024 and the
collectors are not applied/published, so the screens have only been verified against stubbed responses.

## Competitor monitoring (`competitorMonitoring` tab)
- `OperationsView.vue` renders `competitorMonitoring/CompetitorMonitoringPanel.vue` only while the server catalogue marks the module
  `implemented`; otherwise the existing placeholder with the server reason stays. The panel is keyed by `projectId + siteCode`
  (the current tabs decide every read and write; there is no independent country default).
- Reads: `GET .../competitor-monitoring/config/{projectId}/{siteCode}` and `GET .../products?projectId&siteCode&date`.
  Write: `PUT .../config/{projectId}/{siteCode}` with the whole watchlist `{ items: [{ asin, enabled }] }`. No refresh/collect button.
- Date: native date input, default = server `businessDate`, one arbitrary saved day, shown without time. A newer request (date change,
  reload, scope change) aborts the older one; answers for another scope or date are rejected by the client validators.
- Card: ASIN, image (honest "no image saved" state, also when the image fails to load), title, price, coupon, minor category name/rank
  (first three, the rest in the tooltip). No sales/review metrics.
- Price label states the basis: `listed` = listing price, `afterCoupon` = Sorftime price already net of coupon (never subtracted again),
  missing basis = "basis not stated". `price` stays a decimal string; `null` shows a dash, never 0.
- Coupon: `null` = not reported (unknown), empty string = explicitly no coupon, otherwise the server-normalized text (e.g. `20%`, `EUR 5`) shown as received; no arithmetic in the UI.
- Minor-category rank: `rank: null` is accepted (`intOrNull`) and shown as "rank unknown"; it never rejects the whole response and is never turned into 0.
- `disabled` / `noData` cards stay in the grid and show only a state line; the parser drops every daily metric of such a card.
  A now-disabled ASIN with a saved snapshot for the chosen day (`available`) shows that day's data with a "disabled" tag.
- Settings: add ASINs (spaces/commas/new lines, upper-cased, invalid tokens reported), new ASINs start **disabled**, per-ASIN switch,
  remove with the explanation that only the card is deleted and history is kept. Save sends the whole list.

## Keyword monitoring
- Existing natural/SP/SB/SBV tabs and the historical matrix are unchanged. `fetchMonitor` now requires `config.enabledPairs`;
  `fetchRanks` requires `pairStates` (both are strict: an old API build shows a visible validation error instead of an all-off view).
- Settings: ASIN lines x keyword lines build an ASIN-row x keyword-column checkbox matrix (`pairSelection.ts`). New combinations are off.
  The selection survives edits while the dialog is open (case/whitespace normalized exactly like the API: ASIN upper-cased, keyword
  trimmed and case-insensitive) and only combinations present in the final lists are submitted as `enabledPairs`.
- The global enabled switch and the 09:00 Asia/Shanghai schedule text remain. The count is "selected of total"; the text does not claim
  every pair is collected.
- Rank table rows of a pair that is off show "Collection off" (or "Schedule paused" when only the global switch is off); saved history
  stays visible. There is no link to the competitor switches.

## Files
`src/api/competitorMonitoring.ts`, `src/views/operations/competitorMonitoring/{CompetitorMonitoringPanel.vue,competitorCards.ts}`,
`src/views/operations/keywordMonitoring/{pairSelection.ts,rankMatrix.ts,KeywordMonitoringPanel.vue}`, `src/api/keywordMonitoring.ts`,
`src/i18n/{index.ts,en.competitor.ts,zh-CN.competitor.ts,en.operations.ts,zh-CN.operations.ts}` (three `km.*` texts changed),
`src/views/operations/OperationsView.vue`, tests `competitor-monitoring.test.ts`, `keyword-monitoring.test.ts`.

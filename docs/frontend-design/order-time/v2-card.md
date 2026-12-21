# Work card: order-time board v2 design mockup (Neon, 2026-12-12)

Goal: one static, self-contained, interactive HTML mockup of the redesigned page `/sales/order-time` (出单时间分布) so the user can see what we will build. Mockup only: no project source changes.

Write only: `docs/frontend-design/order-time/v2-mockup.html` (one file, inline CSS/JS, no external fonts/CDN/network, fake but realistic data generated in JS). After it, `docs/frontend-design/order-time/v2-notes.md` (≤25 lines: layout decisions, open questions).

Read for the current look and copy (do not edit): `frontend/src/views/sales/orderTime/OrderTimeView.vue` (template from line ~660), `OrderTimeChart.vue`, `orderTimeChart.css`, `OrderTimeFilters.vue`, `frontend/src/styles/tokens.css` (fonts, grays, radius 6px, dense spacing). Keep the workbench's dense data-tool style (Element Plus small size, light theme). Colour: the user dislikes green — use a BLUE sequential scale for the heatmap and blue accents; a blue/orange diverging scale only for "change vs comparison period". All UI text in Chinese.

Business context: Amazon seller, cordless power tools, ~10 marketplaces (DE, US, UK, FR, IT, ES, JP…). Each order is bucketed by its own marketplace's LOCAL wall-clock hour (IANA zone, with DST); cancelled orders excluded. Main use: find hours worth testing for ad bid/budget schedules and flash-deal start times. Never label a slot "raise/lower bids" — at most "值得测试的时段" (no hourly ad data exists).

Keep from today: filters 站点 / 对象（全部商品 · 按品类 · 精确 ASIN）/ 时间（近 4/8/12 个完整周 · 自然月区间 · 自然年区间）; metric 订单数/件数; heatmap 周一..周日 × 00..23 with 24-hour bars on top and weekday bars on the right, one shared denominator (row sums = weekday share); scope line "按站点当地时间 · 完整 12 周 · 共 N 单"; small-sample warning (<50 orders). Move the long rule text into a "口径说明" popover.

New (all must appear and be clickable in the mockup):
1. 站点多选: multi-select with "全部站点". When ≥2 sites: toggle 合并 / 分站对比. 合并 = one heatmap (each order already in its local hour, then summed). 分站对比 = small-multiple heatmaps, one per site, SAME colour scale and legend, each titled with site + zone + order count.
2. 结论卡 row above the chart: top-3 peak slots (e.g. 周六 20–21 点 · 3.1%), busiest / quietest weekday, 00–06 点 share, weekend vs weekday orders per day, total orders with change vs comparison period. Cards recompute when filters change.
3. 24 小时曲线 under the heatmap: 工作日 vs 周末 lines (share per hour); in 分站对比 one line per site; with comparison on, the comparison period as dashed lines.
4. 对比期: 不对比 / 上一期（same length, just before）/ 去年同期. When on, add a heatmap view "变化" showing percentage-point change per cell (diverging scale), plus the change in each 结论卡.
5. Click a cell → right drawer: that weekday-hour's top ASINs (ASIN, short title, orders, share of the cell) and its split by site; close button; works in both modes.
6. 排除大促周 switch: lists the weeks it removes (e.g. Prime Day 2026-07-07~07-10, 黑五 2026-11-23~11-29) and the remaining day count; all numbers recompute.
7. Value mode 占比 % / 数量 / 日均单 (日均单 = cell orders ÷ number of that weekday in range after exclusions).
8. Hover tooltip on any cell: local slot, Beijing-time slot, orders, units, share, daily average, change (if comparing). In 合并 with several sites list Beijing time per site; note DST shifts (e.g. "US 夏令时期间为北京 11–12 点，冬令时 12–13 点").
9. Category picker fix (按品类): option list shows each category's orders in the current range; zero-order categories sit greyed at the bottom under "本期无订单"; default = the category with most orders (today the default is a dictionary entry with 0 orders, which looks like "no data"). Show a loading state for slow category queries (can take ~20 s).

Layout freedom: arrange these as you judge best for a 1440–1920 px wide screen; keep the heatmap the visual centre. Include a visible state switcher (small bar at the top, clearly marked 演示用) to jump between: 单站点默认 / 多站合并 / 分站对比 / 对比期+变化 / 抽屉打开 / 品类下拉展开 / 小样本提示.

Check: open nothing in a browser; re-read the file for broken tags and JS syntax. Reply ≤15 lines in English: what is on screen, files written, open questions.

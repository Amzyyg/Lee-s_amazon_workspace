# Read card: verify purchase_date timezone with real data (read-only)

Background: 讨论组/出单时间分布-20261211/数据表字段-Flash.md (your earlier findings). The repo does not say whether `mart.sale_orders.purchase_date` is site-local, Beijing or UTC. Verify with real data.

How to query: write SQL into `tmp/出单时间分布-20261211/tz.sql` and run `python tmp/网站提速测量-20261209/q.py tmp/出单时间分布-20261211/tz.sql` (read-only, 500-row cap; separate statements with a line `-- @@ <title>`). The tunnel on 127.0.0.1:15433 is already open; do not open/close tunnels, do not read `private/`. Every query must be limited to purchase_day between 2026-10-01 and 2026-11-30 (or narrower). Max 6 queries per run, max 3 runs.
Files you may write: `tmp/出单时间分布-20261211/tz.sql` and the answer file `讨论组/出单时间分布-20261211/时区核对-Flash.md` (≤40 lines). Reply in chat ≤10 lines.

Questions (facts + numbers only, no proposals):
1. Distinct `time_zone` values with order counts, per shop country (join `mart.shops` on source_account + market_id for `country_code`).
2. For the 3 largest countries by orders (e.g. US, DE/UK, JP if present): hour-of-day histogram of `purchase_date` (hour 0-23, order count, non-cancelled `order_status <> 4`). Where is the peak and the trough? (Site-local wall time typically troughs at 2-5 am local; Beijing time for US would trough around 15-19 BJT.)
3. Same countries: compare daily distinct orders from `mart.sale_orders` (by `purchase_day`) with daily order count in `mart.reporting_sales_daily` (072, `business_date`; find its order-count column) for 7 days. Do the day boundaries match exactly, or do counts shift between adjacent days?
4. Any raw/core column that carries a timezone offset or a UTC timestamp for these orders (e.g. in the raw JSON of api_020: check `raw` tables listed in 0040 for keys like `purchaseDateLocal`, `purchaseDateUtc`, `timeZone`); give 3 sample values per country (mask order ids).
5. Your conclusion in one line per country: site-local / Beijing / UTC / unclear, with the evidence.

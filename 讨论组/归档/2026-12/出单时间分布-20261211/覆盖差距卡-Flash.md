# Read card: why order-level count is only 65% of 072 orders (read-only)

Background: 讨论组/出单时间分布-20261211/时区核对-Flash.md section 3. Over purchase_day 2026-10-01..2026-11-30, `mart.sale_orders` has 18,127 orders vs `mart.reporting_sales_daily` (dimension='date') `orders` sum 27,962.

How to query: write SQL into `tmp/出单时间分布-20261211/gap.sql`, run `python tmp/网站提速测量-20261209/q.py tmp/出单时间分布-20261211/gap.sql`. Tunnel already open; do not touch tunnels, do not read `private/`. Keep every query inside 2026-10-01..2026-11-30. Max 6 queries per run, max 3 runs.
Files you may write: `tmp/出单时间分布-20261211/gap.sql`, and the answer `讨论组/出单时间分布-20261211/覆盖差距-Flash.md` (≤30 lines). Reply in chat ≤8 lines.

Questions (facts + numbers only):
1. Is 072 dimension='date' really one row per account per day, or are there several accounts/shops/currency rows that double count? Show the distinct (source_account, dimension) row counts and whether `orders` sums differ when using dimension='market' (by market_id) instead.
2. Per source_account + market_id (dimension='market' in 072 vs `mart.sale_orders` grouped by market_id): orders in both over the window, ratio, and which markets/accounts have 0 order-level rows.
3. Does 072 `orders` count units or order lines rather than distinct orders? Compare 072 `orders` with sum of `mart.sale_order_items.quantity_ordered` and with count of item lines for 3 large markets.
4. Does `mart.sale_orders` include all order statuses and fulfillment channels (show counts by `order_status` and by any fulfillment/channel column such as `fulfillment_channel`/`sales_channel`)? Any day with 0 order-level rows but 072 orders > 0?
5. One-line conclusion: what explains the gap (double counting / missing accounts / units vs orders / missing days / unclear).

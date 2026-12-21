# Data tables and fields for the order-time board (facts + file:line)

## 1. Order header / item sources
- `core.sale_order_processed` / `mart.sale_orders`: `database/migrations/0040_sale_orders_processed.sql:38`, view `:269`. Columns: `source_account:39`, `id:46`, `order_id:47`, `market_id:49`, `purchase_date:51`, `time_zone:54`, `purchase_day:55`, `order_status:57`, `bogus_flag:63`.
- `core.sale_order_item_processed` / `mart.sale_order_items`: `:110`, view `:287`. Columns: `market_id:119`, `order_status:121`, `purchase_day:122`, `asin:127`, `seller_sku:129`, `quantity_ordered:137`, `buyer_requested_cancel:164` (also `sku`, `msku`, `order_id` repeated per item).
- Cancel evidence: `order_status` (4 = cancelled, see §3), `bogus_flag` (推广订单标识), `refund`, `returns` on the header, `buyer_requested_cancel` on the item (`0040:164`).

## 2. `purchase_date` format and `time_zone`
- Live interface doc, `tmp/erp-api-diff-20261208/live_details.json` (key `"70"`, file is one minified line): `purchaseDate` = "订购日期 [yyyy-MM-dd HH:mm:ss]"; `timeZone` = "时区" with no value enumeration; `lastUpdateDate`/`updateDate`/`earliestShip` etc. use the same format. No offset, no UTC marker documented.
- `purchase_day` is the literal first 10 chars of that string: `collectors/sale_orders_project.py:176-186` (`source_day`) and `:264` `header['purchase_day'] = source_day(values.get('purchaseDate'))` (also `:265`, `:282`). No timezone conversion anywhere.
- Fixtures: `collectors/check_sale_orders_project.py:374,377,405,575-576` — `'2025-03-01 10:00:00'` → `date(2025, 3, 1)`.
- Not answerable from the repo: whether the stored timestamp is site-local or Beijing. No doc, comment or test states it; the only timezone constant in the project is `Asia/Shanghai` (`collectors/fixed_window.py:16`) and it is not applied to orders.

## 3. `order_status` values
`tmp/erp-api-diff-20261208/live_details.json` key `"70"`, same for response and request: 0-未付款, 1-未发货, 2-拣货中, 3-已发货, **4-已取消**, 5-预定订单, 6-部分发货, 7-无状态, 8-无法配送. Stored as integer (`0040:57`).

## 4. Category of an order line at purchase day
- api_020 order items carry **no** category field (`live_details.json` key `"70"`, `itemVos` list).
- Only day-level asin→category fact in the DB: `mart.reporting_sales_daily.category`, from api_072 (`database/migrations/0008_sales_category.sql:6,12`; source `docs/原始层接口更新策略.csv:60`).
- `mart.product_categories` / `mart.sales_category_descendants` are the 087 dictionary keyed by `category_code` (`database/migrations/0010_sales_category_hierarchy.sql:5-29`) — no asin, no day.
- Listing snapshot does have category: `core.listing.category_id/category_name` (`database/migrations/0001_three_layers.sql:99-100`), exposed by `mart.listings` (`0001:422`) with `market_id`, `asin`, `sku`, `msku` — but it is the current published snapshot, not the purchase-day value.
- Existing sales query joins no snapshot; it filters the fact row's own `category` and expands descendants: `backend/Modules/SalesQueries.cs:87-93` and `:103-107`.
- Joinable keys order items ↔ `mart.reporting_sales_daily`: `source_account`, `market_id`, `asin` (or `seller_sku` ↔ `sku`/`msku`), with `business_date = m.sale_order_item_processed.purchase_day` (`SalesQueries.cs:92-95` lists `source_account, market_id, asin, sku, msku, business_date, category`).

## 5. market_id → site code, per-site timezone
- Country of a `market_id` is on the shop row: `core.shop.country_id/country_code/country_name` (`database/migrations/0001_three_layers.sql:66-68`), exposed by `mart.shops` (`0001:417`); read by `backend/Modules/SalesQueries.cs:213,220`.
- No `market_id` → `US/UK/DE` mapping exists; the five site codes are keyword-monitor vocabulary only and explicitly "not derived from mart.shops.market_id" (`database/migrations/0016_operations_dashboard.sql:66`, CHECK `:70`).
- No per-site timezone is defined anywhere in the repo; only `Asia/Shanghai` appears (collectors, `frontend/src/views/operations/operationsFormat.ts:5`).

## 6. Existing readers of `mart.sale_orders` / `mart.sale_order_items`
None. Search over `backend/**/*.cs`, `frontend/**/*.ts,tsx`, `database/**/*.sql`, `collectors/**/*.py` matched only `database/migrations/0040_sale_orders_processed.sql` and `collectors/check_sale_orders_project.py`.

## 7. Local read-only DB query script
- No shared script under `tools/` (only `agent/`, `feishu-mcp/`, `mermaid-canvas/`); none named in `docs/DEVELOPMENT.md`.
- Ad-hoc runners in task folders: `tmp/网站提速测量-20261209/q.py` — `python q.py <file.sql>`, statements separated by lines containing only `-- @@ <title>`, connection read from `private/postgres.local.json`, 500-row cap; same file also at `tmp/ASIN分析真实样本-20261208/q.py`.
- Server-side read-only client: `deploy/hermes-team/erp_readonly.py` (bounded parameterized SELECT only, no arbitrary SQL tool).

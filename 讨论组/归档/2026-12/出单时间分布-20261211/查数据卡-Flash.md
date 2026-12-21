# Read card: data tables and fields for the order-time distribution board

Context: read 讨论组/出单时间分布-20261211/总结.md first (decisions). Project root is the cwd. Read-only. No git, no server, do not read `private/`.
Write your answer to: 讨论组/出单时间分布-20261211/数据表字段-Flash.md (the only file you may write). Max ~40 lines there; reply in chat with max 10 lines.

Answer each question with facts + file:line. No proposals.

1. Order header and item sources: list the exact tables/views (core and mart) and the columns needed for: order id, source_account, market_id (site), purchase time (`purchase_date`, `time_zone`, `purchase_day`), order status, ASIN, seller_sku, quantity, any cancel flag (`order_status` values, `buyer_requested_cancel`, `bogus` or similar). Start at database/migrations/0040_sale_orders_processed.sql and collectors/sale_orders_project.py.
2. Format and timezone of `purchase_date` and meaning of `time_zone`: find every evidence in code, test fixtures (e.g. collectors/check_sale_orders_project.py) and interface docs under `docs/`, `参考/`, `softime/` (never `private/`). Is it UTC, site-local, Beijing, or has an offset? How is `purchase_day` derived from it?
3. Possible order-status values and which mean cancelled/invalid (from interface docs, collectors or existing backend queries).
4. Category attribution per order line at purchase day: which table/column gives an order line's category (072 source rows `category`, `mart.product_categories`, `mart.sales_category_descendants`, or a listing snapshot)? How do existing sales queries (backend/Modules/SalesQueries.cs) join order/sales rows to category? Can `core.sale_order_item_processed` rows be joined to that category source, and on which keys (account, market, asin/sku, day)?
5. Site mapping: where is market_id -> site code (US/UK/DE...) mapped in backend or DB? Is any timezone per site already defined anywhere?
6. Existing backend query modules and frontend pages that already read `mart.sale_orders` / `mart.sale_order_items` (file paths only).
7. Is there an existing local read-only DB query script in this repo (search tools/, collectors/, scripts, docs/DEVELOPMENT.md)? Path and usage only; do not run it.

# Flash read card: domestic inventory "our group" data facts (2026-12-16)

Mode read. Answer only the questions below with aggregate counts. Max 30 lines. English. No example SKUs beyond 5 per question, no recommendations.

Runner (already-open tunnel, read-only): `python tmp/网站提速测量-20261209/q.py tmp/国内库存筛选-20261216/check.sql`
- The single file you may write: `tmp/国内库存筛选-20261216/check.sql` (blocks separated by `-- @@ <title>` lines).
- Do not read `private/`, do not touch the tunnel, server or git. Production DB has only 768 MB: query only `mart.domestic_inventory_current` (about 8.7k rows), `mart.product_categories` and current Amazon listing views; never scan order / ad / history fact tables. If connection fails, report the blocker and stop.
- To find the listing view and roster table, read `backend/Modules/PerformanceCurrentListingRead.cs`, `backend/Modules/PerformanceGoalStore.cs`, `database/migrations/*0041*`.

Questions
1. `mart.domestic_inventory_current`: total rows, distinct (source_account, sku), distinct source_account values with row counts.
2. Rows and distinct SKUs by top-level category (category_code root via `mart.product_categories.parent_code`), plus rows with null category.
3. Distinct owner_name values with SKU counts (top 25) and count of rows with null owner.
4. SKU suffix patterns: count distinct SKUs whose sku ends with `-US`, `US`, `-JP`, `JP`, `-TK`/`TK`/`TT` (case-insensitive), and list the 15 most common trailing tokens after the last `-` with counts.
5. Roster: which table holds the quarterly team roster (0041), how many members in the latest saved quarter, and how many of those names exactly match a domestic owner_name.
6. Listing match: which column links an Amazon listing to the local (ERP) SKU? Count distinct domestic SKUs that match at least one current Amazon listing, split by listing marketplace/country; and how many domestic SKUs whose owner is in the latest roster have no listing match.

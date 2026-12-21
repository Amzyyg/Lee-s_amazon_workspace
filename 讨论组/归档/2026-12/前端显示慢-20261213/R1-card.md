# Room R1: why are workbench pages slow, and what to do first

Mode: room (brainstorm). Read-only: write no files; reply in this chat only. You may read project files, but do not connect to any database, server or browser.
Members: Astra, Opus (the coordinator holds this seat), Carbon. About 200 words each, English. End with one line `AGREE: ... / DISAGREE: ...`. Time limit 10 minutes.

## The user's words (verbatim)
- 「我需要和你全面讨论，现在前端显示太慢了，是什么问题，是数据层面 没处理好 还是 sql 查询问题」
- 「可以调用多方一起讨论」

## Facts gathered (evidence in brackets)
1. Time is spent waiting for the DB, not in the browser: same query repeated → API 0.16 s / page 0.7 s; first query → API 4.5–5.6 s / page 5–6 s; render ≈0.5 s. [tmp/网站提速测量-20261209/冻结版首开与报表实测.md, 真实切页-本地开发预览.md]
2. Measured 12-09/10: sales detail first load 4.5–5.6 s; sales filter options 3.6–4.4 s every time; overview monthly ≈4 s every time; ads campaign list / overview / anomalies ≈20 s then HTTP 500, single-ASIN diagnosis 44 s then 504 (local workbench against the production DB); order-time page 1.6 s from the order table, 11 s once a category filter is applied. [tmp/网站提速测量-20261209/answer.md, verify-answer.md, sol-view-diagnosis.md, sol2-answer.md; docs/release/blue-order-20261212/RESULT.md]
3. Old versions pile up in the fact tables (read-only, today). Market 49, Nov 2026: core.reporting_sales_daily 632,213 rows, only 9,197 (1.45%) belong to a current batch pointer (18,426 distinct batch_ids); core.reporting_ad_daily 1,475,532 rows, 21,233 (1.44%) current (24,445 batch_ids). Whole tables: ads 9.89 M rows, 4.3% current; sales 5.07 M rows, 17.3% current. [tmp/前端显示慢诊断-20261213/answer-a.md]
4. mart is views that work out "which version is current" on every request: no stored current-version table, no dictionary table for filter options (SalesQueries.OptionsFactSql scans the whole sales fact table each time), no pre-aggregation (monthly per-ASIN sums computed per request, then converted month by month). The ads view (0036) adds a LEFT JOIN LATERAL fallback per batch pointer; one 17-row ads query took 6.5 s. [database/migrations/0003, 0008, 0036; backend/Modules/SalesQueries.cs:87-107 and 170-200; tmp/网站提速测量-20261209/sol-view-diagnosis.md, answer.md]
5. A newer pattern already exists: the sale-order projector (0040) keeps one current row per entity in core.sale_order_processed, updated in place by the projection. [database/migrations/0040_sale_orders_processed.sql]
6. SQL-level issues: one ads step has no lower date bound and seq-scans the whole 9.89 M-row table (~11 s); the sales index (source_key, dimension, business_date, market_id, asin, sku) does not fit site+date filters on a table where ~98% of a site-month is old versions; category filtering splits strings with a regexp per row. [same evidence as 4]
7. Postgres runs on defaults: shared_buffers 128 MB, work_mem 4 MB, effective_cache_size 4 GB, random_page_cost 4, effective_io_concurrency 1, jit on, max_connections 30; cache hit 95.1%; no pg_stat_statements. Server (11-06): 4 vCPU / 7.5 GiB RAM, shared with API, Agent, nginx, Redis. Biggest relations: raw.api_072_salesanalysis_page 6.9 GB, core.reporting_ad_daily 3.8 GB, raw.collection_batch 2.4 GB, core.reporting_sales_daily 1.6 GB. [answer-a.md; docs/server-workbench-deployment.md:8]
8. Local API Command Timeout = 20 s (deploy/local/start.cjs:48); production value not verified.
9. The ads effective-batch migration (0037–0039) is user-authorized but stopped at S0 on 12-10; production still reads the 0036 view (verified today). [docs/release/ad-effective-batch-20261209/README.md; exports/工作台改版交接-20261210/交接清单.md]
10. Card B (EXPLAIN ANALYZE of sales options, sales monthly, overview monthly, run today) may still be running; read tmp/前端显示慢诊断-20261213/answer-b.md if it exists.

## Standing user decisions (do not propose to break them)
- No "show the last result first and refresh in the background": every page reads the latest data on entry. [docs/performance/FRESH-READS-20261119.md]
- Production DB changes need user authorization, a local .txt command file per server step, and writes only in the 20:30–23:30 Shanghai window; no scheduled tasks on this PC; Qinglong keeps its schedule.

## Coordinator's proposal under discussion
- A, stop the bleeding first: tune Postgres (memory, JIT off, SSD cost settings), add the missing date bound, fit the indexes, keep a dictionary for filter options. Faster, but not about 1 s.
- B, fix the root: per-module "current-version" tables written by the Qinglong projection in the same transaction that publishes a batch (like 0040), old versions moved to history tables; plus dictionary tables and monthly pre-aggregates; pages read only these small tables. Large job: schema, projector, backend and a production window.

## Round 1 questions
1. Is the diagnosis right? What is wrong or missing (including anything outside the DB: API, gateway, network, frontend)?
2. A, B, or a different order? What would you do first, and why?
3. For the root fix: current-version tables, finishing the ads effective-batch pointer (0037–0039), or something else (purging old versions, partitioning, materialized views)? How should the paused ads migration fit in?

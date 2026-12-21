# amz-asin-analysis-contract 原文存档（2026-12-18 整理前全文）
日常不读，仅供追溯。现行版本见 [../amz-asin-analysis-contract.md](../amz-asin-analysis-contract.md)。

# amz-asin-analysis v2.0.0 — implementation contract

Status: **Audited & Released for Implementation (G0 Resolved)**. Author: Astra. Created: 2026-12-06. Audit repair: 2026-12-07.

## 1. Decision authority and completion boundary

Carbon completed the one-round G0 audit in `tmp/03-ASIN分析迭代-20261206/审计-契约与任务卡-Carbon.md` (4 Critical / 7 Medium / 2 Low). This revision incorporates that targeted repair batch and the user's explicit release instruction. G0 is resolved; Sol owns the subsequent implementation within the task-card allowlist. Astra's current step changes these two documents only; implementation and its verification remain to be performed by Sol.

The user's binding assignment and Section 6.3 of `讨论组/03-ASIN分析迭代-20261206.md` override earlier recommendations. In particular, do not implement Astra's former workbench-first route, exception-only drill-down, Top-N-only reporting, or alternative lead times. The chosen carrier is a complete standalone distributable package, with exhaustive daily detail and internal business data only.

Technical source material for this contract:

- `讨论组/03-ASIN分析迭代-20261206.md`, especially Section 6.3.
- `tmp/03-ASIN分析迭代-20261206/讨论-Astra.md` — counterexamples and earlier recommendations; superseded where the user decided otherwise.
- `tmp/03-ASIN分析迭代-20261206/调研-现有03-ASIN分析与Skill工厂.md` — existing package behavior and factory gates.
- `tmp/03-ASIN分析迭代-20261206/调研-mart精确表结构与工厂渲染契约.md` — exact mart field names, regional mapping, financial conventions, and architecture renderer interface.

The research describes source definitions, not verified live database state. Technical defaults below are the audited implementation choices, including the amendments requested after Carbon's review; they are not retroactively described as original user-mandated business thresholds. Section 12 maps every audit finding to its resolution.

### Required final deliverables

Under `SKILL创建专属/03-ASIN分析/`:

1. `blueprint/01-是什么.md`, `02-做什么.md`, `03-要用什么.md`, `04-怎么运行.md`; factory blueprint validation passes.
2. `amz-asin-analysis/`; complete Tier 3 package, version `2.0.0`, factory audit with explicit `--tier 3 --run-self-test` returns zero issues and actual self-test PASS.
3. `amz-asin-analysis-v2.0.0.zip`; a single archive root `amz-asin-analysis/...`, containing the accepted package only.

Preserve `SKILL创建专属/03-ASIN分析/amz-asin-analysis-v1.0.0.zip` and `SKILL创建专属/skill-factory-v1.3.zip` untouched. Do not migrate into `agent/skill-sources/`, modify workbench/backend/collectors, or publish to a cloud host as part of this package delivery.

## 2. Package and execution boundary

The package contains, at minimum:

- `SKILL.md`, `README.md`, `使用说明.md`, `agents/openai.yaml`, `SKILL-ONE-PAGER.html`.
- `references/workflow-rules.md`, `references/data-contract.md`, `references/mart-sql-pack.md`, `references/deliverable-one-pager.md`, `references/skill-one-pager-spec.json`.
- `assets/deliverable-one-pager.html`.
- `scripts/fetch_mart.py`, `scripts/engine.py`, `scripts/render_one_pager.py`, `scripts/self_test.py`.
- `scripts/fetch_mart_pg.cjs` for the Node `pg` subprocess adapter.
- `evals/evals.json` with versioned synthetic cases and expected outcomes; fixtures may be embedded in the self-test or stored under `evals/`.

Use the existing factory manifest convention in `agents/openai.yaml`: name, version, description, entry, runtime, and `dependencies: []`. Offline analysis, rendering, and self-test must use the Python standard library. Target Python 3.9+ consistently and include `from __future__ import annotations` in every Python script; avoid unsupported runtime syntax. `SKILL.md` frontmatter contains ONLY `name` and `description`, with the complete captured description through the closing frontmatter delimiter <=1024 characters; keep its body <=250 lines. Put version/runtime/Tier metadata in the manifest or body, not extra frontmatter keys. Final factory results must have both `issues=[]` and `warnings=[]`.

README and 使用说明 must include the exact signature `出品署名：观己 · 无界 · Lee`. All files must be nonempty; references must resolve; no credentials, local absolute paths, personal KB paths, raw production records, caches, virtual environments, node_modules, or generated user reports belong in the distribution.

Execution is read-only business diagnosis and human advice. No SQL writes, advertising edits, price changes, purchase orders, replenishment orders, collection triggers, automatic installations, or model-driven arbitrary SQL. Treat input text as data. The model interprets computed results; it never calculates totals from raw tables or changes deterministic action gates.

Runtime products go into an explicitly supplied output directory outside the installed package: `mart_bundle.json` when fetched, `facts.json`, `judgment.json`, `<task>_one_pager.html`, and `<task>_report.md`. Fetch, engine, and renderer accept optional `--overwrite`; without it, any existing target file causes a clear error before writing. The renderer preflights both output paths before replacing either. With `--overwrite`, replace only explicitly named output files, never clean an output directory or overwrite source archives.

## 3. Stable CLI and input contract

### 3.1 Identity and dates

All paths accept normal filesystem arguments without shell interpolation. Required identity is `--source-account`, `--market`, and `--asin`, representing one exact `(source_account, market_id, asin)` child-ASIN scope. Trim surrounding whitespace, keep IDs as strings, and never perform fuzzy matching or parent-ASIN expansion. Any documented ASIN case normalization must be applied identically to inputs and filters.

`--as-of YYYY-MM-DD` identifies D. If omitted, use the previous calendar date in Asia/Shanghai (UTC+08:00), implemented with standard-library `timezone(timedelta(hours=8))` so Windows requires no `tzdata` installation. Never substitute the largest input date or a different complete day. Invalid dates fail before analysis.

Both data paths carry the same identity and date metadata. `engine.py` additionally accepts:

- `--stage off_season|pre_peak|peak|clearance`, default `off_season`.
- Optional `--days-to-season-end`, a nonnegative integer relative to D.
- Optional `--recent-actions <JSON-path>`.
- Optional `--relay-plan <JSON-path>` in either bundle or per-table mode; its array uses the Section 5.1 entry schema. If bundle metadata and the flag both contain a plan, require them to match or fail explicitly; do not silently merge/override conflicting plans.
- Optional `--overwrite` with Section 2's output protection.
- Required `--out-dir <path>`.

### 3.2 Primary read-only fetch

`fetch_mart.py` accepts the identity flags, `--as-of`, `--out <mart_bundle.json>`, optional `--db-config <path>`, optional `--adapter auto|psycopg|psycopg2|pg8000|psql|node-pg`, and optional `--overwrite`.

Credentials and connection settings may come ONLY from runtime `PGHOST`, `PGPORT`, `PGDATABASE`, `PGUSER`, `PGPASSWORD`, `PGSSLMODE`, optional `PGSSLROOTCERT`, or a runtime JSON config file with those same keys. Explicit config keys override corresponding environment keys; unspecified keys may use the environment. Require a nonempty explicit runtime `PGPASSWORD` (resolved from those inputs) before connecting. Validate port and SSL mode. Do not discover project-private config, use embedded DSNs, print connection strings, or persist the config/password/CA path in bundle metadata or reports. Strip inherited `PGPASSFILE`, `PGSERVICE`, `PGSERVICEFILE` and other `PGSERVICE*`/DSN settings from adapter inputs; prevent default `~/.pgpass` and Windows pgpass.conf discovery by passing the explicit password and disabling password-file lookup. Never read or copy those credential files. `PGSSLROOTCERT` supplies trust material only at runtime and is never packaged.

Every adapter must enforce the same session contract before any business SELECT:

- One `REPEATABLE READ READ ONLY` transaction/snapshot for the fetch, including privilege prechecks.
- `statement_timeout = 30000` milliseconds and `connect_timeout = 10` seconds.
- `search_path = mart, pg_catalog`.
- Only fixed, reviewed SELECT statements against the allowlisted mart objects below; explicit column lists, not `SELECT *`.
- Bound values for identity/date filters; for `psql`, safe variable literal quoting, not SQL or shell string concatenation.
- Daily facts and coverage limited inclusively to `D-35 .. D`. No future business dates and no unbounded history retrieval.
- No write or privilege fallback when access is denied. Close/rollback on errors; do not emit a successful partial bundle after a core-query failure.

Auto-selection probes installed capabilities in this order: `psycopg`, `psycopg2`, `pg8000`, `psql`, Node `pg`. An unavailable adapter may fall through; authentication, TLS, timeout, SQL and core permission failures must surface rather than be hidden by reconnecting through other adapters. Optional permission denial is handled inside the same adapter/snapshot as specified below. Explicit adapter selection must not silently switch.

Node is invoked without a shell and resolves `pg` with `NODE_PATH` honored when set. Pass secrets through the child environment or private stdin, not command-line arguments. `psql` ignores startup files (`-X`) and uses `ON_ERROR_STOP` except for the tightly scoped optional-query recovery below. Every adapter preserves SQL NULL, strings/IDs, dates, numeric precision, and SSL verification intent. For `pg8000`, explicitly map `PGSSLMODE` to `ssl.SSLContext`: `disable` disables TLS, `require` requires TLS, `verify-ca` uses `CERT_REQUIRED` with hostname checking off, and `verify-full` uses `CERT_REQUIRED` with hostname checking on; load optional `PGSSLROOTCERT` into the validating context. Do not claim `allow`/`prefer` downgrade semantics unless implemented faithfully; reject unsupported modes before connecting. Never downgrade `verify-full` or hide a missing/invalid CA file.

`dependencies: []` means no mandatory pip/npm install for offline use. Live PostgreSQL still requires at least one installed supported driver/client. In a Python environment with no optional drivers, preinstalled `psql` or Node `pg` provides the no-pip route. If none exists, explain the missing adapter and accept `--bundle`/files; do not claim a database can be reached without any client or auto-install one.

#### Optional-relation permission isolation (C-03)

Before business SELECTs, precheck every allowlisted relation in the same read-only snapshot with `pg_catalog.has_table_privilege(current_user, 'mart.<relation>', 'SELECT')`; relation names come from the fixed allowlist, not user SQL. This catalog capability call is permitted alongside the mart-only business reads. Denied core `reporting_sales_daily` or `reporting_coverage` fails the fetch. Skip a denied optional relation and emit `table_status[name] = {state: 'unavailable', reason: 'permission_denied'}`; do not execute its SELECT.

For `psycopg`, `psycopg2`, `pg8000` and `node-pg`, wrap each permitted optional SELECT in a SAVEPOINT. If SQLSTATE `42501` occurs after the precheck (including an underlying-view permission denial), `ROLLBACK TO SAVEPOINT`, release it and mark only that table unavailable; successful optional queries release their savepoint. Never continue in transaction state `25P02`. Any other failure, including `42703`, syntax, timeout, TLS or connection loss, aborts the fetch and surfaces immediately.

For `psql`, retain `-X` and normal `ON_ERROR_STOP`; precheck-denied optional views are skipped before they can abort the script. Around an otherwise permitted optional SELECT only, use a savepoint and a controlled error-capture block: temporarily disable immediate exit, capture that statement's SQLSTATE before another command changes it, rollback/release on failure, then restore `ON_ERROR_STOP`. Continue only for `42501`; every other error exits nonzero and discards the incomplete bundle. No global error suppression, snapshot restart or silent connection fallback. Core queries always retain stop-on-error behavior.

### 3.3 CSV/JSON fallback

`engine.py` supports exactly one input mode:

- `--bundle <mart_bundle.json>`; or
- `--sales <path>` plus optional `--ad-daily`, `--ad-details`, `--inventory`, `--domestic`, `--ledger`, `--transit`, `--promotions`, `--listings`, `--shops`, `--coverage`.

Reject mixed bundle/per-table modes to avoid hidden source precedence. CSV is UTF-8/UTF-8-BOM with headers. Table JSON is an array or `{ "rows": [...] }`. A missing optional argument means unavailable; an explicitly supplied unreadable, malformed, or nonexistent file is an error, not an empty table. An empty table and an unavailable table remain distinct.

When `--coverage` is omitted in per-table file mode, set coverage unavailable with reason `not_provided` and use Section 6.2's explicit-row semantics. A supplied empty coverage file is available but empty, so projection checks still apply. `--relay-plan` and `--recent-actions` are metadata inputs allowed with either primary input mode, not conflicting per-table overrides.

`--recent-actions` JSON is an array of objects: required `action_date` (ISO date, `action_date <= D+1`), `action_type` (`bid_change`, `budget_change`, `price_change`, `target_change`, or `other`), `description`, and `executed` boolean; optional `campaign_id`, `group_id`, `target_id`, `keyword_id`, `search_term`, `review_after` (ISO date). Accept a morning action on D+1 before reviewing D. Default `review_after = action_date + 3 days`; cooldown is active exactly while `D < review_after`. Identity inherits the current account/market/ASIN. Suggestions with `executed=false` do not start a cooldown. Unscoped executed actions apply to the ASIN, not unrelated accounts.

### 3.4 Parsing, deduplication, and currency

`to_optional_float(value)` returns a finite float or `None`. Missing columns, JSON null, blank, and recognized missing tokens remain `None`. Invalid nonmissing values, booleans, NaN, and infinity produce an explicit input error; never convert them to `0.0`. Monetary arithmetic must parse Decimal from the original string/decimal representation, not from an intermediate float; retain that precision through calculation and round only for display. `to_optional_float` is the nullable finite-number helper for nonmonetary values, with the same missing-value rules shared by the decimal parser.

Deduplicate within each source table by `(batch_id, page_no, row_no)` when all fields are present; inventory/ledger use `(batch_id, page_no, ordinal)`. Promotions use exactly `(source_account, market_id, kind, entity_key, batch_id, page_no, product_ordinal)` to remove shop-join multiplication without collapsing different products/events. Identical replay rows collapse once; conflicting values for one identity fail validation. Do not deduplicate distinct same-valued records. Never add ad_daily and ad_details copies of the same fact: details enrich by exact row identity, with conflict rejection. Without complete row IDs in CSV/JSON, use an exact natural key `(source_account, market_id, business_date, ad_type, report_kind, campaign_id, group_id, source_id, target_id, keyword_id, match_type, keyword_text, expression, search_term, placement, asin, msku)` with nulls preserved; missing discriminators or multiple ambiguous matches fail instead of multiplying rows or choosing the first match. Enriched detail expressions are values, not key changes.

For ad spend aliases in fallback exports, use a valid native `cost`; if it is missing, accept `ad_spend` only as a documented same-row, same-currency alias. Preserve a genuine zero `cost`. If both are present and disagree, reject the conflicting input rather than choose by truthiness. Keep `source_report_kind` when normalizing search report families.

For sales, lock `interface_code='072'`, `source_key='salesAnalysis'`, normalized `dimension='asin'`; never add seller_sku/ASIN or alternate source reports together. Legacy exports missing source metadata require explicit documented normalization to the confirmed source; ambiguous inputs fail rather than choose the first dimension alphabetically. In single-account file mode, a missing `source_account` column is tagged deterministically with the required CLI `--source-account` before scoping/deduplication. Any supplied conflicting account value is rejected, not relabeled; explicit account values in bundles/mart rows are never overwritten.

Financial analysis requires one known currency across the target ASIN's monetary rows. Mixed or unknown currency blocks monetary judgments; do not silently relabel or convert. Regional pooled unit demand may span marketplaces/currencies because only units are aggregated. `exchange_rates` is documented as an available internal relation, not permission to introduce currency conversion into this version.

## 4. Exact mart source and scope contract

Only the following 15 researched relations are eligible. No `keyword_rank_daily`, competitor, Top100, external browsing, or other external data. The package must not query `raw` or `core` directly even where mart definitions reference them.

| Relation | Fields/grain that the implementation must respect | Use and filtering |
|---|---|---|
| `mart.reporting_sales_daily` | `source_account, scope_key, published_at, batch_id, page_no, row_no, interface_code, source_key, dimension, business_date, market_id, asin, currency`; the 13 measures in Section 6 | Exact target tuple; 072/salesAnalysis/asin; bounded dates. Separate unit-only query for mapped regional demand. |
| `mart.reporting_ad_daily` | Same publication/row identity; `ad_type, report_kind, business_date, market_id, campaign_id, group_id, source_id, target_id, keyword_id, keyword_text, match_type, expression, search_term, placement, asin, msku, currency, currency_source, daily_budget, bid, impressions, clicks, cost, ad_orders, ad_sales, state, serving_status, targeting_type` | Target product association first, then exact linked object drill-down; report kinds never additive. |
| `mart.reporting_ad_details` | All ad_daily fields plus `bid_adjustment, bid_adjustment_name, source_expression, expression_value, resolved_expression, resolved_expression_value` | Fetch only `report_kind IN ('placement','target','keyword')`; enrich exact row identity (or the explicit fallback natural key), never a second spend source. |
| `mart.reporting_coverage` | `interface_code, interface_name, update_policy, dataset, source_account, scope_key, business_date, market_id, dimension, currency_mode, published_at, batch_id, row_count, projected_at, projected_rows, warnings` | Same account, D-35..D: fetch 072/asin across ALL mapped sibling regional market IDs, plus all reporting interfaces for the target market. No ASIN column; correlate publication/projection to selected batches. |
| `mart.fba_inventory_current` | `source_account, batch_id, page_no, ordinal, published_at, asin, sku, msku, fnsku, warehouse_id, region`; `available, inbound, reserved, fc_transfer, erp_awaiting_out, erp_awaiting_shipment, on_hand, unsellable`; five age buckets | Account/ASIN plus exact mapped region. Exclude `purchase_cost` and `first_leg_cost` from extraction/analysis. |
| `mart.fba_publications` | EXACTLY `dataset, source_account, batch_id, published_at, business_date, row_count, page_count, warehouse_ids` | **No `scope_key`.** Scope by account, dataset and applicable warehouse/batch/date; never copy a domestic-publication query unchanged. |
| `mart.fba_daily_ledger` | `source_account, batch_id, page_no, ordinal, published_at, asin, warehouse_id, country, disposition, report_date, starting_balance, ending_balance` and movement fields; **no region** | SQL filters account, normalized ASIN and D-35..D report_date ONLY, not ERP warehouse IDs. Preserve raw country/warehouse/disposition/balances; engine regional resolution is mandatory (Section 4.1). Never sum balances across dates. |
| `mart.fba_transit` | `source_account, shipment_id, shipment_name, country, region, mode, delivery_codes, transport_name, shipped_date, received_date, transit_days, exclusion_reason, shipment_batch_id, delivery_batch_id, processed_at` | Historical shipment durations only. **No ASIN, quantity, market_id, or ETA columns.** Filter account/region/mode; use valid received dates in D-35..D and `exclusion_reason IS NULL`. |
| `mart.fba_transit_publication` | `source_account, processed_at, shipment_source_at, delivery_source_at, shipment_count, delivery_count, warnings` | Publication metadata, not proof of complete history or SKU arrivals. |
| `mart.domestic_inventory_current` | Native identity uses `ordinal`; location is `warehouse_country`, not `region`; quantities are `available_quantity, inbound_quantity, reserved_quantity, reserved_fc_transfer, erp_inbound_working, erp_inbound_wait_shipped, inventory_quantity, defective_quantity, po_quantity, purchase_quantity` | Same account/ASIN; preserve every quantity separately. Do not alias nonexistent `available`/`region` columns. |
| `mart.domestic_inventory_publications` | `dataset, source_account, scope_key, batch_id, published_at, row_count, page_count, warehouse_ids` | Has `scope_key`; **no `business_date`** in this relation. Account/batch/warehouse publication context. |
| `mart.promotion_calendar_event` | `kind, source_account, scope_base, entity_key, source_id, activity_id, activity_name, market_id, source_status, starts_at, ends_at, observed_at, discount, discount_type, discount_currency, deal_type, mapping_confirmed, batch_id, page_no, product_ordinal, asin, msku` | Exact tuple and relevant interval overlap; only confirmed ASIN mapping supports attribution. Observed records are not a complete promotion history. |
| `mart.shops` | `source_account, market_id, warehouse_id, published_at, row_no, store_name, market_name, country_code, country_name` plus published row identity | Regional mapping and labels; no country-to-region guessing. |
| `mart.listings` | `source_account, market_id, asin, listing_id, sku, msku, fulfillment, published_at, row_no, currency, sale_price, sales_state, title, warehouse_id` plus row identity | Retain all distinct listing/SKU/fulfillment rows for the child ASIN; latest snapshot per listing identity, not first row per ASIN. Display differing prices/states rather than invent one price or historical price log. |
| `mart.exchange_rates` | EXACTLY `currency, rate_month, custom_rate, official_rate, rate, rate_field, source_account` | Source-account monthly currency-to-CNY reference; not needed by default single-currency analysis. |

Explicit projections may omit unused columns. A denied optional relation becomes unavailable with `reason='permission_denied'` through Section 3.2 prechecks/recovery; denial of core sales/coverage prevents a fetched core result. Do not substitute `listings_enriched` or another unlisted relation to evade denial. An undefined referenced column is a contract defect, not permission to fabricate an empty successful result.

### 4.1 Regional mapping and bounded exceptions to single-market scope

Reproduce the researched C# mapping semantics, not its optional empty-account broadening:

1. Require one source account. Select distinct `(source_account, warehouse_id, upper(trim(region)))` from FBA inventory for relevant shop warehouse IDs. This small mapping projection may need other ASIN rows to establish the warehouse's region; do not fetch their business quantities.
2. Join shops to that projection on **both** `source_account` and `warehouse_id`.
3. For each account/market, assign a region only when the distinct region count is exactly one. Zero or multiple regions means unresolved; no UK/EU country-list fallback.
4. Display shop labels from the latest row ordered by `published_at DESC NULLS LAST, row_no DESC`.
5. The physical supply pool is `(source_account, resolved_region, asin)`. Count its stock once. Sum demand for the same ASIN across only that account's actually mapped markets in this pool. UK and EU cannot subsidize each other.
6. Regional sales queries fetch units/identity/coverage only. Campaign context and shipment statistics are the other documented scope extensions: linked campaign context may be shared; transit is regional historical reference. None becomes an ASIN-specific monetary total.

Domestic stock at a China warehouse is not automatically earmarked for either EU or UK. Display account/ASIN domestic quantities with their actual warehouse. Count them as a regional relay only when an explicit, unambiguous mapping exists in supplied data; otherwise show allocation as unknown, never duplicate the whole domestic balance into every region. `po_quantity` and `purchase_quantity` do not establish distinct PO identities, states, or arrival schedules and must not be blindly added together.

#### Ledger regional resolution: ERP IDs and fulfillment-center IDs are not interchangeable (C-01)

Fetch ledger rows with `source_account = :account`, `upper(btrim(asin)) = :asin` and `report_date BETWEEN D-35 AND D`; do NOT put ERP warehouse membership in the ledger SQL predicate. Preserve raw `warehouse_id`, `country`, `disposition` and balances in the bundle. `api_177` warehouse IDs may be FC codes or null, unlike the researched `api_107` ERP mapping.

In `engine.py`, after account/ASIN/date scoping, resolve SELLABLE rows deterministically. Compare non-null ledger warehouse IDs to the account's FBA ERP warehouse set. An intersecting ID uses its exact ERP region; include it only in that region's pool and never override its region using country. Rows with null IDs or a disjoint FC-code namespace may use country only when EVERY observed ledger country for that account/ASIN maps to exactly one resolved region through that account's actual `shops.country_code` rows. No hardcoded UK/EU country lists. Missing/unmapped countries (including PL/CZ without a supporting shop mapping), conflicting region mappings or unresolved mixed namespaces make the affected pooled ledger status `unknown`. Preserve unresolved rows/counts; do not silently drop them into an empty pool or combine UK and EU to obtain a balance. A genuine known out-of-region row is excluded explicitly; a zero-row result is never itself proof of a zero SELLABLE balance.

The region map controls stock identity; the country fallback applies only to ledger rows, not a new country-based FBA pool. Active-velocity calculation requires the resolved daily pool and all sibling-market sales coverage.

### 4.2 Snapshot time versus business date

The D-35..D bound applies to dated business observations, coverage, and received transit history. Current-only stock/listing/shop/publication relations are scoped snapshots, labeled with their actual `published_at`; they must not be falsely represented as D's historical state. Promotions overlap the bounded analysis interval; publication timestamps are collection/projection metadata, not substitute business dates. When a historical D cannot be paired with an appropriate inventory observation, historical inventory conclusions remain unavailable. A missing ETA cannot be obtained from historical `transit_days` by inventing an ASIN shipment.

## 5. Bundle, facts, judgment, and rendering interfaces

These are versioned producer/consumer contracts. One implementation owner must own the complete path; renderer and model prompts cannot independently rename keys or reinterpret windows.

### 5.1 `mart_bundle.json`

Required keys:

- `schema_version`: string `2.0.0`.
- `meta`: `{source_account, market_id, asin, as_of, window_start, window_end, business_timezone, fetched_at, adapter}`; dates ISO, timezone `Asia/Shanghai`; no credentials/host/config paths.
- `tables`: arrays named `sales`, `ad_daily`, `ad_details`, `inventory`, `domestic`, `ledger`, `transit`, `promotions`, `listings`, `shops`, `coverage`, `regional_sales`, `fba_publications`, `domestic_publications`, `transit_publication`; `exchange_rates` optional and unused by default.
- `table_status`: per-table `{state, reason}` with state `available|unavailable`; an available empty array is not unavailable.

Rows preserve the named source columns and NULL values. Native decimal strings may be used for exact cross-adapter transport; all adapters must normalize identically. `regional_sales` is unit-only and explicitly separate from target financial facts. File mode must normalize to the same in-memory shape; `--sales` may contain same-ASIN regional rows, split before target financial aggregation.

Optional user-supplied `relay_plan` metadata (bundle key or `--relay-plan` JSON array) describes internal supply plans absent from the researched mart tables. Each entry requires `plan_id`, `source_account`, `asin`, `region`, `quantity`, `available_date`, `source_bucket` (`fba_inbound|fc_transfer|domestic_available|domestic_po|domestic_purchase`), and `confirmed` boolean; `warehouse_id` is required for domestic stock. The domestic buckets refer respectively to `available_quantity`, `po_quantity`, and `purchase_quantity`. Allocate existing stock only; `fetch_mart.py` must not invent a plan, physical lot ID, disjointness confirmation or arrival date.

#### Physical provenance amendment — resolves Sol's T2 stop

The following optional fields are accepted identically in bundle metadata and `--relay-plan` input:

| Field | Type/default | Meaning |
|---|---|---|
| `lot_id` | Optional non-empty string | Physical shipment/purchase-lot identity, not a plan-row ID. Trim whitespace, preserve case, and compare within `(source_account, asin)` across ALL regions, warehouses and buckets. A present blank/non-string value is invalid. Do not generate it from `plan_id`, row number, bucket, date or quantity. |
| `disjoint_confirmed` | Optional boolean, default `false` | The supplied internal plan explicitly confirms this physical lot is independent of the other identified lots with which it is combined across overlapping buckets. A distinct ID alone does not establish independence; `true` without `lot_id` does not qualify for cross-bucket addition. |
| `split_delivery` | Optional boolean, default `false` | Explicitly identifies a quantity slice of one physical lot delivered separately within the SAME source bucket. This is the only permitted repeated-lot exception below; it does not assert cross-bucket independence. |

These booleans accept only JSON booleans, not strings or numeric truthiness. `confirmed=true` continues to mean the entry's quantity/date is confirmed; it does NOT imply `disjoint_confirmed=true`. Legacy entries without these fields remain valid as individually confirmed allocations, but cannot prove cross-bucket independence. Source balances and the selected business region remain authoritative; these fields cannot authorize another account, relabel stock, invent quantities or bypass a bucket cap.

Validation and grouping occur before selecting the target region's coverage schedule:

1. `plan_id` must be a non-empty unique string for every plan entry. Reject duplicate plan IDs, even with identical payloads; do not silently replay or merge allocations. Quantities must be positive finite values. An unavailable source-bucket balance cannot establish confirmed coverage.
2. Define a source-bucket balance key as `(source_account, asin, source_bucket, stock-location)`: an explicit warehouse ID uses that exact warehouse; a warehouse-less FBA allocation uses the resolved physical regional pool. A regional aggregate is not an additional balance on top of its warehouses. Validate the union of allocations against its existing source quantity once, including allocations of domestic stock to different destination regions. Reject confirmed allocations exceeding any source-bucket balance; split rows and unverified cross-bucket alternatives still consume their own bucket's cap. Never duplicate a source balance for each destination region or each plan row.
3. A `lot_id` appearing in multiple confirmed entries is a duplicate physical-stock error, regardless of `disjoint_confirmed`, source bucket or claimed destination. The ONLY exception is an explicit split delivery: every entry for that lot has `split_delivery=true`, every entry has the same source bucket, source-bucket balance key and destination region, and each has a different `plan_id` and `available_date`. Each quantity is a non-overlapping slice, not a repeated full-lot quantity; the summed slices plus every other allocation against that bucket stay <= its known balance. Consolidate same-date slices into one input entry. A split marker without a lot ID is invalid. Unconfirmed suggestions do not add coverage or trigger the confirmed-lot duplicate rule.
4. Treat an accepted split as ONE physical-lot allocation with a dated sequence of slices. Its whole quantity is the slice sum; add each slice only on its own date. For cross-bucket checks this allocation has `disjoint_confirmed=true` only when ALL its slices carry `true`. A reused lot across different buckets is rejected, never netted, moved or counted twice as a split.
5. The potentially overlapping bucket groups in this version are exactly `{fba_inbound, fc_transfer}` and `{domestic_po, domestic_purchase}`. Apply cross-bucket checks to confirmed allocations for the same account/ASIN, even when warehouse or destination labels differ; differing labels do not establish physical independence. Two allocations in opposite buckets of one group are additive only when BOTH have non-empty, DISTINCT `lot_id` values and BOTH have `disjoint_confirmed=true`. Missing IDs, a missing/false flag on either side, or distinct `plan_id` values alone do not satisfy that rule. Duplicate lot IDs have already failed rule 3. Within one bucket, separate confirmed allocation slices may be combined subject to the source-bucket cap and duplicate/split rules; across the two different groups or `domestic_available`, no extra overlap edge is inferred beyond repeated lot identity. This enumerated rule is not permission to add an unlisted source bucket.
6. An unverified cross-bucket pair is valid input, not a validation error. Retain both source rows and set internal `overlap_status='cross_bucket_overlap_unverified'`, including the affected plan IDs/buckets. It must not be summed as confirmed additive supply. A short local report label may say `跨库存状态重叠未核实`; do not turn it into a top-level disclaimer. Omitted provenance fields never silently gain a verified status.

Only confirmed, scoped, dated, capacity-valid allocations may enter the Section 7.3 coverage calculation, which selects compatible allocations rather than adding every bucket. Without a plan, keep fixed lead-time ranges as labeled planning scenarios and unknown inbound/FC-transfer arrival dates unknown. `relay_plan` remains optional; the new fields are user-supplied physical-allocation assertions, not new mart columns or automatic verification of the underlying shipment.

### 5.2 `facts.json`

Required top-level objects: `schema_version`, `meta`, `coverage`, `periods`, `sales_profit`, `inventory`, `advertising`, `action_gates`, `report_tables`.

- `coverage` retains requested dates, projected dates, missing dates, confirmed-zero dates, row-bearing dates, and per-field missingness; `core_judgment_allowed` is deterministic.
- `periods` uses the exact keys in Section 6, each with `start_date`, `end_date`, `requested_days`, `covered_days`, `totals`, `daily_avg`, `ratios`, `state` (`complete|partial|unavailable`). Same-weekday average also records its actual dates/sample count.
- Unknown numeric values are JSON null. Unknown is never represented by 0, NaN, infinity, or a string such as `normal`.
- `sales_profit` includes order decomposition, both reconciled money bridges, listing/promotion context, and directional/actual-profit status separately.
- `inventory` includes `pool`, `snapshot_at`, per-warehouse rows, age buckets, active velocity, consumption triggers, relay quantities/timing, `stockout_brake`, and stage suppression.
- `advertising` includes the full linked-campaign inventory, per-campaign drivers, targets, search terms, cross-campaign groups, budget candidates, placement rows, sample qualification, and cooldown objects.
- `action_gates` includes booleans `core_judgment_allowed`, `budget_expansion_allowed`, `restock_prompts_allowed`, `stockout_brake_active` and object-specific restrictions; unknown inventory must not grant an affirmative safe-expansion verdict.
- `report_tables` is an ordered array of `{key,title,columns,rows}`; column entries `{key,label,unit}` and cells hold computed values or null. The renderer uses this single ordered source for both formats.

### 5.3 `judgment.json` and hard validation

Required keys: `schema_version`, `scope` (exact identity + D), `status`, `core_conclusion`, `actions`, `factor_comments`. Optional `data_note` is allowed only for a genuine D-data gap/lag.

An action has `kind`, `target` (typed object identity), `reason_code`, `comment`, and `review_after` (date or explicit observable condition). Allowed kinds: `observe`, `inspect`, `reduce_bid`, `reduce_budget`, `pause_target`, `negative_target`, `expand_budget`, `price_review`, `promotion_review`, `restock_review`. These describe recommendations only, never execution. `factor_comments` keys must refer to existing fact/table rows; arbitrary HTML is not accepted.

Use engine-owned business templates for status/action wording and numeric insertions, with the model supplying bounded explanation. Validate scope, schema, target existence, claimed values, action kind, and all gates BEFORE writing either rendered file. Unsupported or contradictory recommendations fail with a useful validation error, not silent removal or partial output. Free-text fields must not smuggle an expansion recommendation into `inspect`/`observe`; deterministic top/action sentences and rejection of conflicting model prose are part of the gate.

If `action_gates.budget_expansion_allowed == false`, reject EVERY `expand_budget` action and free-text budget-expansion recommendation anywhere in judgment, including summaries and comments. This applies when the brake is false but stock/ETA/coverage is unknown. Use the engine's deterministic gate in Section 7.3; neither renderer nor model may recompute a weaker substitute. If `core_judgment_allowed == false` under Section 6.2's source-mode rules, reject core business verdicts and performance-based changes. In `clearance`, reject replenishment/stockout-control recommendations while retaining sell-through facts and the high-stock zero-sale logic.

## 6. Windows, coverage, and sales/profit arithmetic

### 6.1 Date windows

| Key | Inclusive dates | Role |
|---|---|---|
| `d` | D | Evaluation day |
| `prev_day` | D-1 | Previous-day comparison |
| `prev_7d` | D-7..D-1 | Clean seven-day baseline, excluding D |
| `prev_14d` | D-14..D-1 | Clean 14-day baseline and breakeven ACOAS basis |
| `same_weekday` | D-7 | Last week's same weekday |
| `same_weekday_4w` | D-7, D-14, D-21, D-28 | Additional weekday average when available; label sample count |
| `recent_7d` | D-6..D | Current seven-day period for the weekly bridge |
| `prior_7d` | D-13..D-7 | Disjoint preceding seven-day period for the weekly bridge |
| `ad_14d` | D-13..D | Display/rank target and search-term 14-day spend |
| `ad_baseline_14d` | D-14..D-1 | Initial own-ASIN CVR baseline |
| `ad_baseline_30d` | D-30..D-1 | Own-ASIN CVR extension when 14-day sample is insufficient |

“近7日 vs 前7日” means `recent_7d` totals versus `prior_7d` totals; it is not an overlapping comparison with `prev_7d`. Every table/bridge labels its dates. Do not shift ad windows silently to another ASIN's or marketplace's latest data date.

### 6.2 Coverage versus zero

When `table_status.coverage.state == 'available'`, use `reporting_coverage` for exact account, market, business date, `interface_code='072'`, normalized `dimension='asin'`, selected current publication/batch, and successful projection. A published row alone without `projected_at` is not projected coverage. Inconsistent projection counts or relevant warnings must not be accepted as complete. Apply this separately to every mapped sibling market before summing regional units; fetch covers all such markets, not only the target. An available empty coverage array does not activate file fallback.

- Covered/projected date with no row for the target ASIN: confirmed zero sales units/orders for that date. Do not extend that absence rule to inventory, promotions, or ad report kinds. Do not invent nullable financial measures from missing fields on an existing row.
- In coverage-available mode, an unprojected date is missing, never zero; if D is unprojected, show one short top note and halt core judgment while retaining independent detail. In file fallback with omitted coverage, the explicit-row rule below determines D eligibility.
- Missing D-1 or D-7: render missing values, never crash or replace them with another date.
- Missing days/fields make dependent aggregates partial or unavailable. A partial observed sum/average may be shown with its actual coverage, but cannot masquerade as a full-window baseline or authorize a definitive action.
- Complete daily averages use all calendar days including confirmed zero-sale days; never divide only by days with ASIN rows.

File-mode exception is explicit and limited: when coverage is unavailable because optional `--coverage` was omitted (`reason='not_provided'`), dates carrying valid scoped 072/asin sales rows count as covered row-bearing dates. No-row dates stay missing/unknown, NEVER confirmed zero; D without a valid row halts core judgment. Rows still must have the fields required for each computed measure. Apply this same row-bearing rule per sibling market when deriving regional demand from file inputs. This fallback does not override an available coverage table, an explicitly failed coverage input, or a live fetch's denied core coverage relation.

### 6.3 Metrics and decomposition

Expose all 13 raw measures in the multi-period detail: `units, orders, sales, actual_sales, net_profit, impressions, clicks, ad_spend, ad_orders, ad_sales, refunds, refund_amount, returns`.

Derived ratios use sums of numerators divided by sums of denominators: units/order, net margin (`net_profit/sales`), ACOAS (`ad_spend/sales`), ACOS (`ad_spend/ad_sales`), pre-discount sales/unit, realized price (`actual_sales/units`), realization ratio (`actual_sales/sales`), refund rate (`refunds/orders`), ad-order share, CTR, CPC, and ad CVR. Zero/nonpositive or missing denominators yield null where a business ratio is undefined.

Show orders versus units/order and ad versus non-ad order difference (`orders-ad_orders`). A negative difference remains visible as an attribution/period mismatch, not clamped to zero or interpreted as negative natural traffic. Explain stock availability, actual listed price snapshots, realized discounts, and applicable observed promotions. Never invent Sessions, Page Views, whole-site CVR, Buy Box, historical price changes, procurement costs, or first-leg cost breakdowns.

### 6.4 Money bridge: complete arithmetic without invented fee categories

Provide BOTH `D vs prev_7d daily average` and `recent_7d totals vs prior_7d totals`, same currency, with no intermediate display rounding. Let U=units, R=actual_sales, N=net_profit, A=ad_spend, F=refund_amount; subscripts 0/1 mean baseline/current on the same daily-average or total basis.

Audited exact display bridge (Chinese labels are fixed):

- `销量变动（按基期实收单价）`: `(U1-U0) * (R0/U0)` — realized-revenue movement, not observed marginal profit.
- `实收均价与折扣变动`: `U1 * (R1/U1 - R0/U0)`, with the zero-unit case below.
- `广告花费变动`: `-(A1-A0)`.
- `退款金额变动`: `-(F1-F0)`.
- `其他费用与结算残差`: `(N1-N0) - volume - price_discount - ad_spend - refunds`.

The five lines reconcile exactly to the actual net-profit change. Net profit already includes advertising and refunds; do not subtract them again from the reported net profit. The residual is a balancing amount, not a separately observed fee, procurement charge, or head-haul estimate. Refunds/realized receipts can reflect different accounting timing; show the arithmetic movement without claiming a proven independent causal deduction. Do not split discounts further without observed data.

When `U0 > 0, U1 == 0, R1 == 0`, retain `Volume = -R0`, set price/discount contribution to 0 with the local note `当日0件无成交单价变动`, and calculate the residual normally; no current unit price is fabricated. If `U0 == 0` or `U1 == 0, R1 != 0`, leave volume/price components null but retain observable `Δactual_sales`, ad-spend/refund effects, and `net_residual = ΔN - Δactual_sales - ad_effect - refund_effect` where inputs exist. Do not claim a complete five-factor reconciliation when its split is undefined. Missing required inputs leave only dependent factors null. Always show a calculable residual, never hide it behind a 20% threshold.

Compute with Decimal and serialize unrounded amounts as exact decimal strings in `facts.json`, not float-rounded JSON numbers. For complete bridges, round the first four displayed factors and `ΔN` to 0.01 using one documented rounding rule; set the displayed residual to rounded `ΔN` minus those four rounded factors. Retain the raw residual and a separate internal `rounding_adjustment` (display residual minus independently rounded raw residual). This assigns only the penny difference to the displayed residual, makes displayed totals equal exactly, and preserves both the raw residual and full precision for audit. Apply the same rule to both formats and both windows.

The researched C# bridge is a separate net-profit-per-unit identity, not this requested five-line bridge. It may be a cross-check, but must not be copied under incompatible field labels or added as extra contribution. Carbon accepted the realized-sales bridge with the zero-unit and rounding corrections incorporated here.

## 7. Seasonal decisions and two-sided inventory

Stage labels: `off_season` = 平季守盘 (default, approximately 1–2 units/day); `pre_peak` = 旺季预热; `peak` = 旺季冲量; `clearance` = 季末收尾.

### 7.1 Low-volume handling and immediate zero-sale alert

Audited technical default: a two-sided 95% Poisson prediction band from the complete clean `prev_7d` units/day; record lambda and interval internally. Use it for off-season small-sample noise screening. Ordinary 1–2-unit swings must not automatically trigger daily intervention. Missing baseline means unknown, not zero lambda.

Override the noise screen when:

- `stage=peak` and a covered D with `D.units == 0 OR D.orders == 0`: immediate action alert on D, not a wait-for-more-days verdict. Coverage is evaluated by Section 6.2, including explicit-row file fallback.
- High/ample available stock with consecutive/unexpected zero sales: positive stock plus a pressure condition (DOS >60, known aged stock, season-end shortfall, or `active_days >= 1 AND active_velocity == 0`) and either at least two consecutive covered zero-sale days ending at D or `D.units == 0` below the Poisson lower bound. Independently, the zero-active-velocity predicate satisfies the >60-day consumption trigger below; it does not wait for a second zero day.
- FBA DOS >60 days or aged stock is present: the result cannot be “healthy, leave it idle” merely because sales are a small sample.

These alerts suggest immediate inspection/consumption action; they do not justify cutting a keyword solely on D's zero orders.

### 7.2 Active selling velocity and consumption

Compute physical-stock DOS from same-account regional shared-stock demand. In the clean seven-day window, exclude days with confirmed pooled SELLABLE ending balance <=0 from the active-velocity denominator and associated units numerator. Do not remove covered zero-sale days when SELLABLE is positive. Unknown ledger/coverage days cannot be treated as in-stock or stockout. Show active days and the separate calendar sales average. A daily ending balance is not a reconstruction of every intraday stockout hour.

Consumption triggers are independent OR conditions:

- FBA `available / active_velocity > 60` days, strictly greater than 60, OR explicitly `available > 0 AND active_days >= 1 AND active_velocity == 0`. The latter means conceptual infinite DOS >60 and must set the same consumption flag even though numeric DOS remains JSON null.
- `age_91_180 + age_over_180 > 0`, displayed as the user-selected `库龄 ≥ 90 天` risk label. The actual source buckets start at 91; do not split day 90 out of `age_61_90` or claim that precision.
- Available stock exceeds expected consumption before `--days-to-season-end` (including zero days remaining).
- Ample stock sitting at zero sales as above.

Any trigger produces **`库存偏多·促消耗`**. Missing one age bucket must not become zero; a known positive bucket can establish aged-stock presence even if the exact combined total is unknown. Zero active velocity with positive stock produces idle-stock pressure and unknown/infinite-in-concept DOS, not a JSON infinity or a green light.

### 7.3 Replenishment relay and stockout brake

Use exactly full lead time **64–70 days = 15–20 production + 2 packing + 45 transport + 2–3 listing**. Domestic direct shipment is **49–50 days = 2 + 45 + 2–3**. Present both ranges; never restore v1's 65–72/50–52 or healthy-above-70 green rule.

In off_season/pre_peak/peak, inspect availability through time: FBA available first, then inbound and FC transfer, then eligible domestic available, and separately PO/purchase quantities. Preserve warehouse, region, quantity, availability timing, and uncertainty. `fc_transfer`/reserved/inbound may overlap or have unknown eligibility; never sum totals blindly. Do not count unreceived PO/purchase quantities as immediately shippable stock or double-count their possible overlap.

For domestic physically available stock, show the 49–50-day relay; new production uses 64–70 days. Valid transit history supplements the fixed transport assumption by account/region/mode with sample count, dates, median and range, but does not establish an individual shipment ETA or replace confirmed default lead times automatically.

Activate the stockout brake when a confirmed projected gap precedes a supported replenishment availability date. Where ETA/allocation is unknown, show that particular relay gap as unknown and withhold a claim of safe budget expansion. Raw aggregate stock sufficiency is not proof of continuity. An overstock trigger and a relay risk may coexist; prioritize a permitted local consumption adjustment without approving budget expansion under an active brake.

In `clearance`, set `restock_prompts_allowed=false` and `stockout_brake_active=false`; suppress restock and slow-sales-to-avoid-stockout prompts. Keep full inventory/lead-time facts and focus on clearing FBA stock. Do not carry the normal-stage brake into clearance through a hidden renderer rule.

#### Deterministic budget-expansion eligibility (C-02)

`engine.py` must set `action_gates.budget_expansion_allowed` from one rule, not model prose. It is false if ANY of these hold: `core_judgment_allowed == false`; `stockout_brake_active == true`; inventory, resolved pool or active velocity is unavailable/unresolved; or FBA available is missing or <=0. A known zero velocity requires `active_days >= 1` and is not the same as unavailable velocity.

Outside `clearance`, it is also false unless continuous CONFIRMED stock coverage reaches the applicable horizon: 49 days when regionally allocated, confirmed domestic `available_quantity > 0`, otherwise 64 days. Start with FBA available and add only scoped, confirmed, dated allocations that pass Section 5.1's capacity, lot-identity and overlap rules. Do not separately add raw inbound/FC-transfer/domestic bucket totals: the plan allocates those balances rather than adding a second copy. Exclude unknown-ETA inbound/FC transfer, unallocated domestic supply and duplicate physical stock; a later shipment cannot erase an earlier gap. Show the full 49–50/64–70 ranges even though the gate uses 49/64.

For an unverified cross-bucket pair, do NOT add both, take their sum and later subtract an arbitrary overlap, or combine a different pair at each date. Define a compatible coverage scenario as FBA available plus a subset of eligible physical allocations in which EVERY included pair from opposite buckets of the SAME overlapping group passes Section 5.1's distinct-`lot_id` AND `disjoint_confirmed=true` test. An accepted split lot is one allocation with its whole dated slice schedule; its slices are not alternative lots. Independent allocations outside that pair may still be included. The empty subset (FBA available alone) and each single allocation are valid scenarios. Retain all input rows for display regardless of whether a scenario uses them.

The horizon test passes iff at least ONE compatible scenario has continuous stock through the horizon; all other existing gate prerequisites must also pass. Evaluate each scenario on its own complete timeline from the current stock observation (day 0), adding slices only when available and stopping coverage at the first gap. NEVER use a pointwise maximum of incompatible schedules. For a deterministic reported witness, choose the scenario with the longest continuous coverage; ties choose the fewest included plan entries, then lexicographically smallest sorted `plan_id` list. Equivalent implementations may prune dominated scenarios but must return this same outcome. With a known zero velocity and positive starting stock, coverage has no depletion; keep numeric infinite duration null and use an explicit horizon-reached boolean instead. The basic data/pool/positive-stock gates still apply.

Emit `facts.inventory.relay_provenance` with `overlap_status` (`verified_or_single_bucket` or `cross_bucket_overlap_unverified`), `unverified_pairs` (pairs of physical-allocation plan-ID lists and their buckets), `selected_plan_ids`, and `horizon_reached`. Empty/irrelevant plans do not establish inventory availability; this object records allocation compatibility only. An unresolved companion entry is NOT an unconditional veto when a compatible single-lot scenario already reaches the horizon, but it stays flagged and cannot add coverage. If no compatible scenario reaches 49/64 days, set `budget_expansion_allowed=false` even when an unsafe sum would pass and `stockout_brake_active=false`. Duplicate-lot or bucket-cap validation errors fail analysis before report generation; they are not silently downgraded to an overlap warning.

`clearance` skips ONLY the replenishment-horizon test and disables the stockout brake/restock prompts; it does not waive core-data, resolved-pool, known-velocity or positive-stock checks. Set the gate true only when all applicable prerequisites pass. This is eligibility, not a recommendation: profitability, effective ACOAS ceiling, object sample and cooldown checks still govern a particular expansion action. A false gate rejects both typed expansion and any expansion prose before either report file is written.

## 8. Advertising and profit decision contract

### 8.1 ACOAS dual check

Display the operational **10%–20%** band and the single-ASIN clean 14-day breakeven line:

`breakeven_acoas = (sum(net_profit) + sum(ad_spend)) / sum(sales)`.

The 10–20% band alone cannot label a thin-margin ASIN healthy; <10% is not automatic permission to expand, and >20% is not proof of loss by itself. Compare actual net profit and the computed breakeven line. Pre-peak or consumption goals may justify relaxing the operational band toward the breakeven line, never bypassing stockout/cooldown/data gates. Null/zero-sales denominators give no invented breakeven percentage.

Emit `facts.advertising.operational_acoas_band = [0.10, 0.20]`, `breakeven_acoas` and deterministic `effective_acoas_ceiling`. With a valid breakeven B: if B <=0.20, use B; if B >0.20 and (`stage == 'pre_peak'` OR `inventory.consumption_triggered == true`), use B; otherwise use 0.20. Missing/undefined B yields a null ceiling, not a fabricated permission to spend. This preserves the 10–20% operational band while permitting the audited relaxation up to breakeven and respecting a lower actual breakeven line. The ceiling cannot override a false expansion gate or cooldown.

### 8.2 Association, normalization, and four-level completeness

Establish dated link tuples inside D-35..D from exact account/market rows with explicit target ASIN, using product rows as the primary association. Never open the entire marketplace when no link exists. Match campaign and placement context by `(ad_type, campaign_id)` even with null group_id. Match keyword/target/search_keyword/search_target (and normalized fallback search_term) by `(ad_type, campaign_id, group_id)` when BOTH link and row have non-null group IDs; use campaign-only matching only when at least one group ID is null. A non-null mismatching group ID must not fall through. Exclude EVERY row with a non-null ASIN different from the target. Preserve group/target/keyword/match identity and flag null-group/shared context rather than invent ASIN allocation. Query ad_details only for placement/target/keyword and enrich by the exact row/natural key in Section 3.4.

Normalize `search_keyword` and `search_target` to an analytical search-term family while retaining source kind and parent target identity. Accept fallback `search_term` exports under the same normalized family. No keyword/target/search-term report summation into campaign totals; no ad_daily + ad_details duplication. Shared-campaign/placement totals are labeled campaign context, never allocated to this ASIN as exact spend or profit without an attribution key.

Always produce all four levels, including in normal/double-up cases:

1. **Every linked campaign**: D and comparison values for impressions, clicks, spend, ad orders/sales, CTR, CPC, CVR, ACOS, budget/utilization; identify its own impression/CTR/CPC/CVR driver. If no comparable data exists, the driver is unknown, not fabricated.
2. **All in-scope targets and buyer search terms**, with 14-day spend descending (stable ties by full object identity), zero-order/high-ACOS flags, clicks/orders/sales/CVR/ACOS, sample qualification, and exact dates. No top-6/top-25 clipping.
3. **Cross-campaign same-term performance and budget-constrained good targets/campaigns**: preserve good and poor peers, match types, amounts and spend shares. Multiple campaign appearances alone do not prove self-competition; low impressions alone do not prove budget constraint. Audited candidate screen: `daily_budget > 0`, D cost/budget >0.80, complete `prev_7d` sum(cost)/sum(daily_budget) >0.70, qualified sample, and CVR not deteriorating against the own-ASIN baseline. Label `预算受限候选`, never confirmed budget exhaustion. Good-target status needs an explicit CVR/profitability comparison; ASIN ACOAS breakeven is not a target ACOS threshold. All expansion candidates remain subject to the deterministic expansion gate and object cooldown.
4. **Placement**: 搜索结果顶部 / 商品页面 / 其余位置 plus unknown source placements retained; impressions, CTR, CPC, CVR, spend, orders, ACOS, raw `bid_adjustment` and `bid_adjustment_name`, and date. Do not guess whether the adjustment uses percentage points or a multiplier.

A supplied dataset must not be silently truncated. A row/page cap reached is a completeness failure for that module, not “all campaigns checked.” Empty and unavailable sections have different concise business states.

### 8.3 Own-ASIN adaptive threshold and action cooldown

Use `mart.reporting_sales_daily` 072/asin `clicks` and `ad_orders` as the primary own-ASIN CVR source. Fall back to the exact ASIN's `reporting_ad_daily` product rows ONLY when sales ad columns are absent; never replace known zero/null values with better-looking product statistics or combine the two sources. Preserve the chosen source. Qualify a complete baseline window only when `0 < p < 1` (`ad_orders >= 1 AND ad_orders < clicks`) AND `(clicks >= 30 OR (ad_orders >= 3 AND clicks >= 15))`. Start with D-14..D-1; whenever it fails qualification, including p=0, p=1, micro-sample or incomplete data, try D-30..D-1 using the same source precedence. If neither qualifies, no finite kill/review click line is generated; rank by 14-day spend descending.

For a qualified baseline, the adaptive zero-order click line is `max(10, ceil(log(0.05)/log(1-p)))`, with no upper cap. The 95% level and floor 10 are audited technical defaults. No 25-click fallback, no 80-click cap, and no one-click line for p=1. This is a manual-review candidate threshold, never an automatic kill verdict.

With insufficient sample, rank zero-order/high-ACOS objects strictly by 14-day spend descending; no fabricated pause/negative-target verdict. Even with sufficient sample, D zero orders alone never authorizes keyword cutting. Check multi-day behavior, recent 1–3-day attribution sensitivity, cross-campaign results and cooldown before proposing an object-level change. One good peer blocks a blanket same-term kill across all campaigns.

Detect heuristic >=20% CPC/spend step-downs only with supporting observations. Testing D uses the complete D-7..D-1 baseline; testing D-1 uses D-8..D-2. CPC drop requires `tested_day_clicks >= 2` AND `preceding_7d_clicks >= 10`. Spend-only drop without qualifying CPC decline is eligible only at campaign level, or at a target with `preceding_7d_clicks >= 21`, or with observed paused state / `daily_budget` below baseline daily spend. A low-volume target's ordinary 0–1-click day alone cannot start a cooldown. Store object/date and label an inferred change as suspected observation, not an executed bid/budget change.

An executed action with `action_date <= D+1` starts the explicit cooldown; a qualifying heuristic uses its tested change date. Default `review_after = change_date + 3 days`; it remains active exactly while `D < review_after` and expires on equality. Respect a supplied valid review date; `executed=false` suggestions do not count. No repeated/opposite keyword/budget intervention during that object's cooldown; urgent inventory/peak-zero alerts remain visible.

## 9. Business report presentation contract

Both Markdown and HTML derive from one validated report model and contain identical conclusions, numeric values, tables, row inventories, missingness, dates, and action restrictions. HTML is a self-contained, no-script, no-network document using the package asset template. Escape source/model text and Markdown table delimiters. A one-pager means one coherent scrolling document, not a single printed sheet achieved by deleting detail or shrinking text.

Update `assets/deliverable-one-pager.html` for v2: top 3–4 lines including today's action, followed by the four exhaustive detail modules with horizontally scrollable tables at narrow widths. Remove the v1 static `{{CAVEATS_HTML}}` caveats/disclaimer block and bottom-only action assumption. `render_one_pager.py` must consume this updated asset directly; no unused template alongside unrelated inline HTML.

### Top: 3–4 plain Chinese lines

1. `状态：<stage and current business state>`.
2. One plain-language core conclusion.
3. `今日操作：<allowed action>` or exactly `今日正常，不用动` when supported.
4. Optional short note only when D data is genuinely incomplete/lagging.

When D is unavailable under Section 6.2 (unprojected with supplied coverage, or no D row in coverage-omitted file mode), say sales have not arrived and today's core judgment waits. Do not fill the top with generic limitations. Peak zero-sales and `库存偏多·促消耗` remain visible; every expansion sentence is subject to `budget_expansion_allowed`, even when `stockout_brake_active` is false.

### Bottom: exhaustive minimum-factor detail

- Full metric table: `D / D-1 / 前7日均 / 前14日均 / 上周同星期`, all 13 raw metrics plus Section 6 ratios. Four-week weekday average is an additional contextual comparison, never a replacement for D-7.
- Sales/profit: orders versus units/order, ad/non-ad orders, stockout, listed/realized price and discount/promotion context; both five-line money bridges with amounts, currencies, dates and residual.
- Inventory: every relevant FBA/domestic warehouse row, available/inbound/FC transfer, domestic `available_quantity`/`po_quantity`/`purchase_quantity`, age buckets, >60-day and aged-stock triggers, regional demand, active-selling velocity, season-end consumption, 64–70/49–50-day relay and actual transit-reference sample.
- Advertising: all linked campaigns, their impression/CTR/CPC/CVR drivers, complete spend-ranked targets/search terms, cross-campaign same-term performance, qualified budget candidates, and all placement/adjustment details.

No summary-only Markdown, “details in HTML,” or “details in JSON” substitution. A zero-row module retains its heading and a concise business explanation rather than a fake numeric row.

### Forbidden rendered content

Rendered business Markdown/HTML must contain no `支撑证据`, `证据编号`, `evidence_id`, `事实/假设分类`, `完成度回执`, equivalent methodology/receipt sections, or static system disclaimers such as `无 Sessions...`. Do not render internal reason codes, audit labels, or source IDs as evidence badges. Business identifiers (campaign IDs, ASIN, dates) remain available for action targeting.

Internal machine keys and technical references may retain validation metadata. Report gaps are expressed locally and concretely, e.g. a missing transit arrival date next to that relay row, rather than a repeated disclaimer block. Missing numeric cells use `N/A (缺失)` consistently with the factory business template.

## 10. Factory architecture one-pager and packaging gates

`SKILL-ONE-PAGER.html` describes the package architecture; it is not the generated ASIN business report. Generate it with the original factory `render_skill_one_pager.py --spec <JSON-path> --out <path>` interface, not invented flags such as `--skill-dir`.

The packaged architecture spec must use the actual factory schema:

- Strings: `name`, `title`, `version`, `series`, `tier`, `tagline`.
- String arrays: `triggers`, `not_for`, `deliverables`, `quality_gates`, `examples` (2–3 actionable prompts).
- `workflow`: array of `{step: string|integer, actor: string, title: string, desc: string}`.
- `inputs`: `{required: string[], optional: string[], tools_and_fallback: string}`.

Use version `2.0.0`, name `amz-asin-analysis`, Tier 3 dual-track pipeline, and actual optional-adapter/fallback wording. Factory actor styling recognizes Script/脚本 and Human/人/确认. Preserve all six factory visual blocks; do not substitute the business-report template. User-facing package documentation should be Chinese, with bilingual triggers and explicit NOT for boundaries; this coordination contract/task cards are English.

Sol may read the preserved archives in memory or stage read-only copies under `tmp/03-ASIN分析迭代-20261206/build-verify/`; never change the archives or factory validators. Run blueprint validation with that scratch directory as cwd and an explicitly resolved `--index` path. Inspect the staged factory index first. For this same-ID v1-to-v2 upgrade, create `build-verify/upgrade-skill-index.md` as a derived index excluding only the existing `amz-asin-analysis` row(s), preserving all other index content and documenting that exact exclusion in `build-verify/blueprint-index-note.md`; pass this explicit index to validation. A naturally empty resulting index is valid only when the original had no other entries. Never use a nonexistent/dummy index or erase unrelated rows to bypass a collision. If the source index is absent, record its absence and create an explicit header-only index reflecting that fact. This is an upgrade identity check, not factory modification.

Required final gates:

1. `validate_blueprint.py --blueprint <blueprint-dir> --index <build-verify/upgrade-skill-index.md>` from the specified scratch cwd: PASS with no issues/warnings; verify all four sections are substantive and review the recorded same-ID index handling.
2. `audit_generated_skill.py --skill-dir <package-dir> --tier 3 --run-self-test`: PASS, `issues=[]`, `warnings=[]`, actual self-test PASS (not absent/skipped).
3. Independent inventory of candidate and archive: scan ALL files regardless of extension, explicitly including `scripts/fetch_mart_pg.cjs` (omitted by the factory text regex scan); require zero zero-byte files, zero local/KB path leaks, and no secrets/production records. Do not rely solely on the factory's limited privacy regexes.
4. Check signatures, version consistency, `dependencies: []`, relative links, required files, architecture-spec/rendering alignment, and actual report parity.
5. Inspect the actual HTML result and exercise the offline CLI path after implementation under the coordinating session's tool authorization. Audit tests alone do not prove visual readability or a live database connection.
6. Create the v2 archive with exactly one `amz-asin-analysis/` root and re-open its entry list; all accepted source members must be present, with no staging material or user output. Do not claim ZIP delivery while this remains missing.

## 11. Acceptance cases that determine implementation completion

All initial cases are synthetic/offline. A real PostgreSQL or model trial requires separate current permission and budget; do not invent one. Tests must use temporary output directories and must not write installed package state.

| ID | Input / counterexample | Required outcome |
|---|---|---|
| C01 | Same ASIN/market in two accounts; different sibling regions | Target financial scope isolated; no cross-account or UK/EU inventory rescue. |
| C02 | Null/blank/missing/zero/invalid numeric; null cost with valid alias; legacy CSV missing account column versus conflicting account | Missing and true zero preserved; invalid/conflicting values fail. Single-account file rows get the CLI account only when the column is absent. No implicit pgpass or source-account guessing. |
| C03 | Same row replay, conflicting duplicate, distinct equal-valued rows, ad detail natural-key enrichment, promotion shop-join repeats | Replay collapses; conflicts/ambiguous matches fail; legitimate rows survive. Promotion exact tuple removes only duplicate event-product rows; no ad spend doubling. |
| C04 | Supplied projected coverage/no ASIN row; unprojected day; omitted coverage with explicit D rows versus missing D; available empty coverage | Projected absence confirms zero units/orders; unprojected/available-empty coverage halts D. Omitted file coverage accepts valid row-bearing days only, never synthesizes no-row zeros or overrides live core denial. |
| C05 | D spike, absent D-1/D-7, partial 14 days | Clean baselines exclude D; missing comparison cells do not crash or become zero; no silent date shift. |
| C06 | off_season 1–2/day fluctuation; peak units=0 OR orders=0; fresh positive stock with active_days>=1 and velocity=0 | Ordinary noise may yield no action; either peak-zero metric alerts immediately; zero active velocity satisfies >60-day pressure and consumption without an age/season-end prerequisite. |
| C07 | Exactly 60 DOS, >60 DOS, known zero active velocity with positive stock, missing velocity, positive/missing age bucket, season ending | Strict 60 boundary; known zero velocity triggers consumption with DOS null, unknown velocity does not pretend infinite; known aged stock and season-end pressure shown. |
| C08 | EU two markets each 5 units/day with one 100-unit pool; UK balance; sibling no-row day with projected versus missing coverage | EU DOS=10, not 20; sibling coverage must be fetched and interpreted separately; missing projection cannot become zero demand. No UK stock rescue or guessed region. |
| C09 | Four stocked days at 10/day and three SELLABLE<=0 days; ERP ledger IDs; FC-code/null IDs; mapped countries; unmapped PL/CZ; mixed/ambiguous namespaces | Active velocity excludes only confirmed stockout days. Ledger SQL contains no ERP warehouse prefilter. Engine scopes proven rows without UK/EU contamination; unresolved countries/namespaces or empty resolution remain unknown, not zero/drop. |
| C10 | 12 days FBA stock, unknown inbound ETA; confirmed relay on day 8 versus day 30; domestic allocated versus unallocated; horizons 49/64; physical-lot cases C10a–C10f below | Unknown ETA may leave brake false but expansion MUST be false. Only a compatible, continuously covered scenario passes. Unknown arrivals, unallocated domestic supply and unverified cross-bucket sums are excluded; test identical normalization through bundle metadata and --relay-plan file input. |
| C10a | Starting FBA available=120, velocity=10/day; same account/ASIN/region, source balances >=300 per bucket; confirmed inbound=300 and fc_transfer=300 both available day 8, distinct plan IDs but no lot IDs/flags | Each standalone allocation yields (120+300)/10=42 days. The unverified pair is NOT 72 days; flag cross_bucket_overlap_unverified, retain both rows, select one compatible allocation, and fail the 64-day expansion horizon (42 also fails a 49-day horizon). Distinct lot IDs without both true flags, or true flags without IDs, have the same non-additive outcome. |
| C10b | Same C10a quantities/timing, lot IDs LOT-A and LOT-B, both disjoint_confirmed=true; all other gate prerequisites pass | Add both independent lots: (120+300+300)/10=72 continuous days, so the 64-day expansion horizon passes. Repeat the verified/unverified pair checks for domestic_po/domestic_purchase with exact warehouse capacities; different plan IDs or warehouses alone do not prove disjointness. |
| C10c | Same non-empty lot_id in two confirmed cross-bucket entries, even with both flags true; repeated same-bucket lot without explicit split marker; duplicate plan_id | Reject duplicate physical stock or plan identity before analysis/report generation. A different region/warehouse does not create a new physical lot; do not silently keep one or label a known duplicate merely unverified. |
| C10d | One inbound lot with two split_delivery=true slices of 150 at day 8 and 150 at day 20, distinct plan IDs, same bucket/location/region, source balance=300 | Valid one-lot schedule, 42 continuous days with the common 120/10 starting fixture, not 72. Sum=301 rejects; absent split marker, cross-bucket/region split, or same-date duplicate rejects. Cross-bucket addition to another independent lot additionally requires all split slices to carry disjoint_confirmed=true and the other lot to qualify. |
| C10e | Inbound A=300 and transfer B=300 have distinct lot IDs/both flags true at day 8; additional transfer C=100 lacks provenance; transfer balance=400 | A+B is compatible and yields 72 days; A+C is not additive. Retain the C overlap flag but do not veto the independent A+B witness. Separately, a single 600-unit allocation arriving day 8 may reach 72 days despite an unverified 300-unit companion; never inflate that witness to 102 days. |
| C10f | Reorder plan input; late arrival day 30 after 120/10 stock depletes day 12; explicit splits; unavailable/overallocated source balance | Same deterministic selected plan IDs and gate after reordering; late quantity cannot bridge an earlier gap. Never stitch incompatible schedules by date. Missing balance supplies no confirmed coverage; overallocations and duplicate-lot errors fail. Both input routes produce the same provenance metadata and validation outcomes. |
| C11 | Same inventory under clearance, then absent/zero stock or unresolved pool/velocity | No restock/stockout-brake prompts and no horizon test, but other expansion prerequisites still apply. Full consumption/relay facts remain. |
| C12 | ACOAS 18%, sales 100, advertising 18; net profit 12 versus -10; pre_peak/consumption/ordinary stages | Breakeven is 30% versus 8%; operational band remains [10%,20%]. Effective ceiling is 30% for qualified pre_peak/consumption relaxation, 20% for ordinary high-breakeven operation, 8% when breakeven is 8%, null when unavailable. No gate bypass. |
| C13 | 14d 0/35 ad orders/clicks with qualified 30d; 3/4; p=1; 3/15; 072 and product discrepancies; absent versus null 072 columns | Extend on every unqualified 14d window; require 0<p<1 and (clicks>=30 OR (orders>=3 AND clicks>=15)); threshold floor 10, no cap. 072 takes precedence; only absent columns permit product fallback. Otherwise spend-rank, never D-only/blanket kill. |
| C14 | Exactly 20% CPC/spend drops; low-volume target 0–1 clicks; CPC 2 clicks/10 baseline clicks; target spend baseline 21; paused/budget signals; D+1 action; D==review_after | Correct D or D-1 baseline windows and observation gates; no perpetual sparse-target heuristic cooldown. Explicit action accepted through D+1, default expiry change+3, active iff D<review_after; suggestions excluded and urgent alerts retained. |
| C15 | >25 targets/>6 warnings; search report aliases; null-group campaign/placement; mismatched explicit group/ASIN; missing row-ID CSV enrichment | Full stable spend-ranked rows; two-tier campaign/group linkage retains campaign context without leaking known other groups/ASINs. Details fetch restricted to placement/target/keyword; natural-key ambiguity fails instead of multiplying. |
| C16 | Both bridge windows; U0>0,U1=0,R1=0; U0=0; U1=0,R1!=0; fractional pennies; profit crossing zero | First zero-sale case retains Volume=-R0, price effect=0 and residual. Undefined splits stay null with observable revenue/ad/refund/net residual retained. Exact decimal strings preserved; displayed five factors sum exactly to displayed delta via recorded residual rounding adjustment. |
| C17 | Placement rows with raw bid adjustments and a high-CVR/high-utilization budget candidate | Complete placement/budget tables; raw units retained; no unsupported budget-exhaustion or target-margin claim. |
| C18 | Expansion action/prose with budget_expansion_allowed=false and brake=false; brake=true; wrong scope/value; jargon; existing output paths | All false-gate expansion fails before either render, irrespective of brake. Existing bundle/facts/report targets fail by default; --overwrite changes only named outputs. Allowed judgments render identically. |
| C19 | Malicious HTML/Markdown labels; missing optional table; multi-SKU listings with different prices/states; v2 template | Safe text, retained distinct SKU/listing/fulfillment rows and local missingness; identical row inventory. Updated asset is consumed, top action visible, four scrollable detail modules, no static caveats block. |
| C20 | All adapters; privilege prechecks; optional 42501 before/after precheck; subsequent SELECT in same snapshot; core denial; 42703/timeout/TLS; NODE_PATH; private CA; missing runtime password | Optional denial alone yields permission_denied without 25P02 or psql termination; all other errors surface. Explicit TLS mode/CA mapping and pgpass/service exclusion, NULL/decimal transport and same guards across adapters. Offline doubles do not prove live connectivity. |
| C21 | Final blueprint/package/ZIP; same-ID index entry; .cjs leak fixture; extra frontmatter; oversized description/body; Windows no tzdata | Correct upgrade-derived index retains unrelated entries; factory issues=[]/warnings=[] and actual self-test PASS. All-file privacy check includes .cjs, root/version/signature correct, stdlib UTC+8 works, no unwanted overwrite or archive changes. |

## 12. G0 resolution and implementation release

Carbon's one-round audit returned 4 Critical, 7 Medium and 2 Low findings. The user authorized this targeted repair and release; all 13 findings are incorporated in this contract and Sol's task cards. This resolves the authoring gate without claiming implementation or a second audit run.

| Audit finding | Adopted resolution | Acceptance coverage |
|---|---|---|
| C-01 | Account/ASIN/date-only ledger fetch; deterministic ERP-ID or proven country resolution; unknown instead of dropped/contaminated pool | C08–C09 |
| C-02 | Engine-owned expansion eligibility, 49/64-day confirmed coverage, renderer rejects actions AND prose whenever false | C10–C11, C18 |
| C-03 | Catalog privilege prechecks; per-optional-query 42501 savepoint recovery; controlled psql errors without snapshot loss | C20 |
| C-04 | All mapped sibling 072/asin coverage; explicit row-bearing fallback only for omitted file coverage | C04–C05, C08–C09 |
| M-01 | Known zero active velocity + positive stock explicitly satisfies >60-day pressure | C06–C07, C09 |
| M-02 | 072-first CVR, strict p/sample qualification, 30d extension, floor 10/no cap | C13, C15 |
| M-03 | Click-supported heuristic changes, correct preceding windows, D+1 actions and exact cooldown expiry | C14 |
| M-04 | Campaign/group two-tier linking; restricted ad_details enrichment and exact fallback natural key | C03, C15, C17 |
| M-05 | Zero-unit bridge identity, visible net residual and decimal/penny reconciliation | C06, C16 |
| M-06 | Two-key/1024-char frontmatter, <=250 body lines, actual v2 template, all-file/.cjs scanning and explicit upgrade-index handling | C18–C21 |
| M-07 | Standard-library UTC+8, future annotations, --relay-plan, runtime CA/SSL and pgpass block, multi-SKU listings, promotion tuple, CSV account tagging | C01–C03, C10, C19–C21 |
| L-01 | Operational band/effective ceiling fields and peak units-or-orders zero alert | C06, C12 |
| L-02 | --overwrite opt-in with default output collision rejection | C18, C21 |

Sol may implement T1–T4 within the exact task-card allowlist. Unlisted access or real database/model/cloud activity still requires the coordinating session's explicit authorization. Missing schema facts go back as a precise question; do not resolve them by unapproved searches or invented fields.

# Backend handoff — Amazon-reference frontend migration

## Assignment and ownership

LATEST HUMAN OVERRIDE (2026-12-03 21:58): parent Astra in the current conversation directly implements the backend; ALL frontend work remains delegated to one agy job at a time. The earlier independent-backend conversation plan is superseded. Do not start a second backend writer. This remains local-source authorization only, not a server release or live database access. Actual source/contract status is maintained in API-CONTRACT.md; this file is the requirements handoff, not proof of implementation.

- Workspace: `D:/AI项目/YFN数据工作台/YFN数据工作台-新项目`.
- Read `项目要求.md`, then only relevant current status and contracts. Latest human instructions override historical model/UI restrictions.
- Reference, READ ONLY: `D:/Amazon工作台`. Its frontend is the required visual/functional reference, not a runtime dependency. Never start, modify, or import its running application.
- Backend owner: parent Astra now directly implements and verifies the necessary backend, explicitly authorized by the latest human instruction. Do not retry Flash/Luna/Sol discovery or install CLIs. Frontend stays delegated through agy Carbon/Opus only. Earlier model routing constraints for backend implementation are superseded for THIS task.
- All subagent briefs/results in English. User updates short Chinese.
- No frontend writes, dependency changes, Git, browser, secrets, database/SSH/network calls, collection, real business writes, service restart or deployment. Local compiler and narrowly relevant offline checks are allowed.
- Preserve concurrent frontend changes. Do not copy entire directories back from a snapshot.

## Current frontend work — do not repeat

The frontend conversation has already implemented the new shared shell/style and a month-first goal editor under `frontend/src/views/goals/`, using EXISTING `/api/performance-goals/*`. Its monthly save is still the existing incremental `PUT /api/performance-goals/plan/{year}` with personId, plan revision, reason and exact CNY strings. Quarterly/yearly plans, people, membership, source identities, transfers, audit and dashboard remain accessible. Do not add a competing goal store or replace this API.

Actual implementation status is maintained only in API-CONTRACT.md and PROGRESS.md; the earlier statement that these endpoints did not exist is superseded. No server activation has occurred. Do not duplicate the already implemented backend or frontend batches.

## Required output and write boundary

Implement the minimal current-.NET-backend additions needed for the following reference features. Keep old APIs compatible; do not refactor unrelated modules.

Expected files:
- New `backend/Modules/OperationsOverviewQueries.cs`.
- New `backend/Modules/ProductCatalogQueries.cs` (a closely related SQL/contracts file is acceptable if needed for clarity, not a new framework).
- `backend/Program.cs`: only the necessary endpoint registrations.
- Existing goal-module shared methods only where strictly needed to reuse the current authoritative read/identity calculation; explain any such narrow change. Goal write rules and storage must not change.
- One narrowly relevant offline backend check using existing tooling; only necessary runner wiring.
- `docs/frontend-design/amazon-redesign/API-CONTRACT.md`: YOU are its sole writer. Publish the exact request/response/error contract and final implementation/check status here for the frontend conversation. Distinguish planned, source-implemented, checked and runtime-active.

Do NOT edit `frontend/**`, `agent/**`, collectors, migrations, deployment/private settings, or root progress/maps owned by the frontend coordinator. If source evidence proves a new database object is required, report the exact gap; do not create or apply a migration.

## A. Operations overview

New read routes, distinct from the existing `/api/overview/query`:

1. `GET /api/operations/overview?startDate=YYYY-MM-DD&endDate=YYYY-MM-DD&category=all|hose|tools&shop=all|01|12`.
2. `GET /api/operations/overview/monthly?month=YYYY-MM&category=all|hose|tools&shop=all|01|12`.

Reference files:
- `shared/contracts/src/operations/overview.ts`.
- `backend/src/modules/operations/overview/{queries,validation,routes}.ts`.
- `backend/src/modules/operations/goals/aggregation.ts` and `backend/src/shared/current-ownership.ts` are comparison material ONLY: their current-listing ownership and private goal storage are NOT authorized replacements for existing YFN historical goal semantics.

### Period contract and rules

Preserve reference field names and metric meanings: filters, currency CNY, dataStatus, summary `{sales,netProfit,netProfitRate,units,adSpend,tacos}`, daily trend, site distributions, category distributions, publication coverage and warnings. Shares divide by the SAME filtered complete metric, not a page sum. Ratios/amounts are decimal text; unknown remains null, and zero denominator does not become zero ratio.

Adopt the reference's explicitly selected store grouping only in these NEW routes: AZ01EU/AZ01UK -> 01; AZ12EU/AZ12UK -> 12. `hose` is the reference report-category grouping containing 水管类; `tools` is the remaining reference category grouping, with unclassified/conflict states retained. Do not silently change old sales/overview scopes to this fixed subset.

Use published mart sales facts with exact source_account/scope_key/batch/date coverage matching. CNY conversion is per account/currency/business MONTH with missing/conflicting rates kept unknown. Preserve the existing project's net_profit meaning; do not deduct ad spend twice. Port reference SQL only after matching actual current schema definitions and helper conventions. Avoid fact multiplication through metadata/listing/category joins.

### Monthly contract and authoritative goals

The reference monthly panel includes overall and per-person sales/profit targets, actual sales/profit/units/ad spend, margin/TACOS and completion. These features need a working read endpoint, not fake/null placeholders for fields that can be sourced.

Authoritative identities and targets MUST come from current `PerformanceGoalStore`, per-person monthly plans/participation and historical transferred cells. Read current `PerformanceGoalQueries.cs`, `PerformanceGoalActuals.cs`, `PerformanceGoalContracts.cs` before implementation. Person IDs and revisions remain current YFN IDs. Preserve the existing exact account + historical sales owner + month claim resolution, including explicit mappings taking precedence and existing exact-name fallback rules. Do not replace historical attribution with reference current-listing owners and never merge people merely because display names match.

- Match the existing goal module's actual cutoff: elapsed Shanghai business days, ending yesterday for the current month; historical months use their complete elapsed month.
- When the current month has not started an elapsed actual day, expose an honest not-started state and nullable actual range/metrics; document this narrow adaptation instead of fabricating a date or zero.
- Monetary goals are personal all-scope monthly values. For shop/category-filtered monthly requests, targets and completion must be unavailable/not-applicable rather than comparing subset actuals against full targets. The UI can retain `hasMonthlyTarget` metadata independent of those filters.
- Existing incomplete/partial/unknown coverage and zero/unset target distinctions must remain. Transfer history does not count as active targets twice.
- Keep reference JSON field names where compatible (`filters`, `currency`, `actualRange`, `dataStatus`, `overall`, `operators`, `targetsStatus`, `personnelStatus`, `coverage`, `warnings`; operator metrics include the summary fields plus target/completion fields). IDs in `operators` are current YFN person IDs, not reference operatorId values.
- Document any required additional state or nullable field in API-CONTRACT BEFORE the frontend binds it. If matching all these metrics cannot be achieved without changing the existing goal business rules, report the precise conflict instead of guessing.

Do NOT introduce `/api/operations/goals` writes, copy reference private JSON goal files, reset saved goals, or invent an operator-exclusion equivalent. The existing personnel/roster actions remain authoritative.

## B. Products workspace

New pure read routes:
- `GET /api/products/overview`.
- `GET /api/products/filters`.
- `GET /api/products/listings?status=all|onsale|offsale&site=&shop=&operator=&developer=&categoryL1=&categoryL2=&page=1&pageSize=20|50|100`.
- `GET /api/products/listings/detail?id=<opaque account+market+listing identity>`.

Use reference `shared/contracts/src/products/catalog.ts` as the exact success-response contract, and `backend/src/modules/products/catalog/{queries,validation,routes}.ts` for source-grounded behavior. Current `ShopListingQueries.cs`, `Infrastructure/ReadQueries` and current mart schema are the implementation conventions. Existing `/api/listings*` continues unchanged for old consumers.

Preserve ALL required functionality:
- Full-scope ASIN/listing/on-sale/off-sale counts; unique account+SKU category distribution; operator and site on-sale counts.
- FBA sellable total from `mart.fba_inventory_current.available` at warehouse inventory grain, never a sum of marketplace Listing quantities. Keep its separate publication time/source.
- Last 30 COMPLETE Shanghai dates' actual units, not daily-average multiplication. Missing publication/values remain unavailable, not fabricated zero.
- Site, account-scoped shop/operator/developer, level-1/level-2 category filters; backend filtering/count/pagination, stable order and complete exact identity. Level-2 must belong to selected level-1.
- Raw state mappings from reference: 0 -> onsale; 2/3/4 -> offsale with their original distinct labels; all other/null raw states remain unknown. Never infer status from stock or guess more codes.
- Per-row image/title/ASIN/SKU/FNSKU/category/site/store, 7/15/30-day daily averages, ratings, price/currency, stock and responsible people.
- Lazy exact-identity fee/dimensions/weight detail from enriched listing data. Preserve fee's own currency/source and original units; do not relabel unsupported units inches/pounds.
- Account-bearing opaque keys for filter options and account+market+listing tuple IDs must match the reference contracts; strict bounded input validation and parameterized SQL, no arbitrary SQL endpoint.
- Paginated totals and rows see a consistent publication snapshot; avoid multiplying facts or current listing counts through joins.

Reference underlying objects include mart.listings, mart.shops, mart.product_categories, mart.listings_enriched, mart.fba_inventory_current, mart.reporting_sales_daily, mart.reporting_coverage and mart.exchange_rates. Verify public source schema definitions, not a live database connection. Preserve missing-schema errors honestly.

## Validation and hand-back

Use the existing project .NET SDK/tooling; compile to a separate tmp output so an existing running DLL is not overwritten. Read commands before running; do not start the production-configured app. No full audit, invented performance targets, stress tests, endless retries or broad regression run.

At hand-back:
1. Update API-CONTRACT with exact success/error shapes, field semantics, route registration and any agreed reference adaptation.
2. Give actual changed files and exact successful/failed compiler/focused offline checks.
3. State explicitly: source implementation vs local runtime activation vs live-data verification vs deployment. This task grants ONLY the first plus safe offline checks.
4. Tell the human: 后端源码与接口契约已准备好，请回前端会话继续对接. Do not claim real data or deployment was verified.

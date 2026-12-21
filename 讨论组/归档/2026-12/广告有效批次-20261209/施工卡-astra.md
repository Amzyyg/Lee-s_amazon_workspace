# Work card: ad effective-batch table — migrations, rollbacks, scenario checks (Astra writes)

Mode: work, level high (60 min, may run to 120 if the local DB setup takes long). User said "直接落地". LOCAL ONLY: no server, no SSH, no Qinglong, no production DB writes.

Decisions to implement exactly: `讨论组/广告有效批次-20261209/合成.md` (rows 1–11). Source plans for detail: `astra-方案.md`, `opus-方案.md`; equal-proven setwise body `tmp/网站提速测量-20261209/sol2-candidate.sql`; current view `database/migrations/0036_reporting_ad_effective_batch.sql`.

## Editable files (new only)
- `database/migrations/0037_reporting_ad_effective_batch_table.sql` — single transaction, `lock_timeout '10s'`: table `core.reporting_ad_effective_batch`, refresh function (per-scope, advisory xact lock on the scope key FIRST, then read sources, then upsert/delete; early return for non-ad datasets; SECURITY DEFINER owned by yfn_admin, `SET search_path = pg_catalog, pg_temp`, fully qualified names, REVOKE from PUBLIC), rebuild function, row triggers on `raw.current_batch` (I/U/D, old+new keys), `core.reporting_batch` (I / U OF row_count / D), `raw.collection_batch` (U/D WHEN OLD.status='published'), statement TRUNCATE triggers → rebuild; full rebuild; `mart.reporting_ad_daily_v2` (same columns/order/types as `mart.reporting_ad_daily`); read-only drift view `mart.reporting_ad_effective_drift` comparing the table with the setwise rule; grants: reader roles SELECT on the two views only; yfn_collector gets nothing on the new table. Do NOT bump `core.schema_version`.
- `database/migrations/0038_reporting_ad_fact_market_index.sql` — `CREATE INDEX CONCURRENTLY IF NOT EXISTS ... ON core.reporting_ad_daily (market_id, report_kind, business_date, batch_id)`, no BEGIN.
- `database/migrations/0039_reporting_ad_daily_switch.sql` — `CREATE OR REPLACE VIEW mart.reporting_ad_daily` with the v2 body; keep COMMENT and GRANTs; `mart.reporting_ad_details` must keep working.
- `database/rollbacks/0039_down_setwise.sql`, `database/rollbacks/0039_down_0036.sql`, `database/rollbacks/0037_down.sql`.
- `database/checks/reporting_ad_effective_scenarios.sql` (+ a small runner script under `database/checks/` if needed).
- Scratch: anything under `tmp/广告有效批次-本地演练/` (local PG binaries, data dir, logs).

## Local rehearsal
- No local PostgreSQL exists. Get portable PostgreSQL 17 Windows x64 binaries (EDB zip) into `tmp/广告有效批次-本地演练/`, `initdb` a throwaway cluster on a free port (e.g. 55432), create roles yfn_admin / yfn_collector / yfn_reader. If download is impossible, STOP and report (do not install system-wide).
- Build the schema by applying `database/migrations/*.sql` in order up to 0036 if they apply cleanly; otherwise a minimal fixture of the involved tables copied from those migrations (say which).
- Scenarios, each followed by bidirectional `EXCEPT ALL` between `mart.reporting_ad_daily` (0036 body) and `_v2`, and drift = 0: new publish not projected (fallback), projection arrives (switch to current), 0-row projection, delete pointer, restore pointer, manual status change of a historical published batch, TRUNCATE, non-ad dataset untouched, and TWO concurrent connections projecting/publishing the same scope (use two psql sessions or a script) — no deadlock, final state correct. Then apply 0038, 0039, both rollbacks and re-apply, checking equality each time, and that `core.schema_version` is unchanged.

## Report (≤20 lines)
Items done/not done with file:line, scenario results table, lock/latency observations, anything that needs a decision. No server command files in this card.

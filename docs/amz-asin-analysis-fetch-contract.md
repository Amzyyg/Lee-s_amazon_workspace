# amz-asin-analysis — CLI, read-only fetch and file fallback (Sections 3.1–3.3)
上级索引：[amz-asin-analysis-contract.md](amz-asin-analysis-contract.md)（Section 编号对照见索引末尾的子契约表）。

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

#### Optional-relation permission isolation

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

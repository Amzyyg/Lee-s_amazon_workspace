# Operations Dashboard — shared MCP service credentials and central run/consumption areas

Status: **activated on the new server and on this workstation**, with an empty credential ring and no business
history yet. Migration `0017` is applied, the changed collector is published, the local API serves the corrected build and
the existing Vite dev server serves the corrected frontend source. See §10 for exactly what was executed and what it
proved; nothing there involved a provider call or a business collection.

Authority for structure, layout, navigation and every user-facing arrangement is the frontend design record. This
document fixes only the business, data and API contract.

Companion: [operations-dashboard.md](./operations-dashboard.md) describes the feature as originally built. Where the two
disagree, **this document is the current contract**; the superseded parts of that document are marked inline.

## 1. Business goals

1. A provider credential belongs to the service, not to a project or a site: it is entered once and every consumer —
   every project, every site, every current or future module — uses that one ordered ring. Managing a key never names a
   project or a site.
2. Every real provider attempt stays attributable: service, interface, source module, project/site when applicable, time,
   native units and charge certainty — even though the credential is shared.
3. The two concerns are separate: the Operations Dashboard answers "what is the traffic of this project and site, and can
   I refresh it"; the central area answers "what ran across the whole installation and what did it consume".

## 2. What changed (source, not activated)

| Area | Before | Now |
| --- | --- | --- |
| Keys | `ops.provider_credential`, one ring per (project, site, provider) | `ops.service_credential`, one ring per provider, shared by all consumers |
| Key routes | `POST /api/operations/scopes/{p}/{s}/provider-keys`, `DELETE /api/operations/provider-keys/{keyId}` | `POST /api/shared-services/credentials`, `DELETE /api/shared-services/credentials/{credentialId}` |
| Run history | `GET /api/operations/runs` (one project) | `GET /api/shared-services/runs` (all projects/sites, filterable) |
| Consumption | `GET /api/operations/usage` (one project) | `GET /api/shared-services/usage` (all projects/sites, filterable) |
| Dashboard scope DTO | `providerKeys[]` + `readiness.activeKeys` | `credentials{}` counts of the shared ring + `readiness.activeCredentials` |
| Collector ring read | per-scope table | `ops.service_credential`, ordered `priority, created_at, credential_id`, `state = 'active'` only |
| Rejected credential | attempted next key, no state change | recorded `state = 'invalid'` + `last_invalid_at` once, for every consumer |

Unchanged: project/site/keyword CRUD and their isolation, the primary provider per scope, the market-traffic read, the
single scoped refresh (`POST /api/operations/runs`), the five-complete-week window, Monday 09:00 Asia/Shanghai, source
report periods, null vs real zero, one series per keyword, no cross-provider stitching, the Google `notConnected`
blocker and the `xydc` refusal before any billable call.

## 3. Data model (migrations `0017_shared_service_credentials.sql` and `0018_service_credential_unique_secret.sql`)

`ops.service_credential`

| Column | Meaning |
| --- | --- |
| `credential_id` | `sc_…`, stable; the value ledger rows reference |
| `provider_id` | `xydc` \| `sellersprite` \| `sorftime-legacy` |
| `secret` | write-only for the API role (no column `SELECT`) |
| `masked_hint` | `…` + last four characters, the only readable form |
| `priority` | position in that provider's ring; unique per provider among non-disabled rows |
| `state` | `active` \| `invalid` \| `disabled` |
| `created_at`, `updated_at`, `last_invalid_at` | timestamps |
| `legacy_key_id` | the per-scope row this credential was created from, when there was one |

Ring order everywhere: `priority ASC, created_at ASC, credential_id ASC`; only `active` rows are used, and failover never
leaves the provider.

`ops.service_credential_legacy_link(legacy_key_id PK, credential_id, project_id, site_code, mapped_at)` keeps the identity
of every former per-scope key — including a collapsed duplicate — so deduplication is auditable and any old
`ops.usage_ledger.credential_key_id` value stays resolvable.

Backfill rules (deterministic, inside one transaction):

- candidates are ordered by `provider_id, priority, created_at, key_id`;
- the first row of an identical `secret` becomes the global credential, carrying its own state, hint and timestamps, and
  priorities are renumbered densely per provider in that order;
- every row is linked in the mapping table; `ops.provider_credential` is **not** modified or dropped (it becomes history);
- a duplicate whose rows disagree on `state` aborts the migration with a fixed message and **no change**, to be resolved
  by the operator once with redacted counts — never guessed;
- `core.schema_version` is not touched and `yfn_reader` gains nothing.

Privileges: `yfn_ops_app` — `SELECT` on every column **except** `secret`, `INSERT`/`UPDATE` on the table, `SELECT` on the
mapping table, and `INSERT`/`UPDATE`/`DELETE` **revoked** on `ops.provider_credential` so no endpoint can recreate a
per-scope ring. `yfn_collector` — `SELECT` including `secret`, plus `UPDATE (state, last_invalid_at, updated_at)`.

## 4. API

Base path `/api`; the existing loopback + `X-Yfn-Local-Key` middleware is unchanged. Every shared read and write is local:
no provider call, no scheduler call, no quota.

### 4.1 New endpoints

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/api/shared-services/options` | provider catalogue with the credential ring, implemented consumers, projects/sites for filters, enums and usage limits |
| POST | `/api/shared-services/credentials` | add a credential to a provider ring (no project, no site) |
| PATCH | `/api/shared-services/credentials/{credentialId}` | replace secret write-only (local, activation pending) |
| POST | `/api/shared-services/credentials/{credentialId}/disable` | disable, retain the key and identity |
| DELETE | `/api/shared-services/credentials/{credentialId}` | clear secret and remove from list, retain historical identity |
| GET | `/api/shared-services/runs` | run history of every implemented consumer across projects/sites |
| GET | `/api/shared-services/usage` | consumption across projects/sites, daily or weekly, native units kept separate |

### 4.2 `GET /api/shared-services/options`

```jsonc
{
  "providers": [{
    "providerId": "sellersprite", "name": "卖家精灵",
    "interfaceId": "sellersprite:aba_research_trend",
    "unit": "request", "unitLabel": "次请求",
    "countingRule": "每个 HTTP 请求消耗 1 次配额（包含空结果），与返回行数无关。",
    "state": "documented", "unavailableReason": null,
    "credentials": [ { "credentialId": "sc_…", "providerId": "sellersprite", "maskedHint": "…A1b2",
                       "priority": 1, "state": "active|invalid|disabled",
                       "createdAt": "2026-10-27T14:02:00+08:00", "updatedAt": "…", "lastInvalidAt": null } ],
    "ring": { "providerId": "sellersprite", "active": 1, "invalid": 0, "disabled": 0, "total": 1 },
    "consumers": [ { "moduleKey": "marketTraffic", "label": "市场流量",
                     "interfaceId": "sellersprite:aba_research_trend" } ]
  }],
  "modules": [ { "moduleKey": "marketTraffic", "label": "市场流量", "state": "implemented", "unavailableReason": null } ],
  "consumers": [ { "moduleKey": "marketTraffic", "label": "市场流量",
                   "providerId": "xydc", "interfaceId": "xydc:get_keyword_aba_trends" } ],
  "projects": [ { "projectId": "prj_…", "name": "A", "active": true,
                  "sites": [ { "siteCode": "DE", "label": "德国 DE", "active": true } ] } ],
  "sites": [ { "siteCode": "UK", "label": "英国 UK" } ],
  "runStates": ["pending", "processing", "completed", "failed"],
  "channels": ["manual", "schedule"],
  "usageLimits": { "dailyMaxDays": 92, "weeklyMaxWeeks": 26 },
  "businessTimeZone": "Asia/Shanghai", "businessDate": "2026-10-27", "asOf": "…"
}
```

`projects` includes soft-removed projects and deselected sites with `active: false`, so history of a removed scope stays
filterable and readable. `consumers` lists only implemented module → provider → interface triples (today the market
traffic module against the three ABA providers); a module without a real interface is never listed.

### 4.3 Credentials

`POST /api/shared-services/credentials` body `{ "providerId": "sellersprite", "secret": "…", "priority": 2 }`
(`priority` optional; omitted = appended after the highest non-disabled priority of that provider) →
`{ "credential": { credentialId, providerId, maskedHint, priority, state, createdAt, updatedAt, lastInvalidAt } }`.

Errors: `400 invalidProvider|emptySecret|invalidSecret|invalidPriority`; `409 duplicateSecret` when the same value already
exists for that provider **in any state** (a disabled or invalid value is never resurrected by re-adding it);
`409 priorityConflict` when that priority is taken. No secret is ever returned, and no validation call is made: a wrong
value surfaces as a confirmed rejection on the first real attempt, not at entry.

How a duplicate is detected: by the database, never by a query. Migration `0018` adds the named constraint
`ux_service_credential_provider_secret UNIQUE (provider_id, secret)`, and the endpoint performs one atomic `INSERT` and maps
SQLSTATE `23505` by constraint name — `ux_service_credential_provider_secret` → `409 duplicateSecret`,
`ux_ops_service_credential_priority` → `409 priorityConflict` (a partial unique index on `priority` where `state <> 'disabled'`,
created by `0017`). There is deliberately no pre-check: the API role has no `SELECT` privilege on the `secret` column, and
PostgreSQL would also require it for the `WHERE` clause of such a query — an earlier pre-check therefore made every save
fail with „permission denied“ before the ring could even be empty. The constraint is unconditional, so a disabled or invalid
duplicate is refused exactly like an active one, and the constraint cannot be satisfied by a fingerprint: the stored value
stays the provider secret itself, writable but not readable by the application. No privilege was added for this, and no
collector or admin credential is used by the API.

Local update (activation pending): `PATCH /api/shared-services/credentials/{credentialId}` accepts `{ "secret": "…" }` (8–512 characters), returns the masked credential; `invalid` becomes `active`, `disabled` stays disabled, priority and identity stay unchanged. Duplicate values return `409 duplicateSecret`; absent/removed identities return `404 credentialNotFound`.

`POST /api/shared-services/credentials/{credentialId}/disable` returns `{ "credential": { …, "state": "disabled" } }`.
`DELETE /api/shared-services/credentials/{credentialId}` returns `{ "credentialId": "…", "deleted": true }`. Migration `0019` adds `removed_at`, allows NULL secrets only for removed disabled rows, and grants SELECT on removed_at (not secret). Delete clears secret and excludes the row from options/counts, preserving identity and historical mappings. A deleted value can be added again because its old secret is cleared. No key is revealed or validated with a provider.

Activation must coordinate migration 0019, API, collector and frontend. The collector only marks a rejected key invalid if the stored secret still matches the attempted value, so an in-flight old request cannot invalidate its replacement. Already dispatched provider requests are not cancelled by edit/delete. Migration 0019, the local API and remote collector were activated on 2026-10-28; read-only checks passed, real credential mutations were not performed. Evidence: tmp/operations-dashboard/credential-management/.

### 4.4 `GET /api/shared-services/runs`

Query: `projectId`, `siteCode`, `moduleKey`, `providerId`, `interfaceId`, `state` (comma list, e.g.
`pending,processing`), `channel` (`manual`|`schedule`), `limit` (1..200, default 50), `offset` (default 0). Every value is
validated: an unknown site/module/provider/channel/state is `400`, never silently dropped.

```jsonc
{
  "runs": [{
    "runId": "mtr_…", "moduleKey": "marketTraffic",
    "projectId": "prj_…", "siteCode": "DE", "projectName": "A", "projectActive": true, "siteActive": true,
    "channel": "manual", "providerId": "sellersprite", "interfaceId": "sellersprite:aba_research_trend",
    "state": "pending|processing|completed|failed",
    "requestedAt": "…+08:00", "startedAt": null, "finishedAt": null, "progress": "0.5",
    "requestedWeeks": 5, "resolvedWindow": { "from": "…", "to": "…" } | null,
    "errorCode": null, "errorMessage": null, "notes": ["…"],
    "missingWeeks": [ { "periodFrom": "…", "periodTo": "…" } ],
    "businessTimeZone": "Asia/Shanghai"
  }],
  "limit": 50, "offset": 0, "hasMore": false,
  "queryEcho": { "projectId": null, "siteCode": null, "moduleKey": null, "providerId": null, "interfaceId": null,
                 "state": null, "channel": null },
  "businessTimeZone": "Asia/Shanghai", "businessDate": "2026-10-27", "asOf": "…"
}
```

Newest first by `requestedAt`; open rows of earlier business days are always included; `hasMore` comes from one extra row,
never from a guess. The rows of the returned page are reconciled against the real scheduler instance on read, so a pending
row cannot stay open after its instance finished.

### 4.5 `GET /api/shared-services/usage`

Query: `granularity` (`daily`|`weekly`), `from`, `to` (`yyyy-MM-dd`, Asia/Shanghai business dates; daily ≤ 92 days,
weekly ≤ 26 weeks), plus the same `projectId`/`siteCode`/`moduleKey`/`providerId`/`interfaceId` filters.

```jsonc
{
  "granularity": "daily",
  "rows": [{
    "periodStart": "2026-10-27", "periodEnd": "2026-10-27",
    "projectId": "prj_…", "siteCode": "DE", "projectName": "A", "projectActive": true, "siteActive": true,
    "moduleKey": "marketTraffic",
    "providerId": "sellersprite", "interfaceId": "sellersprite:aba_research_trend",
    "unit": "request", "unitLabel": "次请求", "chargeState": "estimated",
    "quantity": "2", "attempts": 2, "sentRequests": 2, "failedSends": 0, "notSentAttempts": 0,
    "notes": ["…"]
  }],
  "appliedFrom": "…", "appliedTo": "…",
  "queryEcho": { …, "granularity": "daily", "from": "…", "to": "…" },
  "businessTimeZone": "Asia/Shanghai", "businessDate": "2026-10-27", "asOf": "…"
}
```

Fact grain is `period + project + site + module + provider + interface + unit + chargeState`: no row merges two projects or
two native units, `quantity: null` means the charge is unknown (never 0), and `0` with `notCharged` is a provably unsent
attempt. There is no total row and no balance. Any subtotal by provider/interface is a presentation concern over these
rows; the API never sums unlike units.

### 4.6 Dashboard contract (changed)

`GET /api/operations/scopes/{projectId}/{siteCode}` keeps everything except the key ring:

```jsonc
"credentials": { "providerId": "sellersprite", "active": 1, "invalid": 0, "disabled": 0, "total": 1 } | null,
"readiness": { "activeKeywords": 2, "activeCredentials": 1, "providerContractState": "documented", "ready": true },
"dispatchBlock": { "blockCode": "credentialsMissing", "unavailableReason": "主数据源在共享服务中没有可用密钥：刷新会在任何计费调用前被拒绝。" },
"openRun": runRecord | null, "lastRun": runRecord | null
```

`credentials` is `null` when the scope has no primary provider. `dispatchBlock` and `openRun`/`lastRun` remain the only
refresh feedback the dashboard shows; the read reconciles its own open row on every call, so 15 s polling of
`GET /api/operations/scopes/{p}/{s}` is enough and no runs endpoint is needed there. `POST /api/operations/runs`
(`{ projectId, siteCode, moduleKey }`) is unchanged and now checks the **shared** ring for an active credential of the
primary provider.

Removed: `GET /api/operations/runs`, `GET /api/operations/usage`, both provider-key routes.

## 5. Collector

`collectors/market_traffic.py` reads the ring from `ops.service_credential`
(`provider_id = … AND state = 'active' ORDER BY priority, created_at, credential_id`) and, on a confirmed credential
rejection, sets that credential `state = 'invalid'`, `last_invalid_at = now()`, `updated_at = now()` before moving to the
next key of the same provider. Timeout, network error, 5xx or an ambiguous body changes no state and stops the attempt.
Receipts, raw → core → mart publication, the ledger and the window selection are unchanged; the ledger keeps
`project_id`, `site_code`, `request_id`, `provider_id`, `interface_id`, `unit` and `charge_state`, so a shared credential
never merges attribution.

## 6. Measured state at the time of implementation

| Fact | Value |
| --- | --- |
| projects / sites | 1 / 1 (a project is in use; untouched) |
| keywords / provider credentials / runs / ledger rows / stored weeks | 0 / 0 / 0 / 0 / 0 |
| `ops.service_credential` | absent (created by 0017) |
| `core.schema_version` | 3 (must stay 3) |

Because the per-scope credential table is empty, the backfill has nothing to migrate on this installation and no
duplicate/state conflict can arise. The rules above still govern any installation that already holds per-scope keys.

## 7. Validation performed (offline)

- `dotnet build backend/Yfn.Workbench.Api.csproj -c Release`: **0 warnings, 0 errors** — log
  `tmp/operations-dashboard/shared-services/01-build.log`.
- `check_market_traffic.py` run once with the installed Qinglong Python inside a throw-away tree (no database, no
  provider, no business task): **exit 0**, all thirteen checks green, including the three new ones —
  `check_global_ring_reuse` (one ring serving A/DE, A/FR and B/DE with separate requests, receipts and business windows),
  `check_shared_ring_source` (global table, deterministic order, active-only, invalid marking, ledger attribution) and
  `check_migration_preservation` (dedupe + mapping + revoke + guards, no drop/truncate, schema version untouched, no
  `yfn_reader` change, single transaction). Steps and logs: `tmp/operations-dashboard/activation/30-check-upload`,
  `31-offline-check`.
- Not performed and not claimed: migration execution, database contact, any provider or scheduler call, live collection,
  frontend build, browser or visual acceptance, full-suite run.

## 8. Acceptance criteria

| Id | Criterion |
| --- | --- |
| AC-S1 | A credential is added and disabled with no `projectId`/`siteCode` in the request, and is immediately usable by every scope whose primary provider matches. |
| AC-S2 | Ring order is deterministic; failover stays inside one provider and only on a confirmed credential rejection, which marks the credential `invalid` for all consumers and is never retried. |
| AC-S3 | No endpoint, log, error or URL exposes a secret; only `maskedHint` is readable, and the API role cannot select the secret column. |
| AC-S4 | Deleting a project or deselecting a site removes no credential, run or ledger row; removed history stays readable and filterable with `projectActive: false`. |
| AC-S5 | Two scopes with identical keywords keep separate runs, separate usage rows and separate market-traffic series. |
| AC-S6 | Usage never adds different units, never counts an unknown charge as zero, keeps estimated/confirmed/unknown distinct and deletes nothing at the business-date rollover. |
| AC-S7 | The dashboard exposes no credential CRUD and no history/consumption panels; it shows only the current refresh outcome and error. |
| AC-S8 | No read contacts a provider or the scheduler; adding a credential performs no provider call and consumes no quota. |
| AC-S9 | Google stays `notConnected` with its reason and `xydc` stays refused before any billable call. |
| AC-S10 | The existing project, sites and (empty) history survive the migration unchanged and `core.schema_version` stays 3. |

## 9. Affected paths

| Path | Change |
| --- | --- |
| `database/migrations/0017_shared_service_credentials.sql` | new: global tables, deterministic backfill with mapping, conflict guard, grants, revoke of per-scope writes |
| `backend/Modules/OperationsCatalog.cs` | implemented-consumer list (module → provider → interface) |
| `backend/Modules/OperationsStore.cs` | global credential methods; central run query with filters, `hasMore` and provenance; usage query with filters, module and provenance; project/site options including removed rows |
| `backend/Modules/OperationsQueries.cs` | five shared endpoints; per-scope key routes and the two project-bound history routes removed; scope DTO carries ring counts and reconciles its own open run |
| `collectors/market_traffic.py` | global ring read; invalid marking |
| `collectors/check_market_traffic.py` | three new offline checks |
| `docs/operations-shared-services.md` | this contract |
| `docs/operations-dashboard.md` | superseded parts marked |

Untouched: the market-traffic read model, the scheduler/gate/receipt seam, every other module, and the frontend.

## 10. Activation (executed)

Order was migration → API → collector, with the frontend served from source by the existing Vite dev server. Each step has a
secret-free local command file plus a redacted log under `tmp/operations-dashboard/activation/`.

| Step | Command file | Result |
| --- | --- | --- |
| 40 inventory (read-only) | `40-activation-inventory` | 0017 absent, 0 per-scope keys, 1 project / 1 site, 0 keywords / 0 requests / 0 ledger rows / 0 stored weeks, `core.schema_version` 3, task entry present, 41 files in the script directory |
| 41a/41 migration | `41a-migration-upload`, `41-migration-apply` | applied from the reviewed file (SHA-256 `0272c299…`, 7368 bytes); 0 global credentials created and 0 legacy links (no per-scope key existed, so the backfill was a no-op); `core.schema_version` still 3 |
| 42a/42 collector | `42a-collector-upload`, `42-collector-publish` | `market_traffic.py` (SHA-256 `fcf621f1…`) and `check_market_traffic.py` (SHA-256 `dc4603bd…`) installed with owner 1000:1001 and mode 644 preserved; entry `yfn_market_traffic.py` unchanged (SHA-256 `737ca990…`); all three byte-compile; script directory still 41 files; no instance started |
| 43 API | `43-api-switch` | only the 5080 process restarted into `tmp/operations-dashboard/shared-services/build-api` with the same arguments, content root, Development environment and private configuration; previous PID 25724 → new PID 25184; `/api/health` 200 |
| 44 verification | `44-verify` | see below |

Privilege result of 0017 (checked from the catalogue): API role cannot `SELECT` the secret column, can insert/update
credentials, can read the legacy mapping, and lost `INSERT`/`UPDATE` on `ops.provider_credential`; the collector can read
the ring, update its state and read the secret; `yfn_reader` is unchanged and still has no `ops` access.

Verification (one read-only batch, all `GET`):

- `/api/health` 200; `/api/operations/options` 200 (dashboard surface intact).
- `/api/shared-services/options` 200 — three providers in catalogue order with an empty ring each
  (`active/invalid/disabled/total = 0`), the three implemented consumers, the one existing project with its one active site,
  run states, channels, usage limits (daily 92 / weekly 26) and the Asia/Shanghai business date; no `secret` field anywhere in
  the payload.
- Scope read `200` for the existing project + site: identity echoed exactly, `credentials: null` (no primary provider yet),
  `readiness.activeCredentials: 0`, `dispatchBlock: noKeywords`, no `providerKeys` field, `dataLayer: installed` — the
  business data is still attributed to project+site while the ring is global.
- `/api/shared-services/runs` 200 (`runs: []`, `hasMore: false`, filters echoed) and `/api/shared-services/usage` 200
  (`rows: []`, applied range 2026-10-15 … 2026-10-28, `queryEcho.granularity: daily`) — the daily view had already rolled
  over to the new business date, and nothing was lost by it.
- The four removed routes: `GET /api/operations/runs` 405 (only `POST` remains), `/api/operations/usage` 404, both provider-key
  routes 404 — proof the corrected build is the one being served.
- Existing Vite dev server: `/`, `/operations`, `/mcp-services/credentials`, `/mcp-services/activity` all 200 serving the
  app, and the proxied `/api/shared-services/options` 200. It was not restarted.
- Provider calls from this activation: 0. Qinglong instances started: 0. Business collections triggered: 0.

Preserved credential families (unchanged by this pass): the rotated Redis cache value, LocalPreview, the PostgreSQL reader
connection, the `yfn_ops_app` connection, the Qinglong application pair and the `marketTraffic` capability mapping. The
Qinglong task 118 keeps its command, cron `0 9 * * 1`, Asia/Shanghai timezone and single-instance setting, and was never
started.
5. Verification: `/api/shared-services/options` 200 with the ring, `GET /api/operations/scopes/{p}/{s}` 200 with
   `credentials`, one `POST /api/shared-services/credentials` with a placeholder then `DELETE` it (or skip until the user
   adds the real key), and `GET /api/shared-services/runs|usage` 200. No provider call, no business collection.

## 10a. Frontend binding (source only, not activated)

- **服务密钥:** route `mcp-credentials` (`/mcp-services/credentials`) reads `GET /api/shared-services/options` and writes
  only `POST`/`DELETE /api/shared-services/credentials`. No project or site is on the page. The secret is cleared from the
  form before the response is awaited, and any payload carrying `secret` is rejected.
- **运行与用量:** route `mcp-activity` (`/mcp-services/activity/:tab?`) reads `/api/shared-services/runs` and `/usage`.
  Filters are in the URL, and every row must match the requested filters or the answer is rejected as invalid.
  - Usage is grouped by provider + interface + unit. The only aggregate is per charge state within one unit, and
    `quantity: null` is never summed.
  - Open runs are re-read every 15 s while the page is visible.
- **Dashboard:** polls `GET /api/operations/scopes/{p}/{s}` while `openRun` is set. It shows only the current refresh
  outcome, with a link to the central runs of that scope. It no longer calls the four removed routes.
- **Design and delivery:**
  [frontend-design/operations-dashboard/SHARED_SERVICES_DESIGN.md](./frontend-design/operations-dashboard/SHARED_SERVICES_DESIGN.md)
  §13. Evidence: `tmp/operations-dashboard/shared-services/10-frontend-build.log` and `tmp/operations-dashboard/shared-services/11-frontend-binding-check.log`.

## 11. Out of scope

No second provider integration, no new module, no invented consumer/service row, no unrelated ERP import, no generic
plugin framework, no dependency upgrade, no live provider call or credential validation, no re-enable/reorder/reveal
action, no project- or site-owned key, no UI structure, and no change to the Google or `xydc` blockers.

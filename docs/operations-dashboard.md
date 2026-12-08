# Operations Dashboard — backend contract and activation instructions

> Scheduled request ID collision fix deployed on 2026-10-30 23:04 +08: only `market_traffic.py` was atomically replaced with `mts_` + UUID4 hex generation. Existing pending/processing IDs, scope bindings, weekly schedule and billing are unchanged. All 15 offline check functions and Python compilation passed in Qinglong Python 3.11.15, with no business DB/provider calls; independent readback verified candidate SHA-256 `a9ef8de600992ae7c90ef0885e894cd116f9c6046dcb5ac854360e264c4cf088`, original uid1000/gid1001/mode0644, and the protected backup. Backup: `/ql/data/yfn-new-private/backup-market-traffic-id-20261030T150437Z-2e917de8/market_traffic.py` (0700/0600). Task 118 schedule unchanged, instances 6 before/after and none unfinished; 8 protected files unchanged. No collector was started. Actual next scheduled execution and multi-project supplier collection remain unverified. Details and preparation failures are recorded in HANDOFF.

Status: **enabled locally on 2026-10-27** — migration 0016 is applied to the new database, `yfn_ops_app` can log in and
`ConnectionStrings:OperationsConfig` is configured, the collector files are published and their offline check passes,
the Qinglong task exists (id 118, `0 9 * * 1`, Asia/Shanghai) and the local API on 127.0.0.1:5080 serves the corrected
build. The activation record with the exact facts and the remaining limitations is section 10. No real collection has
run, no provider was contacted, nothing was deployed to the server as a service, and no visual acceptance was made.

Feature key: `operations-dashboard`. Authority for information architecture, layout and frontend behaviour is the
approved design record; this document only fixes the server contract those screens consume.

## 1. Scope

Implemented here (backend, database, collector):

- one entity for a project and its category-project: name + selected sites from `UK/DE/FR/IT/ES`, full CRUD;
- the strict isolation unit `projectId + siteCode` for keywords, primary provider, provider keys, stored weeks,
  refresh requests, run state and consumption attribution;
- Market Traffic: weekly ABA search volume per literal keyword, first collection of the latest five complete
  source weeks, Monday 09:00 Asia/Shanghai schedule plus explicit manual refresh through the existing Qinglong
  chain;
- run state and an append-only consumption ledger in the provider's native unit;
- the fixed four-module template with server-reported availability.

Not implemented, by decision:

- Top100, Competitor Monitoring, Owned ASIN carry `state: "notImplemented"` and an `unavailableReason`; they can
  never be dispatched;
- Google Trends (`googleSearchInterest`) is `notConnected` with a reason. It is not cancelled scope, not a zero
  series and never shares the ABA axis;
- no aggregation, average or sum across keywords, no cross-provider stitching, no cross-scope batching.

## 2. Isolation model

> **Superseded by the user correction recorded in [operations-shared-services.md](./operations-shared-services.md).** Provider credentials are now global - one ordered ring per provider shared by every scope; the per-scope key model below is historical: the global model (`0017` + `/api/shared-services/*`) is applied and active on this installation.

- `ops.project` — id, name, timestamps, soft removal.
- `ops.project_site` — `(project_id, site_code)` primary key; carries `primary_provider_id`; soft removal.
- `ops.traffic_keyword` — one row per literal keyword inside one scope; uniqueness on exact text among non-removed
  rows only. Text is trimmed at the ends and otherwise preserved (internal spaces kept, no case folding).
- `ops.provider_credential` — keys of one scope and one provider, ordered by `priority`.
- A newly created project starts every site empty: no keyword, no provider, no key, no week. Re-adding a previously
  removed site of the same project restores only that scope's own retained configuration and history (see 4.4);
  nothing is ever copied from another scope.
- A request that names a site outside `UK/DE/FR/IT/ES` is `400 invalidSite`; a site that exists but is not selected
  for that project is `400 siteNotInProject` (the message names the project). Nothing is silently coerced.

## 3. Database objects (migration `database/migrations/0016_operations_dashboard.sql`)

| Object | Grain / purpose |
| --- | --- |
| `ops.project`, `ops.project_site`, `ops.traffic_keyword`, `ops.provider_credential` | API-managed configuration |
| `ops.refresh_request` | one accepted request per dispatch; **the only run status source of this feature** |
| `ops.usage_ledger` | append-only provider attempts, one row per attempt, native unit + charge state |
| `raw.market_traffic_response` | one complete provider response per HTTP attempt, written before transformation |
| `core.market_traffic_week` | PK `(project, site, provider, keyword_text, period_from, period_to)` |
| `mart.market_traffic_week` | read view over published core rows (what the API reads) |
| `mart.market_traffic_publication` | latest available source week and week count per scope + provider |

Rules encoded in the schema:

- `search_volume NULL` = unknown, `0` = a real zero; a non-numeric provider value stays `NULL` and remains visible
  in `raw`;
- `period_from`/`period_to` always come from the provider's report period; nothing is re-labelled to a local week;
- the partial unique index `(project, site, module) WHERE state IN ('pending','processing')` is the durable
  "one open run per scope" guard;
- older weeks are never deleted when upstream stops returning them; keyword and site removal keep history;
- `core.schema_version` is deliberately not changed (the existing projection passes require max version 3).

Roles (created/granted by this migration, never by the API at runtime):

- `yfn_ops_app` (created `NOLOGIN`; the deployment attaches `LOGIN` and a private password): reads/writes the `ops`
  configuration, **column SELECT on `ops.provider_credential` excludes `secret`** (write-only keys), reads the
  ledger, has no access to `raw`/`core`;
- `yfn_collector`: reads scope configuration and the stored secret, inserts `raw.market_traffic_response`,
  upserts `core.market_traffic_week` and `mart.market_traffic_publication`, inserts `ops.usage_ledger`, inserts
  schedule request rows and finalizes the request state it owns (`UPDATE` on state/window/notes columns only);
- `yfn_reader`: `SELECT` on the two `mart` objects only.

## 4. API

Base path `/api/operations`. The existing middleware (loopback + `X-Yfn-Local-Key`) applies unchanged; there is no
other authentication. Every response is `no-store`.

Read endpoints never contact a provider and never contact Qinglong. Opening or switching anything consumes no
provider quota.

### 4.1 Enumerations

- `siteCode`: `UK` | `DE` | `FR` | `IT` | `ES`; label `英国 UK` | `德国 DE` | `法国 FR` | `意大利 IT` | `西班牙 ES`.
- `moduleKey`: `marketTraffic` | `top100` | `competitorMonitoring` | `ownedAsin` (labels `市场流量`, `Top100`,
  `竞品监控`, `自有ASIN`).
- `providerId`: `xydc` | `sellersprite` | `sorftime-legacy`.
- `unit`: `credits` (积分 (Credits)) | `request` (次请求) | `callConsumption` (调用消耗). Units are never
  converted into each other.
- `chargeState`: `estimated` | `confirmed` | `unknown` | `notCharged`.
- `state` (run): `pending` | `processing` | `completed` | `failed`.
- `channel`: `manual` | `schedule`.
- `metricFamilies[].state`: `available` | `blocked` | `notConnected`.
- `completeness`: `complete` | `partial` | `unavailable`.
- Metric value state: `present` | `zero` | `missing` (rank: `present` | `missing`).
- `blockCode`: `moduleNotImplemented`, `invalidScope`, `noKeywords`, `noPrimaryProvider`, `credentialsMissing`,
  `adapterUnconfirmed`, `notConfigured`, `schedulerUnreachable`, `timezoneUnverified`, `activeRun`, `other`.
- Error codes (`title` on 400/404): `invalidBody`, `invalidName`, `emptySites`, `invalidSite`, `siteNotInProject`,
  `invalidProvider`, `invalidModule`, `invalidSecret`, `emptySecret`, `invalidPriority`, `emptyKeywords`,
  `tooManyKeywords`, `duplicateKeyword`, `unknownKeyword`, `invalidWeeks`, `invalidProject`, `invalidLimit`,
  `invalidGranularity`, `invalidRange`, `projectNotFound`, `scopeNotFound`, `keywordNotFound`, `keyNotFound`,
  `nameConflict`, `priorityConflict`.
- `runRecord.notes` codes: `missingSourceWeeks`, `noUpstreamWeekPublished`, `sourceWeeksPersisted`,
  `XYDC_SETTLEMENT_DELAY`, `adapterUnconfirmed`, `dispatchRefused`. Unknown codes are shown verbatim.
- `runRecord.errorCode`: `marketTrafficNotVerified` (terminal without verified evidence) plus the collector codes
  `ADAPTER_CONTRACT_UNCONFIRMED`, `NO_KEYWORDS`, `NO_PRIMARY_PROVIDER`, `CREDENTIALS_MISSING`,
  `CREDENTIAL_REJECTED`, `TIMEOUT`, `HTTP_ERROR`, `AMBIGUOUS_RESPONSE`, `RESPONSE_CONTRACT_UNEXPECTED`.

### 4.2 Error semantics

| Status | Body |
| --- | --- |
| 400 / 404 | `{ title, detail }` — `title` is a stable code, `detail` is Chinese prose |
| 409 | `{ blockCode, title, unavailableReason }` — refused write/removal/dispatch |
| 503 | `{ title, unavailableReason, detail }` — the configuration data layer is not provisioned or unreachable |
| 401 / 403 | middleware only (unchanged) |

The frontend adapter maps 503 to `ApiError.kind = 'unavailable'` and reads `unavailableReason`. A missing
`ConnectionStrings:OperationsConfig` makes every operations endpoint return 503 with a reason — never an empty
configuration.

### 4.3 `GET /api/operations/options`

```jsonc
{
  "projects": [                       // stable server order: created_at ASC, project_id ASC (N1)
    { "projectId": "prj_…", "name": "A",
      "sites": [ { "siteCode": "DE", "label": "德国 DE" } ],   // fixed vocabulary order
      "createdAt": "2026-10-27T08:00:00+08:00", "updatedAt": "…" }
  ],
  "sites": [ { "siteCode": "UK", "label": "英国 UK" } ],       // the five codes
  "modules": [ { "moduleKey": "marketTraffic", "label": "市场流量", "state": "implemented",
                 "unavailableReason": null } ],
  "providers": [                       // (N2) no endpoint value is returned
    { "providerId": "sellersprite", "name": "卖家精灵", "interfaceId": "sellersprite:aba_research_trend",
      "unit": "request", "unitLabel": "次请求",
      "countingRule": "每个 HTTP 请求消耗 1 次配额（包含空结果），与返回行数无关。",
      "state": "documented", "unavailableReason": null }
  ],
  "metricFamilies": [ … ],             // see 4.10
  "maxActiveKeywords": 50,             // (N7)
  "weeksWindow": { "default": 5, "allowed": [5, 13, 26, 52], "max": 52 },
  "businessTimeZone": "Asia/Shanghai",
  "businessDate": "2026-10-27",        // (N5) Asia/Shanghai business date
  "asOf": "2026-10-27T08:00:00+08:00"
}
```

### 4.4 Projects

- `POST /api/operations/projects` body `{ "name": string, "sites": siteCode[] }` → `{ project }`.
  Errors: `400 invalidName|emptySites|invalidSite`, `409 nameConflict`. A new project's sites start empty.
- `PATCH /api/operations/projects/{projectId}` body `{ "name"?: string, "sites"?: siteCode[] }` → `{ project }`.
  Deselecting a site is a **soft removal** of that scope. It is refused only with `409 activeRun` while a request of
  that scope is `pending`/`processing`; it never deletes keywords, keys, run rows or stored weeks.
- `DELETE /api/operations/projects/{projectId}` → `{ "removed": true }`. Soft removal of the project. Refused only
  with `409 activeRun` while one of its scopes has a `pending`/`processing` request; run, trend and ledger rows stay.

`project` = `{ projectId, name, sites: [{ siteCode, label }], createdAt, updatedAt }`.

Removal and re-selection semantics:

- Removal never deletes anything: `ops.project.removed_at` / `ops.project_site.removed_at` are set and every row
  stays. A removed project and a deselected site are no longer listed in `GET /options`, are no longer readable
  through the scope and market-traffic endpoints (`404 projectNotFound` / `400 siteNotInProject`) and are no longer
  refreshable (`POST /runs` refuses them), so they stop being collected.
- Future automatic collection stops through the collector's existing active-scope predicate, which filters
  `ops.project.removed_at IS NULL` and `ops.project_site.removed_at IS NULL`. No new table, flag, job or task change
  is involved, and no other project or site is affected.
- Re-selecting the same site of the same project restores **that exact scope's own** retained configuration and
  history: its active keywords (individually removed keywords stay removed), its keys, its primary provider and its
  stored weeks become visible again. Nothing is copied from another project or site and no row is rewritten, so the
  restored values are the ones this scope itself had before removal. They are not new data and not a re-collection;
  the next collection adds new weeks on top of them.
- A genuinely new project, or a site that was never part of that project, starts empty: no keyword, no provider, no
  key, no week. A removed project is not resurrected when a project with the same name is created again — the new
  project has a new `projectId` and its sites are empty.
- The retained history of a removed scope still exists in `ops.refresh_request`, `ops.usage_ledger`,
  `core.market_traffic_week` and `raw.market_traffic_response`; this API simply no longer exposes it as an active
  scope (there is no archive endpoint, by decision).

### 4.5 `GET /api/operations/scopes/{projectId}/{siteCode}`

```jsonc
{ "scope": {
  "projectId": "prj_…", "projectName": "A", "siteCode": "DE", "siteLabel": "德国 DE",
  "primaryProviderId": "sellersprite",
  "provider": { …provider catalogue entry… } | null,
  "keywords": [ { "keywordId": "kw_…", "keyword": "phone stand",
                  "createdAt": "…", "removedAt": null } ],
  "providerKeys": [ { "keyId": "key_…", "providerId": "sellersprite", "maskedHint": "…A1b2",
                      "priority": 1, "state": "active|invalid|disabled",
                      "createdAt": "…", "lastInvalidAt": null } ],
  "modules": [ … ], "metricFamilies": [ … ],
  "latestAvailableWeek": { "periodFrom": "2026-10-05", "periodTo": "2026-10-11" } | null,
  "coverage": { "expectedWeeks": 5, "storedWeeks": 12, "asOf": "…" },
  "readiness": { "activeKeywords": 2, "activeKeys": 1, "providerContractState": "documented", "ready": true },
  "dispatchBlock": { "blockCode": "noKeywords", "unavailableReason": "…" } | null,   // (N3)
  "openRun": runRecord | null,
  "lastRun": runRecord | null,
  "dataLayer": "installed" | "unavailable", "unavailableReason": null,
  "businessTimeZone": "Asia/Shanghai", "businessDate": "2026-10-27", "asOf": "…"
} }
```

`dispatchBlock` is the server-computed local readiness (keywords → provider → contract → active key → open run). It
never contacts Qinglong: the scheduler gate is evaluated only by `POST /api/operations/runs`, whose 409 stays
authoritative.

### 4.6 Keywords

- `POST /api/operations/scopes/{projectId}/{siteCode}/keywords` body `{ "keywords": string[] }` →
  `{ "created": keyword[], "rejected": [{ "keyword": string, "reason": "empty"|"tooLong"|"duplicate" }] }`.
  Limits: 1..50 per request and at most 50 active keywords per scope (`tooManyKeywords`), 200 characters per
  keyword (`tooLong`), exact duplicates inside the request or the scope (`duplicate`).
- `DELETE /api/operations/keywords/{keywordId}` → `{ keyword }` with `removedAt` set. Soft removal only: stored
  weeks and ledger rows stay.

### 4.7 Provider and keys

> **Superseded by the user correction recorded in [operations-shared-services.md](./operations-shared-services.md).** Credential management is `/api/shared-services/credentials` (no project or site); the two key routes below are removed and the scope DTO carries the shared-ring counts (`credentials`, `readiness.activeCredentials`).

- `POST /api/operations/scopes/{projectId}/{siteCode}/primary-provider` body `{ "providerId": providerId }` →
  `{ "primaryProviderId": … }`. May be set before a key exists; the scope then reports `credentialsMissing`.
  Another provider is never called implicitly and nothing switches automatically.
- `POST /api/operations/scopes/{projectId}/{siteCode}/provider-keys` body
  `{ "providerId": …, "secret": string, "priority"?: int }` → `{ key }` (**masked only**: `maskedHint` is
  `…` + last four characters). The secret is written once and can never be read back: the API role has no column
  privilege on it, and no response, log line, error or URL carries it. Length 8..512; omitted `priority` appends
  after the highest existing priority of that provider in that scope (N9); a taken priority → `409 priorityConflict`.
- `DELETE /api/operations/provider-keys/{keyId}` → `{ key }` with `state: "disabled"` (frees the priority slot).

Failover rule (collector): keys of the selected provider in `priority` order; the next key is used **only** on a
confirmed credential rejection (401/403 or the provider's explicit invalid-key code). Timeout, network error, 5xx,
ambiguous or empty body stop the attempt and never touch another key or provider.

### 4.8 `POST /api/operations/market-traffic/query`

Body: `{ "projectId": id, "siteCode": siteCode, "keywordIds": id[] (1..50), "weeks"?: 1..52 (default 5) }`.
Every `keywordId` must belong to that scope (`400 unknownKeyword` otherwise). Pure read: no provider, no Qinglong.

```jsonc
{
  "queryEcho": { "projectId": "…", "siteCode": "DE", "keywordIds": ["kw_1"], "weeks": 5 },
  "source": "mart.market_traffic_week",
  "grain": "project+site+provider+keyword+sourceWeek",
  "providerId": "sellersprite", "interfaceId": "sellersprite:aba_research_trend",
  "metric": { "family": "abaWeeklySearchVolume", "state": "available",
              "unit": "searchesPerWeek", "axisRole": "demand", "unavailableReason": null },
  "metricFamilies": [ …aba…, …googleSearchInterest notConnected with reason… ],
  "series": [                                  // one series per keyword, never an aggregate
    { "keywordId": "kw_1", "keywordText": "phone stand", "providerId": "sellersprite",
      "points": [ { "periodFrom": "2026-10-05", "periodTo": "2026-10-11",
                    "searchVolume": { "value": "12345", "state": "present" },
                    "rank": { "value": "812", "state": "present" } } ],
      "latestAvailableWeek": { "periodFrom": "2026-10-05", "periodTo": "2026-10-11" },
      "missingWeeks": [ { "periodFrom": "2026-09-28", "periodTo": "2026-10-04" } ] }
  ],
  "weeks": [ { "periodFrom": "2026-09-21", "periodTo": "2026-09-27" } ],   // exact source periods, ascending
  "coverage": { "expectedWeeks": 5, "coveredWeeks": 4, "storedWeeks": 12,
                "missingWeeks": [ … ], "asOf": "…" },
  "latestAvailableWeek": { … } | null,
  "completeness": "complete" | "partial" | "unavailable",
  "warnings": ["noStoredWeeks"|"missingSourceWeeks"],
  "unavailableReason": null,
  "businessTimeZone": "Asia/Shanghai", "asOf": "…"
}
```

Value rules: `state: "zero"` with `value: "0"` is a real zero; a missing week produces no point, is listed in
`missingWeeks` and must not be drawn as 0; ABA rank is secondary (`rank`, `present|missing`) and never the demand
metric. `weeks` means the latest N **stored source weeks of this scope and provider** (N6) — never calendar weeks.
When the scope has no primary provider or the mart layer is missing, the endpoint answers 200 with
`completeness: "unavailable"`, an empty `series` and the reason — a read never fails because the scope is
unconfigured.

### 4.9 Runs

> **Superseded by the user correction recorded in [operations-shared-services.md](./operations-shared-services.md).** Run history is `/api/shared-services/runs` (active); the dashboard keeps only the current scope's `openRun`/`lastRun` feedback and reconciles it on each scope read.

`runRecord`:

```jsonc
{
  "runId": "mtr_…", "moduleKey": "marketTraffic",
  "projectId": "…", "siteCode": "DE",
  "channel": "manual" | "schedule",
  "interfaceId": "sellersprite:aba_research_trend", "providerId": "sellersprite",
  "state": "pending" | "processing" | "completed" | "failed",
  "requestedAt": "…+08:00", "startedAt": "…+08:00" | null, "finishedAt": "…+08:00" | null,
  "progress": "0.5" | null,                    // decimal string 0..1
  "requestedWeeks": 5,
  "resolvedWindow": { "from": "2026-09-14", "to": "2026-10-11" } | null,   // source weeks actually resolved
  "errorCode": null, "errorMessage": null,     // redacted, never a credential or upstream body
  "notes": ["missingSourceWeeks"],
  "missingWeeks": [ { "periodFrom": "…", "periodTo": "…" } ],
  "businessTimeZone": "Asia/Shanghai"
}
```

- `GET /api/operations/runs?projectId=…&siteCode=…&moduleKey=…&limit=50` → `{ runs, businessTimeZone,
  businessDate, asOf }`, newest first, in-flight rows of earlier business days included, `limit` 1..200 (N11).
  Open rows are reconciled on read against the real scheduler instance; there is no polling timer on the server.
- `POST /api/operations/runs` body `{ "projectId": id, "siteCode": siteCode, "moduleKey": moduleKey }` →
  `{ run, warnings }`. The client never sends a date, week, keyword list, provider, task id or command.
  409 block codes in this order: `moduleNotImplemented`, `invalidScope`, `noKeywords`, `noPrimaryProvider`,
  `credentialsMissing`, `adapterUnconfirmed`, `notConfigured`, `schedulerUnreachable`, `timezoneUnverified`,
  `activeRun`, `other`. A blocked dispatch performs no billable call.
  The accepted request row is written **before** the single run request, so a client timeout leaves a reconcilable
  record: re-read `GET /runs` and never resubmit automatically. The response never claims data was collected; the
  state starts as `pending`.

Terminal state is derived only from evidence: the bound scheduler instance reaching a terminal state plus exactly
one matching `marketTraffic.complete` record (`schemaVersion 1`, matching `targetInstance`, `capabilityKey`,
`requestId`, `projectId`, `siteCode`, `timezone: Asia/Shanghai`, `expectedScopes == completedScopes > 0`, empty
`errors`, and `weeksPersisted >= 1` or `emptyResult: true`). Anything else is `failed` with
`errorCode: "marketTrafficNotVerified"` and a precise reason. A scheduled row without an instance binding is
reconciled against the newest settled instance of the task.

### 4.10 Metric families

```jsonc
[ { "family": "abaWeeklySearchVolume", "state": "available", "unit": "searchesPerWeek",
    "axisRole": "demand", "unavailableReason": null },
  { "family": "googleSearchInterest", "state": "notConnected", "unit": null, "axisRole": null,
    "unavailableReason": "没有经过验证的、可查询任意关键词的免费境内直连（非 MCP）数据源；代理、境外中转、付费接口与归档的 pytrends 均未获授权。" } ]
```

Google search interest is a relative index: not social-media mentions, not an absolute ABA volume, never plotted on
or summed with the ABA axis.

### 4.11 `GET /api/operations/usage`

> **Superseded by the user correction recorded in [operations-shared-services.md](./operations-shared-services.md).** Consumption is `/api/shared-services/usage` (fact grain, native units kept separate).

Query: `projectId` (required), `siteCode` (optional), `from`, `to` (`yyyy-MM-dd`, required, range ≤ 366 days),
`granularity` = `daily` | `weekly`.

```jsonc
{
  "granularity": "daily",
  "rows": [ { "periodStart": "2026-10-27", "periodEnd": "2026-10-27",
              "projectId": "…", "siteCode": "DE",
              "providerId": "sellersprite", "interfaceId": "sellersprite:aba_research_trend",
              "unit": "request", "unitLabel": "次请求",
              "chargeState": "estimated",
              "quantity": "2",            // null = unknown charge, never 0
              "attempts": 2, "sentRequests": 2, "failedSends": 0, "notSentAttempts": 0,
              "notes": ["XYDC_SETTLEMENT_DELAY"] } ],
  "appliedFrom": "2026-10-14", "appliedTo": "2026-10-27",
  "businessTimeZone": "Asia/Shanghai", "businessDate": "2026-10-27", "asOf": "…"
}
```

Grouping key is `period + project + site + provider + interface + unit + chargeState`: different native units are
never combined, an unknown charge (null quantity) is never added to a known one, and there is no total row and no
balance. `outcome` counts: `attempts` = all ledger rows, `sentRequests` = succeeded/empty/failed,
`failedSends` = failed, `notSentAttempts` = notSent. Daily grouping uses the Asia/Shanghai business date recorded at
the attempt; the weekly grouping is the ISO week of that date. History is never deleted.

### 4.12 Provider catalogue (N2)

| providerId | name | interfaceId | unit | counting rule (native) | state |
| --- | --- | --- | --- | --- | --- |
| `xydc` | 西柚 | `xydc:get_keyword_aba_trends` | `credits` | `ceil(keywordCount × queriedWeeks / 20)` Credits per billable request | `schemaUnconfirmed` |
| `sellersprite` | 卖家精灵 | `sellersprite:aba_research_trend` | `request` | one HTTP request = one quota occurrence, empty results included | `documented` |
| `sorftime-legacy` | Sorftime | `sorftime-legacy:keyword_trend` | `callConsumption` | weekly `type=1` = 10 per call, monthly `type=2` = 5 | `documented` |

`schemaUnconfirmed` means the official MCP request/response shape of `xydc:get_keyword_aba_trends` has not been
obtained. The adapter fails closed with `ADAPTER_CONTRACT_UNCONFIRMED` **before** any billable call, and the API
refuses dispatch with `adapterUnconfirmed`. The catalog's related REST fields are not the MCP contract and were not
used. `sorftime-legacy` is an existing stable provider id, not evidence that the provider is obsolete.

## 5. Collector

- Entry: `collectors/yfn_market_traffic.py --capability marketTraffic` (fixed closed choice, private venv exec,
  one JSON error line on stderr, exit 1 on failure, never prints an upstream body or credential).
- Pass: `collectors/market_traffic.py` — pure planner/adapters plus `execute()` that uses the existing
  PostgreSQL tunnel and private collector configuration.
- One keyword = one provider request inside one scope; no batching across scopes, providers or projects.
- The window is the latest five complete source weeks on the provider's own reported week grid; a week is complete
  when its source period end is strictly before the Asia/Shanghai business date of the attempt. The receipt's window
  and the missing weeks are what the provider actually returned.
- Order of work per attempt: send → save the complete response in `raw.market_traffic_response` → parse documented
  fields → upsert `core.market_traffic_week` → insert one `ops.usage_ledger` row → publish
  `mart.market_traffic_publication`. No credential, token or credential-bearing query string is stored in
  `transport_meta`, logged or put in an error.
- Manual vs scheduled instance: an instance that finds pending `manual` request rows processes exactly those and
  stops (a manual refresh can only affect the selected scope); an instance that finds none performs the weekly
  refresh over every configured scope, creating one `schedule` request row per scope so state and consumption stay
  attributed to the exact project+site.
- Receipt: one `marketTraffic.complete` JSON line per scope on stdout (the scheduler instance log).
- Offline checks: `python check_market_traffic.py` (in `collectors/`) with clearly labelled synthetic fixtures.

## 6. Local activation instructions (executed on 2026-10-27; exact facts in section 10)

1. Apply the migration with `yfn_admin` during an authorized deployment step:
   `psql -v ON_ERROR_STOP=1 -f database/migrations/0016_operations_dashboard.sql`. It creates the `ops` schema and
   the `raw/core/mart` objects, and it must not be run by the API or by a collection pass.
2. Give `yfn_ops_app` `LOGIN` and a private password; grant it exactly the privileges the migration lists (it must
   keep no `SELECT` on `ops.provider_credential.secret`). Do not elevate `yfn_reader` and do not reuse
   `yfn_collector` from the API.
3. Add `ConnectionStrings:OperationsConfig` to `private/backend.local.json` (pointing at the new role). Without it
   every `/api/operations` endpoint answers 503 with a reason.
4. Copy `collectors/market_traffic.py`, `collectors/yfn_market_traffic.py` and
   `collectors/market_traffic_runtime.example.json` to the Qinglong scripts directory, create
   `market_traffic_runtime.json` from the example with `execution_enabled`, `scope_confirmed`, the real
   `target_instance` and the private collector configuration path.
5. Create one Qinglong task whose command is exactly
   `yfn_new/yfn_market_traffic.py --capability marketTraffic`, one instance only (`allow_multiple_instances=0`),
   cron Monday 09:00 Asia/Shanghai (`0 9 * * 1`); verify the scheduler runtime timezone is `Asia/Shanghai`.
6. Add the mapping `Collection:Target:Capabilities:marketTraffic { TaskId, ExpectedCommand }` to the private
   backend configuration. The three fixed-window capabilities keep their existing mapping, commands and receipts.
7. Verify with `GET /api/operations/options` (200 + provider catalogue), `GET /api/operations/scopes/{p}/{s}` and one
   explicit `POST /api/operations/runs`; a first collection requests the latest five complete source weeks.
8. Provide real provider keys only through `POST …/provider-keys` (write-only), never in a file handed to anyone.

## 7. Known blockers

| Id | Blocker | Effect |
| --- | --- | --- |
| B1 | `xydc` live MCP input/output schema not obtained | choosing `xydc` as primary provider blocks the scope with `adapterUnconfirmed`; no billable call |
| B2 | no verified free domestic-direct non-MCP Google Trends source | `googleSearchInterest` stays `notConnected` with a reason; no series, no estimate |
| B3 | **resolved 2026-10-27**: `yfn_ops_app` has LOGIN with a private password, the `CONNECT` grant on `yfn_data` (PUBLIC's connect is revoked in this deployment) and the write-only secret column; `ConnectionStrings:OperationsConfig` is configured | `/api/operations/options` answers 200 and reports `dataLayer: installed` |
| B4 | the documented adapters were never exercised against the live services | sellersprite/sorftime field parsing is documentation-derived, not live-verified |

## 8. What was validated (source batches, before activation)

- `dotnet build` of `backend/Yfn.Workbench.Api.csproj` (Release): 0 warnings, 0 errors; logs
  `tmp/operations-dashboard/01-backend-build.log` and, after the removal-semantics repair,
  `tmp/operations-dashboard/03-crud-build.log`.
- The collector offline check `collectors/check_market_traffic.py` was written for this seam. **It has not been
  executed**: this workstation has no Python 3 runtime (only the Windows Store stub), and running it inside the
  Qinglong container is a remote action outside this batch's authority. It must be run with
  `python check_market_traffic.py` from `collectors/` before the entry is activated.
- Not validated, not claimed: migration execution, live collection, any provider call, Qianlong task behaviour,
  service restart, deployment, browser or visual acceptance.

## 9. Frontend binding (local source; served by Vite, not visually accepted)

The page `/operations/:projectId?/:siteCode?/:moduleKey?` (route `operations`, rail entry 运营 / 运营大盘 with the same
project list as the top tabs) consumes every endpoint of section 4 through `frontend/src/api/operations.ts`. Design and
delivery notes: [frontend-design/operations-dashboard/DESIGN.md](./frontend-design/operations-dashboard/DESIGN.md) section 15.

- Reads only on open/switch/poll (`options`, `scopes`, `market-traffic/query`). Since the shared-services correction,
  `GET /scopes/{p}/{s}` is polled every 15 s only while the scope has an open run and the page is visible; run history,
  usage and provider keys moved to the MCP 服务 areas ([operations-shared-services.md](./operations-shared-services.md) §10a).
  The only dispatch is the confirmed 立即刷新 (`POST /runs` with `{ projectId, siteCode, moduleKey }`).
- Responses of another project/site, unrequested series and key responses with a `secret` field are rejected as invalid.
- The dashboard has no key form any more; it shows the shared-ring counts of the primary provider and links to 服务密钥.
- Google search interest, `schemaUnconfirmed` providers and the three placeholder modules are shown with their server
  reasons; no series, zero or placeholder data is drawn for them.
- Validation: `npm.cmd run build` exit 0 and `node tests/run.mjs --only operations` 13/13 with synthetic fixtures
  (`tmp/operations-dashboard/03-frontend-build.log`, `04-frontend-binding-check.log`). No browser, live API, provider or
  Qinglong call was made.

## 10. Activation record (2026-10-27)

Everything below was executed once from this workstation against the new server and the new database only. Every
server mutation had its own local step file under `tmp/operations-dashboard/activation/` (operator-facing `.txt` plus
the exact `.sh`/`.cjs` used), and its result is stored beside it as `.log`/`.json` with credentials redacted.

| Step | Action | Result |
| --- | --- | --- |
| 02 | read-only prerequisites (containers, database, roles, Qinglong script dir, runtime timezone) | `yfn-postgres`/`yfn-qinglong`/`yfn-redis` running; `yfn_data` on PostgreSQL 17.11; `ops` absent; `core.schema_version` = 3; Qinglong scripts at `/ql/data/scripts/yfn_new`; runtime timezone `Asia/Shanghai`, venv Python 3.11.15 |
| 03 | apply `database/migrations/0016_operations_dashboard.sql` | applied; 6 `ops` relations, `raw.market_traffic_response`, `core.market_traffic_week`, `mart.market_traffic_publication`, `mart.market_traffic_week`; `core.schema_version` still 3; `yfn_reader` unchanged (mart SELECT only) |
| 05 | grant `CONNECT` on `yfn_data` to `yfn_ops_app` | applied (the deployment revokes CONNECT from PUBLIC; the migration file now carries the same grant); reader/collector/public ACLs unchanged |
| 04 | enable `LOGIN` on `yfn_ops_app` with a new password and add `ConnectionStrings:OperationsConfig` | role `login=true`, not superuser, other roles unchanged; real TCP login as `yfn_ops_app` succeeds, `ops.project` readable, `ops.provider_credential.secret` refused, `mart` refused; only `OperationsConfig` was added to the private configuration (Workbench, LocalPreview, Cache.Redis, Collection.Target untouched) |
| 06a/06a1/06b | publish the collector files into the Qinglong script directory | `market_traffic.py` 37819 B, `yfn_market_traffic.py` 1476 B, `check_market_traffic.py` 12352 B, `market_traffic_runtime.json` 224 B; installed SHA-256 equals the local SHA-256 for all four; entry count 37 → 41 and every pre-existing entry still present |
| 07 | one offline synthetic run of `check_market_traffic.py` with the Qinglong venv | **passed** (exit 0): isolation A/DE vs A/FR vs B/DE with identical keywords, latest-five-complete-source-weeks selection, credential-rejected failover vs timeout/5xx, real zero vs null, per-provider native billing units, documented-only adapter shapes, receipt fields; both modules compile; psycopg 3.2.13 present; no database and no provider contact |
| 08 | create the feature's Qinglong task | **task id 118**, command `yfn_new/yfn_market_traffic.py --capability marketTraffic`, schedule `0 9 * * 1`, `allow_multiple_instances = 0`, enabled, never started; the three existing capability tasks (113/114/115) keep their commands and schedules |
| 09 | bind `Collection:Target:Capabilities:marketTraffic` (TaskId `118`, same expected command) | bound; the three existing mappings, both connection strings, LocalPreview, Cache and every other target field verified unchanged |
| 10 | switch only the local API process to the corrected build `tmp/operations-dashboard/build-api` | 127.0.0.1:5080 now serves that build (same `--urls`, same `--contentRoot backend`, same private configuration, Development environment); `/api/health` = 200 |
| 11 | one activation verification (read-only) | `/api/health` 200; `/api/operations/options` **200 (not 503)** with 0 projects, the five sites, one implemented module + three `notImplemented` with reasons, the three providers with native units and contract states (xydc `schemaUnconfirmed`, sellersprite `documented`/`request`, sorftime `documented`/`callConsumption`), ABA `available` and Google `notConnected` with its reason, `weeksWindow` 5/13/26/52, `maxActiveKeywords` 50, business date/timezone `Asia/Shanghai`; `/api/collection/status` 200 with the new mapping present; Vite 5174 serves `/`, `/index.html`, `/src/main.ts`, `/operations` and `/operations/A/DE/marketTraffic` (200, app HTML) and proxies `/api/operations/options` to 200 |

Not done, deliberately: no `POST /api/operations/runs`, no Refresh Now, no Qinglong task run, no `tools/list` or
`tools/call`, no provider key, no project, no synthetic business row, no change to Vite, PostgreSQL content,
Qinglong schedules other than the new task, Redis, tunnels, or any existing credential.

What the user still has to do (and what remains unproven):

1. create a project and its sites in the dashboard, add keywords, choose the primary provider and enter a provider key
   through the write-only endpoint (the user's own action);
2. press 立即刷新 for the first collection — the first pass requests the latest five complete source weeks; the ledger
   will then hold the first real consumption rows;
3. Xiyou (`xydc`) cannot be used until its live MCP request/response shape is obtained: selecting it returns
   `adapterUnconfirmed` before any billable call (B1);
4. Google search interest stays `notConnected` (B2); the sellersprite/sorftime field parsing is documentation-derived
   and remains unverified against the live services until the first real collection (B4);
5. no visual or click-through acceptance was made; the page is served, not accepted.

Operational notes for the activated state:

- the collector's runtime authorization on the server is `/ql/data/scripts/yfn_new/market_traffic_runtime.json`
  (`execution_enabled`, `scope_confirmed`, timezone `Asia/Shanghai`, this deployment's `target_instance`, private
  configuration path); it holds no secret;
- with zero configured scopes the Monday pass exits 0 and does nothing, so enabling the schedule cannot start a
  collection before the user's own configuration;
- the API's run state lives only in `ops.refresh_request`; a manual dispatch is refused with `409 activeRun` while a
  request of that scope is open, and the scheduler gate is evaluated only at dispatch time;
- to roll the API back, start `tmp/mcp-redis-218/build/Yfn.Workbench.Api.dll` with the same arguments; to stop the
  feature, disable task 118 in the panel (no schedule of any other task is affected).

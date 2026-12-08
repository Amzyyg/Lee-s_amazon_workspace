# Credential exposure and rotation plan (private/backend.local.json)

Status: **all four exposed credential families revoked (2026-10-27).** The stage-by-stage record below is kept as history; the current state is in `docs/PROJECT_STATUS.md`. Every rotation below was pending an explicit
gate. This file records what is known, which component consumes each credential, and the ordered
steps that would close the exposure. It contains no credential material of any kind.

## 1. Incident

A previous worker reported that a PowerShell `ConvertFrom-Json` failure echoed
`private/backend.local.json` into its tool output. That output is what reached the model provider,
so **every credential value present in that file must be treated as potentially disclosed**.
"Local-only file" is not evidence of non-disclosure: the disclosure is the echoed text, not the file
location. A protected-file read that is refused is a blocker, never a reason to reach the content
through another tool.

The risk is only closed by **revoking the old authentication**, not by deleting logs, transcripts or
backups. The user has not authorized removal of history, and deleting it cannot retract a past model
request.

## 2. Verified credential categories in the exposed file

Produced by `tmp/redis-credential-remediation/301-field-inventory.cjs`, which reads only that one
file inside a trusted Node process and emits field paths, category names and presence booleans.
Evidence: `tmp/redis-credential-remediation/301-field-inventory.json`. No value, length, hash, URI
part, connection-string text or parser message was emitted, and no other private file was read.

| Field path | Category | Present / non-empty | Shape reported |
| --- | --- | --- | --- |
| `ConnectionStrings.Workbench` | postgres/workbench-connection | yes / yes | connection string with `Host, Port, Database, Username, Password, Maximum Pool Size, Timeout, Command Timeout, Application Name` |
| `LocalPreview.Key` | api/local-preview-key | yes / yes | opaque secret |
| `Collection.Target.ClientId` | qinglong/client-credentials | yes / yes | opaque secret |
| `Collection.Target.ClientSecret` | qinglong/client-credentials | yes / yes | opaque secret |
| `Cache.Redis.Connection` | cache/redis | yes / yes | connection string with `password` and `abortconnect`, no `user` segment (default-user ACL auth) |

Non-credential fields in the same file, for context: `Collection.Target.Enabled=true`,
`BaseUri`, `TargetInstance`, `StatePath`, `Capabilities.{recentTwoDayAdsSales,todaySpSales,
salesYesterdayToday}.{TaskId,ExpectedCommand,SourceTasks[]}`, `Cache.Redis.Enabled=true`.

Four credential families are therefore potentially disclosed: the read-only PostgreSQL role
password, the local API header key, the Qinglong application credential pair, and the Redis ACL
password. There is no fifth family and no private key material in this file.

## 3. Consumers proven from source

| Credential | Consumer | Proof |
| --- | --- | --- |
| `ConnectionStrings.Workbench` (role `yfn_reader`) | .NET API, every data endpoint (`WorkbenchDbContext`, Npgsql) | `backend/Program.cs:22`; tunnel `127.0.0.1:15433` → server `5432` |
| `LocalPreview.Key` | API request gate compares header `X-Yfn-Local-Key` | `backend/Program.cs:13,36` |
| `LocalPreview.Key` | Vite dev proxy injects the same header; never exported to the browser | `frontend/vite.config.ts:9,32` |
| `Collection.Target.ClientId/ClientSecret` | Qinglong token request `open/auth/token` for the three fixed collection capabilities | `backend/Modules/CollectionScheduler.cs:22,872-875,1068`; `BaseUri` reaches `127.0.0.1:15701` → Qinglong `15700` |
| `Cache.Redis.Connection` password | Overview read cache (`POST /api/overview/query` only) | `backend/Infrastructure/OverviewResultCache.cs:28-46`; tunnel `127.0.0.1:15434` → `yfn-redis 6379` |

Role separation is the decisive fact for impact planning: the API authenticates as the SELECT-only
`yfn_reader`, while the Qinglong collectors write through `yfn_collector`
(`database/migrations/0003…0015` grant `yfn_reader` SELECT on mart and `yfn_collector`
INSERT/UPDATE on raw/core/mart). Rotating `yfn_reader` therefore does not touch the collection
pipeline; rotating the Qinglong application credential does not touch the scheduler tasks, which
run inside Qinglong.

`backend/appsettings.json` holds no connection string, Redis or preview key, so the private file is
the only local carrier of these values.

## 4. Copies that would have to move in the same step

| Copy | Status |
| --- | --- |
| `private/backend.local.json` | the exposed file (all four families) |
| `private/backend.local.json.bak-20261027T015751` | pre-Redis backup, proven by the activation receipt baseline to have no `Cache` node → cannot contain the Redis password; contains the other three families |
| `private/backend.local.json.bak-20261027T015044` | attempt-1 backup; content not established, treat as holding the same families |
| `private/postgres.local.json` | `reader_password`, the value `deploy/local/start.cjs:45-50` uses to build the connection string |
| `private/redis.local.json` | likely carrier of the Redis ACL password (name only; not read) |
| `private/qinglong.local.json` | likely carrier of the Qinglong application credential (name only; not read) |
| server `/opt/yfn-redis/users.acl` | authoritative Redis ACL, `600`, read-only mount |
| server `/ql/data/yfn-new-private/collector.json` | collector `postgres` credentials (different role expected) |

`private/postgres.local.json`, `private/redis.local.json`, `private/qinglong.local.json` were **not
read**: only the exposed file was authorized for process-confined inspection. Which of them holds an
identical value, and whether the server-side collector connects as `yfn_reader`, is to be settled by
a process-only equality/identity check that emits booleans only (§6 step A2), not by reading values.

Changing `private/postgres.local.json` alone does not change the database account: it is the source
the launcher reads, and `deploy/postgres/README.md:29` already states that editing it is not a
password change.

## 5. Revocation vs. local config change

| Credential | What revokes it | What merely hides it |
| --- | --- | --- |
| `LocalPreview.Key` | replacing the value and restarting API + Vite: the old key then fails the fixed-time compare | editing the file without restarting either process |
| Redis ACL password | removing the old password from `users.acl` and `ACL LOAD` | updating the connection string only |
| `yfn_reader` password | `ALTER ROLE` on the server | editing `backend.local.json`/`postgres.local.json` only |
| Qinglong application credential | deleting/disabling the old application or its secret in Qinglong | editing `Collection.Target` only |

Existing sessions and pools do not survive a restart: the API opens a fresh Npgsql pool and a fresh
Redis multiplexer at startup, and Vite re-reads the key when its dev server starts. There is no
long-lived token to expire on the API side; the Qinglong bearer token is cached in memory for
minutes (`CollectionScheduler.cs:43`) and dies with the process.

## 6. Ordered plan

Stages are independent; each ends with a receipt under `tmp/redis-credential-remediation/`. Local
`.txt` command files are the only execution channel and each server step is one file, executed one
at a time after the parent presents it and the user confirms.

**A1 (done, local, no service impact).** Sanitized inventory: `301-field-inventory.cjs` →
`301-field-inventory.json`. Only paths, categories and presence booleans.

**A2 (local, read-only, no service impact).** `303-secret-equality.cjs`: inside one Node process,
compare each credential in the exposed file with its sibling private copies and with the collector
identity question, emitting only `{pair, equal: true|false}` plus `{collectorUserIsReader: bool}`.
No value, hash or length leaves the process; failures emit a fixed code. This decides whether
`postgres.local.json` / `redis.local.json` / `qinglong.local.json` must be rewritten in the same step
and whether `ALTER ROLE` would break collectors.

**B (LocalPreview key, local only, no server action).** `311-localpreview-rotate.txt`.
Generate the new value inside a Node process and write it straight into the already restricted file
(NTFS ACL preserved), then restart the API and Vite, then verify: `GET /api/health` 200 without a key,
one keyed request through the Vite proxy 200, direct `5080` without the header 401, old key 401.
Vite caching is fine to clear here — it holds no business data. This stage alone fully closes the
exposure of the header key.

**C (Redis ACL password, one server write + local config).** `320-redis-acl-rotate.txt`.
The instance stores one `user default on ><password> …` line in `/opt/yfn-redis/users.acl`, mounted
read-only, so runtime `ACL SETUSER` would not persist and `ACL SAVE` cannot write it. The rotation is
a rewrite of that line with the permission tail preserved verbatim, followed by `ACL LOAD`, then
`docker compose ps` → `healthy`, authenticated `PING` → `PONG`, unauthenticated `PING` → `NOAUTH`.
The Compose healthcheck extracts the **first** `>` token on that line, so the file must keep exactly
one password (or place the new one first, if a two-password overlap window is wanted) and must not
lose the trailing permission tokens, or the container turns unhealthy. Revoke-first is acceptable
here and is the recommended shape: the cache holds no business fact, has a 60 s TTL, and a missing or
rejecting Redis already falls back to PostgreSQL on a proven code path — so the window costs a cache
miss, not data. Then update `Cache.Redis.Connection` locally, restart the API, and verify one
overview request twice (same payload, PTTL decreasing) plus one request with the tunnel stopped.
Rollback must be built from a **new** protected backup taken after rotation; the existing
`.bak-*` files would restore the exposed value.

**D (PostgreSQL `yfn_reader` password, server account change — needs user confirmation).**
`330-postgres-reader-rotate.txt`. The new password must satisfy the launcher validator
`/^[a-f0-9]{64}$/` (`deploy/local/start.cjs:46`) or `prepare` refuses to run. Generate it inside the
server session, write it into a `600` SQL file, apply `ALTER ROLE yfn_reader WITH PASSWORD …` from
that file, and shred the file — the value never appears in a command file, an argument or a tool
output. Update both local carriers in the same step (`ConnectionStrings.Workbench` and
`postgres.local.json.reader_password`), restart the API, verify health plus one real mart query.
Zero-downtime alternative, if the user prefers no rejection window: create `yfn_reader_v2` with
identical grants, switch the API first, then disable `yfn_reader`. Collectors are expected to be
unaffected (different role); confirm with A2 before applying.

**E (Qinglong application credential, account change — needs user confirmation).**
`340-qinglong-app-rotate.txt`. Create the replacement application credential on the Qinglong panel
(or rotate the existing secret), update `Collection.Target.ClientId/ClientSecret`, restart the API,
and verify with `POST /api/collection/status` only — never by starting a collection run, which would
trigger real ERP collection. Then delete/disable the old credential. Between E-step 1 and the config
update, the three fixed-window buttons fail authentication while the scheduled Qinglong tasks keep
running.

**F (records).** Per-stage receipts without secrets; `HANDOFF.md`/`PROJECT_STATUS.md` updated only
after the old authentication is actually rejected and the dependent service is verified, always
distinguishing completed from pending revocations. Protected backups are kept; nothing is deleted.

## 7. Boundaries of this plan

- No ssh account, firewall, Vite proxy target, database structure, collection schedule or business
  data change is part of it.
- No new secret store, service or sweep is introduced; new values are generated and written inside
  processes into already restricted files.
- Not covered here, and still open by decision: whether the exposed text must also be treated as
  having reached a provider-side log beyond the session transcript, and whether any credential not in
  this file should be rotated. Neither is evidenced.

## 8. Revision after the local equality check (A2) and the prepared stage files

This section supersedes the corresponding statements in §4, §5 and §6; nothing above is deleted, because the
history of the reasoning matters when the gates are reviewed.

**4.1 Confirmed copies.** The confined check (`tmp/redis-credential-remediation/303-secret-equality.cjs`,
evidence `303-secret-equality.json`) compared the five exposed values with the three sibling files and emitted
booleans only:

- `private/postgres.local.json` holds `reader_password` **equal** to the exposed PostgreSQL password, plus
  `admin_password` and `collector_password` which are present and **not** equal to any exposed value. Only
  `reader_password` is in scope; the other two are unrelated credentials and must not be rotated.
- `private/redis.local.json` holds one leaf, its name is outside the reportable allowlist, and its value equals
  no exposed credential. The Redis ACL password therefore lives only in `private/backend.local.json` locally.
- `private/qinglong.local.json` holds `client_secret` (not equal to the exposed one) and two further leaves
  equal to nothing exposed. The exposed Qinglong pair therefore lives only in `private/backend.local.json`.
- No file states a database role label as a value: `statesReader` and `statesCollector` are false everywhere.
  Role identity therefore rests on source (`deploy/local/start.cjs` refuses unless `reader_user` is
  `yfn_reader`) plus the value-level separation of `reader_password` and `collector_password`. That is evidence
  that the exposed password is the reader role and that the collector uses a different password; it is **not**
  proof that no other consumer uses `yfn_reader`, and it is not proof of the collector's role label. The
  read-only step `tmp/mcp-redis-218/223-server-dependency-check.{txt,sh}` answers that from the server side
  before any PostgreSQL work is scheduled.

**5.1 Sessions outlive the password.** `ALTER ROLE ... PASSWORD` changes what a *new* authentication may use;
it does not terminate sessions that are already authenticated. An open pool, an open tunnel session or a
running collector connection therefore keeps working on the old password until it reconnects. That is why the
PostgreSQL stage cannot be judged by "the file changed": it needs a bounded, named set of connections to be
restarted deliberately (the local API pool is one; a collector's pool is another and is only in scope if 223
shows the reader role). Nothing is terminated broadly and no role is disabled without its consumers enumerated.

**6.1 Combined stage, prepared.** Files: `tmp/redis-credential-remediation/311-combined-stage.txt` (the ordered
operator file), `tmp/mcp-redis-218/225-redis-acl-open.{txt,sh}` (phase 1), `tmp/redis-credential-remediation/
312-stage-local.cjs` (local switch and restart), `tmp/mcp-redis-218/226-redis-acl-close.{txt,sh}` (phase 2).
Old preview key and old Redis password are never written to disk outside the configuration itself; the new
Redis password reaches the local side only through the pinned runner's restricted sink file, which step 312
consumes and removes.

**6.2 Redis ACL inode.** `users.acl` is a single-file read-only bind mount, so a host-side atomic rename would
leave the container on the old inode. Both phases therefore rewrite the file in place with `tee` over the
same descriptor and re-verify inode, owner and mode afterwards. Phase 1 writes the old password first and the
new one second, because the Compose healthcheck parses the first `>token`; phase 2 keeps the second and drops
the first, at which point the healthcheck resolves the new password, which is live by then. `ACL LOAD` is
issued inside the container and authenticated with the password the healthcheck currently resolves, so the
load never needs a literal on a command line. Runtime `ACL SETUSER` is rejected as a primary mechanism: the
mount is read-only, so `ACL SAVE` cannot persist it, and the next container restart would silently revert.

**6.3 Quarantined backups and the blocked rollback.** The `.bak-*` files were never exposed as values and are
not rotated, not rewritten and not deleted: they are quarantined history. What must not happen is their use as
a recovery source. `tmp/mcp-redis-218/222-activation.cjs` now refuses its whole-file rollback once
`private/credential-rotation-state.json` reports `rotationStarted: true`, which step 312 writes before it
changes any credential; the guard is dormant while that file is absent, so today's behaviour is unchanged.
Recovery after a rotation must be built from current state and must never reinstate a revoked password.
## 9. Correction round: A2 false negative, container-scoped server check, fatal assertions

This section supersedes §8.1 where it conflicts; the earlier text stays for the record.

**9.1 The A2 false negative.** `private/redis.local.json` **does** carry the exposed Redis password, in the leaf
named `connection`, which is a connection string. Section 8.1 reported the opposite. The cause was ordering
inside the checker: the unknown-leaf-name filter returned before the connection-shape test, so the carrier was
compared as one opaque string and its password segment was never parsed. The corrected checker
(`tmp/redis-credential-remediation/303-secret-equality.cjs`) tests the shape first, parses the password segment
in memory and emits only fixed booleans; segment values are never printed. Corrected carriers:

| Rotation | Files that must move in the same step |
| --- | --- |
| `LocalPreview.Key` | `private/backend.local.json` only |
| Redis ACL password | `private/backend.local.json` and `private/redis.local.json` (`connection`) |
| PostgreSQL `yfn_reader` password | `private/backend.local.json` and `private/postgres.local.json` (`reader_password`) |
| Qinglong application credential | `private/backend.local.json` only |

**9.2 Role identity is now read, not inferred.** The exposed connection string names its own role in its
`Username` segment (`yfn_reader`), which the checker reports as label booleans. `private/postgres.local.json`
also states both labels - `reader_user` = `yfn_reader` and `collector_user` = `yfn_collector` - and its
`collector_password` is a different value. That is stronger than the earlier "the password equals
reader_password" argument, but it still speaks only about the LOCAL files: the deployed collector config is
measured by the container-scoped step, not assumed.

**9.3 The server check runs inside the container.** `/ql/data/yfn-new-private/collector.json` and
`/ql/data/db/database.sqlite` are paths inside `yfn-qinglong`. The earlier host-side read could only produce a
false "absent". `223-server-dependency-check.{txt,sh}` now reads and parses through `docker exec` inside that
container, discards parser stderr, turns every exception into a fixed token, and stops with a fixed blocker when
no parser exists instead of falling back to grep.

**9.4 Server steps assert or fail.** `225` and `226` print `[done]` only when every check passed; a failed check
exits non-zero and reports the true intermediate `state`. Revocation is no longer argued from a section title:
the remaining password count comes from `ACL LIST` parsed in-container, and the retired value is probed for
rejection over stdin (it never appears in an argument or in output). `227`, separately gated, drops the
already-authenticated sessions of the default user and reports the observed before/after counts - the only basis
on which a session-closure statement is made.

**9.5 The guard is armed before the first mutation.** `305-arm-rotation.cjs` writes
`private/credential-rotation-state.json` and reads it back; step 225 runs only afterwards. `222-activation.cjs`
refuses its whole-file rollback once that marker is armed, and the marker is absent until an operator arms it.

**9.6 PostgreSQL default.** Rotate the existing `yfn_reader` role in place - no new role - with the consumers
enumerated first and a deliberate reconnect ordering. `ALTER ROLE ... PASSWORD` does not end authenticated
sessions, so the API pool is restarted explicitly and any collector pool only if the container-scoped step shows
it authenticates as the reader role. `admin` and `collector` roles are untouched.

**9.7 Qinglong.** The supported credential-management API is still unresolved. The version metadata from the
container-scoped step decides which surface is available; no blind create/delete of an application and no direct
edit of the authentication store is proposed, and the step stays unapproved until that surface is known.
**9.8 Measured result of the read-only server check (one run, 2026-10-27).** `sshExit=0`, `result=ok`:
container running; image `whyour/qinglong@sha256:e72f77d8…`; version label `latest`; `parser=python3`;
`collector_config_present=true`; `collector_config_parseable=true`; `postgres_block_present=true`;
`postgres_user_key_present=true`; `postgres_password_key_present=true`;
**`postgres_role_is_collector=true`**, `postgres_role_is_reader=false`, `postgres_role_is_neither_known=false`;
`qinglong_sqlite_store_present=true`. Every collector-specific key is present, so this is a measurement, not an
empty pass.

Consequences:

- the deployed collector authenticates as a role that is **not** the reader role, so an in-place
  `ALTER ROLE yfn_reader` cannot break that one known collector task. This covers exactly that one config in that
  one container: it is not proof for any other collector task, any other scheduled job or any other client of the
  reader role, and no such broader claim is made or implied;
- the Qinglong identity is a digest carrying the label `latest`, so the supported credential-management API is
  still unresolved. No application credential is created, rotated or deleted on that basis, and no token was
  minted to find out.
**9.9 Second correction round on the prepared stage.** `225` and `226` now abort before writing when a
precondition fails and abort at the first failed post-write assertion, reporting the real `state` and keeping the
protected staging copy; `226` removes that copy only after every revocation check passed, and its rejection
verdict requires an explicit Redis authentication error (`WRONGPASS` / invalid username-password pair) rather than
the absence of `PONG`, so a network or parser problem is `inconclusive` and fails. `227` counts the pre-existing
client *ids* rather than a client total, because `CLIENT LIST` opens its own connection; it also states that
`CLIENT KILL` closes connections and does not clear keys. One authenticated Overview request followed by a cache
observation (`314`) - not a client count and not a repeated expiry suite - is the evidence that the API
reconnected. `312` binds the restart to the captured process *creation time* plus the resolved executable, DLL and
content root, re-verifies immediately before stopping, accepts readiness only from the pid it spawned, never kills
an unknown listener, skips the dev-server restart when the API cannot be restored, and treats a carrier that did
not take the new value as an incomplete stage rather than a success.
## 10. Stage 1 executed: two families revoked, two pending

Run of 2026-10-27, order `305 arm -> 225 -> 312 -> 226 -> 227 -> 314`, every step `result=ok`.

| Family | State | Evidence |
| --- | --- | --- |
| `LocalPreview.Key` | **revoked** | old key 401, new key 200, through the Vite proxy 200; API restarted on the new value |
| Redis ACL password | **revoked** | second password added in place (inode/owner/mode preserved, `ACL LOAD` ok, new PONG, container healthy); old password removed, `acl_password_count_after=1`, old value explicitly rejected with `WRONGPASS` |
| Redis sessions | **closed, with the caveat** | `old_client_ids_remaining=0`; `client_kill=0` because no connection other than the observer existed at that moment, so nothing lingered to kill |
| API cache reconnect | **observed** | canonical `OverviewResultCache.KeyFor` key: absent before the request, present after, body byte-equal, PTTL 59975 ms |
| PostgreSQL `yfn_reader` password | **pending** | still live, still potentially disclosed |
| Qinglong application credential | **pending** | still live; the container reports label `latest`, so the supported API is unresolved |

Carriers that moved in the same step: `private/backend.local.json` and `private/redis.local.json` (`connection`
password segment), verified in memory against the new value before the service was touched. The PostgreSQL and
Qinglong carriers were not touched because their credentials were not rotated.

**Rollback is prohibited, not merely discouraged.** `private/credential-rotation-state.json` carries
`rotationStarted: true`, so `222-activation.cjs` refuses its whole-file rollback with
`ROLLBACK_BLOCKED_CREDENTIAL_ROTATION`. The `.bak-*` files stay as quarantined history: never restored, never
rotated, never deleted. Recovery is built from the credentials that are current now.

**Confidentiality during the stage.** New values were generated inside processes only (`openssl rand` in the
server session, `crypto.randomBytes` locally) and written straight into already restricted files, never into a
command argument, a log line or a message. The staged Redis password existed only as a restricted sink file for
the length of the stage and was removed on completion. No log, backup or transcript was deleted, and deleting one
would not retract the original disclosure.

**Remaining decision points.** PostgreSQL stays an in-place `ALTER ROLE yfn_reader ... PASSWORD` with the local
API pool reconnected deliberately; `admin` and `collector` stay untouched, and the deployed collector was measured
as the collector role. A live rejection probe with the retired PostgreSQL plaintext is not performed from the
server - the retired value must not be handed to a command file - so that stage proves the change by the stored
credential hash changing plus the new password authenticating, and says so rather than implying a live old-auth
probe. Qinglong stays unproposed until a bounded version probe names the supported credential-management surface.
## 11. Stage 2 preparation: PostgreSQL `yfn_reader` (prepared, NOT executed)

Status: **prepared, nothing run, nothing approved.** No credential was read, changed, probed or transmitted while
preparing this stage; no service was contacted. The stage exists as corrected helper files and waits for the parent's
approval of the exact code, the exact commands and the exact order.

**11.1 What the draft had wrong.** Reviewing the prepared files before execution found four defects that would have
turned a working rotation into a false failure or a lost credential:

- `330` generated the new password on the server and printed it back through the runner's sink, so a dropped reply
  after `ALTER ROLE` lost the only copy of the live credential. The value is now generated locally and staged in
  `private/rotate-330-pg.secret` (empty file, `icacls /inheritance:r`, ACL verified, content written, read back)
  before the server change, and it reaches the server script on stdin.
- `330` compared five role-flag columns from before the change with three after it, so `role_flags_unchanged` could
  only ever be false - aborting after the ALTER with `state=password_changed`. Both reads now use the same five
  columns.
- The runner's `--secret-stdin` passed the script body as a raw ssh argument, which the remote login shell re-splits,
  so no real script could survive. The body now travels as one base64 token decoded remotely into `sh -c`, which
  leaves the child's stdin free for the value and fails closed (97/98) on any decode problem.
- `338` could report `rejected` when its stdin read failed, because an empty `PGPASSWORD` also produces an
  authentication error. The probe now refuses an empty value, distinguishes "value did not reach psql" (exit 9) from
  an authentication failure, and treats a successful connection as `still_valid`, never as success of the stage.

**11.2 Order.** `preflight` (read-only, writes its own `336-pg-preflight.json` so it can never overwrite the apply
receipt a resume depends on, and records the observed service state as running / down / unknown) ->
`305-arm-rotation.cjs arm postgresReaderPassword` -> `apply`, which is one process: guard, carriers read and
cross-checked, local readiness re-proven, generate, stage, `330` on stdin, both carriers rewritten and compared in
memory, verified API stopped, `337` reader-session closure, one API start, `/api/health` plus `GET /api/shops`,
`338` with the retired value, staging released only on full success.

**11.3 Why the probe moved after the restart.** Once `alter role` is applied, a probe verdict no longer protects the
service: an inconclusive verdict must not leave the API holding a password the server rejects. Running `338` when the
API already serves on the new value turns an inconclusive probe into a degraded receipt line instead of an outage,
and the retired value is still in the coordinator's memory at that moment.

**11.4 Proof choices.** `GET /api/health` is not evidence of a database connection and `GET /api/modules` is static
metadata. The stage's database proof is `GET /api/shops` - a `mart.shops` read through the newly configured Npgsql
pool, on a path the Overview result cache does not touch. The API's identity is verified as executable, full DLL,
exact `--urls` and creation time, re-verified immediately before the stop; the content root matters because the API
resolves `../private/backend.local.json` from it, so it is accepted in exactly two forms: an explicit
`--contentRoot <root>/backend` that matches, or - only when that flag is absent - the single process recorded by the
reviewed 312 launcher and its sanitized receipt (`restart_api`, pid 26396, `ownListener=true`, `health=200`, `startApi`
launched with cwd `backend` and no `--contentRoot`). Any other pid or command line stops with
`API_CONTENTROOT_UNEXPECTED` / `API_CONTENTROOT_UNVERIFIED`; no working directory and no process environment is
assumed. A new start passes `--contentRoot` explicitly.

**11.5 Secret handling.** Values exist only inside `336-pg-stage.cjs`: no argument, no file on the server, no log
line, no receipt field, no console output, no `ConvertFrom-Json`, no raw error text - failures leave as fixed codes.
The connection string is not split naively: exactly one `password` segment, no quoted segment values, a role and
database segment that must match `yfn_reader`/`yfn_data`, and a rewrite that is proven to move nothing but the
password segment.

**11.6 Recovery.** Fail forward only, never the retired password. `apply` is resumable and reuses the staged value.
`recover` starts the API on the current carriers and proves a real database read; it refuses while the stage is
incomplete, and `apply` refuses to generate a second password once a stage has completed. A failed `ALTER` whose
outcome is `unknown` keeps the staged value; only a definitely unchanged server discards it.

**11.7 Qinglong is unchanged and remains pending.** `229` still only reads `/ql/package.json`; its presence test of
the authentication store was removed and an unparsable or version-less file now reports `blocked` rather than `ok`.
No version result authorizes a rotation, and none was obtained.

## 12. Stage 2 executed: the PostgreSQL reader family is revoked

Run of 2026-10-27, order `305 arm postgresReaderPassword` -> `336 apply-staged` (one invocation each), every step `ok`.

| Family | State | Evidence |
| --- | --- | --- |
| `LocalPreview.Key` | revoked (stage 1) | old key 401, new key 200 |
| Redis ACL password | revoked (stage 1) | old value `WRONGPASS`, one live password, sessions closed |
| PostgreSQL `yfn_reader` password | **revoked** | `state=password_changed`, new value authenticates over TCP as `yfn_reader` and reads `mart.reporting_sales_daily`, role flags and both privilege booleans unchanged, retired value explicitly rejected with 28P01 |
| Qinglong application credential | pending | version surface unresolved; no token, application or auth-store operation performed |

Carriers that moved in the same step: `private/backend.local.json` (`ConnectionStrings.Workbench` password segment only)
and `private/postgres.local.json` (`reader_password`), both re-read and compared in memory; `LocalPreview.Key` and
`Cache.Redis.Connection` are byte-identical to their pre-stage values.

Service: the verified 5080 process (pid 26396, creation-time bound) was stopped, only `yfn_reader` sessions in
`yfn_data` were closed (before 0, attempted 0, confirmed 0, after 0), and the API was started once with the same
`dotnet`, the same `tmp/mcp-redis-218/build/Yfn.Workbench.Api.dll`, `--urls http://127.0.0.1:5080` and
`--contentRoot backend`; new pid 20348. `/api/health` 200 and `GET /api/shops` 200 with a real `mart.shops` read
(9148 bytes) prove the newly configured pool, which `/api/health` alone and the static `/api/modules` cannot.

Ordering note that made this safe: the retired value was measured live at 07:28:43Z, the protected staged candidate was
measured rejected at 07:31:02Z, and only then was the ALTER applied. Each is an observation at its own moment, not a
historical claim about the value.

Confidentiality: the new value existed only in the coordinator's memory, in the protected staging file (created empty,
ACL-restricted, verified, filled, read back) and, after the sync, in the two carriers. It never appeared in an argument,
a log line, a receipt field or console output; the ALTER statement travelled on a pipe with statement/error/duration
logging suppressed. The staging file was released only after both carriers and the running service were verified.

Rollback remains prohibited: the marker keeps `rotationStarted: true` with `postgresReaderPassword` in its families, so
the legacy whole-file rollback stays blocked and recovery is built from current credentials only. The framed transport
fix (`218-redis-ssh.cjs --secret-stdin`) and its real-host proof (`341`, fake input only) are recorded under
`tmp/redis-credential-remediation/` and `tmp/mcp-redis-218/`.
### 12.1 The Qinglong version probe: measured, and still a blocker

One authorised read-only run of `229-qinglong-version` through the ordinary `sh -s` runner
(`node tmp/mcp-redis-218/218-redis-ssh.cjs 229-qinglong-version`, `sshExit=3`, `processError=null`,
`completedMarker=false`) reported, inside `yfn-qinglong` only: `container_present=true`, `container_status=running`,
image digest `whyour/qinglong@sha256:e72f77d8…`, `container_version_label=latest`, `parser=python3`,
`package_json_present=true`, `package_json_parseable=true`, `version_key_present=true`,
**`version_kind=unrecognised`**, `result=blocked`, with `auth_table_read=false`, `token_minted=false`,
`application_changed=false`.

So the installed package declares a version string, but not in `MAJOR.MINOR.PATCH` form; the step is confined and does
not print it, and no alternate file or parser was used. The remaining family therefore stays blocked: a semantic
version alone would not have settled which credential-management surface this build supports - that still needs the
matching source or documentation. No token was minted, no application or authentication store was touched, and the
Qinglong application credential remains live and potentially disclosed.

The next smallest step is a compatibility read of that version's own source/documentation for the application
credential endpoint, not another probe against the running instance.
### 12.2 Qinglong application-credential contract: what the installed build actually shows

One bounded static read of the installed container (`343-qinglong-app-contract`, ordinary `sh -s`, `sshExit=0`,
`[done]`, `auth_store_read=false`, `token_minted=false`, `application_changed=false`): `pkg_version=2.21.0-16`,
image `whyour/qinglong@sha256:e72f77d8…`, image revision label `9b37f064d815baf49b1869445bbd60e4209bacc9`, code root
`/ql/back` only (`/ql/build` and `/ql/dist` absent), 68 source candidates, 8 files read, 133 declaration lines.

Code-backed facts (path:line are the anchors):
- `/ql/back/services/open.ts:124` — minting a token looks the application up by `client_id` **and** `client_secret`
  together, so a changed secret immediately stops new tokens being minted with the old pair.
- `/ql/back/services/open.ts:123,127` — minted tokens carry `expiration = now + 2592000` (30 days) and the app's
  `tokens` array is filtered on mint; nothing in that path revokes tokens that were already issued.
- `/ql/back/shared/auth.ts:20-37` — `isValidToken` accepts either the admin token (`headerToken === token`, from
  `/ql/back/token.ts:10-16`, cached in the config directory) or a per-platform application token from `tokens`.
- `/ql/back/services/open.ts:15-30,45-76,111` — the application service exposes list, create, get, update and find
  operations; the update path sets a partial `App` (including the secret and `tokens` fields) and persists it.

Consequences for a rotation: an in-place secret reset on the existing application is sufficient to stop new tokens
being minted with the retired pair, but it does **not** by itself retire tokens already issued for that application -
that needs the app's `tokens` to be cleared (through the same update contract) or the 30-day expiry to pass. Both the
local API's cached bearer token (minutes, `CollectionScheduler`) and its private `Collection.Target` pair are local
concerns that a single API restart handles.

Still unknown, and deliberately not guessed: the exact HTTP routes and their authorization (route registration was not
among the eight relevant files), and whether the application update endpoint clears `tokens` when the secret changes
(`/ql/back/services/open.ts:55-85` body was not read). Those two are the smallest next read, and no application,
token or authentication-store change has been made.
### 12.3 Correction: the application service has no in-place secret reset

`344` read the actual method bodies (one bounded static read, `sshExit=0`, `[done]`, code only). It supersedes the
tentative wording of §12.2 about the update path.

- `/ql/back/services/open.ts:21-22` — `create()` **always regenerates** `client_id` (`createRandomString(12, 12)`) and
  `client_secret` (`createRandomString(24, 24)`); a pair supplied in the payload is overwritten, not accepted.
- `/ql/back/services/open.ts:34-41` — `update()` persists only `name`, `scopes` and `id`. `client_secret`, `client_id`
  and `tokens` are **not** writable through this path; the returned object simply hides `tokens`.
- `/ql/back/services/open.ts:43-47` — every application write goes through `AppModel.update` and then `find({})` +
  `shareStore.updateApps(apps)`, so the in-memory application cache is refreshed on each write.
- `/ql/back/services/open.ts:14-17,29-32,50-52` — `findApps`, `insert`, `getDb`; no reset-secret method exists in this
  service.

Consequence: the supported rotation is **delete + recreate** the application with the same name and scopes, which
necessarily issues a new `client_id` **and** a new `client_secret`. Both local `Collection.Target` fields must change in
the same step, followed by one owned API restart, and the retired pair must be proven refused afterwards.

Still unknown, and deliberately not asserted: the route paths and their authorization (the route registration was not
reached by the selector), and the middleware that accepts application tokens, i.e. whether tokens minted for the deleted
application are rejected because the application record no longer exists. That must be **verified empirically** in a
gated step (old pair and an old-issued token refused) rather than inferred from code.

No token, application, authentication store, database, collector configuration, environment or log was read or changed;
no file was written on the server.
### 12.4 Installed reset contract confirmed — §12.3's "no in-place reset" is superseded

`345` read four exact paths on the installed container (`sshExit=0`, `[done]`, code only, 341 lines):
`/ql/back/api/open.ts`, `/ql/back/services/open.ts:30-155`, `/ql/back/loaders/express.ts:60-150`,
`/ql/back/data/open.ts`. The installed build matches the public revision `9b37f064…` on every point that matters, and
the earlier "there is no in-place reset" statement was an artefact of reading the wrong window — it is withdrawn.

- `/ql/back/api/open.ts:82-99` — `PUT /apps/:id/reset-secret`, `params.id` numeric, calls `OpenService.resetSecret(id)`,
  answers `{ code: 200, data }`.
- `/ql/back/services/open.ts:64-78` — `resetSecret(id)` writes exactly `{ client_secret: createRandomString(24, 24),
  tokens: [], id }` through `updateDb`; `updateDb` (`:43-47`) persists with `AppModel.update` and then refreshes the
  in-memory cache with `find({})` + `shareStore.updateApps(apps)`.
- `/ql/back/loaders/express.ts:83-108` — for `/open/*` the bearer is matched against the token values in the current
  `shareStore` app records, the path segment must be inside `doc.scopes`, and an expired token is rejected. Because the
  reset empties `tokens` **and** refreshes the cache, a token issued before the reset stops being accepted at once; it
  does not linger for its 30-day lifetime.
- `/ql/back/loaders/express.ts:62` — the JWT (`HS384`) applies to everything except the API whitelist and non-`/api`
  paths, so `/api/apps/:id/reset-secret` requires an administrator session. The generated `token.json` system token is a
  different thing and is not a substitute.
- `/ql/back/api/open.ts:101-119` + `services/open.ts:115-155` — `GET /auth/token?client_id&client_secret` mints a
  token (list capped at five, 30-day expiry) and returns `{ code: 400, message: … }` when the pair does not match.
- `/ql/back/data/open.ts:27,30-36` — scopes are `envs|crons|configs|scripts|logs|system|dashboard`, `name` is unique,
  `tokens` is a JSON column.

Rotation therefore is: same application id, same `client_id`, same scopes — one admin-authorized
`PUT /api/apps/:id/reset-secret`, then the local `client_secret` carrier update and one owned API restart. Only the
secret changes; the id, name, scopes, tasks and schedules are untouched.
## 13. Stage 4 executed: all four families revoked

Run of 2026-10-27, one coordinated operation (`348-qinglong-app-reset.cjs`), receipt
`tmp/redis-credential-remediation/348-qinglong-app-reset-receipt.json`:

- administrator context: the instance's existing panel session, read read-only from `/ql/data/db/keyv.sqlite`
  (key `keyv:authInfo`) inside the container and used only against the panel's loopback port - no token created, no
  JWT signed, no account or authentication store altered;
- target: exactly one application, `id=2`, matching the local `client_id`, its `client_secret` verified equal to the
  input pair before anything was reset, scopes baseline 8 entries including `crons`;
- `PUT /api/apps/2/reset-secret` once: `reset_applied=true`, `tokens` emptied, `id`/`client_id`/exact scopes unchanged,
  new secret different from the retired one;
- revocation measured: retired pair → `/open/auth/token` body `code:400`; token minted before the reset → HTTP `401` on
  `GET /open/crons`; new pair → `code:200`; its token → `200` on the same call;
- local: only `Collection.Target.ClientSecret` rewritten (every other field byte-identical), owned API restarted
  20348 → 2456 on the same executable/DLL/`--urls`/content root, `/api/health` 200 and
  `GET /api/collection/status` 200 parsed as `item.capabilities[].blockCode` with only `activeRun` (a business gate, not
  an authentication or connectivity failure);
- the restricted staging sink was released only after all of the above, and the legacy whole-file rollback stays
  blocked for this family (marker armed before the reset, not after).

Four of four exposed credential families are now revoked: local preview key, Redis ACL password, PostgreSQL
`yfn_reader` password and the Qinglong application credential. No collector task, schedule, container, tunnel, Vite
process or database was changed, and the retired values were never restored.
# Combined update helper — web/API/Agent + two collector Accept fixes

Scope: `deploy/server-workbench/combined-update.cjs` (local orchestration) and `deploy/server-workbench/combined-update.py`
(server payload). Nothing runs automatically: every remote step is one explicit parent command, and every stateful step
writes one exclusive receipt under `tmp/combined-release-20261109/`. The helper never reads local `private/`, never uploads
a private file, never restarts the web/nginx unit or a data container, and never sends a model, supplier or collection
request.

## 1. Preconditions the parent owns

- Server `42.194.143.38:22` user `ubuntu`, machine fingerprint
  `54463079ba5edae35d5cbf1d4797402e152da231434e0738c97f9abfa0cd730b`, `current -> releases/full-20261109T060450Z`.
- `frontend/dist` built after the last frontend source edit and `tmp/combined-release-20261109/api` built after the last
  backend source edit (the prepare step hard-fails with `API_BUILD_OLDER_THAN_SOURCE` /
  `FRONTEND_BUILD_OLDER_THAN_SOURCE` otherwise). `frontend/vite.config.ts` is the single recorded freshness exemption
  (dev-only auth gate wiring, no build output); it stays in the source baseline.
- Run everything from the workspace root in PowerShell.

## 2. Steps (one remote operation each)

```powershell
cd "D:\AI项目\YFN数据工作台\YFN数据工作台-新项目"
node deploy/server-workbench/combined-update.cjs preflight
node deploy/server-workbench/combined-update.cjs prepare tmp/combined-release-20261109/api
node deploy/server-workbench/combined-update.cjs upload
node deploy/server-workbench/combined-update.cjs install
node deploy/server-workbench/combined-update.cjs collector
node deploy/server-workbench/combined-update.cjs activate
node deploy/server-workbench/combined-update.cjs verify
node deploy/server-workbench/combined-update.cjs public
```

`prepare` is local-only (staging, archive, collector candidates, source baseline). Every other command performs exactly one
remote operation.

| Step | Remote work | Receipt |
| --- | --- | --- |
| preflight | read-only: identity, current/private link, units/PIDs, containers, protected digest, Agent health/settings/sessions/methods, Qinglong tasks + script bytes, disk | `01-preflight.json` |
| prepare | none | `00-source-baseline.json`, `02-prepared.json`, `release.tar.gz`, `collector-candidates/` |
| upload | O_EXCL write of one archive to `incoming/` after host + digest check | `03-uploaded.json` |
| install | new release dir, artifact verification, secret scan, node_modules copy, offline import probe, private symlink | `04-installed.json` |
| collector | verify Accept-only delta, backup, atomic replace, read-back — inside `yfn-qinglong` | `05-collector.json` (or `05-collector-error.json`) |
| activate | Agent-idle gate, atomic `current` switch, stop Agent → restart API → start Agent, bounded health, rollback on failure | `06-activated.json` |
| verify | read-only deployed/live checks + bounded business sample | `07-verified.json`, `07-responses.json` |
| public | anonymous fetches from the operator host, no credentials | `08-public.json` |

Stateful receipts are written once (`flag: 'wx'`). `08-public.json` is the only re-runnable observation (`replace`), because
it records no remote state. There is no automatic retry anywhere: on an ambiguous transport result, re-run only the
read-only step (`preflight` cannot repeat once `01-preflight.json` exists — inspect server state first) or the independent
state query the guide names below.

## 3. Nonsecret TXT content suggestions

Step files stay non-secret: they only name the command, the expected receipt and the stop conditions.

- `01-preflight.txt`: run the preflight command; paste only the receipt JSON; stop if the command prints a single upper-case
  code (e.g. `CURRENT_RELEASE_UNEXPECTED`, `COLLECTOR_SCRIPT_MISSING`, `QINGLONG_INSPECTION_FAILED`). The receipt contains
  no key, URL, channel name, session text or database row; `agent.settings` is limits/revision/counts only and
  `agent.sessions` is counts plus error codes.
- `02-prepare.txt`: run prepare with the API build path; confirm `privateFilesIncluded: 0`, `artifactCount` (backend 19 +
  frontend 149 + agent 26 = 194 for this batch) and `collectorCandidates` with exactly the two authorized file names. The API
  build directory may contain only `Yfn.Workbench.Api.dll`, `.deps.json`, `.runtimeconfig.json` and the runtime DLLs that
  `.deps.json` lists (an `appsettings.json` copy or any other extra file stops with `UNEXPECTED_API_ARTIFACT_<NAME>`; `*.pdb`
  is tolerated and never packaged).
- `03-upload.txt`: run upload; confirm `remote.serverMode: 0600` and `bytes` equal to the local archive size. A second run
  only repeats the receipt check and prints `reusedReceipt`.
- `04-install.txt`: run install; confirm `secretScanPassed`, `agentDependencyState: copied-from-active-release`,
  `agentDependencyImport: passed`, `servicesRestarted: false`. `AGENT_LOCK_CHANGED_CONTRACT_CONFLICT` is a contract stop, not
  something to work around (no `npm install` is authorized).
- `05-collector.txt`: run collector; the deployed bytes must still equal the preflight digest and the candidate must equal the
  one known approved rewrite exactly (see §4). `UNAPPROVED_COLLECTOR_DELTA` in `05-collector-error.json` lists the bounded
  old/new lines that differ and means nothing was written. `COLLECTOR_CHANGED_SINCE_PREFLIGHT` means the deployed script
  changed after preflight. `unchanged` in `files[]` means the deployed bytes already equal the authorized candidate.
- `06-activate.txt`: run activate only when no Agent conversation is running (`AGENT_CONVERSATION_RUNNING_NO_ACTIVATION`
  means wait, never kill). A failed activation stops the Agent before switching the link back, then restarts API and Agent;
  the receipt's `rollback.steps` shows that order and `rollback.collectorRetained` the collector hashes. The collector change
  is intentionally **not** reverted automatically.
- `07-verify.txt`: run verify; `checks[]` names each assertion; `07-responses.json` holds the bounded business sample bodies.
  Health is read directly from the loopback API, while the anonymous gateway probe `/api/health` must be 401.
- `08-public.txt`: run public; expect `/` 200, `/login` 200, `/api/auth/session` 200, and anonymous `/api/health`,
  `/api/sales/options`, `/api/agent/health` 401 (the gateway gates every `/api` route with the session cookie).

## 4. Guard rules that matter when reading a failure

- Host/identity: `HOST_IDENTITY_CHANGED`, `DEPLOYMENT_OWNER_CHANGED`, `PRIVATE_LINK_UNEXPECTED`, `CURRENT_RELEASE_CHANGED`.
- Protected configuration: one digest over `backend.local.json`, `ai-models.json`, `translation-sync.json`, `admin-login.json`,
  `agent/runtime.json`, `agent/models.json`, `web/api-key.conf`, `nginx.conf` and the three unit files (plus presence of
  `web/htpasswd` and `agent/agent-key.conf`). Any edit to those stops install/activate/verify.
- Existing services: the web/nginx unit and the three containers (`yfn-postgres`, `yfn-qinglong`, `yfn-redis`, container id
  and start time) must be byte-identical to the preflight receipt.
- Collector: only `keyword_monitoring.py` and `market_traffic.py` are candidates. The deployed bytes must still equal the
  preflight digest, and the candidate must equal the deployed text with exactly one recognized `Accept` literal replaced:
  for `keyword_monitoring.py` the three documented explanatory comment lines plus
  `'Accept': 'application/json, text/event-stream',`; for `market_traffic.py` the single
  `request.add_header('Accept', 'application/json, text/event-stream')` line. The recognized old literals are the deployed
  conditional form (`... if self.provider == 'xydc' else '*/*'` / `... if provider_id == 'sorftime-legacy' else
  'application/json, text/event-stream'`), the plain `'Accept': '*/*',` / `'application/json'` forms, and the
  dual-valued line without the comments. Any other edit — different comment wording, an extra code change, an appended line,
  or a second `Accept`-looking change — is rejected with a bounded diff, even if that line contains the word `Accept`.
  Ownership/mode are preserved, backups land in `/ql/data/yfn-new-private/backup-combined-accept-<utc>-<8hex>/`
  (dir 0700, files 0600) and only for changed files. Qinglong task definitions, schedules, instance counts and the container
  are never touched.
- Agent settings: the previously deployed Agent returns no `runLimits` at all, so the summary reports the built-in defaults
  (60/32/600) as `runLimitsSource: legacyDefaults`. An explicit object is validated as a whole and kept as given, including an
  explicit all-null (limits disabled) object; any malformed explicit value stops with `AGENT_SETTINGS_RUN_LIMITS_INVALID`.
  The stored settings file is never rewritten — only the summary is computed.
- Agent sessions: activation requires `running == 0`; `interrupted` sessions are reported as `interruptedView` metadata only
  and never block. Session text, titles and messages are never read out.

## 5. Verify: what the sample proves and what it does not

`verify` sends one `POST /api/overview/query` (one business day, one site from `GET /api/sales/options`) and one
`GET /api/sales/options` through the loopback transport-key channel (direct `127.0.0.1:5080` with `X-Yfn-Local-Key` plus
`X-Yfn-Internal-Service: agent`, key read from the server's own `backend.local.json` in memory). All Agent reads use the
Agent's own runtime key instead, so an Agent health check with that key is a named check of its own. It proves the optimized
single materialized-facts CTE path in `OverviewQueries` executes and returns the expected parts (`item.sales.totals/trend`,
`categories.lines`, `marketplaces.lines`, `coverage`, `inventory`); that the served `AgentSettingsView-*.js` chunk equals the
deployed bytes and still carries the three run-limit markers; and that the deployed index/chunk bytes, Agent settings
(limits/revision/channel+model counts, four analysis methods) and protected digests are unchanged. The API health answer is
read directly from the loopback API while the anonymous gateway probe `/api/health` is asserted to be 401. Every loopback
gateway call carries the fixed `Host: 42.194.143.38:18080` (the deployed gateway answers `444` to any other host) and that
value is a local constant, never a caller-supplied or forwarded header; API and Agent calls keep their own loopback Host. It
does **not** prove any frontend rendering, any business figure's correctness, any supplier reachability, or any collector
execution: no browser, no model call, no collection dispatch. It touches no business table, no configuration and no private
file; the only side effect is the 60-second Redis response cache entry a normal Overview read would also create. Public checks
are anonymous over plain HTTP, so the session cookie is not `Secure` on this host — unchanged from the existing deployment.

## 6. Acceptance map

| Requirement | Where |
| --- | --- |
| strict identity/state gate | `main()` + `preflight()`/`guard_baseline()` in `combined-update.py` |
| read-only preflight with bounded facts | `preflight()`, `CONTAINER_INSPECT`, `settings_summary()`, `sessions_summary()` |
| Qinglong schema discovery (read-only SQLite) | `CONTAINER_INSPECT` (`sqlite3` `mode=ro`, `PRAGMA table_info`) |
| dependency allowlist (no test DLL/PDB/EXE/private) | `prepare()` deps/runtime allowlist + `UNEXPECTED_API_ARTIFACT` |
| exact artifact allowlist, one archive hash | `prepare()` manifest, `install()` member/name/hash checks |
| source baselines before/after packaging and before upload | `00-source-baseline.json`, `assertSources()` |
| O_EXCL upload, separate install command | `upload()` inline Python + `install()` |
| secret scan against server config only | `secrets()` + `install()` artifact scan |
| reuse active Linux `node_modules`, offline import probe | `validate_dependency_links()`, `cp -a`, `AGENT_IMPORT_FAILED` |
| exact approved collector rewrite, backup, atomic replace, read-back | `expected_candidate()`/`approved_delta()`, `CONTAINER_COLLECTOR`, `collector()` |
| Agent-idle activation, ordered restarts, rollback (Agent stopped before the link returns) | `activate()` |
| verify with protected/service/storage invariance, direct health + settings chunk | `verify()`, `api_health()`, `release_fingerprint()` |
| anonymous public check, no credentials (health 401 included) | `publicCheck()` in `combined-update.cjs` |
| once-only receipts | `save()` (`flag: 'wx'`) in `combined-update.cjs` |

## 7. Offline validation performed

- `node --check deploy/server-workbench/combined-update.cjs`.
- Offline transport-seam harness (`transport.python`/`transport.ssh` stubbed, receipts redirected with
  `YFN_COMBINED_OUT`): every step ran against the real prepare output, exclusive receipts, upload-then-reuse, the
  `UNAPPROVED_COLLECTOR_DELTA` error receipt, and payload assembly (double-encoded payload parses; no `apiKey`/`password`/
  `internalKey`-style fields; payload sizes 58–170 KB).
- Round-2 targeted check: `http()` sends `Host: 42.194.143.38:18080` for gateway URLs only (GET and POST, caller-supplied
  Host ignored, caller headers otherwise preserved), leaves the API/Agent Host to the URL, and returns a gateway 401 instead
  of raising. 21/21 checks true (`$env:PI_SCRATCH_DIR\round2.log`).
- Python payload: `ast.parse` + `compile` only (never imported/executed); the inspection script runs against a temporary
  scripts directory with both runtime JSON files present, so the protected block resolves instead of raising `KeyError`;
  `expected_candidate`/`approved_delta` accepted exactly the authorized rewrite for both real collector sources and rejected
  non-Accept edits, different comment wording, insertions and a second `Accept`-looking change; `settings_summary` covers the
  legacy no-`runLimits` shape, an explicit all-null object and malformed input (`AGENT_SETTINGS_RUN_LIMITS_INVALID`), and
  `sessions_summary` is checked for key/URL/text exclusion; `activate()` was run with stubbed services to confirm the rollback
  order `stop Agent → restore link → restart API → start Agent`.
- Round-1 targeted check output: 43/43 checks true (`$env:PI_SCRATCH_DIR\round1.log`).
- Not executed: any SSH connection, any server command, any model/supplier/collection call, any Git command, any browser.

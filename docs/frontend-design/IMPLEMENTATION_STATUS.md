# YFN Workbench - Implementation Status

> 2026-10-24 parent integration update: the planning-time WAITING counts below are historical, not the current runtime status. Claude v1.1/v1.2 implementation, backend activation, fixed-window collection and base snapshot projection are documented in [DELIVERY_V1_2.md](./DELIVERY_V1_2.md). Existing five-module real adapter checks passed29/29, v1.2 additions11/11, final affected snapshot/status checks4/4; one real fixed sales run verified18/18 scopes. No browser/visual acceptance or complete historical-data claim.

Run: Sonnet implementer, 2026-10-23. Scope: business logic, data bindings and tests inside the approved Opus skeleton (DESIGN_APPROVAL.md v1.0).
English/ASCII only. No network, browser, Git, deployment, package installation or credential was used. No real API was contacted.

## 1. Honest summary

- The Opus skeleton was already wired to adapters, stores and composables. This run read it end to end, fixed the places where it would have shown wrong, stale or invented information, filled the open BIND slots, added tests, and wrote the contract and status documents.
- `npm run typecheck`, `npm run typecheck:tests`, `npm run build` and `npm test` all pass (exact results in section 5).
- That is evidence that the code compiles, bundles and that the tested logic behaves as specified against SYNTHETIC inputs. It is NOT evidence that any page renders correctly (no browser was run), that the visual design is intact at any breakpoint, or that any API or data exists. Per FEATURE_EVIDENCE only shop and listing query interfaces exist locally; every other module will show explicit unavailable or error states until the parent provides endpoints.
- Three small parts are intentionally NOT done because they need a structure decision: LCR-1, LCR-2, LCR-3 (section 4). They stay pending in `LAYOUT_CHANGE_REQUESTS.md`.

## 2. What changed (business logic and bindings only)

No component was added, removed, reordered or restyled. No token, breakpoint, route, navigation item, column or tab changed. Template edits are limited to filling props of components that already sat in the approved place (`:stale`, `:reason`, `:provisional`, `:meta`).

### 2.1 Contract and request state
| File | Change |
|---|---|
| `src/api/validate.ts` | Strict `echoMatching` / `echoNone` replace the `echoAs` fallback: provenance now comes from the server echo only; a missing echo or a dropped non-empty key is an invalid response. Metric values and comparison values must be internally consistent (missing never becomes zero; missing baseline has no change figures; zero baseline has no relative change). List envelopes reject negative counts and paging below 1. |
| `src/api/advertising.ts` | Uses strict echo. `parseSimulationResponse` rejects a result for a different simulation type (the `what-if` label check already existed). |
| `src/api/sales.ts` | `parseSalesResponse` rejects any response whose envelope, rows or coverage name a source other than the requested one (sources are never merged or relabeled). |
| `src/api/dataExplorer.ts` | Cell parser enforces value-state/full-value consistency: redacted and null cells carry no value, empty string is `""`, present needs a value, and a full value shorter than its declared length is rejected as truncated. A non-allowlisted dataset now rejects the response instead of being filtered silently. New `fetchDataset` (read one dataset by id). |
| `src/api/collection.ts`, `listings.ts`, `shops.ts` | Strict echo; BIND comments replaced by documented proposals (API_CONTRACT sections 7 and 9). |
| `src/api/endpoints.ts`, `src/types/data.ts` | Added `data.dataset(id)` and `DatasetResponse` (additive). |
| `src/composables/useRequest.ts` | New `dataParams`: the parameters that produced the data currently held (additive). |
| `src/utils/stale.ts` (new) | `isResultStale`, `sameQuery`, `canonical`. A held result is stale when it belongs to another query and no request is in flight. |
| `src/utils/trend.ts` (new) | Trend axis over the expected date range (missing days are gaps, never zero); previous period aligned by calendar offset, not drawn when it cannot be aligned honestly. |
| `src/utils/termKeys.ts` (new) | Group key format, collision-safe search-term keys that include the source family, composite campaign option ids. |

### 2.2 Views and stores (script logic and bindings)
| File | Change |
|---|---|
| `CampaignsView.vue`, `campaignCodec.ts` | Scope chips come from the server `queryEcho` once a result for the applied query is held (client values are flagged provisional before that). Stale flags per request (overview, list, categories). Trend metrics from the URL are limited to known keys, unique, at most 4. |
| `TermAnalysisView.vue`, `termCodec.ts` | Chips from echo; stale flag; rows and groups of the other kind are dropped when the tab changes; composite campaign option id helpers; a visible reason when keyword suggestions fail or are unavailable. |
| `CampaignDetailView.vue`, `DetailSubsetPanel.vue`, `DetailNarrowBar.vue`, `UsageEvidencePanel.vue` | Held detail, rows, narrowing options and evidence are dropped when the route moves to another campaign (they were shown under the new campaign before). Stale flags. Narrowing option lists say when only part of the groups/targets was loaded. Search-term estimate uses collision-safe keys. |
| `SalesView.vue`, `salesCodec.ts` | Rows held for the other source are dropped when the source tab changes. Chips from echo; stale flag also covers an invalid or failed new query. |
| `ListingsView.vue`, `ShopsView.vue` | Chips from echo (an unsupported filter that the server drops is visible as dropped); stale flags. |
| `ListingInspector.vue` | Listing not on the current page (deep link, or the page changed while open) is loaded by id; a previously opened listing is never shown for another id. |
| `DataExplorerView.vue` | Schema and preview are dropped when another dataset opens; dataset metadata (protection, ordering rule, as-of) is read by id so a catalog search cannot hide protection; schema and preview load on their own triggers; stale flags. Re-query re-reads catalog, metadata, schema and preview only. |
| `stores/collection.ts` | An accepted run keeps its task active until the status lists it (no double start in the gap); history re-reads when a run changes state. Existing rules kept: network/timeout = unconfirmed launch, never "failed"; active run blocks restart; server reason shown. |
| `SimulationDrawer.vue` | Closing the drawer aborts a running estimate. |
| `components/metrics/TrendPanel.vue` | Uses `utils/trend.ts` (script only). |
| `i18n/en.ts` | One new key: `detail.narrow.partial`. |

### 2.3 BIND slots (all resolved; `grep -r "BIND(" src` now returns nothing)
1. `api/listings.ts` F-LST-01/DQ-04: parameter names documented as a proposal; unsupported filters stay disabled through the options response and the echo shows what was applied.
2. `api/shops.ts` F-SHP-01/03: parameter names documented as a proposal.
3. `api/validate.ts` `echoAs`: replaced by strict `echoMatching` (API_CONTRACT 2.3).
4. `CampaignsView.vue` F-ADV-04/05: chips built from `queryEcho`.
5. `CampaignDetailView.vue` F-ADV-42: client key now includes stable ids and family; server `itemKey` is requested in API_CONTRACT N5 (the row contract has no such field, so the type was not changed).
6. `TermAnalysisView.vue` F-ADV-34: composite option id format documented (API_CONTRACT section 4) and implemented in `utils/termKeys.ts`.
7. `DetailNarrowBar.vue` F-ADV-29: not switched to remote search (that would change the control); instead the field now states when options are partial. A remote-search variant would need an Opus decision if campaigns exceed 200 groups/targets.

## 3. Feature status
See `FEATURE_CHECKLIST.md` (column "FE" and "Offline evidence"). Result: 119 rows = 80 BUILT+TESTED, 36 BUILT (no automated test), 3 PARTIAL (waiting for Opus), 0 MISSING, plus 7 intentionally excluded. Backend/data column is unchanged and still says WAITING for everything except the local shop and listing queries.

What "BUILT" means here: the code exists in the approved place, compiles and bundles. Behavior inside Vue components (keyboard handling, collapsing groups, drawers, responsive rules, ECharts rendering, DataState visuals) was NOT exercised by any test or browser.

## 4. Not implemented, and why
| Item | Reason |
|---|---|
| LCR-1 totals-absent state in `TotalsStrip` | Visible new state; needs Opus. Today a missing `totals` renders nothing. |
| LCR-2 dataset-metadata-failed notice | New banner in the dataset header; needs Opus. The metadata request exists; when it fails nothing says that protection is unknown. |
| LCR-3 "previous period not drawn" text in the trend footer | New text segment; needs Opus. |
| Remote-search narrowing options for very large campaigns | Would change the control; partial-load text is shown instead. |
| Any real endpoint behavior | No service exists or was contacted. Collection start stays disabled until the parent enables the capability and the API; simulation Run stays disabled until `GET /capabilities` declares it. |
| Browser/visual verification, accessibility audit, responsive checks | No browser tool is available to this run. |

## 5. Validation (exact)

All commands were run from `R:/` with the installed dependencies, offline.

| Command | Result |
|---|---|
| `npm run typecheck` (`vue-tsc --noEmit`) | passed, no diagnostics |
| `npm run typecheck:tests` (`vue-tsc --noEmit -p tsconfig.tests.json`) | passed, no diagnostics |
| `npm run build` (`vue-tsc --noEmit && vite build`) | passed, exit code 0, `built in` about 2-9 s. Vite printed a bundle-size and plugin-timing notice (largest chunk about 1.06 MB, within the configured `chunkSizeWarningLimit` of 1600 kB); the notice goes to stderr, which PowerShell reports as an error record even though the exit code is 0. `dist/` was produced and left in place. |
| `npm test` (`node tests/run.mjs`) | passed: 32 suites, 153 tests, 153 pass, 0 fail, 0 cancelled, 0 skipped (final run after the last code change) |
| Mutation check | with the strict-echo rule temporarily disabled, 2 tests failed (as intended); the file was restored byte for byte |
| Non-ASCII scan of `src`, `tests` and the written documents | none found |

How the tests run: `tests/run.mjs` bundles every `tests/*.test.ts` with the installed Vite (SSR target) and runs the bundles with Node's built-in `node:test`. `fetch` is replaced by a stub (`tests/helpers.ts`); no socket is ever opened. All fixtures are synthetic (ids such as `SYN-C1`, amounts such as `"10.00"). No business data exists under `src/`.

Test files (all under `tests/`): `validate`, `http`, `useRequest`, `advertising`, `sales`, `dataExplorer`, `listingsShops`, `collection`, `termSelection`, `codecs`, `utils`.

New package scripts (no dependency added): `test`, `typecheck:tests`. New config: `tsconfig.tests.json`. New helper: `tests/tools/update-checklist.mjs` (one-off that rewrote the checklist statuses; kept for traceability).

## 6. Residual risks
- Nothing was rendered. Template bindings that were added or changed (`:stale`, `:reason`, `:provisional`) are type-checked only. A browser pass by the parent or Opus is needed before calling the UI verified.
- The strict `queryEcho` rule is stricter than the skeleton was. If the future API does not echo the full request, every list screen will show an "invalid response" error until the echo is added or the rule is relaxed by the parent (API_CONTRACT N1).
- Metric/comparison consistency and the cell-length rule are enforced as MUST rules; a backend that violates them gets an error state, not a degraded display (API_CONTRACT N3).
- The stale flag compares the held query with the applied one by value. Server-normalized echoes are not compared (client dates are provisional, Q1), so a server that silently ignores a filter is visible only through the echo-based chips.
- Cross-page polling: the status pill polls `GET /collection/status` from every page; it will show an error or unavailable pill while the endpoint does not exist.
- Selection clears when the keyword text of the applied term scope changes (the keyword is part of the scope key), which is slightly broader than the dates/shops/sites/market/campaign list in DESIGN_APPROVAL 4.3.
- Excel-style formula injection is not escaped in the TSV copy output (copy must carry the real text; search terms can begin with `-` or `=`).
- Not tested automatically: component behavior, router-bound `useQueryState`, `DataState` precedence, the capability store, `ListingInspector`, `DataExplorerView` loading triggers, `TrendPanel` rendering.

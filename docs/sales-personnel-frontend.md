# Sales personnel allocation — frontend notes

Route `/sales-personnel` (name `sales-personnel`, nav group "Basic data" after Shops; zh label 销售人员, en "Sales personnel").
Contract: `docs/sales-personnel-contract.md`. No backend code is touched; nothing here proves the real API answers as parsed.

## Files
- `frontend/src/api/salesPersonnel.ts` strict parsers + calls; `frontend/src/types/salesPersonnel.ts`.
- `frontend/src/api/http.ts` (additive): FormData bodies are sent as multipart (JSON unchanged); `getBlob` + `parseContentDispositionFilename` for the export.
- `frontend/src/views/salesPersonnel/` — `SalesPersonnelView.vue` (state owner), `spModel.ts` (pure model), `SpTable`, `SpSelectionBar`, `SpImportDialog`, `SpSettingsDialog`, `SpRowDialog`, `SpExportDialog`, `SpConfirmDialog`.
- `frontend/src/i18n/{en,zh-CN}.salesPersonnel.ts` (registered in `i18n/index.ts`), `frontend/tests/sales-personnel.test.ts`.

## Behaviour that matters for integration
- Revision: decimal string, kept as the newest value of any response (compared numerically, never lowered). Every mutation sends it. Preview is invalid when its revision differs from the latest known one.
- Writes are never replayed. A 409 `staleRevision`, a timeout, a lost connection or an unreadable 2xx answer to a write blocks further writes until "Reload data" re-reads settings, months and rows.
- 409 `duplicateMonths` on commit: the dialog re-runs the (read-only) preview and still requires an explicit Replace / Append. `mode=reject` is sent only when no incoming month exists.
- Months are loaded in full (`GET /rows?month=`); grouping / filtering / pagination (whole groups) is local. Group and site selection use the complete group's row ids; selected rows hidden by filters are counted and included in bulk actions (stated in the confirmation).
- Anomalies toggle: sequence mode = `skuConflict || asinConflict`; SKU mode = `skuConflict`; ASIN mode = `asinConflict` (backend flags only; see the second-pass notes below).
- Row dialog sends ALL cells (`cells[]`, zero-based); unchanged formula cells are sent back exactly as `GET /rows/{id}` returned them.
- Export: `GET /export?months=a,b&revision=…` (comma separated), file name from `Content-Disposition`, saved via a blob URL.

## Integration fixes (second pass) and final results
- Backend flags are the sole anomaly authority. There is no local operator-name conflict rule any more: a group is an anomaly when any row has the flag of the grouping mode (`rowAnomaly`), blank operator names included. A single-row sequence group with a SKU/ASIN conflict is highlighted on its row (operator cell + left bar); multi-row groups also get a header tag. Different non-empty names without a backend flag are not highlighted. Selection behaviour (whole group / site / row ids) is unchanged. The "operator conflicts" summary counter and its two i18n keys were removed.
- Row dialog edit / add send `detail.revision` (the revision of the loaded `GET /rows/{id}` snapshot) with the snapshot's cells via `submitSpRowSnapshot`; the page's latest revision is ignored for these two writes. A newer server state answers 409, which uses the existing block-writes-until-reload flow. The editor is never replaced or replayed automatically.
- `describeSpError(..., { write: true })`: 503 with code `databaseUnavailable` is `unavailable` with `outcomeUnknown = true` (reload before further writes, no retry). Any other 503 (missing module / migration) and any read stay plain unavailable.
- Checks: `node tests/run.mjs --only sales-personnel` → 24 / 24 pass (22 before + 2 new: backend-flag anomalies incl. single-row sequence conflict and blank-name member; snapshot-bound payload revision; the `databaseUnavailable` assertions extend the existing error test). `npm.cmd run build` (vue-tsc + vite) → exit 0. Navigation tests were not rerun. No browser, Git or network service was used; nothing was run against the real backend.

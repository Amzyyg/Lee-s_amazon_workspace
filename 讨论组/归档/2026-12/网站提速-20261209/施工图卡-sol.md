# Spec card: speed phase A (local) — construction plan

Mode: spec (read-only). Write only `讨论组/网站提速-20261209/sol-施工图.md`. No DB, no network, no build.

Read: `讨论组/网站提速-20261209/合成.md` (decisions 1-3 are in scope; 4-7 are NOT), `tmp/前端改版与提速-20261209/flash-perf-answer.md`, and the code it cites: `frontend/vite.config.ts`, `frontend/src/i18n/index.ts` (+ how views call `t()` / key types), `frontend/src/plugins/elementPlus.ts`, `frontend/src/router/index.ts`, `frontend/src/auth/guard.ts`, `frontend/src/components/shell/CollectionStatusPill.vue`, `frontend/src/stores/collection.ts`, `frontend/tests/shared-performance.test.ts`, `backend/Program.cs`.

Produce ordered batches (each ≤5 items, ≤3 files) for:
- B1 vite `build.rollupOptions.output.manualChunks` (stable vendor chunks: vue/router/pinia, element-plus, echarts stays lazy) + lazy `ElMessageBox` and export helper.
- B2 zh-CN dictionary split: shell/common keys in the first-paint chunk, module tables loaded with their route before render; `t()` stays synchronous and typed; no key may render raw. Say exactly where loading hooks in (router guard vs. route component) and how existing tests must change.
- B3 route-code prefetch after first paint (idle) with nav hover/focus priority — code only, never data; auth session check in parallel with the target route's code import; collection status polling starts after the page's first request.
- B4 backend `Server-Timing` (total + db if cheaply available) and per-endpoint duration log line, in `backend/Program.cs` (or one new middleware file); no behaviour change.
Note: another writer is editing `frontend/src/i18n/zh-CN.ts`, `frontend/src/i18n/en.ts`, `frontend/src/styles/*`, `frontend/src/components/shell/{AppShell,NavRail,NavGroupEntries,NavRailItem}.vue` right now; list any item that must touch those files separately so it can run after them.
Check command per batch (frontend: `cd frontend && npm run build` and the relevant `node tests/run.mjs --only <name>`; backend: the build command in `docs/DEVELOPMENT.md`). Also say how to measure first-paint preload bytes from `dist/index.html`.
Time limit 10 minutes (may run to 20 if needed).

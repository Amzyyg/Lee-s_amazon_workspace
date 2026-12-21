# Spec card: 业绩管理 redesign + per-quarter 本组名单 (big job)

Mode: spec. You are Astra. Time limit 20 minutes. Read-only except the output files named below.

## Approved inputs (binding)
- Design: `讨论组/业绩管理改版-20261210/final.html` (业绩看板 / 季度目标录入 + 名单抽屉 / 首页速览), notes in `carbon-方案.md` (## 合稿说明, ## 修稿说明), original brief `简报.md`.
- Current code/docs: `docs/performance-goals.md`, `docs/performance-goals-frontend.md`, `backend/Modules/Performance*.cs`, `backend/Modules/OperationsMonthlyOverview.cs`, `database/migrations/0029_performance_goals.sql`, `frontend/src/views/goals/*`, `frontend/src/api/performanceGoals.ts`, `frontend/src/types/performanceGoals.ts`, tests `backend.tests/PerformanceGoalChecks.cs`, `frontend/tests/performanceGoals.test.ts`.
- Homepage 个人经营速览 visual is already a separate card (F0, being done now): plan only its data impact, not its markup.

## User decisions
1. 本组名单 is kept per quarter. A quarter with no saved roster starts as a copy of the previous saved quarter. If no earlier roster exists at all, seed it with the people the current code already shows for that quarter, so nothing changes until the user edits.
2. Roster edits (remove / restore / add from candidates / add typed new name) are saved TOGETHER with the quarter targets in the same PUT, same transaction, same revision/409 rules, written to audit. Dashboard shows the roster read-only.
3. Anyone not in the quarter roster (removed, or a listing owner never added = 候选) has their listings' actuals counted in `__unassigned__` for that quarter's months; team total actual never changes. Their targets in that quarter do not count in team targets.
4. New listing owners not in the roster appear as candidates (flag "new"), never auto-added.
5. Remove then restore within the quarter: filled targets are kept (removal only excludes them) and come back.
6. Applies everywhere: `/overview`, `/operator-listings`, `/quarter-sheet`, and homepage `GET /api/operations/overview/monthly` (month → its quarter's roster).
7. All existing rules in `docs/performance-goals.md` stay (CNY yuan storage, null ≠ 0, unknown not zero-filled, no pro-rating).

## Output (write only these files in `讨论组/业绩管理改版-20261210/`)
- `接口.md` — the shared interface both sides use: storage (new table/columns, migration file name: pick the next free number after checking `database/migrations/`; note some recent untracked files may be placeholders), changed/new endpoints with request/response field names and types, roster semantics (seed, copy, candidate rules, audit action names), 409 cases.
- `施工卡-B<n>.md` — backend cards for Flash, in run order.
- `施工卡-G<n>.md` — frontend cards for Neon (业绩看板, 季度目标录入 + 名单抽屉, read-only roster drawer, drill-down + audit drawers restyle, api/types), in run order, design reference = final.html.
Each card follows the spec rules (≤30 lines, ≤5 items, ≤3 files, one check command; frontend: `cd frontend; npm run typecheck; npm test`; backend: the existing build/test command in `docs/DEVELOPMENT.md`). Mark which cards can run in parallel (no shared files). End your reply with the card list + order + parallel groups, and up to 3 business questions you could not resolve (do not guess amounts or 口径).

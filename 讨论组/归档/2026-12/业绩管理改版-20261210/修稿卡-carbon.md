# Fix card: final.html round 2 (Neon review + user decisions)

Mode: plan (design mockup). Edit only `讨论组/业绩管理改版-20261210/final.html`; append `## 修稿说明` (≤10 lines, Chinese) to `carbon-方案.md`. Time limit 20 minutes.

## User decisions (binding)
1. Roster changes are saved TOGETHER with the quarter targets (one "保存本季目标" click). Until saved they are pending (show a pending marker / count in the save bar). On 业绩看板 the roster is read-only: the `本组名单` button opens a view-only drawer with a link "去录入页修改". Homepage reflects only saved state.
2. A new listing owner who is not in the quarter roster goes to the 候选 pool (sales count in 未分配) and the drawer shows a hint like "有 1 位新负责人待确认"; only "加入本组" moves them in.
3. Remove then restore within a quarter: previously filled targets come back automatically (removal only excludes them from totals; say so in the remove-confirm text).
4. Team total actual never changes when roster changes: everyone NOT in the quarter roster (removed + candidates) counts in 未分配负责人链接.

## Fix every item in `neon-审-final.md`
1-3 严重 (search inputs lose focus; matrix input loses focus / no live recompute; candidate sales not in 未分配 — covered by decision 4), 4 (covered by decision 1), 5-9 中, 10-11 低. Use the wording Neon proposed unless it conflicts with the decisions above.

In 修稿说明: one line per review item ("N. 已改 / 未改 + 原因") plus one line per decision.

# Room R3: who should maintain the current tables — judged by the user's four criteria

Mode: room (brainstorm), round 3. Same rules: read-only, reply in this chat only, about 250 words in English, end with `AGREE: ... / DISAGREE: ...`. Time limit 10 minutes.

## The user's words since round 2 (verbatim)
- 「我不太懂这个，对于最小影响 长期可以维护 定版后续不怎么改动的 ，风险最小 哪种最好，继续讨论」
Criteria, in the user's order: (1) smallest impact on what already runs, (2) maintainable for the long term, (3) once finalized, rarely needs changing, (4) lowest risk.

## Read first
讨论组/前端显示慢-20261213/房间记录.md, rounds 1–2 (including the coordinator's checks after Carbon's turn).

## Settled (do not reopen)
Current-version tables for ads and sales; 0037–0039 is not resumed; history is not deleted; dictionaries for options and categories; mart view names unchanged; new tables are filled and checked (0 differences) before readers switch; PG tuning in a separate window, measured separately.

## New facts for this round
1. Blast radius of triggers: 0037's triggers fire AFTER INSERT/UPDATE/DELETE on raw.current_batch (0037:136), on raw.collection_batch (0037:141–147) and on core.reporting_batch (0037:138). raw.current_batch is written by the collector, collectors/raw_collect.py:125. Under R4, the copy logic runs inside the collector's publish transaction, so a trigger error or a lock wait fails or delays raw collection itself. Under R2, an error stays in the reporting projector; collection keeps running, and only report freshness waits.
2. The interface list is hard-coded in 0037 (lines 25 and 50: '035'…'053'). The projector has its own AD_SOURCES (collectors/reporting_project.py:17). Under R4, adding an ads interface means a DB migration as well as the projector change; under R2 it is one place.
3. Row copy volume per batch, estimated from card A: ads ≈ 31 rows, sales ≈ 111 rows.
4. R2's edge case (Carbon): the projector only picks batches with no core.reporting_batch row (reporting_project.py:45–48), so a pointer that moves back to an already-projected batch, or is deleted, is not followed. Measured on 12-09: the pointer-only effective set takes about 0.3 s to compute; the ads empty-batch fallback part about 3.6 s.
5. R5 (Opus, new): R2 plus a self-healing reconcile. Each projector run, after its normal work, compares each scope's batch in the current table with the expected effective batch (the same logic as 0037's drift view, kept as a read-only view) and rewrites only the scopes that differ. There are no triggers on raw tables, and the logic lives in one Python file plus one view. It needs one Qinglong script redeploy, which requires user approval.

## Round 3 questions
1. Score R2, R4 and R5 from 1 to 5 on each of the four user criteria, one line each, with the concrete reason behind each score.
2. Name the single most likely way each route breaks in its first year, and what the user would see when it does.
3. Final pick for this user. If you change your round-2 pick, say why.

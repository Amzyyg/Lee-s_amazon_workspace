# Room R2: which root-fix route is best

Mode: room (brainstorm), round 2. Same rules as round 1: read-only, reply in this chat only, about 200 words in English (300 allowed this round), end with `AGREE: ... / DISAGREE: ...`. Time limit 10 minutes.

## The user's words since round 1 (verbatim)
- 「大概说一下 要改动什么东西? 怎么变 改什么?」
- 「你们三个再深入交流讨论  哪种最好」

## Read first
- Everyone's round-1 turn and the coordinator's check: 讨论组/前端显示慢-20261213/房间记录.md
- New evidence, if the file exists: tmp/前端显示慢诊断-20261213/answer-c.md (an emulation of the 0037 v2 view on production data: market 49, campaign/keyword/target, 30 days and no lower bound, without the 0038 index)

## Facts added since round 1
1. Correction: the ads metadata layer has no lower date bound on purpose (backend/Modules/AdvertisingQueries.cs:344, comment "there is no lower date bound on it"). Adding one would change results.
2. Trigger-free set-wise view (Sol's 12-09 candidate): 1 day 7.8 s → 5.7 s, 30 days 22.4 s → 13.4 s (tmp/网站提速测量-20261209/sol2-answer.md). Far from the 2 s target.
3. 0037 is 187 lines: core.reporting_ad_effective_batch (one batch per dataset/account/scope), 5 functions, 7 triggers on 3 source tables, mart.reporting_ad_daily_v2 = pointer JOIN core.reporting_ad_daily USING (batch_id), plus a drift view. Old versions stay in the 9.89 M-row fact table. 0038 adds an index (market_id, report_kind, business_date, batch_id). The S4 gate (all four ads requests ≤ 2 s) has never been proven, locally or in production. Remaining production steps S1–S6 include 24 h and 7-day observation.
4. Projector: collectors/reporting_project.py (285 lines). project_one (line 216) only INSERTs one batch's rows into core.reporting_ad_daily or core.reporting_sales_daily, plus a core.reporting_batch row. It never deletes. The sales mart view has no fallback branch (0008); the ads view has the "0-row projection → previous non-empty" fallback (0036).
5. 19 backend files read mart.reporting_sales_daily or mart.reporting_ad_daily. Keeping view names and columns unchanged avoids touching them.
6. Data model §4 (database/models/三层数据模型.md): "旧raw/core批次先保留，未授权不清理" (keep old raw and core batches; no cleanup without authorization). raw keeps full history either way.
7. Changing the projector means redeploying a Qinglong script; that is outside the current authorization and would need the user's approval. Writes happen only in the 20:30–23:30 window.
8. NEW (answer-c.md, today, production, read-only): emulating 0037's v2 (effective pointer JOIN fact table USING batch_id) for market 49, campaign/keyword/target: 30 days 12.8 s, no lower bound 12.8 s, both runs, because a parallel seq scan reads 3.3 GB of the 9.89 M-row table. Without 0038, no existing index fits. In scope, 5,873 of 419,835 rows (30 days) and 32,225 of 730,971 rows (all dates) belong to an effective batch. The same filter without the join runs as an index-only scan in 1.3 s. Even with 0038, a pointer read has to walk every version's index entries in the range, roughly 70× the useful rows; a current-version table holds only those 5,873 / 32,225 rows.
9. Sales view semantics (0008): if raw.current_batch moves to a batch that is not yet projected, that scope's sales rows disappear until projection. Ads (0036) falls back to the previous non-empty projection instead. A current table must choose whether to keep these semantics or change them.

## Routes on the table
- R1: finish 0037–0039 for ads as planned. Sales gets a current-version table later.
- R2: 0040-style current-version tables for ads and sales, maintained by the projector in the publish transaction; the fact tables stay as history; mart views keep their names and read the current tables; drop 0037–0039.
- R3 (Opus, new): prune in place. The projector deletes the superseded batch's core rows for the same scope after a successful non-empty publish, keeping one fallback version; a one-time cleanup moves existing superseded rows to a history table (or deletes them, since raw keeps everything). Views and backend stay unchanged. Needs the user's authorization to clean core history.
- R4 (Opus, new): DB-maintained current tables. Reuse 0037's rehearsed trigger set (raw.current_batch, core.reporting_batch, raw.collection_batch events), but instead of a pointer row, the trigger copies the effective batch's fact rows into core.reporting_ad_current / core.reporting_sales_current and deletes the previous ones for that scope, in the same transaction. The projector and the Qinglong script stay unchanged; views keep their names. History stays in the fact tables, so no cleanup authorization is needed.

## Round 2 questions
1. Rank R1, R2 and R3 (or propose R4) on: speed at production volume, including the no-lower-bound metadata layer; correctness and fallback semantics; publish-time write cost and locking against Qinglong's per-minute projection; rollback; effort and time to a visible result; authorizations needed; long-term upkeep.
2. Reply to at least one concrete point from another member's round-1 turn.
3. Give one recommended route and its first two steps.

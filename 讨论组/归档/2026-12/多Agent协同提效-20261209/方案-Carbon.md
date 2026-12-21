## 需求理解
Cut end-to-end cycle time in the YFN coordinator + [dispatch.sh](file:///D:/AI项目/YFN数据工作台/YFN数据工作台-新项目/tools/agent/dispatch.sh) workflow without sacrificing code or data safety. Today's lag stems from four bottlenecks: (1) ~330s synchronous Flash round-trips for small lookups plus ~2m session-startup rule hunting; (2) `--no-context-files` stripping anti-overdefense and stop-on-mismatch rules while forcing `high` thinking on `plan`/`review`/`room`/Opus; (3) unanchored cards letting Flash drift or hang 15–20m before failover; (4) ~9m brainstorm round gaps and conflicting rules across four sources.

## 方案要点
1. **Reduce Flash Drift & Incomplete Edits (Step Size, Wording, Self-Check)**
   - **Step cap**: Max 2 files, `<=3` checklist items, and `<=120` changed lines per Flash `work` run; split larger plans into file-disjoint runs (set check to `BATCH` when coordinator runs one unified post-batch build).
   - **Card wording**: Anchor every item to `path :: symbol`, 1 reference pattern (`follow path:L10-25`), and explicit input/output/null types. Ban open-ended phrasing ("update callers as needed").
   - **Self-check**: Before exiting, Flash must grep touched files for `TODO|FIXME|\.\.\.` stubs, confirm modified files match the whitelist, and map every item to `file:line` (or halt pre-edit with `MISMATCH: file:line`).
2. **Stop Sol/Astra Over-Defending & Overthinking (Wording, Levels, Caps)**
   - **Exact wording (injected by `dispatch.sh` into `work`/`plan`/`review`)**: *"NO DEFENSIVE CODE BEYOND CARD: Implement only stated contracts. Add zero unrequested null/type guards, try/catch, fallbacks, retries, compat shims, or helpers. Trust internal types; note unguarded edge cases in 1 reply line instead of coding around them."*
   - **Thinking levels**: Drop default `high` to `medium` for construction plans, standard `work`, `review`, and `room` (remove hard `opus -> high` override at [dispatch.sh](file:///D:/AI项目/YFN数据工作台/YFN数据工作台-新项目/tools/agent/dispatch.sh#L56)); use `low` for Sol failure diagnosis and simple retries; reserve `high` strictly for money formulas, DB writes/migrations, cross-module architecture, and bid plans.
   - **Output caps**: Construction plan `<=25` lines (0 code); Sol diagnosis `<=10` lines; review `<=15` lines; brainstorm turn `<=180` words; coordinator per-round owner summary `<=12` lines (draft own turn while the 2 room subagents run in parallel).
3. **Templates (Exact Headings & Max Length)**
   - **Construction Plan (Sol/Astra, `<=25 lines`, 0 code blocks)**:
     - `## Whitelist`: exact file paths allowed to change.
     - `## Interface` *(optional, FE+BE only, `<=5 lines`)*: route, params, return fields, null semantics.
     - `## Checklist` *(`1..N`, `N<=6`)*: `[#] path :: function -> target change & ref path:line`.
     - `## Check`: single check command (or `BATCH`) + mismatch stop condition.
   - **Flash Completion Report (`<=15 lines`)**:
     - `## Items`: `[#] DONE | NOT_DONE (file:L1-L2) — 1-phrase note if incomplete/mismatch`.
     - `## Files Changed`: modified paths (checked against `Whitelist` before build).
     - `## Check Result`: `PASS | FAIL | BATCH` + exact first error line if `FAIL`.
     - `## Risks`: `None` or 1-line unguarded edge case noticed.
4. **Per-Mode Defaults & Fixed Instructions in [dispatch.sh](file:///D:/AI项目/YFN数据工作台/YFN数据工作台-新项目/tools/agent/dispatch.sh#L50-L145) & [models.conf](file:///D:/AI项目/YFN数据工作台/YFN数据工作台-新项目/tools/agent/models.conf#L18-L19)**
   - `read` (`6m` vs 20m; level: Flash default, `read:sol=low`, Luna/agy `medium`): prefix bash with `timeout 30`, targeted `grep`/`read` only (no full-file dumps), stop once answered, `<=35 lines` of `file:line` facts.
   - `work` (`10/25/45m` vs 15/30/60m): add stop-on-mismatch, zero-placeholder self-check, anti-overdefense clause, and Completion Report headings.
   - `plan` (`12m` vs 20m; default `level=medium`, pass `--level high` for bid plans): read only card-listed files, obey card headings/line cap, output zero code blocks when checklist requested, add no defensive layers.
   - `review` (`10m` vs 20m; default `level=medium`, `--level high` for DB/money): `<=15 lines`, real bugs/whitelist/contract misses only, never request unstated defensive guards.
   - `room` (`5m` vs 10m; default `level=medium` incl. Opus): `<=180 words`, react to prior disagreements, zero repo lookups.
5. **Rule Consolidation (Ownership & Target Length)**
   - **[AGENTS.md](file:///D:/AI项目/YFN数据工作台/YFN数据工作台-新项目/AGENTS.md) (`<=90 lines`)**: Single coordinator rulebook (routing, Decisions 1–9, auth, path rules, wrap-up line caps, plus a 6-line `dispatch.sh` CLI cheat-sheet). Auto-loaded at startup; retire the owner's pasted prompt (`0 lines`).
   - **[docs/多Agent协作规则.md](file:///D:/AI项目/YFN数据工作台/YFN数据工作台-新项目/docs/多Agent协作规则.md) (`3 lines`)**: Replace body with a redirect pointer to `AGENTS.md`; strip duplicated workflow/path clauses from `项目要求.md` (keep static product/directory baseline `<=50 lines`).
   - **[dispatch.sh](file:///D:/AI项目/YFN数据工作台/YFN数据工作台-新项目/tools/agent/dispatch.sh) (`~25 instruction lines`) & [models.conf](file:///D:/AI项目/YFN数据工作台/YFN数据工作台-新项目/tools/agent/models.conf) (`~20 lines`)**: Sole home for subagent execution rules, model IDs, and timeouts.
6. **Speed-Up Verification Over Next 3 Real Tasks (`tmp/agent-runs/runs.tsv` + Chat Timestamps)**
   - Track across 1 small task, 1 `Sol plan -> Flash work` task, and 1 brainstorm/large task vs today's baseline: (a) Time-to-first-action `<=60s` (vs 270s); (b) `<5`-file reads inline `<=30s`, background Flash `read` median `<=90s` (vs 290s); (c) Brainstorm subagent turn `<=60s` and round gap `<4m` (vs 9m); (d) Flash 1st-pass checklist+build pass `>=80%` with `0` unrequested defensive-code edits.

## 改动范围（模块、文件）
- [tools/agent/dispatch.sh](file:///D:/AI项目/YFN数据工作台/YFN数据工作台-新项目/tools/agent/dispatch.sh): Update mode default `--level` & Opus fallback (L50–57) and per-mode `instructions` (L130–145).
- [tools/agent/models.conf](file:///D:/AI项目/YFN数据工作台/YFN数据工作台-新项目/tools/agent/models.conf): Tighten `work_minutes` (`10/25/45`) and `mode_minutes` (`read=6, plan=12, review=10, room=5`).
- [AGENTS.md](file:///D:/AI项目/YFN数据工作台/YFN数据工作台-新项目/AGENTS.md), [docs/多Agent协作规则.md](file:///D:/AI项目/YFN数据工作台/YFN数据工作台-新项目/docs/多Agent协作规则.md), `项目要求.md`: Consolidate operational/CLI rules into `AGENTS.md`; replace `多Agent协作规则.md` with a 3-line pointer; remove duplicate workflow rules from `项目要求.md`.

## 风险与代价
- **[Critique — Decision 5] 4-hop wrong-edit chain (`Flash -> Sol diag -> Flash fix -> Sol writes`) is a latency trap**: Coaching Flash after it already misread logic burns 8–12 extra minutes and 2 card cycles while broken diffs remain in the working tree. *Fix*: If `<=2` lines are wrong, Coordinator fixes directly (Decision 2); if structural (`>2` lines or `>1` item failed), revert Flash's diff and jump straight to **Sol writes it**.
- **[Critique — Decision 5] "Timeout with zero output -> Luna reruns" has two traps**: Old 15–20m timeouts delay failover (mitigated by 6m `read` cap), and Luna is an uncalibrated coder. Use Luna failover for `read` only; fail over unavailable `work` cards directly to `Sol` (`low`/`medium`).
- **[Critique — Decisions 1+3+4] Serial `Sol plan -> Flash work` overhead on 1–2 already-read files**: When the Coordinator (Astra/Opus/Carbon) has already read the 1–2 target files under Decision 1, let the Coordinator write the checklist directly in Flash's card instead of spending 3–4m dispatching Sol; reserve Sol plans for `3+` unread backend files.
- **[Critique — Decisions 2+3+7] Coordinator = Astra conflict on large backend code**: Writing 3+ backend files inline blocks chat and bloats session context. Restrict Decision 7 self-execution to `read`/`plan`/`room`/design-review—keep large coding in background `dispatch.sh astra work`, and **never allow self-audit** (preserve Sol <-> Carbon swap).
- **[Critique — Decision 1] Background edits during fluid chat**: Allow background `read` anytime, but gate background `work` strictly on owner approval ("拍板/开发") and locked whitelists to avoid throwaway edits.

## 明确不做
- Do not replace `dispatch.sh`, add fragile background stdout-watcher wrappers on Windows Git Bash, or change fixed engines (`agy` frontend / `pi` backend).
- Do not alter frontend design-draft flow, bid-on-request, authorization gates, Sol audit triggers, or `PROJECT_STATUS`/`HANDOFF` line caps.

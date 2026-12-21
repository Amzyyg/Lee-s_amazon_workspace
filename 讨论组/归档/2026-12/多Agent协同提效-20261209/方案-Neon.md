## 需求理解
Cycle time is inflated by five measured bottlenecks rather than model capability: (1) ~2 min session startup reading scattered/conflicting rules and learning [dispatch.sh](file:///D:/AI项目/YFN数据工作台/YFN数据工作台-新项目/tools/agent/dispatch.sh); (2) blocking ~290 s + 40 s card-writing on small Flash lookups; (3) `--no-context-files` hiding anti-defensive rules from Sol/Astra while `dispatch.sh` forces `high` thinking in `plan`/`review`/`room` and for Opus; (4) Flash drifting on underspecified multi-step edits; (5) ~9 min brainstorm round gaps from verbose turns and summaries. Goal: cut wall-clock waiting sharply while preserving code quality and the owner's plain-Chinese workflow.

## 方案要点
**a. Reduce Flash drift & incomplete edits**
- **Card wording**: Use an imperative numbered checklist only; each item specifies exact file, symbol/function, and before→after behavior. Include a hard Whitelist, 1-line Non-Goal, and 1 exact check command; ban vague verbs ("optimize", "handle edge cases", "clean up").
- **Step size**: Cap a Flash `work` card at <=5 checklist items, <=2–3 files, and <=150 changed lines per edit call; split larger non-overlapping changes into parallel cards or route to Astra.
- **Self-check & mechanical check**: Require Flash to grep/re-read modified hunks for zero `TODO`/`...`/placeholders, run the single check command (<=2x), and fill the per-item report. In [dispatch.sh](file:///D:/AI项目/YFN数据工作台/YFN数据工作台-新项目/tools/agent/dispatch.sh), run `find -newer "$start"` on **all** `work` exits (not only `rc=124`) and print `CHANGED:` so the coordinator verifies whitelist compliance and zero-edit failures mechanically.

**b. Stop Sol/Astra over-defending & overthinking**
- **Exact `work` wording** (in `dispatch.sh`): *"Do ONLY what the card specifies. Do not add unrequested try/catch, fallback branches, null/type guards, compatibility shims, defensive helpers, or extra logging. Trust existing types and callers. No TODOs or placeholders. If existing code contradicts the card, stop immediately and report the mismatch instead of guessing."*
- **Exact `spec` / `review` wording**: `spec`: *"Read only named or directly referenced files. Output only the requested checklist/diagnosis template—zero code blocks, no speculative edge-case guards or alternative designs, <=35 lines."* `review`: *"Report only concrete bugs, data-loss risks, or formula errors against the card. No defensive guards or style nits. Max 10 issues, 1 line each."*
- **Thinking levels & output caps**: Drop blanket `high` defaults (and remove the unconditional `opus -> high` override). Default `room`, `spec`, `plan`, `review`, and standard Sol/Astra `work` to `medium`; reserve `--level high` for schema changes, cross-module rewrites, money formulas, or requested deep comparison. Cap `room` turns at <=150 words (bullets), Sol diagnoses at <=10 lines, and `work` replies at <=20 lines.

**c. Templates (exact headings & max lengths)**
- **Construction Plan (Sol/Astra → Flash, <=35 lines, 0 code blocks)**:
  1. `## Scope & Whitelist` — exact editable paths + 1-line non-goal
  2. `## Checklist` — numbered `1..N` (max 10): `path :: function — current -> target`
  3. `## Check & Stop` — 1 build/type-check cmd; exact code-mismatch halt trigger
- **Flash Completion Report (Flash → Coordinator, <=20 lines)**:
  1. `## Checklist Status` — `1. done|not done — path:line` (brief reason if not done)
  2. `## Files Changed` — exact paths modified/created
  3. `## Check Result` — `cmd -> PASS|FAIL` (+ 1-line error if failed)
  4. `## Blockers / Mismatches` — `None` or exact contradiction found

**d. Concrete `dispatch.sh` & `models.conf` changes (per mode)**
- `read` (default; Luna/Neon/Carbon `medium`; limit `8m` vs `20m`): Read-only, facts + `file:line`, <=30 lines, no proposals, stop once answered.
- `work` (`--level` required; `low=10m`, `medium=20m`, `high=40m` vs `15/30/60m`): Inject anti-defensive + stop-on-mismatch + pre-reply self-check + Completion Report headings; emit `CHANGED:` file list on every exit.
- `spec` *(new mode for Sol/Astra construction plans & Sol diagnoses; `tools=read,ls,find,grep`; default `medium`; limit `10m`)*: Inject `spec` wording above; separates spec timing from comparison plans in `runs.tsv`.
- `plan` *(comparison; default `medium`, `--level high` optional; limit `15m` vs `20m`)*: Read-only, exact card headings, <=80 lines, do not read other plans.
- `review` (default `medium`, `--level high` for DB writes/money; limit `12m` vs `20m`): Inject bug-only `review` wording above.
- `room` (default `medium`; remove line-56 `opus=high` override; limit `5m` vs `10m`): Read-only, react to prior round, <=150 words in bullets, no repetition.
- **Safety fix**: Ensure `agy` agents (`neon`/`carbon`) fallback `level=medium` when unset so `{level}` model substitution never yields a broken ID.

**e. Rule consolidation (file ownership & target length)**
- [AGENTS.md](file:///D:/AI项目/YFN数据工作台/YFN数据工作台-新项目/AGENTS.md) (**<=60 lines, sole session-startup doc**): Coordinator self-service thresholds, S/M/L routing, failure chains, brainstorm/review triggers, 3-line `dispatch.sh` CLI cheat sheet, wrap-up line caps.
- `项目要求.md` (**<=80 lines, read on demand before delivery/writes**): Directory placement, `private/` secrets, server txt workflow, delivery format; remove duplicated agent rules.
- [docs/多Agent协作规则.md](file:///D:/AI项目/YFN数据工作台/YFN数据工作台-新项目/docs/多Agent协作规则.md) (**retire**): Archive and leave a 5-line pointer to `AGENTS.md` + `dispatch.sh` to eliminate rule/path contradictions. Subagent rules live only in `dispatch.sh`; model IDs/limits only in [models.conf](file:///D:/AI项目/YFN数据工作台/YFN数据工作台-新项目/tools/agent/models.conf). Owner's pasted session prompt shrinks to **<=5 lines** (goal + route only).

**f. Verify speed-up over the next 2–3 real tasks**
- Measure 3 representative tasks (1 small backend, 1 medium Sol-plan→Flash-work, 1 brainstorm/frontend) via `tmp/agent-runs/runs.tsv` + a 1-line coordinator wrap-up note:
  - **Speed targets**: Time-to-first-action `<60 s` (baseline 270 s); `read` median `<90 s` (baseline ~290 s) with fewer dispatches; `room` turns `<55 s` (baseline 68–115 s); brainstorm round gap `<3 min` (baseline ~9 min).
  - **Quality gates**: Flash first-pass checklist `>=80%`, `0` whitelist violations, `0` unrequested defensive guards in diff, Sol-rewrite escalation `<=1/3`.
  - **Adjustment trigger**: If `medium` degrades `room`/`spec` quality, restore `high` only for that mode; if Sol-plan→Flash-work fails `>1/3`, route medium backend edits straight to Sol.

## 改动范围（模块、文件）
- [tools/agent/dispatch.sh](file:///D:/AI项目/YFN数据工作台/YFN数据工作台-新项目/tools/agent/dispatch.sh): Add `spec` mode; update per-mode instructions, default thinking levels, `opus` override, `agy` level fallback, and all-exit `CHANGED:` file detection.
- [tools/agent/models.conf](file:///D:/AI项目/YFN数据工作台/YFN数据工作台-新项目/tools/agent/models.conf): Tighten `work_minutes` (`10/20/40`) and `mode_minutes` (`read=8, spec=10, plan=15, review=12, room=5`).
- [AGENTS.md](file:///D:/AI项目/YFN数据工作台/YFN数据工作台-新项目/AGENTS.md): Rewrite as the single <=60-line coordinator rulebook with `dispatch.sh` quick reference.
- `项目要求.md`: Strip duplicated multi-agent rules; keep project/security/delivery standards <=80 lines.
- [docs/多Agent协作规则.md](file:///D:/AI项目/YFN数据工作台/YFN数据工作台-新项目/docs/多Agent协作规则.md): Archive legacy text and replace with a 5-line pointer (update inbound references).

## 风险与代价
**g. Challenges to Fixed Decisions (risks & guardrails)**
- **Decision 3+5 (`Sol plan -> Flash edit -> Sol diagnose -> Flash fix -> Sol write`) risks ping-pong slower than Sol direct**: Prose-only ("no code") plans make Flash prone to subtle logic/type misses; a 4–5 hop retry loop can take 15–25 min vs ~5–7 min for Sol coding directly at `medium`. *Guardrail*: Only retry Flash after Sol diagnosis for trivial omissions/typos; on logic misunderstandings or >2 failed items, skip Flash retry and have Sol write immediately.
- **Decision 5 (`Flash unavailable -> Luna reruns same work card`) is unproven for coding**: Luna is only validated as Tier-2 read-only research (`read`), not `work`-mode code edits. *Guardrail*: Keep `Flash -> Luna` for `read` outages, but route `work`-mode outages to `Sol (--level low)` unless Luna passes a `work` trial.
- **Decision 7 (coordinator self-executes matching model) breaks isolation in comparison (`比稿`), `review`, and heavy Astra `work`**: In-context `比稿`/`review` suffers anchoring and confirmation bias, while Astra writing 3+ backend files in the main chat bloats coordinator context. *Guardrail*: Apply Decision 7 to `room`, `spec`, and small `read`s, but keep fresh dispatch for `比稿`, `review`, and large Astra `work`.
- **Decision 1 ("readable in a few minutes") is too fuzzy**: Reading 6+ long files directly bloats coordinator context and slows all later turns. *Guardrail*: Set a countable cap (`<=3 files` or `<=300 lines` or `<=2 greps`); broader scans go to Flash.
- **Decision 6 (compressed brainstorm summary) may trigger extra owner Q&A**: Omitting *why* models disagree forces a non-technical owner to ask follow-up questions. *Guardrail*: Each disagreement item must include a 1-line plain-Chinese trade-off (who backs it + business impact) and end with 1 clear question.
- **Operational trade-offs**: Shorter timeouts can cut legitimately slow runs (mitigated by `TIMEOUT_PROGRESS` resume and `--limit`); `medium` thinking may occasionally miss subtle edge cases (watched during the 3-task trial).

## 明确不做
- Do not replace [dispatch.sh](file:///D:/AI项目/YFN数据工作台/YFN数据工作台-新项目/tools/agent/dispatch.sh), change `agy`/`pi` engine bindings, or introduce a new orchestration framework.
- Do not alter the frontend design-draft flow (Neon draft → Carbon review → owner approval), on-request-only plan comparison, authorization rules, or Sol review triggers (DB writes, money formulas, or on request).
- Do not raise `PROJECT_STATUS.md` (<=100L) or `HANDOFF.md` (<=80L) limits, or add extra test suites / mandatory audit rounds.
- Do not put code snippets in construction plans or re-enable `--context-files` for subagents.

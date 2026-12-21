## 需求理解
The owner wants shorter cycle times without losing quality. Three things cost the most time: (1) the coordinator sits blocked while Flash does lookups (median about 290 s), (2) the coordinator spends minutes learning the rules and `dispatch.sh` at the start of each session, and (3) brainstorm rounds are about 9 min apart. On quality, Flash drifts or leaves edits half-done, and Sol/Astra add guards nobody asked for, partly because the "no extra defensive code" rule never reaches them. `--no-context-files` means they only see the fixed instructions in `dispatch.sh` plus the card. I am designing within decisions 1–9 and flagging where I think some of them are risky.

## 方案要点
**a. Less Flash drift and fewer unfinished edits**
- Step size: one Flash card has at most 3 files and at most 10 numbered items, and each item touches one function. Bigger plans become serial cards, using `--resume` to keep context.
- Card wording: each item names `path :: function`, says new or change, gives a one-line anchor (existing text that locates the spot), and a "done when" condition. Exact names, signatures, `table.column` and constants are allowed; statements are not (see g).
- Self-check: added to the work-mode fixed instructions (wording under d).
- Objective check: `dispatch.sh` writes `changed.txt` after every work run, listing files newer than the start stamp (the same `find -newer` it already runs on timeout). The coordinator compares that list with the whitelist and the item `file:line`s before running the build. This needs no git.

**b. Stopping Sol/Astra over-defending and overthinking.** Exact text for the plan/work/diag fixed instructions:
> "Scope: do exactly what the card asks, nothing more. Do not add validation, null checks, try/catch, fallbacks, retries, default values, logging, config options, compatibility code, helpers or tests that the card does not name; trust existing callers and types. If you believe one is truly needed, do not add it — list it under NOT DONE (SUGGEST), max 3 lines. Take the first approach that satisfies the card and matches existing code patterns; do not compare alternatives or re-verify settled points. If something is ambiguous, stop and state it in one line instead of covering every case."
- Thinking levels:
  - Sol plan or diag: medium.
  - Astra plan: high.
  - Astra work: medium, or high for schema or money work.
  - Opus and room turns: stay high (they take 70–115 s, so they are not the bottleneck).
- Output caps:
  - construction plan ≤ 40 lines
  - diagnosis ≤ 10 lines
  - review ≤ 15 issues
  - room turn ≤ 200 words

**c. Templates**
Construction plan (≤ 40 lines):
```
GOAL: <one sentence>   FILES: <whitelist>   CHECK: <command>
ITEMS (ordered, max 10)
N. <path> :: <function> (new|change) — becomes: <1–2 sentences; exact names/signature/table.column allowed; no statements>
   anchor: <existing line text>   done when: <observable result>
STOP IF: <conditions>   INTERFACE: <only if front+back>
```
Flash report (≤ 20 lines, nothing else):
```
ITEMS
1. DONE <path>:<start>-<end>
2. NOT DONE — <one-line reason>
FILES CHANGED: <paths>
CHECK: <command> -> pass | fail: <first error line>
NOT DONE (SUGGEST): <≤3 lines or "none">
```

**d. Changes to `dispatch.sh` and its defaults**
- **read:** `mode_minutes[read]` goes from 20 to 10, so a hung run is detected sooner (the worst measured run was 382 s). Add: "Answer only the listed questions, then stop. ≤ 30 lines; quote at most 5 lines per finding; no file dumps."
- **work:** add the self-check text: "Do items in order; after each edit re-read the edited lines; change only lines the item needs (no renames, reformatting, reordering, cleanup). Before replying, re-read each changed file and tick every item; search your changes for TODO, '...', placeholders, empty bodies. Reply only in the card's report template." Also add the Scope text from b, and write `changed.txt` on every run.
- **plan:** add the Scope text. Default `plan:sol` = medium; Astra and Opus stay high.
- **New `diag` mode:** read-only, medium, 10 min. Fixed text: "Find why the listed items fail. Output ≤ 10 lines: cause file:line, then the fix as construction-plan items." This keeps decision 5's diagnosis step short.
- **review:** keep high, add a cap of ≤ 15 issues. **room:** add "Last line: AGREE: … / DISAGREE: …" so the coordinator can build its consensus / disagreements / for-the-owner summary from those lines.
- **New `--bg` option:** prints the run-id at once, runs the job detached, and writes `run_dir/status` at the end. Add `dispatch.sh status <run-id>`. With this the coordinator keeps talking to the owner during Flash scans and Astra coding.
- Keep `--no-context-files`; subagents get their rules only from the fixed instructions.

**e. Consolidating the rules**
- `docs/多Agent协作规则.md` becomes the single coordinator rules doc, ≤ 150 lines, rewritten to decisions 1–9. It currently says "never read yourself" and uses Flash → Sol → Astra, which decisions 1, 3 and 5 replace.
- Its  is a ≤ 20-line quick start: who does what, one copy-paste `dispatch.sh` command per common case, and the escalation order. This removes the 2-minute learning phase.
- `AGENTS.md` shrinks to ≤ 15 lines: a pointer plus the hard limits (private/, git, server, authorization).
- `项目要求.md` keeps only non-agent project rules (file layout, doc line limits, report wording).
- The owner's pasted prompt becomes one line: "follow AGENTS.md".
- Rules aimed at subagents live only in `dispatch.sh`; the rules doc points to them and does not repeat them.
- Path conflicts are listed once during consolidation and the owner picks.

**f. Checking the speed-up over the next 2–3 tasks**
- Name cards `<task>-<step>.md`, so `runs.tsv` already groups runs by task.
- Take one small backend task, one medium task (Sol plan → Flash), and one brainstorm.
- Record per task: request → first action (target < 60 s), total time to report, time the coordinator spends blocked in foreground dispatches, number of dispatches, share of Flash items DONE on the first pass (target ≥ 80%), out-of-card guards found in the diff (target 0), and the gap between brainstorm rounds (target ≤ 4 min).
- Compare against today's numbers. If the medium-task pipeline is slower than one Sol run would be, revisit decision 3 (see g).

**g. Problems I see in the fixed decisions**
- **D4 "no code":** with a drift-prone executor, plain prose is the main source of ambiguity. Allow exact identifiers, signatures, `table.column` and constants. Still ban statements and pseudo-code.
- **D5:** "incomplete" and "wrong" should be handled differently.
  - If the report shows NOT DONE items, just resume Flash on those items; no Sol call is needed.
  - If the build error already points to `file:line`, the coordinator can write the fix card itself.
  - Sol diagnosis only for wrong logic. Otherwise it adds about 5 min of serial waiting.
- **D7 vs D2:** if the coordinator is Astra and the task is large, "do it yourself" would make the coordinator write business code, fill its context and block the conversation. Apply D7 only to read/plan/room/review steps. For work steps, dispatch anyway, in the background.
- **D3 middle tier:** Sol plan plus Flash execution means two serial dispatches. For 1–2 file changes this may be slower than Sol writing directly. There is no data yet, so measure it in f before treating it as fixed.
- **D1:** add a size cap so "small" stays small, for example ≤ 5 files or ≤ about 600 lines. Beyond that, the expensive coordinator's tokens cost more than waiting for Flash in the background.

## 改动范围（模块、文件）
- `tools/agent/dispatch.sh`:
  - fixed instructions per mode
  - `diag` mode
  - default levels
  - `changed.txt` on every run
  - `--bg` option and `status` subcommand
- `tools/agent/models.conf`: `mode_minutes` read=10, diag=10.
- `docs/多Agent协作规则.md`: rewrite to ≤ 150 lines with the quick start and both templates.
- `AGENTS.md`: cut to ≤ 15 lines. `项目要求.md`: remove agent rules that duplicate the rules doc.

## 风险与代价
- `--bg` on Git Bash/Windows: a detached process may die when the coordinator's shell tool exits. Test it once with a real short run before relying on it.
- Medium thinking for Sol plans may miss subtle logic. Money or data-definition work stays high.
- Allowing identifiers in plans could let Sol slip in code. The coordinator rejects any plan item containing statements.
- Several background replies arriving at once inflate the coordinator's context. The report caps limit this.
- Consolidation may drop a rule. The owner should do a quick old-vs-new check of the rule list.
- The 10-minute read limit could cut off a genuinely wide scan. Pass `--limit` for those.

## 明确不做
- No automatic retry or fallback chain inside `dispatch.sh`; the coordinator still counts failures and escalates.
- No parsing of cards to enforce whitelists automatically; `changed.txt` is enough.
- No removing `--no-context-files`, and no per-model prompt files.
- No changes to the frontend design-draft flow, comparison plans (比稿), authorization, wrap-up limits, Sol review triggers, or model choices.
- No new test harness and no daemon or orchestration service.

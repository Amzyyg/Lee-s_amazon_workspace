## 需求理解

Cut the time from the owner’s request to a verified result. A typical Flash lookup costs about **5½ minutes** including the card. The coordinator can answer some of those questions in under a minute. In brainstorms, the roughly nine-minute gap between rounds offers more room for improvement than the 68–115 seconds members spend answering.

## 方案要点

1. **Start with the shortest route.** The coordinator reads small references directly and may make an authorized one- or two-line fix. Give Flash wide scans, bounded DB queries, or independent background work. For a small, clear backend change, Flash locates the implementation and edits it in one run. For existing logic that needs interpretation, Sol plans and Flash executes. For schema changes, cross-module work, or three or more backend files, Astra plans or implements in the background. The coordinator fills its own model’s seat whenever assigned.
2. **Give Flash one observable outcome per card.** Include the target function, allowed files, expected behavior, one concrete acceptance example, and the condition that requires stopping. Aim for 1–5 checklist items that can be verified together. Exact fixed instruction for writers: **“Complete every numbered item. Reopen each changed function and check it against the stated outcome. Preserve existing behavior outside the card. Add a guard, fallback, helper, or test only when the card or an existing caller requires it. If the code contradicts the card, report the item and evidence.”**
3. **Keep the handoff short enough to check.** Construction-plan heading `Checklist`, maximum five numbered lines per coherent batch. Each line uses `1. path | function | required end behavior`. No code or rationale. Flash report headings `Items` and `Changed files`, maximum ten lines per batch. Use `1. done | path:line` or `1. not done | path:line | blocker`, followed by the paths actually edited. The coordinator checks each cited location and the actual changed-file list, then runs one build/type check for the batch.
4. **Set thinking and output by mode.** Remove the unconditional Opus `high` override and honor explicit `--level`. Add this fixed instruction for Sol/Astra: **“Use the first approach that satisfies the card and existing callers. Stop once every item has an answer. Discuss alternatives only if choosing one changes the requested behavior.”**

   | Mode | Proposed default and output |
   |---|---|
   | `read` | Flash engine default, Luna and agy medium. Return up to five findings with source locations unless the card requests an inventory. |
   | `work` | Keep explicit level. Low for clear edits, medium for ordinary implementation, high for a named schema or business-rule risk. Use the item report. |
   | `plan` | Medium. The card selects the construction checklist or the existing comparison headings. Comparisons stay within one screen. |
   | `review` | Medium, high for DB writes or money formulas. Report concrete defects with severity and `file:line`. A clean review takes one line. |
   | `room` | Medium, up to 100 words per member. Launch the other seats together while the coordinator writes its own turn. Log full turns and show the owner only consensus, disagreements, and decisions needed, in plain Chinese. |

5. **Route failures by evidence.** Flash connection failure, crash, or timeout with zero output goes to Luna on the same card. For incomplete or incorrect work, Sol diagnoses in up to three lines, Flash repairs once, then Sol implements if needed and the chain ends. Inspect existing edits before any retry. Frontend escalation remains Neon → Carbon → stop.

## 改动范围（模块、文件）

- Make `docs/多Agent协作规则.md` the sole workflow reference, targeting 80–100 lines including routing, templates, escalation, and acceptance. Reduce `AGENTS.md` to an entry point of at most ten lines. Replace duplicated workflow text in `项目要求.md` and the session prompt with a link. Keep project-wide requirements at their existing source and use project-root-relative paths.
- Put the quoted instructions, mode outputs, and thinking defaults in `tools/agent/dispatch.sh` so `--no-context-files` agents receive them. Keep model IDs and time ceilings in `tools/agent/models.conf`. Check resolved prompts, models, levels, and limits with the existing `--dry-run`, including an Opus override and an agy model.

## 风险与代价

- Three files can make a mechanical rename “large.” Keep the threshold, but let Astra produce a short checklist in that case. An Astra coordinator assigned substantial coding also loses background concurrency. Use its planning seat and let Flash execute when the checklist is sufficient.
- A nonempty reply earns launcher status `OK` even when work is incomplete. A timeout’s default workspace watch can also pick up another writer’s edit. Pass explicit whitelist paths via `--watch` and inspect the actual edits before classifying progress.
- **Pilot on the next 2–3 real tasks.** Pair each with a comparable prior task where available. Record request, first useful action, verification, time awaiting the owner, and repair count. Use `runs.tsv` for agent durations and count overlapping calls once in elapsed time. Target first useful action within one minute and at least 25% less request-to-verification time excluding owner wait, with every checklist item verified, required reviews complete, and no increase in repairs. Report each task separately. Treat unmatched Sol/Astra coding runs as initial measurements.

## 明确不做

Retain the existing launcher, frontend design approval, owner-requested comparison, authorization boundaries, wrap-up limits, and review triggers. Keep the 15/30/60-minute work ceilings during the pilot so the first coding measurements can inform any later change.

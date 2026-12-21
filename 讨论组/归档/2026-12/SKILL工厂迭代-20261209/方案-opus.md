# Opus plan: Skill Factory v2.0

## 1. Requirement understanding
- The user wants one portable "skill that makes skills". It must create and revise skills of any type: business, utility, workflow or knowledge. Copying the folder to any computer and any host has to be enough to run it.
- The factory has to follow every rule it applies to the skills it makes: only `name` + `description` in frontmatter, relative paths, host-neutral wording, stdlib Python with a by-hand fallback, one version + changelog, and the signature in the footer.
- Each generated skill has a fixed result: it goes to the agreed output folder with a clean zip and an HTML one-pager that is always produced. An HTML report for the skill's own output is made only if the interview asks for it.
- The factory learns slowly and under control. Lessons wait in a pending list, change only with user approval, can be rolled back, and stay under a size budget.

## 2. Plan points
**File list.** About 20 files, total folder ≤ 200 KB, text files ≤ 100 KB.

| Path | Purpose | Cap |
|---|---|---|
| `SKILL.md` | Frontmatter `name: skill-factory` + `description`. Body has the 8-step flow, core rules (true for every skill), the line `Version: 2.0.0`, links to references, and the signature footer | ≤ 250 lines |
| `使用说明.md` | Human guide covering install, a sample run, the config line `default output folder: SKILL创建专属/` (a YFN example, not hard-coded), how to roll back, and the signature footer | ≤ 120 lines |
| `CHANGELOG.md` | The factory's single version history. Newest entry first and it must match `Version:` | grows; prune at cleanup |
| `pending-lessons.md` | Lessons waiting for approval (format below) | ≤ 30 entries |
| `references/interview.md` | One plain question per turn, grounded pushback, name proposal, the question "should the result be a web page?", and when to stop | ≤ 120 lines |
| `references/acceptance-example.md` | Format: trigger phrase / input / expected observable result. On a revision, old cases are kept and run again | ≤ 60 lines |
| `references/portability-rules.md` | Paths, wording, secrets, links, Python + by-hand fallback, honest "done vs previewed" reporting | ≤ 100 lines |
| `references/type-cards/{business,utility,workflow,knowledge}.md` | One card per type (format below) | ≤ 40 lines each |
| `references/templates/SKILL.template.md`, `使用说明.template.md` | Skeletons with placeholders, changelog section and signature footer | ≤ 80 lines each |
| `references/final-checklist.md` | By-hand version of `check_skill.py`, one checkbox per check | ≤ 50 lines |
| `references/self-improvement.md` | Three drawers, lesson rules, cleanup about every 5 skills, size budget, rollback | ≤ 80 lines |
| `assets/one-pager.template.html` | Self-contained offline template: inline CSS, no fonts/CDN/JS imports. Has `{{…}}` slots and a footer signature | ≤ 15 KB |
| `assets/report.template.html` | On-demand output-report template, copied into a generated skill only if the user says yes | ≤ 15 KB |
| `scripts/scaffold_skill.py` | Creates `<out>/<name>/` from the templates: version 0.1.0, changelog stub, signature footers, and `references/` / `scripts/` / `assets/` only when asked for | ~150 lines |
| `scripts/render_one_pager.py` | Reads the finished SKILL.md (frontmatter, `Version:`, fixed `##` headings) → `SKILL-ONE-PAGER.html` | ~200 lines |
| `scripts/check_skill.py` | Runs the final check on a folder or a zip (checks listed below). `--self` checks the factory itself | ~250 lines |
| `scripts/package_skill.py` | Builds a clean UTF-8 zip (leaves out `__pycache__`, `.env*`, `*.zip` and dotfiles), then runs `check_skill` on the zip | ~80 lines |
| `evals/trial-cases.md` | 2 small fictional cases, one business and one utility, used only to try out candidate lessons | ≤ 60 lines |
| `SKILL-ONE-PAGER.html` | The factory's own one-pager, rendered by its own script | generated |

**What `check_skill.py` checks:**
- 0-byte files
- absolute or drive paths, `~/` and user-home paths
- secret patterns (API keys, tokens, passwords) and `.env*` files, including inside the zip
- `http(s)://` links
- signature found in the frontmatter, or missing from any of the 3 footers
- frontmatter keys other than `name` + `description`
- the same version in SKILL.md, the newest changelog entry, the one-pager and 使用说明
- host tool names such as "Bash tool" or "Read tool"
- size budget

It prints PASS/FAIL per item with file:line, and exits with a non-zero code on failure.

**Type cards.** Each card has the same 4 parts:
- (a) when a skill counts as this type, in 1 line
- (b) extra interview questions, up to 3
- (c) type tips, max 5 bullets, the type drawer
- (d) a typical acceptance example, 1

A new tip has to replace or reword an existing one once the card already has 5.

**How the one-pager is made.** It is built in step 6 and only from the finished SKILL.md: `render_one_pager.py` fills the template. Without Python, the AI fills the same slots by hand, following the field map at the top of the template, and says it did so. The version shown must equal `Version:`, and `check_skill` enforces this.

**How the pending-lessons list works.** Each entry has:
- id and date
- the lesson in one plain sentence
- the drawer it would go into: single-skill / type card / core
- source skills (list)
- whether it is a safety issue: y/n
- status: waiting / proposed / accepted / rejected

How an entry moves:
- Single-skill detail is fixed in that skill and never enters the list.
- An entry is proposed only when it has 2 different source skills, or when it is a clear safety issue.
- A proposal shows plain-language before/after. It prefers rewording an existing rule over adding a new one.
- The change is tried on both trial cases. It is kept only if the user approves, and that bumps the factory's minor version with a changelog entry.
- Rejected entries stay for one cleanup cycle and are then removed.
- About every 5 skills there is a cleanup: merge duplicates, prune stale lessons, check the size budget.

## 3. Change scope
- **First:** make a full backup zip of v1.3, `skill-factory-v1.3-backup-<date>.zip`, next to the folder.
- **Rewrite in place:**

| v1.3 file | becomes |
|---|---|
| `SKILL.md`, `使用说明.md`, `SKILL-ONE-PAGER.html` | rewritten in place, same names |
| `grill-interview-protocol` | `interview.md` |
| `cross-platform-rules` | `portability-rules.md` |
| `skill-md-template` | `templates/` |
| `skill-one-pager-spec` | merged into the one-pager template's field map |
| `deliverable-one-pager-spec` + `assets/deliverable-one-pager-template.html` | `assets/report.template.html` |
| `audit_generated_skill.py` | `check_skill.py` |
| `render_skill_one_pager.py` | `render_one_pager.py` |
| `self_test.py` | becomes `check_skill.py --self` |

- **Merge, then delete:** `README.md` and `distribution-guide` go into `使用说明.md`.
- **Delete:** `skill-index.md`, `kb-sources.example.json`, `agents/`, `blueprints/` (all four), `references/architecture-tiers`, `init_blueprint.py`, `validate_blueprint.py`, and `evals/evals.json`, which holds the 4 Amazon cases. They remain in the backup zip only.
- **Move:** `generated-skills/amz-offsite-demand-research/` goes to `SKILL创建专属/amz-offsite-demand-research/` as a sibling product, unchanged. If that name is already taken, the copy stays in the backup only and I report it. The `amz-*` blueprints are not moved; they stay archived in the backup only.
- **Add:** `CHANGELOG.md` (v2.0.0, plus a summary of v1.x), `pending-lessons.md`, `type-cards/`, `final-checklist.md`, `self-improvement.md`, `acceptance-example.md`, `scaffold_skill.py`, `package_skill.py`, `evals/trial-cases.md`.
- **Last:** run `check_skill.py --self` and render the factory's one-pager.

## 4. Risks and cost
- **Chinese filenames in zips:** `zipfile` sets the UTF-8 flag, but some older Windows unzip tools may still garble the names. 使用说明 will note this.
- **Secret and path checks:** they can false-positive. Allow a small inline ignore marker, and list every hit for a human to judge.
- **One-pager parsing is brittle:** the SKILL template therefore fixes the required `##` headings, and the render script fails loudly if one is missing.
- **Without Python:** the by-hand fallback is slower and less reliable. The fix is a strict checklist plus honest "checked by hand / not checked" lines.
- **Host-neutral wording drifts over time:** `check_skill` greps for host tool names.
- **The factory may bloat again:** handled by the hard caps, the 5-bullet type cards and the cleanup every 5 skills.
- **Moving the product could break links that point into the old path:** handled by grepping after the move.
- **Cost:** about 1 focused session to build (roughly 1.5k lines of text + 700 lines of Python), plus 1 session for the user to try one business and one utility example.

## 5. Explicitly not doing
- Changing or adapting `yfn-skill-creator` / `yfn-skill-authoring-delivery`, or anything YFN-cloud-specific.
- Rebuilding the two old Amazon skills as tests.
- Bringing back a blueprint stage, a skill registry, Tier/chassis levels, the single/multi split, local KB lookup, host adapters (`agents/openai.yaml`), forced A/B every turn, or multiple version numbers.
- Producing an HTML output report when the user did not ask for one.
- Third-party Python packages, network calls, external links, or absolute paths anywhere in the factory.
- Changing the factory's rules on my own: every lesson goes through the pending list and needs user approval.

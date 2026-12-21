## 1. Requirement understanding
Replace `SKILL创建专属/skill-factory/` (v1.3) in place—after taking a full backup zip—with a lean, portable **Skill Factory v2.0** that creates and revises skills of any type (`business`, `utility`, `workflow`, `knowledge`) on any machine or AI host (Claude Code, Codex, Pi, etc.) simply by copying the folder.
Portability is strict: minimal `SKILL.md` frontmatter (`name` + `description` only), relative paths, host-neutral wording ("read the file"), stdlib-only Python with mandatory by-hand fallbacks and honest reporting when Python is absent, zero secrets/external links, unified versioning + changelog, and signature `「观己 · 无界 · Lee」` in footers only.
Both creation and revision share one 8-step loop (intake → 1-question/turn interview with grounded pushback → acceptance example → draft/patch → user trial → offline HTML skill one-pager → final audit → deliver to agreed output folder + clean zip), with on-demand output-report HTML only when requested.
Self-improvement is governed by anti-bloat guardrails (3 drawers, pending-lessons queue, 2-skill or safety promotion bar, reword-first, 2-case trial, user approval, 5-skill cleanup, size budget, changelog rollback); YFN cloud skills and old Amazon skills are untouched.

## 2. Plan points
**Final v2.0 file list** (`SKILL创建专属/skill-factory/`, total budget: **11 files, ≤ 1,100 lines / ≤ 120 KB**):
- `SKILL.md` (≤ 200 lines): Core 8-step create/revise workflow, portability & Python-fallback rules, 3-drawer self-improvement rules, single version (`2.0.0`) + changelog, footer signature.
- `使用说明.md` (≤ 80 lines): Plain-language user guide, starter prompts, default output folder note (`SKILL创建专属/<skill-name>/` + zip), copy-anywhere guide, version `2.0.0`, footer signature.
- `SKILL-ONE-PAGER.html` (≤ 15 KB): Self-contained offline HTML overview of Skill Factory v2.0, generated from `SKILL.md` (version `2.0.0`, footer signature).
- `references/type-cards.md` (≤ 100 lines): Four type cards (`business`, `utility`, `workflow`, `knowledge`), capped at ≤ 5 bullets each.
- `references/pending-lessons.md` (≤ 60 lines): Candidate-lesson staging log + skill counter for the every-5-skills cleanup pass.
- `references/templates-and-checks.md` (≤ 120 lines): Minimal templates (`SKILL.md`, `使用说明.md`, acceptance example), step-7 by-hand audit checklist, and by-hand HTML fallback guide.
- `evals/trial-cases.md` (≤ 50 lines): Two generic non-Amazon trial cases (1 business, 1 utility) for testing proposed factory rule updates.
- `assets/skill-one-pager-template.html` (≤ 8 KB): Zero-dependency offline HTML/CSS template for rendering any skill's `SKILL-ONE-PAGER.html`.
- `assets/output-report-template.html` (≤ 8 KB): Optional offline HTML report template copied into a generated skill's `assets/` *only* when the user asks for web-page output in step 2.
- `scripts/render_one_pager.py` (≤ 180 lines): Stdlib-only generator turning a finished `SKILL.md` into `SKILL-ONE-PAGER.html`.
- `scripts/check_and_pack.py` (≤ 220 lines): Stdlib-only auditor + clean zip packager for generated skills and factory self-check.

**Scripts (stdlib-only Python + mandatory by-hand fallback):**
- `render_one_pager.py <skill-dir>`: Parses `SKILL.md` (frontmatter, version, purpose, workflow, inputs/outputs, usage, footer), injects into `assets/skill-one-pager-template.html`, writes `SKILL-ONE-PAGER.html` with matching version and footer signature `「观己 · 无界 · Lee」`. Fallback without Python: fill `skill-one-pager-template.html` manually following `references/templates-and-checks.md` and state honestly that rendering was manual.
- `check_and_pack.py <skill-dir> [--pack <out.zip>] [--self]`: Verifies 0-byte files, absolute/local paths, host tool names, secrets/`.env` (both folder and inside generated `.zip`), external URLs, frontmatter purity (`name`+`description` only, no signature), footer signature presence, and version sync across `SKILL.md` / `使用说明.md` / `SKILL-ONE-PAGER.html`. `--pack` creates a clean portable zip (excluding temp/secret files) and re-scans zip entries. `--self` also enforces factory line/size budgets and the ≤ 5-bullet cap per type card. Fallback without Python: run the step-7 manual checklist and state clearly what was verified vs only previewed (never claim a zip was scanned if Python was unavailable).

**Type cards (`references/type-cards.md`):**
- One shared file with 4 clearly fenced sections (`business`, `utility`, `workflow`, `knowledge`), each capped at **5 concise bullets** covering interview focus, typical structure, and common failure modes. Single-skill quirks never enter a card (Drawer 1); universal rules go to `SKILL.md` (Drawer 3); type-specific guidance stays on its card (Drawer 2).

**One-pager & on-demand output HTML:**
- Step 6 *always* builds `<skill-dir>/SKILL-ONE-PAGER.html` from the finished `SKILL.md` via `render_one_pager.py` (or manual fallback), guaranteeing one offline file, exact version match, and footer signature.
- Step 2 interview explicitly asks "Should the skill's output be a web page?" Only on "yes" is `assets/output-report-template.html` copied and wired into the generated skill.

**Pending-lessons workflow (`references/pending-lessons.md`):**
- New lessons from real runs are logged as staging entries (`lesson | target drawer | evidence skills | safety flag`).
- A lesson is proposed to the user *only* once it appears across **2 different skills** or exposes a **clear safety mistake**.
- Proposal format: prefer rewording an existing rule over adding a new one; show plain-language before/after; trial against the 2 cases in `evals/trial-cases.md`; merge only after explicit user approval, bumping the factory's single version + changelog (enabling clean rollback). Every ~5 created/revised skills, prune stale/redundant pending entries and check the size budget.

## 3. Change scope
- **Pre-step (safety)**: Create full backup archive `SKILL创建专属/_backups/skill-factory-v1.3-backup-<date>.zip` before modifying anything.
- **Moved out**: `generated-skills/amz-offsite-demand-research/` → move to `SKILL创建专属/amz-offsite-demand-research/` (product lives alongside other skills, not inside the factory; remove empty `generated-skills/`).
- **Rewritten in place (unified to `v2.0.0`)**:
  - `SKILL.md`, `使用说明.md` (absorbs portable install notes from `README.md`), `SKILL-ONE-PAGER.html` (regenerated from v2.0 `SKILL.md`).
  - `assets/deliverable-one-pager-template.html` → rewritten & renamed to `assets/output-report-template.html`; add `assets/skill-one-pager-template.html`.
  - `scripts/render_skill_one_pager.py` → rewritten as `scripts/render_one_pager.py`; `scripts/audit_generated_skill.py` + `scripts/self_test.py` → merged & rewritten as `scripts/check_and_pack.py`.
  - `evals/evals.json` → replaced by `evals/trial-cases.md` (2 generic cases).
  - 7 files in `references/` → consolidated into `references/type-cards.md`, `references/pending-lessons.md`, `references/templates-and-checks.md`.
- **Deleted (preserved only inside the v1.3 backup zip)**:
  - `blueprints/` (all 4 subdirs), `scripts/init_blueprint.py`, `scripts/validate_blueprint.py`, `skill-index.md`, `kb-sources.example.json`, `agents/openai.yaml` (and `agents/`), `README.md`, and obsolete reference docs (`architecture-tiers`, `distribution-guide`, etc.).

## 4. Risks and cost
- **No-Python fallback gaps**: Manual HTML assembly or zip checks are more error-prone than scripts. *Mitigation*: explicit line-by-line manual checklist and mandatory honest reporting of verified vs previewed items.
- **Parser brittleness**: Freeform `SKILL.md` headings could break `render_one_pager.py`. *Mitigation*: rely only on standard frontmatter + canonical headings from `templates-and-checks.md`, with safe fallback text and hard fail on missing/mismatched version.
- **Bloat relapse**: Ad-hoc edits could slowly re-inflate the factory. *Mitigation*: `check_and_pack.py --self` enforces file line caps, total budget, and ≤ 5 bullets per type card; 5-skill cleanup reminder.
- **Accidental data loss during in-place replacement**: *Mitigation*: mandatory full v1.3 backup zip first and moving `amz-offsite-demand-research/` out before deleting old files.
- **Cost**: Low — ~11 small files (~1,100 lines total, ~400 lines stdlib Python), verifiable in one self-check + 2 generic dry-run passes (~0.5–1 day end-to-end).

## 5. Explicitly not doing
- Not adapting to YFN cloud or modifying `yfn-skill-creator` / `yfn-skill-authoring-delivery`.
- Not rebuilding or using the two old Amazon skills (`amz-asin-analysis`, `amz-offsite-demand-research`) as tests.
- Not retaining blueprints, `skill-index.md`, Tier 1/2/3 chassis, single/multi split, `kb-sources`, `agents/openai.yaml`, duplicate `README.md`, multiple version numbers, or forced A/B choices every turn.
- Not introducing third-party Python packages, external/CDN links, host-specific tool names, secrets/`.env`, or hard-coded absolute paths inside the factory.
- Not auto-generating web-page report templates for every skill (on-demand only) or auto-applying factory self-improvements without the 2-case trial and user approval.

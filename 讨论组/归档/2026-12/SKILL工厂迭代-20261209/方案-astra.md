## 1. Requirement understanding

Skill Factory v2.0 is one portable skill for creating and revising business, utility, workflow, and knowledge skills.  
A trigger phrase, sample input, and observable result define acceptance. On revision, the failing case joins the existing cases.  
After the user tries and accepts the result, the factory delivers the skill folder, an offline HTML one-pager describing it, and a clean ZIP. A web page for the skill’s **own output** is optional.

## 2. Plan points

Proposed caps apply to the unpacked factory. Total budget is **80 KiB**. Paths below are relative to `skill-factory/`.

| Final v2.0 path | Purpose | Cap |
|---|---|---:|
| `SKILL.md` | Eight-step create/revise flow, current version `2.0.0`, changelog, and signature footer. Frontmatter contains only `name` and `description`. | 9 KiB |
| `使用说明.md` | Copy-and-run guide, manual fallbacks, and default agreed output folder `SKILL创建专属/`. | 6 KiB |
| `SKILL-ONE-PAGER.html` | Factory’s own offline one-pager, generated from its accepted `SKILL.md`. | 10 KiB |
| `references/skill-template.md` | Minimal draft structure for `SKILL.md` and `使用说明.md`, including acceptance cases and footer placement. | 4 KiB |
| `references/types/{business,utility,workflow,knowledge}.md` | Four cards, each with at most five tips specific to that type. Read the relevant card during drafting. | 2 KiB each |
| `references/pending-lessons.md` | Short entries recording the observed failure, affected skills, proposed wording, trial result, and user decision. | 4 KiB |
| `references/final-check.md` | Manual inspection checklist for the folder and unpacked delivery ZIP. | 3 KiB |
| `assets/one-pager.html` | Self-contained template with inline styling, a visible version, and signature footer. | 5 KiB |
| `scripts/render_one_pager.py` | Read the finished `SKILL.md`, escape its text, and fill the template. By hand, fill the same template and open it offline. | 7 KiB |
| `scripts/check_and_pack.py` | Check the folder, build a ZIP, reopen it, and check its contents before delivery. By hand, inspect, compress, extract, and repeat the checklist. | 10 KiB |

The interview asks one plain question per turn, challenges assumptions using the example, proposes a name, and asks whether the result should be a web page. A yes adds a report template to the generated skill. Draft under `SKILL创建专属/<skill-name>/`, have the user try the example, and patch until accepted. Then render the one-pager and place `<skill-name>.zip` beside the folder. Both scripts use Python’s standard library. If execution is unavailable, state which manual checks were performed and which results were only previewed.

Fix a single-skill issue where it occurs. Propose a factory lesson after it appears in two distinct skills or exposes a clear safety mistake. Show plain-language before/after wording, prefer editing an existing rule, and trial it on one business and one utility example. Keep it only with user approval. Type-specific guidance belongs on its card. Universal guidance belongs in the core. Review pending entries about every five skills and record approved changes in the factory changelog for rollback.

## 3. Change scope

First create and verify a full v1.3 backup ZIP outside the factory. Move `generated-skills/amz-offsite-demand-research/` intact to the agreed output folder as a sibling product, checking for a destination collision first. Preserve `blueprints/` in the backup and remove it from the live factory.

Rewrite `SKILL.md` and `使用说明.md`, then regenerate `SKILL-ONE-PAGER.html`. Consolidate the relevant interview, portability, delivery, template, and rendering material into the files above. Replace the old audit and render scripts. Retire `README.md`, the registry, KB configuration, host adapter, tier architecture, blueprint scripts, old self-test, Amazon evals, and superseded references and assets.

## 4. Risks and cost

Migration carries the greatest risk of product loss. Verify the backup opens and the relocated product matches its archived contents before removing the old tree. Budget one fresh business creation and one utility revision for acceptance trials, plus a manual fallback pass. Inspect both folder and ZIP for empty files, machine-local paths, secrets, `.env` files, and external links. Check that the guide and HTML match the current `SKILL.md` version and all three footers contain `观己 · 无界 · Lee`. Record actual host runs separately from portability checks.

## 5. Explicitly not doing

Leave `yfn-skill-creator` and `yfn-skill-authoring-delivery` untouched. Exclude cloud integration, old Amazon skill rebuilds, blueprint stages, registries, tiers, single/multi variants, private KB lookup, host adapters, forced A/B interviews, and independent artifact version numbers.

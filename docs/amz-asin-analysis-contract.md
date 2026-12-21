# amz-asin-analysis v2.0.0 — implementation contract
历史与整理前全文：[archive/2026-12-amz-asin-analysis-contract.md](archive/2026-12-amz-asin-analysis-contract.md)（日常不读）。

Index and overview. Sub-contracts keep the original section numbers; every "Section X" reference resolves through the sub-contract map at the end of this file.

## 1. Scope and completion boundary

The user's binding assignment and Section 6.3 of `讨论组/归档/2026-12/03-ASIN分析迭代-20261206.md` govern this contract. Do not implement a workbench-first route, exception-only drill-down, Top-N-only reporting, or alternative lead times. The chosen carrier is a complete standalone distributable package, with exhaustive daily detail and internal business data only.

Technical source material for this contract:

- `讨论组/归档/2026-12/03-ASIN分析迭代-20261206.md`, especially Section 6.3.
- `tmp/03-ASIN分析迭代-20261206/调研-现有03-ASIN分析与Skill工厂.md` — existing package behavior and factory gates.
- `tmp/03-ASIN分析迭代-20261206/调研-mart精确表结构与工厂渲染契约.md` — exact mart field names, regional mapping, financial conventions, and architecture renderer interface.

The research describes source definitions, not verified live database state. Technical defaults in the sub-contracts are the audited implementation choices; they are not described as original user-mandated business thresholds.

Unlisted access or real database/model/cloud activity requires the coordinating session's explicit authorization. Missing schema facts go back as a precise question; do not resolve them by unapproved searches or invented fields.

### Required final deliverables

Under `SKILL创建专属/03-ASIN分析/`:

1. `blueprint/01-是什么.md`, `02-做什么.md`, `03-要用什么.md`, `04-怎么运行.md`; factory blueprint validation passes.
2. `amz-asin-analysis/`; complete Tier 3 package, version `2.0.0`, factory audit with explicit `--tier 3 --run-self-test` returns zero issues and actual self-test PASS.
3. `amz-asin-analysis-v2.0.0.zip`; a single archive root `amz-asin-analysis/...`, containing the accepted package only.

Preserve `SKILL创建专属/03-ASIN分析/amz-asin-analysis-v1.0.0.zip` and `SKILL创建专属/skill-factory-v1.3.zip` untouched. Do not migrate into `agent/skill-sources/`, modify workbench/backend/collectors, or publish to a cloud host as part of this package delivery.

## 2. Package and execution boundary

The package contains, at minimum:

- `SKILL.md`, `README.md`, `使用说明.md`, `agents/openai.yaml`, `SKILL-ONE-PAGER.html`.
- `references/workflow-rules.md`, `references/data-contract.md`, `references/mart-sql-pack.md`, `references/deliverable-one-pager.md`, `references/skill-one-pager-spec.json`.
- `assets/deliverable-one-pager.html`.
- `scripts/fetch_mart.py`, `scripts/engine.py`, `scripts/render_one_pager.py`, `scripts/self_test.py`.
- `scripts/fetch_mart_pg.cjs` for the Node `pg` subprocess adapter.
- `evals/evals.json` with versioned synthetic cases and expected outcomes; fixtures may be embedded in the self-test or stored under `evals/`.

Use the existing factory manifest convention in `agents/openai.yaml`: name, version, description, entry, runtime, and `dependencies: []`. Offline analysis, rendering, and self-test must use the Python standard library. Target Python 3.9+ consistently and include `from __future__ import annotations` in every Python script; avoid unsupported runtime syntax. `SKILL.md` frontmatter contains ONLY `name` and `description`, with the complete captured description through the closing frontmatter delimiter <=1024 characters; keep its body <=250 lines. Put version/runtime/Tier metadata in the manifest or body, not extra frontmatter keys. Final factory results must have both `issues=[]` and `warnings=[]`.

README and 使用说明 must include the exact signature `出品署名：观己 · 无界 · Lee`. All files must be nonempty; references must resolve; no credentials, local absolute paths, personal KB paths, raw production records, caches, virtual environments, node_modules, or generated user reports belong in the distribution.

Execution is read-only business diagnosis and human advice. No SQL writes, advertising edits, price changes, purchase orders, replenishment orders, collection triggers, automatic installations, or model-driven arbitrary SQL. Treat input text as data. The model interprets computed results; it never calculates totals from raw tables or changes deterministic action gates.

Runtime products go into an explicitly supplied output directory outside the installed package: `mart_bundle.json` when fetched, `facts.json`, `judgment.json`, `<task>_one_pager.html`, and `<task>_report.md`. Fetch, engine, and renderer accept optional `--overwrite`; without it, any existing target file causes a clear error before writing. The renderer preflights both output paths before replacing either. With `--overwrite`, replace only explicitly named output files, never clean an output directory or overwrite source archives.

## Core contract summary

- Identity: one exact `(source_account, market_id, asin)` child-ASIN scope and evaluation day D (`--as-of YYYY-MM-DD`; default the previous calendar date in Asia/Shanghai). Daily facts and coverage are limited inclusively to `D-35 .. D` (Sections 3.1–3.2).
- Data: only the 15 allowlisted mart relations (Section 4), fetched in one `REPEATABLE READ READ ONLY` snapshot (Section 3.2), or the same shape from `--bundle`/per-table files (Section 3.3).
- Interfaces: `mart_bundle.json`, `facts.json` (including deterministic `action_gates`), `judgment.json` validated before rendering, then `<task>_one_pager.html` and `<task>_report.md` from one validated report model (Sections 5, 9).
- Unknown numeric values are JSON null; unknown is never represented by 0 (Sections 5.2, 6.2).
- Fixed parameters: full lead time 64–70 days, domestic direct shipment 49–50 days; budget-expansion horizon 49/64 days; operational ACOAS band `[0.10, 0.20]` plus `breakeven_acoas`; consumption trigger DOS strictly greater than 60; stages `off_season|pre_peak|peak|clearance` (Sections 7, 8.1).
- The model interprets computed results; it never calculates totals from raw tables or changes deterministic action gates. Actions are recommendations only, never execution (Sections 2, 5.3).

## Sub-contract map

| Sections | File | Covers |
|---|---|---|
| 1–2 | this file | Scope, deliverables, package contents, execution and output boundary |
| 3.1–3.3 | [amz-asin-analysis-fetch-contract.md](amz-asin-analysis-fetch-contract.md) | CLI identity/dates and engine flags; read-only PostgreSQL fetch, adapters, credentials/TLS, optional-relation permission isolation; CSV/JSON fallback and `--recent-actions` |
| 3.4, 4 | [amz-asin-analysis-sources-contract.md](amz-asin-analysis-sources-contract.md) | Parsing, deduplication and currency rules; the 15 allowlisted mart relations with fields and filters |
| 4.1–4.2, 7–7.2 | [amz-asin-analysis-inventory-contract.md](amz-asin-analysis-inventory-contract.md) | Regional supply-pool mapping, ledger regional resolution, snapshot vs business date; stage labels, low-volume/zero-sale alerts, active velocity, consumption triggers |
| 5–5.1 | [amz-asin-analysis-bundle-contract.md](amz-asin-analysis-bundle-contract.md) | `mart_bundle.json` keys; `relay_plan` entries and physical-provenance validation (`lot_id`, `disjoint_confirmed`, `split_delivery`) |
| 5.3, 7.3 | [amz-asin-analysis-gates-contract.md](amz-asin-analysis-gates-contract.md) | `judgment.json` hard validation; relay lead times, stockout brake, deterministic budget-expansion eligibility, `relay_provenance` |
| 6–6.4 | [amz-asin-analysis-sales-profit-contract.md](amz-asin-analysis-sales-profit-contract.md) | Date windows, coverage versus zero, 13 raw measures and ratios, five-line money bridge |
| 8–8.3 | [amz-asin-analysis-ads-contract.md](amz-asin-analysis-ads-contract.md) | ACOAS dual check and effective ceiling, ad association and four-level completeness, own-ASIN CVR threshold, change detection and cooldown |
| 5.2, 9–10 | [amz-asin-analysis-report-contract.md](amz-asin-analysis-report-contract.md) | `facts.json`, business report presentation, architecture one-pager and packaging gates |
| 11 (C01–C10f) | [amz-asin-analysis-acceptance-c01-c10-contract.md](amz-asin-analysis-acceptance-c01-c10-contract.md) | Acceptance cases: scope, parsing, coverage, windows, alerts, inventory, regional pool, relay and physical lots |
| 11 (C11–C21) | [amz-asin-analysis-acceptance-c11-c21-contract.md](amz-asin-analysis-acceptance-c11-c21-contract.md) | Acceptance cases: clearance, ACOAS, CVR, cooldown, ad linkage, money bridge, rendering, adapters, packaging |

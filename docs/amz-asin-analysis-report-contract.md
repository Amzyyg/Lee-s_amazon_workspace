# amz-asin-analysis — facts, business report and packaging (Sections 5.2, 9–10)
上级索引：[amz-asin-analysis-contract.md](amz-asin-analysis-contract.md)（Section 编号对照见索引末尾的子契约表）。

### 5.2 `facts.json`

Required top-level objects: `schema_version`, `meta`, `coverage`, `periods`, `sales_profit`, `inventory`, `advertising`, `action_gates`, `report_tables`.

- `coverage` retains requested dates, projected dates, missing dates, confirmed-zero dates, row-bearing dates, and per-field missingness; `core_judgment_allowed` is deterministic.
- `periods` uses the exact keys in Section 6, each with `start_date`, `end_date`, `requested_days`, `covered_days`, `totals`, `daily_avg`, `ratios`, `state` (`complete|partial|unavailable`). Same-weekday average also records its actual dates/sample count.
- Unknown numeric values are JSON null. Unknown is never represented by 0, NaN, infinity, or a string such as `normal`.
- `sales_profit` includes order decomposition, both reconciled money bridges, listing/promotion context, and directional/actual-profit status separately.
- `inventory` includes `pool`, `snapshot_at`, per-warehouse rows, age buckets, active velocity, consumption triggers, relay quantities/timing, `stockout_brake`, and stage suppression.
- `advertising` includes the full linked-campaign inventory, per-campaign drivers, targets, search terms, cross-campaign groups, budget candidates, placement rows, sample qualification, and cooldown objects.
- `action_gates` includes booleans `core_judgment_allowed`, `budget_expansion_allowed`, `restock_prompts_allowed`, `stockout_brake_active` and object-specific restrictions; unknown inventory must not grant an affirmative safe-expansion verdict.
- `report_tables` is an ordered array of `{key,title,columns,rows}`; column entries `{key,label,unit}` and cells hold computed values or null. The renderer uses this single ordered source for both formats.

## 9. Business report presentation contract

Both Markdown and HTML derive from one validated report model and contain identical conclusions, numeric values, tables, row inventories, missingness, dates, and action restrictions. HTML is a self-contained, no-script, no-network document using the package asset template. Escape source/model text and Markdown table delimiters. A one-pager means one coherent scrolling document, not a single printed sheet achieved by deleting detail or shrinking text.

Update `assets/deliverable-one-pager.html` for v2: top 3–4 lines including today's action, followed by the four exhaustive detail modules with horizontally scrollable tables at narrow widths. Remove the v1 static `{{CAVEATS_HTML}}` caveats/disclaimer block and bottom-only action assumption. `render_one_pager.py` must consume this updated asset directly; no unused template alongside unrelated inline HTML.

### Top: 3–4 plain Chinese lines

1. `状态：<stage and current business state>`.
2. One plain-language core conclusion.
3. `今日操作：<allowed action>` or exactly `今日正常，不用动` when supported.
4. Optional short note only when D data is genuinely incomplete/lagging.

When D is unavailable under Section 6.2 (unprojected with supplied coverage, or no D row in coverage-omitted file mode), say sales have not arrived and today's core judgment waits. Do not fill the top with generic limitations. Peak zero-sales and `库存偏多·促消耗` remain visible; every expansion sentence is subject to `budget_expansion_allowed`, even when `stockout_brake_active` is false.

### Bottom: exhaustive minimum-factor detail

- Full metric table: `D / D-1 / 前7日均 / 前14日均 / 上周同星期`, all 13 raw metrics plus Section 6 ratios. Four-week weekday average is an additional contextual comparison, never a replacement for D-7.
- Sales/profit: orders versus units/order, ad/non-ad orders, stockout, listed/realized price and discount/promotion context; both five-line money bridges with amounts, currencies, dates and residual.
- Inventory: every relevant FBA/domestic warehouse row, available/inbound/FC transfer, domestic `available_quantity`/`po_quantity`/`purchase_quantity`, age buckets, >60-day and aged-stock triggers, regional demand, active-selling velocity, season-end consumption, 64–70/49–50-day relay and actual transit-reference sample.
- Advertising: all linked campaigns, their impression/CTR/CPC/CVR drivers, complete spend-ranked targets/search terms, cross-campaign same-term performance, qualified budget candidates, and all placement/adjustment details.

No summary-only Markdown, “details in HTML,” or “details in JSON” substitution. A zero-row module retains its heading and a concise business explanation rather than a fake numeric row.

### Forbidden rendered content

Rendered business Markdown/HTML must contain no `支撑证据`, `证据编号`, `evidence_id`, `事实/假设分类`, `完成度回执`, equivalent methodology/receipt sections, or static system disclaimers such as `无 Sessions...`. Do not render internal reason codes, audit labels, or source IDs as evidence badges. Business identifiers (campaign IDs, ASIN, dates) remain available for action targeting.

Internal machine keys and technical references may retain validation metadata. Report gaps are expressed locally and concretely, e.g. a missing transit arrival date next to that relay row, rather than a repeated disclaimer block. Missing numeric cells use `N/A (缺失)` consistently with the factory business template.

## 10. Factory architecture one-pager and packaging gates

`SKILL-ONE-PAGER.html` describes the package architecture; it is not the generated ASIN business report. Generate it with the original factory `render_skill_one_pager.py --spec <JSON-path> --out <path>` interface, not invented flags such as `--skill-dir`.

The packaged architecture spec must use the actual factory schema:

- Strings: `name`, `title`, `version`, `series`, `tier`, `tagline`.
- String arrays: `triggers`, `not_for`, `deliverables`, `quality_gates`, `examples` (2–3 actionable prompts).
- `workflow`: array of `{step: string|integer, actor: string, title: string, desc: string}`.
- `inputs`: `{required: string[], optional: string[], tools_and_fallback: string}`.

Use version `2.0.0`, name `amz-asin-analysis`, Tier 3 dual-track pipeline, and actual optional-adapter/fallback wording. Factory actor styling recognizes Script/脚本 and Human/人/确认. Preserve all six factory visual blocks; do not substitute the business-report template. User-facing package documentation should be Chinese, with bilingual triggers and explicit NOT for boundaries; this coordination contract/task cards are English.

The implementer may read the preserved archives in memory or stage read-only copies under `tmp/03-ASIN分析迭代-20261206/build-verify/`; never change the archives or factory validators. Run blueprint validation with that scratch directory as cwd and an explicitly resolved `--index` path. Inspect the staged factory index first. For this same-ID v1-to-v2 upgrade, create `build-verify/upgrade-skill-index.md` as a derived index excluding only the existing `amz-asin-analysis` row(s), preserving all other index content and documenting that exact exclusion in `build-verify/blueprint-index-note.md`; pass this explicit index to validation. A naturally empty resulting index is valid only when the original had no other entries. Never use a nonexistent/dummy index or erase unrelated rows to bypass a collision. If the source index is absent, record its absence and create an explicit header-only index reflecting that fact. This is an upgrade identity check, not factory modification.

Required final gates:

1. `validate_blueprint.py --blueprint <blueprint-dir> --index <build-verify/upgrade-skill-index.md>` from the specified scratch cwd: PASS with no issues/warnings; verify all four sections are substantive and review the recorded same-ID index handling.
2. `audit_generated_skill.py --skill-dir <package-dir> --tier 3 --run-self-test`: PASS, `issues=[]`, `warnings=[]`, actual self-test PASS (not absent/skipped).
3. Independent inventory of candidate and archive: scan ALL files regardless of extension, explicitly including `scripts/fetch_mart_pg.cjs` (omitted by the factory text regex scan); require zero zero-byte files, zero local/KB path leaks, and no secrets/production records. Do not rely solely on the factory's limited privacy regexes.
4. Check signatures, version consistency, `dependencies: []`, relative links, required files, architecture-spec/rendering alignment, and actual report parity.
5. Inspect the actual HTML result and exercise the offline CLI path after implementation under the coordinating session's tool authorization. Audit tests alone do not prove visual readability or a live database connection.
6. Create the v2 archive with exactly one `amz-asin-analysis/` root and re-open its entry list; all accepted source members must be present, with no staging material or user output. Do not claim ZIP delivery while this remains missing.

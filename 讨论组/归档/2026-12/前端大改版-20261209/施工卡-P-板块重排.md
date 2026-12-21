# Work card P-batch: restructure one module to the approved design

Mode: work, level high (60 min). Root `frontend/`. Your batch scope is given in the message that sent you this card (`SCOPE`).

Design reference: `讨论组/前端大改版-20261209/carbon-C.html` (screen 2 = dense ad table: sticky header, 29px rows, sortable header indicator, selected vs hover row, pager, sparkline column) + review fixes `neon-审-carbon-C.md`. The user wants every page RESTRUCTURED to this design, not just recoloured. Reference implementation already done and approved for structure: `src/views/overview/**` (telemetry KPI cards, 8:4 split, heat cells with ▲ ▾ ⚠, LED progress) and the shared components `src/components/layout/PageFrame.vue` (compact command row, optional 8:4 split slots), `QueryBar.vue`, `src/components/metrics/KpiBand.vue`, `KpiTile.vue`, `src/components/state/DataState.vue` (skeleton). Reuse them; do NOT edit any file outside SCOPE (shared components, styles, tokens, i18n are read-only for you — if one needs a change, list it under "Suggested, not done").

For every view in SCOPE:
1. Page header + filters → the PageFrame compact command row; filters stay usable while loading.
2. Summary numbers → KpiBand/KpiTile telemetry cards.
3. Tables → the dense terminal table language (sticky header, numeric right-aligned mono, sign/arrow for good/bad besides colour, selected ≠ hover, pager); `el-table` stays `el-table` (restyle only, via scoped CSS on the page).
4. Where a page has a list + detail or a main table + side summary, use the PageFrame 8:4 split.
5. ECharts options in SCOPE: dim palette (dark axis/grid/tooltip), same as `src/views/overview/operations/opsChart.ts`.
6. Replace hard-coded light colours (`#fff`, light greys, old indigo) in SCOPE with `var(--yfn-*)` tokens from `src/styles/tokens.css`.

Rules: keep every prop / emit / route / data-testid / i18n key / API call / computed business value / threshold. Don't invent business thresholds; a colour/sign can only follow an existing rule in code. Never show previous results while loading (skeleton in data area). No new dependency. Do not touch `src/views/agent/**`.

## Check and stop
- `cd frontend && npm run typecheck`, then `node tests/run.mjs --only <name>` for every test file in `frontend/tests/` whose name matches the modules in SCOPE (list them), plus `--only fresh-result-state`.
- Visual-only assertions (old class names, colour literals, layout order) may be updated; behaviour/data/a11y assertions must stay. List each changed assertion.
- Report per subagent-rules work format, and list the views you restructured vs only restyled.

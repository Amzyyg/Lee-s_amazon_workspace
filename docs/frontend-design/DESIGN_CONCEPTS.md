# YFN Workbench - Design Concepts

Author: Claude Opus (sole frontend design authority). Inputs: FEATURE_EVIDENCE.md, PRD_LITE.md, CONTENT_SCHEMA.md, FEATURE_CHECKLIST.md.
Status: concept C1 SELECTED. The binding specification is DESIGN_APPROVAL.md.

## 0. Design drivers taken from the requirements

These drivers come from the requirement text. Each concept is scored against them.

| # | Driver | Source |
|---|---|---|
| D1 | Dense, sortable, paginated metric tables (12+ metric columns) with full-scope totals kept apart from rows | AC-ADV-04/05/06, AC-SAL-04, AC-XC-10 |
| D2 | Draft filters kept apart from the applied query; validation, presets, reset; applied scope visible | AC-ADV-03, AC-SAL-02/05 |
| D3 | Comparison: absolute and relative change, missing baseline shown differently from zero baseline | AC-ADV-16/17 |
| D4 | Seven record states (loading, empty, unavailable, partial, error, stale, invalid) and six value states (present, null, empty string, unknown, redacted, zero), all visibly different | AC-XC-03, AC-DAT-08, CONTENT_SCHEMA 0.1 |
| D5 | Durable campaign detail address that works in a new window without leaking filters | AC-ADV-20 |
| D6 | Six targeting groups that load, retry and paginate independently, plus a flat analysis | AC-ADV-12/13/14 |
| D7 | Selection across groups and pages, copy, warnings, and what-if simulation clearly separated from measured data; keyboard accessible | AC-ADV-36..49 |
| D8 | Full-value inspection and copy for long JSON and identifiers | AC-DAT-07/11 |
| D9 | Fixed collection status with server-owned controls; disabled controls state their reason, and no control does nothing | AC-COL-*, AC-XC-12 |
| D10 | Provenance (source, as-of, grain, currency, completeness, warnings) on every response | AC-XC-08/09 |
| D11 | Works on wide analyst monitors and degrades to tablet and phone for lookups | OQ-10 |

---

## Concept C1 - "Ledger Workbench" (SELECTED)

A desktop-first analyst tool. Every module uses the same frame, so a user who learns one module can use them all.

- Shell: a left navigation rail that can collapse to icons. A thin top bar shows the product name, breadcrumb and a global collection-status pill.
- Every module page uses one Analysis Frame with a fixed block order:
  1. page header with module title and actions;
  2. a sticky Query Bar that holds the draft filters, with an "unapplied changes" marker, Apply, Discard and Reset;
  3. the Applied Scope line, built from the server's queryEcho, plus a Provenance Bar;
  4. a Summary band of KPI tiles with comparison deltas;
  5. a Trend panel that can collapse;
  6. the Result region, which is a table.
- Details that need context open in a docked right Inspector drawer: cell value, usage evidence, listing detail, shop detail. Details that need their own address (campaign detail) open as full pages with durable URLs.
- Keyword and search-term analysis is a three-region workspace. On the left, a Group Navigator. In the centre, a selectable Term Table. On the right, a Selection Tray that stays in place while the user moves between groups and pages. Simulations open in a violet "What-if" drawer with a hatched border, so they can never be mistaken for measured data.
- Targeting classification is a second view of the same Result region (segmented control: "All campaigns" or "By targeting category"). The category view stacks six independent group panels. Each panel shows its summary header first and loads campaigns only when the user asks.
- Visual tone: neutral slate surfaces, one teal brand accent, tabular numerals, monospace identifiers, compact 34px rows. Colour is never the only signal; every state also has a text label.

Strengths: best density for D1; the fixed block order makes D2, D3 and D10 the same everywhere; the drawer and page split meets D5 and D8; the persistent tray meets D7; the frame reduces implementation drift.
Weaknesses: a phone needs real adaptation (handled by the responsive rules); the rail costs horizontal space (it collapses).

---

## Concept C2 - "Story Dashboard"

A dashboard-first, card-based product that a manager reads from top to bottom.

- Shell: top horizontal module tabs, with no side navigation.
- Each module opens on a dashboard of large KPI cards and large charts. Tables are secondary and reached through "View all" links to separate list pages.
- Filters sit in a slide-over panel opened from a "Filter" button. The panel applies immediately on close.
- Details (campaign, listing, cell value) open as centred modal dialogs.
- Classification groups are a carousel of category cards. Each card links to a filtered list page.
- Simulations open in a modal wizard: choose items, review, see the result.
- Visual tone: generous white space, 48px rows, large type, strong colour coding per module.

Strengths: easy to scan for managers; looks attractive; single-column layout suits mobile.
Weaknesses (decisive):
- D1 fails: tables are pushed to secondary pages, and 48px rows with large cards fit about a third as many rows per screen.
- D2 fails: applying on close blurs the line between draft and applied filters.
- D5 fails: modal details have no durable address and cannot open in a new window.
- D7 fails: a modal wizard breaks selection that must persist across groups and pages.
- D6 is weakened: carousel cards hide the independent load and retry state of the groups.

---

## Concept C3 - "Drill Columns"

A keyboard-first drill-down tool built on stacked Miller columns.

- Shell: a minimal header with a command palette (Ctrl+K) for navigation. One global scope header (date range and shop/site) is shared by every module.
- Advertising is a chain of columns: campaigns, then ad groups, then targets/keywords, then search terms. Each new column slides in from the right, and the earlier columns shrink to narrow strips.
- Detail is a column, not a page. Simulations are the last column in the chain.
- Data explorer works the same way: catalog, then dataset, then field, then value.
- Visual tone: dark, terminal-like, monospace-heavy.

Strengths: very fast drill-down for experts; the hierarchy and stable-ID narrowing are obvious (AC-ADV-29); good keyboard story.
Weaknesses (decisive):
- D1 fails: a narrow column cannot show 12+ metric columns with comparison deltas.
- D5 fails: a column chain is hard to address and to open in a new window, and a single global scope would carry unrelated filters into a new window (AC-ADV-20 forbids this).
- D11 fails: Miller columns do not work on a phone.
- The command palette hides navigation from users who do not know it. A dark, terminal look lowers readability for long analysis sessions.

---

## Comparison matrix

Scores: 2 = strong, 1 = partial, 0 = fails.

| Driver | C1 Ledger Workbench | C2 Story Dashboard | C3 Drill Columns |
|---|---|---|---|
| D1 dense tables | 2 | 0 | 0 |
| D2 draft vs applied | 2 | 0 | 1 |
| D3 comparison | 2 | 1 | 1 |
| D4 states | 2 | 1 | 1 |
| D5 durable detail / new window | 2 | 0 | 0 |
| D6 independent groups | 2 | 1 | 1 |
| D7 selection + what-if | 2 | 0 | 1 |
| D8 full-value inspection | 2 | 1 | 2 |
| D9 collection controls | 2 | 1 | 1 |
| D10 provenance | 2 | 1 | 1 |
| D11 responsive | 1 | 2 | 0 |
| Total | 21 | 8 | 9 |

## Selection: C1 "Ledger Workbench"

Reasons:
1. The work is mostly tables: comparing and totalling many metrics across campaigns, terms and ASINs. C1 is the only concept that keeps tables first-class and dense, with totals and comparison metadata outside the rows.
2. One fixed Analysis Frame block order (Query Bar, Applied Scope, Provenance, Summary, Trend, Result) makes draft vs applied, comparison and provenance behave the same in every module. It also leaves implementers no room to invent layouts.
3. C1 splits details into two kinds. Context details (value, evidence, listing, shop) open in a drawer. Durable details (campaign) open as a page. This meets AC-ADV-20 without leaking filters. Each module owns its applied query in its own URL; there is no shared global scope.
4. The persistent Selection Tray and the visually separate What-if drawer are the safest presentation of read-only simulations (AC-ADV-46/47).
5. C1's weak point, responsiveness, can be fixed with clear rules (DESIGN_APPROVAL.md section 7). The weak points of C2 and C3 break hard requirements.

Ideas borrowed from the other concepts:
- From C2: the KPI tile band with comparison deltas at the top of each analysis page, and a single-column stacked layout on phones.
- From C3: explicit stable-ID narrowing chips in campaign detail (ad group / target by ID) and keyboard shortcuts for applying a query and moving through the selection.

Rejected outright: modal-only details (they break durable URLs), filters that apply on close (they break draft vs applied), one global scope shared by all modules (it leaks filters), and a carousel for classification groups (it hides each group's state).

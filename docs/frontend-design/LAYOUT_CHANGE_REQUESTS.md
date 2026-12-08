# YFN Workbench - Layout Change Requests

Filed by the implementation run (Sonnet) under DESIGN_APPROVAL.md section 12.
Opus records APPROVED, REJECTED or REVISED in DESIGN_REVIEW.md. Until then each affected part stays exactly as approved; the
data needed for the change is already available in the code (named below), but nothing was drawn or restructured.
No tokens, breakpoints, navigation, block order, columns or components were changed by this run. The only template-level edits
were data bindings that fill existing props (for example `:stale`, `:reason`, `:provisional`) on components that already
existed in the approved place.

## LCR-1: Visible state when a full-scope totals object is absent
- Affected component/path: `src/components/table/TotalsStrip.vue` (used by CampaignsView, CategoryGroupPanel results, DetailSubsetPanel, TermAnalysisView, SalesView).
- Requirement driving it (AC/F ID): AC-XC-03, AC-XC-10, AC-ADV-04, AC-SAL-04; F-XC-12.
- Problem with the current structure: the strip is drawn with `v-if="totals && totals.length > 0"`. When the server returns `totals: null` (not provided) or `[]` (nothing to total), no strip and no text appears. The user cannot tell "totals are not provided for this query" from "this screen has no totals strip". The design says the strip is the only place for full-scope totals, so a silent absence reads as a missing feature or as zero.
- Proposed change: when `totals` is null render a one-line "Full-scope totals are not provided for this query" state in the strip's place; when `totals` is an empty array render "No totals (no rows in scope)". Uses the existing strip position, no new region. New strings would be `totals.notProvided` and `totals.empty` in the existing `totals.*` namespace.
- Status: APPROVED and implemented by Opus (see DESIGN_REVIEW.md 3.1)

## LCR-2: Notice in the dataset header when dataset metadata could not be loaded
- Affected component/path: `src/views/data/DataExplorerView.vue` (dataset header block, `.dx__meta` / protected banner area).
- Requirement driving it (AC/F ID): AC-DAT-06, AC-DAT-04, AC-XC-03; F-DAT-06.
- Problem with the current structure: the header shows the protected badge and the protected banner only when the dataset's metadata is known. The view now reads the open dataset's metadata by id (`GET /data/datasets/{id}`, `datasetMeta` request) so a catalog search cannot hide protection. If that request fails or is unavailable, the header shows only the dataset id and nothing says that the protection status, ordering rule and freshness are UNKNOWN. A protected dataset would then look the same as an unprotected one.
- Proposed change: when the metadata request is in error or unavailable (or returned no item), show a warning banner in the same position as the protected banner: "Dataset details could not be loaded, so its protection status is unknown" with a Retry action that re-runs the metadata request. New strings under `data.*`.
- Status: APPROVED and implemented by Opus (see DESIGN_REVIEW.md 3.2)

## LCR-3: Notice when the previous-period line cannot be aligned and is not drawn
- Affected component/path: `src/components/metrics/TrendPanel.vue` (footer line under the chart, `.trend__foot`).
- Requirement driving it (AC/F ID): AC-ADV-17, AC-ADV-19; F-ADV-19.
- Problem with the current structure: the previous period is aligned to the current axis by calendar offset (`utils/trend.ts`). If the response carries `previousPoints` but the comparison periods are unknown and the point counts differ, there is no honest alignment, so the dashed previous line is not drawn. The footer has no text for this, so the user sees a chart without a comparison line and cannot tell "no baseline" from "baseline exists but could not be aligned".
- Proposed change: add one text segment to the existing footer: "Previous period not drawn: its dates could not be matched to the current period" shown only in that case. No new region. New string `trend.previousNotAligned`.
- Status: APPROVED and implemented by Opus (see DESIGN_REVIEW.md 3.3)

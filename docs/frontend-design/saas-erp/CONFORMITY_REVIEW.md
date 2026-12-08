# Final conformity review (source only, read-only, single pass)

Scope: sanitized snapshot only. I read the shell, the shared components, the router, tokens and base CSS, all 25 PageFrame entry points (located with a grep for `<PageFrame`), and these representative deeper surfaces: Overview, Campaigns, CampaignDetail, DailyReview, Operations/OpProjectTabs, and the paid/collection buttons. I did not view any screenshots, run a browser, or exercise any live create/update/delete actions.

## Verdict: CONFORMANT. No must-fix deviations.
- **Shell:** one sidebar tree at 224/56 (`tokens.css:205-206`) and a 48px topbar (`tokens.css:201`). The collapsed state is the same NavRail with the labels hidden from sight but kept for screen readers (`NavRailItem.vue:21`). There is no second dock. Below md the sidebar becomes a 264px drawer (`AppShell.vue:47-57`). The breadcrumb is built from real route identity (Group › Page › detail title, plus project/site from already-loaded data) with no fetch (`TopBar.vue:18-33,53-70`).
- **Navigation:** 7 domain groups that map every business route; deep modes stay as page tabs (`navigation.ts:28-89`). Routes and redirects are intact, including `/`, `/advertising/terms`, and `/inventory/fba/domestic` with its query preserved (`router/index.ts:15,89,113-114`). The daily-review and promotion routes are ordered before the optional-param operations route (`router/index.ts:38-52`).
- **PageFrame:** the props/slots API is kept, with an additive `layout` prop and `master`/`aside`/`footer` slots (`PageFrame.vue:4-9,31,37,39`). Reflow is CSS-only at 1280px (`:64-76`). There is no transform or containment, and a regression test guards this (`tests/erp-presentation.test.ts:103-114`). All 25 entries use exactly one `PageFrame` with `layout` and `dense`, and that is test-enforced (`:27-40`).
- **Tokens and density:** blue-gray palette, single acting blue, 12/13/14/16/18 type scale, 4/8/12 spacing, 6/4/3 radii, no shadows on panels, 150ms motion zeroed under reduced motion (`tokens.css:2-269,290-297`).
  - Tables: 4px cell padding with a 20px line height, a 12px/500 #64748B header, #F8FAFC zebra rows, and mono right-aligned numbers (`base.css:192-232`).
  - Underline tabs are 32px (`base.css:393-412`).
  - The prohibited-style scan found no decorative gradients, serif fonts, hover movement, radius above 6px, or padding/gap of 24px or more.
- **Action separation:** paid and collection triggers consistently use the amber-outline (`warning plain`) style. Examples: `JevJudgementBar.vue:141`, `TranslationTools.vue:8`, `CollectionTaskRow.vue:75`, `Top100Panel.vue:698`, `KeywordMonitoringPanel.vue:278`, `CompetitorMonitoringPanel.vue:280`. Read refreshes are secondary buttons and saves are primary.
- **Page arrangement** reflects the real capabilities:
  - Operations uses a master project/site list with module tabs (`OperationsView.vue:444-450`).
  - Daily review uses an internal queue-rail plus workspace layout (`DailyReviewView.vue:255-284`).
  - Campaign detail has its tabs in the frame, the selection tray, and the simulation dock (`CampaignDetailView.vue:387-503`).
  - Campaigns puts the flat/classified view switch in the tabs row and the trend in the trend slot (`CampaignsView.vue:112-176`).
  - Overview has a trend plus a metric rail (`OverviewView.vue:225-231`).
  - Per the spec-correction precedence, the lack of invented panels is correct.

## In-scope defects (low severity, optional; none blocks acceptance)
1. **Possible double 1px rule under `el-tabs` inside the frame tabs row.** `.frame__tabs` draws a bottom border (`PageFrame.vue:51`), and Element Plus's own nav-wrap underline is also kept (`base.css:395`). The pages most likely affected are those that put `<el-tabs>` in `#tabs`, e.g. `CampaignDetailView.vue:388`. Fix: one rule such as `.frame__tabs :deep(.el-tabs__nav-wrap::after){display:none}`. Unverified visually.
2. **Overview leaves an empty tabs row on desktop.** Its `#tabs` slot holds only a Teleport into `#topbar-page-tools` (`OverviewView.vue:156-160`). On md and up, `$slots.tabs` is still truthy, so an empty bordered `.frame__tabs` div renders (`PageFrame.vue:23`). The effect is cosmetic (a stray divider). Separately, the jump links sit in the global topbar (`TopBar.vue:71,93-96`). That is page-local navigation in global chrome, acceptable but slightly off the SAP hierarchy.
3. **Collapsed sidebar shows extra group-header icon buttons.** Clicking one hides that group's items (`NavRail.vue:75-88,172-174`), and some group icons duplicate item icons (`navigation.ts:46-47`). It is functional and accessible but slightly noisy. Optional.
4. **Leftover uppercase micro-headings.** `reviews.css:894,989`, `sales.css:311`, `diagnostics.css:608,697` still set uppercase. They have no effect on Chinese labels but violate the "uppercase only for Latin" intent if Latin text ever appears. Optional cleanup.
5. **Stale comment.** `AppShell.vue:2-5` says "~200px" and mentions the former dock (the file is unchanged from the baseline). The unused dock/section tokens remain at `tokens.css:18-26,202-203`. Harmless; documentation hygiene only.

## Explicitly unverified (runtime and visual limits)
- No screenshot or visual acceptance was performed. Pixel rhythm, actual row heights with real data, chart rendering, and above-the-fold content at 1440×900 are unconfirmed.
- I did not observe these at runtime:
  - layout at 1024/1280 boundaries, 390px drawer behavior, and topbar crowding at 390px;
  - sticky headers or pinned columns under the new borders;
  - stacking of non-teleported overlays against the sticky `frame__footer`, which currently has no PageFrame user.
- The QueryBar "more filters" disclosure (`QueryBar.vue:30-31`) keeps its inputs mounted. Whether the filters behind it are truly secondary, and so don't conflict with "no hiding common operations", was not judged page by page.
- No create/update/delete actions, imports, collection, paid judgements or translations were run. Confirm dialogs and their wording were not inspected beyond button styling.
- I relied on `preservation.json` for script/API invariance (5 script exceptions, 0 violations) and did not re-diff the 456 unchanged files. The final full test and build rerun after the latest CSS fixes is still pending, per the main agent.

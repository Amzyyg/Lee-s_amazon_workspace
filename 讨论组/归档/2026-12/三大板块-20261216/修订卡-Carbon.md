# Carbon · Revision Card from Neon's Interaction & Copy Review

Edit **ONLY** `讨论组/三大板块-20261216/板块规划方案.html` to fix all 8 severe/medium issues plus the active lens-pill contrast issue found by Neon, then re-verify JS syntax (`vm.Script`) and zero green/teal/mint tokens:

1. **[severe] Flyout hover gap (`L582 / L723 / L3523-3538`)**: `.dock-58` is `58px` wide while `.rail-flyout` is at `left: 62px`, causing `mouseleave` across the 4px gap. Place `.rail-flyout` flush at `left: 58px` (or add a `::before` 8px hit-bridge) AND add a 120ms close-delay cleared on flyout `mouseenter`.
2. **[severe] Version B operator sidebar views (`L2787-2795 / L3026-3095`)**: Clicking the other sidebar destinations in Operator Lens (`销售与出单时段`, `库存执行四表`, `市场监控`, `促销与售后`, `资料·小工具·设置`) currently still renders the daily-review + ads tables. Render distinct, realistic view content for each of those operator sidebar selections (using existing domain sample data) so every clickable nav item truly switches the workspace.
3. **[severe] Version C rail & flyout navigation (`L3220 / L3721-3731`)**: Make Version C's `#c-rail` icons (`运营`, `目标`, `资料`, `设置`) and every `.rf-item` inside C's flyout clickable buttons that switch `#c-canvas` to the matching view/summary (or targeted tab/migration card) rather than dead `<div>`s.
4. **[medium] `SAW-21V-8IN` owner mismatch (`L1786-1802 / L1955-1960`)**: Unify owner of `SAW-21V-8IN` across `ANOMALIES` and `INVENTORY_ITEMS` so Version B's cross-pillar operator filter matches cleanly.
5. **[medium] `assignedMap` consistency (`L2055-2074 / L2870 / L2919-2922`)**: Ensure Version B's owner column and unassigned filter also read the effective owner (or keep `assignedMap` consistent everywhere `renderSlaPill` is used) so `! 未分配` never appears next to `刚指派 苏晴`.
6. **[medium] Version A flyout sub-tab targets & `仅看落后 →` (`L2270 / L2359 / L3567-3584`)**: Make Version A flyout items pass target sub-tabs (`invTab` / `teamTab` / `prodView`), and make `仅看落后 →` also set `state.a.onlyBehind = true`.
7. **[medium] Version C diagnosis bridge banner (`L3246`)**: Derive the source region/shop dynamically (`UK 区域异常` vs `EU 区域异常` vs direct shop) instead of hardcoding `EU 区域异常`.
8. **[medium] Version B `AZ01 · UK` shop data (`L3011-3018`)**: When `AZ01 · UK` is selected, use GBP copy (`£10券`), UK English campaign name (`SP-Exact-cordless-leaf-blower`), and mathematically exact ACOS (`spend / sales`).
9. **[polish] Active lens chip contrast & B stock row cursor (`L1151 / L1445-1449 / L2950`)**: Give `.lens-btn.is-active .pill` crisp white-on-translucent contrast (`background: rgba(255,255,255,0.2); color: #fff; border-color: rgba(255,255,255,0.35)`), and either make Version B `2 · 管库存` `.b-row-item` rows interactive (e.g., highlight/detail) or remove `cursor: pointer`.

Reply in <=8 lines confirming each fix and syntax check pass.

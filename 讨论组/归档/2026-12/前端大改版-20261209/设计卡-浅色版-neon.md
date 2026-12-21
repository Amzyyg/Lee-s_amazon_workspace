# Design card: light (daytime) variant of the approved carbon-C design

Mode: plan (design mockup). Only create `讨论组/前端大改版-20261209/carbon-C-light.html` and append `## 浅色版` (≤25 lines, Chinese) to `讨论组/前端大改版-20261209/neon-方案.md`. No other files.

User feedback: carbon-C dim dark is approved and good for evenings, but tiring in daytime. Add a light variant with the SAME structure (58px icon+2-char dock, tab bar, telemetry KPI cards, heat cells with ▲ ▾ ⚠, dense table, overlays) — only the palette changes.

Requirements
- Start from `carbon-C.html` (copy it, keep its 3 screens: 运营总览 / 广告活动列表 / 弹层状态) and add a theme switch in the top bar with 3 states: 浅色 / 暗色 / 跟随系统 (inline script toggles `data-theme` on `<html>`), so the user can flip between dark and light on the same page.
- Light palette: soft, low-glare, NOT pure white — e.g. warm-grey canvas ~#EEF1F4, panels ~#F8F9FB, text ~#1F2A37, muted ≥ 4.5:1 contrast, borders ~#D5DBE3; keep the same accent family (sage/steel blue/ochre/rose) but darkened enough for ≥4.5:1 text contrast on light; heat-cell tints light enough that numbers stay readable; the dock may stay dark slate or go light — show the one you recommend and say why.
- Every colour must be a CSS variable with the same variable names in both themes (so production can swap only `tokens.css` values under `[data-theme='light']`).
- Fonts identical to carbon-C (`--font-sans`, `--font-mono`, sizes).
- Category names show without the code prefix (e.g. `L-21-GF鼓风机` → `鼓风机`, `4-工具品类` → `工具品类`), full name in `title`.
- In the .md: palette table (dark vs light hex for each variable), contrast check of text/muted/accent on panel, the dock choice, and the default-theme rule you recommend.
Time limit 20 minutes.

# Carbon · Three Workbench Navigation & Board Re-planning Prototypes (观己 · 无界)

Mode: `plan`, limit 20 minutes (aim 6–10 min). Write **ONLY** `讨论组/三大板块-20261216/板块规划方案.html`. Make **NO** edits to `frontend/`, `backend/`, or any other file. No Git, browser, servers, network, external CDNs/fonts, DB, `private/`, or subagents.

## Files to read (read-only)
1. `tools/agent/subagent-rules.md` (sections `all` + `plan`)
2. `讨论组/三大板块-20261216/房间记录.md` (4 rounds of manager brainstorm findings)
3. `frontend/src/config/navigation.ts` & `frontend/src/router/index.ts` (exact current 6 groups, 24+ routes, and labels)
4. `讨论组/蓝色工作台-20261212/蓝色工作台.html` lines 1–160 (exact Blue Workbench light/dark tokens and `观己 · 无界` visual language)

## Visual & Domain Hard Rules
- **Strict Blue Workbench palette — ZERO green/teal/mint anywhere** (not even for positive deltas, "resolved" tags, or charts!). Use crisp `#2059CF` focal blue (dark: `#3b7af5`), deep navy ink `#0f1d33`, cool blue-grey canvas `#edf2f8` (dark: `#0d1522` / `#131e30`), steel blue `#375785`, amber `#b45309` for warnings/in-transit, red `#c53030` for losses/alerts. Positive trends use blue `↑ +12.4%`, negative use red `↓ -18.2%`, never color alone.
- **Sample data domain**: Cordless lithium-ion power tools (`无刷锂电暴风机 65m/s`, `21V 锂电修枝剪 30mm`, `40V 无线吹叶机双电版`, `20V 锂电高压清洗枪`, `18V 无刷角磨机`), realistic 3.1%–4.8% CVR, multi-store + EU/UK sites (`AZ01 · DE`, `AZ01 · UK`, `AZ12 · FR` vs regional `EU 共享区` / `UK 区` — never confuse shop with site!). Use CNY `¥` / `万` for company/target totals and `€` / `£` for site prices/ads. Separate missing/unassigned (`—` / `未分配`) from `0`. Display a subtle `示例数据 · 板块规划预览` pill in the top bar.
- **Do NOT redesign standalone `经营 Agent` (`/agent/business`) internals** — only show its dedicated launcher button in the shell.
- Inline CSS, inline `<svg>` icons (no external sprite `<use>`), inline vanilla JS. Responsive at `1440×900`, `1280×800`, and `980px` without whole-page horizontal overflow (tables scroll internally). Support `Escape` to close any open flyout/popover/drawer.

## Three Distinct Versions in ONE File (`a`, `b`, `c`)
Design **three genuinely different structural & layout architectures** (not three color skins of the same screen!) so the manager can compare how the entire workbench is organized and navigated:

1. **Version A (`data-design="a"`) — 「方案 A · 六域三支柱版（总览 / 产品 / 库存 / 团队 / 运营 / 后台）」** (Astra + Opus direction)
   - **Shell**: 58px 2-char primary left dock reorganized into 6 balanced groups (`总览`, `产品`, `库存`, `团队`, `运营`, `后台`) + pinned bottom `Agent` launcher button. Clicking/hovering any rail icon previews its exact child menu items (showing where all 24+ existing modules live, with `运营大盘` + `亚马逊监控` unified as `市场监控`, `小工具` under `后台`, `销售人员` under `团队`).
   - **Interactive screens inside Version A** (clickable via rail or top quick-pills):
     - `总览（/ 首页晨检）`: 30-second 3-pillar decision strip (Top 损失问题产品 + 库存三风险 + 落后/无主预警) above compact CNY trend & monthly personal target progress.
     - `产品（异常 → 诊断/复盘合并台）`: Loss-ranked anomaly table with **负责人** (`未分配` flagged) & **响应状态** (`已动手·海运在途` vs `超时未响应`, separating 48h ad response from 30–60d stock recovery) → clicking a row opens an inline/split **单 ASIN 调查工作台** merging `病因诊断档案` + `运营复盘 SOP` + `周/月经营分析去留标签`.
     - `库存（全局对账 + 四表合一）`: Unified top risk strip (`<15天断货倒计时` · `>90/180天积压资金(万)` · `采购→FBA单据差额`) with tabs for `全局分单位对账 / FBA / 国内 / 库龄 / 运输时效`.
     - `团队（业绩目标 + 问题响应 + 负责人分配）`: `仅看落后` filter, CNY target progress alongside open anomaly response SLA + `无主产品待认领` card + tab to `销售人员分配`.

2. **Version B (`data-design="b"`) — 「方案 B · 管理 / 运营双视角切换版（角色分流·零干扰）」**
   - **Shell**: A distinctly different layout! Top command bar features a prominent segmented lens switch **「管理视角（日常三件事）｜ 运营视角（执行全工具）」**, paired with a clean `172px` labeled left navigation panel (collapsible) and top-right `经营 Agent ↗` button:
     - In **管理视角** (default `/` landing): Left nav shows ONLY 4 calm items (`今日三件事` · `1 管产品` · `2 管库存` · `3 管团队`) — all frontline ad-bidding, keyword tools, word-repeater, and MCP settings are completely hidden from the manager's daily view. Main canvas shows a **三支柱同屏联动指挥台** (clicking an operator in `管团队` filters `管产品` anomalies and `管库存` stockout SKUs owned by that person, plus an `未分配产品` filter chip!).
     - Switching live to **运营视角**: Left nav transforms into the complete frontline execution menu (`每日经营复盘` · `广告活动` · `销售与出单时段` · `库存执行四表` · `市场监控` · `促销与售后` · `资料·小工具·设置`), and main canvas renders a realistic high-density **一线运营执行台（每日复盘 + 广告活动联动表）** so the user sees nothing was lost!

3. **Version C (`data-design="c"`) — 「方案 C · 现行骨架渐进精简版（最小改动·打通断链）」**
   - **Shell**: Preserves today's live Blue Workbench 58px dock feel with minimal disruption (`总览` · `库存`[独立提级] · `运营`[从12项瘦身为7项] · `目标`[含人员分配] · `资料`[含产品与叠词小工具] · `设置` + bottom `Agent`). Keeps `异常`, `经营诊断`, and `每日复盘` as separate pages (no page merges).
   - **Interactive focus**:
     - Shows an interactive **「全站菜单归位对照浮层 / 地图」** button or rail flyout with subtle tags (`新增一级` / `由运营仓迁入` / `合并入口`) so the manager can inspect every module's exact before-and-after placement in 10 seconds.
     - Demonstrates today's existing `运营总览` (`期间分析 / 广告概览 / 当前库存`) enhanced only with a slim **顶部今日异常速览条**, AND clicking an `EU 区域异常 ASIN` opens a **「选择具体店铺站点（AZ01·DE / AZ01·FR / AZ12·DE）直达单店诊断 →」** popover — solving the regional-to-single-shop disconnect with zero database migration!

## Packaging Contract (Required for Kettu Multi-Frame Canvas)
- Top tag: `<html lang="zh-CN" data-design="a" data-theme="light">` (`data-design` = `a` | `b` | `c`, `data-theme` = `light` | `dark`, `data-kettu-frame` optional).
- **Startup rule**: Read initial `document.documentElement.getAttribute('data-design')` and `getAttribute('data-theme')` on boot — **NEVER overwrite initial `data-design` or `data-theme` with hardcoded `'a'` / `'light'`**, because Kettu Canvas frames will inject different initial attributes (`a`/`b`/`c` and `light`/`dark`) on `<html>`!
- Put the standalone `方案 A / 方案 B / 方案 C` switcher bar inside `<header id="design-switch">...</header>` at the top, and add CSS `html[data-kettu-frame="1"] #design-switch, #design-switch[hidden] { display: none !important; }` so hiding `#design-switch` in Kettu Canvas leaves zero gap and `.app-viewport` fills `100vh` cleanly. Put the `浅色 / 深色` toggle inside each version's own top bar so it works in every frame.
- Verify JS syntax before replying (e.g. extract inline script or run `node -e` syntax check without modifying other files).
- Reply in English, max 12 lines, using headings: `A / B / C / Verification / Recommendation`.

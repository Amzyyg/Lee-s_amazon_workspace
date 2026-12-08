# Operations Dashboard - Frontend design record

> **Revision 2 (2026-10-27, user layout correction):** provider keys are global and runs/consumption are central. Sections
> 5 (runs/usage row and strip key item), 7.1 (数据源密钥 section), 7.4, 7.5, 11.2 (key checklist item), 11.3 (`credentialsMissing`)
> and 12 N9 are superseded by [SHARED_SERVICES_DESIGN.md](./SHARED_SERVICES_DESIGN.md) §5. Everything else here remains approved.

Status: APPROVED design, authored before implementation. Sole frontend design authority: Claude (claudezhongz/claude-opus-5-5).
Inputs: the planning contract (PRD-lite + content/API/data contract, plan-scout output `410ec706...`), the user constraints in the
task, and the existing frontend shell (read in this pass, files listed in section 1). Nothing below changes the API/data contract;
where the design needs something from the backend it is listed as a data need in section 12.
Scope of this record: information architecture, navigation, hierarchy, layout, tokens, component map, responsive rules, interaction
and state rules, approved skeleton. No runtime page or test exists yet; nothing here is implemented or visually accepted.

User-facing text is Simplified Chinese via the i18n tables (`zh-CN.ts`/`zh-CN.parity.ts`, with en parity keys as the type system
requires). Chinese strings quoted below are the approved copy; identifiers, route names and API paths stay English.

## 1. Facts about the existing frontend that shape the design

- Shell: `AppShell.vue` = TopBar (48 px) + `NavRail.vue` (224 px, collapsed 56 px at `md`, `el-drawer` below `md`) + `<main>`.
  `NavRail` is the only consumer of `config/navigation.ts` (`NavGroup[]` of `{ routeName, labelKey, monogram }`) and highlights by
  `route.name` or `route.meta.navRoute`.
- Breakpoints `config/breakpoints.ts`: xs <640, sm 640, md 1024, lg 1280, xl 1600; `useBreakpoint()` is the only listener.
- `PageFrame.vue` fixed block order: header -> tabs -> query -> scope -> notices -> summary -> trend -> body; `dense` variant exists.
- States: `DataState.vue` (unavailable > invalid > error > loading > idle > empty > content, with refreshing / refresh-failed /
  stale / partial overlays) and `StateNotice.vue` kinds `idle|empty|unavailable|error|invalid|partial|stale|info` (block/banner).
- `api/http.ts` maps 501/503 to `ApiError.kind = 'unavailable'` with the server reason; no mock/fallback path anywhere.
- `useRequest` is abort-previous and stale-response-safe and keeps previous data while reloading.
- Charts: `components/metrics/EChart.vue` is the only ECharts host (line, bar, grid, legend, tooltip, axis pointer, aria).
  Colours are read from CSS tokens with `cssToken()`; `tokens.css` allows no colour literal outside it.
- Tabs precedent: `el-tabs` for page tabs (DataExplorer, CampaignDetail), `el-radio-group` for small segmented switches.
- Run-state precedent `views/collection/RunLifecycle.vue` uses a different vocabulary (pending/queued/running/succeeded/partial/
  failed). The dashboard uses exactly pending/processing/completed/failed and therefore gets its own keys and component; the
  Collection page is not touched.

## 2. Three genuinely different concepts

### Concept A - "Scope stack" (selected)
One route. Three stacked selectors at the top of the page in the user-required order: project tabs, then the project's site tabs,
then the four fixed module tabs. Directly under them a single **scope strip** answers "where am I and what is the state of this
scope": exact project/site, primary provider + interface, key-ring health, latest available source week, open/last run state and
the `立即刷新` action. The Market Traffic body is a vertical flow: metric families line -> multi-keyword chart with a keyword series
list -> exact weekly values table -> runs and consumption panels. Keyword, primary-provider and key configuration live in one
**scope setup drawer** (opened from the strip, or from an inline setup checklist when the scope is not ready).

- For: the selection hierarchy is visible and literal (project > site > module = isolation unit + module), so strict project/site
  isolation is readable at all times; the chart gets full content width; rare configuration writes are separated from frequent reads
  (no accidental write while reading); every state (setup missing, never collected, running, partial, failed) has one fixed place
  (strip + one banner slot); the same linear order works on mobile.
- Against: three tab rows consume ~120 px of height. Mitigated by compact heights (`--od-tab-h`, `--od-site-h`), site tabs as a small
  segmented row, and module tabs sharing their row with nothing else.

### Concept B - "Split workbench"
Project tabs on top; below, a persistent left configuration column (site list, keywords, provider, keys) and a right analysis column
(chart, runs, usage). Modules appear as a vertical list inside the left column.

- For: configuration and data side by side; setup never hidden.
- Against: a third vertical navigation column next to the global rail (which must already list projects) is redundant and squeezes
  the chart to ~55 % width at lg; site selection inside a column weakens the "site tabs" user requirement; at md and below it collapses
  into the same stack as A, so it is two designs to maintain; configuration is always one click from a write.

### Concept C - "Scope cockpit with sub-pages"
Project tabs, then a large scope header card (site segmented control + scope KPIs), module tabs, and inside Market Traffic a second
tab level: 趋势 / 关键词与数据源 / 运行记录 / 用量.

- For: each sub-page has room; low density.
- Against: four nesting levels of tabs; run state and consumption are hidden behind clicks, so an in-flight or failed run can go
  unnoticed while the user reads the trend (contradicts "states visible"); comparing data with its run/missing-week explanation needs
  switching; more URL state.

## 3. Decision

**Concept A, "Scope stack".** It is the only concept where the user-required selector hierarchy, the isolation unit
(project + site) and the state-honesty requirements map onto one fixed, linear layout: the selected scope is always spelled out in
the strip, the run/missing-data truth sits next to the data it explains, and configuration is a deliberate, separate act. It needs no
extra navigation column and no nested module sub-tabs.

## 4. Information architecture and navigation

| Decision | Choice |
|---|---|
| Route | One route, name `operations`, path `/operations/:projectId?/:siteCode?/:moduleKey?`, lazy view `views/operations/OperationsView.vue`, `meta: { titleKey: 'ops.title', sectionKey: 'nav.group.operations' }`. |
| URL state | Path params = selection (project, site, module). Query `w` = weeks window (5/13/26/52, default 5, omitted when 5). Keyword chart selection, usage granularity and drawer state are local view state, never in the URL. Secrets never touch URL, router state or Pinia. |
| Rail entry | New group `nav.group.operations` (`运营`) inserted **second**, directly after the Overview group; one item `nav.operations` (`运营大盘`, monogram `Op`). All other groups and their order unchanged. |
| Projects in the rail | Under the `运营大盘` item (expanded rail and mobile drawer only) the rail renders the same project list as the top tabs, indented, same order, one `RouterLink` each to `{ name: 'operations', params: { projectId } }`. Active when `route.params.projectId` matches; the parent item is highlighted for every `operations` route. Collapsed rail: only the `Op` monogram (no per-project monograms). |
| Single project source | One Pinia store `stores/operationsProjects.ts` owns the project list (from `GET /api/operations/options`). The rail sub-list and the top project tabs both render from it, so they cannot drift. It loads once when the rail first mounts and reloads after every project create/update/delete. Local API read only (no provider/Qinglong effect). |
| Project order | Server order of `options.projects` (data need N1). The client never re-sorts. |
| Site tabs | Only the sites selected for the current project, in fixed vocabulary order UK, DE, FR, IT, ES (labels `英国 UK`, `德国 DE`, `法国 FR`, `意大利 IT`, `西班牙 ES`; code always visible). Unselected sites are not tabs; they are changed in the project dialog. |
| Module tabs | Always exactly four, fixed order: `市场流量`, `Top100`, `竞品监控`, `自有ASIN`. The three not implemented carry a `未开放` tag and remain selectable so their reason can be read (a disabled tab cannot be focused or explained). |
| Defaults / canonicalisation | `/operations` -> first project (if any). Project without site -> last site viewed for that project in this session (memory only), else its first site in vocabulary order. Missing module -> `marketTraffic`. Applied with `router.replace`. |
| Invalid selection | Unknown `projectId` -> invalid notice `项目不存在或已删除`, project tabs still usable. `siteCode` outside the vocabulary or not selected for that project -> invalid notice `站点 {site} 不属于项目「{name}」`; **no silent redirect to another site** (AC-OP-03). Unknown `moduleKey` -> invalid notice. No scope request is sent for an invalid selection. |
| Breadcrumb | Existing TopBar renders `运营 / 运营大盘`; the page subtitle carries the exact scope `项目「{name}」 · {site}`. |
| Default landing `/` | Unchanged (`adv-campaigns`). |

Switching project, site, module or weeks only changes the route and triggers local API reads. Opening the page or any state change
never calls `POST /api/operations/runs` (AC-OP-14). The only dispatch is the explicit, confirmed `立即刷新`.

## 5. Page composition (top to bottom)

```
PageFrame (dense)
  header ...... 运营大盘 · 项目「A」 · DE                                   [项目设置]
  tabs slot ... OpProjectTabs   [A] [B] [C] ...                             [+ 新建项目]
                OpSiteTabs      (UK) (DE) (FR)            (only the project's selected sites)
                OpModuleTabs    市场流量 | Top100 未开放 | 竞品监控 未开放 | 自有ASIN 未开放
  scope ....... OpScopeStrip    范围 A / DE · 主数据源 卖家精灵 (sellersprite:aba_research_trend) · 密钥 2 个有效
                                · 最新可用周 2026-10-05 ~ 2026-10-11 · 运行 已完成 10-20 09:03 (定时)
                                [范围设置] [立即刷新]
  notices ..... one banner slot: open run / last run failed / missing weeks / adapter unconfirmed / refresh unknown / 409 block
  body (module = marketTraffic) MtPanel
    MtMetricFamilies    ABA 周搜索量 · 已接入 (左轴)  |  Google 搜索热度 · 未接入 - reason
    window switch       近5周 | 近13周 | 近26周 | 近52周   (reads stored data only)
    [ MtTrendChart (multi-series, left axis = ABA 周搜索量) | MtSeriesList (keyword toggles) ]
    MtWeekTable         rows = keywords, columns = exact source weeks, exact values, gaps marked
    [ OpRunsPanel (latest run detail + history) | OpUsagePanel (按日 | 按周, native units) ]
  body (module = top100 | competitorMonitoring | ownedAsin) OpModulePlaceholder (unavailable notice only)
Overlays: OpSetupDrawer (关键词 / 主数据源 / 数据源密钥), OpProjectDialog (新建/编辑/删除), OpRefreshDialog (确认刷新)
```

Hierarchy: the page title is the only `fs-lg` heading; panel titles `fs-md` semibold; strip `fs-sm`. The chart is the visual centre
of the module and the table its exact-value companion. No KPI tiles and no aggregate numbers (an aggregate across keywords is
forbidden; a "total" is never shown).

For the three placeholder modules the strip still shows the scope identity, but its provider/keys/week/run items and the refresh
button are hidden (they belong to Market Traffic). The body is one `StateNotice kind="unavailable"` titled `{模块}尚未开放` with the
server `unavailableReason` (fallback `该模块尚未实现，只有占位标签。`). No empty table, no zero, no skeleton of a future layout.

## 6. Market Traffic presentation rules

### 6.1 Metric families (Google as a family, not a lost feature)
`MtMetricFamilies` renders one chip per server `metricFamilies[]` item:
- `abaWeeklySearchVolume`, `available`: solid chip `ABA 周搜索量`, sub-label `左轴 · 每周搜索量`.
- `googleSearchInterest`, `notConnected`: dashed chip `Google 搜索热度` + tag `未接入`, followed inline by the server
  `unavailableReason` and the fixed clarification `Google 搜索热度是相对指数，不是社媒提及量，也不是 ABA 绝对搜索量。`
  It never adds a series, legend item, right axis, zeros or a placeholder line.
- A family in state `blocked` renders like `notConnected` with tag `受阻`.

### 6.2 Chart (MtTrendChart)
- One `line` series per selected keyword; never a summed, averaged or "all keywords" series. Series name = literal keyword text.
- X axis = category axis of the exact source periods `periodFrom|periodTo` (union of all returned points and
  `coverage.missingWeeks`, sorted by `periodFrom`, then `periodTo`). Axis label `MM-DD`; tooltip header shows the full period
  `2026-10-05 ~ 2026-10-11（源数据周）`. Periods are never re-labelled as ISO/local weeks and never derived from cron time.
- Left Y axis only: name `ABA 周搜索量`, integer formatting with thousands separators, `min: 0`, no unit symbol.
- Missing value = `null` -> gap (`connectNulls: false`). `smooth: 0.35` is visual only; `showSymbol: true` (5 px) so an isolated
  week between gaps stays visible and every real weekly value is a hoverable point. A real zero (`state: 'zero'`) is a point at 0.
  ABA rank is never plotted.
- Tooltip per series: `关键词 · 12,345` / `关键词 · 0（真实为零）` / `关键词 · 缺失（上游未提供该周）`; values are the exact API
  decimal strings formatted, never interpolated values.
- At most **8** keywords are plotted at once (palette `--od-series-1..8`); default selection = first 8 active keywords in server
  order. The table always shows all active keywords, so no value is hidden by the cap. Hint at the cap:
  `最多同时对比 8 个关键词，其余关键词见下方周度数值表。`
- Provider separation: series are grouped by `providerId`. If a response holds series of more than one provider (e.g. after a
  primary-provider change), a `数据来源` segmented switch selects one provider; series of different providers are never drawn on one
  axis or joined (no cross-provider stitching). With one provider, no switch; the provider is named in the panel head.
- Heights `--od-chart-h`: 260 / 300 / 340 / 380 px (xs-sm / md / lg / xl). Animation off. `aria-label`:
  `{n} 个关键词的 ABA 周搜索量趋势`.

### 6.3 Keyword series list (MtSeriesList)
Each active keyword is a row: colour swatch (when plotted), literal text with `white-space: pre-wrap` (internal spaces preserved),
latest available value + its period, `覆盖 {covered}/{expected} 周`, and a checkbox `显示于图表`. Toggling is local only (no request).
A missing latest value shows `缺失`, never `0`.

### 6.4 Weekly values table (MtWeekTable)
Rows = all active keywords; columns = the same exact source periods as the axis (newest right); sticky first column with the
literal keyword. Cell: formatted exact value; real zero shows `0`; missing shows `—` muted with `title="缺失：上游未提供该周数据"`,
and a legend line under the table `— 表示缺失，不是 0`. Optional second line `排名 {rank}` (`fs-xs`, muted) when `rank` is present
(ABA report rank, secondary). Column header `MM-DD`, full period on hover. Horizontal scroll inside the panel.

### 6.5 Weeks window
`近5周 | 近13周 | 近26周 | 近52周` (`el-radio-group size="small"`) sets query `w` and re-reads `POST /market-traffic/query` with
`weeks`. Copy beside the switch: `仅读取已保存的数据，不会调用数据源。` Default 5 (= first-collection window).

### 6.6 Coverage and latest availability
- Strip item `最新可用周` from `scope.latestAvailableWeek` (null -> `尚无数据`).
- Non-empty `coverage.missingWeeks`: partial banner `有 {n} 个源数据周缺失` with the week list and
  `上游可能尚未发布该周报告；已保留之前成功采集的数据。` Missing weeks are listed, never zero-filled.
- `completeness: 'unavailable'` -> unavailable notice with `unavailableReason` in place of chart + table.

## 7. Configuration, refresh, runs and consumption

### 7.1 Scope setup drawer (OpSetupDrawer)
Opened by `范围设置` in the strip or by a checklist item (scrolls to that section). Title `范围设置 · 项目「A」 / DE`, permanent note
`仅作用于当前项目和站点，不会复制到其他项目或站点。` Width `--od-drawer-w` (480 px; 100 % below sm). Three sections:

1. **关键词** (`OpKeywordEditor`): textarea `每行一个关键词，按原文保存`, submit `添加`. The response shows `已添加 {n}` and the
   rejected lines with reason (`空白` / `过长` / `重复`). Active keyword list with `移除` (confirm `移除后不再采集，历史数据保留。`).
   Removed keywords: collapsed read-only group `已移除 ({n})`. Identical strings in other scopes are unrelated; there is no
   suggestion or copy-from-other-scope feature.
2. **主数据源** (`OpProviderPicker`): radio of the three providers (`西柚 xydc`, `卖家精灵 sellersprite`, `Sorftime sorftime-legacy`),
   each with interface id, native unit (`积分 (Credits)` / `次请求` / `调用消耗`) and the official counting-rule text. A provider with
   `state: 'schemaUnconfirmed'` (xydc) shows tag `接口契约未确认` and the server reason; it stays selectable (the API accepts it) with
   the warning `选择后无法采集，刷新会在计费调用前被拒绝。` Changing the primary provider asks for confirmation stating that other
   providers are never called and nothing switches automatically.
3. **数据源密钥** (`OpKeyRing`): one group per provider, keys ordered by `priority`; each row = `maskedHint` (mono), priority, state tag
   (`有效` / `已失效` / `已停用`), `lastInvalidAt`, action `停用`. Add form per provider: `<el-input type="password" show-password
   autocomplete="new-password">`, optional priority, `保存密钥`. The secret field is cleared immediately after submit regardless of
   outcome and is never written to Pinia, URL, localStorage, console, logs or live-region announcements; the response shows only the
   masked hint. Note: `仅在凭证被确认无效时，才按优先级切换到同一数据源的下一个密钥；超时或网络错误不会切换。` No reorder UI (no
   reorder endpoint); priority is set when adding.

Write failures: 400/409 show the code label + server detail inline in the section; 503 (configuration connection not provisioned,
blocker B3) shows an unavailable banner at the top of the drawer `配置写入暂不可用` + reason, all submit buttons disabled, read
content still shown.

### 7.2 Project dialog (OpProjectDialog)
Create / edit: name (1-120), site checkboxes in vocabulary order (at least one). Create note: `新项目的每个站点都从空白开始：无关键词、
无数据源、无密钥、无数据。` Edit: deselecting a site is a soft removal; its keywords, keys, trend weeks and usage ledger stay stored but are no longer exposed.
The only refusal is `409 activeRun` while a `pending`/`processing` run of that site exists; the dialog shows the server reason.
Re-selecting the SAME site of the SAME project restores only that scope's own retained content (nothing from another project or
site). Delete: separate danger button, confirmation by typing the project name; it is the same soft removal, delayed only by an
open run (`409 activeRun`). After success the store reloads and the route
moves to the created / remaining project.

### 7.3 Refresh (OpRefreshDialog)
`立即刷新` in the strip, Market Traffic only. The confirm dialog lists exactly: 项目, 站点, 模块 `市场流量`, 数据源 + interface id,
active keyword count, the provider's official counting rule in its native unit, the window statement
`首次采集获取最近 5 个完整源数据周；之后重新获取最近 5 个完整周并保留历史。`, and `只影响当前项目和站点。` Buttons `确认刷新` / `取消`.
- Request body is only `{ projectId, siteCode, moduleKey }`; the button is disabled while the POST is in flight (no double submit).
- Disabled-with-reason (client hint from scope data; the server stays authoritative): no keywords, no primary provider, no active key
  of the primary provider, provider contract unconfirmed, a pending/processing run of this scope. The reason is visible text next to
  the button, not only a tooltip.
- 409: banner with the zh label of `blockCode` + server `unavailableReason`; never retried automatically.
- Client timeout / network error on the POST: banner `刷新请求结果未知，正在重新读取运行记录；请勿重复提交。` followed by one
  `GET /runs` read; the button stays disabled if that read shows an open run. Never presented as failed.
- Success: the returned run (state `pending`) appears in strip and runs panel with `已提交，等待青龙执行`; never "data collected".

### 7.4 Runs (OpRunsPanel / OpRunCard)
- Latest run in an `OpRunCard`: state badge (`待处理` / `处理中` / `已完成` / `失败`), channel (`手动` / `定时（每周一 09:00 北京时间）`),
  interface id, exact `项目 / 站点`, `请求时间` / `开始时间` / `结束时间` (Asia/Shanghai, `+08:00` shown), progress bar only when the
  server gives `progress`, resolved window `源数据周 {from} ~ {to}` only when present (else `尚未解析源数据周`), `errorMessage`
  (server-redacted), translated note codes, missing-week list.
- History below (newest first, `limit=20`, `加载更多` up to the API max), compact rows with the same fields.
- Not filtered by day: an in-flight run started before midnight stays listed and stays in the strip.
- Polling: while the scope has a pending/processing run, re-read `GET /runs` every 15 s, only while the page is visible
  (`document.visibilityState`), stopping on a terminal state or route change. On transition to `completed`/`failed` the scope, the
  market-traffic query and usage are re-read once. Polling reads the local API only.
- A completed run with missing-week notes stays `已完成` and shows the notes (upstream not yet published).

### 7.5 Consumption (OpUsagePanel)
- Switch `按日（近14天）` / `按周（近8周）`; head note `业务日期按北京时间（Asia/Shanghai）切换；历史记录不会删除。`
- Scope = current project + site (`siteCode` always sent); the head names it.
- Table grouped by provider + interface + unit: columns 周期, 数据源/接口, 单位, 计费状态, 数量, 尝试, 已发送, 发送失败, 未发送, 说明.
  Different units are never summed; **no total row and no balance**.
- Charge-state tags `预估`, `已确认`, `未知`, `未计费`. `quantity: null` shows `未知` (never 0); `0` with `notCharged` shows `0`.
- Units: `credits` -> `积分 (Credits)`, `request` -> `次请求`, `callConsumption` -> `调用消耗`; never relabelled into each other.
- Xiyou rows carry `西柚扣费可能在 5-15 分钟后结算，此处为按官方规则的预估。`
- Failed-send and not-sent attempts are visible columns even when no data was produced.
- Range: `from`/`to` computed from the Asia/Shanghai business date (server `businessDate` when provided, N5), recomputed on every
  read, so the daily view rolls over without hiding anything.

## 8. Tokens

Aliases of existing `--yfn-*` tokens, declared in `views/operations/operations.css` (`:root`); no new colour literal.

| Token | Value | Use |
|---|---|---|
| `--od-series-1` ... `--od-series-8` | `var(--yfn-chart-1)` ... `var(--yfn-chart-8)` | Keyword series and swatches (order = selection order) |
| `--od-run-pending` | `var(--yfn-gray-600)` | 待处理 badge |
| `--od-run-processing` | `var(--yfn-info-600)` | 处理中 badge, polling indicator |
| `--od-run-completed` | `var(--yfn-success-600)` | 已完成 badge |
| `--od-run-failed` | `var(--yfn-danger-600)` | 失败 badge |
| `--od-charge-estimated` | `var(--yfn-warning-600)` | 预估 |
| `--od-charge-confirmed` | `var(--yfn-success-600)` | 已确认 |
| `--od-charge-unknown` | `var(--yfn-vs-unknown-fg)` | 未知 |
| `--od-charge-notcharged` | `var(--yfn-text-muted)` | 未计费 |
| `--od-unavailable-border` | `var(--yfn-border-strong)` (dashed) | Placeholder modules, not-connected family chip, `未开放` tag |
| `--od-unavailable-bg` | `var(--yfn-surface-sunken)` | Same |
| `--od-missing-fg` | `var(--yfn-vs-missing-fg)` | `—` cells, `缺失` text |
| `--od-tab-h` | 34 px | Project and module tab height |
| `--od-site-h` | 28 px | Site segmented buttons |
| `--od-strip-gap` | `var(--yfn-space-3)` | Between strip items |
| `--od-panel-pad` | `var(--yfn-space-3)` | Panel padding |
| `--od-chart-h` | 260 / 300 / 340 / 380 px by breakpoint | Trend chart |
| `--od-series-list-w` | 280 px (300 px at xl) | Keyword list beside the chart |
| `--od-col-min` | 520 px | Minimum panel width before runs/usage stack |
| `--od-drawer-w` | 480 px | Setup drawer (100 % below sm) |
| `--od-project-tab-max` | 200 px | Project tab label max width (ellipsis + title) |
| `--od-rail-sub-indent` | 40 px | Rail project item indent (aligns under the item label) |

Typography: existing scale only. Keywords sans with `pre-wrap`; masked hints and interface ids `--yfn-font-mono` `fs-sm`; numbers
`tabular-nums`. Chart text `--yfn-chart-text`, grid `--yfn-chart-grid`, colours via `cssToken`.

## 9. Component map

New files under `frontend/src/views/operations/` unless stated. Existing shared components reused unchanged.

| Component / file | Kind | Responsibility |
|---|---|---|
| `OperationsView.vue` | new view | Route params/query, canonicalisation, selection validation, request wiring (store, scope, query, runs, usage), polling, composition |
| `OpProjectTabs.vue` | new | Scrollable `el-tabs` of projects from the store + `新建项目`; emits select/create |
| `OpSiteTabs.vue` | new | `el-radio-group` (button style) of the project's selected sites in vocabulary order |
| `OpModuleTabs.vue` | new | `el-tabs` of the four fixed modules; `未开放` tag on non-implemented ones |
| `OpScopeStrip.vue` | new | Scope identity, provider/interface, key health, latest week, open/last run, `范围设置`, `立即刷新` + disabled reason |
| `OpScopeNotices.vue` | new | The single banner slot (open run, last failure, missing weeks, adapter unconfirmed, refresh unknown, 409 block) |
| `OpSetupChecklist.vue` | new | Inline readiness list shown instead of the chart when not ready; items open the drawer section |
| `OpSetupDrawer.vue` | new | `el-drawer` hosting the three sections; 503 write-unavailable handling |
| `OpKeywordEditor.vue` | new | Multi-line add, created/rejected result, list, soft remove, removed group |
| `OpProviderPicker.vue` | new | Primary provider radio with contract state, unit and rule |
| `OpKeyRing.vue` | new | Masked keys per provider, write-only add, disable |
| `OpProjectDialog.vue` | new | Create / edit / delete project |
| `OpRefreshDialog.vue` | new | Refresh confirmation with exact scope and cost rule |
| `OpRunCard.vue` | new | One run record (latest run detail) |
| `OpRunsPanel.vue` | new | Latest run card + history + load more |
| `OpUsagePanel.vue` | new | Daily/weekly consumption table |
| `OpModulePlaceholder.vue` | new | Unavailable notice for the three placeholder modules |
| `market/MtPanel.vue` | new | Market Traffic body composition and its states |
| `market/MtMetricFamilies.vue` | new | ABA + Google family chips |
| `market/MtTrendChart.vue` | new | Wraps `EChart` with the option from `operationsChart.ts` |
| `market/MtSeriesList.vue` | new | Keyword rows with chart toggles |
| `market/MtWeekTable.vue` | new | Exact weekly values table |
| `operationsCodec.ts` | new | Route param/query parse + build, vocabulary order, selection validation |
| `operationsChart.ts` | new | Pure builders: period axis, values on periods (null gaps), series options |
| `operationsFormat.ts` | new | Label keys for states, units, charge states, block/note codes, period labels, Asia/Shanghai date helpers |
| `operations.css` | new | `od-` classes and `--od-*` tokens |
| `src/api/operations.ts`, `src/types/operations.ts` | new | Typed requests/responses with runtime parsers (`validate.ts` helpers; `parseMetricValue` for present/zero/missing) |
| `src/stores/operationsProjects.ts` | new | Shared project list for rail + tabs, load/reload, last-site-per-project memory |
| `src/api/endpoints.ts` | wiring | Operations paths |
| `src/router/index.ts` | wiring | `operations` route |
| `src/config/navigation.ts` | wiring | Group `nav.group.operations`, item `operations` (`Op`) with optional `children: 'operationsProjects'` marker |
| `src/components/shell/NavRail.vue` | wiring | Render the project sub-list under an item carrying the marker (expanded rail / drawer only) |
| `src/i18n/*.ts` | wiring | `nav.group.operations`, `nav.operations`, `ops.*` keys in en and zh-CN tables (parity) |
| reused unchanged | | `PageFrame`, `DataState`, `StateNotice`, `EChart`, `cssToken`, `useRequest`, `useBreakpoint`, `useAnnouncer`, `IdText`, `TagBadge`, `ValueText` |

Not touched: Collection page and `RunLifecycle.vue`, `CollectionStatusPill`, MCP Browser module and catalog, every other view,
`tokens.css`.

## 10. Responsive rules (xs <640, sm 640, md 1024, lg 1280, xl 1600)

| Width | Rules |
|---|---|
| xs (<640) | Rail is the existing drawer (project sub-list included). Project tabs scroll horizontally; `新建项目` becomes a `+` button with `aria-label`. Site buttons and module tabs scroll horizontally, never wrap. Strip items stack one per line; `立即刷新` full width below them. Family chips stack. Chart 260 px; series list below the chart. Week table scrolls horizontally with sticky keyword column. Runs and usage stacked; usage table scrolls horizontally. Drawer 100 % width; dialogs full-screen. |
| sm (640-1023) | Same stacking as xs; strip items wrap in two columns; `新建项目` text button returns; drawer 480 px. |
| md (1024-1279) | Rail collapsed by the shell (projects via the `Op` item). Chart 300 px, series list below the chart. Runs and usage stacked. |
| lg (1280-1599) | Chart 340 px with series list (280 px) to its right. Runs and usage two columns when each >= `--od-col-min`, else stacked (auto-fit grid). |
| xl (>=1600) | Chart 380 px, series list 300 px. Runs and usage two columns. Content max width stays the shell's 1920 px. |

Project tab labels truncate at `--od-project-tab-max` with the full name in `title`; rail project items truncate with ellipsis and
`title`. Nothing is hidden for space: overflow scrolls.

## 11. State rules

### 11.1 Page level (precedence top-down; exactly one primary state)

| Condition | Presentation |
|---|---|
| Options read 501/503 | Block unavailable notice `运营大盘数据层尚未就绪` + server reason; no tabs. Rail shows the entry plus muted line `项目列表暂不可读`. |
| Options loading, nothing held | Skeleton: three thin bars (tab rows) + one block (body). |
| Options error, nothing held | `DataState` error with `重试`. |
| Zero projects | Empty notice `还没有项目` / `新建项目后，为每个站点分别配置关键词和数据源。` with `新建项目`. |
| Invalid project / site / module | Invalid notice (section 4); tabs remain. |
| Placeholder module | `OpModulePlaceholder`. |
| Scope read 503 | Unavailable notice with reason in the body; strip shows scope identity only. |
| Scope loading / error | `DataState` skeleton / error with retry inside the body; tabs stay interactive. |

### 11.2 Market Traffic body (after the scope is read)

| Condition | Presentation |
|---|---|
| Not ready (0 keywords, no primary provider, no active key for it, or provider contract unconfirmed) | `OpSetupChecklist` in place of chart/table: `关键词 {n} 个` / `主数据源 未选择｜{name}` / `密钥 {n} 个有效` / `接口契约 已记录｜未确认`, each with `去设置`. A new scope shows all items open with `此范围从空白开始`. Runs/usage panels still render (they may hold history). |
| Ready, never collected (no published week, no run) | Empty notice `尚未采集` / `首次刷新将获取最近 5 个完整源数据周。打开页面不会调用数据源。` with the refresh action. |
| Ready, collected, series returned | Chart + list + table; partial banner for missing weeks. |
| Query `completeness: 'unavailable'` or 503 | Unavailable notice with reason. |
| Run pending/processing | Strip badge + banner `{渠道}运行{状态}，当前显示上次成功的数据。`; data stays visible (last good data). |
| Last run failed | Error banner `最近一次运行失败` + redacted error + notes; earlier data stays visible. |
| Refresh POST unknown outcome | Banner from 7.3. |
| Refresh 409 | Banner with block code label + reason. |
| Query refreshing with data held | `DataState` overlay (dim + progress line). |

Value level: `present` -> number; `zero` -> `0` (real zero); `missing` / absent week -> gap / `—` / `缺失`; `null` quantity -> `未知`;
redacted fields are never reconstructed. Empty, missing, unavailable, unknown, zero and not-connected never share a visual.

### 11.3 Block code and state copy (zh-CN)

`moduleNotImplemented` 模块尚未开放 · `invalidScope` 范围无效 · `noKeywords` 尚未配置关键词 · `noPrimaryProvider` 尚未选择主数据源 ·
`credentialsMissing` 主数据源没有可用密钥 · `adapterUnconfirmed` 数据源接口契约未确认，已在计费调用前拒绝 · `notConfigured` 青龙任务尚未配置 ·
`schedulerUnreachable` 无法连接青龙 · `timezoneUnverified` 青龙时区未验证为北京时间 · `activeRun` 此范围已有进行中的运行 · `other` 刷新被拒绝.
Unknown codes: `刷新被拒绝（{code}）` + server reason. Run states (`ops.runState.*`): `pending` 待处理 · `processing` 处理中 ·
`completed` 已完成 · `failed` 失败.

### 11.4 Interaction and accessibility

- `el-tabs` keyboard behaviour for project and module tabs; site group `el-radio-group` with `aria-label="站点"`; the `未开放` tag is
  part of the module tab's accessible name.
- Every action has a visible text label; the disabled refresh reason is visible text.
- Run state transitions announced once through `useAnnouncer` (e.g. `A / DE 市场流量运行已完成`); secrets are never announced.
- No chart click handlers; hover/focus tooltips only. Focus returns to the invoking button after drawer/dialog close.
- `prefers-reduced-motion` is already honoured by the duration tokens.

## 12. Data needs from the backend (for the backend handoff; fields already in the contract are not repeated)

| Id | Need | Frontend fallback if not provided |
|---|---|---|
| N1 | `options.projects` in a stable server order (recommended `createdAt` ascending). | Keep server order; sort sites by the fixed vocabulary. |
| N2 | `options.providers[]` includes `interfaceId`, native `unit` and a short official counting-rule text, plus `state`/`unavailableReason` (xydc `schemaUnconfirmed`). | i18n copy per providerId from the catalog evidence. |
| N3 | Scope response: `dispatchBlock: { blockCode, unavailableReason } \| null` (server-computed readiness) and `openRun` / `lastRun: runRecord \| null`. | Client derives readiness hints from keywords/keys/provider fields and reads `GET /runs?limit=20`; 409 stays authoritative. |
| N4 | Stable enumerations for `runRecord.notes`, `errorCode`, `usageRow.note`. | Unknown codes shown verbatim beside a generic zh label. |
| N5 | `businessDate` (Asia/Shanghai) in options and/or usage response, plus echo of applied `from`/`to`. | `Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai' })`. |
| N6 | Market-traffic `weeks` semantics: latest N stored source weeks of the scope (per provider), not calendar weeks; `coverage.expectedWeeks` = N. | Copy stays `近 N 周（源数据周）`. |
| N7 | Maximum active keywords per scope <= 50 (one query covers all) or an explicit limit field. | Query the first 50 and show a limit notice. |
| N8 | Every series carries `providerId`; mixed-provider responses only with distinct `providerId`. | Already in the contract; client groups by `providerId`. |
| N9 | Key add without `priority` appends after the highest existing priority of that provider in that scope. | Form requires an explicit priority. |
| N10 | 501/503/409 bodies use `unavailableReason` (or `reason`/`title`); 409 includes `blockCode`; missing config connection (B3) is a 503 with reason. | Generic `暂不可用` + `服务器未说明原因。` |
| N11 | `GET /runs` newest-first, `limit` up to 200, in-flight runs of earlier days included. | Already in the contract. |

The frontend needs no secret, no hint beyond `maskedHint`, no raw payload and no credential-bearing value.

## 13. Approved frontend skeleton (to implement after the backend handoff)

Route (added to `router/index.ts` after `overview`):

```ts
{
  path: '/operations/:projectId?/:siteCode?/:moduleKey?',
  name: 'operations',
  component: () => import('../views/operations/OperationsView.vue'),
  meta: { titleKey: 'ops.title', sectionKey: 'nav.group.operations' },
}
```

Navigation model (additive; existing items unchanged):

```ts
export interface NavItem {
  routeName: string
  labelKey: MessageKey
  monogram: string
  /** Dynamic child list rendered under this item in the expanded rail and the mobile drawer. */
  children?: 'operationsProjects'
}
// inserted second in NAVIGATION:
{ labelKey: 'nav.group.operations',
  items: [{ routeName: 'operations', labelKey: 'nav.operations', monogram: 'Op', children: 'operationsProjects' }] }
```

Shared store:

```ts
// stores/operationsProjects.ts
state:   projects: OperationsProject[]; sites: AllowedSite[]; modules: ModuleState[]; providers: ProviderInfo[];
         metricFamilies: MetricFamily[]; phase: RequestPhase; error: ApiError | null;
         lastSiteByProject: Record<string, SiteCode>          // memory only, never persisted
actions: ensureLoaded(): Promise<void>                        // once per app session
         reload(): Promise<void>                              // after project create/update/delete
         rememberSite(projectId: string, siteCode: SiteCode): void
```

Selection model (`operationsCodec.ts`):

```ts
export const SITE_ORDER = ['UK', 'DE', 'FR', 'IT', 'ES'] as const
export const MODULE_ORDER = ['marketTraffic', 'top100', 'competitorMonitoring', 'ownedAsin'] as const
export const WEEK_WINDOWS = [5, 13, 26, 52] as const
export const MAX_PLOTTED_SERIES = 8
export type Selection =
  | { kind: 'none' }                                                      // no projects
  | { kind: 'redirect'; to: RouteLocationRaw }                            // canonicalisation via router.replace
  | { kind: 'invalid'; reason: 'project' | 'site' | 'module'; value: string }
  | { kind: 'ok'; projectId: string; siteCode: SiteCode; moduleKey: ModuleKey; weeks: number }
export function resolveSelection(params: RouteParams, query: LocationQuery, projects: OperationsProject[],
  lastSite: Record<string, SiteCode>): Selection
```

View composition outline (`OperationsView.vue`):

```
<PageFrame dense :title="t('ops.title')" :subtitle="scopeSubtitle">
  <template #actions><el-button v-if="project" @click="openProjectDialog('edit')">项目设置</el-button></template>
  <template #tabs>
    <OpProjectTabs :projects :active-id @select @create />
    <OpSiteTabs v-if="project" :sites="project.sites" :active="siteCode" @select />
    <OpModuleTabs v-if="project" :modules :active="moduleKey" @select />
  </template>
  <template #scope><OpScopeStrip v-if="selection.kind === 'ok'" :scope :run :provider :module @setup @refresh /></template>
  <template #notices><OpScopeNotices :items="notices" /></template>
  <!-- body: page-level state (11.1) -> OpModulePlaceholder | MtPanel + runs/usage -->
  <MtPanel v-if="isMarketTraffic" :scope :query :weeks @weeks @setup="openSetup" />
  <div v-if="isMarketTraffic" class="od-two-col"><OpRunsPanel :runs @more /><OpUsagePanel :scope @granularity /></div>
</PageFrame>
<OpSetupDrawer v-model:open :scope :providers :section @changed="reloadScope" />
<OpProjectDialog v-model:open :mode :project :sites @saved="store.reload" />
<OpRefreshDialog v-model:open :scope :provider @confirm="dispatchRefresh" />
```

`operationsChart.ts` (pure, unit-testable):

```ts
export function periodAxis(series: MarketTrafficSeries[], missing: SourceWeek[]): SourceWeek[]   // exact periods, sorted
export function valuesOnPeriods(axis: SourceWeek[], points: WeekPoint[]): Array<number | null>    // null = gap; zero stays 0
export function buildTrendOption(input: { axis: SourceWeek[]; series: Array<{ id: string; name: string;
  values: Array<number | null>; colorToken: string }> }): TrendChartOption
```

Request map (all local API reads unless noted): options once (store) -> scope on project/site change -> market-traffic query when
the scope is ready / weeks change (`keywordIds` = all active, `weeks`) -> runs on scope change and while polling -> usage on scope or
granularity change. Writes only from the drawer/dialogs; dispatch only from the confirmed refresh dialog.

## 14. Out of this design

No fifth module, no template engine, no keyword copy/inheritance between scopes, no cross-scope comparison, no aggregate series or
totals, no balance or billing reconciliation, no Google series or estimate, no export, no browser or visual validation. This record
claims no implemented page, live collection, applied migration, deployment or visual acceptance.

## 15. Delivery notes (frontend implemented locally, 2026-10-27)

Status: the approved skeleton is implemented as local source against the backend contract `docs/operations-dashboard.md`
(sections 4.1–4.12). It was type-checked, built and bound against synthetic fixtures only. Nothing was run against a live
API, browser, provider or Qinglong; there is no visual acceptance.

Implemented paths:

- `frontend/src/views/operations/`: `OperationsView.vue`, `OpProjectTabs.vue`, `OpSiteTabs.vue`, `OpModuleTabs.vue`,
  `OpScopeStrip.vue`, `OpScopeNotices.vue`, `OpSetupChecklist.vue`, `OpSetupDrawer.vue`, `OpKeywordEditor.vue`,
  `OpProviderPicker.vue`, `OpKeyRing.vue`, `OpProjectDialog.vue`, `OpRefreshDialog.vue`, `OpRunCard.vue`, `OpRunsPanel.vue`,
  `OpUsagePanel.vue`, `OpModulePlaceholder.vue`, `market/{MtPanel,MtMetricFamilies,MtTrendChart,MtSeriesList,MtWeekTable}.vue`,
  `operationsCodec.ts`, `operationsChart.ts`, `operationsFormat.ts`, `useScopedRequest.ts`, `useWriteAction.ts`,
  `viewTypes.ts`, `operations.css`.
- `frontend/src/api/operations.ts`, `frontend/src/types/operations.ts`, `frontend/src/stores/operationsProjects.ts`,
  `frontend/src/i18n/{en,zh-CN}.operations.ts`.
- Wiring: `router/index.ts` (route `operations`), `config/navigation.ts` (group `nav.group.operations`, item `Op` with
  `children: 'operationsProjects'`), `components/shell/NavRail.vue` (project sub-list), `api/endpoints.ts`
  (`endpoints.operations`), `i18n/index.ts` (third table), `api/http.ts` (additive: `PATCH`/`DELETE` helpers and
  `ApiError.code` / `ApiError.detail`; existing callers unchanged), `tests/run.mjs` (backward-compatible `--only` filter).
- Check: `frontend/tests/operations.test.ts` (synthetic `SYN-*` fixtures).

Isolation as built:

- Every scoped request carries `scopeKey(projectId + siteCode)`; `useScopedRequest` shows data, phase and error only while
  that key is current, so a late A/DE response never appears under A/FR. A scope switch resets every scoped request, stops
  polling, closes the drawer and the refresh dialog; `MtPanel` is re-keyed per scope so chart selection never carries over.
- The adapter rejects (as `invalid`) any scope, run, usage row, market-traffic echo or series that does not belong to the
  requested project + site + keyword set, and any key response carrying a `secret` field.
- Drawer writes target the scope captured when the action starts and reload only if that scope is still current. A refresh
  result is shown only for the scope it was dispatched for.

Adjustments made during implementation (no contract change):

1. 11.2: when a scope is not ready but already holds stored weeks (for example a key was disabled), the checklist is shown
   above the chart instead of replacing it, so last good data stays visible. The checklist still replaces the chart when no
   data exists.
2. 7.5 / N5: the usage range is recomputed in Asia/Shanghai on every read (`Intl`), and the server-applied range
   (`appliedFrom`/`appliedTo`) is displayed; daily = last 14 business days, weekly = from the Monday 7 weeks before.
3. 7.5: `xydc` usage rows always show the 5–15 minute settlement note, even if the server omits the note code.
4. 7.3: the refresh dispatch uses a 20 s client timeout; timeout/network = "outcome unknown" banner plus one runs re-read,
   never a resubmit and never "failed". 409 shows the translated block code plus the server reason.
5. The rail loads `GET /api/operations/options` once when it mounts (local read only). Until B3 is resolved this read
   answers 503, so the rail shows `项目列表暂不可读` and the page shows `运营大盘数据层尚未就绪` with the server reason.
6. Shared view types live in `viewTypes.ts`; `useScopedRequest.ts` and `useWriteAction.ts` were added for isolation and
   write handling (not separate entries in section 9 before).

7. Correction pass 1 (copy only): the feature is named 运营大盘 in all Chinese UI copy and documentation (route, paths and
   identifiers unchanged). Project-dialog copy now follows the backend removal fix: deselecting a site or deleting a project is a
   soft removal that keeps trend/usage history, delayed only by a pending/processing run (`409 activeRun`); re-selecting the
   same site restores only its own retained content. The former `scopeNotEmpty` explanation was removed.

Validation (logs under `tmp/operations-dashboard/`):

- `npm.cmd run build` (vue-tsc --noEmit + vite build) in `frontend/`: exit 0 (`03-frontend-build.log`).
- `node tests/run.mjs --only operations`: 13 tests, 13 pass (`04-frontend-binding-check.log`). Covers A/DE vs A/FR vs B/DE
  with an identical keyword literal, late-response gating, manual refresh body and scope, 409 block code, network vs server
  failure, real zero vs missing week, exact source periods, rejection of unrequested/aggregate series and foreign echoes,
  Google `notConnected`, native usage units and unknown quantity, foreign usage rows, write-only key body and masked
  response, and the selection model (no silent site redirect, default 5 weeks).
- Not run: full test suite, browser or visual checks, any live API, provider or Qinglong call.

## 16. Revision 2 — shared MCP services and central run/consumption

Approved design: [SHARED_SERVICES_DESIGN.md](./SHARED_SERVICES_DESIGN.md). It adds the rail group `MCP 服务` with two routes,
`mcp-credentials` (global key rings, no project/site) and `mcp-activity` (central runs and usage, with filters by provider,
interface, module, project and site). It removes the dashboard's key section, run-history panel and usage panel, and keeps
only the current-refresh feedback in the strip and the notices slot. Revision 2 is implemented in frontend source (SHARED_SERVICES_DESIGN.md §13); it is not activated and has no visual acceptance.

# Shared MCP services and central run/consumption — frontend design record (revision 2)

Status: APPROVED design, **implemented in frontend source** (see §13; not activated, no visual acceptance). Sole
frontend design authority: Claude (claudezhongz/claude-opus-5-5). It revises the Operations Dashboard design
([DESIGN.md](./DESIGN.md)) after the user's layout correction:

- Provider keys move to **one global service configuration area**.
- Runs and consumption move to **one second, central area**.
- Neither stays a project-owned setting or a detailed dashboard panel.

The business contract is [operations-shared-services.md](../../operations-shared-services.md). It is not changed here;
the exact backend needs are in §10.

Scope: the two new areas and the dashboard seams they replace. No unrelated module is redesigned. The existing shell,
tokens, `PageFrame`, `DataState`, `StateNotice`, `TagBadge`, `EChart` and `useRequest` are reused. User-facing copy is
Simplified Chinese through the i18n tables. Identifiers stay English.

## 1. Concepts for the affected areas

### Concept A — "Service group: two sibling routes" (selected)
- A new rail group `MCP 服务` sits directly after the `运营` group. It has two items, each its own route:
  - `服务密钥` (`mcp-credentials`): one card per provider with that provider's ordered ring and an add form.
    No project or site appears anywhere on the page.
  - `运行与用量` (`mcp-activity`): one central page with two tabs, `运行记录` and `用量`, sharing one filter bar
    (provider, interface, source module, project, site).
- The dashboard links into both. Each link carries the provider, or the project/site/module, as a pre-applied filter.
- **For:**
  - The user's two separate areas map to two routes and two rail items, both reachable from any page.
  - The group is named after the service, not after operations, so future modules plug in without moving it.
  - Its position next to `运营` keeps the only current consumer one click away.
  - Runs and usage share one filter state, because they answer the same question ("what ran / what did it cost")
    over the same facts.
- **Against:** the rail gains one group (two items).
  - Mitigation: the group has two short labels and the existing monogram collapse.

### Concept B — "Platform consolidation"
- Both items go into the existing `平台` group next to `MCP浏览` and `采集`; layout as in A.
- **For:** infrastructure stays together.
- **Against:**
  - `平台` holds read-only infrastructure views. A write area for keys among them blurs that group's meaning.
  - The group sits at the bottom of the rail, far from the dashboard whose readiness depends on it.
  - `MCP浏览` is the vendor catalogue, not the user's configured services, so the two `MCP` items placed side by side
    are easily confused.

### Concept C — "One service console with an in-page sub-navigation"
- One route `/mcp-services` with a left in-page menu: 密钥 / 运行 / 用量.
- **For:** a single entry.
- **Against:**
  - It merges the two areas the user explicitly separated into one page with three panes.
  - It adds a second navigation column beside the rail.
  - It cannot deep-link cleanly from the dashboard into "runs of this scope" without nested state.

### Decision
**Concept A.** It is the only concept in which:
- The configuration area and the central history area are each independently addressable.
- The configuration area contains no project/site concept.
- The history area can be filtered down to exactly one project/site without owning it.
- The dashboard keeps only the minimal feedback the contract allows.

## 2. Information architecture and navigation

| Decision | Choice |
| --- | --- |
| Rail group | New `nav.group.mcpServices` (`MCP 服务`), inserted directly after `nav.group.operations`. Every other group and its order is unchanged. |
| Item 1 | `nav.mcpCredentials` (`服务密钥`, monogram `Sk`) → route `mcp-credentials`, path `/mcp-services/credentials`. |
| Item 2 | `nav.mcpActivity` (`运行与用量`, monogram `Ru`) → route `mcp-activity`, path `/mcp-services/activity/:tab?`, `tab` ∈ `runs` \| `usage` (default `runs`, applied with `router.replace`). |
| Breadcrumb | The existing TopBar renders `MCP 服务 / 服务密钥` and `MCP 服务 / 运行与用量`. |
| Credentials URL state | Query `provider=<providerId>` only. It scrolls to, focuses and briefly highlights that card; it never filters other providers out. |
| Activity URL state | Query `providerId`, `interfaceId`, `moduleKey`, `projectId`, `siteCode` (shared by both tabs). Runs tab only: `state` (`open` \| `pending` \| `processing` \| `completed` \| `failed`), `channel`. Usage tab only: `g` (`daily` \| `weekly`), `from`, `to`. Default values are omitted from the URL. An invalid value is dropped with an `invalid` banner naming it; there is no silent substitution. |
| Existing routes | `mcp` (MCP Browser), `collection` and every other route are unchanged. |
| Dashboard links | Strip/checklist/provider picker → `{ name: 'mcp-credentials', query: { provider } }`. Refresh feedback → `{ name: 'mcp-activity', params: { tab: 'runs' }, query: { projectId, siteCode, moduleKey: 'marketTraffic' } }`. |

All reads in both areas are local API reads (`/api/shared-services/*`). None of them contacts a provider or Qinglong,
and none consumes quota. Neither area has a dispatch action.

## 3. Area 1 — 服务密钥 (global credential rings)

### 3.1 Composition
```
PageFrame (dense)
  header ... 服务密钥 · 所有项目、站点和模块共用，无需选择项目或站点
  notices .. write-unavailable banner (503) | invalid query banner
  body ..... McpProviderCard × N   (server catalogue order: xydc, sellersprite, sorftime-legacy)
    head     卖家精灵  sellersprite · sellersprite:aba_research_trend · 单位 次请求   [契约状态 tag]
             计费规则：<countingRule>
             使用方：市场流量（marketTraffic）              ← from options.consumers for this provider
             密钥环：有效 2 · 失效 1 · 已停用 0
    ring     McpCredentialList: ordered rows (priority asc, createdAt asc, credentialId asc)
             #1  …A1b2  有效    添加于 10-27 14:02 (+08:00)                      [停用]
             #2  …9fZx  已失效  失效于 10-27 15:10 (+08:00) 已被数据源确认无效，不会再使用
             ▸ 已停用 (n)   collapsed, read-only, same order
    form     McpCredentialForm: [密钥 ••••••] [优先级 留空则排在最后] [保存密钥]
             仅在凭证被确认无效时，才按顺序切换到同一数据源的下一个有效密钥；超时或网络错误不会切换，也不会改用其他数据源。
```

### 3.2 Rules
- **Ring order is the server's order.** Disabled rows are listed separately, because they no longer hold a position in
  the ring.
  - `active` and `invalid` rows stay in the ordered list so the user sees why failover moved on.
- **Actions:**
  - `停用` (confirm `停用密钥 {hint}？停用后所有项目和站点都不再使用它，历史记录保留。`) is the only row action.
  - There is no re-enable, edit, reveal, copy or reorder action, because none exists in the contract.
  - An invalid key keeps `停用` so it can be retired explicitly.
- **Write-only secret.**
  - The secret lives only in the password field (`type="password"`, `show-password`, `autocomplete="new-password"`) until
    submit, and in that request body.
  - The field is cleared before the response is awaited.
  - It is never put into Pinia, the URL, storage, logs or live-region announcements.
  - After success the card shows `已保存，掩码 {hint}`.
- **`schemaUnconfirmed` provider (xydc):**
  - The card shows tag `接口契约未确认` and the server `unavailableReason`.
  - Adding keys stays possible (the contract allows it), with the line
    `接口契约未确认：已保存的密钥暂不会被使用，刷新会在计费调用前被拒绝。`
- **No validation call.** Copy under the form: `保存时不会调用数据源验证密钥；错误的密钥会在第一次真实调用时被确认无效。`
- **No-key empty state in a card:** `尚无密钥。主数据源为该数据源的项目和站点在添加密钥前无法刷新。`
- **Write errors** are shown inline in that card:
  - `409 duplicateSecret`: `该密钥已存在于此数据源（可能已停用或已失效），不会被重新启用。`
  - `409 priorityConflict`: `优先级 {n} 已被占用，请留空或选择其他优先级。`
  - `400` codes show the server detail.
  - `503`: page-level banner `服务配置写入暂不可用` + reason; every form is disabled; read content stays visible.
- **Page states:**
  - Options `503` → block unavailable `MCP 服务配置尚未就绪` + reason.
  - Loading → skeleton of three cards.
  - Error → `DataState` error with retry.

## 4. Area 2 — 运行与用量 (central history)

### 4.1 Composition
```
PageFrame (dense)
  header ... 运行与用量 · 所有项目、站点和模块的 MCP 调用记录（仅读取本地记录）
  tabs ..... 运行记录 | 用量                                  (route param :tab)
  query .... McpActivityFilters (shared): 数据源 · 接口 · 来源模块 · 项目 · 站点  [清除筛选]
             runs only: 状态 (全部/进行中/待处理/处理中/已完成/失败) · 渠道 (全部/手动/定时)
             usage only: 按日 | 按周 · 日期范围（北京时间业务日期）
  scope .... applied-filter chips, e.g. 项目「A」 · DE · 市场流量   (each removable)
  notices .. invalid query value | polling note | removed-scope note
  body ..... runs:  McpRunsTable  (+ row expansion McpRunDetail)  [加载更多]
             usage: McpUsageGroups (one group per provider + interface + unit)
```

### 4.2 Filters
- **Options** come from the shared options (§10 S1):
  - Providers.
  - Interfaces of the selected provider.
  - Implemented consumers (modules).
  - Projects, **including removed ones**, marked `（已删除）`.
  - Sites of the selected project, including deselected ones marked `（已停用）`.
  - No option is invented for a service or module that is not implemented.
- Changing a filter updates the URL and re-reads with `limit` reset. Filters are local reads only.
- `状态 = 进行中` sends `pending,processing` (S6).
- `清除筛选` resets the shared filters and the tab's own filters to their defaults.

### 4.3 Runs tab (McpRunsTable)
- **Columns** (newest first, server order):
  - 请求时间 (Asia/Shanghai with `+08:00`)
  - 状态 badge (`待处理` / `处理中` / `已完成` / `失败`; reuses the `--od-run-*` tokens)
  - 渠道 (`手动` / `定时（每周一 09:00 北京时间）`)
  - 数据源 / 接口 (name + mono interface id)
  - 来源模块 (catalogue label)
  - 项目 / 站点 (name + code; tag `项目已删除` or `站点已停用` when `projectActive`/`siteActive` is false; omitted text `—` when the run has no scope)
  - 源数据周 (`resolvedWindow` or `尚未解析`)
  - 开始 / 结束
  - 结果说明 (translated `errorCode` + redacted `errorMessage`, or the first note)
- **Row expansion (McpRunDetail):**
  - runId (mono).
  - Requested weeks, and progress only when the server sends it.
  - All notes, translated.
  - The missing source weeks listed one by one.
  - The full redacted error.
- **No day filter is applied to runs.** In-flight rows of earlier days appear naturally (S5). A pending/processing row
  is never hidden by a date.
- **Paging:** `加载更多` (limit 50, offset increments) while `hasMore` (S2).
- **Polling:** while any loaded row is `pending`/`processing`, the page re-reads the loaded window (same filters,
  `limit = rows loaded`, max 200) every 15 s, only while the page is visible. Polling stops when no open row remains or
  the route changes.
  - Note: `有进行中的运行，每 15 秒重新读取一次（仅本地记录）。`
- **Empty states:**
  - No filters: `尚无运行记录。目前只有「市场流量」会调用 MCP 服务。` (the module list comes from the consumers).
  - With filters: `没有符合筛选条件的运行记录。` + `清除筛选`.

### 4.4 Usage tab (McpUsageGroups)
- **Range:**
  - Default daily = last 14 Asia/Shanghai business days; default weekly = 8 weeks ending in the current business week.
  - The date picker limits to the server maximum (S7).
  - The applied server range (`appliedFrom`/`appliedTo`) is always displayed.
  - Head note: `业务日期按北京时间切换；历史记录不会删除。`
- **Grouping.** One group per `providerId + interfaceId + unit`, in provider catalogue order. The group head shows the
  provider name, the interface id, the native unit label and the counting rule.
  - Xiyou groups always carry `西柚扣费可能在 5-15 分钟后结算，此处为按官方规则的预估。`
- **Group summary line**, the only aggregate shown:
  - One chip per charge state inside that group, e.g. `预估 12 次请求 · 已确认 — · 未知 3 条 · 未计费 2 条尝试`.
  - Each chip sums only rows of the same unit and the same charge state, using exact decimal strings.
  - Rows with a null quantity are counted as `未知 {n} 条`, never added.
  - There is no total across charge states, no grand total across groups, and no balance.
- **Detail table** inside the group (fact grain):
  - Columns: 周期, 项目 / 站点 (with removed tags), 来源模块, 计费状态 tag, 数量 (`未知` for null; `0` only for a real zero),
    尝试, 已发送, 发送失败, 未发送, 说明.
  - Sorted by period descending, then project name, site code and charge state.
  - Rows are never merged across projects or sites.
- **Empty states:**
  - `所选期间没有调用记录。`
  - With filters: `没有符合筛选条件的用量记录。` + `清除筛选`.

### 4.5 Isolation and staleness in a shared view
- Each read carries its full filter set as request parameters. `useRequest` keeps only the latest ticket.
- The table shows data only while the parameters of the held data equal the current filters (the same rule as
  `useScopedRequest`, with the filter signature as the key). A late response for an old filter never renders under a
  new one.
- Rows of two scopes with identical keywords stay separate rows. Attribution columns are always visible and never
  collapsible.

## 5. Dashboard changes (supersede parts of DESIGN.md)

| DESIGN.md section | Change |
| --- | --- |
| §5 composition | The `[OpRunsPanel \| OpUsagePanel]` row is **removed**. The body ends after the Market Traffic panel. |
| §5 scope strip | The `密钥` item becomes `共享密钥 {n} 个有效` (from the scope `credentials` counts of the primary provider), with the inline link `管理`. The run item stays (state + time + channel) as the current-action indicator. |
| §7.1 setup drawer | The `数据源密钥` section (`OpKeyRing`) is **removed**. The drawer keeps 关键词 and 主数据源. Each provider row in `OpProviderPicker` adds the shared ring summary `共享密钥：有效 {a} · 失效 {i} · 已停用 {d}` (from shared options) and the link `管理共享密钥`. The drawer note becomes `关键词和主数据源仅作用于当前项目和站点；数据源密钥在「MCP 服务 / 服务密钥」中统一管理。` |
| §7.3 refresh | The flow is unchanged. After dispatch, the feedback is the strip run item plus one banner in the notices slot: `已提交，等待青龙执行` / `处理中` / `已完成` / `失败：{error}` / `刷新请求结果未知…`, followed by the link `查看全部运行与用量` (deep link of §2). |
| §7.4 runs panel | **Removed** from the dashboard (moved to §4.3 here). Polling now re-reads `GET /api/operations/scopes/{p}/{s}` every 15 s while `openRun` is set and the page is visible (S9). The transition from open to terminal re-reads the market-traffic query once and announces once. |
| §7.5 usage panel | **Removed** from the dashboard (moved to §4.4 here). |
| §11.2 checklist | The item `密钥 {n} 个有效` becomes `共享密钥 {n} 个有效`. Its action `去设置` navigates to `mcp-credentials?provider=<primary>`. It no longer opens a drawer section. |
| §11.3 copy | `credentialsMissing` → `主数据源在共享服务中没有可用密钥`; the strip's disabled reason uses the server `unavailableReason`. |
| §12 N9 | Superseded by S-needs below (key priority is now global). |

Everything else stays as approved:
- Project/site/module tabs and the left project list.
- Keywords and the primary provider per scope.
- The trend chart and its semantics.
- Explicit scoped refresh.
- Placeholder modules.
- Google `notConnected`.
- xydc refusal.

## 6. Tokens

Existing `--yfn-*` and `--od-*` tokens are reused. The new aliases are declared in
`views/mcpServices/mcpServices.css`; there is no colour literal.

| Token | Value | Use |
| --- | --- | --- |
| `--ss-card-min` | 420px | Minimum provider card width before cards stack |
| `--ss-card-gap` | `var(--yfn-space-3)` | Gap between provider cards / usage groups |
| `--ss-filter-w` | 180px | Filter control width (sm and up) |
| `--ss-highlight-bg` | `var(--yfn-brand-50)` | Focus highlight of the `?provider=` card (fades with `--yfn-duration` tokens; none under reduced motion) |
| `--ss-removed-fg` | `var(--yfn-text-muted)` | Names of removed projects/deselected sites |
| `--ss-removed-border` | `var(--od-unavailable-border)` (dashed) | `项目已删除` / `站点已停用` tags |
| `--ss-chip-gap` | `var(--yfn-space-2)` | Charge-state summary chips |
| reuse | `--od-run-*`, `--od-charge-*`, `--od-missing-fg`, `--od-unavailable-*`, `--od-drawer-w` | Run state, charge state, missing, unavailable, detail drawer |

Typography: the existing scale only. Masked hints and interface ids use `--yfn-font-mono` at `fs-sm`; numbers use
`tabular-nums`.

## 7. Component map

New directory `frontend/src/views/mcpServices/`:

| File | Responsibility |
| --- | --- |
| `McpCredentialsView.vue` | Route `mcp-credentials`: shared options read, `?provider=` focus, page states, write-unavailable banner |
| `McpProviderCard.vue` | One provider: catalogue facts, contract state, consumers, ring summary, list + form |
| `McpCredentialList.vue` | Ordered active/invalid rows, collapsed disabled group, `停用` with confirm |
| `McpCredentialForm.vue` | Write-only add (password + optional priority); clears the secret before awaiting |
| `McpActivityView.vue` | Route `mcp-activity`: tab param, filter ⇄ query codec, filter-signature gating, polling |
| `McpActivityFilters.vue` | Shared + tab-specific filters, applied-filter chips, clear |
| `McpRunsTable.vue` | Central run table with removed-scope tags and row expansion |
| `McpRunDetail.vue` | Expanded run facts (runId, weeks, progress, notes, missing weeks, redacted error) |
| `McpUsageGroups.vue` | Provider + interface + unit groups, per-charge-state summary chips, fact-grain table |
| `mcpServicesCodec.ts` | Pure: query ⇄ filters, defaults, invalid-value detection, filter signature |
| `mcpUsageSummary.ts` | Pure: per group + charge state sums over exact decimal strings; null counted separately |
| `mcpServices.css` | `--ss-*` tokens and shared classes |

Shared and wiring:

| File | Kind |
| --- | --- |
| `src/api/sharedServices.ts`, `src/types/sharedServices.ts` | New: parsers/fetchers for the five shared endpoints. Rejects any credential payload carrying `secret`, and usage rows whose filter facts contradict the request. |
| `src/i18n/en.sharedServices.ts`, `src/i18n/zh-CN.sharedServices.ts` | New: `nav.group.mcpServices`, `nav.mcpCredentials`, `nav.mcpActivity`, `mcpsvc.*` |
| `src/router/index.ts`, `src/config/navigation.ts`, `src/api/endpoints.ts`, `src/i18n/index.ts` | Wiring only |
| `views/operations/operationsFormat.ts` | Reused as-is for run states, channels, units, charge labels, note/error codes and Asia/Shanghai formatting (imported by `mcpServices`) |
| `views/operations/*` | Edited: strip, checklist, provider picker, setup drawer, view (remove panels, polling via scope read), notices. **Deleted:** `OpKeyRing.vue`, `OpRunsPanel.vue`, `OpUsagePanel.vue`. `OpRunCard.vue` logic moves to `McpRunDetail.vue`. |
| `api/operations.ts`, `types/operations.ts` | Remove `fetchRuns`, `fetchUsage`, `addProviderKey`, `disableProviderKey` and their types; the scope parser takes `credentials` counts instead of `providerKeys` |

Untouched: the MCP Browser module and catalogue, Collection, every other view, and `tokens.css`.

## 8. Responsive rules (xs <640, sm 640, md 1024, lg 1280, xl 1600)

| Width | 服务密钥 | 运行与用量 |
| --- | --- | --- |
| xs | Cards stacked full width; ring rows wrap (mask + state on line 1, dates on line 2, action right); form fields full width, button full width | Filters collapse behind a `筛选 ({n})` toggle that expands inline; chips wrap; tables scroll horizontally with a sticky first column (请求时间 / 周期); row expansion full width |
| sm | Cards stacked; form fields inline-wrap | Filters inline-wrap at `--ss-filter-w`; tables scroll horizontally |
| md | Cards stacked (rail collapsed by the shell) | Same as sm |
| lg | Cards in an auto-fit grid `minmax(var(--ss-card-min), 1fr)` (2 columns) | Filters in one or two rows; tables fit or scroll |
| xl | Auto-fit grid (3 columns at ≥ 1600 when the content allows) | Same as lg |

Nothing is hidden for space; overflow scrolls. Masked hints never truncate.

## 9. Interaction and state rules (summary)

- **Shared-options states (both areas):**
  - `503` → unavailable block + reason.
  - Loading → skeleton.
  - Error → retry.
  - Write `503` → banner + disabled forms.
- **Values:**
  - `quantity: null` → `未知`, never 0. A real zero → `0`.
  - Unknown codes are shown verbatim beside a generic label.
  - Removed scopes keep their recorded name, plus a tag.
- **Accessibility:**
  - Tabs use `el-tabs`, filter controls carry labels, and state badges carry text.
  - A credential save is announced only as `已保存，掩码 {hint}`.
  - Run transitions on the activity page are not announced (it is a passive history page). The dashboard keeps its
    single announcement.
- **No action in either area** dispatches collection, validates a key against a provider or deletes history.

## 10. Exact backend data needs (S-needs; in addition to operations-shared-services.md §7)

| Id | Need | Why |
| --- | --- | --- |
| S1 | `GET /api/shared-services/options` adds `projects: [{ projectId, name, active, sites: [{ siteCode, label, active }] }]`, including removed projects and deselected sites that have any run or usage row (or all soft-removed rows). | Filter options for removed scopes, and readable names (T5, AC-S4). Without it, removed history can be shown but not filtered. |
| S2 | `GET /runs` returns `hasMore: boolean` (or `total`) together with the applied `limit`/`offset`. | Honest `加载更多` without a speculative extra request. |
| S3 | `runRecord` carries `projectName`, `projectActive`, `siteActive`, `moduleKey`, `providerId`, `interfaceId` on every row. `projectId`/`siteCode` are null only for a consumer that has no scope; there are none today. | Provenance columns and removed tags. |
| S4 | `usage.rows[]` carries `moduleKey`, `projectName`, `projectActive`, `siteActive` as in §7.1, plus `queryEcho` of every applied filter. | Module column, removed tags, and the filter-signature check (4.5). |
| S5 | `GET /runs` orders newest first by `requestedAt`, includes open rows regardless of age, and reconciles open rows on read (as today's `/api/operations/runs`). | No hidden in-flight work; truthful state. |
| S6 | `state` accepts a comma list (`pending,processing`). | The `进行中` filter in one request. |
| S7 | Usage range limits stated in options or the 400 detail (for example daily ≤ 92 days, weekly ≤ 26 weeks), plus `businessDate`. | The date picker's bounds and defaults. |
| S8 | `options.consumers` lists only implemented module → provider → interface triples, with Chinese labels, in catalogue order. | 使用方 line, module filter, empty-state copy (rule 12). |
| S9 | `GET /api/operations/scopes/{p}/{s}` reconciles `openRun`/`lastRun` on read, so the dashboard can poll it (the dashboard no longer has a runs endpoint). Its `credentials` object covers the primary provider (`{ providerId, active, invalid, disabled, total }`) or is null when there is no primary provider. | Minimal current-refresh feedback (rule 9) and strip/checklist counts. |
| S10 | Credential payloads (options list, POST, DELETE) never contain a `secret` field. They include `providerId`, `maskedHint`, `priority`, `state`, `createdAt`, `updatedAt`, `lastInvalidAt`. `DELETE` returns the disabled row. | Write-only rule; the client rejects any payload carrying `secret`. |
| S11 | Error bodies: `409 duplicateSecret` and `409 priorityConflict` carry `blockCode` (or `title`) plus a Chinese `unavailableReason`/`detail`. `503` carries `unavailableReason`. | Inline card errors and the write-unavailable banner. |
| S12 | The removed dashboard endpoints (`/api/operations/runs` GET, `/api/operations/usage`, both provider-key routes) are removed in the same handoff as the frontend change; `POST /api/operations/runs` is unchanged. | Serial handoff; no dead calls. |

No frontend need requires a secret, an unmasked hint, raw payloads, provider calls, quota, or rows for unimplemented
services.

## 11. Approved skeleton

```ts
// router/index.ts (after the operations route)
{ path: '/mcp-services/credentials', name: 'mcp-credentials',
  component: () => import('../views/mcpServices/McpCredentialsView.vue'),
  meta: { titleKey: 'mcpsvc.credentials.title', sectionKey: 'nav.group.mcpServices' } },
{ path: '/mcp-services/activity/:tab?', name: 'mcp-activity',
  component: () => import('../views/mcpServices/McpActivityView.vue'),
  meta: { titleKey: 'mcpsvc.activity.title', sectionKey: 'nav.group.mcpServices' } },

// config/navigation.ts (inserted after the operations group)
{ labelKey: 'nav.group.mcpServices', items: [
  { routeName: 'mcp-credentials', labelKey: 'nav.mcpCredentials', monogram: 'Sk' },
  { routeName: 'mcp-activity', labelKey: 'nav.mcpActivity', monogram: 'Ru' } ] }
```

```ts
// mcpServicesCodec.ts
export type ActivityTab = 'runs' | 'usage'
export interface SharedFilters { providerId: ProviderId | null; interfaceId: string | null; moduleKey: string | null;
  projectId: string | null; siteCode: SiteCode | null }
export interface RunFilters extends SharedFilters { state: 'open' | OpsRunState | null; channel: RunChannel | null }
export interface UsageFilters extends SharedFilters { granularity: 'daily' | 'weekly'; from: string; to: string }
export function parseActivityQuery(tab: ActivityTab, query: LocationQuery, options: SharedOptions, businessDate: string):
  { filters: RunFilters | UsageFilters; invalid: string[] }
export function activityQuery(tab: ActivityTab, filters: RunFilters | UsageFilters): LocationQueryRaw
export function filterSignature(tab: ActivityTab, filters: RunFilters | UsageFilters): string

// mcpUsageSummary.ts
export interface ChargeChip { chargeState: ChargeState; knownQuantity: string | null; unknownRows: number; rows: number }
export function groupUsage(rows: SharedUsageRow[]): Array<{ providerId; interfaceId; unit; chips: ChargeChip[]; rows: SharedUsageRow[] }>
```

Request map:
- 服务密钥: options once on open, and again after each successful write.
- 运行与用量: options once; then runs or usage on every filter or tab change; runs are polled while open rows exist.
- Dashboard: options/scope as before, plus shared options when the setup drawer opens (for the picker's ring summary).
  The scope is polled while `openRun` is set.

Writes happen only from `McpCredentialForm` (POST) and `McpCredentialList` (DELETE). There is no dispatch anywhere in
either area.

## 12. Out of this design

No re-enable, reorder, reveal or validate action for keys. No project/site-owned key. No dashboard history or usage
panel. No cross-unit total, balance or billing reconciliation. No rows for services or modules that are not implemented.
No ERP history import. No export. No browser or visual validation. This record claims no implemented page, migration,
activation or visual acceptance.

## 13. Delivery notes (frontend implemented in source, 2026-10-27)

Implemented against the final contract in [operations-shared-services.md](../../operations-shared-services.md) §4. It was
type-checked, built and bound against synthetic fixtures only. Nothing ran against a live API, a browser, a provider or
Qinglong, and there is no visual acceptance.

New paths:
- `frontend/src/views/mcpServices/`: `McpCredentialsView.vue`, `McpProviderCard.vue`, `McpCredentialList.vue`,
  `McpCredentialForm.vue`, `McpActivityView.vue`, `McpActivityFilters.vue`, `McpRunsTable.vue`, `McpRunDetail.vue`,
  `McpUsageGroups.vue`, `mcpServicesCodec.ts`, `mcpUsageSummary.ts`, `mcpServices.css`.
- `frontend/src/api/sharedServices.ts`, `frontend/src/types/sharedServices.ts`, `frontend/src/i18n/{en,zh-CN}.sharedServices.ts`.
- `frontend/tests/operations-shared-services.test.ts`.

Changed paths:
- **Wiring:** `router/index.ts` (routes `mcp-credentials`, `mcp-activity`), `config/navigation.ts` (group
  `nav.group.mcpServices` after `运营`), `api/endpoints.ts` (`endpoints.sharedServices`; the two key paths and `usage` were
  removed from `endpoints.operations`), `i18n/index.ts`.
- **Dashboard:**
  - `api/operations.ts` and `types/operations.ts`: the scope now carries `credentials` counts and
    `readiness.activeCredentials`; the run record carries its provenance; `fetchRuns`, `fetchUsage`, `addProviderKey`,
    `disableProviderKey` and `parseProviderKey` were removed.
  - `OperationsView.vue`, `OpScopeStrip.vue`, `OpSetupChecklist.vue`, `OpSetupDrawer.vue`, `OpProviderPicker.vue`,
    `OpScopeNotices.vue`, `viewTypes.ts` and `operations.css` (removed `.od-two-col`).
  - `i18n/{en,zh-CN}.operations.ts`: removed `ops.key.*`, `ops.usage.*` and the run-panel keys; added the shared-ring and
    current-action keys.
  - `tests/operations.test.ts` (fixtures follow the corrected scope DTO).
- **Deleted:** `OpKeyRing.vue`, `OpRunsPanel.vue`, `OpUsagePanel.vue`, `OpRunCard.vue`. Their logic now lives in
  `McpCredential*` and `McpRunDetail`.

Skeleton adjustments made during implementation, each with its reason:
1. **Run paging.** `加载更多` widens one newest-first window (`limit` 50 → 200, `offset` 0) instead of stacking offset
   pages. Reason: one window keeps the 15 s polling and the request-signature gate consistent, so rows are never duplicated
   or merged across pages. When `hasMore` is still true at 200, the page says so and asks the user to narrow the filters.
2. **Filters stay in the URL across tabs.** `state`/`channel`/`g`/`from`/`to` remain in the URL on both tabs; each tab
   uses its own subset. Reason: switching tabs never drops a filter the user set.
3. **Current-action feedback.** The dashboard follows the accepted `runId` through the polled scope read (submitted →
   processing → completed/failed). The generic open-run and last-failed banners are suppressed for that same run. Every
   banner links to the central runs page filtered to the current project, site and module.
4. **Background polls do not dim.** A 15 s poll (of the dashboard scope, or of the central runs) does not dim the body;
   only explicit reloads do.
5. **Provider picker ring summary.** The picker reads the shared options when the drawer opens; if that read fails it shows
   `共享密钥状态暂不可读` rather than counts. The checklist's key item is a link to `服务密钥`, not a drawer section.

Validation (logs in `tmp/operations-dashboard/shared-services/`):
- `npm.cmd run build` (vue-tsc --noEmit + vite build): exit 0 (`10-frontend-build.log`).
- `node tests/run.mjs --only operations`: 20 of 20 passed (`11-frontend-binding-check.log`). The new
  `operations-shared-services` cases cover:
  - Global key write without project/site, and a masked-only response.
  - `409 duplicateSecret`, and disable-only-as-disabled.
  - Ring and removed-scope options.
  - Attribution of A/DE vs A/FR vs removed B/DE.
  - The `pending,processing` comma filter, and rejection of foreign rows.
  - Invalid link values reported rather than substituted.
  - Units never added together, unknown quantities never summed, and exact decimal sums.
  - The default Asia/Shanghai usage range, and rejection of usage rows from another site.
  The existing dashboard cases now also cover the scope's shared-ring counts and the rejection of a secret-like field.
- **Not run:** the full suite, any browser or visual check, any live API, provider or Qinglong call.

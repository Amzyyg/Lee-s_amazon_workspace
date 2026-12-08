# Agent workbench redesign (Opus) — design / coverage handoff

Scope: `/agent` workspace only (`frontend/src/views/agent/**`, Agent i18n modules, focused `frontend/tests/agent*.test.ts`). No API, type, composable, router, ERP, global theme, backend or dependency change. Status: source + focused offline tests + production build done; parent ran one browser pass, a correction pass followed; **implementer performed no visual/interaction acceptance**.

## Reference-informed decisions
- One sidebar instead of 60px rail + 236px list (PI-Desktop Project→Session, Codex/ChatGPT, HappyClaw agent-first): workbench exit, New chat, grouped primary nav (Work / Assets / Agent setup), then searchable, folder-filtered history, then settings + account. 264px (240px <1280), collapsible to a 56px icon rail; the Methods workbench (own catalog column) opens with the rail by default and can be expanded.
- Centred 780px conversation, 52px quiet header (title, scope status pill, evidence count, inspector toggle), anchored rounded composer (context row → input → tools/model/send). Task panel and Skill-mode controls are compact chips above the composer that open as bounded upward sheets (Agents-Anywhere timeline / MyAgents task drawer), never stacked inline.
- Right inspector on demand (360px; 320px <1280; bounded sheet row <1180px; never over the composer).
- Asset views (transwork skill/knowledge admin, MyAgents launcher proportions): header bar → bounded list pane + detail pane that scroll independently → sticky detail header and sticky action bar. Badges for status / version / runnable, metadata `dl`s, timelines, field-by-field diff tables. Raw stored JSON only as an explicit secondary "raw stored record" disclosure.
- Single neutral token set (`agentWorkspace.css`), one accent (`--agw-accent`); the slate/indigo literals in the Methods workbench, evidence strip, settings header and Markdown evidence links were mapped to the same tokens.

## Coverage map
| Area | Where | Notes |
|---|---|---|
| Shell, nav, history, folders, rename/move | `AgentChatView.vue` | same handlers/data-agent hooks; mobile drawer + management bar (`manage-bar`) |
| Chat states (empty/stream/stop/retry/error/thinking/tools/images/advice/analysis) | `AgentChatView.vue` | markup preserved, restyled |
| Model/channel/thinking, apply/revert, usage, limits, role, method | composer | inline 3 selects kept, explicit apply kept |
| Scope / research / knowledge / evidence / analysis inspector | `AgentChatView.vue` | unchanged logic |
| Tasks, resources, results (facts/hypotheses/counterevidence/gaps), feedback, child runs | `AgentTaskPanel.vue` | main run vs separated child-run section; no raw object dumps |
| Skill mode / delegation (default off, target model disclosed) | `AgentAssetRuntime.vue` | |
| Product cards: not-loaded/empty/no-results/read/edit/dirty/history/binding | `AgentProductCards.vue` | discard reuses the unsaved guard |
| Folder Skills: start (blank/sample/legacy convert), tree, editor/preview, file actions, publish/enable/auto, releases compare/apply, import/export | `AgentSkillPackages.vue` | |
| AI revision: discussion → candidate diff → explicit apply-to-draft | `AgentAssetAuthoring.vue` | composable unchanged |
| Role config (model binding, data mode, mounts, guides, delegates, cap), direct invoke | `AgentRoleConfiguration.vue`, `AgentRoleInvoke.vue`, `AgentRoleManager.vue` | structured config compare |
| Text Skills / memories / knowledge | `AgentLibraryManager.vue`, `AgentKnowledgeManager.vue` | header with explicit Load/New; read vs draft panes (both mounted via v-show, unsaved badge, sticky actions); compaction metadata as a disclosure |
| Settings (default model / execution limits / channels) | `AgentSettingsView.vue` | sticky in-page section nav (anchors only, dirty dots), channels grouped under one heading; embedded + standalone routes unchanged |
| MCP / standalone AI authoring | `AgentMcpManager.vue`, `AgentAuthoringPanel.vue` | reserved-only banner (no connect/runtime); step strip + side-by-side existing draft vs candidate |
| Methods workbench | `agentMethodWorkbench.css` | tokens; quick-prompt row wraps inside the assistant pane; canvas/graph/domain untouched |

## Correction pass (after parent browser findings)
- Inspector starts closed (`panel = ref(null)`); only header evidence / tools toggle / scope status / composer chips / reply references / analysis entries open it.
- Card editor footer states the real state (unsaved / new draft not saved / matches loaded version); "saved" appears only after a successful explicit save.
- Brand/group labels: source and production assembly were correct (`i18n/index.ts` ← `zh-CN.agent.ts` ← `agentWorkbench.ts`); the running dev server was serving a stale transform of `agentWorkbench.ts` (its watcher missed one write). Rewriting the file refreshed it (verified by a GET of the dev module); a test now asserts the keys resolve through the assembled `t()`.

## Short-screen sheet fix (390x720 acceptance defect)
- Defect: the upward Task / Skill-mode sheet used a fixed `min(70dvh, 560px)` cap, ignoring how far above the composer it is anchored, so at 390x720 its header rose above the viewport.
- Fix: `views/agent/useBoundedPop.ts` (presentation only). While a sheet is open it measures `anchorRow.top − 8 − workspaceHeader.bottom − 8` (header = `main > header`; falls back to the `main` top / viewport top) and sets `--aas-pop-max` on the `<details>` (clamped 96–600px). `.aas-pop__body` uses `max-height: var(--aas-pop-max, <old CSS cap>)`; header stays fixed, `.aas-pop__scroll` scrolls internally. Re-measured on open, window resize and ResizeObserver of the anchor row and its parent (composer autosize / chip wrap); all removed on close and unmount. Wired via `@toggle="onToggle"` in `AgentTaskPanel.vue` and `AgentAssetRuntime.vue`; loaded state, Esc close, child stop and all guards unchanged.
- Boundary: if the space above the anchor is under 96px (extreme landscape) the sheet keeps a 96px minimum and may reach the header; the measurement is not live-checked by the implementer.
## Known gaps
- Implementer performed no browser pass; the parent's bounded recheck is the visual acceptance.
- Methods workbench keeps its existing three-column structure (only tokens and the quick-prompt wrap changed); Settings channel cards and the channel drawer keep their internal layout.
- Pre-existing failing test: `agent-analysis` "captures before any session is created…" (request field order), unchanged by this work.
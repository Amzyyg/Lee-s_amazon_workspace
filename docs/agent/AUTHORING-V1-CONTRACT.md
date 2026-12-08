# Agent authoring V1: roles, AI drafts, basis and MCP reservation

User approved implementation of preceding proposal. Sonnet frontend delegation and one resume failed with429; user then explicitly authorized parent to take over frontend as well as backend. This extends LIBRARY-V1-CONTRACT.md. Only Agent, no ERP/.NET/erp-next/settings-style changes. No dependencies, Git, browser, real paid/model/business/MCP calls during implementation, service restarts or server actions. Existing data preserved. Source delivery, activation and real quality distinct.

## Later approved asset / role runtime

See [ASSET-RUNTIME-CONTRACT](./ASSET-RUNTIME-CONTRACT.md) for the implemented local-source extension. The text-role behavior below still applies when `agent` is absent/null. Explicitly upgraded roles bind an existing model, put the existing `content` into a fixed-host subordinate system section, mount versioned Skills/guides, and can be invoked as isolated children through the shared execution service. They use an accepted snapshot; old text roles retain the stale-selection gate. Role history/restore also preserves optional configuration without silently upgrading old versions.

The original `/authoring/generate` and MCP reservation remain unchanged. New `/assets/authoring` is a distinct bounded editor for cards/files and selected task feedback; candidate continuity, before/after and apply-to-draft are explicit, with save/publish/enable separate. Additive basis.taskId links the original answer to the task; asset/delegate stream frames do not mix child text into the parent answer. Neither role prompts nor Skills grant business permissions or activate the reserved MCP surface. Current activation/checks remain exclusively in PROGRESS.

## Roles (editable agent.md)

Extend `/api/agent/library/:collection` with `roles`, same LibraryEntry/Write/List and draft/active/retired lifecycle, workspace scope only, max200 records, title100/summary300/content8000/source300. Role content is Markdown agent.md instructions, not executable or filesystem access. Reuse existing library management patterns, add Role sidebar view, a Markdown text editor (plain textarea acceptable), explicit publish(active), retire, history and export `agent.md` (Blob from selected content, not server arbitrary path). No seeded fake roles; offer editable local templates for Sales/Advertising/Inventory only if clearly unsaved and not auto-published (optional, not required).

GET `/library/roles/:id/history` => `{items:LibraryEntry[]}` oldest first, all saved versions for that role. Missing404 libraryNotFound. POST `/library/roles/:id/restore` body `{version:number,fromVersion:number}` => next draft copying old title/summary/content/source, same ID/scope, activatedAt null. Current expected version gate; does NOT publish or delete history. Invalid source version404 libraryNotFound. Show current vs historical/proposed content side-by-side, don't claim semantic diff. Role editing must not touch root project AGENTS.md or personal SDK resources.

Messages add optional `roleRef:{id,version}|null` (absent/null=default agent). Exact latest active role validated before start and rechecked before execution. User Message adds optional `roleProfile:LibraryEntry|null` snapshot (absent=>null); existing Message.role remains user/assistant. Role is per-message explicit selection, max1, no automatic role inheritance across sessions; selected role may stay selected for follow-up after accepted start if clearly shown, but version never silently refreshed. Reset on actual session change. Roles guide analysis under fixed host safety/tool scope; ordinary chats stay tool-free. Role content reaches composed user prompt before compaction; host says follow selected role but facts/evidence override preferences and conflicts must be disclosed. No raw role content in privileged system prompt. Probe and authoring omit roles/resources.

## AI collaborative draft authoring

POST `/api/agent/authoring/generate` (authenticated, JSON; explicit billable action only) body:
```
{target:'knowledge'|'memories'|'skills'|'roles', selection:Selection,
 messages:Array<{role:'user'|'assistant',content:string}>,
 context:string, confirmed:true}
```
messages1..12, alternating starting user, ending user; each1..6000 trimmed chars; aggregate messages+context <=24000 chars; context0..8000. Selection from current model selection, validate via settings. `context` is explicit source/current draft text user previews, never automatically entire transcript/library. Client can prefill a chosen message via explicit button, but must show source and require explicit generation click. One server-wide generation in flight409 authoringBusy. confirmed must true or400 invalidInput. Per request maxSteps1,timeout60s, provider retries0; no tools, no research/knowledge/memory/roles or inherited session. No persistent conversation or library writes. Disconnect cancels, no auto retry. Successful JSON200:
```
{reply:string,candidate:null|{title:string,summary:string,content:string,source:string}}
```
reply1..4000; candidate library limits above, knowledge content<=2000. Source must explicitly label AI-generated/unverified; host prefixes `AI草稿（待用户核实）：` to model source. Model may ask clarification with candidate:null. Strict parse of whole JSON or exactly one json fenced block, malformed502 authoringInvalid; model failure retains sanitized existing code/status502, no save. No model output role/scope/status/validity grants accepted. Frontend rejects unknown shapes. UI maintains short local authoring conversation, visible target/current model/explicit context, prompt and reply, cancel, cost/data disclosure, explicit Generate. On result show candidate preview against existing form; separate `Fill draft` action copies title/summary/content/source (knowledge only appropriate fields) into existing form, NEVER saves/confirms/activates/selects. Preserve chosen knowledge kind/dates and memory scope; must not retarget a candidate to another form/session silently. Changing target/context/editor/session while generating aborts and discards late response; context/target in local authoring dialogue fixed unless explicit reset. Request failure preserves user input and previous candidate, no partial publication. Ability to ask AI to revise a candidate via follow-up is required, not just a single-shot generator. User can use authoring standalone view target then transfer to corresponding manager for a NEW draft; editing existing entry assistance can use explicit selected editor context. Implement at least standalone authoring for all4 targets and clear confirmed fill->save->publish path; no fake save buttons.

## Per-answer analysis basis

Assistant Message optional `basis` absent=>null:
```
{requestMessageId:string,scope:BusinessScope|null,role:{id:string,version:number}|null,
 knowledgeRefs:LibraryRef[],memoryRefs:LibraryRef[],skillRefs:LibraryRef[],researchIds:string[],
 tools:string[],evidenceIds:string[],status:'complete'|'incomplete',mcpUsed:false}
```
Host generates from accepted user snapshots and this run's actual tool-start events/new saved evidence. Deduplicate tools/evidence IDs. Scope is actual session scope, not model output. status complete only no result.error. For failed run with no assistant text still preserve basis on a minimal assistant message (empty text allowed, existing run error visible). No assumed all tools used; no fabricated evidence. UI expandable `This analysis used` under historical assistant replies with scope/date/role version, linked/named selected snapshots by requestMessageId, counts/IDs, actual tools and evidence. Existing evidence detail uses stored evidence only. Old messages show no invented basis. This records supplied inputs and tool events, NOT proof that model obeyed every item. Pending display may show selected inputs but not final success/evidence before done.

## MCP reservation (configuration only, not an executable MCP client)

Only authenticated `/api/agent/mcp/connections` GET => `{items:McpConnection[],runtimeEnabled:false}`; POST create201; PUT `/:id` edit200 expected version. No actual connect/discover/call endpoints this increment. Interface visibly `Reserved / not connected`; never 'enabled/connected' for saved config. Max20 connections, store private/agent/mcp-connections.json lazily and atomically. No automatic network from CRUD.
```
McpConnection={id,version,name,endpoint,transport:'streamable-http',authMode:'none'|'bearer',hasToken:boolean,
 timeoutMs:number,tools:Array<{name:string,roleIds:string[],access:'read'|'write',paid:boolean,approvalRequired:true}>,
 status:'reserved',createdAt,updatedAt}
McpWrite={name,endpoint,transport,authMode,token:string,timeoutMs,tools}
```
name1..100, HTTPS endpoint only max1000 no username/password/query/fragment (put secrets only token); http allowed only localhost/127.0.0.1/[::1] explicitly local. token<=4096 trimmed, no CR/LF. Never return token or put in logs/prompts/history. auth none clears token; bearer creation needs token, edit blank keeps prior ONLY if endpoint unchanged and previous auth bearer; endpoint change with bearer requires explicit new token. timeout1000..60000 integer. tools<=30 unique names1..100 /^[A-Za-z0-9_.:-]+$/; roleIds<=20 unique IDs of existing role records (any latest status, grants remain inactive); empty means no role authorized, not all. access/paid are manual declarations UNVERIFIED, approvalRequired MUST true. Unknown fields rejected. Errors400 invalidInput,404 mcpNotFound,409 mcpVersionConflict/mcpLimit. Public metadata includes no key mask beyond hasToken. UI explicit Load, create/edit/save actual configs and tool declarations; key password field always empty after successful save, no exposing key through preview. Explain discovery/execution/role grants NOT active; no enabled toggle or mocked connectivity. MCP does not register model tools.

## Health and checks

health adds roleManagement:true,aiDraftAuthoring:true,analysisBasis:true,mcpReservation:true,mcpExecution:false. These are implementation flags not live provider readiness.
Backend focused tests: role CRUD/history/restore/stale refs; exact snapshot/basis actual tool/evidence provenance; actual Pi offline role input/probe and authoring isolation; AI clarification/candidate/malformed/failure/cancel + no writes; authenticated HTTP new routes; MCP private token preservation and no request/tool leakage. Use fixtures/scratch only. Frontend focused authoring/role/basis/MCP and affected library/knowledge tests, production build once, test types once. NOT `--only agent` blanket again, no unrelated suites. Parent one consolidated source/wire verification; max2 return rounds concrete fixes. No browser/live-model/activation claims.

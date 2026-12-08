# Agent library V1 and chat refinement contract

Implementation authorization: user selected chat UI polish plus real first-version Knowledge, Memory and Skills management. Codex delegation refused due to tool-side frontend-only restriction without reading/writing files; user explicitly authorized the coordinator to implement this backend instead. Backend: coordinator. Frontend: Claude Sonnet. Coordinator owns this contract/status/maps. This is an implementation contract, not a completion receipt.

## Subsequent asset-runtime extension (local source)

The approved folder-Skill/product-card/role-Agent increment is defined by [ASSET-RUNTIME-CONTRACT](./ASSET-RUNTIME-CONTRACT.md). This document remains authoritative for legacy memories and **text** Skills; its original “no automatic selection/no new model tools” restriction is not the scope of the newly approved host-managed folder catalog. Product cards and folder releases are separate stores, never automatic migrations. Legacy selection/snapshot contracts and limits remain; role-only optional `agent` configuration and additive task/asset/delegate fields follow the new contract. Runtime activation is recorded only in [PROGRESS](./PROGRESS.md).

## Scope and limits

Only Agent workspace and its local service. Preserve existing chat, model settings, M1-M6 behavior, four scoped business tools, authentication and cancellation. No Git, browser, real provider/business requests, private-file reads, server/service changes, dependencies, automatic learning, vector search, file uploads, skill scripts, personal SDK resources or new model tools. No .NET/ERP/erp-next changes. New stores are created only on explicit writes under existing private Agent directory; tests use scratch/temp stores. No hard deletes; retire preserves historical versions. No automatic selection, retries or model calls during management.

Subsequent explicit local long-Skill authorization is narrower than a new release: allow only the necessary per-collection content validation/UI updates, an idle local Agent reload, and authenticated loopback import. The runtime key is read internally without display; backups and file hashes stay under local private storage. Existing Skill versions, settings, roles/memories, sessions and data permissions are preserved. No cloud, real provider/business request, new collection or automatic selection is authorized by this import.

## Knowledge: extend, do not duplicate

Existing session-rooted knowledge API/storage/ref/snapshot contract in M6-KNOWLEDGE.md stays authoritative except kind now accepts `goal | constraint | definition | method | case`. Existing records remain unchanged. Existing title/content/source/date limits, draft->confirmed, editing->draft, retirement, version conflicts, exact business identity/currency and investigation-cutoff applicability remain. Management appears as an independent Knowledge view within /agent, with current bound scope visible, search/type/status filter, list/detail/editor and explicit loading. No current scope: honest bind-new-conversation guidance, not a fake empty library. Old chat Knowledge panel becomes compact selection plus link to management (reuse same state; do not keep two independent editors/stores). No auto load or session creation merely by opening views.

## New resources: memories and skills

Authenticated base `/api/agent/library/:collection`, collection exactly `memories` or `skills`.

```ts
interface LibraryScope {sourceAccount:string;marketId:string;asin:string;displayCurrency:DisplayCurrency}
interface LibraryEntry {
 id:string; version:number; title:string; summary:string; content:string; source:string;
 scope:LibraryScope|null; status:'draft'|'active'|'retired';
 createdAt:string; updatedAt:string; activatedAt:string|null;
}
interface LibraryWrite {title:string;summary:string;content:string;source:string}
interface LibraryRef {id:string;version:number}
interface LibraryList {items:LibraryEntry[]}
```

Memory scope: `null` means explicitly chosen workspace-wide manual memory, not cross-user isolation; non-null means exact business identity taken by host from an existing session. Skills are always workspace-wide text-only procedures, `scope:null`. No arbitrary scope objects accepted. Scope is immutable after creation. User-entered source is not verified evidence. No dates/expiry automation in this memory/skill increment; user retires obsolete items. Existing knowledge validity dates still apply.

Limits: title 1..100, summary 0..300, source 1..300 trimmed characters. Content is 1..8000 for memories and roles, and 1..60000 for text Skills (user-authorized local complete-SOP increment). Creation and editing use the collection-specific limit; no truncation. The frontend edit validation and textarea use the same per-collection values. 200 distinct IDs per collection; no silent list truncation. Retain revisions internally. JSON file `memories.json` / `skills.json` in existing Agent private directory, atomic writes via existing storage. Read must not create file, corrupt file must not be overwritten with empty state.
The long-Skill increment changes storage/manual editing/selection and transport capacity only. Message text remains capped at 32000; selected Skill text is separately composed before the existing context estimate, preserved in the exact message snapshot, and does not expand tools. Existing AI draft authoring keeps its 8000-character context/candidate and 24000-character combined-input limits: this increment does not authorize paid long-form refinement or silently shorten a long Skill for that endpoint. Runtime activation and actual import are recorded only in PROGRESS.md.

Endpoints:
- GET base => 200 LibraryList with latest versions (all scopes/statuses for explicit management in this single-workspace app). List response contains content, so explicit user Load only. No model call.
- POST base body LibraryWrite + `scopeMode:'workspace'|'business'` and optional `sessionId:string`. Memories: workspace requires no sessionId; business requires existing session with bound scope (derive exact scope on server), reject while that session busy/importing. Skills: workspace only, no sessionId. =>201 draft version1.
- PUT base/:id body LibraryWrite + `{version:number}` =>200 next draft, activatedAt null, scope unchanged. Cannot change collection/scope.
- POST base/:id/activate body `{version:number}` =>200 next active; draft only. Memory UI labels explicit Confirm; Skill UI labels Enable. Does not auto-select.
- POST base/:id/retire body `{version:number}` =>200 next retired; draft or active only. Memory UI labels Invalidate; Skill UI labels Disable. Re-enable by Edit->Save draft->Activate; history remains.
- Invalid fields/versions/collection inputs400 invalidInput. Missing id404 libraryNotFound. Stale version409 libraryVersionConflict. Invalid transition409 libraryStateConflict. Limit409 libraryLimit. Missing business session scope409 libraryScopeRequired. Wrong-scope/stale/inactive selected ref409 librarySelectionInvalid (missing ID404 libraryNotFound). Existing auth errors unchanged. All mutations retain latest-version compare, no unknown-result automatic retry.

## Send and immutable history

Existing POST `/sessions/:id/messages` adds optional `memoryRefs:LibraryRef[]` (max5) and `skillRefs:LibraryRef[]` (max3), absent means[]. Exact unique IDs/positive versions, latest active revision only. Workspace entries selectable in ordinary or bound conversations; business memories require same sourceAccount/marketId/asin/displayCurrency; skills always workspace. Validate before start and revalidate immediately before saving/runner call; do not silently drop or replace stale selections. Existing knowledgeRefs/researchIds/images unchanged.

User Message adds optional `memories:LibraryEntry[]`, `skills:LibraryEntry[]` immutable snapshots. Legacy absent=>[]; original visible text unchanged. No new stream frame needed. Pass only selected snapshots through actual Pi run path, compose user prompt BEFORE preflight compaction estimate. A small per-turn marker says current selections (including empty) supersede use of historical library selections; old sent content may remain in history/summary. User-confirmed memory is not observed business fact; Skill is user-selected procedure subordinate to system/tool scope and does not enable executables/tools. Include id/version attribution guidance. Probe gets neither new resources nor markers; SDK personal resources/skills loader stays disabled. A workspace memory selected in conversation A must not appear in B unless explicitly selected; historic snapshots in A remain after retirement.

Health adds `libraryManagement:true` and `textSkills:true`; capability flags prove code registration only, not model quality or connectivity.

## Frontend contract and presentation

Only /agent, not /agent/settings styling/ERP. Refine neutral palette: soft gray rail, white reading surface, muted blue accent, consistent borders/spacing/icons/buttons/hover/focus/state colors. Avoid large dark blocks. Add clear chat status `ordinary chat / business scope bound` with explicit scope action; bound does NOT mean live database connectivity proven.

Within /agent sidebar add Chat, Knowledge, Memory, Skills management views (no new router required). Do not unmount chat/session/composer merely when switching management views or lose draft/stream state. Compact sidebar navigation and list/detail management consistent with chat. Mobile panels scroll in normal flow, never assume a fixed composer height. No automatic save/discard when changing view; unsaved form remains unless explicit cancel/reset or context switch with clear handling.

Knowledge management uses existing state/API with extended kinds; filters local. Memory management has read-only current conversation compaction metadata (count/lastAt/tokensBefore from existing Conversation) clearly labeled lossy session summary state, not editable persistent memory; separate manually maintained memory CRUD. Show memory scope/source/status/version and honest no-session/unbound state. Skills management shows text-only explicit usage boundary and full editable procedure. No fake seeded records/counters/buttons.

Chat tool surface offers compact selectors for confirmed applicable knowledge, active compatible memories and enabled skills; explicit Load, no fetch on panel open/session switch. Management may list all memories; session selector filters exact scope. If no conversation yet, workspace memories/skills can be selected for first Send without creating a session just to list. Captured refs flow through existing session creation/send. Show selected counts and clear only at accepted start; retain on pre-start error. Reset selections on actual session/scope change, not switching views. Edit/activate/retire invalidates selection for that ID, never selects automatically. Concurrency: disable conflicting user actions during mutations, cancel/discard late loads using existing epoch pattern; unknown mutation result offers explicit reload. Server remains final authority.

History shows expandable exact memory/skill snapshot and versions with source, not latest library content. Existing knowledge snapshots stay. All new strings bilingual. Dependencies/lockfiles unchanged. Preserve images/research/knowledge/advice/evidence/compaction/model/scope candidates/Markdown/HTML preview/stop.

## Focused acceptance

B1 Store: create->draft->activate->edit draft->reactivate->retire, stale writes do not mutate; exact stored revisions retained. Empty read creates no files.
B2 Scope: memory A UK/ASIN X/GBP cannot send in DE or EUR; workspace memory can be explicitly selected in either; skills cannot accept business scope. Knowledge existing kinds still work, new kinds preserve date/version gates.
B3 Send: max refs/duplicate/stale/inactive/wrong scope fail before accepted start; immutable snapshots persist. Example active memory v2 selected, later edited v3 => old message keeps v2 and next v2 send fails. Recheck protects prepare->mutation->send.
B4 Actual Pi offline fixture: only explicit selected text enters request, tools unchanged, ordinary chat can use workspace memory/skill but no business tools, unselected B isolated, probe isolated, marker included in compaction input.
B5 HTTP: new routes authenticated, persisted CRUD and errors use agreed envelopes/status, real session message path wired; no management calls runner/business API except business scope derived from saved session.
F1 Independent management views and honest states, functional CRUD and selectors/history wired, exact bilingual enums/errors.
F2 No background resource calls, drafts preserved across workspace views, selected-only send/reset/error behavior.
F3 One production build (includes typecheck), test typecheck only if formal tests changed and not already covered; new library suite plus directly affected knowledge/chat/workspace suites. Backend only relevant new tests and existing M6/M1/M2 subset if actual changed paths warrant; no broad defensive/full-site suites, no browser/model/network acceptance claims.

Coordinator reads source/wiring and actual logs once. Maximum two return rounds for concrete defects, no extra review agents. Stop after required checks pass. Runtime activation not part of implementation; report source vs active service separately.

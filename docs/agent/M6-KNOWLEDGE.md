# M6 increment: confirmed operating goals and constraints

Local implementation only. Parent owns agent/** and docs/**; authorized Claude frontend owns only relevant frontend/** files. No Git, browser, real model/MCP calls, collection, server changes, dependency upgrades or unrelated testing. M7 and external MCP are deferred. Preserve existing Agent layout and parallel erp-next work.

## Product scope

First M6 slice: manually maintained goal/constraint records for an exact business identity (sourceAccount, marketId, asin, displayCurrency). No global/shop-wide rules yet; no automatic learning, decision-review ledger, vector search, new model tool or business writes. Store only under private/agent/knowledge.json, created on first explicit mutation. Existing conversation scopes and four tools stay unchanged.

All endpoints are rooted at an existing conversation with a bound businessScope. Ordinary chats return 409 knowledgeScopeRequired. Frontend can explicitly create an empty session from an already user-confirmed bound draft using the existing create endpoint; opening the panel must not create sessions or fetch business options. The host takes identity from the session; request bodies do not include scope. Knowledge can be reused across sessions only with identical sourceAccount/marketId/asin/displayCurrency. endDate is not identity: it selects applicability within an inclusive validFrom/validTo interval. Date interpretation is the investigation cutoff, NOT today's date. Do not infer compatibility across currencies or shops.

## Wire contract

Browser prefix `/api/agent`; paths below omit it.

```ts
interface KnowledgeScope { sourceAccount:string; marketId:string; asin:string; displayCurrency:DisplayCurrency }
interface KnowledgeEntry {
 id:string; version:number; kind:'goal'|'constraint'; title:string; content:string; source:string;
 scope:KnowledgeScope; validFrom:string; validTo:string;
 status:'draft'|'confirmed'|'retired'; createdAt:string; updatedAt:string; confirmedAt:string|null;
}
interface KnowledgeWrite { kind:'goal'|'constraint'; title:string; content:string; source:string; validFrom:string; validTo:string }
interface KnowledgeSelection { id:string; version:number }
interface KnowledgeList { asOf:string; items:KnowledgeEntry[] }
```

- GET `/sessions/:id/knowledge` => KnowledgeList. Explicit load only; latest version of each item in same identity, including draft/retired/out-of-period items so user can manage them. asOf equals session.businessScope.endDate. Maximum 200 distinct knowledge IDs globally, no implicit truncation. Selectable iff confirmed and validFrom <= asOf <= validTo.
- POST `/sessions/:id/knowledge` body KnowledgeWrite => KnowledgeEntry (201). Create draft; does NOT confirm or send model.
- PUT `/sessions/:id/knowledge/:knowledgeId` body KnowledgeWrite + `{version:number}` => KnowledgeEntry (200). Update only current expected version, creates next version as draft, clears confirmedAt. Scope immutable. Retired entries may be revised into draft. Historical versions retained internally and prior message snapshots unchanged.
- POST `/sessions/:id/knowledge/:knowledgeId/confirm` body `{version:number}` => KnowledgeEntry (200). Explicit confirmation, draft only; creates next version confirmed, sets confirmedAt. Block (409 knowledgeConflict) if another confirmed entry of SAME kind + exact normalized trimmed title + same identity has overlapping inclusive dates. Do not claim semantic conflict detection for differently titled free text. User must edit dates/title or retire the other item; never silently pick a winner.
- POST `/sessions/:id/knowledge/:knowledgeId/retire` body `{version:number}` => KnowledgeEntry (200). Explicitly retire current draft/confirmed version, creates next version retired. No hard-delete endpoint, no automatic retries. Model never writes/confirms/retire records.
- All mutations reject when this session is running/importing (409 sessionBusy); current-version mismatch is409 knowledgeVersionConflict. Missing or foreign-scope ID404 knowledgeNotFound. Other invalid inputs400 invalidInput. Date shape strict YYYY-MM-DD, real date, validFrom<=validTo. Date bounds need not be <= today; future goals can be drafted but selection must match investigation cutoff. Title1..100 chars, content1..2000, source1..300, all trimmed. Nonempty source is a user-entered provenance description, NOT host-verified external evidence. No source URL fetching.
- POST `/sessions/:id/messages` adds optional `knowledgeRefs:KnowledgeSelection[]` default[]. At most5 unique IDs, exact latest confirmed versions, scope/date checked server-side before start. Stale/retired/out-of-period selection rejected (409 knowledgeSelectionInvalid), not silently dropped/refreshed; refresh the list and explicitly reselect. No scope means nonempty selection rejected. Existing text/images/researchIds unchanged.
- USER Message adds optional `knowledge:KnowledgeEntry[]` (absent=>[]). These are immutable exact snapshots of the versions actually selected for that message, not references to the latest library values. Show title/version/kind/source/confirmation/date and expandable content. Preserve optional typing for old fixtures. No Conversation-level knowledge list and no new stream frames.
- health adds operatingKnowledge:true; not proof of business acceptance.

## Frontend requirements

Compact `经营目标与约束` panel in existing Agent chat composer, no redesign/navigation changes. Explain: manual knowledge not business facts, exact scope/currency, validity evaluated at investigation cutoff, selected entries sent to current model only on message send, old sent material remains in history/summary. Editing/retiring affects future selection, does not erase sent history; start new conversation for full removal. Historical versions must not be presented as current constraints.

Require boundScope before loading/editing; tell ordinary-chat users to bind a new conversation. Show exact scope and cutoff. Explicit Load button; no auto fetch on open, project switch or session load. Creating a session as part of explicit Load/Create is allowed only with already confirmed bound draft. Form fields: kind goal/constraint, title, content, source, from/to. Save draft, separate explicit Confirm and Retire (confirmation controls), edit existing draft or confirmed item with original version. No fake backend data. Display 409 errors and offer explicit reload, no auto retry. After changes update the matching entry in current list, clear any now-stale selection for that id, do not auto-select freshly confirmed records.

At most5 checkboxes for confirmed applicable entries, disabled otherwise; no selections restored on session switch. Capture refs at Send, clear only on accepted start; keep on pre-start error, reset on scope/session change, abort/ignore stale load or mutation responses with existing epoch pattern. Disable conflicting send/session/scope actions while a mutation is pending. Pending writes aborted by UI can have unknown server outcome: do not auto-retry, explicit reload reconciles. No need to write optimistic fake history.

Keep existing research attachments, images, model/scope controls, stopping, evidence/advice, Markdown intact. Add zh-CN/en strings consistently. Add narrow offline tests for wire parsing/legacy fields, applicability/version selection and component/helper lifecycle as appropriate. Run frontend Agent subset, production/test typechecks, one build; do not run unrelated suites, browser or real backend/model calls. Report files, commands/results and unverified boundaries in English to parent.

## Backend prompt semantics

Only explicit selections enter the model user prompt, never full library or raw system instructions. Each bound-business turn includes a small host marker naming that turn's current selected records (possibly none), stating old knowledge in history is historical, not authorization/current constraints. Entries are user-confirmed intentions, not measured business facts or permission to override tools/security. Cite id/version; if selected contents conflict semantically or with current question, ask instead of silently choosing. Includes snapshots in input token estimation and compaction by composing prompt before existing preflight. Ordinary chat and connection probe receive no knowledge. Original visible user text stays unchanged.

## Acceptance boundary

Offline store/HTTP/Pi-request fixtures cover explicit confirmation, edit->draft, retirement, stale writes/selections, exact scope/currency/date, conflict, persisted versions/history, ordinary/probe isolation and no model call on maintenance. Real model quality, browser visual and deployment remain unverified. M6.3 decision review, other knowledge categories and broad scope rules remain deferred, not claimed complete.

## Local implementation receipt

Parent implemented backend store/session/routes/Pi prompt and six M6 checks; Agent syntax plus52/52 offline tests passed. Authorized Claude Sonnet (3c69ebbf-f420-43c1-89ef-80ad81f89404) implemented types/API/helpers/composable/panel/message snapshots/i18n and18 frontend checks. After fixing a real create-form reset failure, Agent199/199, production/test typechecks and one build passed (existing chunk warning only). Parent checked key API/lifecycle wiring without repeating frontend suites.

Fresh idle/process checks preceded local5091 replacement16836→1184 (background abdf3e6c-5d9f-4752-b7c2-4c3d0e5b974f). An initial timestamp guard rejected the operation because formatted time omitted fractional seconds; no process stopped until full creation time was read and matched. Health operatingKnowledge=true, revision2/channel1/model1/session1/running0 preserved; four Vite modules returned200. No real knowledge mutation/model/business query, browser, Git, server release, collection or unrelated service restart. Runtime flags/module200 are not visual or real-model acceptance. Full M6 categories/decision review remain pending; MCP/M7 deferred.

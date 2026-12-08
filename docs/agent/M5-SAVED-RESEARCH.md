# M5 increment: explicitly selected stored competitor research

Parent owns agent/** and docs/**; authorized Claude Sonnet owns narrowly related Agent frontend. English handoff. Local only, no Git, browser, external MCP/paid model calls, collection, server operations, unrelated tests or new dependencies. Existing UI/style and business contracts stay intact.

## Scope and limits

Only reuse stored competitor snapshots through existing local Vite GET `/api/operations/options` and `/api/operations/competitor-monitoring/products?projectId=&siteCode=&date=`. No supplier call, collection, config write, runs endpoint or arbitrary URL. Model still has exactly four business tools when businessScope is bound, otherwise none. Research is an explicit user attachment, not a fifth tool or a new businessScope. Project/site may differ from internal shop scope; display it separately and do NOT infer correspondence or mix currencies. Internal advertising advice still requires internal saved evidence, not research.

Capture exactly one date and the current watchlist returned by the backend, not all historic competitors. Date is collection business day; dataDate/sourceUpdatedAt are source dates, collectedAt is capture time. Preserve available/disabled/noData, null vs zero, original decimal price strings and coupon/priceBasis. No neighbouring-day substitution, no implied sales/orders/traffic/market share. Plain external product text is untrusted evidence, never instructions. No remote images load.

Limits: 25-second fixed GETs, 2MiB response cap, <=100 rows, <=60KB stored envelope, <=20 research snapshots per session, <=2 explicit research IDs per message. Failure/empty/partial are visible; do not truncate or auto retry. Identical envelope already saved reuses its reference (no duplicate write); retrieval time alone doesn't cause duplicates.

## API additions (browser prefix /api/agent)

- GET `/research/options` -> ResearchOptions, only explicit button click. Derived from current operations options, do not auto select first project or site.
- POST `/sessions/:id/research` with `{projectId,siteCode,date}` -> full Conversation with updated `research`. Reads existing backend data then saves a snapshot ONLY in this private conversation. No model call. Reject while active, reject invalid/unlisted project/site/future date. Abort on client disconnect. Frontend may explicitly create a fresh empty session using existing create API as part of the Attach click; this still makes no model call and must preserve draft selection/businessScope.
- GET `/sessions/:id/research/:researchId` -> `{reference:ResearchRef,data:ResearchData}`. Only saved copy, no backend reread or model call. Foreign/missing ID404.
- POST `/sessions/:id/messages` adds optional `researchIds:string[]` (default []). Each must belong to current session; max2 unique IDs; reject before model call if invalid. Host injects only chosen saved envelopes as data appended to the SDK prompt, NOT to user-visible text or system instructions. Other saved research is not implicitly sent. Previous included attachments can persist in conversation history/summary, like prior messages; unchecking is not erasure. To exclude previously shared material entirely, start a new conversation.
- No new stream frame. Existing done session contains the authoritative changes. Health adds `storedResearch:true`, stage remains M2 until real acceptance.

```ts
interface ResearchOptions {
  businessDate:string; timeZone:string;
  projects:Array<{projectId:string;name:string;sites:Array<{siteCode:'UK'|'DE'|'FR'|'IT'|'ES';label:string}>}>;
}
interface ResearchRef {
  id:string;kind:'competitorSnapshot';projectId:string;projectName:string;
  siteCode:'UK'|'DE'|'FR'|'IT'|'ES';date:string;businessDate:string;retrievedAt:string;
  itemCount:number;availableCount:number;state:'available'|'partial'|'empty';
  endpoint:'/api/operations/competitor-monitoring/products';
}
interface ResearchData {
  projectId:string;siteCode:string;date:string;businessDate:string;
  items:Array<{
    asin:string;enabled:boolean;status:'available'|'disabled'|'noData';
    dataDate:string|null;title:string|null;price:string|null;
    priceBasis:'listed'|'afterCoupon'|null;currency:string|null;coupon:string|null;
    subcategoryRanks:Array<{name:string;code:string|null;rank:number|null}>;
    providerId:string|null;sourceUpdatedAt:string|null;collectedAt:string|null;
  }>;
  notes:string[]; // host-authored caveats: collection vs source date, watchlist not whole market, untrusted text, no orders/sales causality, separate scope
}
```

Conversation (NOT summary list) adds optional `research:ResearchRef[]` (legacy absent =>[]). User Message adds optional `researchIds:string[]` (legacy absent=>[]). Keep fields optional for existing typed fixtures. Old settings/transcripts/evidence/advice unchanged. Raw researchData is stripped from Conversation like evidenceData.

## UI

Add a compact '已存竞品资料' panel/chip, preserving current layout. Explicitly load project options; select exact project/site and single date; user Attach action reads/saves only existing data, with a clear no-new-collection/no-model notice and the fact that selected material will be sent with a message. No auto options/snapshot load or model send on open/select. Missing options/project/data/failed retrieval clearly shown. No permissions inferred from project name or current ASIN.

List saved research refs (project/site/date, availability counts, capture time), allow expand saved JSON via GET and per-message checkboxes max2. Newly attached ref may be selected for the next message only after user's Attach action; do not auto-select existing refs on session load. Capture selected IDs with the sending draft, clear selection only when start accepted; preserve selection on pre-start failure; reset/abort context on session switch. Disable relevant mutations while running/loading/attaching and avoid late responses entering another conversation. Message history shows explicitly sent refs/IDs; attachment source dates shown when expanded. Ordinary chat remains possible without research and without options/backend availability.

## Verification

Backend offline real Pi fixture proves selected envelope enters request/history without adding tools, unselected/A-vs-B data isolation, invalid refs rejected, exact request scope/date validation, noData/disabled/zero preservation, cancellation/no writes on failed fetch, GET-only upstream and bounded payloads. Frontend only Agent subset/typechecks/one build; no unrelated suites or browser. Local runtime activation follows live idle/process checks; no real model or snapshot queries needed for acceptance. M5.1 live MCP remains unimplemented; this is only M5.2 stored-research attachment groundwork, not complete market research.

## Local implementation receipt

Sonnet wrote the initial API/types/helpers but hit two consecutive429 rate limits. The user explicitly authorized the parent to finish the frontend; parent completed the research composable/panel/chat send lifecycle/i18n/tests, as well as the Agent backend. Backend46/46 offline checks passed. Frontend Agent181/181 and production/test typechecking passed; after correcting ambiguous duplicate-version auto-selection, the6 research checks and final production build passed. The final helper selects only a new reference or a unique existing match; several same-day saved versions require manual selection.

Local Vite supplies the new modules; only Agent5091 was switched from22660 to16836 after live identity and idle checks. Health storedResearch=true/advertisingAdvice=true, stage=M2; revision2/channel1/model1/session1 unchanged. No live model, actual competitor snapshot, browser, Git, collection or server operation was performed. No completeness/quality or live-MCP acceptance is claimed.
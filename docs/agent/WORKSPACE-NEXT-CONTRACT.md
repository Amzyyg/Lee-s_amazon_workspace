# Agent Workspace Next — local integration contract

Status: implemented for the user-approved `docs/frontend-design/agent-next-prototype/` and activated in the LOCAL services on 2026-11-12 (the prototype directory was deleted on 2026-12-16). Exact checks, known baseline failures, preservation and activation evidence belong only to `PROGRESS.md`; this document is the interface contract, not a cloud deployment receipt. No cloud release, paid verification, automatic asset migration or mock production data.

## 1. Ownership and preservation

- Frontend owner: authorized Opus implementation session. Scope `frontend/src/views/agent/**`, Agent API/types and directly affected Agent tests. Preserve public `/agent` and `/agent/settings` compatibility, ERP links, authentication, API_BASE, image checks, cancellation, range consent, folders, history, methods, authoring, role and task capabilities. The APPROVED prototype is the visual baseline, not the previous production layout. No demo records, timers, keyword routing or prototype storage in production.
- Knowledge backend owner: separate bounded implementation of `agent/src/knowledge-base.mjs`, `agent/src/knowledge-base-routes.mjs`, `agent/tests/knowledge-base.test.mjs`. No writes to server/sessions/settings/other core modules. Coordinator wires it.
- Coordinator: all other backend runtime, tool gates, telemetry, session endpoints, integration, local activation, acceptance and status. One writer per path. No Git or dependencies added.
- Existing private stores and releases remain authoritative; no auto import, re-publish, legacy conversion or history rewrite. New reads must not create empty stores. Corruption is an explicit error, not empty data.

## 2. Workspace persistent preferences and summary

New authenticated endpoints, normal existing JSON errors/auth/Origin checks:

### `GET /api/agent/workspace`

```ts
interface WorkspacePreferences {
  revision: number;
  skillsEnabled: boolean; // missing file defaults true; already enabled assets are discoverable
  knowledgeEnabled: boolean; // missing file defaults false; explicit persistent enablement
}
interface ResourceCount { enabled: number; total: number }
interface SkillMetric {
  kind: 'package' | 'text'; id: string; title: string;
  calls: number; completed: number; failed: number; timeout: number;
  cancelled: number; interrupted: number;
}
interface WorkspaceMetrics {
  month: string; // YYYY-MM in Asia/Shanghai
  timeZone: 'Asia/Shanghai';
  coverage: 'recorded'; // only execution records actually present, not historical billing
  firstRecordedAt: string | null;
  calls: number; completed: number; failed: number; timeout: number;
  cancelled: number; interrupted: number;
  successRate: number | null; // fraction 0..1; completed/(completed+failed+timeout)
  skills: SkillMetric[];
}
interface WorkspaceView {
  preferences: WorkspacePreferences;
  counts: {
    conversations: number;
    packageSkills: ResourceCount; textSkills: ResourceCount;
    knowledgeLibraries: ResourceCount; productCards: ResourceCount;
    memories: ResourceCount; roles: ResourceCount;
    mcp: { configured: number; total: number; runtimeEnabled: false };
    models: ResourceCount;
  };
  metrics: WorkspaceMetrics;
}
```

`PUT /api/agent/workspace/preferences` accepts exactly `{revision,skillsEnabled,knowledgeEnabled}` and returns `WorkspacePreferences`. Stale revision →409 `workspaceConflict`. One new lazily created `workspace-preferences.json` store under the existing Agent directory. Do not use localStorage as the business source. Counts derive from real stores. Missing record history is labelled unrecorded, never fabricated backfill or success percentage.

The host enforces switches at request preparation and tool invocation. Opening/enabling Skills does not grant data access, script execution, MCP or delegation. Knowledge off blocks new document/card/memory/confirmed-knowledge retrieval and injection; Skill off blocks package/text-Skill discovery/read/use. Prior sent material may remain in immutable transcript/context; explicitly explain that switching off does not erase history.

## 3. Real automatic capability discovery

- Package Skills: all enabled runnable published packages are available, regardless of the previous separate `auto` presentation switch. Use existing host catalog, `skill_use`, `asset_read`, declared one-level collaboration and pinned versions. Do not add a separate routing-model call or client keyword matcher.
- Legacy text Skills: keep their existing ID/version/storage and management APIs. Expose enabled metadata and bounded `library_skill_use` text reads in the same normal model run; no forced conversion/import. The model chooses from real titles/summaries. Only active exact versions may be read, with explicit offset/count/total/more and existing shared resource budget.
- Applicable active memories/confirmed scoped knowledge may be discovered/read when Knowledge is on; exact existing business identity/currency/date rules stay. Never index scope-bound memories globally or infer product identities.
- Product cards remain the existing structured scoped store, visually under Knowledge Base. Document vector search is a separate source type, not fabricated business evidence.
- User-sent runtime options remain supported for legacy/manual flows, but cannot override a disabled host switch. Automatic new questions start a fresh task without forcing the previous main Skill; existing manual continuation and historical tasks remain. Text-Skill IDs do not enter package-only TaskStore.skills. Role skills/child white lists, default delegation off, shared budgets, cancellation and side-effect-free business queries remain unchanged.

## 4. Execution, timeline and context provenance

Existing `tool` NDJSON frame keeps `type:'tool',name,phase:'start'|'end'`. Optional additive fields:

```ts
interface ToolTrace {
  callId: string; name: string;
  status: 'running'|'completed'|'failed'|'cancelled';
  startedAt: string; endedAt: string|null; elapsedMs: number|null;
  error: string|null; // bounded public message, no secrets/raw upstream body
}
// tool frame may add: callId, status, startedAt, endedAt, elapsedMs, error
interface UsedSkill {
  id: string; version: number; title: string;
  kind: 'package'|'text'; producer: string;
}
interface KnowledgeSource {
  id: string; documentId: string; documentVersion: number;
  libraryId: string; title: string; chunkIndex: number;
  text: string; score: number;
}
interface MessageExecution {
  runId: string; startedAt: string; endedAt: string|null; elapsedMs: number|null;
  status: 'running'|'completed'|'failed'|'timeout'|'cancelled'|'interrupted';
  model: {channelId:string;modelId:string;thinkingLevel:string};
  tools: ToolTrace[]; skills: UsedSkill[]; knowledgeSources: KnowledgeSource[];
}
```

Assistant `Message.execution?: MessageExecution` is a saved real execution snapshot, including failed/cancelled runs with no final text. Existing messages without it show `未记录`, not 0ms. Assistant `replyTo?:string` links the user message. User timestamps remain send timestamps; a user-message duration is not invented. `start` frame may add `runId,startedAt` (original sessionId retained). New optional frame:

```ts
{type:'retrieval', query:string, sources:KnowledgeSource[]}
```

Source snippets are selected local document evidence, not business `EvidenceRef` IDs. Preserve original business evidence/coverage and child-text isolation. Live and saved timeline use the same actual tool IDs. Elapsed values come from host timing, not frontend canned timers. Model-provider thinking is displayed only when returned; do not synthesize private reasoning.

`usage.context` retains all existing SDK-estimate fields and invalidation rules. Optional `breakdown`:

```ts
{
  basis:'host-estimate';
  system:number; conversation:number; tools:number; knowledge:number; total:number;
  complete:boolean; note:string;
}
```

It derives from actual host prompt/tools/current context content, with source classification and a disclosed character-token estimate. Four parts sum to its own total. It is not supplier billing or an exact split of SDK `used`; keep the SDK total separate. Unknown/image/unattributable components are disclosed via `complete:false` and note. No synthetic percentages when context is unavailable.

Metrics derive from persisted `Message.execution`, deduplicating `(runId,kind,id,version,producer)`. Calls count recorded Skill activations (including eligible archived history), not conversation turns. Matching/listing alone is not a Skill invocation. Technical completion rate does not measure answer correctness; historical messages without execution metadata are not backfilled. New supplementary fields are optional for old fixtures and records, but validate strictly when present.

## 5. Conversation actions

- Existing stream request `/sessions/:id/messages` may add `rerunOf?:string` (original user-message ID). Host validates this message belongs to the same session and uses its stored question/images with current explicit selections/gates. A new linked turn is appended; old messages/SDK entries/graphs/evidence are not rewritten. User message stores `rerunOf`; assistant stores `replyTo`. UI can present this as regeneration/history with clear current-model/current-switch semantics.
- `PUT /api/agent/sessions/:sid/messages/:mid/feedback` accepts `{rating:'helpful'|'unhelpful'|null,note:string,expectedUpdatedAt?:string|null}` (note≤4000) for an assistant message, rejects while running. Returns the updated `Conversation`. Saved `Message.feedback?:{rating,note,updatedAt}`. Compare expectedUpdatedAt when supplied. This does not auto-edit knowledge or Skills; existing richer task feedback APIs remain.
- `DELETE /api/agent/sessions/:sid` accepts `{}`; idle only. Return `{deleted:true,archived:true}` after moving the existing session record into a private archive, not erasing its bytes. No model or business call. UI explicitly confirms removal from the active list and explains local archival. Existing folders/rename/move APIs stay.

## 6. Knowledge Base backend — exact bounded interface

New module exports:

```js
export class KnowledgeBaseStore {
  constructor(directory, {fetch: fetchImpl} = {}) // default fetch at execution time only
  overview() // KnowledgeBaseView, no private values/document bodies/vectors
  document(id) // {document: KnowledgeDocument & {content:string}}
  saveLibrary(input, id = null) // KnowledgeBaseView
  deleteLibrary(id, input) // KnowledgeBaseView; empty library only
  saveDocument(input, id = null) // KnowledgeBaseView
  deleteDocument(id, input) // KnowledgeBaseView; retire, preserve original text/version
  saveEmbedding(input) // KnowledgeBaseView, never calls provider
  startReindex(input) // KnowledgeBaseView, starts explicit bounded background job
  cancelReindex() // KnowledgeBaseView, abort actual transport, no automatic resume
  async search(input, {signal} = {}) // KnowledgeSearchResult; exact actual vectors
  async whenIdle() // bounded test/shutdown convergence
  close() // abort outstanding indexing; no store mutation just for reading
}
export async function knowledgeBaseRoutes({pathname,method,req,res,body,json,knowledgeBase})
// returns true when handled, false otherwise; inherits server authentication
```

Coordinator constructs `new KnowledgeBaseStore(directory,{fetch:knowledgeFetch})`, wires routes after authentication and exposes it to SessionStore; delegate does NOT edit core files.

### Public types

```ts
interface KnowledgeLibrary {
  id:string; name:string; description:string; enabled:boolean;
  createdAt:string; updatedAt:string;
}
interface KnowledgeDocument {
  id:string; libraryId:string; version:number; name:string;
  characters:number; sha256:string; createdAt:string; updatedAt:string;
  status:'pending'|'ready'|'stale'|'retired';
  chunkCount:number;
}
interface EmbeddingConfig {
  enabled:boolean; baseUrl:string; modelId:string; dimensions:number|null;
  hasKey:boolean; configured:boolean;
}
interface KnowledgeIndex {
  status:'unconfigured'|'needs-rebuild'|'indexing'|'ready'|'failed'|'cancelled'|'interrupted';
  jobId:string|null; completed:number; total:number;
  indexedAt:string|null; modelId:string|null; dimensions:number|null;
  error:{code:string;message:string}|null;
}
interface KnowledgeBaseView {
  revision:number; libraries:KnowledgeLibrary[]; documents:KnowledgeDocument[];
  embedding:EmbeddingConfig; index:KnowledgeIndex;
  supportedExtensions:string[];
  limits:{maxDocuments:number;maxDocumentCharacters:number;maxTotalCharacters:number};
}
interface KnowledgeSearchResult {
  query:string; semantic:true; modelId:string; dimensions:number; indexedAt:string;
  items:KnowledgeSource[];
}
```

All IDs generated UUIDs. Dates ISO. `KnowledgeSource.score` is actual finite cosine similarity, not an invented confidence percentage. No records/configured model means empty catalog and unconfigured state, not demo entries. Library/document mutations and embedding writes use the current top-level `revision`; stale revision409 `knowledgeBaseConflict`. Do not silently truncate lists or content.

### Routes and request bodies

- `GET /api/agent/knowledge-base` → KnowledgeBaseView.
- `POST /knowledge-base/libraries` and `PUT /knowledge-base/libraries/:id` → `{revision,name,description,enabled}` → updated KnowledgeBaseView.
- `DELETE /knowledge-base/libraries/:id` → `{revision}` → updated view; only if no non-retired documents.
- `POST /knowledge-base/documents` and `PUT /knowledge-base/documents/:id` → `{revision,libraryId,name,content}` → updated view. Body limit3MiB.
- `GET /knowledge-base/documents/:id` → `{document:{...metadata,content}}`.
- `DELETE /knowledge-base/documents/:id` → `{revision}` → updated view; retire, never erase prior content/history.
- `PUT /knowledge-base/embedding` → `{revision,enabled,baseUrl,modelId,dimensions:number|null,apiKey?:string}` → updated view. Empty/absent key retains only when endpoint is unchanged; endpoint change requires fresh key. Only fixed `hasKey` is returned.
- `POST /knowledge-base/reindex` → `{revision,confirmed:true}` →202 updated view while the explicit job runs; `GET` polls progress without side effects. Refuse duplicate job409. Do not retry failed paid calls automatically.
- `POST /knowledge-base/reindex/cancel` → `{}` → updated view; abort current job and preserve prior published index.
- `POST /knowledge-base/search` → `{query,limit?:number,confirmed:true}` → KnowledgeSearchResult. Manual query is potentially paid and explicit. Runtime invokes the same method only when the knowledge capability is enabled for a user-sent run.

### Storage, ingestion and actual embedding

- New stores under the provided existing Agent directory only (for example knowledge-base.json, knowledge-index.json, knowledge-index-state.json). Keep private key separate from public projection; no raw key, vector array or document body in overview/logs/errors. Reads create no files. Use existing storage atomic-write helpers, fail on corruption.
- Ingestion supports UTF-8 text `.md,.txt,.csv,.json,.mmd`, up to200 live documents,120000 characters/document,2000000 total characters. Reject path traversal, binary/NUL/invalid text and unsupported PDF/Office types explicitly; do NOT pretend to parse them or add a dependency. Frontend advertises actual supportedExtensions rather than prototype examples.
- Chunk deterministically, about1000 characters with100 overlap; bound total chunks≤2500 and batch≤16. Retain original text/version/hash; updates invalidate old chunks. No silent cut or synthetic document count.
- Actual OpenAI-compatible `/embeddings` adapter: HTTPS except explicit loopback HTTP; normalize full endpoint/base URL; disallow userinfo/query/fragment, use redirect:error, bounded response and request timeout, AbortSignal, no retry/fallback. POST model/input/encoding_format:'float'; validate indexed response order, finite vectors, consistent dimensions, no missing/duplicate rows. Configured dimensions are an expected output size; do not silently crop vectors.
- Index into a staged in-memory generation, publish atomically only after all chunks succeed and source/config fingerprints still match. Failed/cancelled/interrupted jobs retain prior published bytes but do not permit search until a successful rebuild. Busy edits may return409. Library enablement is a retrieval-time filter and alone does not require re-embedding. Source identity/name/version/library assignment/content/retirement and config/model/dimension changes invalidate compatibility. Restarted indexing is interrupted, never auto-resumed.
- Search: one actual query embedding, cosine against a ready compatible generation, enabled/non-retired/current-document-version only; bounded topK1..12. Reject missing/unready/incompatible index before transport, then recheck readiness/fingerprints/generation/library gates after await. Post-transport refusal states that the query embedding request already completed; it must not claim no paid call. Closing the store aborts indexing and outstanding query transports. No keyword fallback, fake scores or business API calls.
- Verification uses temporary directories and injected fake fetch; never reads project private data or calls a real provider. Cover no-create reads, stale writes, binary/extension limits, model/endpoint secret retention, real HTTP payload shape, index invalidation, malformed embeddings, cancellation, disabled libraries, exact current-version citations and no partial publication.

## 7. Frontend coverage and acceptance

Use the approved prototype's shell, proportions, information hierarchy, table treatment, package editor and card-style settings. Preserve all actual existing lower-frequency capabilities through well-named secondary sections, not additional primary nav clutter. Product cards, scoped confirmed knowledge and long-term memory stay separate stores under Knowledge Base; methods/guides become secondary Skill resources while their existing editor/history and AI candidate flows remain reachable.

Counts/metrics/timestamps come only from these endpoints. Do not mount the static prototype into production. No invented seed data, model prices, latency, connection success, uploaded PDFs or MMD rendering promises. Keep no-configuration, not-loaded, empty, failure, stale version, busy, interrupted and dirty states. Business-data consent stays explicit and separate from Skill/Knowledge switches.

Browser acceptance uses actual production Vue components with isolated synthetic transport where real login/writes/paid calls are unavailable. Fixture must never fall back to real `/api/` and must be excluded from production entrypoints. Coordinator handles local service activation only after source/test/browser checks and fresh idle/config-preservation checks. All real provider calls remain unperformed unless separately authorized. Source completion, local activation, browser samples and user business/model acceptance are reported separately.

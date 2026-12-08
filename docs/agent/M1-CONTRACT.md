# M1 model settings and conversation contract

Implementation contract for the independent local Agent service and workbench UI. This document is deliberately English for the authorized frontend handoff. Current progress remains in PROGRESS.md. No business-data tools, MCP or server deployment in M1.

## Current extension

The user's follow-up adds explicit model discovery, source-labelled parameter recommendations and image input. See [M1-MODELS-IMAGES.md](./M1-MODELS-IMAGES.md), which supersedes the original text-only/manual-ID-only restrictions below. Existing protocol, selection, key masking and no-automatic-call semantics remain.

## Transport

- Browser prefix: `/api/agent`. Vite forwards this prefix to the independent loopback service (default `127.0.0.1:5091`) using an internal server-only key. Parent implements Vite proxy/auth, delegate must not edit vite.config.ts.
- Ordinary responses are JSON. Errors: `{title: string, detail: string}` with 400 invalid input, 401 unauthorized, 404 not found, 409 revision/session busy, 503 unavailable. Never render provider raw exceptions or secrets.
- POST message response is `application/x-ndjson`, one JSON object per line; consume partial chunks and the final buffered line. No automatic write/message retries. Closing a message stream cancels its run; explicit stop also available.
- Settings/session reads never call a provider. Save never tests a provider. Explicit test and send are the only model-call entrypoints.

## Types

```ts
type Protocol = 'openai-completions' | 'openai-responses' | 'anthropic-messages';
type Thinking = 'auto' | 'off' | 'minimal' | 'low' | 'medium' | 'high' | 'xhigh' | 'max';
type ReasoningMode = 'none' | 'effort' | 'deepseek' | 'budget' | 'adaptive';
interface AgentModel {
  id: string; // provider's actual model identifier, unique inside its channel
  name: string;
  enabled: boolean;
  reasoningMode: ReasoningMode;
  thinkingLevels: Thinking[]; // must include auto; mode-specific allowed choices
  contextWindow: number; // explicit operational/model context capacity
  maxTokens: number; // output limit, not a monetary budget
}
interface Channel {
  id: string; // UUID; client generates crypto.randomUUID() for a new channel
  name: string;
  baseUrl: string; // https base, or http loopback for local models; a full known endpoint is normalized
  protocol: Protocol;
  enabled: boolean;
  models: AgentModel[];
  hasKey: boolean; // read-only projection
  maskedKey: string | null; // fixed mask, never raw key or secret suffix
}
interface Selection { channelId: string; modelId: string; thinkingLevel: Thinking }
interface Settings {
  revision: number;
  channels: Channel[];
  defaultSelection: Selection | null;
}
interface Message { id: string; role: 'user' | 'assistant'; text: string; thinking: string; timestamp: string }
interface Conversation {
  id: string; title: string; selection: Selection; state: 'idle' | 'running';
  createdAt: string; updatedAt: string; messages: Message[];
  lastError: {code: string; message: string} | null;
}
```

Reasoning capability is configured, not claimed as automatically verified. Allowed modes: completions none/effort/deepseek; responses none/effort; anthropic none/budget/adaptive. Allowed levels: none `[auto]`; effort `[auto,off,minimal,low,medium,high,xhigh]`; deepseek `[auto,off,low,medium,high]`; budget `[auto,off,low,medium,high]`; adaptive `[auto,off,low,medium,high,xhigh,max]`. User selects the actual supported subset; unknown capability defaults to none/auto. API rejects invalid combinations rather than silently clamping. Exact provider mappings are documented by the parent after SDK verification.

## Settings endpoints

- GET `/settings` -> Settings. Empty configuration is revision 0, channels [], defaultSelection null.
- PUT `/settings` body `{revision, channels, defaultSelection}` -> Settings. Each channel sends id/name/baseUrl/protocol/enabled/models plus optional `apiKey`. Omitted or empty apiKey on an existing channel preserves the stored key. New channels require a nonblank key. hasKey/maskedKey are output-only and should be omitted on writes. Removed channels are deleted from this configuration; confirmation in UI. This does not delete old conversation history. Disabled/deleted defaults must be explicitly replaced or cleared. Existing conversations keep their original selection and show unavailable until changed; no silent fallback.
- POST `/test` body `{selection}` -> `{ok:true, text:string, elapsedMs:number, toolCallVerified:boolean}`. Uses SAVED configuration only, performs a bounded real probe including a harmless test tool. No automatic fallback; failure is an error response. UI labels this as a real model request, not free metadata inspection. Disable repeated clicks while pending.

No automatic model-list discovery in M1: models are manually entered. No monetary budget, daily cap or pricing UI. Channel/model enable toggles, edits and deletes are supported through a settings save. Global default affects NEW conversations only.

## Conversation endpoints

- GET `/sessions` -> `{sessions: Array<Omit<Conversation,'messages'>>}` sorted newest first.
- POST `/sessions` body `{selection?: Selection}` -> Conversation, using default when omitted; no model request.
- GET `/sessions/:id` -> Conversation.
- PATCH `/sessions/:id` body `{selection}` -> Conversation, only when idle. Same-history model switches allowed; M1 supplies text conversation across provider boundaries, strips opaque thinking signatures when required by SDK.
- POST `/sessions/:id/messages` body `{text:string}` -> NDJSON. Nonblank, bounded text. Only one active request per conversation. Settings selection frozen for the run.
- POST `/sessions/:id/stop` body `{}` -> `{ok:true}`. Cancels run, no replay or provider fallback.

Stream frames:
```ts
{type:'start', sessionId:string}
{type:'delta', text:string}
{type:'thinking', text:string} // only actual provider-returned content, may not appear
{type:'tool', name:string, phase:'start'|'end'} // only harmless runtime tools in M1
{type:'done', session:Conversation} // authoritative final transcript, including partial result/error
{type:'error', code:string, message:string} // no raw exceptions; followed by done when persisted
```

During a run, disable selection changes or clearly keep them for after completion; no mid-run silent mutation. Stop must use its own request controller, not the cancelled message controller. Switch conversation/unmount aborts the active stream and ignores stale events. Do not duplicate final assistant text by appending done.session to streamed deltas: replace with final transcript.

## UI scope (Sonnet owns design and implementation)

Two focused pages using existing Vue/Element Plus ERP style:
- Agent model settings `/agent/settings`, route name `agent-settings`, navigation under the existing platform/data-services group. Link to/from conversation page. Keep translation/JEV settings untouched.
- Basic Agent conversation `/agent`, route name `agent-chat`, navigation under operating analysis or operations. Include conversation history, new conversation, channel/model/thinking selectors, plain text safe rendering (no untrusted HTML), streamed response and stop. Explicitly show that M1 has no sales/ads/inventory access yet.

Model form includes contextWindow/maxTokens with editable conservative initial values clearly labelled as configuration, not detected vendor limits. Suggested initial form values 32768/4096, reasoning none, levels [auto]. No server calls on selection alone except explicit saving of an idle conversation selection. UI errors should explain unavailable service/configuration, not render fake model data.

Do not modify global layout, existing business pages, frontend dependencies, existing model credentials or private files. Parent owns the service, Vite proxy, runtime lifecycle, project progress/maps and handoff. Delegate owns frontend types/API adapters/views/router/nav/i18n and only necessary focused frontend checks.

## Implemented limits and reasoning mapping

- Local service port 5091; private/agent/runtime.json holds its independent internal key, models.json is created on first save, sessions/*.json holds private transcripts and SDK entries. No database or legacy model-settings dependency.
- Message limit 32000 characters. Ordinary runs use the per-send runLimits snapshot (default maxBusinessReads 60 / maxModelSteps 32 / timeoutSeconds 600; each field may be null to disable that application-level limit, see [RUN-LIMITS-CONTRACT.md](./RUN-LIMITS-CONTRACT.md)); probe keeps 60 seconds/max 4 steps and AI draft authoring keeps 60 seconds/max 1 step regardless of runLimits. No monetary budget, automatic provider fallback or automatic retries. Automatic compaction is enabled (see the progress source); context overflow stays an explicit provider failure rather than silently deleting history.
- auto removes explicit reasoning fields; effort sends reasoning_effort (completions) or reasoning.effort (responses), off maps to none. DeepSeek mode adds thinking.type enabled/disabled and effort when enabled. Anthropic adaptive uses thinking.type adaptive and output_config.effort; budget maps low/medium/high to 25/50/75 percent of configured maxTokens, at least1024 with answer headroom; budget mode requires maxTokens>=2048 when enabled. These are application mappings, not discovered provider capabilities.
- Normal conversation tools are empty; only explicit test registers agent_connection_probe. Resource discovery is replaced with an empty allowlisted loader; no personal Pi settings, project instructions, shell, coding tools or MCP are loaded. SDK price placeholders are not exposed as real zero costs.
- Model URLs normalize known full endpoints. Anthropic base removes trailing /v1 because its SDK appends /v1/messages; OpenAI keeps /v1. Local HTTP loopback addresses are allowed, other endpoints require HTTPS.
- Frontend/source and offline adapter checks do not certify user gateways. Actual API keys are still absent; browser and paid-provider acceptance were not performed.

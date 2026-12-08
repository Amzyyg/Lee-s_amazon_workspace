# M4 local advertising advice contract

This increment adds evidence-linked, read-only advertising advice to the existing chat. It does not accept M3 real-model quality, grant advertising writes, add a fifth tool, call a real model during development, or publish a server. Parent owns agent/** and docs/**. Claude Sonnet owns the narrowly related frontend files. All delegate communication is English. No Git, browser, paid calls, private config or unrelated suites in this increment.

## Existing boundaries

Four tools remain: business_asin_overview, business_sales_windows, business_inventory, business_advertising. The host injects the immutable conversation scope. Advertising drill identity comes from saved evidence. Existing diagnostics DTO identity.key is opaque and exact; keywordId and targetId are different namespaces, and the actual adType is not `all`. Source currency/null, coverage, shared ASIN, provisional attribution and pagination stay authoritative.

The current read API does NOT provide current bid/budget, budget exhaustion, target margin/breakeven ACoS or protected-keyword policy. Never invent these or exact adjustment amounts. This feature captures model advice, not a deterministic decision engine or proof of causality.

## Model output (host parses after a successful, completed run)

For a concrete advertising recommendation, the bound-session method asks the model to finish its ordinary Chinese explanation with one fenced block:

```agent-advice
{"version":1,"items":[{"kind":"observe","evidenceId":"saved-reference-id","objectKey":"exact-child-identity-key","contextEvidenceIds":[],"title":"Continue observing this target","reason":"Describe observed facts and why this is only a candidate","risks":["Attribution is not mature"],"recheck":["Review the same window after attribution matures"]}]}
```

- At most one block, 1..8 items, max 32768 block characters.
- Kinds: `negative`, `bid`, `budget`, `observe`, `isolate`, `scale`.
- Primary evidence must be this conversation's saved `business_advertising` result. objectKey must match exactly one child identity in that evidence. No decoding, lowercasing or merging by display name.
- Applicable object level: negative=searchTerm; bid=target; budget=campaign; observe=all four; isolate=target/searchTerm; scale=campaign/adGroup/target.
- contextEvidenceIds is optional (default []), max3, same-conversation/scope saved references only; model should cite sales/profit/inventory evidence when claiming a margin/stock-supported action.
- title 1..120 chars, reason 1..1500, risks/recheck each 1..5 nonempty strings max500 chars.
- Host validates the complete batch atomically. Invalid/unknown/foreign references or malformed blocks produce no accepted cards and keep the original text with a visible adviceIssue. There is no retry or secondary model call.
- Successful parsing removes only that metadata block from the final displayed transcript; original model SDK entries keep the exact answer. Normal narrative is retained. No card is accepted from failed/cancelled/output-limited runs.

## Additive Message fields (no new HTTP endpoint/frame)

Assistant `Message` adds optional `advice: AdvertisingAdvice[]` (old absent => []), `adviceIssue: {code:string,message:string}|null` (old absent => null). They are attached in the authoritative done session and on later GET. The streaming frames are unchanged. No advice is promoted from partial deltas.

```ts
interface AdvertisingAdvice {
  id: string; // host UUID
  kind: 'negative'|'bid'|'budget'|'observe'|'isolate'|'scale';
  status: 'pendingReview'; // ALWAYS, no execute/approved button
  evidenceId: string;
  contextEvidenceIds: string[];
  objectKey: string;
  identity: {
    level:'campaign'|'adGroup'|'target'|'searchTerm';key:string;
    sourceAccount:string;marketId:string;adType:'SP'|'SB'|'SD';
    campaignId:string|null;adGroupId:string|null;targetFamily:string|null;
    targetId:string|null;keywordId:string|null;searchTerm:string|null;
    normalizedSearchTerm:string|null;reportKind:string|null;currency:string|null;
  };
  labels: {campaignName:string|null;adGroupName:string|null;targetText:string|null;matchType:string|null;targetingType:string|null;origin:string|null;searchTerm:string|null};
  title:string;reason:string;risks:string[];recheck:string[];
  cautions:string[]; // host-authored Chinese explanations, shown literally; not model certainty
}
```

The host copies identity and labels from stored evidence, never from the model block. Host cautions state model suggestion/not execution, provisional attribution, missing current settings/protection policy, and relevant shared/unknown ASIN, incomplete coverage, pagination, missing source currency/context. Cautions do not certify the suggestion. All primary/context references remain in Conversation.evidence with exact scope/date, saved JSON endpoint and safe local diagnostic link.

## Frontend

Preserve the approved local Open WebUI-like layout and all chat functionality. Add compact read-only advice cards under the corresponding completed assistant message, not a new business page. Display kind/status, real object labels and expandable exact identity (campaign/group/family/keywordId/targetId/search term/adType/source currency), reason, risks, recheck and host cautions. Show primary evidence scope/date and allow opening the already saved evidence (existing endpoint/parent toggle flow), plus context evidence IDs/labels and safe local diagnostics link. No fresh business read on card expansion; no advertising execution/review persistence/API controls. Message text/labels/cautions render safely.

During streaming, the reserved agent-advice metadata block is not a recommendation yet: hide the reserved block from visible Markdown (including its unfinished tail), retain the ordinary text, and optionally show a short 'organizing advice' hint. This is display only; don't parse/accept it in the browser. On successful done use host message.advice. On invalid metadata show the original reply and adviceIssue, not silently discard it. Clear previous UI states on conversation switch as existing logic does.

## Verification and acceptance

Backend: bounded offline saved-evidence tests for exact identities, same-name objects across campaign/adType/family, unknown references/scope, partial/shared metadata and atomic batch rejection; real Pi SDK with offline fixture proves method and four-tool availability plus a saved recommendation. No real model/DB/paid call.
Frontend: Agent subset, typechecks and one build, not the entire workbench suite. Parse legacy messages, reject malformed card payloads, no cards for streamed partial metadata, and preserve saved evidence semantics. Browser/real recommendation usefulness and all-site business acceptance remain unverified. Existing models/settings/sessions must remain untouched; local Agent restart only after current identity+idle checks.

## Implemented and checked locally

`agent/src/advice.mjs` parses only top-level exact triple-backtick agent-advice fences; nested code examples stay plain content. Identity/labels are copied from stored DTOs, never supplied by the model. `SessionStore.send` accepts cards only on successful bound runs, preserves ordinary accumulated text, and leaves raw SDK entries intact. Health adds `advertisingAdvice:true` while stage remains M2 (not real M4 acceptance). The final frontend accepts legacy Message fields, displays pendingReview cards and reuses saved-evidence reads; streaming metadata is hidden for display only, invalid final content remains visible.

Backend initial suite38/38; final affected M1/M3/M4 subset20/20 (8 M4 cases). Frontend Agent175/175, production/test typechecking and build passed. Local Agent22660 on5091 loaded the feature, settings revision2/channel1/model1/session1 retained. No real model/advertising query, browser or server acceptance was performed for M4.

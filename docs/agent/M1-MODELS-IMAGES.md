# M1 extension: model discovery, recommendations and image input

English implementation handoff for the authorized ongoing Sonnet frontend work. Scope is only the existing Agent module; preserve user settings, conversations, translation/JEV and all other business pages. No browser, Git, paid calls, mass hashes, broad reviews or server deployment.

## Existing acceptance

The user reports that the existing normal conversation works after their own test. Record this as user-confirmed chat, not independent verification of all protocols, tools, thinking or vision.

## New APIs under /api/agent

### POST /models/discover

Input: `{channelId?: string, baseUrl: string, protocol: Protocol, apiKey?: string}`. Can use an unsaved channel draft. Missing/blank key reuses an existing saved key ONLY if channelId, normalized baseUrl and protocol all match; changing endpoint/protocol without a new key refuses rather than forwarding an old key to another service. Nothing is saved by this call. Explicit click only, no calls on drawer open or address/key typing. Abort/ignore stale response on input identity change or drawer close.

Server requests metadata GET: OpenAI base + /models with Bearer; Anthropic base + /v1/models with x-api-key and anthropic-version. No inference/probe and no automatic retry or source fallback. Bounded pagination/response size. Failures are sanitized and manual entry remains usable.

Output: `{models: Array<{id: string, name: string, recommendation: ModelRecommendation|null}>, truncated: boolean, source: 'channel-api'}`. Max500 returned models, only actual returned IDs. A truncated list is explicitly labelled incomplete. Selecting discovered IDs adds them to the channel draft, never auto-saves, never duplicates a configured ID. Retain manual model-ID entry. User may select one or several; respect existing max50 models/channel.

### GET /models/recommendation?modelId=<encoded>&protocol=<Protocol>

Output `{recommendation: ModelRecommendation|null}`. Local lookup only (no external request). Useful for manually entered IDs. Perform on explicit lookup/apply action or selected discovery model, not every keystroke. Unknown IDs return null and must not be given invented limits.

```ts
interface ModelRecommendation {
  modelId: string;             // matched catalog ID, never rewrites user's actual channel model ID
  provider: 'deepseek' | 'anthropic' | 'openai';
  contextWindow: number;       // catalog-declared capacity
  maxTokens: number;           // application recommendation, usually min(16384,catalogMaxOutput)
  catalogMaxOutput: number;    // declared model ceiling, NOT our recommended output
  supportsImages: boolean;
  source: string;              // Pi built-in catalog, exact installed version
  sourceUrl: string;           // public source reference
  note: string;                // gateway may differ; 16K is our starting suggestion, not a vendor recommendation
}
```

No claims of live authoritative vendor limits: the installed Pi1.5.0 catalog is versioned reference evidence. DeepSeek official page confirms current aliases but vendors/gateways can differ. GPT/Codex recommendations use OpenAI API catalog, NOT subscription/Codex OAuth capacity. UI distinguishes catalog ceiling vs suggested output. Apply explicitly fills contextWindow, maxTokens, supportsImages; preserves reasoningMode, thinkingLevels, ID, enabled and name, and never overwrites persisted data without Save. Show source and allow manual edits.

## Model extension

`AgentModel` adds `supportsImages?: boolean`. Settings responses normalize absent old data to false. Draft/model writes include actual boolean. Unknown model stays false unless user confirms capability. Add a checkbox and explanatory label in the existing model editor. Existing fixtures without the field remain compatible.

## Image input / history

`Message` adds optional `images: Array<{name:string,mimeType:'image/png'|'image/jpeg'|'image/webp',data:string}>`, where data is raw base64 without data-URL prefix. Legacy messages have no images. `streamAgentMessage` sends `{text, images?}`. Empty text is valid when there is at least one image. Store/return images only as part of private conversation; never send them to another image/OCR service or log base64.

Limits: max4 images/message, max5MiB per image, max10MiB total binary; message HTTP body max15MiB. File picker and paste into the composer, previews/remove, allow only PNG/JPEG/WebP. No remote-URL fetch, SVG, PDF, video or image generation. Frontend can use FileReader data URL then split MIME/base64, no new dependencies. Reject oversize/invalid selection with a clear error instead of silently dropping images.

Image support requires selected model.supportsImages === true; otherwise disable picker and explain. A conversation containing earlier images cannot continue or switch to a text-only model; the server returns imageModelRequired. Explain user can choose an image-capable model or open a new text-only conversation. Do not silently discard earlier images. Plain text history is unaffected.

On send, show pending images and final persisted image history. Preserve unsent attachments on pre-start failure; clear them only after an accepted send, or an explicit new conversation/switch/clear. Prevent delayed FileReader results attaching to a different conversation. During send/stop/selection apply/loading, disable upload/paste mutation. Image-only conversations get a sensible image title. Expose image data only in safe img src data:image/(png|jpeg|webp);base64 values, never v-html.

## Ownership / checks

Parent: agent/**, docs, server restart only after active work checked. Sonnet: existing frontend/src/{types,api,views,i18n}/agent files and necessary focused tests; no router/nav/global CSS/dependencies/proxy changes expected. Run only Agent focused tests and typecheck/one production build. No broad audit or browser. Report actual files, checks, remaining boundaries.

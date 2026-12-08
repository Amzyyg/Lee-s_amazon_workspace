// Focused Agent M1 tests: NDJSON chunk splitting, frame validation, stream reducer, reasoning tables and draft validation.
// Synthetic values only; no network, no browser, no storage.
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  createAgentSession,
  fetchAgentEvidence,
  fetchBusinessOptions,
  NdjsonSplitter,
  parseBusinessOptions,
  parseConversation,
  parseConversationSummary,
  parseDiscovery,
  parseEvidenceDetail,
  parseRecommendationEnvelope,
  parseSettings,
  parseStreamFrame,
  readNdjsonFrames,
  streamAgentMessage,
  updateAgentSessionBusinessScope,
  updateAgentSessionSelection,
} from '../src/api/agent'
import {
  addDiscoveredModels,
  applyProtocol,
  applyReasoningMode,
  applyRecommendation,
  applyStreamFrame,
  base64ByteLength,
  channelToWrite,
  checkImageSelection,
  codeMessage,
  defaultSelectionIssue,
  discoveryBlocker,
  discoveryIdentity,
  discoveryRequest,
  draftFromChannel,
  draftToWrite,
  emptyStream,
  freshRecommendation,
  imageSrc,
  isValidBaseUrl,
  MAX_MODELS_PER_CHANNEL,
  messagesHaveImages,
  newChannelDraft,
  normalizeLevels,
  parseImageDataUrl,
  recKey,
  selectionIssue,
  selectionSupportsImages,
  setModelLevels,
  validateChannelDraft,
  currencyChoices,
  describeAgentError,
  describeScope,
  describeScopeError,
  emptyScopeDraft,
  EVIDENCE_DISPLAY_LIMIT,
  formatEvidenceData,
  isoDateOf,
  safeDiagnosticLink,
  scopeMode,
  scopesEqual,
  sessionEvidence,
  shopKey,
  toolLabelKey,
  validateScopeDraft,
} from '../src/views/agent/agentModel'
import { ApiError } from '../src/api/http'
import type { BusinessOptions, BusinessScope, Channel, Conversation, EvidenceRef, MessageImage, ModelRecommendation, StreamFrame } from '../src/types/agent'

const channel = (patch: Partial<Channel> = {}): Channel => ({
  id: 'c1',
  name: 'Gateway',
  baseUrl: 'https://api.example.com/v1',
  protocol: 'openai-completions',
  enabled: true,
  hasKey: true,
  maskedKey: '••••••••',
  models: [{ id: 'm1', name: 'M1', enabled: true, reasoningMode: 'effort', thinkingLevels: ['auto', 'low'], contextWindow: 32768, maxTokens: 4096 }],
  ...patch,
})

const conversation: Conversation = {
  id: 's1',
  title: 'Hello',
  selection: { channelId: 'c1', modelId: 'm1', thinkingLevel: 'auto' },
  state: 'idle',
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-01T00:00:01Z',
  lastError: null,
  messages: [{ id: 'a', role: 'assistant', text: 'Hi there', thinking: '', timestamp: '2026-01-01T00:00:01Z' }],
  businessScope: null,
  compaction: { count: 0, lastAt: null, tokensBefore: null },
  evidence: [],
}

function streamOf(parts: Uint8Array[]): ReadableStream<Uint8Array> {
  return new ReadableStream<Uint8Array>({
    start(controller) {
      for (const part of parts) controller.enqueue(part)
      controller.close()
    },
  })
}

describe('NDJSON decoding', () => {
  it('returns only complete lines and keeps the tail until it is finished', () => {
    const splitter = new NdjsonSplitter()
    assert.deepEqual(splitter.push('{"a":1}\n{"b"'), ['{"a":1}'])
    assert.deepEqual(splitter.push(':2}\r\n\n'), ['{"b":2}'])
    assert.deepEqual(splitter.push('{"c":3}'), [])
    assert.deepEqual(splitter.flush(), ['{"c":3}'])
    assert.deepEqual(splitter.flush(), [])
  })

  it('reassembles frames split at arbitrary byte positions, including inside a multi-byte character, and reads the final unterminated line', async () => {
    const frames: StreamFrame[] = [
      { type: 'start', sessionId: 's1' },
      { type: 'delta', text: '你好，世界' },
      { type: 'tool', name: 'clock', phase: 'start' },
      { type: 'done', session: conversation },
    ]
    const bytes = new TextEncoder().encode(frames.map((frame) => JSON.stringify(frame)).join('\n')) // no trailing newline
    for (const size of [1, 2, 3, 7, 64, bytes.length]) {
      const parts: Uint8Array[] = []
      for (let i = 0; i < bytes.length; i += size) parts.push(bytes.slice(i, i + size))
      const seen: StreamFrame[] = []
      await readNdjsonFrames(streamOf(parts), (frame) => seen.push(frame), new AbortController().signal)
      // the done frame is parsed, so legacy messages gain the additive M4 defaults (advice: [], adviceIssue: null)
      const expected = frames.map((frame) => (frame.type === 'done' ? { ...frame, session: parseConversation(conversation) } : frame))
      assert.deepEqual(seen, expected, `chunk size ${size}`)
    }
  })

  it('rejects an invalid line or an unknown frame instead of skipping it', async () => {
    const run = (text: string) => readNdjsonFrames(streamOf([new TextEncoder().encode(text)]), () => undefined, new AbortController().signal)
    await assert.rejects(run('not json\n'), { kind: 'invalid' })
    await assert.rejects(run('{"type":"mystery"}\n'), { kind: 'invalid' })
    await assert.rejects(run('{"type":"delta"}\n'), { kind: 'invalid' })
  })

  it('validates the frame shapes of the contract', () => {
    assert.deepEqual(parseStreamFrame({ type: 'error', code: 'x', message: 'y' }), { type: 'error', code: 'x', message: 'y' })
    assert.throws(() => parseStreamFrame({ type: 'tool', name: 'n', phase: 'middle' }))
  })
})

describe('stream reducer', () => {
  it('accumulates deltas and thinking, tracks the tool and keeps the authoritative session on done', () => {
    let state = emptyStream()
    for (const frame of [
      { type: 'start', sessionId: 's1' },
      { type: 'thinking', text: 'hmm ' },
      { type: 'delta', text: 'Hi ' },
      { type: 'tool', name: 'clock', phase: 'start' },
      { type: 'delta', text: 'there' },
    ] as StreamFrame[]) state = applyStreamFrame(state, frame)
    assert.equal(state.text, 'Hi there')
    assert.equal(state.thinking, 'hmm ')
    assert.equal(state.tool, 'clock')
    assert.equal(state.sessionId, 's1')
    state = applyStreamFrame(state, { type: 'tool', name: 'clock', phase: 'end' })
    assert.equal(state.tool, null)
    state = applyStreamFrame(state, { type: 'done', session: conversation })
    assert.equal(state.done, conversation)
    assert.equal(state.text, 'Hi there', 'done never appends to the streamed text')
  })
})

describe('reasoning configuration', () => {
  it('keeps levels inside the mode table, canonical order, always with auto', () => {
    assert.deepEqual(normalizeLevels(['high', 'low'], 'none'), ['auto'])
    assert.deepEqual(normalizeLevels(['high', 'low'], 'deepseek'), ['auto', 'low', 'high'])
    assert.deepEqual(normalizeLevels(['max', 'xhigh', 'minimal'], 'budget'), ['auto'])
    assert.deepEqual(normalizeLevels(['max', 'xhigh'], 'adaptive'), ['auto', 'xhigh', 'max'])
  })

  it('resets models whose mode the new protocol does not allow', () => {
    const draft = newChannelDraft()
    const model = draft.models[0]!
    applyReasoningMode(model, 'deepseek')
    setModelLevels(model, ['low'])
    assert.deepEqual(model.thinkingLevels, ['auto', 'low'])
    assert.equal(applyProtocol(draft, 'openai-responses'), 1)
    assert.equal(model.reasoningMode, 'none')
    assert.deepEqual(model.thinkingLevels, ['auto'])
    assert.equal(applyProtocol(draft, 'anthropic-messages'), 0)
  })
})

describe('channel draft', () => {
  it('starts from the conservative defaults and blocks a keyless new channel', () => {
    const draft = newChannelDraft()
    assert.equal(draft.models[0]!.contextWindow, '32768')
    assert.equal(draft.models[0]!.maxTokens, '4096')
    assert.equal(draft.models[0]!.reasoningMode, 'none')
    assert.match(draft.id, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
    const keys = validateChannelDraft(draft).map((issue) => issue.key)
    assert.ok(keys.includes('agent.err.name') && keys.includes('agent.err.baseUrl') && keys.includes('agent.err.keyRequired') && keys.includes('agent.err.modelId'))
  })

  it('accepts a valid draft and omits apiKey when blank (existing key preserved)', () => {
    const draft = newChannelDraft()
    Object.assign(draft, { name: ' Local ', baseUrl: 'http://127.0.0.1:11434/v1', apiKey: ' secret ' })
    Object.assign(draft.models[0]!, { id: ' llama ', contextWindow: '8192', maxTokens: '1024' })
    assert.deepEqual(validateChannelDraft(draft), [])
    const write = draftToWrite(draft)
    assert.equal(write.apiKey, 'secret')
    assert.equal(write.name, 'Local')
    assert.equal(write.models[0]!.id, 'llama')
    assert.equal(write.models[0]!.name, 'llama')
    assert.equal(write.models[0]!.contextWindow, 8192)
    draft.isNew = false
    draft.apiKey = ''
    assert.equal('apiKey' in draftToWrite(draft), false)
  })

  it('rejects output limits above the context window and duplicate model IDs', () => {
    const draft = newChannelDraft()
    Object.assign(draft, { name: 'X', baseUrl: 'https://x.example/v1', apiKey: 'k' })
    Object.assign(draft.models[0]!, { id: 'a', contextWindow: '1000', maxTokens: '2000' })
    assert.ok(validateChannelDraft(draft).some((issue) => issue.key === 'agent.err.maxTokensOverContext'))
    draft.models.push({ ...draft.models[0]!, uid: 999, maxTokens: '10' })
    assert.ok(validateChannelDraft(draft).some((issue) => issue.key === 'agent.err.modelDuplicate'))
  })

  it('allows http only for loopback and never credentials, query or fragment', () => {
    assert.equal(isValidBaseUrl('https://api.example.com/v1'), true)
    assert.equal(isValidBaseUrl('http://localhost:8080/v1'), true)
    assert.equal(isValidBaseUrl('http://[::1]:8080'), true)
    assert.equal(isValidBaseUrl('http://example.com/v1'), false)
    assert.equal(isValidBaseUrl('https://user:pw@example.com'), false)
    assert.equal(isValidBaseUrl('https://example.com/v1?key=1'), false)
    assert.equal(isValidBaseUrl('ftp://example.com'), false)
    assert.equal(isValidBaseUrl('example.com'), false)
  })
})

describe('selection availability and settings writes', () => {
  const sel = { channelId: 'c1', modelId: 'm1', thinkingLevel: 'low' as const }

  it('explains why a selection cannot run, never falling back silently', () => {
    assert.equal(selectionIssue([channel()], sel), null)
    assert.equal(selectionIssue([], sel), 'channel-missing')
    assert.equal(selectionIssue([channel({ enabled: false })], sel), 'channel-disabled')
    assert.equal(selectionIssue([channel({ hasKey: false })], sel), 'no-key')
    assert.equal(selectionIssue([channel()], { ...sel, modelId: 'zz' }), 'model-missing')
    assert.equal(selectionIssue([channel()], { ...sel, thinkingLevel: 'high' }), 'level-unsupported')
    const disabled = channel()
    disabled.models[0]!.enabled = false
    assert.equal(selectionIssue([disabled], sel), 'model-disabled')
  })

  it('blocks saves that would leave the global default unusable', () => {
    const existing = [channel()]
    assert.equal(defaultSelectionIssue(existing.map(channelToWrite), existing, sel), null)
    assert.equal(defaultSelectionIssue([], existing, sel), 'channel-missing')
    assert.equal(defaultSelectionIssue(existing.map((item) => ({ ...channelToWrite(item), enabled: false })), existing, sel), 'channel-disabled')
    assert.equal(defaultSelectionIssue([], existing, null), null)
  })

  it('never puts read-only fields or a key on a pass-through channel', () => {
    const write = channelToWrite(channel())
    assert.equal('hasKey' in write, false)
    assert.equal('maskedKey' in write, false)
    assert.equal('apiKey' in write, false)
  })

  it('parses the empty configuration and rejects unknown protocols', () => {
    // A legacy response without runLimits gets the effective defaults (60 reads / 32 model calls / 600 s).
    assert.deepEqual(parseSettings({ revision: 0, channels: [], defaultSelection: null }), {
      revision: 0,
      channels: [],
      defaultSelection: null,
      runLimits: { maxBusinessReads: 60, maxModelSteps: 32, timeoutSeconds: 600 },
    })
    assert.throws(() => parseSettings({ revision: 1, channels: [{ ...channel(), protocol: 'grpc' }], defaultSelection: null }))
  })
})

// ---------------------------------------------------------------- models / recommendations / images (M1-MODELS-IMAGES)

const recommendation = (patch: Partial<ModelRecommendation> = {}): ModelRecommendation => ({
  modelId: 'deepseek-chat',
  provider: 'deepseek',
  contextWindow: 131072,
  maxTokens: 16384,
  catalogMaxOutput: 65536,
  supportsImages: false,
  source: 'Pi built-in catalog 1.5.0',
  sourceUrl: 'https://example.com/catalog',
  note: 'gateway may differ',
  ...patch,
})

const PNG = 'iVBORw0KGgo='

describe('model capability compatibility', () => {
  it('normalizes old model data without supportsImages to false and keeps legacy messages image-free', () => {
    const settings = parseSettings({
      revision: 2,
      channels: [{ ...channel(), models: [{ id: 'm', name: 'M', enabled: true, reasoningMode: 'none', thinkingLevels: ['auto'], contextWindow: 1, maxTokens: 1 }] }],
      defaultSelection: null,
    })
    assert.equal(settings.channels[0]!.models[0]!.supportsImages, false)
    const withFlag = parseSettings({ revision: 1, channels: [{ ...channel(), models: [{ ...channel().models[0]!, supportsImages: true }] }], defaultSelection: null })
    assert.equal(withFlag.channels[0]!.models[0]!.supportsImages, true)
    const parsed = parseConversation(conversation)
    assert.equal('images' in parsed.messages[0]!, false)
    assert.equal(messagesHaveImages(parsed.messages), false)
  })

  it('always writes a boolean supportsImages, from drafts and from untouched saved channels', () => {
    const legacy = channel()
    delete (legacy.models[0] as { supportsImages?: boolean }).supportsImages
    assert.equal(channelToWrite(legacy).models[0]!.supportsImages, false)
    const draft = draftFromChannel(legacy)
    assert.equal(draft.models[0]!.supportsImages, false)
    draft.models[0]!.supportsImages = true
    assert.equal(draftToWrite(draft).models[0]!.supportsImages, true)
    assert.equal(newChannelDraft().models[0]!.supportsImages, false)
  })

  it('knows image capability only from the configured flag', () => {
    const vision = channel()
    vision.models[0]!.supportsImages = true
    assert.equal(selectionSupportsImages([vision], { channelId: 'c1', modelId: 'm1' }), true)
    assert.equal(selectionSupportsImages([channel()], { channelId: 'c1', modelId: 'm1' }), false)
    assert.equal(selectionSupportsImages([vision], { channelId: 'c1', modelId: 'nope' }), false)
  })
})

describe('model discovery and recommendations', () => {
  it('parses discovery results and a null recommendation, rejecting malformed entries', () => {
    const found = parseDiscovery({ models: [{ id: 'a', name: 'A', recommendation: recommendation() }, { id: 'b', name: 'b', recommendation: null }], truncated: true, source: 'channel-api' })
    assert.equal(found.truncated, true)
    assert.equal(found.models[0]!.recommendation!.catalogMaxOutput, 65536)
    assert.equal(found.models[1]!.recommendation, null)
    assert.equal(parseRecommendationEnvelope({ recommendation: null }), null)
    assert.throws(() => parseDiscovery({ models: [{ id: '  ', name: 'x', recommendation: null }], truncated: false, source: 'channel-api' }))
    assert.throws(() => parseDiscovery({ models: [], truncated: false, source: 'somewhere-else' }))
  })

  it('adds picked models to the draft without duplicates, without applying capacity and without touching existing rows', () => {
    const draft = newChannelDraft() // starts with one untouched blank row
    const result = addDiscoveredModels(draft, [
      { id: 'deepseek-chat', name: 'DeepSeek Chat', recommendation: recommendation() },
      { id: 'other', name: 'other', recommendation: null },
    ])
    assert.deepEqual(result, { ok: true, added: 2, skipped: 0 })
    assert.deepEqual(draft.models.map((model) => model.id), ['deepseek-chat', 'other'])
    const first = draft.models[0]!
    assert.equal(first.name, 'DeepSeek Chat')
    assert.equal(draft.models[1]!.name, '')
    assert.equal(first.contextWindow, '32768', 'recommendation is attached, never auto-applied')
    assert.equal(first.supportsImages, false)
    assert.equal(freshRecommendation(first, draft.protocol)?.catalogMaxOutput, 65536)
    const again = addDiscoveredModels(draft, [{ id: ' other ', name: 'other', recommendation: null }, { id: 'third', name: 'third', recommendation: null }])
    assert.deepEqual(again, { ok: true, added: 1, skipped: 1 })
    assert.equal(draft.models.length, 3)
  })

  it('refuses to exceed 50 models per channel and leaves the draft unchanged', () => {
    const draft = newChannelDraft()
    const many = Array.from({ length: 51 }, (_, i) => ({ id: `m${i}`, name: `m${i}`, recommendation: null }))
    assert.deepEqual(addDiscoveredModels(draft, many), { ok: false, limit: MAX_MODELS_PER_CHANNEL })
    assert.equal(draft.models.length, 1)
    assert.equal(addDiscoveredModels(draft, many.slice(0, 50)).ok, true)
    assert.equal(draft.models.length, 50)
    assert.ok(!validateChannelDraft(draft).some((issue) => issue.key === 'agent.err.modelLimit'))
  })

  it('apply fills only context, output and image flag; ID, name, reasoning and enabled stay', () => {
    const draft = newChannelDraft()
    const model = draft.models[0]!
    Object.assign(model, { id: 'my-gateway-name', name: 'Mine', enabled: false })
    applyReasoningMode(model, 'effort')
    setModelLevels(model, ['low'])
    applyRecommendation(model, recommendation({ supportsImages: true }))
    assert.equal(model.contextWindow, '131072')
    assert.equal(model.maxTokens, '16384', 'the app suggestion, not the 65536 catalog ceiling')
    assert.equal(model.supportsImages, true)
    assert.equal(model.id, 'my-gateway-name')
    assert.equal(model.name, 'Mine')
    assert.equal(model.enabled, false)
    assert.equal(model.reasoningMode, 'effort')
    assert.deepEqual(model.thinkingLevels, ['auto', 'low'])
  })

  it('a recommendation is only shown for the protocol and model ID it was fetched for', () => {
    const model = newChannelDraft().models[0]!
    model.id = 'x'
    model.rec = recommendation()
    model.recFor = recKey('openai-completions', 'x')
    assert.ok(freshRecommendation(model, 'openai-completions'))
    assert.equal(freshRecommendation(model, 'anthropic-messages'), null)
    model.id = 'y'
    assert.equal(freshRecommendation(model, 'openai-completions'), null)
  })

  it('builds discovery requests that only reuse a stored key for the same endpoint', () => {
    const saved = channel()
    const draft = draftFromChannel(saved)
    assert.equal(discoveryBlocker(draft, saved), null, 'same endpoint, stored key reused')
    assert.deepEqual(discoveryRequest(draft), { baseUrl: saved.baseUrl, protocol: saved.protocol, channelId: 'c1' })
    draft.baseUrl = 'https://other.example.com/v1/'
    assert.equal(discoveryBlocker(draft, saved), 'keyChanged')
    draft.apiKey = ' fresh '
    assert.equal(discoveryBlocker(draft, saved), null)
    assert.equal(discoveryRequest(draft).apiKey, 'fresh')
    const created = newChannelDraft()
    created.baseUrl = 'https://api.example.com/v1'
    assert.equal(discoveryBlocker(created, null), 'key')
    created.apiKey = 'k'
    assert.equal('channelId' in discoveryRequest(created), false)
    created.baseUrl = 'not a url'
    assert.equal(discoveryBlocker(created, null), 'url')
  })

  it('changes the discovery identity whenever address, protocol, key or channel changes', () => {
    const draft = draftFromChannel(channel())
    const base = discoveryIdentity(draft)
    draft.apiKey = 'x'
    assert.notEqual(discoveryIdentity(draft), base)
    draft.apiKey = ''
    draft.protocol = 'openai-responses'
    assert.notEqual(discoveryIdentity(draft), base)
    draft.protocol = 'openai-completions'
    draft.baseUrl += '/'
    assert.equal(discoveryIdentity(draft), base, 'a trailing slash is the same endpoint')
    draft.baseUrl = 'https://elsewhere.example.com'
    assert.notEqual(discoveryIdentity(draft), base)
  })
})

describe('image limits and safe rendering', () => {
  const MiB = 1024 * 1024
  const file = (size: number, type = 'image/png', name = 'a.png') => ({ name, type, size })

  it('enforces exactly 4 images, 5 MiB each and 10 MiB total', () => {
    assert.equal(checkImageSelection([file(5 * MiB), file(5 * MiB)], { count: 0, bytes: 0 }), null)
    assert.equal(checkImageSelection([file(5 * MiB + 1)], { count: 0, bytes: 0 })?.key, 'agent.chat.image.errSize')
    assert.equal(checkImageSelection([file(1)], { count: 0, bytes: 10 * MiB })?.key, 'agent.chat.image.errTotal')
    assert.equal(checkImageSelection([file(1), file(1), file(1), file(1)], { count: 0, bytes: 0 }), null)
    assert.equal(checkImageSelection([file(1), file(1)], { count: 3, bytes: 2 })?.key, 'agent.chat.image.errCount')
    assert.equal(checkImageSelection([file(1), file(1), file(1), file(1), file(1)], { count: 0, bytes: 0 })?.key, 'agent.chat.image.errCount')
  })

  it('rejects other types and empty files instead of dropping them', () => {
    for (const type of ['image/gif', 'image/svg+xml', 'application/pdf', 'video/mp4', '']) {
      assert.equal(checkImageSelection([file(10, type)], { count: 0, bytes: 0 })?.key, 'agent.chat.image.errType', type)
    }
    for (const type of ['image/png', 'image/jpeg', 'image/webp']) assert.equal(checkImageSelection([file(10, type)], { count: 0, bytes: 0 }), null)
    assert.equal(checkImageSelection([file(0)], { count: 0, bytes: 0 })?.key, 'agent.chat.image.errEmpty')
  })

  it('splits a data URL into MIME and raw base64 and measures the decoded size', () => {
    assert.deepEqual(parseImageDataUrl(`data:image/png;base64,${PNG}`), { mimeType: 'image/png', data: PNG })
    assert.equal(parseImageDataUrl('data:image/svg+xml;base64,AAAA'), null)
    assert.equal(parseImageDataUrl('data:image/png;base64,<script>'), null)
    assert.equal(parseImageDataUrl(`data:text/html;base64,${PNG}`), null)
    assert.equal(base64ByteLength('AAAA'), 3)
    assert.equal(base64ByteLength('AAA='), 2)
    assert.equal(base64ByteLength('AA=='), 1)
    assert.equal(base64ByteLength(PNG), 8)
  })

  it('only ever produces a strict image data URL for <img src>', () => {
    assert.equal(imageSrc({ mimeType: 'image/png', data: PNG }), `data:image/png;base64,${PNG}`)
    assert.equal(imageSrc({ mimeType: 'image/webp', data: 'AAAA' }), 'data:image/webp;base64,AAAA')
    assert.equal(imageSrc({ mimeType: 'image/png', data: '" onerror="x' }), null)
    assert.equal(imageSrc({ mimeType: 'image/png', data: 'javascript:alert(1)' }), null)
    assert.equal(imageSrc({ mimeType: 'image/svg+xml' as 'image/png', data: PNG }), null)
    assert.equal(imageSrc({ mimeType: 'image/png', data: '' }), null)
  })

  it('parses persisted message images and rejects an unsupported MIME', () => {
    const withImages = parseConversation({ ...conversation, messages: [{ id: 'u', role: 'user', text: '', thinking: '', timestamp: 't', images: [{ name: 'a.png', mimeType: 'image/png', data: PNG }] }] })
    assert.equal(withImages.messages[0]!.images![0]!.data, PNG)
    assert.equal(messagesHaveImages(withImages.messages), true)
    assert.throws(() => parseConversation({ ...conversation, messages: [{ id: 'u', role: 'user', text: '', timestamp: 't', images: [{ name: 'a.svg', mimeType: 'image/svg+xml', data: PNG }] }] }))
  })

  it('maps the service imageModelRequired code to guidance', () => {
    assert.notEqual(codeMessage('imageModelRequired', 'raw'), 'raw')
    assert.equal(codeMessage('other', 'raw'), 'raw')
  })
})

describe('sending messages with images', () => {
  async function capture(images: MessageImage[], text: string): Promise<{ url: string; body: unknown }> {
    const realFetch = globalThis.fetch
    const box: { seen?: { url: string; body: unknown } } = {}
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      box.seen = { url: String(input), body: JSON.parse(String(init?.body)) as unknown }
      return new Response(`${JSON.stringify({ type: 'start', sessionId: 's1' })}\n`, { status: 200, headers: { 'Content-Type': 'application/x-ndjson' } })
    }) as typeof fetch
    try {
      await streamAgentMessage('s 1', text, new AbortController().signal, () => undefined, images)
    } finally {
      globalThis.fetch = realFetch
    }
    assert.ok(box.seen)
    return box.seen
  }

  it('keeps the text-only body unchanged and adds images only when present (image-only text may be empty)', async () => {
    const plain = await capture([], 'hello')
    assert.deepEqual(plain.body, { text: 'hello' })
    assert.ok(plain.url.endsWith('/agent/sessions/s%201/messages'))
    const image = { name: 'a.png', mimeType: 'image/png' as const, data: PNG }
    const only = await capture([image], '')
    assert.deepEqual(only.body, { text: '', images: [image] })
  })
})

// ---------------------------------------------------------------- M2: business scope, compaction, evidence

const SCOPE: BusinessScope = { sourceAccount: 'acct-1', marketId: 'US', asin: 'B0ABCDEF12', endDate: '2026-11-05', displayCurrency: 'USD' }

const OPTIONS: BusinessOptions = {
  available: true,
  businessDate: '2026-11-06',
  defaultEndDate: '2026-11-05',
  timeZone: 'America/Los_Angeles',
  currencies: ['USD', 'EUR', 'JPY'],
  shops: [
    { sourceAccount: 'acct-1', marketId: 'US', label: 'Shop One (US)', siteCode: 'US' },
    { sourceAccount: 'acct-1', marketId: 'DE', label: 'Shop One (DE)', siteCode: 'DE' },
  ],
}

const evidence = (id: string, patch: Partial<Extract<EvidenceRef, { scope: BusinessScope }>> = {}): EvidenceRef => ({
  id,
  toolName: 'business_asin_overview',
  retrievedAt: '2026-11-06T01:00:00Z',
  scope: SCOPE,
  endpoint: '/api/business-diagnostics/asin',
  query: { acct: 'acct-1', mkt: 'US' },
  generatedAt: '2026-11-06T00:59:00Z',
  completeness: 'complete',
  truncated: false,
  link: '/overview/diagnostics?acct=acct-1&mkt=US&asin=B0ABCDEF12',
  ...patch,
})

describe('M2 payload compatibility', () => {
  it('defaults old conversation payloads to no scope, no compaction and no evidence', () => {
    const old = JSON.parse(JSON.stringify(conversation)) as Record<string, unknown>
    delete old.businessScope
    delete old.compaction
    delete old.evidence
    const parsed = parseConversation(old)
    assert.equal(parsed.businessScope, null)
    assert.deepEqual(parsed.compaction, { count: 0, lastAt: null, tokensBefore: null })
    assert.deepEqual(parsed.evidence, [])
    assert.equal(parseConversationSummary(old).businessScope, null)
  })

  it('parses a bound scope, compaction metadata and evidence refs, and rejects an unknown currency', () => {
    const parsed = parseConversation({ ...conversation, businessScope: SCOPE, compaction: { count: 2, lastAt: '2026-11-06T02:00:00Z', tokensBefore: 91000 }, evidence: [evidence('e1')] })
    assert.deepEqual(parsed.businessScope, SCOPE)
    assert.equal(parsed.compaction.count, 2)
    assert.equal(parsed.evidence[0]!.query.acct, 'acct-1')
    assert.equal(parsed.evidence[0]!.truncated, false)
    assert.throws(() => parseConversation({ ...conversation, businessScope: { ...SCOPE, displayCurrency: 'JPY' } }))
    assert.throws(() => parseConversation({ ...conversation, evidence: [{ ...evidence('e1'), truncated: 'no' }] }))
  })

  it('parses business options strictly (no fabricated "available")', () => {
    assert.equal(parseBusinessOptions(OPTIONS).shops.length, 2)
    assert.throws(() => parseBusinessOptions({ ...OPTIONS, available: false }))
    assert.throws(() => parseBusinessOptions({ ...OPTIONS, shops: [{ sourceAccount: 'a' }] }))
  })

  it('requires saved evidence detail to carry its reference and data', () => {
    const detail = parseEvidenceDetail({ reference: evidence('e1'), data: { rows: [1, 2] } })
    assert.equal(detail.reference.id, 'e1')
    assert.deepEqual(detail.data, { rows: [1, 2] })
    assert.throws(() => parseEvidenceDetail({ reference: evidence('e1') }))
  })
})

describe('M2 stream frames and reducer', () => {
  it('parses compaction frames with and without optional numbers and evidence frames', () => {
    assert.deepEqual(parseStreamFrame({ type: 'compaction', phase: 'start', tokensBefore: 80000 }), { type: 'compaction', phase: 'start', tokensBefore: 80000 })
    assert.deepEqual(parseStreamFrame({ type: 'compaction', phase: 'failed', message: 'model refused' }), { type: 'compaction', phase: 'failed', message: 'model refused' })
    assert.deepEqual(parseStreamFrame({ type: 'compaction', phase: 'end', estimatedTokensAfter: 12000 }), { type: 'compaction', phase: 'end', estimatedTokensAfter: 12000 })
    assert.throws(() => parseStreamFrame({ type: 'compaction', phase: 'paused' }))
    assert.equal(parseStreamFrame({ type: 'evidence', reference: evidence('e9') }).type, 'evidence')
    assert.throws(() => parseStreamFrame({ type: 'evidence', reference: { id: 'x' } }))
  })

  it('survives frames split across chunks, including the new frame types', async () => {
    const frames: StreamFrame[] = [
      { type: 'start', sessionId: 's1' },
      { type: 'compaction', phase: 'start', tokensBefore: 9000 },
      { type: 'compaction', phase: 'end', tokensBefore: 9000, estimatedTokensAfter: 2000 },
      { type: 'evidence', reference: evidence('e1') },
    ]
    const bytes = new TextEncoder().encode(frames.map((frame) => JSON.stringify(frame)).join('\n'))
    const parts: Uint8Array[] = []
    for (let i = 0; i < bytes.length; i += 5) parts.push(bytes.slice(i, i + 5))
    const seen: StreamFrame[] = []
    await readNdjsonFrames(streamOf(parts), (frame) => seen.push(frame), new AbortController().signal)
    assert.deepEqual(seen, frames)
  })

  it('tracks compaction progress start → end/failed without inventing a summary', () => {
    let state = applyStreamFrame(emptyStream(), { type: 'compaction', phase: 'start', tokensBefore: 9000 })
    assert.deepEqual(state.compaction, { phase: 'start', tokensBefore: 9000, estimatedTokensAfter: null, message: null })
    state = applyStreamFrame(state, { type: 'compaction', phase: 'end', estimatedTokensAfter: 2000 })
    assert.deepEqual(state.compaction, { phase: 'end', tokensBefore: 9000, estimatedTokensAfter: 2000, message: null })
    state = applyStreamFrame(emptyStream(), { type: 'compaction', phase: 'failed', message: 'cancelled' })
    assert.equal(state.compaction?.phase, 'failed')
    assert.equal(state.compaction?.message, 'cancelled')
    assert.equal(state.text, '', 'a compaction frame never adds assistant text')
  })

  it('collects evidence refs once and leaves the authoritative done session untouched', () => {
    let state = applyStreamFrame(emptyStream(), { type: 'evidence', reference: evidence('e1') })
    state = applyStreamFrame(state, { type: 'evidence', reference: evidence('e1') })
    state = applyStreamFrame(state, { type: 'evidence', reference: evidence('e2') })
    assert.deepEqual(state.evidence.map((item) => item.id), ['e1', 'e2'])
    const final = { ...conversation, evidence: [evidence('e1'), evidence('e2')] }
    state = applyStreamFrame(state, { type: 'done', session: final })
    assert.equal(state.done, final)
    assert.equal(state.evidence.length, 2)
  })
})

describe('M2 session isolation helpers', () => {
  it('never shows live evidence of another conversation or of an unknown run', () => {
    const live = { sessionId: 's2', evidence: [evidence('live-1')] }
    assert.deepEqual(sessionEvidence('s1', [evidence('p1')], live).map((item) => item.id), ['p1'])
    assert.deepEqual(sessionEvidence('s1', [evidence('p1')], { sessionId: null, evidence: [evidence('live-1')] }).map((item) => item.id), ['p1'])
    assert.deepEqual(sessionEvidence('s2', [evidence('p2')], live).map((item) => item.id), ['p2', 'live-1'])
    assert.deepEqual(sessionEvidence('s2', [evidence('live-1')], live).map((item) => item.id), ['live-1'], 'no duplicate once persisted')
    assert.deepEqual(sessionEvidence(null, [], live), [])
  })

  it('freezes the scope once a conversation has messages', () => {
    assert.equal(scopeMode(null), 'draft')
    assert.equal(scopeMode({ messages: [] }), 'editable')
    assert.equal(scopeMode(conversation), 'locked')
  })

  it('compares scopes by every field', () => {
    assert.equal(scopesEqual(SCOPE, { ...SCOPE }), true)
    assert.equal(scopesEqual(SCOPE, { ...SCOPE, asin: 'B0ZZZZZZZZ' }), false)
    assert.equal(scopesEqual(SCOPE, null), false)
    assert.equal(scopesEqual(null, null), true)
  })
})

describe('M2 scope form', () => {
  it('never preselects a shop or ASIN; only the service default end date is prefilled', () => {
    const draft = emptyScopeDraft(OPTIONS)
    assert.deepEqual(draft, { shopKey: '', asin: '', endDate: '2026-11-05', currency: 'original' })
    const result = validateScopeDraft(draft, OPTIONS)
    assert.equal(result.scope, null)
    assert.ok(result.issues.some((issue) => issue.key === 'agent.scope.err.shop'))
    assert.ok(result.issues.some((issue) => issue.key === 'agent.scope.err.asin'))
  })

  it('builds a scope from an explicit choice using the stable composite shop key', () => {
    const draft = { ...emptyScopeDraft(OPTIONS), shopKey: shopKey(OPTIONS.shops[1]!), asin: ' b0abcdef12 ', currency: 'EUR' as const }
    const { scope, issues } = validateScopeDraft(draft, OPTIONS)
    assert.deepEqual(issues, [])
    assert.deepEqual(scope, { sourceAccount: 'acct-1', marketId: 'DE', asin: 'B0ABCDEF12', endDate: '2026-11-05', displayCurrency: 'EUR' })
    assert.notEqual(shopKey(OPTIONS.shops[0]!), shopKey(OPTIONS.shops[1]!))
  })

  it('rejects a bad ASIN, an impossible or too-late date, and a currency the options do not offer', () => {
    const base = { ...emptyScopeDraft(OPTIONS), shopKey: shopKey(OPTIONS.shops[0]!), asin: 'B0ABCDEF12' }
    assert.ok(validateScopeDraft({ ...base, asin: 'B0ABC' }, OPTIONS).issues.some((i) => i.key === 'agent.scope.err.asin'))
    assert.ok(validateScopeDraft({ ...base, asin: 'B0ABCDEF1!' }, OPTIONS).issues.some((i) => i.key === 'agent.scope.err.asin'))
    assert.ok(validateScopeDraft({ ...base, endDate: '2026-02-30' }, OPTIONS).issues.some((i) => i.key === 'agent.scope.err.date'))
    assert.ok(validateScopeDraft({ ...base, endDate: '2026-11-06' }, OPTIONS).issues.some((i) => i.key === 'agent.scope.err.dateLate'))
    assert.ok(validateScopeDraft({ ...base, currency: 'GBP' }, OPTIONS).issues.some((i) => i.key === 'agent.scope.err.currency'))
    assert.deepEqual(currencyChoices(OPTIONS), ['original', 'EUR', 'USD'], 'only contract currencies, original first')
    assert.deepEqual(currencyChoices(null), ['original'])
    assert.equal(isoDateOf(new Date(2026, 10, 5)), '2026-11-05')
  })

  it('describes a scope with the shop label when options are loaded and raw ids otherwise', () => {
    assert.ok(describeScope(SCOPE, OPTIONS).includes('Shop One (US)'))
    assert.ok(describeScope(SCOPE, null).includes('acct-1 / US'))
    assert.ok(describeScope(SCOPE, null).includes('B0ABCDEF12'))
  })
})

describe('M2 evidence display', () => {
  it('links only to local diagnostics routes', () => {
    assert.equal(safeDiagnosticLink('/overview/diagnostics?acct=a%20b&mkt=US&asin=B0ABCDEF12'), '/overview/diagnostics?acct=a%20b&mkt=US&asin=B0ABCDEF12')
    assert.equal(safeDiagnosticLink('/overview/diagnostics'), '/overview/diagnostics')
    for (const bad of ['https://evil.example/overview/diagnostics', '//evil.example', 'javascript:alert(1)', '/overview/diagnostics/../admin', '/overview/diagnosticsX', '/overview/diagnostics?x=<script>', '/other?x=1', '']) {
      assert.equal(safeDiagnosticLink(bad), null, bad)
    }
  })

  it('labels the four fixed tools and shows unknown tool names verbatim', () => {
    assert.notEqual(toolLabelKey('business_inventory'), null)
    assert.equal(toolLabelKey('business_sql'), null)
  })

  it('formats raw evidence as plain text and shortens only for display', () => {
    assert.deepEqual(formatEvidenceData({ a: 1 }), { text: '{\n  "a": 1\n}', cut: false })
    assert.equal(formatEvidenceData(undefined).cut, false)
    const big = formatEvidenceData({ blob: 'x'.repeat(EVIDENCE_DISPLAY_LIMIT + 10) })
    assert.equal(big.cut, true)
    assert.equal(big.text.length, EVIDENCE_DISPLAY_LIMIT)
    const cyclic: Record<string, unknown> = {}
    cyclic.self = cyclic
    assert.equal(formatEvidenceData(cyclic).cut, false, 'unserializable data degrades to text instead of throwing')
  })
})

describe('M2 requests', () => {
  async function capture(run: () => Promise<unknown>, respond: unknown): Promise<{ url: string; method: string; body: unknown }> {
    const realFetch = globalThis.fetch
    const box: { seen?: { url: string; method: string; body: unknown } } = {}
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      box.seen = { url: String(input), method: init?.method ?? 'GET', body: init?.body === undefined ? undefined : (JSON.parse(String(init.body)) as unknown) }
      return new Response(JSON.stringify(respond), { status: 200, headers: { 'Content-Type': 'application/json' } })
    }) as typeof fetch
    try {
      await run()
    } finally {
      globalThis.fetch = realFetch
    }
    assert.ok(box.seen)
    return box.seen
  }
  const signal = () => new AbortController().signal
  const selection = { channelId: 'c1', modelId: 'm1', thinkingLevel: 'auto' as const }

  it('omits businessScope for an ordinary conversation and sends it only when bound', async () => {
    const plain = await capture(() => createAgentSession(selection, signal()), conversation)
    assert.deepEqual(plain.body, { selection })
    assert.equal(plain.method, 'POST')
    const bound = await capture(() => createAgentSession(selection, signal(), SCOPE), { ...conversation, businessScope: SCOPE })
    assert.deepEqual(bound.body, { selection, businessScope: SCOPE })
  })

  it('clears the scope with an explicit null and keeps selection patches scope-free', async () => {
    const cleared = await capture(() => updateAgentSessionBusinessScope('s 1', null, signal()), conversation)
    assert.equal(cleared.method, 'PATCH')
    assert.ok(cleared.url.endsWith('/agent/sessions/s%201'))
    assert.deepEqual(cleared.body, { businessScope: null })
    const picked = await capture(() => updateAgentSessionSelection('s1', selection, signal()), conversation)
    assert.deepEqual(picked.body, { selection })
  })

  it('reads saved evidence from this conversation only, by encoded ids, as plain GETs', async () => {
    const read = await capture(() => fetchAgentEvidence('s1', 'e/1', signal()), { reference: evidence('e/1'), data: {} })
    assert.equal(read.method, 'GET')
    assert.ok(read.url.endsWith('/agent/sessions/s1/evidence/e%2F1'))
    const options = await capture(() => fetchBusinessOptions(signal()), OPTIONS)
    assert.ok(options.url.endsWith('/agent/business/options'))
  })

  it('words scope failures separately from ordinary chat errors and keeps the sanitized service detail', () => {
    const down = new ApiError('unavailable', 'Capability unavailable (HTTP 503)', 503, 'Service Unavailable', 'Service Unavailable', 'Business backend is not reachable.')
    assert.ok(describeScopeError(down, 'agent.scope.loadFailed').includes('Business backend is not reachable.'))
    assert.equal(describeScopeError(new Error('x'), 'agent.scope.loadFailed'), describeScopeError(null, 'agent.scope.loadFailed'))
    const locked = new ApiError('http', 'HTTP 409', 409, 'scopeLocked', 'scopeLocked', null)
    assert.equal(describeAgentError(locked), describeScopeError(locked, 'agent.scope.applyFailed'))
  })
})

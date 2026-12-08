// Agent response validation (docs/agent/M1-CONTRACT.md and the additive M2/M4/M5 sections). Settings, session and stream
// payloads are checked strictly enough to keep a protocol breach visible: unknown enums, a re-labelled selection, a
// stream frame of unknown type or a message role that contradicts its attachments are rejected instead of rendered.
const fail = (path, rule) => { throw new Error(`响应校验失败：${path} ${rule}`) }
const isRecord = (value) => value !== null && typeof value === 'object' && !Array.isArray(value)
const obj = (value, path) => { if (!isRecord(value)) fail(path, '不是对象'); return value }
const arr = (value, path) => { if (!Array.isArray(value)) fail(path, '不是列表'); return value }
const str = (value, path) => { if (typeof value !== 'string') fail(path, '缺少文本'); return value }
const strOrNull = (value, path) => value === null || value === undefined ? null : str(value, path)
const bool = (value, path) => { if (typeof value !== 'boolean') fail(path, '不是布尔值'); return value }
const int = (value, path) => { if (!Number.isInteger(value) || value < 0) fail(path, '不是非负整数'); return value }
const oneOf = (value, allowed, path) => { if (!allowed.includes(value)) fail(path, `取值未知（${String(value)}）`); return value }

export const protocols = ['openai-completions', 'openai-responses', 'anthropic-messages']
export const thinkingLevels = ['auto', 'off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max']
export const reasoningModes = ['none', 'effort', 'deepseek', 'budget', 'adaptive']
export const displayCurrencies = ['original', 'CNY', 'EUR', 'GBP', 'USD']
export const imageTypes = ['image/png', 'image/jpeg', 'image/webp']
export const researchSites = ['UK', 'DE', 'FR', 'IT', 'ES']
export const researchStates = ['available', 'partial', 'empty']
export const messageRoles = ['user', 'assistant']
export const sessionStates = ['idle', 'running']
export const knowledgeKinds = ['goal', 'constraint']
export const knowledgeStatuses = ['draft', 'confirmed', 'retired']

export function parseSelection(raw, path = 'selection') {
  const row = obj(raw, path)
  return { channelId: str(row.channelId, `${path}.channelId`), modelId: str(row.modelId, `${path}.modelId`), thinkingLevel: oneOf(row.thinkingLevel, thinkingLevels, `${path}.thinkingLevel`) }
}

function parseModel(raw, path) {
  const row = obj(raw, path)
  return {
    id: str(row.id, `${path}.id`),
    name: str(row.name, `${path}.name`),
    enabled: bool(row.enabled, `${path}.enabled`),
    reasoningMode: oneOf(row.reasoningMode, reasoningModes, `${path}.reasoningMode`),
    thinkingLevels: arr(row.thinkingLevels, `${path}.thinkingLevels`).map((item, index) => oneOf(item, thinkingLevels, `${path}.thinkingLevels[${index}]`)),
    contextWindow: int(row.contextWindow, `${path}.contextWindow`),
    maxTokens: int(row.maxTokens, `${path}.maxTokens`),
    supportsImages: row.supportsImages === true,
  }
}

function parseChannel(raw, path) {
  const row = obj(raw, path)
  return {
    id: str(row.id, `${path}.id`),
    name: str(row.name, `${path}.name`),
    baseUrl: str(row.baseUrl, `${path}.baseUrl`),
    protocol: oneOf(row.protocol, protocols, `${path}.protocol`),
    enabled: bool(row.enabled, `${path}.enabled`),
    models: arr(row.models, `${path}.models`).map((item, index) => parseModel(item, `${path}.models[${index}]`)),
    hasKey: bool(row.hasKey, `${path}.hasKey`),
    maskedKey: strOrNull(row.maskedKey, `${path}.maskedKey`),
  }
}

export function parseAgentSettings(raw) {
  const row = obj(raw, 'settings')
  if ('apiKey' in row) fail('settings.apiKey', '响应不得包含密钥')
  return {
    revision: int(row.revision, 'settings.revision'),
    channels: arr(row.channels, 'settings.channels').map((item, index) => parseChannel(item, `settings.channels[${index}]`)),
    defaultSelection: row.defaultSelection === null || row.defaultSelection === undefined ? null : parseSelection(row.defaultSelection, 'settings.defaultSelection'),
  }
}

function parseScope(raw, path) {
  const row = obj(raw, path)
  return {
    sourceAccount: str(row.sourceAccount, `${path}.sourceAccount`),
    marketId: str(row.marketId, `${path}.marketId`),
    asin: str(row.asin, `${path}.asin`),
    endDate: str(row.endDate, `${path}.endDate`),
    displayCurrency: oneOf(row.displayCurrency, displayCurrencies, `${path}.displayCurrency`),
  }
}

export function parseEvidenceRef(raw, path = 'evidence') {
  const row = obj(raw, path)
  return {
    id: str(row.id, `${path}.id`),
    toolName: str(row.toolName, `${path}.toolName`),
    retrievedAt: str(row.retrievedAt, `${path}.retrievedAt`),
    scope: parseScope(row.scope, `${path}.scope`),
    endpoint: str(row.endpoint, `${path}.endpoint`),
    generatedAt: strOrNull(row.generatedAt, `${path}.generatedAt`),
    completeness: strOrNull(row.completeness, `${path}.completeness`),
    truncated: bool(row.truncated, `${path}.truncated`),
    // Server-generated local route; kept as text only, never rendered as a link to another application.
    link: str(row.link, `${path}.link`),
  }
}

export function parseResearchRef(raw, path = 'research') {
  const row = obj(raw, path)
  return {
    id: str(row.id, `${path}.id`),
    kind: oneOf(row.kind, ['competitorSnapshot'], `${path}.kind`),
    projectId: str(row.projectId, `${path}.projectId`),
    projectName: str(row.projectName, `${path}.projectName`),
    siteCode: oneOf(row.siteCode, researchSites, `${path}.siteCode`),
    date: str(row.date, `${path}.date`),
    retrievedAt: str(row.retrievedAt, `${path}.retrievedAt`),
    itemCount: int(row.itemCount, `${path}.itemCount`),
    availableCount: int(row.availableCount, `${path}.availableCount`),
    state: oneOf(row.state, researchStates, `${path}.state`),
  }
}

// ---------------------------------------------------------------- M6: operating goals & constraints (docs/agent/M6-KNOWLEDGE.md)

const knowledgeDate = (value, path) => {
  const text = str(value, path)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) fail(path, '不是 YYYY-MM-DD')
  return text
}

function parseKnowledgeScope(raw, path) {
  const row = obj(raw, path)
  return {
    sourceAccount: str(row.sourceAccount, `${path}.sourceAccount`),
    marketId: str(row.marketId, `${path}.marketId`),
    asin: str(row.asin, `${path}.asin`),
    displayCurrency: oneOf(row.displayCurrency, displayCurrencies, `${path}.displayCurrency`),
  }
}

/** Strict: an unknown kind/status, a non-positive version, a malformed date or a reversed interval rejects the payload. */
export function parseKnowledgeEntry(raw, path = 'knowledge') {
  const row = obj(raw, path)
  const version = int(row.version, `${path}.version`)
  if (version < 1) fail(`${path}.version`, '不是正整数')
  const id = str(row.id, `${path}.id`)
  if (id === '') fail(`${path}.id`, '是空文本')
  const validFrom = knowledgeDate(row.validFrom, `${path}.validFrom`)
  const validTo = knowledgeDate(row.validTo, `${path}.validTo`)
  if (validFrom > validTo) fail(`${path}.validTo`, '早于 validFrom')
  return {
    id,
    version,
    kind: oneOf(row.kind, knowledgeKinds, `${path}.kind`),
    title: str(row.title, `${path}.title`),
    content: str(row.content, `${path}.content`),
    source: str(row.source, `${path}.source`),
    scope: parseKnowledgeScope(row.scope, `${path}.scope`),
    validFrom,
    validTo,
    status: oneOf(row.status, knowledgeStatuses, `${path}.status`),
    createdAt: str(row.createdAt, `${path}.createdAt`),
    updatedAt: str(row.updatedAt, `${path}.updatedAt`),
    confirmedAt: strOrNull(row.confirmedAt, `${path}.confirmedAt`),
  }
}

/** Unique ids, at most 200 entries; the service never truncates implicitly, so more is a protocol error. */
export function parseKnowledgeList(raw) {
  const row = obj(raw, 'knowledgeList')
  const asOf = knowledgeDate(row.asOf, 'knowledgeList.asOf')
  const items = arr(row.items, 'knowledgeList.items').map((item, index) => parseKnowledgeEntry(item, `knowledgeList.items[${index}]`))
  if (items.length > 200) fail('knowledgeList.items', '超过 200 条')
  if (new Set(items.map((item) => item.id)).size !== items.length) fail('knowledgeList.items', 'id 重复')
  return { asOf, items }
}

/** Legacy messages have no `knowledge`: default to none. Exact snapshots, at most 5, unique ids. */
export function parseMessageKnowledge(raw, path) {
  if (raw === undefined || raw === null) return []
  const list = arr(raw, path).map((item, index) => parseKnowledgeEntry(item, `${path}[${index}]`))
  if (list.length > 5) fail(path, '超过 5 条')
  if (new Set(list.map((item) => item.id)).size !== list.length) fail(path, 'id 重复')
  return list
}

function parseAdvice(raw, path) {
  const row = obj(raw, path)
  return {
    id: str(row.id, `${path}.id`),
    kind: oneOf(row.kind, ['negative', 'bid', 'budget', 'observe', 'isolate', 'scale'], `${path}.kind`),
    status: oneOf(row.status, ['pendingReview'], `${path}.status`),
    title: str(row.title, `${path}.title`),
    reason: str(row.reason, `${path}.reason`),
    risks: arr(row.risks, `${path}.risks`).map((item, index) => str(item, `${path}.risks[${index}]`)),
    recheck: arr(row.recheck, `${path}.recheck`).map((item, index) => str(item, `${path}.recheck[${index}]`)),
    cautions: row.cautions === undefined || row.cautions === null ? [] : arr(row.cautions, `${path}.cautions`).map((item, index) => str(item, `${path}.cautions[${index}]`)),
  }
}

function parseMessage(raw, path) {
  const row = obj(raw, path)
  const message = {
    id: str(row.id, `${path}.id`),
    role: oneOf(row.role, messageRoles, `${path}.role`),
    text: str(row.text, `${path}.text`),
    thinking: typeof row.thinking === 'string' ? row.thinking : '',
    timestamp: str(row.timestamp, `${path}.timestamp`),
    images: row.images === undefined || row.images === null ? [] : arr(row.images, `${path}.images`).map((item, index) => {
      const image = obj(item, `${path}.images[${index}]`)
      return { name: str(image.name, `${path}.images[${index}].name`), mimeType: oneOf(image.mimeType, imageTypes, `${path}.images[${index}].mimeType`) }
    }),
    advice: row.advice === undefined || row.advice === null ? [] : arr(row.advice, `${path}.advice`).map((item, index) => parseAdvice(item, `${path}.advice[${index}]`)),
    adviceIssue: row.adviceIssue === undefined || row.adviceIssue === null ? null : (() => {
      const issue = obj(row.adviceIssue, `${path}.adviceIssue`)
      return { code: str(issue.code, `${path}.adviceIssue.code`), message: str(issue.message, `${path}.adviceIssue.message`) }
    })(),
    researchIds: row.researchIds === undefined || row.researchIds === null ? [] : arr(row.researchIds, `${path}.researchIds`).map((item, index) => str(item, `${path}.researchIds[${index}]`)),
    // M6: immutable snapshots of the confirmed knowledge versions sent with THIS user message (legacy => []).
    knowledge: parseMessageKnowledge(row.knowledge, `${path}.knowledge`),
  }
  if (message.advice.length > 0 && message.role !== 'assistant') fail(`${path}.advice`, '用户消息不得携带建议')
  if (message.researchIds.length > 0 && message.role !== 'user') fail(`${path}.researchIds`, '助手消息不得携带研究引用')
  if (message.knowledge.length > 0 && message.role !== 'user') fail(`${path}.knowledge`, '助手消息不得携带知识快照')
  return message
}

function summary(raw, path) {
  const row = obj(raw, path)
  return {
    id: str(row.id, `${path}.id`),
    title: str(row.title, `${path}.title`),
    selection: parseSelection(row.selection, `${path}.selection`),
    state: oneOf(row.state, sessionStates, `${path}.state`),
    createdAt: str(row.createdAt, `${path}.createdAt`),
    updatedAt: str(row.updatedAt, `${path}.updatedAt`),
    lastError: row.lastError === null || row.lastError === undefined ? null : (() => {
      const error = obj(row.lastError, `${path}.lastError`)
      return { code: str(error.code, `${path}.lastError.code`), message: str(error.message, `${path}.lastError.message`) }
    })(),
    businessScope: row.businessScope === null || row.businessScope === undefined ? null : parseScope(row.businessScope, `${path}.businessScope`),
    compaction: row.compaction === null || row.compaction === undefined ? { count: 0, lastAt: null, tokensBefore: null } : (() => {
      const info = obj(row.compaction, `${path}.compaction`)
      return { count: int(info.count, `${path}.compaction.count`), lastAt: strOrNull(info.lastAt, `${path}.compaction.lastAt`), tokensBefore: info.tokensBefore === null || info.tokensBefore === undefined ? null : int(info.tokensBefore, `${path}.compaction.tokensBefore`) }
    })(),
  }
}

export const parseConversationSummary = (raw, path = 'session') => summary(raw, path)

export function parseConversation(raw, path = 'session') {
  const row = obj(raw, path)
  return {
    ...summary(row, path),
    messages: arr(row.messages, `${path}.messages`).map((item, index) => parseMessage(item, `${path}.messages[${index}]`)),
    evidence: row.evidence === undefined || row.evidence === null ? [] : arr(row.evidence, `${path}.evidence`).map((item, index) => parseEvidenceRef(item, `${path}.evidence[${index}]`)),
    research: row.research === undefined || row.research === null ? [] : arr(row.research, `${path}.research`).map((item, index) => parseResearchRef(item, `${path}.research[${index}]`)),
  }
}

export function parseSessionList(raw) {
  return arr(obj(raw, 'sessions').sessions, 'sessions.sessions').map((item, index) => summary(item, `sessions.sessions[${index}]`))
}

export function parseTestResult(raw) {
  const row = obj(raw, 'test')
  if (row.ok !== true) fail('test.ok', '不是 true')
  return { ok: true, text: str(row.text, 'test.text'), elapsedMs: int(row.elapsedMs, 'test.elapsedMs'), toolCallVerified: bool(row.toolCallVerified, 'test.toolCallVerified') }
}

function parseRecommendation(raw, path) {
  const row = obj(raw, path)
  return {
    modelId: str(row.modelId, `${path}.modelId`),
    provider: oneOf(row.provider, ['deepseek', 'anthropic', 'openai'], `${path}.provider`),
    contextWindow: int(row.contextWindow, `${path}.contextWindow`),
    maxTokens: int(row.maxTokens, `${path}.maxTokens`),
    catalogMaxOutput: int(row.catalogMaxOutput, `${path}.catalogMaxOutput`),
    supportsImages: bool(row.supportsImages, `${path}.supportsImages`),
    source: str(row.source, `${path}.source`),
    note: str(row.note, `${path}.note`),
  }
}

export function parseRecommendationEnvelope(raw) {
  const row = obj(raw, 'recommendation')
  return row.recommendation === null || row.recommendation === undefined ? null : parseRecommendation(row.recommendation, 'recommendation.recommendation')
}

export function parseDiscovery(raw) {
  const row = obj(raw, 'discovery')
  return {
    models: arr(row.models, 'discovery.models').map((item, index) => {
      const model = obj(item, `discovery.models[${index}]`)
      return { id: str(model.id, `discovery.models[${index}].id`), name: str(model.name, `discovery.models[${index}].name`), recommendation: model.recommendation === null || model.recommendation === undefined ? null : parseRecommendation(model.recommendation, `discovery.models[${index}].recommendation`) }
    }),
    truncated: bool(row.truncated, 'discovery.truncated'),
    source: oneOf(row.source, ['channel-api'], 'discovery.source'),
  }
}

export function parseBusinessOptions(raw) {
  const row = obj(raw, 'options')
  if (row.available !== true) fail('options.available', '不是 true')
  return {
    available: true,
    businessDate: str(row.businessDate, 'options.businessDate'),
    defaultEndDate: str(row.defaultEndDate, 'options.defaultEndDate'),
    timeZone: str(row.timeZone, 'options.timeZone'),
    currencies: arr(row.currencies, 'options.currencies').map((item, index) => str(item, `options.currencies[${index}]`)),
    shops: arr(row.shops, 'options.shops').map((item, index) => {
      const shop = obj(item, `options.shops[${index}]`)
      return { sourceAccount: str(shop.sourceAccount, `options.shops[${index}].sourceAccount`), marketId: str(shop.marketId, `options.shops[${index}].marketId`), label: str(shop.label, `options.shops[${index}].label`), siteCode: strOrNull(shop.siteCode, `options.shops[${index}].siteCode`) }
    }),
  }
}

export function parseResearchOptions(raw) {
  const row = obj(raw, 'researchOptions')
  return {
    businessDate: str(row.businessDate, 'researchOptions.businessDate'),
    timeZone: str(row.timeZone, 'researchOptions.timeZone'),
    projects: arr(row.projects, 'researchOptions.projects').map((item, index) => {
      const project = obj(item, `researchOptions.projects[${index}]`)
      return {
        projectId: str(project.projectId, `researchOptions.projects[${index}].projectId`),
        name: str(project.name, `researchOptions.projects[${index}].name`),
        sites: arr(project.sites, `researchOptions.projects[${index}].sites`).map((entry, at) => {
          const site = obj(entry, `researchOptions.projects[${index}].sites[${at}]`)
          return { siteCode: oneOf(site.siteCode, researchSites, `researchOptions.projects[${index}].sites[${at}].siteCode`), label: str(site.label, `researchOptions.projects[${index}].sites[${at}].label`) }
        }),
      }
    }),
  }
}

export function parseResearchDetail(raw) {
  const row = obj(raw, 'researchDetail')
  return { reference: parseResearchRef(row.reference, 'researchDetail.reference'), data: obj(row.data, 'researchDetail.data') }
}

export function parseEvidenceDetail(raw) {
  const row = obj(raw, 'evidenceDetail')
  if (!('data' in row)) fail('evidenceDetail.data', '缺失')
  return { reference: parseEvidenceRef(row.reference, 'evidenceDetail.reference'), data: row.data }
}

/** Strict NDJSON frame: an unknown or malformed frame is a visible protocol error, never silently skipped. */
export function parseFrame(raw) {
  const row = obj(raw, 'frame')
  const type = oneOf(row.type, ['start', 'delta', 'thinking', 'tool', 'compaction', 'evidence', 'done', 'error'], 'frame.type')
  switch (type) {
    case 'start': return { type, sessionId: str(row.sessionId, 'frame.sessionId') }
    case 'delta': return { type, text: str(row.text, 'frame.text') }
    case 'thinking': return { type, text: str(row.text, 'frame.text') }
    case 'tool': return { type, name: str(row.name, 'frame.name'), phase: oneOf(row.phase, ['start', 'end'], 'frame.phase') }
    case 'compaction': return { type, phase: oneOf(row.phase, ['start', 'end', 'failed'], 'frame.phase'), message: row.message === undefined || row.message === null ? null : str(row.message, 'frame.message') }
    case 'evidence': return { type, reference: parseEvidenceRef(row.reference, 'frame.reference') }
    case 'done': return { type, session: parseConversation(row.session, 'frame.session') }
    case 'error': return { type, code: str(row.code, 'frame.code'), message: str(row.message, 'frame.message') }
    default: return fail('frame.type', '未知帧')
  }
}

export const decodeFrame = (line) => {
  let raw
  try { raw = JSON.parse(line) } catch { throw new Error('流内出现非 JSON 行') }
  return parseFrame(raw)
}

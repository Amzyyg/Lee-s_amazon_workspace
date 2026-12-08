// Offline DOM-host checks of the admin group. A hand-rolled element tree stands in for the browser: no bundler, no
// jsdom, no network. Each page is entered through the same contract the shell uses (createPages(main, read)), and its
// request paths, bodies, gate states and abort behaviour are asserted.
import assert from 'node:assert/strict'
import { createPages } from '../index.js'
import { createMcpPage } from '../mcp.js'
import { parseMcpCatalog } from '../mcp-catalog.js'

class Node {
  constructor(tag) {
    this.tagName = tag
    this.children = []
    this.listeners = {}
    this.attributes = {}
    this.className = ''
    this.value = ''
    this.textContent = ''
    this.style = {}
    this.disabled = false
    this.checked = false
    this.files = []
    this.parent = null
  }
  append(...nodes) { for (const node of nodes) { if (node === null || node === undefined) continue; node.parent = this; this.children.push(node) } }
  replaceChildren(...nodes) { this.children = []; this.append(...nodes) }
  addEventListener(name, handler) { (this.listeners[name] ||= []).push(handler) }
  removeEventListener(name, handler) { const list = this.listeners[name]; if (list) this.listeners[name] = list.filter((item) => item !== handler) }
  setAttribute(name, value) { this.attributes[name] = String(value) }
  getAttribute(name) { return this.attributes[name] ?? null }
  removeAttribute(name) { delete this.attributes[name] }
  remove() { if (this.parent) this.parent.children = this.parent.children.filter((child) => child !== this) }
  emit(name, event = {}) { for (const handler of [...(this.listeners[name] || [])]) handler({ target: this, preventDefault() {}, ...event }) }
  get text() { return `${this.textContent}${this.children.map((child) => child.text || '').join('')}` }
}

const walk = (node) => [node, ...node.children.flatMap((child) => walk(child))]
const flush = () => new Promise((resolve) => setImmediate(resolve))
const findText = (root, label) => walk(root).find((node) => node.textContent === label)
const findTextIncludes = (root, label) => walk(root).find((node) => typeof node.textContent === 'string' && node.textContent.includes(label))
const findByClass = (root, part) => walk(root).filter((node) => typeof node.className === 'string' && node.className.includes(part))
const textOf = (root) => walk(root).map((node) => node.textContent || '').join('\n')

const oldDocument = globalThis.document
const oldWindow = globalThis.window
const oldFetch = globalThis.fetch
const oldNode = globalThis.Node
let confirmAnswer = true
globalThis.Node = Node
globalThis.document = { createElement: (tag) => new Node(tag), visibilityState: 'visible' }
globalThis.window = { confirm: () => confirmAnswer }

/** Minimal Response stand-in; `stream` is an array of Uint8Array chunks for NDJSON endpoints. */
function response(body, { status = 200, contentType = 'application/json', stream = null } = {}) {
  const chunks = stream ? [...stream] : null
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: (name) => name.toLowerCase() === 'content-type' ? contentType : null },
    body: chunks === null ? null : {
      getReader: () => ({ read: async () => chunks.length ? { done: false, value: chunks.shift() } : { done: true, value: undefined }, cancel: async () => {} }),
    },
    json: async () => body,
  }
}

const record = { requests: [] }
function installFetch(handler) {
  record.requests = []
  globalThis.fetch = async (path, options = {}) => {
    const entry = { path, method: options.method || 'GET', body: options.body === undefined ? null : JSON.parse(options.body), signal: options.signal, headers: options.headers || {} }
    record.requests.push(entry)
    return handler(entry)
  }
}

try {
  // ---------------------------------------------------------------- page contract
  const main = new Node('main')
  const readCalls = []
  const read = async (path, payload, signal) => { readCalls.push({ path, payload, signal }); throw new Error(`unexpected read ${path}`) }
  const pages = createPages(main, read)
  assert.deepEqual(Object.keys(pages).sort(), ['agent', 'collection', 'data', 'keys', 'mcp', 'models', 'usage'])
  for (const [id, page] of Object.entries(pages)) {
    assert.equal(typeof page.enter, 'function', `${id}.enter`)
    assert.equal(typeof page.stop, 'function', `${id}.stop`)
  }

  // ---------------------------------------------------------------- data: catalog → dataset → preview pager
  const dataMain = new Node('main')
  const dataReads = []
  const dataRead = async (path, payload, signal) => {
    dataReads.push({ path, payload, signal })
    if (path.startsWith('/api/data/datasets?') || path === '/api/data/datasets') {
      return { queryEcho: { text: '', layer: 'all' }, rows: [{ datasetId: 'mart.sales', displayName: '销售', layer: 'mart', description: null, isProtected: false, protectionReason: null, rowCountEstimate: null, recordOrderingRule: 'posted_date DESC', freshnessAsOf: null, allowlisted: true }], count: 1, page: 1, pageSize: 1, warnings: [] }
    }
    if (path === '/api/data/datasets/mart.sales') {
      return { queryEcho: { datasetId: 'mart.sales' }, item: { datasetId: 'mart.sales', displayName: '销售', layer: 'mart', description: null, isProtected: false, protectionReason: null, rowCountEstimate: null, recordOrderingRule: 'posted_date DESC', freshnessAsOf: null, allowlisted: true } }
    }
    if (path.endsWith('/schema')) {
      return { queryEcho: { datasetId: 'mart.sales' }, rows: [{ fieldName: 'amount', dataType: 'numeric', explanation: null, isRedacted: false, nullable: true }], count: 1, warnings: [] }
    }
    if (path.includes('/preview')) {
      const page = Number(new URLSearchParams(path.split('?')[1]).get('page'))
      const pageSize = Number(new URLSearchParams(path.split('?')[1]).get('pageSize'))
      return { queryEcho: { datasetId: 'mart.sales', page, pageSize }, rows: [{ amount: { valueState: 'null', display: 'NULL', fullValue: null, isJson: false, length: null } }], fields: ['amount'], page, pageSize, count: null, recordOrderingRule: 'posted_date DESC', warnings: [] }
    }
    throw new Error(`unexpected read ${path}`)
  }
  const data = createPages(dataMain, dataRead).data
  data.enter()
  await flush()
  assert.equal(dataReads[0].path, '/api/data/datasets')
  const item = findByClass(dataMain, 'adm-list__item')[0]
  assert.ok(item, 'catalog row rendered')
  item.emit('click')
  await flush()
  assert.ok(dataReads.some((call) => call.path === '/api/data/datasets/mart.sales'))
  assert.ok(dataReads.some((call) => call.path === '/api/data/datasets/mart.sales/schema'))
  findText(dataMain, '预览').emit('click')
  await flush()
  const previewCall = dataReads.find((call) => call.path.includes('/preview'))
  assert.ok(previewCall.path.includes('page=1') && previewCall.path.includes('pageSize=50'))
  assert.ok(textOf(dataMain).includes('总数未知'), 'preview has no total: the pager says so')
  findByClass(dataMain, 'adm-cell')[0].emit('click')
  assert.ok(textOf(dataMain).includes('状态 null'), 'cell inspector shows the value state')
  const signalBeforeStop = dataReads.at(-1).signal
  data.stop()
  assert.equal(signalBeforeStop.aborted, true, 'stop aborts in-flight reads')
  assert.equal(dataMain.children.length, 0, 'stop clears its DOM')

  // ---------------------------------------------------------------- collection: server gate + started run
  const collectionMain = new Node('main')
  const collectionReads = []
  const collectionStatus = {
    item: {
      capabilities: [
        { capabilityKey: 'recentTwoDayAdsSales', label: '近两日', windowDescription: '近两日窗口', available: false, unavailableReason: '同一来源范围内已有一次被接受的运行尚未结束。', activeRunId: null, blockCode: 'activeRun' },
        { capabilityKey: 'todaySpSales', label: '今日 SP', windowDescription: '今日窗口', available: true, unavailableReason: null, activeRunId: null, blockCode: null },
        { capabilityKey: 'salesYesterdayToday', label: '销售', windowDescription: '昨日/今日窗口', available: false, unavailableReason: '调度器不可达', activeRunId: null, blockCode: 'schedulerUnreachable' },
      ],
      latestRuns: [],
      backfill: { active: true, description: '历史回填进行中', phase: 'initial60Day' },
      checkedAt: '2026-03-31T08:00:00+08:00',
    },
  }
  installFetch((request) => {
    if (request.path === '/api/collection/runs' && request.method === 'POST') {
      collectionReads.push(request)
      return response({ queryEcho: { capabilityKey: request.body.capabilityKey }, item: { runId: 'run-new', capabilityKey: request.body.capabilityKey, state: 'queued', progress: null, requestedAt: '2026-03-31T08:00:01+08:00', startedAt: null, finishedAt: null, errorSummary: null, warnings: [], window: null } })
    }
    throw new Error(`unexpected fetch ${request.path}`)
  })
  const collectionRead = async (path) => {
    collectionReads.push({ path })
    if (path === '/api/collection/status') return collectionStatus
    if (path.startsWith('/api/collection/runs')) return { queryEcho: { page: 1, pageSize: 25 }, rows: [], count: 0, page: 1, pageSize: 25 }
    throw new Error(`unexpected read ${path}`)
  }
  const collection = createPages(collectionMain, collectionRead).collection
  collection.enter()
  await flush()
  assert.ok(textOf(collectionMain).includes('历史回填进行中'), 'backfill banner is shown')
  assert.ok(textOf(collectionMain).includes('Start 已禁用：同一来源范围内已有一次被接受的运行尚未结束。'), 'server reason is shown verbatim')
  const startButtons = walk(collectionMain).filter((node) => node.textContent === '提交固定采集任务')
  assert.equal(startButtons.length, 3)
  assert.equal(startButtons.filter((node) => node.disabled).length, 2, 'only the server-available capability can be submitted')
  const enabled = startButtons.find((node) => !node.disabled)
  enabled.emit('click')
  await flush()
  await flush()
  const started = collectionReads.find((call) => call.method === 'POST')
  assert.deepEqual(started.body, { capabilityKey: 'todaySpSales' }, 'the client sends only the capability key')
  collection.stop()

  // ---------------------------------------------------------------- keys: write-only secret
  const keysMain = new Node('main')
  const provider = { providerId: 'xydc', name: 'XYDC', interfaceId: 'xydc.mcp', unit: 'credits', unitLabel: '积分', countingRule: '每页 1 积分', state: 'documented', unavailableReason: null, credentials: [{ credentialId: 'c1', providerId: 'xydc', maskedHint: '…1234', priority: 1, state: 'active', createdAt: '2026-03-01T00:00:00+08:00', updatedAt: '2026-03-01T00:00:00+08:00', lastInvalidAt: null }], ring: { providerId: 'xydc', active: 1, invalid: 0, disabled: 0, total: 1 }, consumers: [] }
  const sharedOptions = { providers: [provider], modules: [], consumers: [], projects: [], sites: [], runStates: [], channels: [], usageLimits: { dailyMaxDays: 31, weeklyMaxWeeks: 12 }, businessTimeZone: 'Asia/Shanghai', businessDate: '2026-03-31', asOf: null }
  const keyWrites = []
  installFetch((request) => {
    keyWrites.push(request)
    return response({ credential: { ...provider.credentials[0], credentialId: 'c2', maskedHint: '…9999' } })
  })
  const keys = createPages(keysMain, async (path) => { if (path === '/api/shared-services/options') return sharedOptions; throw new Error(`unexpected read ${path}`) }).keys
  keys.enter()
  await flush()
  assert.ok(textOf(keysMain).includes('…1234'), 'only the masked hint is rendered')
  const password = walk(keysMain).find((node) => node.type === 'password')
  password.value = 'super-secret-value'
  const form = walk(keysMain).find((node) => node.tagName === 'form')
  form.emit('submit')
  assert.equal(password.value, '', 'the field is cleared before the response is awaited')
  await flush()
  const created = keyWrites.find((call) => call.path === '/api/shared-services/credentials')
  assert.deepEqual(created.body, { providerId: 'xydc', secret: 'super-secret-value' })
  assert.ok(!walk(keysMain).some((node) => node.textContent === 'super-secret-value'), 'the secret is never rendered back')
  keys.stop()

  // ---------------------------------------------------------------- mcp: published static documentation catalogue
  const mcpMain = new Node('main')
  const mcpFixture = {
    schemaVersion: 1,
    collectedAt: '2026-01-01T00:00:00Z',
    notes: { fieldContract: '仅采用官方来源；未调用 tools/list 或 tools/call。' },
    providers: [{ id: 'acme', name: 'ACME', endpoint: 'https://mcp.acme.example/mcp', authDescription: 'Authorization: Bearer <token>', fieldContract: '字段来自官方文档。', notes: '未在线验证。' }],
    categories: [{ id: 'ads', name: '广告' }],
    sources: [{ id: 'acme-docs', title: 'ACME 官方文档', url: 'https://docs.acme.example/mcp', kind: 'official-docs', retrievedAt: '2026-01-01', notes: '官方文档。' }],
    tools: [{
      id: 'acme:ad_overview', providerId: 'acme', categoryId: 'ads', name: 'ad_overview', title: '广告概览', description: '近 7 天广告规模。',
      interfaceKind: 'official-mcp', availability: 'documented',
      requestFields: [{ path: 'asin', type: 'String', required: true, description: '目标 ASIN', sourceIds: ['acme-docs'], evidence: 'documentation' }],
      responseFields: [{ path: 'rows', type: 'List', required: null, description: '结果行', sourceIds: ['acme-docs'], evidence: 'example', example: ['a'] }],
      sourceIds: ['acme-docs'], gaps: ['官方 MCP schema 未取得。'], monitoringNotes: '每日建议。',
      creditRule: '每次调用消耗 5 Credits', costNote: '以后台账单为准。', billingSourceIds: ['acme-docs'],
    }],
  }
  const mcp = createMcpPage(mcpMain, async (path) => { throw new Error(`mcp must not read ${path}`) }, { loadCatalog: async () => parseMcpCatalog(mcpFixture) })
  mcp.enter()
  await flush()
  assert.ok(textOf(mcpMain).includes('广告概览'), 'the catalogue entry is listed')
  assert.ok(textOf(mcpMain).includes('ad_overview'))
  assert.ok(textOf(mcpMain).includes('官方 MCP（文档记录）'))
  assert.ok(textOf(mcpMain).includes('MCP 请求字段（按来源记录）（1 条字段记录）'), 'the field table is rendered instead of a JSON dump')
  assert.ok(textOf(mcpMain).includes('必填'), 'the required flag is rendered')
  assert.ok(textOf(mcpMain).includes('证据：文档'))
  assert.ok(textOf(mcpMain).includes('未解决的资料缺口'), 'the documented gaps are shown')
  assert.ok(textOf(mcpMain).includes('计费来源'))
  const sourceLink = walk(mcpMain).find((node) => node.tagName === 'a' && node.textContent === 'acme-docs')
  assert.equal(sourceLink.href, 'https://docs.acme.example/mcp', 'a published source links to its official documentation')
  assert.ok(textOf(mcpMain).includes('仅文档目录，未连接服务'), 'the page states it is not a live connection')
  findText(mcpMain, '汇总').emit('click')
  assert.ok(textOf(mcpMain).includes('跨提供方接口比较'), 'the 汇总 tab compares providers')
  assert.ok(textOf(mcpMain).includes('计费单位与返回数据集不同'))
  findText(mcpMain, 'ACME').emit('click')
  assert.ok(textOf(mcpMain).includes('MCP 响应字段（按来源记录）'))
  const mcpSearch = walk(mcpMain).find((node) => node.tagName === 'input' && String(node.placeholder).includes('字段路径'))
  mcpSearch.value = 'no-such-tool'
  let mcpForm = mcpSearch
  while (mcpForm && mcpForm.tagName !== 'form') mcpForm = mcpForm.parent
  mcpForm.emit('submit')
  assert.ok(textOf(mcpMain).includes('没有匹配的目录记录'), 'category/keyword filtering still works')
  mcp.stop()
  assert.equal(mcpMain.children.length, 0, 'stop clears the catalogue DOM')

  // A missing catalogue is an explicit error with a retry: no fallback list, no generic JSON viewer.
  const missingMain = new Node('main')
  const missing = createMcpPage(missingMain, async (path) => { throw new Error(`unexpected read ${path}`) }, { loadCatalog: async () => { throw new Error('HTTP 404：无法读取本站 mcp/catalog.json') } })
  missing.enter()
  await flush()
  assert.ok(textOf(missingMain).includes('目录读取失败'))
  assert.ok(textOf(missingMain).includes('mcp/catalog.json'))
  assert.ok(!textOf(missingMain).includes('广告概览'), 'no fallback catalogue is fabricated')
  assert.ok(findText(missingMain, '重新读取目录'), 'an explicit retry is offered')
  missing.stop()

  // ---------------------------------------------------------------- usage: default range and honest units
  const usageMain = new Node('main')
  const usageReads = []
  installFetch(() => response({}))
  const usage = createPages(usageMain, async (path) => {
    usageReads.push(path)
    if (path === '/api/shared-services/options') return sharedOptions
    if (path.startsWith('/api/shared-services/runs')) return { runs: [], limit: 50, offset: 0, hasMore: false, businessDate: '2026-03-31', queryEcho: { providerId: null, siteCode: null, moduleKey: null, interfaceId: null, state: [], channel: null } }
    if (path.startsWith('/api/shared-services/usage')) {
      const params = new URLSearchParams(path.split('?')[1])
      return { granularity: params.get('granularity'), rows: [{ periodStart: '2026-03-01', periodEnd: '2026-03-01', projectId: 'p1', siteCode: 'UK', projectName: null, projectActive: true, siteActive: true, moduleKey: 'top100', providerId: 'xydc', interfaceId: 'xydc.mcp', unit: 'credits', unitLabel: '积分', chargeState: 'unknown', quantity: null, attempts: 2, sentRequests: 1, failedSends: 0, notSentAttempts: 1, notes: [] }], appliedFrom: params.get('from'), appliedTo: params.get('to'), businessDate: '2026-03-31', queryEcho: { projectId: null, siteCode: null, moduleKey: null, providerId: null, interfaceId: null, granularity: params.get('granularity'), from: params.get('from'), to: params.get('to') } }
    }
    throw new Error(`unexpected read ${path}`)
  }).usage
  usage.enter()
  await flush()
  findText(usageMain, '用量').emit('click')
  await flush()
  const usagePath = usageReads.find((path) => path.startsWith('/api/shared-services/usage'))
  assert.ok(usagePath.includes('granularity=daily') && usagePath.includes('from=2026-03-18') && usagePath.includes('to=2026-03-31'), 'daily default range is the last 14 business days')
  assert.ok(textOf(usageMain).includes('不计算合计'), 'an unknown quantity blocks the group total')
  usage.stop()

  // ---------------------------------------------------------------- models: reorder sends every id
  const modelsMain = new Node('main')
  const modelWrites = []
  const settings = { translation: [{ id: 't1', purpose: 'translation', channel: 'a', baseUrl: 'https://a', model: 'm1', secretHint: '…1111', enabled: true, priority: 1 }, { id: 't2', purpose: 'translation', channel: 'b', baseUrl: 'https://b', model: 'm2', secretHint: '…2222', enabled: true, priority: 2 }], jev: [], jevStatus: 'pending' }
  installFetch((request) => {
    modelWrites.push(request)
    return response(settings)
  })
  const models = createPages(modelsMain, async (path) => {
    if (path === '/api/model-settings') return settings
    if (path === '/api/translations/automation') return { enabled: false, intervalMinutes: 10, sync: { state: 'notConfigured', desiredRevision: null, appliedRevision: null, lastSyncedAt: null, errorCode: null }, counts: { total: 0, cached: 0, pending: 0, failed: 0, excluded: 0 }, lastRun: null, schedule: { configured: false, enabled: false, cron: null, reason: '未启用' } }
    throw new Error(`unexpected read ${path}`)
  }).models
  models.enter()
  await flush()
  const down = walk(modelsMain).filter((node) => node.textContent === '下移' && !node.disabled)[0]
  down.emit('click')
  await flush()
  const order = modelWrites.find((call) => call.path === '/api/model-settings/order')
  assert.equal(order.method, 'PUT')
  assert.deepEqual(order.body, { purpose: 'translation', ids: ['t2', 't1'] })
  models.stop()

  // ---------------------------------------------------------------- agent: sessions, stream, cancel
  const agentMain = new Node('main')
  const agentReads = []
  const agentSettings = { revision: 3, channels: [{ id: 'deepseek', name: 'DeepSeek', baseUrl: 'https://api.deepseek.com', protocol: 'openai-completions', enabled: true, hasKey: true, maskedKey: '****abcd', models: [{ id: 'deepseek-chat', name: 'chat', enabled: true, reasoningMode: 'none', thinkingLevels: ['auto', 'off'], contextWindow: 65536, maxTokens: 4096, supportsImages: true }] }], defaultSelection: { channelId: 'deepseek', modelId: 'deepseek-chat', thinkingLevel: 'auto' } }
  const conversation = (messages) => ({ id: 's1', title: '新对话', selection: agentSettings.defaultSelection, state: 'idle', createdAt: '2026-03-31T08:00:00+08:00', updatedAt: '2026-03-31T08:00:00+08:00', lastError: null, businessScope: null, compaction: { count: 0, lastAt: null, tokensBefore: null }, messages, evidence: [], research: [] })
  const userMessage = { id: 'm1', role: 'user', text: '你好', thinking: '', timestamp: '2026-03-31T08:00:00+08:00' }
  const assistantMessage = { id: 'm2', role: 'assistant', text: '第一段第二段', thinking: '', timestamp: '2026-03-31T08:01:00+08:00' }
  let sessionMessages = [userMessage]
  const agentRead = async (path) => {
    agentReads.push(path)
    if (path === '/api/agent/settings') return agentSettings
    if (path === '/api/agent/sessions') return { sessions: [{ ...conversation([]), messages: undefined }] }
    if (path === '/api/agent/sessions/s1') return conversation(sessionMessages)
    throw new Error(`unexpected read ${path}`)
  }
  const ndjson = (frames) => frames.map((frame) => new TextEncoder().encode(`${JSON.stringify(frame)}\n`))
  installFetch((request) => {
    if (request.path === '/api/agent/sessions/s1/messages') {
      sessionMessages = [userMessage, assistantMessage]
      return response(null, { contentType: 'application/x-ndjson', stream: ndjson([
        { type: 'start', sessionId: 's1' },
        { type: 'delta', text: '第一段' },
        { type: 'delta', text: '第二段' },
        { type: 'done', session: conversation(sessionMessages) },
      ]) })
    }
    throw new Error(`unexpected fetch ${request.path}`)
  })
  const agent = createPages(agentMain, agentRead).agent
  agent.enter()
  await flush()
  await flush()
  findByClass(agentMain, 'adm-list__item')[0].emit('click')
  await flush()
  assert.ok(textOf(agentMain).includes('你好'), 'session messages render')
  const area = walk(agentMain).find((node) => node.tagName === 'textarea')
  area.value = '请分析'
  area.emit('input')
  findText(agentMain, '发送').emit('click')
  await flush()
  await flush()
  await flush()
  await flush()
  assert.ok(textOf(agentMain).includes('第一段第二段'), 'streamed assistant text is rendered after the run reconciles')
  assert.ok(agentReads.includes('/api/agent/sessions/s1'))
  agent.stop()
  assert.equal(agentMain.children.length, 0)

  // A stream that never finishes must be aborted by stop().
  const abortMain = new Node('main')
  let pendingSignal = null
  installFetch((request) => {
    pendingSignal = request.signal
    return { ok: true, status: 200, headers: { get: () => 'application/x-ndjson' }, body: { getReader: () => ({ read: () => new Promise(() => {}), cancel: async () => {} }) }, json: async () => null }
  })
  const abortAgent = createPages(abortMain, agentRead).agent
  abortAgent.enter()
  await flush()
  await flush()
  findByClass(abortMain, 'adm-list__item')[0].emit('click')
  await flush()
  const abortArea = walk(abortMain).find((node) => node.tagName === 'textarea')
  abortArea.value = '流式'
  abortArea.emit('input')
  findText(abortMain, '发送').emit('click')
  await flush()
  assert.ok(pendingSignal && !pendingSignal.aborted)
  abortAgent.stop()
  assert.equal(pendingSignal.aborted, true, 'stop aborts the NDJSON stream')

  // A failed Agent settings write must never render the typed key back or keep it in page state.
  const secretMain = new Node('main')
  const secretRequests = []
  installFetch((request) => { secretRequests.push(request); return response({ title: 'settingsInvalid', detail: '渠道配置无效。' }, { status: 400 }) })
  const secretAgent = createPages(secretMain, agentRead).agent
  secretAgent.enter()
  await flush(); await flush()
  findText(secretMain, '模型设置').emit('click')
  const keyInput = walk(secretMain).find((node) => node.type === 'password')
  keyInput.value = 'sk-should-never-render'
  keyInput.emit('input')
  findText(secretMain, '保存设置').emit('click')
  await flush(); await flush()
  const saveCall = secretRequests.find((call) => call.method === 'PUT' && call.path === '/api/agent/settings')
  assert.equal(saveCall.body.channels[0].apiKey, 'sk-should-never-render', 'the typed key is sent exactly once')
  assert.ok(!textOf(secretMain).includes('sk-should-never-render'), 'a failed write never renders the key')
  assert.equal(walk(secretMain).find((node) => node.type === 'password').value, '', 'the password field stays cleared after the failure')
  secretAgent.stop()

  // ---------------------------------------------------------------- agent knowledge: explicit load/create/confirm/select/send
  const knowMain = new Node('main')
  const knowRequests = []
  const knowScope = { sourceAccount: 'store', marketId: 'UK', asin: 'B000000001', endDate: '2026-03-31', displayCurrency: 'CNY' }
  const knowEntry = (overrides = {}) => ({
    id: 'k1', version: 2, kind: 'goal', title: '提价目标', content: '两周内提价 5%', source: '卖家口头',
    scope: { sourceAccount: 'store', marketId: 'UK', asin: 'B000000001', displayCurrency: 'CNY' },
    validFrom: '2026-03-01', validTo: '2026-04-30', status: 'confirmed',
    createdAt: '2026-03-01T00:00:00+08:00', updatedAt: '2026-03-01T00:00:00+08:00', confirmedAt: '2026-03-01T00:00:00+08:00', ...overrides,
  })
  const knowConversation = (messages) => ({ id: 's2', title: '知识对话', selection: agentSettings.defaultSelection, state: 'idle', createdAt: '2026-03-31T08:00:00+08:00', updatedAt: '2026-03-31T08:00:00+08:00', lastError: null, businessScope: knowScope, compaction: { count: 0, lastAt: null, tokensBefore: null }, messages, evidence: [], research: [] })
  const sentMessage = { id: 'm1', role: 'user', text: '旧消息', thinking: '', timestamp: '2026-03-31T08:00:00+08:00', knowledge: [knowEntry()] }
  const knowRead = async (path) => {
    if (path === '/api/agent/settings') return agentSettings
    if (path === '/api/agent/sessions') return { sessions: [{ ...knowConversation([]), messages: undefined }] }
    if (path === '/api/agent/sessions/s2') return knowConversation([sentMessage])
    throw new Error(`unexpected read ${path}`)
  }
  let rejectSend = false
  installFetch((request) => {
    knowRequests.push(request)
    if (request.path === '/api/agent/sessions/s2/knowledge' && request.method === 'GET') return response({ asOf: '2026-03-31', items: [] })
    if (request.path === '/api/agent/sessions/s2/knowledge' && request.method === 'POST') return response(knowEntry({ id: 'k9', version: 1, status: 'draft', title: request.body.title, content: request.body.content, source: request.body.source, validFrom: request.body.validFrom, validTo: request.body.validTo, confirmedAt: null }))
    if (request.path === '/api/agent/sessions/s2/knowledge/k9/confirm') return response(knowEntry({ id: 'k9', version: 2, status: 'confirmed' }))
    if (request.path === '/api/agent/sessions/s2/messages') {
      if (rejectSend) return response({ title: 'knowledgeSelectionInvalid', detail: '所选知识已失效。' }, { status: 409 })
      return response(null, { contentType: 'application/x-ndjson', stream: ndjson([{ type: 'start', sessionId: 's2' }, { type: 'done', session: knowConversation([sentMessage]) }]) })
    }
    throw new Error(`unexpected fetch ${request.path}`)
  })
  const agentKnow = createPages(knowMain, knowRead).agent
  agentKnow.enter()
  await flush(); await flush()
  findByClass(knowMain, 'adm-list__item')[0].emit('click')
  await flush()
  assert.ok(textOf(knowMain).includes('经营目标与约束'), 'the knowledge panel is rendered next to the conversation')
  assert.ok(textOf(knowMain).includes('随本条消息发送的目标与约束'), 'sent versions are shown as immutable history')
  assert.ok(textOf(knowMain).includes('提价目标 · v2'))
  assert.equal(knowRequests.length, 0, 'opening a conversation performs no knowledge request')
  findText(knowMain, '加载目标与约束').emit('click')
  await flush()
  assert.ok(knowRequests.some((call) => call.method === 'GET' && call.path === '/api/agent/sessions/s2/knowledge'), 'the explicit load reads the library')
  assert.ok(textOf(knowMain).includes('此范围内还没有目标或约束。'))

  // Save a DRAFT: only the trimmed write fields are sent (never the scope, never a status).
  const titleInput = walk(knowMain).find((node) => node.getAttribute('maxlength') === '100')
  titleInput.value = ' 提价目标 '
  walk(knowMain).find((node) => node.getAttribute('maxlength') === '2000').value = '两周内提价 5%'
  walk(knowMain).find((node) => node.getAttribute('maxlength') === '300').value = '卖家口头'
  let knowForm = titleInput
  while (knowForm && knowForm.tagName !== 'form') knowForm = knowForm.parent
  const dateInputs = walk(knowForm).filter((node) => node.type === 'date')
  dateInputs.at(-2).value = '2026-03-01'
  dateInputs.at(-1).value = '2026-04-30'
  knowForm.emit('submit')
  await flush(); await flush()
  const createCall = knowRequests.find((call) => call.method === 'POST' && call.path === '/api/agent/sessions/s2/knowledge')
  assert.deepEqual(createCall.body, { kind: 'goal', title: '提价目标', content: '两周内提价 5%', source: '卖家口头', validFrom: '2026-03-01', validTo: '2026-04-30' })
  assert.ok(textOf(knowMain).includes('草稿“提价目标”已保存（v1）'), 'a created entry is always a draft')

  // Confirm the draft version, then select it explicitly.
  findText(knowMain, '确认此版本').emit('click')
  await flush(); await flush()
  const confirmCall = knowRequests.find((call) => call.path === '/api/agent/sessions/s2/knowledge/k9/confirm')
  assert.deepEqual(confirmCall.body, { version: 1 }, 'confirmation carries the exact current version')
  assert.ok(textOf(knowMain).includes('已确认（v2）'))
  const knowCard = walk(knowMain).find((node) => node.tagName === 'label' && node.text === '提价目标')
  const knowCheck = knowCard.children[0]
  assert.equal(knowCheck.disabled, false, 'a confirmed, cutoff-applicable entry is selectable')
  knowCheck.emit('change')
  assert.ok(textOf(knowMain).includes('已选 1/5'), 'selection is explicit only')
  assert.ok(textOf(knowMain).includes('将随下一条消息发送'))

  // Sending carries the exact {id, version} refs and nothing else.
  const composerArea = walk(knowMain).find((node) => node.tagName === 'textarea' && String(node.placeholder).includes('输入问题'))
  composerArea.value = '请按目标分析'
  composerArea.emit('input')
  findText(knowMain, '发送').emit('click')
  await flush(); await flush(); await flush(); await flush()
  const sendCall = knowRequests.find((call) => call.path === '/api/agent/sessions/s2/messages' && call.method === 'POST')
  assert.deepEqual(sendCall.body.knowledgeRefs, [{ id: 'k9', version: 2 }])
  assert.equal(sendCall.body.text, '请按目标分析')
  assert.deepEqual(Object.keys(sendCall.body).sort(), ['knowledgeRefs', 'text'], 'the message body stays explicit')

  // A host rejection of a stale selection keeps the selection, states why and restores the typed text.
  rejectSend = true
  const reselected = walk(knowMain).find((node) => node.tagName === 'label' && node.text === '提价目标').children[0]
  reselected.emit('change')
  const composerAgain = walk(knowMain).find((node) => node.tagName === 'textarea' && String(node.placeholder).includes('输入问题'))
  composerAgain.value = '再试一次'
  composerAgain.emit('input')
  findText(knowMain, '发送').emit('click')
  await flush(); await flush(); await flush(); await flush()
  assert.ok(textOf(knowMain).includes('发送被拒绝，未开始'), 'the knowledge rejection is reported in the knowledge area')
  assert.ok(textOf(knowMain).includes('请重新加载列表'), 'an explicit reload is requested, never an automatic retry')
  assert.ok(textOf(knowMain).includes('已选 1/5'), 'the selection is kept, never silently dropped')
  assert.equal(walk(knowMain).find((node) => node.tagName === 'textarea' && String(node.placeholder).includes('输入问题')).value, '再试一次', 'the refused message text is restored')
  assert.equal(findText(knowMain, '发送').disabled, false, 'no run is left streaming after a rejected send')
  agentKnow.stop()
  assert.equal(knowMain.children.length, 0)

  console.log('admin DOM host: seven pages, catalog/preview pager, collection gate+start, masked key writes, usage defaults, model reorder, mcp catalogue browser + missing-catalogue error, agent stream/abort, failed-settings secret containment, knowledge load/create/confirm/select/send/refusal passed (offline)')
} finally {
  globalThis.document = oldDocument
  globalThis.window = oldWindow
  globalThis.fetch = oldFetch
  globalThis.Node = oldNode
}


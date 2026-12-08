// Offline contract checks of the admin group: response validation, the honest-null rules, the MCP catalogue asset, the
// knowledge gates and the endpoint manifest. Pure functions and local files only — no DOM, no fetch, no network.
import assert from 'node:assert/strict'
import { readFileSync, statSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import {
  parseCatalog, parsePreview, parseCollectionStatus, parseRunHistory, parseSharedOptions, parseRunsPage, parseUsagePage,
  parseModelSettings, parseAutomation, parseAutomationRun, parseDeleted,
} from '../parse.js'
import { usageRange, withinLimits } from '../usage.js'
import { parseConversation, parseKnowledgeEntry, parseKnowledgeList, parseMessageKnowledge } from '../agent-parse.js'
import {
  describeKnowledgeError, describeKnowledgeSendError, isKnowledgeSelectable, isRealDate, knowledgeAvailability, knowledgeContextKey,
  knowledgeListMatchesScope, knowledgeRefsToSend, pruneKnowledgeSelection, toggleKnowledgeSelection, upsertKnowledgeEntry,
  validateKnowledgeDraft,
} from '../knowledge.js'
import { catalogTabs, countOfficialTools, filterCatalogTools, parseMcpCatalog } from '../mcp-catalog.js'
import { catalogUrl } from '../mcp.js'
import { HttpError } from '../api.js'

const manifest = JSON.parse(readFileSync(fileURLToPath(new URL('../endpoints.json', import.meta.url)), 'utf8'))
const catalogPath = fileURLToPath(new URL('../mcp/catalog.json', import.meta.url))
const catalogBytes = readFileSync(catalogPath, 'utf8')
// ---------------------------------------------------------------- manifest
assert.equal(manifest.navIds.length, 7)
assert.deepEqual(manifest.navIds, ['data', 'mcp', 'collection', 'keys', 'usage', 'models', 'agent'])
assert.equal(manifest.upstreams.backend.port, 5080)
assert.equal(manifest.upstreams.agent.port, 5091)
assert.equal(manifest.upstreams.agent.authHeader, 'X-Yfn-Agent-Key')
for (const endpoint of manifest.endpoints) {
  assert.ok(endpoint.id && endpoint.method && endpoint.upstream, `endpoint ${endpoint.id} incomplete`)
  if (endpoint.pathRegex) {
    assert.ok(endpoint.pathRegex.startsWith('^') && endpoint.pathRegex.endsWith('$'), `${endpoint.id} regex must be anchored`)
    assert.ok(!endpoint.pathRegex.includes('.*'), `${endpoint.id} regex must not be a wildcard`)
  }
  if (endpoint.upstream === 'agent') assert.ok(endpoint.method !== 'GET' || /^\/api\/agent\//.test(endpoint.path || '') || (endpoint.pathRegex || '').includes('/api/agent/'), `${endpoint.id} agent path mismatch`)
}
const writes = manifest.endpoints.filter((endpoint) => endpoint.write).map((endpoint) => endpoint.id)
assert.ok(writes.includes('collection.runs.start'))
assert.ok(writes.includes('agent.sessions.messages'))
assert.ok(!manifest.endpoints.some((endpoint) => endpoint.path === '/api/*' || endpoint.pathRegex === '^/api/.*$'))

// ---------------------------------------------------------------- data exploration
const dataset = (overrides = {}) => ({ datasetId: 'mart.sales', displayName: '销售', layer: 'mart', description: null, isProtected: false, protectionReason: null, rowCountEstimate: null, recordOrderingRule: 'posted_date DESC', freshnessAsOf: null, allowlisted: true, ...overrides })
const catalog = (rows) => ({ queryEcho: { text: '', layer: 'all' }, rows, count: rows.length, page: 1, pageSize: 0 })
assert.equal(parseCatalog(catalog([dataset()]), { text: '', layer: 'all' }).rows.length, 1)
assert.throws(() => parseCatalog(catalog([dataset({ allowlisted: false })]), { text: '', layer: 'all' }), /白名单/)
assert.throws(() => parseCatalog({ ...catalog([dataset()]), queryEcho: { text: 'x', layer: 'all' } }, { text: '', layer: 'all' }), /queryEcho/)

const cell = (overrides = {}) => ({ valueState: 'present', display: 'abc', fullValue: 'abc', isJson: false, length: 3, ...overrides })
const preview = (rows, fields = ['name']) => ({ queryEcho: { datasetId: 'd', page: 1, pageSize: 50 }, rows, fields, page: 1, pageSize: 50, count: null, recordOrderingRule: 'r', warnings: [] })
const parsed = parsePreview(preview([{ name: cell() }]), { datasetId: 'd', page: 1, pageSize: 50 })
assert.equal(parsed.count, null, 'preview has no total: a null count must survive')
assert.throws(() => parsePreview(preview([{ name: cell({ valueState: 'null', fullValue: 'leak' }) }]), { datasetId: 'd', page: 1, pageSize: 50 }), /完整值/)
assert.throws(() => parsePreview(preview([{ name: cell({ fullValue: 'abcdef' }) }]), { datasetId: 'd', page: 1, pageSize: 50 }), /长度/)
assert.equal(parsePreview(preview([{ name: cell({ valueState: 'emptyString', display: '', fullValue: '', length: 0 }) }]), { datasetId: 'd', page: 1, pageSize: 50 }).rows[0].name.valueState, 'emptyString')

// ---------------------------------------------------------------- collection
const capability = (overrides = {}) => ({ capabilityKey: 'todaySpSales', label: '今日 SP', windowDescription: '今日', available: true, unavailableReason: null, activeRunId: null, blockCode: null, ...overrides })
const run = (overrides = {}) => ({ runId: 'r1', capabilityKey: 'todaySpSales', state: 'succeeded', progress: null, requestedAt: '2026-03-01T00:00:00+08:00', startedAt: null, finishedAt: null, errorSummary: null, warnings: [], window: null, ...overrides })
const status = (overrides = {}) => ({ item: { capabilities: [capability()], latestRuns: [], backfill: { active: false, description: null, phase: null }, checkedAt: '2026-03-01T00:00:00+08:00', ...overrides } })
assert.equal(parseCollectionStatus(status()).capabilities[0].blockCode, null)
assert.throws(() => parseCollectionStatus(status({ capabilities: [capability({ blockCode: 'invented' })] })), /blockCode/)
assert.equal(parseCollectionStatus(status({ latestRuns: [run({ window: { start: '2026-03-01', end: '2026-03-01', timezone: 'Asia/Shanghai' } })] })).latestRuns[0].window.timezone, 'Asia/Shanghai')
assert.equal(parseRunHistory({ queryEcho: { page: 1, pageSize: 25 }, rows: [run()], count: 1, page: 1, pageSize: 25 }, { page: 1, pageSize: 25 }).count, 1)
assert.throws(() => parseRunHistory({ queryEcho: { page: 2, pageSize: 25 }, rows: [], count: 0, page: 2, pageSize: 25 }, { page: 1, pageSize: 25 }), /queryEcho/)

// ---------------------------------------------------------------- shared services
const credential = (overrides = {}) => ({ credentialId: 'c1', providerId: 'xydc', maskedHint: '…1234', priority: 1, state: 'active', createdAt: '2026-03-01T00:00:00+08:00', updatedAt: '2026-03-01T00:00:00+08:00', lastInvalidAt: null, ...overrides })
const provider = (overrides = {}) => ({ providerId: 'xydc', name: 'XYDC', interfaceId: 'xydc.mcp', unit: 'credits', unitLabel: '积分', countingRule: '每页 1 积分', state: 'documented', unavailableReason: null, credentials: [credential()], ring: { providerId: 'xydc', active: 1, invalid: 0, disabled: 0, total: 1 }, consumers: [{ moduleKey: 'top100', label: 'Top100', interfaceId: 'xydc.mcp' }], ...overrides })
const options = (overrides = {}) => ({ providers: [provider()], modules: [{ moduleKey: 'top100', label: 'Top100', state: 'implemented', unavailableReason: null }], consumers: [{ moduleKey: 'top100', label: 'Top100', providerId: 'xydc', interfaceId: 'xydc.mcp' }], projects: [{ projectId: 'p1', name: '项目', active: true, sites: [{ siteCode: 'UK', label: 'UK', active: true }] }], sites: [{ siteCode: 'UK', label: 'UK' }], runStates: ['pending', 'completed'], channels: ['manual'], usageLimits: { dailyMaxDays: 31, weeklyMaxWeeks: 12 }, businessTimeZone: 'Asia/Shanghai', businessDate: '2026-03-31', asOf: null, ...overrides })
assert.equal(parseSharedOptions(options()).providers[0].interfaceId, 'xydc.mcp')
assert.throws(() => parseSharedOptions(options({ providers: [provider({ credentials: [credential({ secret: 'leak' })] })] })), /密钥/)
assert.throws(() => parseSharedOptions(options({ providers: [provider({ credentials: [credential({ providerId: 'sellersprite' })] })] })), /数据源/)

const opsRun = (overrides = {}) => ({ runId: 'run1', moduleKey: 'top100', projectId: 'p1', siteCode: 'UK', projectName: '项目', projectActive: true, siteActive: true, channel: 'manual', interfaceId: 'xydc.mcp', providerId: 'xydc', state: 'completed', requestedAt: '2026-03-01T00:00:00+08:00', startedAt: null, finishedAt: null, progress: '1.0', resolvedWindow: null, errorCode: null, errorMessage: null, notes: [], missingWeeks: [], ...overrides })
const runsQuery = { providerId: 'xydc', interfaceId: null, moduleKey: null, projectId: null, siteCode: null, states: [], channel: null, limit: 50, offset: 0 }
const runsPage = (runs, overrides = {}) => ({ runs, limit: 50, offset: 0, hasMore: false, businessDate: '2026-03-31', queryEcho: { projectId: null, providerId: 'xydc', siteCode: null, moduleKey: null, interfaceId: null, state: [], channel: null }, ...overrides })
assert.equal(parseRunsPage(runsPage([opsRun()]), runsQuery).runs.length, 1)
assert.throws(() => parseRunsPage(runsPage([opsRun({ providerId: 'sellersprite' })]), runsQuery), /筛选/)
assert.throws(() => parseRunsPage(runsPage([], { queryEcho: { projectId: null, providerId: null, siteCode: null, moduleKey: null, interfaceId: null, state: [], channel: null } }), runsQuery), /queryEcho/)

const usageQuery = { providerId: null, interfaceId: null, moduleKey: null, projectId: null, siteCode: null, granularity: 'daily', from: '2026-03-01', to: '2026-03-14' }
const usageRow = (overrides = {}) => ({ periodStart: '2026-03-01', periodEnd: '2026-03-01', projectId: 'p1', siteCode: 'UK', projectName: '项目', projectActive: true, siteActive: true, moduleKey: 'top100', providerId: 'xydc', interfaceId: 'xydc.mcp', unit: 'credits', unitLabel: '积分', chargeState: 'estimated', quantity: null, attempts: 1, sentRequests: 1, failedSends: 0, notSentAttempts: 0, notes: [], ...overrides })
const usagePage = (rows, overrides = {}) => ({ granularity: 'daily', rows, appliedFrom: '2026-03-01', appliedTo: '2026-03-14', businessDate: '2026-03-31', queryEcho: { projectId: null, siteCode: null, moduleKey: null, providerId: null, interfaceId: null, granularity: 'daily', from: '2026-03-01', to: '2026-03-14' }, ...overrides })
assert.equal(parseUsagePage(usagePage([usageRow()]), usageQuery).rows[0].quantity, null, 'unknown charge stays null')
assert.throws(() => parseUsagePage(usagePage([usageRow()], { granularity: 'weekly' }), usageQuery), /granularity/)
assert.equal(parseDeleted({ credentialId: 'c1', deleted: true }, 'c1'), true)
assert.throws(() => parseDeleted({ credentialId: 'c2', deleted: true }, 'c1'), /credentialId/)

// ---------------------------------------------------------------- model & translation settings
const modelCredential = (overrides = {}) => ({ id: 'm1', purpose: 'translation', channel: 'ch', baseUrl: 'https://x', model: 'm', secretHint: '…abcd', enabled: true, priority: 1, ...overrides })
assert.equal(parseModelSettings({ translation: [modelCredential()], jev: [], jevStatus: 'pending' }).jevStatus, 'pending')
assert.throws(() => parseModelSettings({ translation: [modelCredential({ purpose: 'jev' })], jev: [], jevStatus: 'pending' }), /其他用途/)
assert.throws(() => parseModelSettings({ translation: [{ ...modelCredential(), secret: 'leak' }], jev: [], jevStatus: 'pending' }), /密钥/)
const automation = (overrides = {}) => ({ enabled: true, intervalMinutes: 10, sync: { state: 'synced', desiredRevision: '2', appliedRevision: '2', lastSyncedAt: null, errorCode: null }, counts: { total: 10, cached: 4, pending: 6, failed: 0, excluded: 1 }, lastRun: { startedAt: '2026-03-01T00:00:00+08:00', finishedAt: '2026-03-01T00:10:00+08:00', status: 'completed', translated: 3, failed: 0, channels: [{ channel: 'ch', model: 'm', translated: 3, failed: 0, errorCode: null }] }, schedule: { configured: true, enabled: true, cron: '0 */10 * * * *', reason: null }, ...overrides })
assert.equal(parseAutomation(automation()).counts.pending, 6)
assert.throws(() => parseAutomation(automation({ lastRun: { ...automation().lastRun, status: 'running' } })), /结束时间/)
assert.equal(parseAutomationRun({ accepted: false, alreadyRunning: true, requestId: null }).alreadyRunning, true)
assert.throws(() => parseAutomationRun({ accepted: false, alreadyRunning: false, requestId: null }), /受理/)

// ---------------------------------------------------------------- range helpers (usage)
assert.deepEqual(usageRange('daily', '2026-03-31'), { from: '2026-03-18', to: '2026-03-31' })
assert.deepEqual(usageRange('weekly', '2026-03-31'), { from: '2026-02-09', to: '2026-03-31' })
assert.equal(withinLimits('daily', '2026-03-01', '2026-03-14', { dailyMaxDays: 31, weeklyMaxWeeks: 12 }), true)
assert.equal(withinLimits('daily', '2026-01-01', '2026-03-14', { dailyMaxDays: 31, weeklyMaxWeeks: 12 }), false)
assert.equal(withinLimits('weekly', '2026-01-01', '2026-03-14', { dailyMaxDays: 31, weeklyMaxWeeks: 12 }), true)

// ---------------------------------------------------------------- mcp catalogue (published static asset)
assert.ok(catalogUrl().endsWith('/modules/admin/mcp/catalog.json'), 'the catalogue is loaded from this module\'s own static path')
assert.equal(statSync(catalogPath).size, manifest.staticAssets[0].bytes, 'the declared asset size matches the published file')
assert.equal(manifest.staticAssets[0].path, '/modules/admin/mcp/catalog.json')
const mcpCatalog = parseMcpCatalog(JSON.parse(catalogBytes))
assert.equal(mcpCatalog.schemaVersion, 1)
assert.equal(mcpCatalog.tools.length, 142)
assert.equal(mcpCatalog.providers.length, 3)
assert.equal(mcpCatalog.categories.length, 8)
assert.equal(mcpCatalog.sources.length, 14)
assert.equal(countOfficialTools(mcpCatalog), 142)
assert.deepEqual(catalogTabs(mcpCatalog), ['summary', 'xydc', 'sellersprite', 'sorftime-legacy'])
assert.equal(filterCatalogTools(mcpCatalog, 'xydc', 'ads', '').length, 9)
assert.equal(filterCatalogTools(mcpCatalog, 'sellersprite', '', 'competitor_lookup').length, 1)
assert.ok(filterCatalogTools(mcpCatalog, 'summary', '', 'asin').length > 10, 'keyword search covers field paths across providers')
assert.equal(filterCatalogTools(mcpCatalog, 'xydc', '', 'no-such-tool').length, 0)
assert.ok(mcpCatalog.tools.filter((tool) => tool.relatedRest !== null).length > 0, 'related REST reference survives')
assert.ok(mcpCatalog.tools.some((tool) => tool.responseExample !== null), 'documented examples survive')
assert.ok(mcpCatalog.tools.every((tool) => tool.gaps.length > 0), 'every entry keeps its documented gaps')
// Only public documentation links; keys appear as placeholders (<key> / <MCP Token>), never as secret material.
assert.ok(mcpCatalog.sources.every((source) => /^https?:\/\//.test(source.url)))
assert.ok(!/\bsk-[A-Za-z0-9]{16,}/.test(catalogBytes), 'the published asset carries no API key material')
assert.ok(!/Bearer\s+[A-Za-z0-9\-._]{20,}/.test(catalogBytes), 'the published asset carries no bearer token')
assert.throws(() => parseMcpCatalog({ ...JSON.parse(catalogBytes), schemaVersion: 2 }), /schemaVersion/)
assert.throws(() => parseMcpCatalog({ ...JSON.parse(catalogBytes), sources: JSON.parse(catalogBytes).sources.slice(1) }), /未在 sources 中定义/)
const duplicated = JSON.parse(catalogBytes)
duplicated.tools = [...duplicated.tools, duplicated.tools[0]]
assert.throws(() => parseMcpCatalog(duplicated), /id 重复/)
const unknownProvider = JSON.parse(catalogBytes)
unknownProvider.tools = [{ ...unknownProvider.tools[0], providerId: 'ghost' }]
assert.throws(() => parseMcpCatalog(unknownProvider), /providers 中定义/)

// ---------------------------------------------------------------- knowledge wire parsing (M6)
const kScope = { sourceAccount: 'store', marketId: 'UK', asin: 'B000000001', displayCurrency: 'CNY' }
const kScopeWithCutoff = { ...kScope, endDate: '2026-03-31' }
const kEntry = (overrides = {}) => ({
  id: 'k1', version: 1, kind: 'goal', title: '提价目标', content: '两周内提价 5%', source: '卖家口头', scope: kScope,
  validFrom: '2026-03-01', validTo: '2026-04-30', status: 'confirmed', createdAt: '2026-03-01T00:00:00+08:00',
  updatedAt: '2026-03-01T00:00:00+08:00', confirmedAt: '2026-03-01T00:00:00+08:00', ...overrides,
})
assert.equal(parseKnowledgeEntry(kEntry()).version, 1)
assert.throws(() => parseKnowledgeEntry(kEntry({ version: 0 })), /version/)
assert.throws(() => parseKnowledgeEntry(kEntry({ kind: 'objective' })), /kind/)
assert.throws(() => parseKnowledgeEntry(kEntry({ status: 'approved' })), /status/)
assert.throws(() => parseKnowledgeEntry(kEntry({ validFrom: '2026-05-01' })), /validTo/)
assert.throws(() => parseKnowledgeEntry(kEntry({ validFrom: '2026-2-30' })), /validFrom/, 'a non-ISO date is rejected')
assert.equal(isRealDate('2026-02-30'), false, 'the form gate also rejects a calendar-impossible date')
assert.deepEqual(Object.keys(parseKnowledgeEntry(kEntry({ scope: { ...kScope, endDate: '2026-03-31' } })).scope).sort(), ['asin', 'displayCurrency', 'marketId', 'sourceAccount'], 'endDate is not part of the knowledge identity')
assert.equal(parseKnowledgeList({ asOf: '2026-03-31', items: [kEntry(), kEntry({ id: 'k2' })] }).items.length, 2)
assert.throws(() => parseKnowledgeList({ asOf: '2026-03-31', items: [kEntry(), kEntry()] }), /id 重复/)
assert.equal(parseMessageKnowledge(undefined, 'm.knowledge').length, 0, 'legacy messages carry no knowledge')
assert.throws(() => parseMessageKnowledge(Array.from({ length: 6 }, (_, index) => kEntry({ id: `k${index}` })), 'm.knowledge'), /超过 5 条/)
const conversation = (messages) => ({
  id: 's1', title: '对话', selection: { channelId: 'c', modelId: 'm', thinkingLevel: 'auto' }, state: 'idle',
  createdAt: '2026-03-31T08:00:00+08:00', updatedAt: '2026-03-31T08:00:00+08:00', lastError: null, businessScope: kScopeWithCutoff, messages,
})
assert.equal(parseConversation(conversation([{ id: 'm1', role: 'user', text: '分析', thinking: '', timestamp: 't', knowledge: [kEntry()] }])).messages[0].knowledge.length, 1)
assert.throws(() => parseConversation(conversation([{ id: 'm2', role: 'assistant', text: '回复', thinking: '', timestamp: 't', knowledge: [kEntry()] }])), /知识快照/)
assert.equal(parseConversation(conversation([{ id: 'm3', role: 'user', text: '旧消息', thinking: '', timestamp: 't' }])).messages[0].knowledge.length, 0)

// ---------------------------------------------------------------- knowledge applicability / selection gates
assert.equal(isKnowledgeSelectable(kEntry(), '2026-03-31'), true)
assert.equal(isKnowledgeSelectable(kEntry({ validTo: '2026-03-30' }), '2026-03-31'), false, 'validity is judged at the cutoff, inclusive')
assert.equal(isKnowledgeSelectable(kEntry({ status: 'draft' }), '2026-03-31'), false)
assert.equal(knowledgeAvailability(kEntry({ status: 'draft' }), '2026-03-31'), 'draft')
assert.equal(knowledgeAvailability(kEntry({ validFrom: '2026-04-01' }), '2026-03-31'), 'notYetValid')
assert.equal(knowledgeAvailability(kEntry({ validTo: '2026-03-01' }), '2026-03-31'), 'expired')
const kList = (items, asOf = '2026-03-31') => ({ asOf, items })
assert.equal(knowledgeListMatchesScope(kList([kEntry()]), kScopeWithCutoff), true)
assert.equal(knowledgeListMatchesScope(kList([kEntry()], '2026-03-30'), kScopeWithCutoff), false, 'a list for another cutoff is inert')
assert.equal(knowledgeListMatchesScope(kList([kEntry({ scope: { ...kScope, asin: 'B000000002' } })]), kScopeWithCutoff), false)
assert.equal(knowledgeContextKey(kScopeWithCutoff), knowledgeContextKey({ ...kScopeWithCutoff }))
assert.notEqual(knowledgeContextKey(kScopeWithCutoff), knowledgeContextKey({ ...kScopeWithCutoff, endDate: '2026-03-30' }))

const listWith = (...items) => kList(items)
assert.deepEqual(toggleKnowledgeSelection([], kEntry(), listWith(kEntry())).selected, [{ id: 'k1', version: 1 }])
assert.deepEqual(toggleKnowledgeSelection([{ id: 'k1', version: 1 }], kEntry(), listWith(kEntry())).selected, [])
assert.deepEqual(toggleKnowledgeSelection([], kEntry({ status: 'draft' }), listWith(kEntry({ status: 'draft' }))).selected, [], 'a draft is never selectable')
const five = [{ id: 'k1', version: 1 }, { id: 'k2', version: 1 }, { id: 'k3', version: 1 }, { id: 'k4', version: 1 }, { id: 'k5', version: 1 }]
const sixth = toggleKnowledgeSelection(five, kEntry({ id: 'k6' }), listWith(kEntry({ id: 'k6' })))
assert.equal(sixth.selected.length, 5)
assert.equal(sixth.limited, true, 'a sixth selection is refused, never swapped in')
assert.deepEqual(pruneKnowledgeSelection([{ id: 'k1', version: 1 }], listWith(kEntry({ version: 2 }))), [], 'a stale version is dropped')
assert.deepEqual(pruneKnowledgeSelection([{ id: 'k1', version: 1 }], listWith(kEntry({ status: 'retired' }))), [])
assert.deepEqual(knowledgeRefsToSend([{ id: 'k1', version: 1 }, { id: 'k1', version: 1 }], listWith(kEntry())), [{ id: 'k1', version: 1 }])
assert.equal(knowledgeRefsToSend(five, listWith(...five.map((ref) => kEntry({ id: ref.id })))).length, 5)
const bumped = upsertKnowledgeEntry(kList([kEntry(), kEntry({ id: 'k2' })]), kEntry({ version: 3, status: 'draft' }))
assert.equal(bumped.items.length, 2)
assert.equal(bumped.items[0].version, 3, 'the matching entry is replaced in place')

const draft = validateKnowledgeDraft({ kind: 'goal', title: ' 提价 ', content: ' 内容 ', source: ' 口头 ', validFrom: '2026-03-01', validTo: '2026-04-30' })
assert.equal(draft.write.title, '提价', 'the write body is trimmed')
assert.deepEqual(Object.keys(draft.write).sort(), ['content', 'kind', 'source', 'title', 'validFrom', 'validTo'], 'the scope is never part of the write body')
assert.equal(validateKnowledgeDraft({ kind: 'goal', title: '', content: 'x', source: 'y', validFrom: '2026-03-01', validTo: '2026-04-30' }).write, null)
assert.ok(validateKnowledgeDraft({ kind: 'goal', title: 'x', content: 'x', source: 'y', validFrom: '2026-04-30', validTo: '2026-03-01' }).issues.some((issue) => issue.includes('起始日')))
assert.ok(validateKnowledgeDraft({ kind: 'goal', title: 'x'.repeat(101), content: 'x', source: 'y', validFrom: '2026-03-01', validTo: '2026-04-30' }).issues.some((issue) => issue.includes('标题')))
assert.ok(validateKnowledgeDraft({ kind: 'goal', title: 'x', content: 'x', source: 'y'.repeat(301), validFrom: '2026-03-01', validTo: '2026-04-30' }).issues.some((issue) => issue.includes('来源')))

const versionConflict = describeKnowledgeError(new HttpError('HTTP 409：knowledgeVersionConflict', { status: 409, code: 'knowledgeVersionConflict' }), '失败', true)
assert.match(versionConflict.message, /版本过期/)
assert.equal(versionConflict.reload, true)
assert.equal(describeKnowledgeError(new HttpError('HTTP 404：knowledgeNotFound', { status: 404, code: 'knowledgeNotFound' }), '失败', true).reload, true)
assert.match(describeKnowledgeError(new HttpError('请求超时，结果未知', { timedOut: true }), '失败', true).message, /结果未确认/)
assert.equal(describeKnowledgeError(new Error('响应校验失败：x'), '失败', true).reload, true, 'an unreadable mutation response is an unknown outcome')
assert.match(describeKnowledgeError(new HttpError('HTTP 400：bad', { status: 400, detail: '字段错误' }), '失败', false).message, /服务拒绝了该输入/)
assert.match(describeKnowledgeSendError(new HttpError('HTTP 409：knowledgeSelectionInvalid', { status: 409, reason: 'knowledgeSelectionInvalid' })) || '', /发送被拒绝/)
assert.equal(describeKnowledgeSendError(new HttpError('HTTP 400：bad', { status: 400 })), null)
for (const id of ['agent.knowledge.list', 'agent.knowledge.create', 'agent.knowledge.update', 'agent.knowledge.confirm', 'agent.knowledge.retire']) {
  assert.ok(manifest.endpoints.some((endpoint) => endpoint.id === id), `manifest lists ${id}`)
}
assert.ok(!manifest.endpoints.some((endpoint) => endpoint.id.startsWith('mcp.') && endpoint.upstream === 'backend'), 'the mcp page no longer depends on a backend catalogue route')

console.log('admin contract: manifest + knowledge endpoints, mcp catalogue asset/integrity, knowledge wire/applicability/selection/error gates, data/collection/shared/model parsers, null-vs-zero and range checks passed (offline)')


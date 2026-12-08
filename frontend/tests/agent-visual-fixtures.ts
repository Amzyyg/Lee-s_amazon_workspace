// Browser-only, opt-in visual fixture. NEVER imported by production entrypoints.
// All /api traffic is intercepted in memory. No real auth, model, business or asset writes.
import { parseConversation, parseLibraryEntry, parseSettings } from '../src/api/agent'
import { parseAssetAuthoring, parseCard, parseSkillDraft, parseTask } from '../src/api/agentAssetParsers'
const now = '2026-11-12T08:00:00.000Z'
const scenario = new URLSearchParams(location.search).get('scenario') ?? 'populated'
const before = '2026-11-11T08:00:00.000Z'
const selection = { channelId: 'ui-fixture-channel', modelId: 'ui-fixture-opus', thinkingLevel: 'auto' }
const childSelection = { ...selection, modelId: 'ui-fixture-sonnet' }
const scope = { sourceAccount: 'ui-fixture-account', marketId: 'ui-fixture-market', asin: 'B000DEMO01', displayCurrency: 'EUR', endDate: '2026-11-11' }
const totals = { input: 4320, output: 1024, cacheRead: null, cacheWrite: null, total: 5344, cacheHitRate: null, recordedCalls: 4, unavailableCalls: 0, coverage: 'recorded' }
const settings = {
  revision: 1, defaultSelection: selection, runLimits: { maxBusinessReads: 60, maxModelSteps: 32, timeoutSeconds: 600 },
  channels: [{ id: selection.channelId, name: '界面演示渠道 · 非真实配置', baseUrl: 'https://ui-fixture.invalid/v1', protocol: 'openai-completions', enabled: true, hasKey: true, maskedKey: '••••••••', models: [
    { id: selection.modelId, name: 'Claude Opus · 演示', enabled: true, reasoningMode: 'effort', thinkingLevels: ['auto','off','low','medium','high'], contextWindow: 65536, maxTokens: 8192, supportsImages: true },
    { id: childSelection.modelId, name: 'Claude Sonnet · 演示', enabled: true, reasoningMode: 'effort', thinkingLevels: ['auto','off','low','medium','high'], contextWindow: 65536, maxTokens: 8192, supportsImages: true },
  ] }],
}
const files = {
  'SKILL.md': '# 单 ASIN 分析 · 界面演示\n\n仅用于 UI 布局验证，不代表真实经营规则。\n\n## 最小流程\n1. 核对经营范围与问题。\n2. 区分事实、假设和缺口。\n3. 引用已保存证据，不推定因果。\n\n## 资源导航\n- [阶段导航](references/method-index.md)\n- [示例指南](guides/analysis-flow.mmd)\n',
  'skill.json': JSON.stringify({ description: '演示文件包，所有内容均为 UI 假数据', triggers: ['分析','ASIN'], access: 'business', collaborators: ['advertising-analysis'], guides: [], requiresExecution: false }, null, 2),
  'references/method-index.md': '# 阶段导航\n\n界面演示：按问题读取相关阶段，未读内容不能声称已完成。\n\n- 范围与口径\n- 销售和利润窗口\n- 库存与广告分支\n',
  'references/stages/01-scope.md': '# 范围核对\n\n这是一段界面演示文字，不查询真实数据。\n',
  'guides/analysis-flow.mmd': 'flowchart TB\n  A[演示：确认问题] --> B[演示：读取证据]\n  B --> C[区分事实与未知]\n',
  'templates/result.md': '# 分析结果\n\n## 事实\n\n## 假设\n\n## 反证与缺口\n',
}
const packageConfig = { description: '仅供界面检查的单 ASIN 演示包', triggers: ['ASIN','分析'], access: 'business', collaborators: ['advertising-analysis'], guides: [], runnable: true }
const skill = { id: 'asin-analysis', title: '单 ASIN 分析 · 演示', version: 5, draftVersion: 3, draftPaths: Object.keys(files), publishedVersion: 2, enabled: true, auto: true, releases: [{ version: 1, createdAt: before },{ version: 2, createdAt: now }], source: 'UI 只读夹具，不是真实资产', config: packageConfig, updatedAt: now, files }
const advertisingSkill = { ...skill, id: 'advertising-analysis', title: '广告专项分析 · 演示', auto: false, config: { ...packageConfig, collaborators: [], description: '独立协作 Skill 的界面演示' } }
const inventorySkill = { ...skill, id: 'inventory-check', title: '库存核对 · 演示', enabled: false, auto: false, config: { ...packageConfig, collaborators: [], description: '已停用状态的界面演示' } }
const packages = [skill, advertisingSkill, inventorySkill]
const card = { id: 'ui-card-1', version: 2, title: '产品使用条件 · 演示卡片', body: '# 演示产品知识\n\n本卡片完全由 UI 夹具提供，不是真实商品事实。\n\n## 适用条件\n- 先确认产品与市场身份。\n- 动态价格、库存来自经营证据，不来自知识卡片。\n\n## 未知\n没有真实样本或经过验证的因果结论。', tags: ['演示','使用条件'], targetType: 'general', targetId: '', market: '', source: '人工示例 · 仅用于 UI 验证', kind: 'fact', window: '演示条件：真实适用性未验证。', status: 'active', createdAt: before, updatedAt: now, editedBy: 'human' }
const cards = [card, { ...card, id: 'ui-card-2', version: 1, title: '广告经验规律 · 待核实演示', kind: 'pattern', tags: ['演示','待核实'], targetType: 'series', targetId: 'ui-series', status: 'draft', body: '# 条件经验演示\n\n用户采纳不等于因果成立。此处仅显示草稿与来源状态。' }]
const roleConfig = { mode: 'agent', selection, skills: [{ id: skill.id, version: 2 }], guides: [{ kind: 'resource', id: skill.id, version: 2, resourceId: 'r5' }], delegates: ['ui-role-child'], maxDelegations: 2, dataMode: 'inherit' }
const role = { id: 'ui-role-main', version: 2, title: '经营分析顾问 · 演示', summary: '按证据分析经营问题，保留未知和反证', content: '# 角色 system · UI 演示\n\n只使用宿主授权的只读能力。\n区分事实、假设、反证和缺口；不执行任何经营修改。\n\n这不是实际模型调用。', source: 'UI 假数据', scope: null, status: 'active', createdAt: before, updatedAt: now, activatedAt: now, agent: roleConfig }
const childRole = { ...role, id: 'ui-role-child', title: '库存核查助手 · 演示', summary: '只读选定证据的子角色', agent: { ...roleConfig, selection: childSelection, guides: [], delegates: [], dataMode: 'evidence', maxDelegations: 0 } }
const legacyRole = { ...role, id: 'ui-role-legacy', title: '旧文本角色 · 演示', summary: '保持未升级的文本提示模式', agent: null }
const roles = [role, childRole, legacyRole]
const library = (id: string, title: string) => ({ id, version: 2, title, summary: '只读 UI 夹具', content: '# 演示资料\n\n仅用于界面布局检查，所有内容都是假数据。', source: 'UI 假数据', scope: null, status: 'active', createdAt: before, updatedAt: now, activatedAt: now })
const evidence = { id: 'ui-evidence-1', toolName: 'business_inventory', retrievedAt: now, scope, endpoint: '/api/ui-fixture/inventory', query: {}, generatedAt: now, completeness: 'fixture', truncated: false, link: '/overview/diagnostics?sourceAccount=ui-fixture-account&marketId=ui-fixture-market&asin=B000DEMO01&endDate=2026-11-11&displayCurrency=EUR' }
const method = { id: 'ui-method', version: 2, title: '经营调查流程 · 演示', description: '仅用于方法画布和版本展示，不是真实经营方法', origin: 'custom', updatedAt: now, instructions: '以此演示检查布局。不能执行模型调用或经营写入。', nodes: [
  { id: 'ui-root', parentId: null, title: '核对问题与范围', question: '界面演示：当前问题和边界是否清楚？' },
  { id: 'ui-evidence', parentId: 'ui-root', title: '证据与覆盖', question: '界面演示：保留空值与证据日期。', layoutSide: 'left' },
  { id: 'ui-unknown', parentId: 'ui-root', title: '反证与未知', question: '界面演示：哪些内容仍然未知？', layoutSide: 'right' },
], edges: [] }
const basis = { requestMessageId: 'ui-message-user', taskId: 'ui-task-1', scope, dataAccess: 'asin', role: { id: role.id, version: role.version }, knowledgeRefs: [], memoryRefs: [], skillRefs: [], researchIds: [], tools: ['business_inventory','skill_use'], evidenceIds: [evidence.id], status: 'complete', mcpUsed: false }
const session = { id: 'ui-session-1', title: '单 ASIN 经营分析 · 界面演示', selection, state: 'idle', createdAt: before, updatedAt: now, lastError: null, businessScope: scope, dataAccess: 'asin', compaction: { count: 0, lastAt: null, tokensBefore: null }, folderId: 'ui-folder', taskId: 'ui-task-1', evidence: [evidence], research: [], usage: { version: 1, cumulative: totals, lastTurn: totals, context: { used: 12000, limit: 65536, remaining: 53536, reserve: 8192, available: 45344, basis: 'sdk-estimate', modelId: selection.modelId, channelId: selection.channelId, measuredAt: now } }, messages: [
  { id: 'ui-message-user', role: 'user', text: '这是界面演示。请帮我梳理这个 ASIN 的经营状况，先给出概览与证据缺口。', thinking: '', timestamp: before, roleProfile: role },
  { id: 'ui-message-assistant', role: 'assistant', text: '## 经营概览\n\n> **UI 演示数据**：下述内容不是实际经营查询，也没有发送模型请求。\n\n已按“先概览、再分流”的结构整理当前问题。\n\n### 已知与未知\n\n| 项目 | 演示状态 | 核查要求 |\n| --- | --- | --- |\n| 经营范围 | 已显示身份 | 仍须实际证据确认 |\n| 当前库存 | 示例证据已登记 | 不冒充历史库存 |\n| 销售变化原因 | **未知** | 不能从相关性直接推定 |\n\n### 建议的下一步\n\n1. 确认问题与两个不重叠时间窗口。\n2. 检查数据覆盖，缺失不补零。\n3. 按实际异常进入广告、库存或产品分支。\n\n结论保持**待人工核查**；加载过方法，不代表已经完成了所有调查。', thinking: '这是用于检查展开/收起样式的演示思考文本，不是真实模型推理。', timestamp: now, basis, analysisGraph: { methodId: method.id, methodVersion: method.version, title: method.title, nodes: method.nodes.map((node,index) => ({ ...node, status: index === 0 ? 'observed' : 'missing', summary: index === 0 ? '演示范围已显示' : '演示缺口，待实际调查', evidenceIds: index === 0 ? [evidence.id] : [] })), edges: [] } },
] }
const session2 = { ...session, id: 'ui-session-2', title: '广告结构复盘 · 界面演示', businessScope: null, dataAccess: 'workspace', folderId: null, taskId: undefined, evidence: [], messages: [], updatedAt: before }
const pin = { id: skill.id, version: 2, title: skill.title, parentId: null, question: '演示任务', evidenceIds: [evidence.id], producer: 'main', createdAt: now }
const child = { id: 'ui-child-run', roleId: childRole.id, roleVersion: childRole.version, roleTitle: childRole.title, selection: childSelection, task: '演示：核查明确选定的库存证据', evidenceIds: [evidence.id], producedEvidenceIds: [], status: 'complete', text: '这是隔离子代理结果的 UI 演示。实际没有调用模型。证据仍需人工核实，未观察项保持未知。', usage: totals, error: null, createdAt: before, completedAt: now }
const task = { id: 'ui-task-1', sessionId: session.id, objective: '梳理单 ASIN 经营状况与证据缺口 · UI 演示', scope, dataAccess: 'asin', status: 'reviewable', skills: [pin], createdAt: before, updatedAt: now, role: { id: role.id, version: role.version }, selection, mainUsage: totals, evidenceIds: [evidence.id], candidates: [{ kind: 'skill', id: skill.id, version: 2, producer: 'main', providedAt: now }], budget: { steps: 4, reads: 1, delegations: 1, resourceCharacters: 600, deadlineAt: null }, latestResult: { text: '仅为 UI 演示，未运行真实模型。', status: 'reviewable', createdAt: now }, runs: [{ producer: 'main', supplied: [{ id: skill.id, version: 2 }], createdAt: now }], loaded: [{ kind: 'skill', id: skill.id, version: 2, resourceId: 'r1', offset: 0, count: files['SKILL.md'].length, total: files['SKILL.md'].length, more: false, content: files['SKILL.md'], producer: 'main', loadedAt: now }], results: [{ id: skill.id, version: 2, producer: 'main', facts: '演示：只显示了选定的示例证据。', hypotheses: '没有真实因果结论。', counterevidence: '尚无经过验证的反证。', gaps: '真实销售窗口、库存日期与广告覆盖待调查。', evidenceIds: [evidence.id], citedAssets: ['skill:asin-analysis@2'], createdAt: now, verified: false }], delegations: [child], feedback: [{ id: 'ui-feedback', kind: 'helpful', note: '演示：结构清楚，不代表结论已经证实。', action: '未执行经营动作', outcome: 'unknown', confounders: 'UI 夹具，所有数字与内容都是演示', citedRefs: [evidence.id], createdAt: now }] }
const knowledge = { id: 'ui-knowledge', version: 2, kind: 'constraint', title: '利润约束 · 演示', content: '此处仅演示已确认约束的展示，不表示真实目标。', source: 'UI 假数据', scope: { sourceAccount: scope.sourceAccount, marketId: scope.marketId, asin: scope.asin, displayCurrency: scope.displayCurrency }, validFrom: '2026-01-01', validTo: '2026-12-31', status: 'confirmed', createdAt: before, updatedAt: now, confirmedAt: now }
const guide = { kind: 'resource', id: skill.id, version: 2, resourceId: 'r5', title: skill.title, path: 'guides/analysis-flow.mmd' }
const requests: Array<{ path: string; method: string; blocked: boolean; simulated?: boolean }> = []
function json(value: unknown, status = 200): Response { return Response.json(value, { status }) }
function data(path: string): unknown {
  if (scenario === 'empty') {
    if (path === '/api/agent/sessions') return { sessions: [] }
    if (path === '/api/agent/assets/cards') return { items: [], bindings: [] }
    if (path === '/api/agent/assets/skills') return { items: [] }
    if (path.startsWith('/api/agent/library/')) return { items: [] }
    if (path === '/api/agent/analysis/methods') return { methods: [] }
  }
  if (path === '/api/auth/session') return { configured: true, authenticated: true, username: 'UI 演示用户', expiresAt: null }
  if (path === '/api/agent/settings') return settings
  if (path === '/api/agent/sessions') return { sessions: [session,session2] }
  if (path === '/api/agent/folders') return { folders: [{ id: 'ui-folder', name: '经营分析 · 演示', createdAt: before, updatedAt: now }] }
  if (path === '/api/agent/sessions/ui-session-1') return session
  if (path === '/api/agent/sessions/ui-session-2') return session2
  if (path.endsWith('/evidence/' + evidence.id)) return { reference: evidence, data: { fixture: true, note: 'UI 假数据，不是真实经营证据', inventory: { units: null, observedAt: now } } }
  if (path.endsWith('/knowledge')) return { asOf: scope.endDate, items: [knowledge] }
  if (path.endsWith('/research')) return { items: [] }
  if (path === '/api/agent/business/options') return { available: true, businessDate: '2026-11-12', defaultEndDate: scope.endDate, timeZone: 'Asia/Shanghai', currencies: ['EUR','USD','CNY'], shops: [{ sourceAccount: scope.sourceAccount, marketId: scope.marketId, label: '演示账号 / 演示市场', siteCode: 'DE' }] }
  if (path === '/api/agent/library/roles') return { items: roles }
  if (path.match(/\/library\/roles\/[^/]+\/history$/)) { const id = path.split('/').at(-2), found = roles.find(x => x.id === id) ?? role; return { items: [{ ...found, version: 1, status: 'draft', activatedAt: null, agent: null },found] } }
  if (path === '/api/agent/library/memories') return { items: [library('ui-memory','人工记忆 · 演示')] }
  if (path === '/api/agent/library/skills') return { items: [library('ui-text-skill','旧文本 SOP · 演示')] }
  if (path === '/api/agent/assets/cards') return { items: cards, bindings: [{ identity: { sourceAccount: scope.sourceAccount, marketId: scope.marketId, asin: scope.asin }, category: '演示品类', series: 'ui-series', product: '演示产品', source: 'manual', updatedAt: now }] }
  if (path.match(/\/assets\/cards\/[^/]+\/history$/)) return { items: [{ ...card, version: 1, body: '演示历史版本，不是真实产品事实。' },card] }
  if (path === '/api/agent/assets/skills') return { items: packages }
  if (path === '/api/agent/assets/templates') return { items: packages.map(x => ({ id: x.id, title: x.title })) }
  if (path.match(/\/assets\/templates\/[^/]+$/)) { const item = packages.find(x => x.id === path.split('/').at(-1)) ?? skill; return { id: item.id, title: item.title, source: 'ui-fixture', files } }
  if (path.match(/\/assets\/skills\/[^/]+\/history$/)) return { items: skill.releases }
  if (path.match(/\/assets\/skills\/[^/]+\/export$/)) return { ...skill, files }
  if (path.match(/\/assets\/skills\/[^/]+$/)) return packages.find(x => x.id === path.split('/').at(-1)) ?? skill
  if (path === '/api/agent/assets/guides') return { items: [{ kind: 'method', id: method.id, version: method.version, title: method.title },guide] }
  if (path.match(/\/assets\/sessions\/[^/]+\/tasks$/)) return { items: [task] }
  if (path.match(/\/assets\/sessions\/[^/]+\/tasks\/[^/]+$/)) return task
  if (path.match(/\/assets\/sessions\/[^/]+\/runs\/[^/]+$/)) return child
  if (path === '/api/agent/analysis/methods') return { methods: [method] }
  if (path.match(/\/analysis\/methods\/[^/]+\/history$/)) return { versions: [method,{ ...method, version: 1, updatedAt: before }] }
  if (path.match(/\/analysis\/methods\/[^/]+$/)) return { method }
  if (path === '/api/agent/mcp/connections') return { runtimeEnabled: false, items: [{ id: 'ui-mcp', version: 1, name: '预留 MCP · 演示', endpoint: 'https://ui-fixture.invalid/mcp', transport: 'streamable-http', authMode: 'none', hasToken: false, timeoutMs: 10000, tools: [], status: 'reserved', createdAt: before, updatedAt: now }] }
  throw new Error('No visual fixture for ' + path)
}
export function installAgentVisualFixtures(): void {
  parseSettings(settings); parseConversation(session); parseConversation(session2); parseCard(card); parseSkillDraft(skill); parseTask(task); parseLibraryEntry(role,'roles')
  const realFetch = globalThis.fetch.bind(globalThis)
  const candidateRounds = { card: 0, skill: 0 }
  Object.assign(window, { __agentVisual: { fixture: true, scenario, requests, data: { session, cards, skill, roles, task } } })
  globalThis.fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const raw = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    const url = new URL(raw, location.origin)
    if (!url.pathname.startsWith('/api/')) return realFetch(input,init)
    const method = init?.method ?? (input instanceof Request ? input.method : 'GET')
    const simulatedAuthoring = scenario === 'candidates' && method === 'POST' && url.pathname === '/api/agent/assets/authoring'
    const blocked = method !== 'GET' && !simulatedAuthoring && !(method === 'POST' && url.pathname === '/api/agent/assets/guide')
    requests.push({ path: url.pathname, method, blocked, ...(simulatedAuthoring ? { simulated: true } : {}) })
    if (scenario === 'error' && method === 'GET' && url.pathname === '/api/agent/assets/cards') return json({ title: 'visualFixtureError', detail: '仅用于检查错误态的演示响应，未连接真实服务。' },503)
    if (blocked) return json({ title: 'visualFixtureReadOnly', detail: 'UI 只读演示：此操作已在浏览器内拦截，没有发送给服务。' },403)
    await new Promise(resolve => setTimeout(resolve,120))
    if (init?.signal?.aborted) throw new DOMException('Aborted','AbortError')
    try {
      // Only this explicit scenario simulates non-persisting AI candidates. It NEVER calls a model or saves an asset.
      if (simulatedAuthoring) {
        if (typeof init?.body !== 'string') return json({ detail: 'UI fixture requires a JSON body' },400)
        const body = JSON.parse(init.body)
        if (body.confirmed !== true || !['card','skill'].includes(body.target)) return json({ detail: 'UI fixture requires explicit confirmation and target' },403)
        const target = body.target as 'card' | 'skill', round = ++candidateRounds[target]
        const current = JSON.parse(body.context).currentDraft
        const candidate = target === 'card'
          ? { kind: 'card', card: { ...card, ...current, title: String(current.title) + ' · 演示候选', body: String(current.body) + '\n\n## 演示候选修订\n仅用于候选对比与本地应用检查，没有真实模型调用或资产保存。' } }
          : { kind: 'skill', files: round === 1 ? { 'references/method-index.md': files['references/method-index.md'] + '\n## 演示候选：范围复核\n未知不补零，实际证据仍待核实。\n' } : { 'templates/checklist.md': '# 演示检查清单\n\n这是第二轮局部候选；上一轮修改应保留。\n' }, remove: [] }
        return json(parseAssetAuthoring({ reply: 'UI 假数据候选第 ' + round + ' 轮：请比较后明确应用到编辑器。未调用模型，未保存或发布。', candidate }))
      }
      if (method === 'POST') return json({ id: 'r5', path: guide.path, content: files['guides/analysis-flow.mmd'], characters: files['guides/analysis-flow.mmd'].length })
      return json(data(url.pathname))
    } catch { return json({ title: 'visualFixtureMissing', detail: '此只读界面场景未提供对应假数据，未发送真实请求。' },404) }
  }
  const badge = document.createElement('div')
  badge.id = 'agent-visual-fixture-label'
  badge.textContent = '只读 UI 演示 · 假数据 · 无模型/经营/资产写入'
  badge.style.cssText = 'position:fixed;right:12px;top:4px;z-index:2147483647;padding:3px 8px;background:#fff5d9;color:#76500b;border:1px solid #e4cf91;border-radius:5px;font:11px/1.4 system-ui;pointer-events:none'
  document.body.append(badge)
}

import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { analysisCatalog, analysisInstructions, builtinDefinition, collectAnalysisGraph } from '../src/analysis.mjs';
import { runPi } from '../src/pi-runtime.mjs';
import { SessionStore } from '../src/sessions.mjs';
import { SettingsStore } from '../src/settings.mjs';
import { createAgentServer } from '../src/server.mjs';
import { writeJson } from '../src/storage.mjs';

const catalog = analysisCatalog();
const method = Object.fromEntries(catalog.methods.map(item => [item.id, item]));
const definition = id => builtinDefinition(id);
const ref = id => ({ id, version: 1, title: method[id].title });
const OPEN = '```agent-analysis';
function block(payload) { return OPEN + '\n' + JSON.stringify(payload) + '\n```'; }
function temp(t) { const dir = mkdtempSync(join(process.env.PI_SCRATCH_DIR || tmpdir(), 'agent-analysis-')); t.after(() => rmSync(dir, { recursive: true, force: true })); return dir; }
function configured(dir) {
  const model = { id: 'fixture', name: 'Fixture', enabled: true, reasoningMode: 'none', thinkingLevels: ['auto'], contextWindow: 32768, maxTokens: 4096 };
  const channel = { id: randomUUID(), name: 'Offline', protocol: 'openai-completions', baseUrl: 'https://offline.invalid/v1', apiKey: 'fake-only', enabled: true, models: [model] };
  const settings = new SettingsStore(dir);
  settings.save({ revision: 0, channels: [channel], defaultSelection: { channelId: channel.id, modelId: model.id, thinkingLevel: 'auto' } });
  return { settings, selection: settings.read().defaultSelection };
}
function seedEvidence(store, id, evidenceId, data = {}) {
  const record = store.read(id);
  record.evidence = [{ id: evidenceId, toolName: 'workbench_query', operation: 'sales_salesAnalysis' }];
  record.evidenceData = { [evidenceId]: data };
  writeJson(store.file(id), record);
}
const scope = { sourceAccount: 'offline-account', marketId: '49', asin: 'B012345678', endDate: '2026-11-05', displayCurrency: 'original' };
function advertisingEvidence(id) {
  const identity = { level: 'searchTerm', key: 'object-searchTerm', sourceAccount: scope.sourceAccount, marketId: scope.marketId, adType: 'SP', campaignId: 'c1', adGroupId: 'g1', targetFamily: 'keyword', targetId: null, keywordId: 'k1', searchTerm: 'same text', normalizedSearchTerm: 'same text', reportKind: 'search_keyword', currency: 'EUR' };
  return { reference: { id, toolName: 'business_advertising', scope: { ...scope }, endpoint: '/api/business-diagnostics/advertising', completeness: 'complete', truncated: false }, data: { queryEcho: { ...scope, route: 'advertising', level: 'searchTerm' }, children: [{ identity, labels: { campaignName: 'Campaign', adGroupName: 'Group', targetText: 'same text', matchType: 'broad', targetingType: null, origin: 'manual', searchTerm: 'same text' }, coverage: { state: 'complete' }, association: { status: 'exclusive' } }] } };
}

test('B1 catalog exposes four stable single-root trees with full branches and valid endpoints', () => {
  assert.deepEqual(catalog.methods.map(item => item.id), ['daily-overview', 'asin-diagnosis', 'asin-ads', 'asin-growth']);
  for (const item of catalog.methods) {
    assert.equal(item.version, 1);
    assert.ok(item.title.length > 2 && item.description.length > 20);
    assert.ok(item.nodes.length >= 9, item.id);
    assert.ok(!('instructions' in item));
    const roots = item.nodes.filter(node => node.parentId === null);
    assert.equal(roots.length, 1, item.id);
    const ids = new Set(item.nodes.map(node => node.id));
    assert.equal(ids.size, item.nodes.length);
    const byId = new Map(item.nodes.map(node => [node.id, node]));
    for (const node of item.nodes) {
      assert.ok(node.title.length > 1 && node.question.length > 10);
      assert.equal(typeof node.id, 'string');
      let current = node; let guard = 0;
      while (current.parentId !== null) { assert.ok(ids.has(current.parentId)); current = byId.get(current.parentId); guard++; assert.ok(guard < 50); }
      assert.equal(current.id, roots[0].id);
    }
    for (const edge of item.edges) {
      assert.ok(ids.has(edge.from) && ids.has(edge.to) && edge.label.length > 0);
      assert.notEqual(edge.from, edge.to);
      const parent = byId.get(edge.to);
      assert.notEqual(parent.parentId, edge.from, 'cross-edges are not duplicates of tree parents');
    }
  }
  const ads = method['asin-ads'].nodes.map(node => node.title).join('|');
  for (const topic of ['预算', '搜索词', '展示位置', '样本', '替代解释']) assert.ok(ads.includes(topic), topic);
  const adsById = Object.fromEntries(method['asin-ads'].nodes.map(node => [node.id, node]));
  assert.equal(adsById['ads.completeness'].parentId, 'ads.scope');
  assert.equal(adsById['ads.windows'].parentId, 'ads.completeness');
  assert.equal(adsById['ads.structure'].parentId, 'ads.windows');
  assert.equal(adsById['ads.search-terms'].parentId, 'ads.structure');
  assert.equal(adsById['ads.relevance'].parentId, 'ads.search-terms');
  assert.equal(adsById['ads.allocation'].parentId, 'ads.budget');
  assert.equal(adsById['ads.sample'].parentId, 'ads.cpc-bid');
  assert.ok(method['asin-ads'].nodes.filter(node => node.parentId === 'ads.root').length <= 5, 'branches are nested, not a flat list');
  assert.ok(method['asin-ads'].nodes.some(node => node.parentId === 'ads.search-terms'), 'search terms have a follow-up branch');
  assert.ok(JSON.stringify(method['asin-ads'].nodes).includes('actual search term'));
  assert.deepEqual(method['asin-ads'].nodes.map(node => node.id), ['ads.root', 'ads.scope', 'ads.completeness', 'ads.windows', 'ads.structure', 'ads.search-terms', 'ads.relevance', 'ads.placement', 'ads.budget', 'ads.allocation', 'ads.cpc-bid', 'ads.sample', 'ads.product', 'ads.alternatives', 'ads.recommendations', 'ads.unknowns']);
});

test('B6 critical caveats are present in the catalog and in selected-message instructions', () => {
  const rendered = JSON.stringify(catalog);
  for (const phrase of ['后台totals', '退款收入不能作为利润加回', '当前快照不能倒推历史', '80%利用率', '5%CVR', '搜索词在不同活动', '展示位置', '边际效率', '人工核对', '不能把整组花费算到单一ASIN', '算术贡献不等于原因', '不能保证结果', 'actual search term', 'JEV', '互相重叠', '不重叠的独立对比']) assert.ok(rendered.includes(phrase), phrase);
  assert.ok(!rendered.includes('不重叠前置窗口'), 'baseline windows must not be described as disjoint');
  assert.ok(!rendered.includes('确定的20单'), 'no guaranteed orders from click expectations');
  const daily = analysisInstructions('daily-overview');
  for (const phrase of ['永不执行业务操作', '不授予任何权限', '不能把当前页行相加当全量', 'agent-analysis', 'observed', 'evidenceIds']) assert.ok(daily.includes(phrase), phrase);
  const diagnosis = analysisInstructions('asin-diagnosis');
  for (const phrase of ['[D-7,D-1]', '[D-14,D-1]', '排除分析日D', 'recent7/previous7']) assert.ok(diagnosis.includes(phrase), phrase);
  const ads = analysisInstructions('asin-ads');
  for (const phrase of ['5%CVR', '33.3', '80%利用率', '候选筛查规则', 'CPC', '展示位置', '不能伪造', '共享', '不保证20次点击', 'actual search term', 'JEV']) assert.ok(ads.includes(phrase), phrase);
  const growth = analysisInstructions('asin-growth');
  for (const phrase of ['目标日销量', '预算', '利润', '不保证', '分数', '边际效率']) assert.ok(growth.includes(phrase), phrase);
  assert.ok(analysisInstructions('asin-diagnosis').includes('排除法'));
  assert.throws(() => analysisInstructions('unknown'), error => error.status === 400 && error.code === 'unknownAnalysisMethod');
});

test('B2 selection is a snapshot, unknown id is 400 and no tool or access permission changes', async t => {
  const dir = temp(t); const f = configured(dir); const calls = [];
  const store = new SessionStore(dir, f.settings, async args => { calls.push(args); return { entries: [], error: null, text: '离线回答' }; }, { validateScope: async input => input });
  const plain = await store.create({});
  const scoped = await store.create({ businessScope: scope });
  const workspace = await store.create({ dataAccess: 'workspace' });
  assert.equal(store.resolveMethod(undefined), null); assert.equal(store.resolveMethod(null), null);
  assert.deepEqual(Object.keys(store.resolveMethod('asin-ads')).sort(), ['description', 'edges', 'id', 'instructions', 'nodes', 'origin', 'title', 'updatedAt', 'version']);
  assert.equal(store.resolveMethod('asin-ads').version, 1);
  assert.throws(() => store.resolveMethod('unknown-method'), error => error.status === 400 && error.code === 'invalidInput');
  assert.throws(() => store.resolveMethod(42), error => error.status === 400);
  assert.throws(() => store.prepare(plain.id, '问题', undefined, [], [], [], [], null, 'unknown-method'), error => error.status === 400);
  assert.equal(calls.length, 0);
  await store.send(store.prepare(plain.id, '普通追问'), () => {});
  assert.equal(calls[0].analysisMethod, null);
  assert.deepEqual(calls[0].tools, []);
  assert.equal(store.get(plain.id).messages[0].analysisMethod, undefined);
  await store.send(store.prepare(scoped.id, '分析广告', undefined, [], [], [], [], null, 'asin-ads'), () => {});
  assert.equal(calls[1].analysisMethod.id, 'asin-ads'); assert.equal(calls[1].analysisMethod.version, 1);
  assert.equal(calls[1].analysisMethod.instructions, definition('asin-ads').instructions);
  assert.equal(calls[1].tools.length, 4);
  assert.deepEqual(calls[1].businessScope, scope);
  assert.deepEqual(store.get(scoped.id).messages[0].analysisMethod, ref('asin-ads'));
  await store.send(store.prepare(workspace.id, '昨天销量', undefined, [], [], [], [], null, 'daily-overview'), () => {});
  assert.deepEqual(calls[2].tools.map(tool => tool.name), ['workbench_catalog', 'workbench_query']);
  assert.equal(calls[2].dataAccess, 'workspace');
  assert.equal(calls[2].analysisMethod.id, 'daily-overview'); assert.equal(calls[2].analysisMethod.version, 1);
});

test('B3 complete successful graph keeps catalog topology, fills omitted nodes and binds same-session evidence', async t => {
  const dir = temp(t); const f = configured(dir); const evidenceId = 'ev-daily';
  const reply = '昨日全店230件，EUR154。\n\n' + block({ methodId: 'daily-overview', nodes: [
    { id: 'daily.root', status: 'observed', summary: '全店230件，EUR154（2026-11-07）', evidenceIds: [evidenceId] },
    { id: 'daily.limits', status: 'hypothesis', summary: '总量不能拆分到具体ASIN', evidenceIds: [] },
  ] });
  const entries = [{ id: 'offline-entry', type: 'message', message: { role: 'assistant', content: [{ type: 'text', text: reply }] } }];
  const store = new SessionStore(dir, f.settings, async () => ({ entries, error: null, text: reply }), { validateScope: async input => input });
  const session = await store.create({ dataAccess: 'workspace' });
  seedEvidence(store, session.id, evidenceId, { totals: { units: 230 } });
  const result = await store.send(store.prepare(session.id, '昨天销量和利润是多少', undefined, [], [], [], [], null, 'daily-overview'), () => {});
  const message = result.messages.at(-1);
  assert.equal(message.analysisIssue, undefined);
  assert.equal(message.text, '昨日全店230件，EUR154。');
  assert.ok(!message.text.includes('agent-analysis'));
  assert.ok(JSON.stringify(store.read(session.id).entries).includes('agent-analysis'), 'SDK history keeps the block');
  const graph = message.analysisGraph;
  assert.equal(graph.methodId, 'daily-overview'); assert.equal(graph.methodVersion, 1); assert.equal(graph.title, method['daily-overview'].title);
  assert.deepEqual(graph.nodes.map(node => node.id), method['daily-overview'].nodes.map(node => node.id));
  assert.deepEqual(graph.edges, method['daily-overview'].edges);
  const byId = Object.fromEntries(graph.nodes.map(node => [node.id, node]));
  assert.deepEqual(byId['daily.root'], { id: 'daily.root', parentId: null, title: method['daily-overview'].nodes[0].title, question: method['daily-overview'].nodes[0].question, status: 'observed', summary: '全店230件，EUR154（2026-11-07）', evidenceIds: [evidenceId] });
  assert.equal(byId['daily.limits'].status, 'hypothesis');
  for (const node of graph.nodes.filter(item => !['daily.root', 'daily.limits'].includes(item.id))) {
    assert.equal(node.status, 'unexamined'); assert.equal(node.summary, ''); assert.deepEqual(node.evidenceIds, []);
  }
  assert.deepEqual(result.messages[0].analysisMethod, ref('daily-overview'));
  await store.send(store.prepare(session.id, '再解释一下'), () => {});
  const followup = store.get(session.id).messages.at(-1);
  assert.equal(followup.analysisGraph, undefined);
  assert.equal(followup.analysisIssue, undefined);
  assert.equal(store.get(session.id).messages.at(-2).analysisMethod, undefined);
});

test('B4 unknown ids, duplicates, unknown references, bad enums/sizes and wrong method reject the whole graph', () => {
  const record = { evidence: [{ id: 'ev-1' }] };
  const selected = definition('daily-overview');
  const good = { id: 'daily.root', status: 'observed', summary: '事实', evidenceIds: ['ev-1'] };
  const cases = [
    { methodId: 'daily-overview', nodes: [good, { ...good, id: 'invented-node' }] },
    { methodId: 'daily-overview', nodes: [good, good] },
    { methodId: 'daily-overview', nodes: [{ ...good, summary: '', evidenceIds: ['other-session'] }] },
    { methodId: 'daily-overview', nodes: [{ ...good, evidenceIds: [] }] },
    { methodId: 'daily-overview', nodes: [{ ...good, status: 'verified' }] },
    { methodId: 'daily-overview', nodes: [{ ...good, summary: 'x'.repeat(1201) }] },
    { methodId: 'daily-overview', nodes: [{ ...good, extra: 1 }] },
    { methodId: 'asin-ads', nodes: [good] },
    { methodId: 'daily-overview', nodes: [good, { id: 'daily.limits', status: 'counterevidence', summary: '反证', evidenceIds: [] }] },
    { version: 1, methodId: 'daily-overview', nodes: [good] },
  ];
  for (const payload of cases) {
    const source = '结论文字。\n\n' + block(payload);
    const out = collectAnalysisGraph(source, record, selected);
    assert.equal(out.graph, null);
    assert.equal(out.issue.code, 'analysisInvalid');
    assert.equal(out.text, source, 'invalid graph keeps the original text');
  }
  const oversized = '{"methodId":"daily-overview","nodes":[' + ' '.repeat(70000) + '{"id":"daily.root","status":"observed","summary":"x","evidenceIds":["ev-1"]}]}';
  const out = collectAnalysisGraph(OPEN + '\n' + oversized + '\n```', record, selected);
  assert.equal(out.graph, null); assert.equal(out.issue.code, 'analysisInvalid');
});

test('B4 missing block, failed round and unselected method never fake activation', async t => {
  const dir = temp(t); const f = configured(dir);
  const methodGraph = block({ methodId: 'asin-ads', nodes: [{ id: 'ads.root', status: 'hypothesis', summary: '待验证', evidenceIds: [] }] });
  const store = new SessionStore(dir, f.settings, async args => ({ entries: [], error: args.text === '失败' ? { code: 'cancelled', message: '已停止' } : null, text: args.text === '失败' ? '部分结果。\n\n' + methodGraph : args.text === '无块' ? '普通文字回答。' : '未选方法。\n\n' + methodGraph }), { validateScope: async input => input });
  const session = await store.create({});
  const missing = (await store.send(store.prepare(session.id, '无块', undefined, [], [], [], [], null, 'asin-ads'), () => {})).messages.at(-1);
  assert.equal(missing.analysisGraph, undefined); assert.equal(missing.analysisIssue.code, 'analysisMissing'); assert.equal(missing.text, '普通文字回答。');
  const failed = (await store.send(store.prepare(session.id, '失败', undefined, [], [], [], [], null, 'asin-ads'), () => {})).messages.at(-1);
  assert.equal(failed.analysisGraph, undefined); assert.equal(failed.analysisIssue.code, 'analysisIncomplete');
  assert.ok(failed.text.includes('agent-analysis'), 'failed round keeps prose and the raw block');
  const unselected = (await store.send(store.prepare(session.id, '未选'), () => {})).messages.at(-1);
  assert.equal(unselected.analysisGraph, undefined); assert.equal(unselected.analysisIssue, undefined);
  assert.equal(unselected.text, '未选方法。\n\n' + methodGraph);
});

test('B5 advice and analysis blocks coexist, both strip themselves and user prose remains', async t => {
  const dir = temp(t); const f = configured(dir); const evidence = advertisingEvidence('ad-1');
  const advice = '```agent-advice\n' + JSON.stringify({ version: 1, items: [{ kind: 'observe', evidenceId: 'ad-1', objectKey: 'object-searchTerm', contextEvidenceIds: [], title: '继续观察该搜索词', reason: '样本与覆盖不足。', risks: ['归因未成熟'], recheck: ['归因成熟后复查点击与订单'] }] }) + '\n```';
  const graph = block({ methodId: 'asin-ads', nodes: [{ id: 'ads.root', status: 'observed', summary: '仅一个搜索词样本', evidenceIds: ['ad-1'] }] });
  const reply = '先看已读证据。\n\n' + advice + '\n\n再给结构。\n\n' + graph + '\n\n建议人工复核。';
  const store = new SessionStore(dir, f.settings, async () => ({ entries: [], error: null, text: reply }), { validateScope: async input => input });
  const session = await store.create({ businessScope: scope });
  const record = store.read(session.id);
  record.evidence = [evidence.reference]; record.evidenceData = { 'ad-1': evidence.data };
  writeJson(store.file(session.id), record);
  const message = (await store.send(store.prepare(session.id, '分析广告并说明结构', undefined, [], [], [], [], null, 'asin-ads'), () => {})).messages.at(-1);
  assert.equal(message.advice.length, 1);
  assert.equal(message.adviceIssue, undefined);
  assert.equal(message.analysisGraph.nodes.length, method['asin-ads'].nodes.length);
  assert.equal(message.analysisIssue, undefined);
  assert.equal(message.text.split('\n').filter(line => line.trim()).join('\n'), '先看已读证据。\n再给结构。\n建议人工复核。');
  assert.ok(!message.text.includes('agent-advice') && !message.text.includes('agent-analysis'));
  assert.equal(message.analysisGraph.nodes.find(node => node.id === 'ads.root').evidenceIds[0], 'ad-1');
});

test('B1/B2 authenticated HTTP catalog plus method forwarding with unchanged 400 for unknown ids', async t => {
  const dir = temp(t); configured(dir); const key = 'k'.repeat(64); const calls = [];
  const { server, sessions } = createAgentServer({ directory: dir, internalKey: key, businessClient: null, runner: async args => { calls.push(args); return { entries: [], error: null, text: '离线回答' }; } });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => { server.closeAllConnections(); server.close(resolve); }));
  const base = `http://127.0.0.1:${server.address().port}/api/agent`;
  const headers = { 'x-yfn-agent-key': key, 'content-type': 'application/json' };
  const call = (path, method = 'GET', data) => fetch(base + path, { method, headers, ...(data === undefined ? {} : { body: JSON.stringify(data) }) });
  assert.equal((await fetch(base + '/analysis/methods')).status, 401);
  const response = await call('/analysis/methods');
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.deepEqual(Object.keys(body), ['methods']);
  assert.deepEqual(body.methods.map(item => item.id), ['daily-overview', 'asin-diagnosis', 'asin-ads', 'asin-growth']);
  assert.deepEqual(body.methods.map(item => item.version), [1, 1, 1, 1]);
  assert.equal(calls.length, 0);
  const chat = await sessions.create({});
  const invalid = await call(`/sessions/${chat.id}/messages`, 'POST', { text: '问题', analysisMethodId: 'not-a-method' });
  assert.equal(invalid.status, 400);
  assert.equal((await invalid.json()).title, 'invalidInput');
  assert.equal(calls.length, 0);
  const sent = await call(`/sessions/${chat.id}/messages`, 'POST', { text: '问题', analysisMethodId: 'asin-diagnosis' });
  assert.equal(sent.status, 200);
  const frames = (await sent.text()).trim().split('\n').map(line => JSON.parse(line));
  assert.equal(frames[0].type, 'start'); assert.equal(frames.at(-1).type, 'done');
  assert.equal(calls[0].analysisMethod.id, 'asin-diagnosis'); assert.equal(calls[0].analysisMethod.version, 1);
  assert.deepEqual(calls[0].tools, []); assert.equal(calls[0].dataAccess, 'none');
  assert.equal(frames.at(-1).session.messages[0].analysisMethod.id, 'asin-diagnosis');
  assert.equal(frames.at(-1).session.messages.at(-1).analysisIssue.code, 'analysisMissing');
});

function completion(text) {
  const chunks = [
    { id: 'chat_offline', object: 'chat.completion.chunk', model: 'fixture', choices: [{ index: 0, delta: { role: 'assistant', content: text }, finish_reason: null }] },
    { id: 'chat_offline', object: 'chat.completion.chunk', model: 'fixture', choices: [{ index: 0, delta: {}, finish_reason: 'stop' }], usage: { prompt_tokens: 100, completion_tokens: 50, total_tokens: 150 } },
  ];
  return new Response(chunks.map(chunk => `data: ${JSON.stringify(chunk)}\n\n`).join('') + 'data: [DONE]\n\n', { headers: { 'content-type': 'text/event-stream' } });
}

test('R1 selected method id, version, node catalog and edges reach the actual Pi request for that message only', async t => {
  const dir = temp(t); const f = configured(dir); const requests = [];
  const resolved = f.settings.resolve(f.selection);
  const fetchStub = async (_url, init) => { requests.push(JSON.parse(init.body)); return completion('离线回答'); };
  const result = await runPi({ ...resolved, cwd: dir, text: '请分析广告结构', analysisMethod: definition('asin-ads'), tools: [], fetch: fetchStub });
  assert.equal(result.error, null);
  assert.equal(requests.length, 1);
  const firstPrompt = requests[0].messages.filter(message => message.role === 'user').at(-1);
  const prompt = typeof firstPrompt.content === 'string' ? firstPrompt.content : JSON.stringify(firstPrompt.content);
  for (const phrase of ['id=asin-ads', 'version=1', 'ads.relevance | 父节点=ads.search-terms', 'ads.windows | 父节点=ads.completeness', 'ads.allocation | 父节点=ads.budget', 'ads.sample | 父节点=ads.cpc-bid', '搜索词在不同活动', 'actual search term', 'ads.placement → ads.search-terms', 'agent-analysis']) assert.ok(prompt.includes(phrase), phrase);
  for (const node of method['asin-ads'].nodes) assert.ok(prompt.includes(`- ${node.id} |`), node.id);
  assert.deepEqual(requests[0].tools ?? [], []);
  await runPi({ ...resolved, cwd: dir, text: '普通追问', tools: [], fetch: fetchStub });
  const secondPrompt = requests[1].messages.filter(message => message.role === 'user').at(-1);
  const later = typeof secondPrompt.content === 'string' ? secondPrompt.content : JSON.stringify(secondPrompt.content);
  assert.ok(!later.includes('id=asin-ads')); assert.ok(!later.includes('agent-analysis')); assert.ok(!later.includes('节点目录'));
});

test('R2 64KB analysis-block cap is measured in UTF-8 bytes, not JavaScript characters', () => {
  const record = { evidence: [] };
  const selected = definition('asin-ads');
  const summary = '汉'.repeat(1200);
  const base = JSON.stringify({ methodId: 'asin-ads', nodes: method['asin-ads'].nodes.map(node => ({ id: node.id, status: 'missing', summary, evidenceIds: [] })) });
  const baseBytes = Buffer.byteLength(base, 'utf8');
  const underPad = 65536 - baseBytes - 500;
  const overPad = 65536 - baseBytes + 500;
  assert.ok(baseBytes + underPad < 65536);
  assert.ok(baseBytes + overPad > 65536);
  assert.ok(base.length + overPad < 65536, 'the over-cap block is still below the old character count');
  const build = pad => OPEN + '\n' + base + ' '.repeat(pad) + '\n```';
  const accepted = collectAnalysisGraph(build(underPad), record, selected);
  assert.equal(accepted.issue, null);
  assert.equal(accepted.graph.nodes.length, method['asin-ads'].nodes.length);
  const rejected = collectAnalysisGraph(build(overPad), record, selected);
  assert.equal(rejected.graph, null);
  assert.equal(rejected.issue.code, 'analysisInvalid');
});

import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { collectAdvertisingAdvice } from '../src/advice.mjs';
import { BusinessClient } from '../src/business.mjs';
import { SessionStore } from '../src/sessions.mjs';
import { SettingsStore } from '../src/settings.mjs';
import { runPi } from '../src/pi-runtime.mjs';

const scope = { sourceAccount: 'offline-account', marketId: '49', asin: 'B012345678', endDate: '2026-11-05', displayCurrency: 'original' };
const levels = ['campaign', 'adGroup', 'target', 'searchTerm'];
function row(level = 'searchTerm', patch = {}) {
  const identity = { level, key: 'object-' + level, sourceAccount: scope.sourceAccount, marketId: scope.marketId, adType: 'SP', campaignId: 'c1', adGroupId: level === 'campaign' ? null : 'g1', targetFamily: ['target', 'searchTerm'].includes(level) ? 'keyword' : null, targetId: null, keywordId: ['target', 'searchTerm'].includes(level) ? 'k1' : null, searchTerm: level === 'searchTerm' ? 'same text' : null, normalizedSearchTerm: level === 'searchTerm' ? 'same text' : null, reportKind: 'search_keyword', currency: 'EUR', ...patch };
  const labels = { campaignName: 'Campaign', adGroupName: 'Group', targetText: 'same text', matchType: 'broad', targetingType: null, origin: 'manual', searchTerm: level === 'searchTerm' ? 'same text' : null };
  const next = levels[levels.indexOf(level) + 1];
  return { identity, labels, metrics: { d7: { window: { start: '2026-10-30', end: scope.endDate, days: 7 }, metrics: { clicks: '15', adOrders: null, adSpend: '12.3400', coverage: { state: 'partial' } } } }, coverage: { state: 'partial', missingDates: ['2026-11-02'] }, association: { status: 'mixed', asinCount: 2, asins: [scope.asin, 'B099999999'] }, trend: { classification: 'insufficient', evidenceState: 'suspected' }, drill: next ? { endpoint: '/api/business-diagnostics/advertising', level: next, parameters: { level: next, asin: scope.asin, adType: 'SP', campaignId: 'c1', adGroupId: next === 'adGroup' ? null : 'g1', targetFamily: next === 'searchTerm' ? 'keyword' : null, targetId: next === 'searchTerm' ? 'k1' : null } } : null };
}
function evidence(id = 'e1', item = row()) {
  return { reference: { id, toolName: 'business_advertising', scope: { ...scope }, endpoint: '/api/business-diagnostics/advertising', completeness: 'partial', truncated: true }, data: { queryEcho: { ...scope, route: 'advertising', level: item.identity.level }, children: [item] } };
}
function record(items = [evidence()]) {
  return { businessScope: { ...scope }, evidence: items.map(item => item.reference), evidenceData: Object.fromEntries(items.map(item => [item.reference.id, item.data])) };
}
function item(patch = {}) { return { kind: 'negative', evidenceId: 'e1', objectKey: 'object-searchTerm', contextEvidenceIds: [], title: '人工复核相关性后再考虑否词', reason: '源样本与覆盖不足，不据此直接否定流量。', risks: ['保护词及归因尚需核实'], recheck: ['归因成熟后复查同一搜索词的点击/订单与相关性'], ...patch }; }
function reply(items = [item()]) { return '已知样本不足，建议先人工复核。\n\n```agent-advice\n' + JSON.stringify({ version: 1, items }) + '\n```'; }
function temp(t) { const dir = mkdtempSync(join(process.env.PI_SCRATCH_DIR || tmpdir(), 'agent-m4-')); t.after(() => rmSync(dir, { recursive: true, force: true })); return dir; }
function configured(dir) {
  const model = { id: 'fixture', name: 'Fixture', enabled: true, reasoningMode: 'none', thinkingLevels: ['auto'], contextWindow: 32768, maxTokens: 4096 };
  const channel = { id: randomUUID(), name: 'Offline', protocol: 'openai-completions', baseUrl: 'https://offline.invalid/v1', apiKey: 'fake-only', enabled: true, models: [model] };
  const selection = { channelId: channel.id, modelId: model.id, thinkingLevel: 'auto' };
  const settings = new SettingsStore(dir); settings.save({ revision: 0, channels: [channel], defaultSelection: selection });
  return { model, channel, selection, settings };
}
function completion(text, args) {
  const delta = args ? { role: 'assistant', tool_calls: [{ index: 0, id: 'call_' + args.level, type: 'function', function: { name: 'business_advertising', arguments: JSON.stringify(args) } }] } : { role: 'assistant', content: text };
  const chunks = [{ id: 'chat_offline', object: 'chat.completion.chunk', model: 'fixture', choices: [{ index: 0, delta, finish_reason: null }] }, { id: 'chat_offline', object: 'chat.completion.chunk', model: 'fixture', choices: [{ index: 0, delta: {}, finish_reason: args ? 'tool_calls' : 'stop' }], usage: { prompt_tokens: 100, completion_tokens: 50, total_tokens: 150 } }];
  return new Response(chunks.map(chunk => `data: ${JSON.stringify(chunk)}\n\n`).join('') + 'data: [DONE]\n\n', { headers: { 'content-type': 'text/event-stream' } });
}

test('advice copies exact saved object identity and preserves original partial/shared evidence', () => {
  const r = record(); const before = JSON.stringify(r); const result = collectAdvertisingAdvice(reply(), r);
  assert.equal(result.adviceIssue, null); assert.equal(result.advice.length, 1);
  assert.equal(result.text, '已知样本不足，建议先人工复核。');
  assert.deepEqual(result.advice[0].identity, r.evidenceData.e1.children[0].identity);
  assert.equal(result.advice[0].status, 'pendingReview');
  assert.ok(result.advice[0].cautions.some(x => x.includes('共享')));
  assert.ok(result.advice[0].cautions.some(x => x.includes('覆盖不完整')));
  assert.ok(result.advice[0].cautions.some(x => x.includes('分页')));
  assert.equal(JSON.stringify(r), before);
});

test('same-name objects across campaign, adType and target namespaces are not merged', () => {
  const a = row('target', { key: 'SP:c1:keyword:k1' });
  const b = row('target', { key: 'SB:c2:productTarget:k1', adType: 'SB', campaignId: 'c2', targetFamily: 'productTarget', targetId: 'k1', keywordId: null });
  const r = record([evidence('e1', a), evidence('e2', b)]);
  const result = collectAdvertisingAdvice(reply([item({ kind: 'bid', objectKey: a.identity.key }), item({ kind: 'bid', evidenceId: 'e2', objectKey: b.identity.key })]), r);
  assert.equal(result.advice.length, 2);
  assert.equal(result.advice[0].identity.keywordId, 'k1'); assert.equal(result.advice[0].identity.targetId, null);
  assert.equal(result.advice[1].identity.keywordId, null); assert.equal(result.advice[1].identity.targetId, 'k1');
  assert.notEqual(result.advice[0].objectKey, result.advice[1].objectKey);
});

test('unknown/foreign scope or object, illegal kind-level and duplicate objects reject entire batch', () => {
  for (const invalid of [item({ evidenceId: 'other-session' }), item({ objectKey: 'invented' }), item({ kind: 'budget' }), item({ kind: 'execute' }), item({ identity: { campaignId: 'forged' } })]) {
    const text = reply([item(), invalid]); const out = collectAdvertisingAdvice(text, record());
    assert.equal(out.text, text); assert.deepEqual(out.advice, []); assert.equal(out.adviceIssue.code, 'adviceInvalid');
  }
  const duplicate = collectAdvertisingAdvice(reply([item(), item()]), record()); assert.equal(duplicate.advice.length, 0);
  const foreign = record(); foreign.evidenceData.e1.children[0].identity.marketId = '50';
  assert.equal(collectAdvertisingAdvice(reply(), foreign).advice.length, 0);
  foreign.evidenceData.e1.children[0].identity.marketId = scope.marketId; foreign.evidence[0].scope.asin = 'B099999999';
  assert.equal(collectAdvertisingAdvice(reply(), foreign).advice.length, 0);
  assert.equal(collectAdvertisingAdvice(reply(), { ...record(), businessScope: null }).advice.length, 0);
});

test('context evidence must be same-scope and missing currency/match type remain explicit cautions', () => {
  const ad = evidence(); ad.data.children[0].identity.currency = null; ad.data.children[0].labels.matchType = null;
  const overview = { reference: { id: 'ctx', toolName: 'business_asin_overview', scope }, data: { queryEcho: { ...scope, route: 'asin' } } };
  const r = record([ad, overview]); const out = collectAdvertisingAdvice(reply([item({ contextEvidenceIds: ['ctx'] })]), r);
  assert.deepEqual(out.advice[0].contextEvidenceIds, ['ctx']);
  assert.ok(out.advice[0].cautions.some(x => x.includes('来源币种')));
  assert.ok(out.advice[0].cautions.some(x => x.includes('匹配类型')));
  assert.ok(!out.advice[0].cautions.some(x => x.includes('未同时关联')));
  r.evidenceData.ctx.queryEcho.endDate = '2026-11-04';
  assert.equal(collectAdvertisingAdvice(reply([item({ contextEvidenceIds: ['ctx'] })]), r).advice.length, 0);
});

test('malformed/unfinished/multiple metadata remains visible with no accepted advice; ordinary fenced examples are inert', () => {
  for (const source of ['```agent-advice\n{', '```agent-advice\n{}\n```', reply() + '\n' + reply(), reply(Array(9).fill(item())), reply([item({ risks: [] })])]) {
    const out = collectAdvertisingAdvice(source, record()); assert.equal(out.text, source); assert.equal(out.advice.length, 0); assert.ok(out.adviceIssue);
  }
  const example = '````markdown\n' + reply() + '\n````';
  assert.deepEqual(collectAdvertisingAdvice(example, record()), { text: example, advice: [], adviceIssue: null });
  assert.deepEqual(collectAdvertisingAdvice('普通解释', record()), { text: '普通解释', advice: [], adviceIssue: null });
});

test('real Pi offline four-level drill persists advice with saved references only in the bound session', async t => {
  const dir = temp(t); const f = configured(dir); const calls = []; let modelCalls = 0;
  const client = new BusinessClient(async (url, init) => {
    calls.push({ path: url.pathname, query: Object.fromEntries(url.searchParams), method: init.method });
    if (url.pathname.endsWith('/options')) return Response.json({ businessDate: '2026-11-06', defaultEndDate: scope.endDate, timeZone: 'Asia/Shanghai', currencies: { state: 'available', modes: ['original'] }, shops: [{ sourceAccount: scope.sourceAccount, marketId: scope.marketId, label: 'Offline DE', siteCode: 'DE' }] });
    assert.ok(url.pathname.endsWith('/advertising'));
    const query = Object.fromEntries(url.searchParams); const child = row(query.level);
    const echo = { ...query, page: Number(query.page), pageSize: Number(query.pageSize) };
    if (query.level === 'campaign') echo.campaignId = null;
    if (['campaign', 'adGroup'].includes(query.level)) Object.assign(echo, { adGroupId: null, targetFamily: null, targetId: null });
    return Response.json({ queryEcho: { route: 'advertising', ...echo }, source: { ads: 'offline fixture' }, publication: { adsAsOf: null }, generatedAt: '2026-11-06T00:00:00Z', coverage: { state: 'partial' }, completeness: 'partial', conversion: { applied: 'original' }, warnings: [], totals: { additive: false }, parent: null, children: [child], page: Number(query.page), pageSize: Number(query.pageSize), count: 1, total: 2 });
  });
  const requests = [
    { level: 'campaign' }, { level: 'adGroup', adType: 'SP', campaignId: 'c1' },
    { level: 'target', adType: 'SP', campaignId: 'c1', adGroupId: 'g1' },
    { level: 'searchTerm', adType: 'SP', campaignId: 'c1', adGroupId: 'g1', targetFamily: 'keyword', targetId: 'k1' },
  ];
  const store = new SessionStore(dir, f.settings, args => runPi({ ...args, fetch: async (_url, init) => {
    const body = JSON.parse(init.body);
    assert.deepEqual(body.tools.map(tool => tool.function.name).sort(), ['business_advertising', 'business_asin_overview', 'business_inventory', 'business_sales_windows']);
    assert.ok(JSON.stringify(body.messages[0]).includes('广告专项建议'));
    if (modelCalls < 4) return completion('', requests[modelCalls++]);
    modelCalls++;
    const toolResult = JSON.parse(body.messages.filter(message => message.role === 'tool').at(-1).content);
    return completion(reply([item({ evidenceId: toolResult.reference.id, objectKey: toolResult.data.children[0].identity.key })]));
  } }), client);
  const a = await store.create({ businessScope: scope }); const b = await store.create({}); const frames = [];
  await store.send(store.prepare(a.id, '分析广告并给出可复核建议'), frame => frames.push(frame));
  const result = store.get(a.id); const answer = result.messages.at(-1);
  assert.equal(result.lastError, null); assert.equal(modelCalls, 5); assert.equal(result.evidence.length, 4);
  assert.equal(answer.advice.length, 1); assert.equal(answer.advice[0].identity.keywordId, 'k1');
  assert.ok(!answer.text.includes('agent-advice')); assert.ok(JSON.stringify(store.read(a.id).entries).includes('agent-advice'));
  assert.equal(frames.at(-1).session.messages.at(-1).advice[0].id, answer.advice[0].id);
  assert.equal(store.get(b.id).messages.length, 0); assert.deepEqual(store.get(b.id).evidence, []);
  assert.ok(calls.every(call => call.method === 'GET'));
  assert.equal(calls.filter(call => call.path.endsWith('/advertising')).length, 4);
});

test('cancelled or output-limited replies never produce advice cards', async t => {
  for (const code of ['cancelled', 'outputLimit']) {
    const dir = temp(t); const f = configured(dir);
    const store = new SessionStore(dir, f.settings, async args => {
      args.onEvent({ type: 'delta', text: reply() });
      return { entries: [], text: reply(), error: { code, message: 'Offline failure' } };
    }, { validateScope: async input => input });
    const session = await store.create({ businessScope: scope });
    const result = await store.send(store.prepare(session.id, '分析广告'), () => {});
    assert.equal(result.messages.at(-1).advice, undefined);
    assert.equal(result.messages.at(-1).adviceIssue.code, 'adviceIncomplete');
    assert.ok(result.messages.at(-1).text.includes('agent-advice'));
  }
});

test('ordinary responses keep existing displayed text and do not interpret advice examples', async t => {
  const dir = temp(t); const f = configured(dir); const first = '说明：'; const example = reply();
  const store = new SessionStore(dir, f.settings, async args => {
    args.onEvent({ type: 'delta', text: first }); args.onEvent({ type: 'delta', text: example });
    return { entries: [], text: example, error: null };
  });
  const session = await store.create({});
  const result = await store.send(store.prepare(session.id, '解释格式'), () => {});
  assert.equal(result.messages.at(-1).text, first + example);
  assert.equal(result.messages.at(-1).advice, undefined);
  assert.equal(result.messages.at(-1).adviceIssue, undefined);
});

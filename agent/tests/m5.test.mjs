import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { ResearchClient, RESEARCH_ENDPOINT, selectedResearch } from '../src/research.mjs';
import { SessionStore } from '../src/sessions.mjs';
import { SettingsStore } from '../src/settings.mjs';
import { runPi } from '../src/pi-runtime.mjs';
import { createAgentServer } from '../src/server.mjs';

const query = { projectId: 'prj_fixture', siteCode: 'DE', date: '2026-11-05' };
const options = { businessDate: '2026-11-06', businessTimeZone: 'Asia/Shanghai', projects: [{ projectId: query.projectId, name: 'Offline project', sites: [{ siteCode: 'DE', label: 'Germany' }] }] };
function product(patch = {}) {
  return { asin: 'B012345678', enabled: true, status: 'available', dataDate: '2026-11-03', title: 'OFFLINE_COMPETITOR_20261105', price: '0.0000', priceBasis: 'listed', currency: 'EUR', coupon: '', subcategoryRanks: [{ name: 'Category', code: 'cat', rank: null }], providerId: 'fixture-only', sourceUpdatedAt: '2026-11-03T10:00:00Z', collectedAt: '2026-11-05T08:00:00Z', imageUrl: 'https://unused.invalid/image', ...patch };
}
function fixture(calls, transform = value => value) {
  return new ResearchClient(async (url, init) => {
    calls.push({ url: String(url), method: init.method, redirect: init.redirect });
    if (url.pathname.endsWith('/options')) return Response.json(options);
    assert.equal(url.pathname, RESEARCH_ENDPOINT);
    const q = Object.fromEntries(url.searchParams);
    return Response.json(transform({ ...q, businessDate: '2026-11-06', items: [product(), product({ asin: 'B099999999', status: 'disabled', enabled: false, price: '999' })] }));
  });
}
function temp(t) { const dir = mkdtempSync(join(process.env.PI_SCRATCH_DIR || tmpdir(), 'agent-m5-')); t.after(() => rmSync(dir, { recursive: true, force: true })); return dir; }
function configured(dir) {
  const model = { id: 'fixture', name: 'Fixture', enabled: true, reasoningMode: 'none', thinkingLevels: ['auto'], contextWindow: 32768, maxTokens: 4096 };
  const channel = { id: randomUUID(), name: 'Offline', protocol: 'openai-completions', baseUrl: 'https://offline.invalid/v1', apiKey: 'offline-only', enabled: true, models: [model] };
  const selection = { channelId: channel.id, modelId: model.id, thinkingLevel: 'auto' };
  const settings = new SettingsStore(dir); settings.save({ revision: 0, channels: [channel], defaultSelection: selection });
  return settings;
}
function completion(text = '已收到用户选定资料。') {
  const events = [{ id: 'offline', object: 'chat.completion.chunk', model: 'fixture', choices: [{ index: 0, delta: { role: 'assistant', content: text }, finish_reason: null }] }, { id: 'offline', object: 'chat.completion.chunk', model: 'fixture', choices: [{ index: 0, delta: {}, finish_reason: 'stop' }], usage: { prompt_tokens: 100, completion_tokens: 10, total_tokens: 110 } }];
  return new Response(events.map(value => `data: ${JSON.stringify(value)}\n\n`).join('') + 'data: [DONE]\n\n', { headers: { 'content-type': 'text/event-stream' } });
}

test('stored snapshot uses fixed GETs and exact date; preserves zero, null, currency and distinct source/capture dates', async () => {
  const calls = []; const saved = await fixture(calls).snapshot(query);
  assert.equal(calls.length, 2); assert.ok(calls.every(call => call.method === 'GET' && call.redirect === 'error'));
  assert.deepEqual(Object.fromEntries(new URL(calls[1].url).searchParams), query);
  assert.equal(saved.reference.state, 'partial'); assert.equal(saved.reference.itemCount, 2); assert.equal(saved.reference.availableCount, 1);
  assert.equal(saved.data.items[0].price, '0.0000'); assert.equal(saved.data.items[0].coupon, '');
  assert.equal(saved.data.items[0].dataDate, '2026-11-03'); assert.equal(saved.data.date, '2026-11-05');
  assert.equal(saved.data.items[0].subcategoryRanks[0].rank, null);
  assert.equal(saved.data.items[1].status, 'disabled'); assert.equal(saved.data.items[1].price, null);
  assert.equal(saved.data.items[0].imageUrl, undefined);
  assert.ok(saved.data.notes.some(note => note.includes('不可信')));
});

test('unlisted project/site, future/invalid date and foreign response are refused without fallback or retry', async () => {
  const calls = []; const client = fixture(calls);
  for (const input of [{ ...query, projectId: 'other' }, { ...query, siteCode: 'UK' }, { ...query, date: '2026-11-07' }, { ...query, date: '2026-02-30' }, { ...query, url: 'https://foreign.invalid' }]) await assert.rejects(client.snapshot(input), e => e.code === 'invalidInput');
  assert.ok(calls.every(call => new URL(call.url).pathname.endsWith('/options')));
  const mismatches = ['projectId', 'siteCode', 'date'];
  for (const key of mismatches) await assert.rejects(fixture([], result => ({ ...result, [key]: 'foreign' })).snapshot(query), e => e.code === 'researchInvalid');
  const failedCalls = []; const failed = new ResearchClient(async (url) => { failedCalls.push(String(url)); return new Response('', { status: 503 }); });
  await assert.rejects(failed.options(), e => e.code === 'researchUnavailable'); assert.equal(failedCalls.length, 1);
});

test('empty, noData, payload and row bounds remain explicit, never silently truncated', async () => {
  const empty = await fixture([], data => ({ ...data, items: [] })).snapshot(query);
  assert.equal(empty.reference.state, 'empty'); assert.equal(empty.reference.itemCount, 0);
  const noData = await fixture([], data => ({ ...data, items: [product({ status: 'noData' })] })).snapshot(query);
  assert.equal(noData.reference.state, 'empty'); assert.equal(noData.data.items[0].price, null);
  await assert.rejects(fixture([], data => ({ ...data, items: Array(101).fill(product()) })).snapshot(query), e => e.code === 'researchTooLarge');
  await assert.rejects(fixture([], data => ({ ...data, items: [product({ title: 'x'.repeat(60001) })] })).snapshot(query), e => e.code === 'researchTooLarge');
  const large = new ResearchClient(async () => Response.json({ large: 'x'.repeat(2 * 1024 * 1024) }));
  await assert.rejects(large.options(), e => e.code === 'researchTooLarge');
});

test('attaching saves only this private session, reuses duplicate reference and saved reads never refetch', async t => {
  const dir = temp(t); const settings = configured(dir); const calls = []; let modelCalls = 0;
  const store = new SessionStore(dir, settings, async () => { modelCalls++; throw Error('not allowed'); }, null, fixture(calls));
  const a = await store.create({}); const b = await store.create({});
  assert.deepEqual(store.get(a.id).research, []);
  const first = await store.attachResearch(a.id, query); const id = first.research[0].id;
  const second = await store.attachResearch(a.id, query);
  assert.equal(second.research.length, 1); assert.equal(second.research[0].id, id); assert.equal(second.state, 'idle');
  const count = calls.length; assert.equal(store.research(a.id, id).data.items[0].price, '0.0000'); assert.equal(calls.length, count);
  assert.throws(() => store.research(b.id, id), e => e.code === 'researchNotFound');
  assert.equal(store.get(a.id).researchData, undefined); assert.equal(store.list().sessions[0].research, undefined);
  assert.deepEqual(store.get(b.id).research, []); assert.equal(modelCalls, 0);
  assert.throws(() => store.prepare(b.id, 'question', [], [id]), e => e.code === 'researchNotFound');
  assert.throws(() => selectedResearch(store.read(a.id), [id, id]), e => e.code === 'invalidInput');
  assert.throws(() => selectedResearch(store.read(a.id), [id, 'x', 'y']), e => e.code === 'invalidInput');
});

test('cancelled import saves nothing and holds session mutations until it settles', async t => {
  const dir = temp(t); const settings = configured(dir); let entered; const ready = new Promise(resolve => { entered = resolve; });
  const store = new SessionStore(dir, settings, undefined, null, { snapshot: async (_input, signal) => {
    entered(); return new Promise((_resolve, reject) => signal.addEventListener('abort', () => reject(Error('cancelled')), { once: true }));
  } });
  const a = await store.create({}); const before = JSON.stringify(store.read(a.id));
  const active = store.attachResearch(a.id, query); await ready;
  assert.equal(store.get(a.id).state, 'running');
  assert.throws(() => store.prepare(a.id, 'hello'), e => e.code === 'sessionBusy');
  await assert.rejects(store.select(a.id, {}), e => e.code === 'sessionBusy');
  await assert.rejects(store.attachResearch(a.id, query), e => e.code === 'sessionBusy');
  store.stop(a.id); await assert.rejects(active);
  assert.equal(JSON.stringify(store.read(a.id)), before); assert.equal(store.get(a.id).state, 'idle');
});

test('real Pi request receives only selected snapshots as user data, keeps visible text, history and session isolation', async t => {
  const dir = temp(t); const settings = configured(dir); const requests = []; const calls = [];
  const client = fixture(calls, data => ({ ...data, items: [product({ title: data.date === query.date ? 'SELECTED_A_DATA' : 'UNSELECTED_A_DATA' })] }));
  const store = new SessionStore(dir, settings, args => runPi({ ...args, fetch: async (_url, init) => { requests.push(JSON.parse(init.body)); return completion(); } }), null, client);
  const a = await store.create({}); const b = await store.create({});
  const first = await store.attachResearch(a.id, query); const selectedId = first.research[0].id;
  await store.attachResearch(a.id, { ...query, date: '2026-11-04' });
  const result = await store.send(store.prepare(a.id, '比较附加资料', [], [selectedId]), () => {});
  const sent = JSON.stringify(requests[0]);
  assert.ok(sent.includes('SELECTED_A_DATA')); assert.ok(!sent.includes('UNSELECTED_A_DATA'));
  assert.ok(!JSON.stringify(requests[0].messages[0]).includes('SELECTED_A_DATA'), 'data never inserted into system instructions');
  assert.equal(requests[0].tools?.length ?? 0, 0);
  assert.equal(result.messages[0].text, '比较附加资料'); assert.deepEqual(result.messages[0].researchIds, [selectedId]);
  assert.ok(JSON.stringify(store.read(a.id).entries).includes('SELECTED_A_DATA'));
  await store.send(store.prepare(b.id, '普通问题'), () => {});
  assert.ok(!JSON.stringify(requests[1]).includes('SELECTED_A_DATA')); assert.equal(requests[1].tools?.length ?? 0, 0);
  await store.send(store.prepare(a.id, '继续解释，不重新附加'), () => {});
  assert.ok(JSON.stringify(requests[2]).includes('SELECTED_A_DATA'), 'previously shared data remains in conversation history');
  assert.ok(!JSON.stringify(requests[2]).includes('UNSELECTED_A_DATA'));
  assert.equal(calls.filter(call => new URL(call.url).pathname === RESEARCH_ENDPOINT).length, 2, 'sending does not refetch');
});

test('new HTTP endpoints preserve auth, saved-only reads and reject foreign message refs before runner', async t => {
  const dir = temp(t); configured(dir); const key = 'f'.repeat(64); let modelCalls = 0;
  const { server, sessions } = createAgentServer({ directory: dir, internalKey: key, researchClient: fixture([]), runner: async () => { modelCalls++; throw Error('unexpected'); } });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => { server.closeAllConnections(); server.close(resolve); }));
  const base = `http://127.0.0.1:${server.address().port}/api/agent`; const headers = { 'x-yfn-agent-key': key, 'content-type': 'application/json' };
  assert.equal((await fetch(base + '/research/options')).status, 401);
  const opt = await fetch(base + '/research/options', { headers }); assert.equal(opt.status, 200); assert.equal((await opt.json()).projects.length, 1);
  const a = await sessions.create({}); const b = await sessions.create({});
  const attach = await fetch(`${base}/sessions/${a.id}/research`, { method: 'POST', headers, body: JSON.stringify(query) });
  assert.equal(attach.status, 200); const saved = await attach.json(); const id = saved.research[0].id;
  assert.equal(saved.state, 'idle');
  assert.equal((await fetch(`${base}/sessions/${a.id}/research/${id}`, { headers })).status, 200);
  assert.equal((await fetch(`${base}/sessions/${b.id}/research/${id}`, { headers })).status, 404);
  assert.equal((await fetch(`${base}/sessions/${b.id}/messages`, { method: 'POST', headers, body: JSON.stringify({ text: 'question', researchIds: [id] }) })).status, 404);
  assert.equal(modelCalls, 0); assert.equal(sessions.get(b.id).messages.length, 0);
});

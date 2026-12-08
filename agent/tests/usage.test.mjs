import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { aggregateUsage, callUsage, contextSnapshot, contextView, emptyTotals, sessionUsage } from '../src/usage.mjs';
import { compactionPolicy } from '../src/compaction.mjs';
import { runPi } from '../src/pi-runtime.mjs';
import { SettingsStore } from '../src/settings.mjs';
import { SessionStore } from '../src/sessions.mjs';

function temp(t) { const dir = mkdtempSync(join(process.env.PI_SCRATCH_DIR || tmpdir(), 'agent-usage-')); t.after(() => rmSync(dir, { recursive: true, force: true })); return dir; }
function config(dir) {
  const model = { id: 'fixture', name: 'Fixture', enabled: true, reasoningMode: 'none', thinkingLevels: ['auto'], contextWindow: 32768, maxTokens: 4096 };
  const other = { ...model, id: 'fixture-b', name: 'Fixture B', contextWindow: 16384, maxTokens: 2048 };
  const channel = { id: randomUUID(), name: 'Offline', protocol: 'openai-completions', baseUrl: 'https://offline.invalid/v1', apiKey: 'fake-only', enabled: true, models: [model, other] };
  const selection = { channelId: channel.id, modelId: model.id, thinkingLevel: 'auto' };
  const settings = new SettingsStore(dir); settings.save({ revision: 0, channels: [channel], defaultSelection: selection });
  return { model, other, channel, selection, settings };
}
// Pi usage as the SDK reports it: input already excludes cache read/write traffic.
function piUsage({ input, output, cacheRead = 0, cacheWrite = 0 }) { return { input, output, cacheRead, cacheWrite, totalTokens: input + output + cacheRead + cacheWrite, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } }; }
function assistantEntry(id, usage) { return { id, type: 'message', message: { role: 'assistant', content: [{ type: 'text', text: 'ok' }], usage, stopReason: 'stop', timestamp: 1 } }; }
function userEntry(id) { return { id, type: 'message', message: { role: 'user', content: [{ type: 'text', text: 'q' }], timestamp: 1 } }; }
function completion({ text = '', tool = null } = {}, { prompt = 100, completionTokens = 5, cached = 0 } = {}) {
  const delta = tool ? { role: 'assistant', tool_calls: [{ index: 0, id: 'call_usage', type: 'function', function: { name: tool, arguments: '{}' } }] } : { role: 'assistant', content: text };
  const events = [
    { id: 'chat_usage', object: 'chat.completion.chunk', model: 'fixture', choices: [{ index: 0, delta, finish_reason: null }] },
    { id: 'chat_usage', object: 'chat.completion.chunk', model: 'fixture', choices: [{ index: 0, delta: {}, finish_reason: tool ? 'tool_calls' : 'stop' }], usage: { prompt_tokens: prompt, completion_tokens: completionTokens, total_tokens: prompt + completionTokens, prompt_tokens_details: { cached_tokens: cached } } },
  ];
  return new Response(events.map(event => `data: ${JSON.stringify(event)}\n\n`).join('') + 'data: [DONE]\n\n', { headers: { 'content-type': 'text/event-stream' } });
}
// Fake runner: appends one assistant entry per round with the next planned usage and a context measurement.
function fakeRunner(state) {
  return async args => {
    if (state.gate) await state.gate;
    const usage = state.usages.shift() ?? piUsage({ input: 10, output: 5 });
    const entries = [...args.entries, userEntry(randomUUID()), assistantEntry(randomUUID(), usage)];
    return { entries, error: null, text: 'done', context: state.context(entries) };
  };
}

test('Pi prompt totals add cache traffic back and report a cache hit rate only when reads are complete', () => {
  const first = aggregateUsage([assistantEntry('a1', piUsage({ input: 70, output: 20, cacheRead: 30, cacheWrite: 0 }))]);
  assert.deepEqual(first, {
    input: 100, output: 20, cacheRead: 30, cacheWrite: null, total: 120, cacheHitRate: 0.3,
    recordedCalls: 1, unavailableCalls: 0, coverage: 'recorded',
  });
  const combined = aggregateUsage([
    assistantEntry('a1', piUsage({ input: 70, output: 20, cacheRead: 30, cacheWrite: 0 })),
    assistantEntry('a2', piUsage({ input: 50, output: 10, cacheRead: 50 })),
  ]);
  assert.equal(combined.input, 200);
  assert.equal(combined.output, 30);
  assert.equal(combined.total, 230);
  assert.equal(combined.cacheRead, 80);
  assert.equal(combined.cacheHitRate, 0.4);
  assert.equal(combined.cacheWrite, null, 'no call proved a cache write, so nothing is reported');
  // A third round with no usable usage changes only the coverage counters, never the token sums.
  const partial = aggregateUsage([
    assistantEntry('a1', piUsage({ input: 70, output: 20, cacheRead: 30 })),
    assistantEntry('a2', piUsage({ input: 50, output: 10, cacheRead: 50 })),
    assistantEntry('a3', undefined),
  ]);
  assert.equal(partial.input, 200);
  assert.equal(partial.output, 30);
  assert.equal(partial.total, 230);
  assert.equal(partial.cacheRead, 80);
  assert.equal(partial.recordedCalls, 2);
  assert.equal(partial.unavailableCalls, 1);
  assert.equal(partial.cacheHitRate, null, 'an unavailable call leaves cache coverage incomplete, so no biased percentage');
});

test('zero cache fields stay unknown instead of proving a miss or a write', () => {
  const totals = aggregateUsage([assistantEntry('a1', piUsage({ input: 10, output: 5, cacheRead: 0, cacheWrite: 0 }))]);
  assert.equal(totals.input, 10);
  assert.equal(totals.total, 15);
  assert.equal(totals.cacheRead, null);
  assert.equal(totals.cacheWrite, null);
  assert.equal(totals.cacheHitRate, null, 'no biased percentage from an unreported cache read');
  assert.equal(totals.recordedCalls, 1);
  // A known read ratio survives an unknown cache write count.
  const mixed = aggregateUsage([assistantEntry('a1', piUsage({ input: 9, output: 1, cacheRead: 11, cacheWrite: 0 }))]);
  assert.equal(mixed.input, 20);
  assert.equal(mixed.cacheRead, 11);
  assert.equal(mixed.cacheWrite, null);
  assert.equal(mixed.cacheHitRate, 0.55);
});

test('absent, all-zero and invalid usage are unavailable, not zero tokens', () => {
  const totals = aggregateUsage([
    { id: 'n1', type: 'message', message: { role: 'assistant', content: [], stopReason: 'error', timestamp: 1 } },
    assistantEntry('n2', piUsage({ input: 0, output: 0 })),
    assistantEntry('n3', { input: -5, output: 2, cacheRead: 0, cacheWrite: 0 }),
    assistantEntry('n4', { input: '70', output: 2 }),
  ]);
  assert.deepEqual(totals, { ...emptyTotals(), unavailableCalls: 4 });
  assert.equal(totals.recordedCalls, 0);
  assert.equal(totals.unavailableCalls, 4);
  assert.equal(callUsage(undefined), null);
  // A retry/error message that still reports real tokens is recorded with its own usage.
  const failed = aggregateUsage([{ id: 'e1', type: 'message', message: { role: 'assistant', content: [], stopReason: 'error', usage: piUsage({ input: 70, output: 20, cacheRead: 30 }), timestamp: 1 } }]);
  assert.equal(failed.recordedCalls, 1);
  assert.equal(failed.input, 100);
  assert.equal(failed.cacheHitRate, 0.3);
});

test('lastTurn covers every newly added assistant entry once and never touches old entries', () => {
  const entries = [
    userEntry('old-user'),
    assistantEntry('old', piUsage({ input: 10, output: 2 })),
    assistantEntry('new-1', piUsage({ input: 70, output: 20, cacheRead: 30 })),
    assistantEntry('new-2', piUsage({ input: 50, output: 10, cacheRead: 50 })),
  ];
  const usage = sessionUsage({ entries, snapshot: { lastTurnEntryIds: ['new-1', 'new-2'] } });
  assert.equal(usage.version, 1);
  assert.equal(usage.cumulative.recordedCalls, 3);
  assert.equal(usage.lastTurn.recordedCalls, 2);
  assert.equal(usage.lastTurn.input, 200);
  assert.equal(usage.lastTurn.total, 230);
  assert.equal(usage.lastTurn.cacheHitRate, 0.4);
  // Re-reading the same entries (or listing the same ids twice) must not inflate anything.
  const reused = sessionUsage({ entries: [...entries, ...entries], snapshot: { lastTurnEntryIds: ['new-1', 'new-2', 'new-2'] } });
  assert.deepEqual(reused, usage);
  // Old sessions have no boundary: cumulative decodes, lastTurn stays unknown.
  const legacy = sessionUsage({ entries });
  assert.equal(legacy.cumulative.recordedCalls, 3);
  assert.equal(legacy.lastTurn, null);
  assert.equal(legacy.context, null);
  assert.deepEqual(sessionUsage({ entries: [] }), { version: 1, cumulative: emptyTotals(), lastTurn: null, context: null });
});

test('context follows the documented formulas and only shows a matching, validated measurement', () => {
  const limits = { channelId: 'channel', modelId: 'model', limit: 1000, reserve: 200 };
  const measuredAt = '2026-01-01T00:00:00.000Z';
  const snapshot = contextSnapshot({ measurement: { used: 300, limit: 1000, reserve: 200 }, channelId: 'channel', modelId: 'model', measuredAt });
  assert.deepEqual(contextView(snapshot, limits), { used: 300, limit: 1000, remaining: 700, reserve: 200, available: 500, basis: 'sdk-estimate', modelId: 'model', channelId: 'channel', measuredAt });
  assert.deepEqual(contextView(contextSnapshot({ measurement: { used: 900, limit: 1000, reserve: 200 }, channelId: 'channel', modelId: 'model', measuredAt }), limits).available, 0);
  assert.equal(contextView(snapshot, { ...limits, modelId: 'other' }), null, 'another model must not inherit the size');
  assert.equal(contextView(snapshot, { ...limits, channelId: 'other' }), null);
  assert.equal(contextView(snapshot, { ...limits, limit: 2000 }), null, 'changed context settings invalidate the snapshot');
  assert.equal(contextView(snapshot, { ...limits, reserve: 300 }), null);
  assert.equal(contextView(snapshot, null), null);
  assert.equal(contextView(contextSnapshot({ measurement: { used: null, limit: 1000, reserve: 200 }, channelId: 'channel', modelId: 'model', measuredAt }), limits), null, 'after compaction the SDK estimate is unknown, not stale');
  assert.equal(contextSnapshot({ measurement: { used: 1, limit: 0, reserve: 0 }, channelId: 'channel', modelId: 'model', measuredAt }), null);
  assert.equal(contextSnapshot({ measurement: { used: 1, limit: 1000, reserve: 200 }, channelId: null, modelId: 'model', measuredAt }), null);
});

test('real runPi offline captures SDK usage and context while keeping the same tools', async t => {
  const dir = temp(t); const f = config(dir); const requests = [];
  let executed = 0;
  const tool = { name: 'probe_tool', label: 'probe', description: 'Return a token.', parameters: { type: 'object', properties: {}, additionalProperties: false }, execute: async () => { executed++; return { content: [{ type: 'text', text: 'TOKEN' }], details: {} }; } };
  const result = await runPi({ ...f, cwd: dir, text: 'Use the tool', tools: [tool], fetch: async (_url, init) => {
    requests.push(JSON.parse(init.body));
    return requests.length === 1 ? completion({ tool: 'probe_tool' }, { cached: 30 }) : completion({ text: 'finished' }, { cached: 30 });
  } });
  assert.equal(result.error, null);
  assert.equal(executed, 1);
  assert.equal(result.steps, 2);
  assert.deepEqual(requests.map(body => body.tools.map(item => item.function.name)), [['probe_tool'], ['probe_tool']], 'the tool list is unchanged across rounds');
  assert.equal(result.text, 'finished');
  assert.ok(result.context && Number.isSafeInteger(result.context.used) && result.context.used > 0);
  assert.equal(result.context.limit, f.model.contextWindow);
  assert.equal(result.context.reserve, compactionPolicy(f.model).reserveTokens);
  const totals = aggregateUsage(result.entries);
  assert.equal(totals.recordedCalls, 2, 'both tool rounds count');
  assert.equal(totals.unavailableCalls, 0);
  assert.equal(totals.input, 200);
  assert.equal(totals.output, 10);
  assert.equal(totals.cacheRead, 60);
  assert.equal(totals.cacheWrite, null);
  assert.equal(totals.cacheHitRate, 0.3);
});

test('sessions save the round telemetry, keep last known stats while running, and reload without inflation', async t => {
  const dir = temp(t); const f = config(dir);
  const limits = () => ({ used: 1234, limit: f.model.contextWindow, reserve: compactionPolicy(f.model).reserveTokens });
  const state = { usages: [piUsage({ input: 70, output: 20, cacheRead: 30 }), piUsage({ input: 50, output: 10, cacheRead: 50 })], context: () => limits() };
  const store = new SessionStore(dir, f.settings, fakeRunner(state));
  const a = await store.create({});
  const b = await store.create({});
  assert.deepEqual(a.usage.cumulative, emptyTotals(), 'a new session reports unknown token values, never provider zeros');
  assert.equal(a.usage.lastTurn, null);
  assert.equal(a.usage.context, null);

  const first = await store.send(store.prepare(a.id, 'first question'), () => {});
  assert.deepEqual(first.usage.lastTurn, first.usage.cumulative);
  assert.equal(first.usage.cumulative.input, 100);
  assert.equal(first.usage.cumulative.total, 120);
  assert.equal(first.usage.cumulative.cacheHitRate, 0.3);
  assert.equal(first.usage.context.used, 1234);
  assert.equal(first.usage.context.limit, f.model.contextWindow);
  assert.equal(first.usage.context.reserve, limits().reserve);
  assert.equal(first.usage.context.remaining, f.model.contextWindow - 1234);
  assert.equal(first.usage.context.available, f.model.contextWindow - limits().reserve - 1234);
  assert.equal(first.usage.context.basis, 'sdk-estimate');
  assert.equal(first.usage.context.modelId, f.model.id);
  assert.equal(first.usage.context.channelId, f.channel.id);
  assert.ok(!Number.isNaN(Date.parse(first.usage.context.measuredAt)));

  // While a round is streaming the last completed round is still the last known measurement.
  let release; state.gate = new Promise(resolve => { release = resolve; });
  const sending = store.send(store.prepare(a.id, 'second question'), () => {});
  const streaming = store.get(a.id);
  assert.equal(streaming.state, 'running');
  assert.deepEqual(streaming.usage, first.usage);
  state.gate = null; release();
  const second = await sending;
  assert.equal(second.usage.cumulative.recordedCalls, 2);
  assert.equal(second.usage.cumulative.input, 200);
  assert.equal(second.usage.cumulative.output, 30);
  assert.equal(second.usage.cumulative.total, 230);
  assert.equal(second.usage.cumulative.cacheRead, 80);
  assert.equal(second.usage.cumulative.cacheHitRate, 0.4);
  assert.equal(second.usage.lastTurn.input, 100, 'lastTurn is the second round only');
  assert.equal(second.usage.lastTurn.recordedCalls, 1);
  assert.equal(second.usage.lastTurn.cacheHitRate, 0.5);

  // A fresh store must reproduce the saved stats without calling the runner again.
  const reloaded = new SessionStore(dir, f.settings, async () => { throw new Error('reload must not call the model'); });
  const same = reloaded.get(a.id);
  assert.deepEqual(same.usage, second.usage);
  assert.equal(reloaded.list().sessions.find(session => session.id === a.id).usage.cumulative.input, 200);
  // No cross-session leakage.
  assert.deepEqual(reloaded.get(b.id).usage, { version: 1, cumulative: emptyTotals(), lastTurn: null, context: null });
});

test('context is hidden after a model change or when the SDK estimate becomes unknown', async t => {
  const dir = temp(t); const f = config(dir);
  const state = { usages: [], context: () => ({ used: 500, limit: f.model.contextWindow, reserve: compactionPolicy(f.model).reserveTokens }) };
  const store = new SessionStore(dir, f.settings, fakeRunner(state));
  const session = await store.create({});
  const run = await store.send(store.prepare(session.id, 'q1'), () => {});
  assert.equal(run.usage.context.used, 500);

  const switched = await store.select(session.id, { selection: { channelId: f.channel.id, modelId: f.other.id, thinkingLevel: 'auto' } });
  assert.equal(switched.selection.modelId, f.other.id);
  assert.equal(switched.usage.context, null, 'a size measured for another model is not displayed');
  const back = await store.select(session.id, { selection: f.selection });
  assert.equal(back.usage.context, null, 'the old snapshot is cleared, not resurrected');

  state.context = () => ({ used: null, limit: f.model.contextWindow, reserve: compactionPolicy(f.model).reserveTokens });
  const unknown = await store.send(store.prepare(session.id, 'q2'), () => {});
  assert.equal(unknown.usage.context, null, 'compaction left the SDK estimate unknown, so no stale size');
  assert.equal(unknown.usage.cumulative.recordedCalls, 2);
});

test('legacy sessions decode additively: saved usage aggregated, unknown last turn kept null', async t => {
  const dir = temp(t); const f = config(dir);
  const now = new Date().toISOString();
  const id = randomUUID();
  const legacy = {
    id, title: '旧会话', selection: f.selection, businessScope: null, dataAccess: 'none', state: 'idle', createdAt: now, updatedAt: now, messages: [],
    entries: [userEntry('old-user'), assistantEntry('old-1', piUsage({ input: 24, output: 6 })), { id: 'old-2', type: 'message', message: { role: 'assistant', content: [], stopReason: 'stop', timestamp: 2 } }],
    evidence: [], evidenceData: {}, lastError: null,
  };
  mkdirSync(join(dir, 'sessions'), { recursive: true });
  writeFileSync(join(dir, 'sessions', `${id}.json`), JSON.stringify(legacy));
  const store = new SessionStore(dir, f.settings, async () => { throw new Error('legacy reads must not call the model'); });
  const view = store.get(id);
  assert.equal(view.usage.version, 1);
  assert.equal(view.usage.cumulative.input, 24);
  assert.equal(view.usage.cumulative.output, 6);
  assert.equal(view.usage.cumulative.recordedCalls, 1);
  assert.equal(view.usage.cumulative.unavailableCalls, 1);
  assert.equal(view.usage.cumulative.cacheHitRate, null);
  assert.equal(view.usage.lastTurn, null);
  assert.equal(view.usage.context, null);
  assert.ok(!('tokenUsage' in view), 'the internal snapshot is not exposed');
});

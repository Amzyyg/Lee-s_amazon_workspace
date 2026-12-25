import assert from 'node:assert/strict';
import test from 'node:test';
import { getSupportedThinkingLevels } from '@earendil-works/pi-ai';
import { getBuiltinModels, getBuiltinProviders } from '@earendil-works/pi-ai/providers/all';
import { thinkingLevels } from './channel-store.mjs';
import { fetchModelList, suggestLimits } from './model-catalog.mjs';
import { modelProtocols } from './runtime.mjs';

const key = 'fixture-catalog-key';
const baseUrl = 'https://relay.invalid/routing/';
const unknown = 'fixture-unknown-catalog-id';
const json = value => new Response(JSON.stringify(value));

test('bearer protocols list once and preserve unique upstream ids', async () => {
  for (const protocol of modelProtocols.slice(0, 2)) {
    const calls = [];
    const models = await fetchModelList({ protocol, baseUrl, key }, async (url, options) => {
      calls.push({ url, options });
      return json({ data: [{ id: unknown }, { id: 'later' }, { id: unknown }, { id: key }] });
    });
    assert.equal(calls.length, 1);
    const [{ url, options }] = calls;
    assert.equal(url, 'https://relay.invalid/routing/models');
    assert.equal(options.method, 'GET');
    assert.equal(options.redirect, 'error');
    assert.equal(options.headers.Authorization, 'Bearer ' + key);
    assert.ok(options.signal instanceof AbortSignal);
    assert.deepEqual(models.map(model => model.id), [unknown, 'later']);
    assert.doesNotMatch(JSON.stringify(models), new RegExp(key));
  }
});

test('messages catalog follows cursor pages with the same timeout and credentials', async () => {
  const calls = [];
  const pages = [
    { data: [{ id: unknown }, { id: 'page-end' }], has_more: true, last_id: 'cursor=1' },
    { data: [{ id: 'page-end' }, { id: 'tail' }], has_more: false, last_id: 'tail' },
  ];
  const models = await fetchModelList({ protocol: modelProtocols[2], baseUrl, key }, async (url, options) => {
    calls.push({ url, options });
    return json(pages.shift());
  });
  assert.equal(calls.length, 2);
  assert.equal(calls[0].url, 'https://relay.invalid/routing/v1/models');
  assert.equal(calls[1].url, calls[0].url + '?after_id=cursor%3D1');
  for (const { options } of calls) {
    assert.equal(options.signal, calls[0].options.signal);
    assert.equal(options.redirect, 'error');
    assert.equal(options.headers['x-api-key'], key);
    assert.equal(options.headers['anthropic-version'], '2023-06-01');
  }
  assert.deepEqual(models.map(model => model.id), [unknown, 'page-end', 'tail']);
});

test('authentication, malformed pages and oversized bodies return safe errors', async () => {
  const request = { protocol: modelProtocols[0], baseUrl, key };
  const expected = code => error => {
    assert.equal(error.status, 502);
    assert.equal(error.code, code);
    assert.doesNotMatch(error.stack, new RegExp(key));
    assert.equal(error.cause, undefined);
    if (code === 'modelListUnavailable') assert.match(error.message, /可手动输入模型/);
    return true;
  };
  for (const status of [401, 403, 404]) {
    const response = new Response(key, { status });
    const code = status === 404 ? 'modelListUnavailable' : 'keyRejected';
    await assert.rejects(fetchModelList(request, async () => response), expected(code));
  }
  for (const response of [new Response(key), json({ data: [null] }), new Response(' '.repeat(2 * 1024 * 1024 + 1))]) {
    await assert.rejects(fetchModelList(request, async () => response), expected('modelListUnavailable'));
  }
  await assert.rejects(fetchModelList(request, async () => { throw new Error(key); }), expected('modelListUnavailable'));
});

test('catalog requests use a fifteen-second timeout across the upstream call', async t => {
  const timeout = AbortSignal.timeout;
  t.mock.method(AbortSignal, 'timeout', milliseconds => {
    assert.equal(milliseconds, 15000);
    return timeout(5);
  });
  const keepAlive = setInterval(() => {}, 100);
  t.after(() => clearInterval(keepAlive));
  await assert.rejects(fetchModelList({ protocol: modelProtocols[0], baseUrl, key }, async (_url, { signal }) => {
    await new Promise((resolve, reject) => {
      signal.addEventListener('abort', () => reject(signal.reason), { once: true });
    });
  }), { code: 'modelListUnavailable', status: 502 });
});

test('limit suggestions use exact ids, minimum limits and common thinking levels', () => {
  const models = getBuiltinProviders().flatMap(getBuiltinModels);
  const groups = Map.groupBy(models, model => model.id);
  const matches = [...groups.values()].find(group => group.length > 1 &&
    group.some(model => model.contextWindow !== group[0].contextWindow || model.maxTokens !== group[0].maxTokens));
  assert.ok(matches);
  const [{ id }] = matches;
  const levels = matches.map(getSupportedThinkingLevels);
  assert.deepEqual(suggestLimits(id), {
    id, contextWindow: Math.min(...matches.map(model => model.contextWindow)),
    maxTokens: Math.min(...matches.map(model => model.maxTokens)),
    thinking: thinkingLevels.filter(level => levels.every(supported => supported.includes(level))),
    known: true,
  });
  for (const candidate of [unknown, id + '-unknown']) {
    assert.deepEqual(suggestLimits(candidate), { id: candidate, contextWindow: null, maxTokens: null, thinking: [], known: false });
  }
});

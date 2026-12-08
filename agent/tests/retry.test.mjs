import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { SessionStore } from '../src/sessions.mjs';
import { SettingsStore } from '../src/settings.mjs';
import { ATTEMPT_SCHEDULING_SLACK_MS, MAX_MODEL_RETRIES, MIN_MODEL_ATTEMPT_TIMEOUT_MS, MODEL_RETRY_DELAYS_MS, attemptTimeoutFor, modelAttemptTimeoutMs, providerRequestTimeoutMs, retryableModelStream, runPi } from '../src/pi-runtime.mjs';

function temp(t) { const dir = mkdtempSync(join(process.env.PI_SCRATCH_DIR || tmpdir(), 'retry-')); t.after(() => rmSync(dir, { recursive: true, force: true })); return dir; }
function configured(dir) {
  const model = { id: 'fixture', name: 'Fixture', enabled: true, reasoningMode: 'none', thinkingLevels: ['auto'], contextWindow: 32768, maxTokens: 4096 };
  const channel = { id: randomUUID(), name: 'Offline', protocol: 'openai-completions', baseUrl: 'https://offline.invalid/v1', apiKey: 'offline-only-key', enabled: true, models: [model] };
  const selection = { channelId: channel.id, modelId: model.id, thinkingLevel: 'auto' };
  const settings = new SettingsStore(dir);
  settings.save({ revision: 0, channels: [channel], defaultSelection: selection });
  return { model, channel, selection, settings };
}
function chunk(delta, finishReason = null, usage) { return { id: 'chat_fixture', object: 'chat.completion.chunk', model: 'fixture', choices: [{ index: 0, delta, finish_reason: finishReason }], ...(usage ? { usage } : {}) }; }
function sse(body) { return new Response(body, { headers: { 'content-type': 'text/event-stream' } }); }
function completion(text, toolName) {
  const delta = toolName ? { role: 'assistant', tool_calls: [{ index: 0, id: `call_${toolName}`, type: 'function', function: { name: toolName, arguments: '{}' } }] } : { role: 'assistant', content: text };
  const data = [chunk(delta, null), chunk({}, toolName ? 'tool_calls' : 'stop', { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 })];
  return sse(data.map(item => `data: ${JSON.stringify(item)}\n\n`).join('') + 'data: [DONE]\n\n');
}
function hangingFetch(_url, init) {
  return new Promise((_resolve, reject) => {
    const abort = () => reject(new DOMException('Aborted', 'AbortError'));
    if (init.signal.aborted) abort(); else init.signal.addEventListener('abort', abort, { once: true });
  });
}
// Streams one real text delta, then stays open until the request is aborted, so a timed-out attempt has
// text of its own that must be rolled back instead of being concatenated with the retried attempt.
function textThenHang(text) {
  return (_url, init) => new Promise(resolve => {
    const encoder = new TextEncoder();
    let controller = null;
    const body = new ReadableStream({
      start(value) {
        controller = value;
        value.enqueue(encoder.encode(`data: ${JSON.stringify(chunk({ role: 'assistant', content: text }))}\n\n`));
      },
    });
    init.signal.addEventListener('abort', () => { try { controller.error(new DOMException('Aborted', 'AbortError')); } catch {} }, { once: true });
    resolve(new Response(body, { headers: { 'content-type': 'text/event-stream' } }));
  });
}
const stepTool = { name: 'step_probe', label: 'Step probe', description: 'Return ok without reading data.', parameters: { type: 'object', properties: {}, additionalProperties: false }, execute: async () => ({ content: [{ type: 'text', text: 'ok' }], details: {} }) };

test('the retry contract is one bounded layer with the approved delays', () => {
  assert.deepEqual([...MODEL_RETRY_DELAYS_MS], [2000, 5000]);
  assert.equal(MAX_MODEL_RETRIES, 2);
  assert.equal(MIN_MODEL_ATTEMPT_TIMEOUT_MS, 1000);
  // A finite run deadline keeps room for both retries and their backoff inside the same deadline.
  const reserve = 7000 + ATTEMPT_SCHEDULING_SLACK_MS * 3;
  assert.equal(modelAttemptTimeoutMs(600000), Math.floor((600000 - reserve) / 3));
  assert.ok(modelAttemptTimeoutMs(600000) < 600000);
  assert.equal(modelAttemptTimeoutMs(1500), MIN_MODEL_ATTEMPT_TIMEOUT_MS);
  assert.equal(modelAttemptTimeoutMs(null), null, 'a null run limit has no application-level attempt timer');
  assert.equal(providerRequestTimeoutMs(null), 2147483647);
});

test('a hanging model request is retried exactly twice with the contract frames and then reported honestly', async t => {
  const dir = temp(t), f = configured(dir);
  const events = [];
  let calls = 0;
  const result = await runPi({ ...f, cwd: dir, text: 'hang', maxSteps: null, timeoutMs: 4000, retryDelaysMs: [10, 10], fetch: (url, init) => { calls++; return hangingFetch(url, init); }, onEvent: event => events.push(event) });
  assert.equal(calls, 3, 'one request plus two retries, then stop');
  assert.equal(result.steps, 3, 'every provider request, including each retry, is charged to the step count');
  const frames = events.filter(event => event.type === 'retry');
  assert.equal(frames.length, 2);
  assert.deepEqual(frames.map(frame => [frame.attempt, frame.maxRetries, frame.delayMs, frame.reason]), [[1, 2, 10, 'requestTimeout'], [2, 2, 10, 'requestTimeout']]);
  assert.ok(frames.every(frame => frame.rollbackTextChars === 0 && frame.rollbackThinkingChars === 0));
  assert.ok(frames.every(frame => typeof frame.message === 'string' && !frame.message.includes('offline.invalid')));
  assert.equal(result.error.code, 'requestTimeout');
  assert.ok(result.error.message.includes('已自动重试2次'), 'the final failure states that all retries failed');
});

test('an eventually successful retry persists only the successful attempt text', async t => {
  const dir = temp(t), f = configured(dir);
  const events = [];
  let calls = 0;
  const result = await runPi({
    ...f, cwd: dir, text: 'recover', maxSteps: null, timeoutMs: 4000, retryDelaysMs: [10],
    fetch: (url, init) => { calls++; return calls === 1 ? textThenHang('STALE-')(url, init) : completion('fresh answer'); },
    onEvent: event => events.push(event),
  });
  assert.equal(calls, 2);
  assert.equal(result.error, null);
  assert.equal(result.text, 'fresh answer', 'failed attempt text must not be concatenated into the answer');
  const frame = events.find(event => event.type === 'retry');
  assert.equal(frame.attempt, 1);
  assert.equal(frame.rollbackTextChars, 'STALE-'.length);
  assert.ok(events.findIndex(event => event.type === 'retry') > events.findIndex(event => event.type === 'delta'), 'the frame follows the streamed text it rolls back');
  const persisted = result.entries.filter(entry => entry.type === 'message' && entry.message?.role === 'assistant').map(entry => entry.message.content.filter(block => block.type === 'text').map(block => block.text).join(''));
  assert.deepEqual(persisted, ['fresh answer'], 'only the successful attempt reaches the transcript');
});

test('a completed tool step is never replayed when the following model request times out', async t => {
  const dir = temp(t), f = configured(dir);
  let calls = 0, toolRuns = 0;
  const tool = { ...stepTool, execute: async () => { toolRuns++; return { content: [{ type: 'text', text: 'ok' }], details: {} }; } };
  const events = [];
  const result = await runPi({
    ...f, cwd: dir, text: 'tool then retry', tools: [tool], maxSteps: null, timeoutMs: 4000, retryDelaysMs: [10],
    fetch: (url, init) => { calls++; return calls === 1 ? completion('', 'step_probe') : calls === 2 ? hangingFetch(url, init) : completion('done after retry'); },
    onEvent: event => events.push(event),
  });
  assert.equal(calls, 3);
  assert.equal(toolRuns, 1, 'the completed tool step is not repeated by the retry');
  assert.equal(result.error, null);
  assert.equal(result.text, 'done after retry');
  assert.deepEqual(events.filter(event => event.type === 'retry').map(event => event.attempt), [1]);
});

test('non-timeout provider failures are never retried', async t => {
  const dir = temp(t), f = configured(dir);
  const events = [];
  let calls = 0;
  const result = await runPi({ ...f, cwd: dir, text: 'auth', maxSteps: null, timeoutMs: 4000, retryDelaysMs: [10], fetch: async () => { calls++; return new Response('unauthorized detail', { status: 401 }); }, onEvent: event => events.push(event) });
  assert.equal(calls, 1);
  assert.equal(events.filter(event => event.type === 'retry').length, 0);
  assert.equal(result.error.code, 'providerFailed');
});

test('cancellation during the backoff stops the run without a second attempt', async t => {
  const dir = temp(t), f = configured(dir);
  const controller = new AbortController();
  let calls = 0;
  const events = [];
  const started = Date.now();
  const result = await runPi({
    ...f, cwd: dir, text: 'cancel', maxSteps: null, timeoutMs: 8000, retryDelaysMs: [5000], signal: controller.signal,
    fetch: (url, init) => { calls++; return hangingFetch(url, init); },
    onEvent: event => { events.push(event); if (event.type === 'retry') controller.abort(); },
  });
  assert.equal(calls, 1, 'no retry attempt starts after cancellation');
  assert.equal(events.filter(event => event.type === 'retry').length, 1);
  assert.equal(result.error.code, 'cancelled');
  assert.ok(Date.now() - started < 4000, 'the backoff must be cancellable');
});

test('an exhausted total deadline prevents a retry and is reported without claiming retries', async t => {
  const dir = temp(t), f = configured(dir);
  const events = [];
  let calls = 0;
  const result = await runPi({ ...f, cwd: dir, text: 'blocked', maxSteps: null, timeoutMs: 1500, retryDelaysMs: [5000], fetch: (url, init) => { calls++; return hangingFetch(url, init); }, onEvent: event => events.push(event) });
  assert.equal(calls, 1);
  assert.equal(events.filter(event => event.type === 'retry').length, 0);
  assert.equal(result.error.code, 'requestTimeout');
  assert.ok(result.error.message.includes('剩余运行时限不足'));
});

test('a retry is a real provider request: maxSteps=1 stops instead of sending three paid requests', async t => {
  const dir = temp(t), f = configured(dir);
  const events = [];
  let calls = 0;
  const result = await runPi({ ...f, cwd: dir, text: 'step limit', maxSteps: 1, timeoutMs: 4000, retryDelaysMs: [10, 10], fetch: (url, init) => { calls++; return hangingFetch(url, init); }, onEvent: event => events.push(event) });
  assert.equal(calls, 1, 'only the first request of the step may be sent');
  assert.equal(events.filter(event => event.type === 'retry').length, 0, 'no retry frame is announced for a request that cannot be sent');
  assert.equal(result.error.code, 'stepLimit', 'the step limit is reported as a step limit, not as a timeout');
  assert.ok(result.error.message.includes('1'), 'the step limit message states the effective value');
});

test('a typed provider transport timeout is retried even with no total run timer', async t => {
  const dir = temp(t), f = configured(dir);
  const events = [];
  let calls = 0;
  // What undici/OpenAI-SDK surface for a connect/headers/body timeout: a structured TimeoutError name.
  const typedTimeout = () => Promise.reject(Object.assign(new Error('fetch failed'), { name: 'TimeoutError' }));
  const result = await runPi({
    ...f, cwd: dir, text: 'typed timeout', maxSteps: null, timeoutMs: null, retryDelaysMs: [10],
    fetch: (url, init) => { calls++; return calls === 1 ? typedTimeout() : completion('after typed timeout'); },
    onEvent: event => events.push(event),
  });
  assert.equal(calls, 2, 'a structured provider timeout is retried without any application total timer');
  assert.equal(result.error, null);
  assert.equal(result.text, 'after typed timeout');
  assert.deepEqual(events.filter(event => event.type === 'retry').map(event => event.attempt), [1]);
  assert.equal(attemptTimeoutFor(true, null), null, 'a null run limit imposes no attempt timer of its own');
});

test('a run without retries keeps its own per-request timeout instead of dividing it', async t => {
  const dir = temp(t), f = configured(dir);
  assert.equal(attemptTimeoutFor(false, 60000), 60000, 'probe and authoring keep the full per-request timeout');
  assert.ok(attemptTimeoutFor(true, 60000) < 60000, 'a retried run reserves room for its retries');
  assert.equal(attemptTimeoutFor(true, null), null);
  // The probe path never retries, so a hanging probe call reports a timeout after one request.
  let calls = 0;
  const probe = await runPi({ ...f, cwd: dir, text: 'probe', probe: true, maxSteps: 4, timeoutMs: 1200, fetch: (url, init) => { calls++; return hangingFetch(url, init); } });
  assert.equal(calls, 1, 'probe never retries');
  assert.equal(probe.error.code, 'requestTimeout');
  assert.ok(probe.error.message.includes('未自动重试') || probe.error.message.includes('不自动重试'),
    'the probe timeout says it was not retried');
  assert.ok(!probe.error.message.includes('已自动重试'), 'the probe timeout never claims a retry');
});

test('the total run deadline aborts an in-flight request after completed steps and never retries afterwards', async t => {
  const dir = temp(t), f = configured(dir);
  let calls = 0, toolRuns = 0;
  const tool = { ...stepTool, execute: async () => { toolRuns++; return { content: [{ type: 'text', text: 'ok' }], details: {} }; } };
  const events = [];
  const started = Date.now();
  const result = await runPi({
    ...f, cwd: dir, text: 'deadline after tool', tools: [tool], maxSteps: null, timeoutMs: 1200, retryDelaysMs: [10, 10],
    fetch: (url, init) => { calls++; return calls === 1 ? completion('', 'step_probe') : hangingFetch(url, init); },
    onEvent: event => events.push(event),
  });
  assert.equal(toolRuns, 1, 'the completed tool step is not repeated');
  assert.equal(calls, 3, 'the run deadline aborts the in-flight retry attempt and no further retry follows it');
  assert.equal(events.filter(event => event.type === 'retry').length, 1, 'only the retry that fitted inside the deadline was announced');
  assert.equal(result.error.code, 'requestTimeout');
  assert.ok(Date.now() - started < 4000, 'the deadline aborts promptly instead of waiting for an attempt to finish');
});

test('a provider stream that ends without a terminal event keeps an honest error outcome, not a TypeError', async t => {
  const silent = retryableModelStream({
    open: async function* () { /* ends without start/done/error */ },
    baseFetch: (input, init) => globalThis.fetch(input, init),
    delays: [10], runSignal: undefined, attemptTimeoutMs: 50, retry: false, deadlineAt: null,
    claimStep: () => {}, fallbackError: () => ({ role: 'assistant', content: [], stopReason: 'error', errorMessage: 'Provider stream ended without a result (details redacted).' }),
    onRetry: () => { throw new Error('must not retry a silent end'); }, onFinalTimeout: () => {},
  });
  const events = [];
  for await (const event of silent) events.push(event);
  const final = await silent.result();
  assert.equal(final.stopReason, 'error');
  assert.ok(final.errorMessage.includes('ended without a result'), 'the silent end keeps a real error message');
  assert.equal(events.length, 0);
  // A non-timeout thrown error keeps its own outcome instead of being turned into a timeout.
  const failing = retryableModelStream({
    open: async function* () { throw Object.assign(new Error('unauthorized'), { status: 401 }); },
    baseFetch: (input, init) => globalThis.fetch(input, init),
    delays: [10], runSignal: undefined, attemptTimeoutMs: 50, retry: true, deadlineAt: null,
    claimStep: () => {}, fallbackError: () => ({ role: 'assistant', content: [], stopReason: 'error', errorMessage: 'fallback' }),
    onRetry: () => { throw new Error('must not retry a 401'); }, onFinalTimeout: () => {},
  });
  await assert.rejects(async () => { for await (const _ of failing) { /* consume */ } }, error => error.status === 401);
});

test('sessions drop only the failed attempt suffix and keep the successful text and evidence', async t => {
  const dir = temp(t), f = configured(dir);
  const seen = [];
  const store = new SessionStore(dir, f.settings, async args => {
    args.onEvent({ type: 'delta', text: 'partial-' });
    args.onEvent({ type: 'thinking', text: 'think1' });
    args.onEvent({ type: 'retry', attempt: 1, maxRetries: 2, delayMs: 2000, reason: 'requestTimeout', message: '模型请求超时，2秒后重试同一模型请求（第1/2次）。', rollbackTextChars: 'partial-'.length, rollbackThinkingChars: 6 });
    args.onEvent({ type: 'delta', text: 'final' });
    return { entries: [], text: 'final', error: null };
  });
  const created = await store.create({ dataAccess: 'none' });
  const session = await store.send(store.prepare(created.id, 'hello'), event => seen.push(event));
  const assistant = session.messages[1];
  assert.equal(assistant.text, 'final');
  assert.equal(assistant.thinking, '');
  assert.deepEqual(assistant.basis.tools, [], 'a retry is not a completed tool');
  assert.deepEqual(assistant.basis.status, 'complete');
  assert.ok(seen.some(event => event.type === 'retry'));
  assert.equal(session.messages.length, 2, 'one user message and one assistant message');
});

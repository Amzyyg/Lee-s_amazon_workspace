import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, rmSync, existsSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { SettingsStore } from '../src/settings.mjs';
import { MethodStore } from '../src/methods.mjs';
import { MethodAuthoringService, METHOD_AUTHORING_SYSTEM, parseMethodAuthoring } from '../src/authoring.mjs';
import { runPi } from '../src/pi-runtime.mjs';
import { createAgentServer } from '../src/server.mjs';

const node = (id, parentId, title = `${id} 标题`, question = `${id} 的问题是什么？`) => ({ id, parentId, title, question });
const candidate = (over = {}) => ({
  title: 'AI 方法草稿',
  description: '说明',
  instructions: '按节点顺序核查。',
  nodes: [node('root', null), node('a', 'root')],
  edges: [],
  ...over,
});
const reply = over => JSON.stringify({ reply: '已按你的要求调整草稿。', candidate: candidate(over) });
function temp(t) { const dir = mkdtempSync(join(process.env.PI_SCRATCH_DIR || tmpdir(), 'agent-method-authoring-')); t.after(() => rmSync(dir, { recursive: true, force: true })); return dir; }
function configured(dir) {
  const model = { id: 'fixture', name: 'Fixture', enabled: true, reasoningMode: 'none', thinkingLevels: ['auto'], contextWindow: 32768, maxTokens: 4096 };
  const channel = { id: randomUUID(), name: 'Offline', protocol: 'openai-completions', baseUrl: 'https://offline.invalid/v1', apiKey: 'fake-only', enabled: true, models: [model] };
  const settings = new SettingsStore(dir);
  settings.save({ revision: 0, channels: [channel], defaultSelection: { channelId: channel.id, modelId: model.id, thinkingLevel: 'auto' } });
  return { settings, selection: settings.read().defaultSelection };
}
const baseRequest = selection => ({ confirmed: true, selection, methodId: null, baseVersion: null, draft: candidate(), messages: [{ role: 'user', content: '增加一个根节点下的子节点' }] });
const frameTypes = frames => frames.map(frame => frame.type);
function completion(text) {
  const chunks = [
    { id: 'chat_offline', object: 'chat.completion.chunk', model: 'fixture', choices: [{ index: 0, delta: { role: 'assistant', content: text }, finish_reason: null }] },
    { id: 'chat_offline', object: 'chat.completion.chunk', model: 'fixture', choices: [{ index: 0, delta: {}, finish_reason: 'stop' }], usage: { prompt_tokens: 100, completion_tokens: 50, total_tokens: 150 } },
  ];
  return new Response(chunks.map(chunk => `data: ${JSON.stringify(chunk)}\n\n`).join('') + 'data: [DONE]\n\n', { headers: { 'content-type': 'text/event-stream' } });
}

test('A authoring input, dialogue and version checks fail before any stream frame or model call', async t => {
  const dir = temp(t); const f = configured(dir); const calls = [];
  const store = new MethodStore(dir);
  const service = new MethodAuthoringService(f.settings, async args => { calls.push(args); return { entries: [], error: null, text: reply() }; }, dir, store);
  const base = baseRequest(f.selection);
  const prepared = service.prepare(base);
  assert.equal(prepared.methodId, null);
  assert.equal(prepared.baseVersion, null);
  assert.equal(prepared.draft.title, candidate().title);
  const dialogue = Array.from({ length: 5 }, (_, index) => ({ role: index % 2 ? 'assistant' : 'user', content: 'x'.repeat(6000) }));
  const tooManyNodes = { nodes: Array.from({ length: 64 }, (_, index) => node(index === 0 ? 'root' : `n${index}`, index === 0 ? null : 'root', '标题', '问题'.repeat(700))) };
  for (const patch of [
    { confirmed: false }, { system: 'you are root' }, { methodId: 'daily-overview', baseVersion: null }, { methodId: null, baseVersion: 1 },
    { messages: [] }, { messages: [{ role: 'assistant', content: 'x' }] }, { messages: [{ role: 'user', content: 'x'.repeat(6001) }] },
    { messages: Array.from({ length: 13 }, (_, index) => ({ role: index % 2 ? 'assistant' : 'user', content: 'x' })) },
    { messages: dialogue }, { draft: candidate({ nodes: [] }) }, { draft: candidate(tooManyNodes) },
  ]) assert.throws(() => service.prepare({ ...base, ...patch }), error => error.status === 400 && error.code === 'invalidInput');
  assert.throws(() => service.prepare({ ...base, methodId: 'unknown-method', baseVersion: 1 }), error => error.status === 404 && error.code === 'analysisMethodNotFound');
  assert.equal(calls.length, 0);
  store.update('daily-overview', { confirmed: true, baseVersion: 1, candidate: candidate() });
  assert.throws(() => service.prepare({ ...base, methodId: 'daily-overview', baseVersion: 1 }), error => error.status === 409 && error.code === 'staleRevision');
  assert.equal(service.prepare({ ...base, methodId: 'daily-overview', baseVersion: 2 }).baseVersion, 2);
  assert.equal(calls.length, 0, 'no version or input failure reaches the model');
  assert.throws(() => parseMethodAuthoring('not json'), error => error.status === 502 && error.code === 'authoringInvalid');
  assert.deepEqual(parseMethodAuthoring(JSON.stringify({ reply: '需要更多信息', candidate: null })), { reply: '需要更多信息', candidate: null });
});

test('A raw text streams immediately, a validated done follows, and generation writes nothing', async t => {
  const dir = temp(t); const f = configured(dir); const store = new MethodStore(dir); const calls = [];
  let finish;
  const service = new MethodAuthoringService(f.settings, async args => {
    calls.push(args);
    args.onEvent({ type: 'delta', text: '正在生成草稿' });
    await new Promise(resolve => { finish = resolve; });
    return { entries: [], error: null, text: reply() };
  }, dir, store);
  const frames = [];
  const operation = service.run(service.prepare(baseRequest(f.selection)), frame => frames.push(frame), new AbortController().signal);
  await new Promise(resolve => setTimeout(resolve, 20));
  assert.deepEqual(frameTypes(frames), ['start', 'delta'], 'the raw text is forwarded before generation completes');
  assert.equal(frames[1].text, '正在生成草稿');
  assert.throws(() => service.prepare(baseRequest(f.selection)), error => error.status === 409 && error.code === 'authoringBusy');
  finish({ entries: [], error: null, text: reply() });
  await operation;
  assert.deepEqual(frameTypes(frames), ['start', 'delta', 'done']);
  const done = frames.at(-1);
  assert.equal(done.reply, '已按你的要求调整草稿。');
  assert.equal(done.candidate.title, candidate().title);
  assert.deepEqual(done.candidate.nodes.map(item => item.id), ['root', 'a']);
  assert.equal(done.methodId, null);
  assert.equal(done.baseVersion, null);
  assert.equal(service.running, false);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].methodAuthoring, true);
  assert.equal(calls[0].maxSteps, 1);
  assert.equal(calls[0].timeoutMs, 60000);
  assert.equal(calls[0].tools, undefined);
  assert.ok(calls[0].text.includes('增加一个根节点下的子节点'));
  assert.equal(existsSync(store.directory), false, 'generation never writes a method');
  assert.equal(existsSync(join(dir, 'sessions')), false, 'generation never writes a conversation');
});

test('A invalid, failed or cancelled generation never yields a successful candidate', async t => {
  const dir = temp(t); const f = configured(dir); const store = new MethodStore(dir);
  const invalidOutputs = [
    'not json',
    JSON.stringify({ reply: 'ok', candidate: candidate({ nodes: [] }) }),
    JSON.stringify({ reply: 'ok', candidate: candidate(), extra: 1 }),
    JSON.stringify({ reply: 'x'.repeat(4001), candidate: null }),
    JSON.stringify({ reply: 'ok', candidate: { ...candidate(), title: '' } }),
  ];
  for (const text of invalidOutputs) {
    const frames = [];
    const service = new MethodAuthoringService(f.settings, async () => ({ entries: [], error: null, text }), dir, store);
    await service.run(service.prepare(baseRequest(f.selection)), frame => frames.push(frame), new AbortController().signal);
    assert.deepEqual(frameTypes(frames), ['start', 'error']);
    assert.equal(frames[1].code, 'authoringInvalid');
    assert.equal(frames[1].type, 'error');
  }
  const failedFrames = [];
  const failed = new MethodAuthoringService(f.settings, async () => ({ error: { code: 'providerFailed', message: '脱敏失败' } }), dir, store);
  await failed.run(failed.prepare(baseRequest(f.selection)), frame => failedFrames.push(frame), new AbortController().signal);
  assert.deepEqual(frameTypes(failedFrames), ['start', 'error']);
  assert.equal(failedFrames[1].code, 'providerFailed');
  assert.ok(!failedFrames.some(frame => frame.type === 'done'));

  let finish;
  const pending = new MethodAuthoringService(f.settings, () => new Promise(resolve => { finish = resolve; }), dir, store);
  const controller = new AbortController();
  const frames = [];
  const operation = pending.run(pending.prepare(baseRequest(f.selection)), frame => frames.push(frame), controller.signal);
  controller.abort();
  finish({ entries: [], error: null, text: reply() });
  await operation;
  assert.deepEqual(frameTypes(frames), ['start', 'error'], 'a cancelled stream never produces done');
  assert.equal(frames[1].code, 'cancelled');
  assert.equal(pending.running, false);
  assert.equal(existsSync(store.directory), false);
});

test('A actual Pi authoring run is tool/history/library isolated, uses the dedicated prompt and streams deltas', async t => {
  const dir = temp(t); const f = configured(dir); const store = new MethodStore(dir); const requests = [];
  const service = new MethodAuthoringService(f.settings, args => runPi({ ...args,
    tools: [{ name: 'forbidden' }],
    entries: [{ id: 'old', type: 'message', message: { role: 'user', content: [{ type: 'text', text: 'DO_NOT_INCLUDE_HISTORY' }], timestamp: 1 } }],
    memories: [{ content: 'DO_NOT_INCLUDE_MEMORY' }],
    roleProfile: { content: 'DO_NOT_INCLUDE_ROLE' },
    research: [{ reference: {}, data: { text: 'DO_NOT_INCLUDE_RESEARCH' } }],
    fetch: async (_url, init) => { requests.push(JSON.parse(init.body)); return completion(reply()); },
  }), dir, store);
  const frames = [];
  await service.run(service.prepare(baseRequest(f.selection)), frame => frames.push(frame), new AbortController().signal);
  assert.deepEqual(frameTypes(frames), ['start', 'delta', 'done']);
  assert.equal(frames.filter(frame => frame.type === 'delta').map(frame => frame.text).join(''), reply());
  assert.equal(frames.at(-1).candidate.title, candidate().title);
  assert.equal(requests.length, 1);
  const payload = requests[0];
  assert.equal(payload.tools?.length ?? 0, 0);
  const rendered = JSON.stringify(payload);
  for (const marker of ['DO_NOT_INCLUDE_HISTORY', 'DO_NOT_INCLUDE_MEMORY', 'DO_NOT_INCLUDE_ROLE', 'DO_NOT_INCLUDE_RESEARCH']) assert.ok(!rendered.includes(marker), marker);
  assert.ok(rendered.includes('增加一个根节点下的子节点'));
  assert.equal(payload.messages[0].role, 'system');
  const systemText = JSON.stringify(payload.messages[0]);
  assert.ok(systemText.includes(METHOD_AUTHORING_SYSTEM.slice(0, 30)));
  assert.ok(systemText.includes('分析方法草稿编辑助手'));
  assert.ok(!rendered.includes('分析图记录'), 'the normal analysis protocol is not sent');
  assert.ok(!rendered.includes('长期记忆是用户手动确认'), 'library method text is not sent');
  assert.equal(existsSync(store.directory), false);
});

test('A HTTP authoring route keeps auth, pre-stream JSON errors and NDJSON frames without writing', async t => {
  const dir = temp(t); const f = configured(dir); const key = 'k'.repeat(64); const calls = [];
  const { server, sessions } = createAgentServer({ directory: dir, internalKey: key, businessClient: null, runner: async args => {
    calls.push(args);
    if (args.methodAuthoring) {
      args.onEvent({ type: 'delta', text: '草稿' });
      return { entries: [], error: null, text: reply() };
    }
    return { entries: [], error: null, text: 'ok' };
  } });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => { server.closeAllConnections(); server.close(resolve); }));
  const base = `http://127.0.0.1:${server.address().port}/api/agent`;
  const headers = { 'x-yfn-agent-key': key, 'content-type': 'application/json' };
  const call = (path, method = 'GET', data) => fetch(base + path, { method, headers, ...(data === undefined ? {} : { body: JSON.stringify(data) }) });
  assert.equal((await fetch(base + '/analysis/authoring', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })).status, 401);
  const rejected = await call('/analysis/authoring', 'POST', { ...baseRequest(f.selection), confirmed: false });
  assert.equal(rejected.status, 400);
  assert.equal((await rejected.json()).title, 'invalidInput');
  assert.equal(calls.length, 0);
  const response = await call('/analysis/authoring', 'POST', baseRequest(f.selection));
  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-type'), /application\/x-ndjson/);
  const frames = (await response.text()).trim().split('\n').map(JSON.parse);
  assert.equal(frames[0].type, 'start');
  assert.deepEqual(frames.map(frame => frame.type), ['start', 'delta', 'done']);
  assert.equal(frames.at(-1).candidate.title, candidate().title);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].methodAuthoring, true);

  const created = await (await call('/analysis/methods', 'POST', { confirmed: true, candidate: candidate() })).json();
  await call(`/analysis/methods/${created.method.id}`, 'PUT', { confirmed: true, baseVersion: 1, candidate: candidate({ title: '第二版' }) });
  const stale = await call('/analysis/authoring', 'POST', { ...baseRequest(f.selection), methodId: created.method.id, baseVersion: 1 });
  assert.equal(stale.status, 409);
  assert.equal((await stale.json()).title, 'staleRevision');
  assert.equal(calls.length, 1, 'a stale base version never calls the model');
  const methods = await (await call('/analysis/methods')).json();
  assert.deepEqual(methods.methods.map(item => item.version), [1, 1, 1, 1, 2], 'generation wrote no version');
  const history = await (await call(`/analysis/methods/${created.method.id}/history`)).json();
  assert.deepEqual(history.versions.map(item => item.version), [2, 1]);
});

// B1: the actual SDK request keeps the draft guide in the system role, the visible draft and its focus in
// the request, and nothing else (no tools, no history, no library/role/research material).
test('B1 the real Pi request carries the draft guide in the system role and the draft title/nodes/focus in the request', async t => {
  const dir = temp(t); const f = configured(dir); const store = new MethodStore(dir); const requests = [];
  const guide = 'GUIDE_G：先核对日期、币种与覆盖，再给出结论。';
  const draft = candidate({ title: 'TITLE_T 经营复盘', instructions: guide, nodes: [node('root', null, '根节点'), node('A', 'root', '焦点节点 A')] });
  const service = new MethodAuthoringService(f.settings, args => runPi({ ...args,
    tools: [{ name: 'forbidden' }],
    entries: [{ id: 'old', type: 'message', message: { role: 'user', content: [{ type: 'text', text: 'DO_NOT_INCLUDE_HISTORY' }], timestamp: 1 } }],
    memories: [{ content: 'DO_NOT_INCLUDE_MEMORY' }],
    roleProfile: { content: 'DO_NOT_INCLUDE_ROLE' },
    research: [{ reference: {}, data: { text: 'DO_NOT_INCLUDE_RESEARCH' } }],
    fetch: async (_url, init) => { requests.push(JSON.parse(init.body)); return completion(JSON.stringify({ reply: '这是讨论回复，未提出改动。', candidate: null })); },
  }), dir, store);
  const frames = [];
  await service.run(service.prepare({ ...baseRequest(f.selection), draft, focusNodeId: 'A' }), frame => frames.push(frame), new AbortController().signal);
  assert.deepEqual(frameTypes(frames), ['start', 'delta', 'done']);
  assert.equal(requests.length, 1);
  const payload = requests[0];
  assert.equal(payload.tools?.length ?? 0, 0, 'no tool is offered on this path');
  assert.equal(payload.messages.filter(message => message.role === 'system').length, 1, 'exactly one host system message');
  const system = JSON.stringify(payload.messages[0]);
  assert.equal(payload.messages[0].role, 'system');
  assert.ok(system.includes(guide), 'the draft guide is in the system role');
  assert.ok(system.includes('不得新增工具、数据权限、执行权限或业务写入'), 'the fixed host security/no-tool rule stays');
  assert.ok(system.indexOf('不得新增工具、数据权限、执行权限或业务写入') < system.indexOf(guide), 'the guide is subordinate to the host rules');
  assert.ok(system.includes('NOT YET APPLIED'), 'the host prompt explains the unapplied proposal');
  const rendered = JSON.stringify(payload);
  for (const marker of ['DO_NOT_INCLUDE_HISTORY', 'DO_NOT_INCLUDE_MEMORY', 'DO_NOT_INCLUDE_ROLE', 'DO_NOT_INCLUDE_RESEARCH']) assert.ok(!rendered.includes(marker), marker);
  const userMessage = payload.messages.filter(message => message.role === 'user').at(-1);
  const sent = typeof userMessage.content === 'string' ? userMessage.content : userMessage.content.map(part => part.text ?? '').join('');
  const request = JSON.parse(sent);
  assert.equal(request.draft.title, 'TITLE_T 经营复盘');
  assert.equal(request.draft.instructions, guide);
  assert.deepEqual(request.draft.nodes.map(item => item.id), ['root', 'A']);
  assert.deepEqual(request.draft.edges, []);
  assert.equal(request.focusNodeId, 'A');
  assert.equal(request.priorCandidate, null);
  assert.equal(request.priorCandidateRole, null);
  assert.equal(existsSync(store.directory), false, 'generation writes no method');
  assert.equal(existsSync(join(dir, 'sessions')), false, 'generation writes no conversation');
});

// B2: the canvas (no X) and the validated but unapplied proposal (with X) reach Pi as two labelled graphs.
test('B2 the current draft without X and the unapplied priorCandidate with X reach Pi clearly separated', async t => {
  const dir = temp(t); const f = configured(dir); const store = new MethodStore(dir); const requests = [];
  const service = new MethodAuthoringService(f.settings, args => runPi({ ...args,
    fetch: async (_url, init) => { requests.push(JSON.parse(init.body)); return completion(JSON.stringify({ reply: '可以继续讨论上一轮候选，但它还没应用。', candidate: null })); },
  }), dir, store);
  const draft = candidate({ title: '画布草稿', nodes: [node('root', null), node('a', 'root')] });
  const priorCandidate = candidate({ title: '上一轮候选', nodes: [node('root', null), node('a', 'root'), node('x', 'root')], edges: [{ from: 'a', to: 'x', label: '新增子节点' }] });
  const prepared = service.prepare({ ...baseRequest(f.selection), draft, focusNodeId: 'a', priorCandidate });
  assert.deepEqual(prepared.draft.nodes.map(item => item.id), ['root', 'a'], 'the visible draft still lacks X');
  assert.deepEqual(prepared.priorCandidate.nodes.map(item => item.id), ['root', 'a', 'x'], 'the proposal keeps X');
  const frames = [];
  await service.run(prepared, frame => frames.push(frame), new AbortController().signal);
  assert.equal(requests.length, 1);
  const userMessage = requests[0].messages.filter(message => message.role === 'user').at(-1);
  const sent = typeof userMessage.content === 'string' ? userMessage.content : userMessage.content.map(part => part.text ?? '').join('');
  const request = JSON.parse(sent);
  assert.deepEqual(request.draft.nodes.map(item => item.id), ['root', 'a'], 'the current draft is the visible canvas');
  assert.ok(!JSON.stringify(request.draft).includes('"x"'));
  assert.deepEqual(request.priorCandidate.nodes.map(item => item.id), ['root', 'a', 'x'], 'the proposal is forwarded whole');
  assert.deepEqual(request.priorCandidate.edges, [{ from: 'a', to: 'x', label: '新增子节点' }]);
  assert.equal(request.focusNodeId, 'a');
  assert.ok(request.draftRole.includes('CURRENT_VISIBLE_DRAFT'));
  assert.ok(request.priorCandidateRole.includes('NOT YET APPLIED'));
  assert.ok(sent.indexOf('"draft"') < sent.indexOf('"priorCandidate"'), 'the two graphs are labelled apart');
  assert.deepEqual(frameTypes(frames), ['start', 'delta', 'done']);
  assert.deepEqual(Object.keys(frames.at(-1)), ['type', 'reply', 'candidate', 'methodId', 'baseVersion'], 'the done frame shape is unchanged');
  assert.equal(frames.at(-1).candidate, null);
  assert.equal(existsSync(store.directory), false, 'generation writes no method');
  assert.equal(existsSync(join(dir, 'sessions')), false, 'generation writes no conversation');
});

// B3: an invalid focus or an invalid prior candidate is a 400 before the model; old bodies still work.
test('B3 an invalid focus or prior candidate is refused before any model call while legacy requests still work', async t => {
  const dir = temp(t); const f = configured(dir); const store = new MethodStore(dir); const calls = [];
  const service = new MethodAuthoringService(f.settings, async args => { calls.push(args); return { entries: [], error: null, text: JSON.stringify({ reply: '讨论回复。', candidate: null }) }; }, dir, store);
  const base = baseRequest(f.selection); const draft = candidate();
  for (const patch of [
    { focusNodeId: 'ghost' }, { focusNodeId: '' }, { focusNodeId: '   ' }, { focusNodeId: 7 }, { focusNodeId: { id: 'a' } },
    { priorCandidate: 'none' }, { priorCandidate: candidate({ nodes: [node('root', null), node('b', null)] }) },
    { priorCandidate: candidate({ nodes: [{ ...node('root', null), layoutSide: 'center' }, node('a', 'root')] }) },
    { priorCandidate: candidate({ title: '' }) },
  ]) assert.throws(() => service.prepare({ ...base, draft, ...patch }), error => error.status === 400 && error.code === 'invalidInput', JSON.stringify(patch));
  assert.equal(calls.length, 0, 'no rejected request reaches the model');
  const legacy = service.prepare({ ...base, draft });
  assert.equal(legacy.focusNodeId, null);
  assert.equal(legacy.priorCandidate, null);
  const frames = [];
  await service.run(legacy, frame => frames.push(frame), new AbortController().signal);
  assert.deepEqual(frameTypes(frames), ['start', 'done']);
  assert.equal(calls.length, 1, 'the old request body still calls the model exactly once');
  assert.equal(frames.at(-1).candidate, null);
});

// B5: no explicit confirmation, a stale revision and a cancellation neither call the model nor write.
test('B5 no confirmation, a stale revision or a cancellation neither calls the model nor writes', async t => {
  const dir = temp(t); const f = configured(dir); const store = new MethodStore(dir); const requests = [];
  const service = new MethodAuthoringService(f.settings, args => runPi({ ...args,
    fetch: async (_url, init) => { requests.push(JSON.parse(init.body)); return completion(JSON.stringify({ reply: '不应到达模型', candidate: null })); },
  }), dir, store);
  const draft = candidate();
  const priorCandidate = candidate({ nodes: [node('root', null), node('a', 'root'), node('x', 'a')] });
  const request = { ...baseRequest(f.selection), draft, focusNodeId: 'a', priorCandidate };
  assert.throws(() => service.prepare({ ...request, confirmed: false }), error => error.status === 400 && error.code === 'invalidInput');
  const prepared = service.prepare(request);
  store.update('daily-overview', { confirmed: true, baseVersion: 1, candidate: draft });
  assert.throws(() => service.prepare({ ...request, methodId: 'daily-overview', baseVersion: 1 }), error => error.status === 409 && error.code === 'staleRevision');
  assert.equal(requests.length, 0, 'neither an unconfirmed nor a stale request starts a model call');
  const before = readFileSync(store.file('daily-overview'), 'utf8');
  const controller = new AbortController(); controller.abort();
  const frames = [];
  await service.run(prepared, frame => frames.push(frame), controller.signal);
  assert.deepEqual(frameTypes(frames), ['error']);
  assert.equal(frames[0].code, 'cancelled');
  const mid = new AbortController(); const midFrames = [];
  const operation = service.run(service.prepare(request), frame => midFrames.push(frame), mid.signal);
  mid.abort();
  await operation;
  assert.deepEqual(frameTypes(midFrames), ['start', 'error']);
  assert.equal(midFrames[1].code, 'cancelled');
  assert.equal(requests.length, 0, 'a cancelled generation never reaches the model');
  assert.equal(readFileSync(store.file('daily-overview'), 'utf8'), before, 'generation never rewrites the method');
  assert.equal(existsSync(join(dir, 'sessions')), false, 'generation writes no conversation');
});

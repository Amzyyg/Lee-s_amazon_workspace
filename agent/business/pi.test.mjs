import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { listModels, probe, runTurn } from './pi.mjs';

const channel = {
  id: 'relay', api: 'openai-completions', baseUrl: 'https://relay.invalid/v1',
  apiKey: 'offline-only', models: [{ id: 'demo', reasoning: true }],
};
const selection = { channels: [channel], channel: 'relay', model: 'demo' };
const tools = [{
  name: 'stock', description: 'Read stock',
  inputSchema: { type: 'object', properties: { sku: { type: 'string' } } },
}];
let turn, requests, replies, events;
beforeEach(t => {
  requests = [];
  replies = [];
  events = [];
  turn = {
    ...selection, tools, signal: new AbortController().signal,
    messages: [
      { role: 'user', content: 'hello' }, { role: 'assistant', content: 'hi' },
      { role: 'user', content: 'count' },
    ],
    onDelta: text => events.push(text), onTool: event => events.push(event),
    callTool: t.mock.fn(async () => ({ count: 7 })),
  };
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    requests.push({ url: String(url), headers: init.headers, body: JSON.parse(init.body) });
    const reply = replies.shift();
    assert.ok(reply, 'Unexpected request');
    return reply;
  });
});

function sse(events) {
  const body = events.map(event =>
    (event.type ? `event: ${event.type}\n` : '') + `data: ${JSON.stringify(event)}\n\n`
  ).join('');
  return new Response(body, { headers: { 'content-type': 'text/event-stream' } });
}

function chat(...deltas) {
  return sse(deltas.map((delta, i) => ({
    id: 'message', model: 'demo', choices: [{
      index: 0, delta,
      finish_reason: i < deltas.length - 1 ? null : delta.tool_calls ? 'tool_calls' : 'stop',
    }],
  })));
}

function toolCall(name, args) {
  return chat({ tool_calls: [{
    index: 0, id: 'call_one', type: 'function', function: { name, arguments: JSON.stringify(args) },
  }] });
}

test('only configured ready models can stream, with no credential or URL in listings', async () => {
  const channels = [channel, { ...channel, id: 'empty', apiKey: ' ' },
    { ...channel, id: 'unknown', api: 'other' }, { ...channel, id: 'bad', baseUrl: 'file:///bad' }];
  assert.deepEqual(listModels(channels), channels.map(({ id }) =>
    ({ channel: id, model: 'demo', ready: id === 'relay' })));
  for (const id of ['empty', 'unknown', 'bad', 'missing']) {
    await assert.rejects(runTurn({ ...turn, channels, channel: id }), /Turn failed/);
  }
  await assert.rejects(runTurn({ ...turn, model: 'missing' }), /Turn failed/);
  assert.equal(requests.length, 0);
});

test('Pi streams text, runs the declared tool and returns the result to the same relay', async () => {
  replies.push(toolCall('stock', { sku: 'A' }), chat({ content: '答' }, { content: '7' }));
  assert.deepEqual(await runTurn(turn), { text: '答7' });
  assert.deepEqual(events, [{ name: 'stock', status: 'start' }, { name: 'stock', status: 'done' }, '答', '7']);
  assert.deepEqual(turn.callTool.mock.calls[0].arguments, ['stock', { sku: 'A' }]);
  assert.equal(requests.length, 2);
  for (const { url, headers, body } of requests) {
    assert.equal(url, 'https://relay.invalid/v1/chat/completions');
    assert.equal(headers.get('authorization'), 'Bearer ' + channel.apiKey);
    assert.equal(body.model, 'demo');
    assert.equal(body.max_completion_tokens ?? body.max_tokens, 4096);
    assert.equal(body.messages[2].content, 'hi');
    assert.deepEqual(body.tools.map(t => t.function.name), ['stock']);
  }
  const result = requests[1].body.messages.at(-1);
  assert.equal(result.tool_call_id, 'call_one');
  assert.deepEqual(JSON.parse(result.content), { count: 7 });
});

test('per-turn limits and incomplete fake streams retain safe failure codes', async () => {
  const partial = { id: 'message', model: 'demo', choices: [{ index: 0, delta: { content: '{' }, finish_reason: 'length' }] };
  replies.push(sse([partial]), sse([{ ...partial, choices: [{ ...partial.choices[0], finish_reason: null }] }]));
  await assert.rejects(runTurn({ ...turn, maxTokens: 16000 }), { code: 'outputLimit', message: 'Turn failed' });
  assert.equal(requests[0].body.max_completion_tokens ?? requests[0].body.max_tokens, 16000);
  await assert.rejects(runTurn(turn), { code: 'incomplete', message: 'Turn failed' });
  assert.equal(requests[1].body.max_completion_tokens ?? requests[1].body.max_tokens, 4096);
});

test('unknown tools and repeated calls fail closed', async () => {
  replies.push(toolCall('shell', {}));
  await assert.rejects(runTurn(turn), /Turn failed/);
  assert.equal(turn.callTool.mock.callCount(), 0);
  for (let i = 0; i < 9; i++) replies.push(toolCall('stock', {}));
  await assert.rejects(runTurn(turn), /Turn failed/);
  assert.equal(turn.callTool.mock.callCount(), 8);
  assert.equal(requests.length, 10);
});

test('stop before and during a stream suppresses subsequent output', async () => {
  const controller = new AbortController();
  turn.signal = controller.signal;
  turn.onDelta = text => {
    events.push(text);
    controller.abort(channel.apiKey);
  };
  replies.push(chat({ content: 'one' }, { content: 'two' }));
  await assert.rejects(runTurn(turn), { name: 'AbortError', message: 'Turn aborted' });
  await assert.rejects(runTurn(turn), { name: 'AbortError' });
  assert.deepEqual(events, ['one']);
  assert.equal(requests.length, 1);
});

test('provider and tool errors never return raw details', async () => {
  replies.push(new Response(channel.apiKey, { status: 400 }), new Response(channel.baseUrl, { status: 504 }), toolCall('stock', {}));
  await assert.rejects(runTurn(turn), { code: 'streamFailed', message: 'Turn failed' });
  await assert.rejects(runTurn(turn), { code: 'timeout', message: 'Turn failed' });
  turn.callTool = async () => { throw new Error(channel.apiKey); };
  await assert.rejects(runTurn(turn), { message: 'Turn failed' });
  assert.deepEqual(events, [{ name: 'stock', status: 'start' }]);
  assert.equal(requests.length, 3);
});

test('probes require the requested signal and return only status and timing', async () => {
  for (const [kind, response] of [
    ['stream', chat({ content: 'OK' })],
    ['thinking', chat({ reasoning_content: 'private' }, { content: 'OK' })],
    ['tool', toolCall('echo', { value: 'ping' })],
  ]) {
    replies.push(response, kind === 'stream' ? chat({ reasoning_content: 'private' }) : chat({ content: 'OK' }));
    for (const ok of [true, false]) {
      const result = await probe({ ...selection, kind, signal: turn.signal });
      assert.deepEqual(result, { ok, kind, latencyMs: result.latencyMs });
      assert.ok(result.latencyMs >= 0);
      const { body } = requests.at(-1);
      assert.equal(body.messages.length, 1);
      assert.deepEqual(body.tools?.map(t => t.function.name) ?? [], kind === 'tool' ? ['echo'] : []);
    }
  }
  replies.push(new Response(channel.apiKey, { status: 400 }));
  assert.equal((await probe({ ...selection, kind: 'stream', signal: turn.signal })).ok, false);
  assert.equal(requests.length, 7);
});

test('Pi parses OpenAI Responses streams', async () => {
  const item = { type: 'message', id: 'msg_1', role: 'assistant', content: [] };
  replies.push(sse([
    { type: 'response.output_item.added', output_index: 0, item },
    { type: 'response.output_text.delta', output_index: 0, delta: 'OK' },
    { type: 'response.output_item.done', output_index: 0,
      item: { ...item, content: [{ type: 'output_text', text: 'OK' }] } },
    { type: 'response.completed', response: { id: 'resp_1', status: 'completed' } },
  ]));
  turn.channels = [{ ...channel, api: 'openai-responses' }];
  assert.deepEqual(await runTurn(turn), { text: 'OK' });
  assert.equal(requests[0].url, 'https://relay.invalid/v1/responses');
});

test('Pi parses Anthropic Messages streams with operator auth', async () => {
  replies.push(sse([
    { type: 'message_start', message: {
      id: 'msg_1', model: 'demo', role: 'assistant', content: [], usage: { input_tokens: 3, output_tokens: 0 },
    } },
    { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
    { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'OK' } },
    { type: 'content_block_stop', index: 0 },
    { type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 1 } },
    { type: 'message_stop' },
  ]));
  turn.channels = [{ ...channel, api: 'anthropic-messages', baseUrl: 'https://relay.invalid' }];
  assert.deepEqual(await runTurn(turn), { text: 'OK' });
  assert.equal(requests[0].headers.get('x-api-key'), channel.apiKey);
  assert.match(requests[0].url, /^https:\/\/relay\.invalid\/v1\/messages/);
});

test('thinking payloads preserve low and add headroom for higher levels', async () => {
  const maxTokens = 4096;
  for (const [api, cap, readThinking, budgeted] of [
    [channel.api, 'max_completion_tokens', body => body.reasoning_effort, false],
    ['openai-responses', 'max_output_tokens', body => body.reasoning?.effort, false],
    ['anthropic-messages', 'max_tokens', body => body.thinking?.budget_tokens, true],
  ]) {
    const channels = [{ ...channel, api }];
    for (const [thinking, addition] of [[undefined, 0], ['low', 0], ['medium', 8192], ['high', 16384], [null, 0]]) {
      replies.push(new Response('offline fixture', { status: 400 }));
      await assert.rejects(runTurn({ ...turn, channels, maxTokens, thinking }), { code: 'streamFailed' });
      const { body } = requests.at(-1);
      assert.equal(body[cap], maxTokens + addition);
      const expected = thinking === null ? undefined : budgeted ? addition || 2048 : thinking ?? 'low';
      assert.equal(readThinking(body), expected);
    }
    assert.deepEqual(requests.at(-5).body, requests.at(-4).body);
  }
});

test('xhigh is sent as native effort with model output and context limits', async () => {
  for (const [api, cap, readEffort] of [
    [channel.api, 'max_completion_tokens', body => body.reasoning_effort],
    ['openai-responses', 'max_output_tokens', body => body.reasoning?.effort],
    ['anthropic-messages', 'max_tokens', body => body.output_config?.effort],
  ]) {
    for (const [contextWindow, maxTokens, expected] of [
      [null, null, 36864], [null, 3000, 3000], [8192, 10000, null],
    ]) {
      const channels = [{ ...channel, api, models: [
        { ...channel.models[0], contextWindow, maxTokens, thinking: ['xhigh'] },
      ] }];
      replies.push(new Response('offline fixture', { status: 400 }));
      await assert.rejects(runTurn({ ...turn, channels, thinking: 'xhigh' }), { code: 'streamFailed' });
      const { body } = requests.at(-1);
      assert.equal(readEffort(body), 'xhigh');
      if (expected !== null) assert.equal(body[cap], expected);
      else assert.ok(body[cap] > 0 && body[cap] < contextWindow - 4096);
      if (cap === 'max_tokens') assert.equal(body.thinking.type, 'adaptive');
    }

    const channels = [{ ...channel, api }];
    replies.push(new Response('unsupported effort', { status: 400 }));
    const result = await probe({ ...selection, channels, signal: turn.signal, kind: 'thinking', thinking: 'xhigh' });
    assert.equal(result.ok, false);
    assert.equal(readEffort(requests.at(-1).body), 'xhigh');
  }
});

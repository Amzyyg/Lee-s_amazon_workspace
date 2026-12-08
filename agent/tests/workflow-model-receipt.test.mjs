import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { workflowModelReceipt, runWorkflowModel } from '../src/workflow-model.mjs';
import { runPi } from '../src/pi-runtime.mjs';
import { RunBudget } from '../src/run-budget.mjs';

const selected = protocol => {
  const channel = { id: randomUUID(), protocol, baseUrl: 'https://offline.invalid/v1', apiKey: 'offline-only-never-send' };
  const model = { id: 'offline-file-workflow', name: 'Offline fixture', contextWindow: 1000000, maxTokens: 38400, reasoningMode: 'effort', thinkingLevels: ['auto'] };
  return { channel, model, selection: { channelId: channel.id, modelId: model.id, thinkingLevel: 'auto' } };
};
const entry = message => ({ type: 'message', id: randomUUID(), message: { role: 'assistant', ...message } });

test('workflow receipts retain enumerated stop and token counters without any content or credentials', () => {
  const marker = 'PRIVATE_CONTENT_MUST_NOT_LEAK';
  const result = { steps: 1, entries: [entry({ stopReason: 'length', rawStopReason: 'incomplete.max_output_tokens', usage: { input: 70000, output: 38400, reasoning: 38400, cacheRead: 2, cacheWrite: 0, totalTokens: 108402, cost: { total: 999 }, private: marker }, content: [{ type: 'thinking', thinking: marker }, { type: 'text', text: marker }, { type: 'toolCall', name: marker, arguments: { hidden: marker } }], errorMessage: marker })] };
  const receipt = workflowModelReceipt(result, selected('openai-responses'));
  assert.equal(receipt.responses[0].usage.reasoning, 38400);
  assert.equal(receipt.responses[0].rawStopReason, 'incomplete.max_output_tokens');
  assert.equal(receipt.responses[0].thinkingChars, marker.length);
  assert.equal(receipt.responses[0].toolCalls, 1);
  assert.equal(receipt.responses[0].toolArgumentBytes, Buffer.byteLength(JSON.stringify({ hidden: marker })));
  assert.equal(JSON.stringify(receipt).includes(marker), false);
  assert.equal(JSON.stringify(receipt).includes('offline-only-never-send'), false);
  assert.equal(Object.hasOwn(receipt.responses[0].usage, 'cost'), false);
});

test('workflow receipts bound history, distinguish missing usage and redact unknown reasons', () => {
  const circular = {}; circular.self = circular;
  const receipt = workflowModelReceipt({ steps: NaN, entries: Array.from({ length: 40 }, () => entry({ stopReason: 'arbitrary-provider-secret', rawStopReason: 'private-raw-reason', usage: { output: -1, reasoning: Infinity }, content: [{ type: 'toolCall', arguments: circular }] })) }, selected('openai-responses'));
  assert.equal(receipt.assistantResponses, 40); assert.equal(receipt.omittedResponses, 8); assert.equal(receipt.responses.length, 32);
  assert.deepEqual(receipt.responses.map(r => r.responseIndex), [...Array.from({length:8},(_,i)=>i+1),...Array.from({length:24},(_,i)=>i+17)]);
  assert.equal(receipt.modelSteps, null);
  assert.equal(receipt.responses[0].usage.output, null); assert.equal(receipt.responses[0].usage.input, null);
  assert.equal(receipt.responses[0].toolArgumentBytes, null);
  assert.equal(receipt.responses[0].stopReason, 'other'); assert.equal(receipt.responses[0].rawStopReason, 'other');
  assert.equal(JSON.stringify(receipt).includes('private-raw-reason'), false);
  assert.equal(workflowModelReceipt({ entries: null }, selected('openai-responses')).assistantResponses, 0);
});

test('actual Responses SDK sends configured output limit and a safe file-workflow surface; length stops without retry or finish', async t => {
  const cwd = mkdtempSync(join(process.env.PI_SCRATCH_DIR || tmpdir(), 'workflow-receipt-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  let requests = 0, wire, receipt, runs = 0;
  const f = selected('openai-responses'); f.model.maxTokens = 38400;
  const fetch = async (_url, init) => {
    requests++; wire = JSON.parse(init.body);
    const response = { id: 'offline-response', object: 'response', status: 'incomplete', model: f.model.id, output: [], incomplete_details: { reason: 'max_output_tokens' }, usage: { input_tokens: 70000, output_tokens: 38400, total_tokens: 108400, output_tokens_details: { reasoning_tokens: 38400 } } };
    const events = [{ type: 'response.created', response: { ...response, status: 'in_progress', incomplete_details: null, usage: undefined } }, { type: 'response.incomplete', response }];
    return new Response(events.map(e => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join(''), { status: 200, headers: { 'content-type': 'text/event-stream' } });
  };
  const budget = new RunBudget({ timeoutSeconds: 10, maxModelSteps: 4, maxBusinessReads: 0 }, new AbortController().signal);
  const files = [{ artifactId: randomUUID(), name: 'prepared.json', path: 'prepared.json', totalChars: 20, required: true, content: '{"records":[]}' }];
  const runner = options => {
    assert.deepEqual(options.tools.map(x => x.name), ['workflow_read','workflow_write','workflow_edit','workflow_run']);
    assert.match(options.text, /本次固定文件：\[/);
    return runPi({ ...options, fetch });
  };
  await assert.rejects(runWorkflowModel({ step: 'report', files, selected: f, runner, cwd, sessionId: randomUUID(), budget, instruction: '', onProgress() {}, onEvent() {}, onReceipt: value => { receipt = value; }, runScript: async () => { runs++; return { valid: true, files: [] }; } }), e => e.code === 'outputLimit' && !e.message.includes('以下为部分结果'));
  assert.equal(requests, 1); assert.equal(budget.steps, 1); assert.equal(runs, 0);
  assert.equal(wire.max_output_tokens, 38400); assert.equal(Object.hasOwn(wire, 'reasoning'), false);
  assert.equal(receipt.assistantResponses, 1); assert.equal(receipt.responses[0].stopReason, 'length');
  assert.equal(receipt.responses[0].rawStopReason, 'incomplete.max_output_tokens');
  assert.equal(receipt.responses[0].usage.output, 38400); assert.equal(receipt.responses[0].usage.reasoning, 38400);
  assert.equal(receipt.responses[0].textChars, 0); assert.equal(receipt.responses[0].toolCalls, 0);
  budget.dispose();
});

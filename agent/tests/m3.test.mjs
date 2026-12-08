import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { runPi } from '../src/pi-runtime.mjs';

const scope = { sourceAccount: 'fixture-shop', marketId: '49', asin: 'B012345678', endDate: '2026-11-05', displayCurrency: 'original' };
const model = { id: 'fixture', name: 'Offline', reasoningMode: 'none', contextWindow: 32768, maxTokens: 4096 };
const channel = { id: randomUUID(), protocol: 'openai-completions', baseUrl: 'https://fixture.invalid/v1', apiKey: 'offline-only' };
const selection = { channelId: channel.id, modelId: model.id, thinkingLevel: 'auto' };
function completion() {
  const events = [
    { id: 'offline', object: 'chat.completion.chunk', model: 'fixture', choices: [{ index: 0, delta: { role: 'assistant', content: '收到' }, finish_reason: null }] },
    { id: 'offline', object: 'chat.completion.chunk', model: 'fixture', choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] },
  ];
  return new Response(events.map(event => `data: ${JSON.stringify(event)}\n\n`).join('') + 'data: [DONE]\n\n', { headers: { 'content-type': 'text/event-stream' } });
}

test('Pi sends M3 investigation method only to bound business sessions, not ordinary chat or probe', async t => {
  const cwd = mkdtempSync(join(process.env.PI_SCRATCH_DIR || tmpdir(), 'agent-m3-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const captured = [];
  for (const kind of ['bound', 'plain', 'probe']) {
    const result = await runPi({ channel, model, selection, cwd, text: '为什么销量下降？', businessScope: kind === 'bound' ? scope : null, probe: kind === 'probe', fetch: async (_url, init) => { captured.push(JSON.parse(init.body)); return completion(); } });
    assert.equal(result.error, null);
  }
  const bound = JSON.stringify(captured[0]);
  assert.ok(bound.includes('recent7') && bound.includes('previous7') && bound.includes('证据ID'));
  assert.ok(bound.includes('保利润') && bound.includes('清库存') && bound.includes('反证'));
  assert.ok(bound.includes('广告专项建议') && bound.includes('agent-advice'));
  assert.ok(bound.includes(scope.asin));
  assert.ok(!JSON.stringify(captured[1]).includes('经营调查方法'));
  assert.ok(!JSON.stringify(captured[2]).includes('经营调查方法'));
  assert.ok(!JSON.stringify(captured[1]).includes('广告专项建议'));
  assert.ok(!JSON.stringify(captured[2]).includes('广告专项建议'));
  assert.equal(captured[1].tools?.length ?? 0, 0);
  assert.deepEqual(captured[2].tools.map(tool => tool.function.name), ['agent_connection_probe']);
});

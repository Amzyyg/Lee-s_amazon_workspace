import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, rmSync, rmdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createSettingsStore } from './settings.mjs';

const models = [
  { channel: 'one', model: 'offline', ready: false, thinking: ['low'] },
  { channel: 'one', model: 'regular', ready: true, thinking: ['low', 'medium', 'high'] },
  { channel: 'two', model: 'limited', ready: true, thinking: ['high', 'medium'] },
  { channel: 'two', model: 'plain', ready: true, thinking: [] },
];

test('built-in settings work with no storage or ready model', () => {
  const store = createSettingsStore({ models });
  const settings = store.read();
  assert.equal(settings.revision, 0);
  assert.equal(settings.writable, false);
  assert.deepEqual(store.resolve('category', undefined, settings), {
    channel: 'one', model: 'regular', thinking: 'low', ready: true,
  });
  assert.throws(() => store.save(settings), { status: 503, code: 'settingsUnavailable' });
  const unavailable = createSettingsStore({ models: models.slice(0, 1) });
  assert.equal(unavailable.resolve('voc', undefined, unavailable.read()), null);
});

test('settings save atomically, reload and reject stale or invalid updates', t => {
  const settingsDirectory = mkdtempSync(join(tmpdir(), 'agent-settings-'));
  const file = join(settingsDirectory, 'settings.json');
  t.after(() => {
    rmSync(file, { force: true });
    rmdirSync(settingsDirectory);
  });
  const store = createSettingsStore({ settingsDirectory, models });
  const { revision, global, agents } = store.read();
  global.model = { channel: 'two', model: 'limited' };
  agents.voc.thinking = 'high';
  const saved = store.save({ revision, global, agents });
  assert.equal(saved.revision, 1);
  assert.equal(saved.writable, true);
  assert.deepEqual(readdirSync(settingsDirectory), ['settings.json']);
  const resumed = createSettingsStore({ settingsDirectory, models });
  assert.deepEqual(resumed.read(), saved);
  assert.throws(() => resumed.save({ revision, global, agents }), { status: 409, code: 'settingsConflict' });
  const invalid = { status: 422, code: 'invalidSettings' };
  assert.throws(() => resumed.save({
    revision: 1, global: { model: { channel: 'one', model: 'limited' }, thinking: null }, agents,
  }), invalid);
  assert.throws(() => resumed.save({ revision: 1, global: { ...global, thinking: 'extra' }, agents }), invalid);
  assert.throws(() => resumed.save({ revision: 1, global, agents: { voc: agents.voc } }), invalid);
  assert.deepEqual(resumed.read(), saved);
});

test('model and thinking inherit independently, with unavailable selections preserved', () => {
  const store = createSettingsStore({ models });
  const settings = store.read();
  settings.global.model = { channel: 'two', model: 'limited' };
  settings.global.thinking = 'low';
  settings.agents.category.thinking = 'high';
  settings.agents.product.model = { channel: 'two', model: 'plain' };
  assert.deepEqual(store.resolve('category', undefined, settings), {
    channel: 'two', model: 'limited', thinking: 'high', ready: true,
  });
  assert.equal(store.resolve('voc', undefined, settings).thinking, 'medium');
  assert.equal(store.resolve('product', undefined, settings).thinking, null);
  assert.deepEqual(store.resolve('category', { model: { channel: 'one', model: 'regular' } }, settings), {
    channel: 'one', model: 'regular', thinking: 'high', ready: true,
  });
  assert.equal(store.resolve('category', { thinking: 'medium' }, settings).thinking, 'medium');
  for (const model of ['offline', 'removed']) {
    const selection = store.resolve('voc', { model: { channel: 'one', model } }, settings);
    assert.deepEqual(selection, {
      channel: 'one', model, thinking: model === 'offline' ? 'low' : null, ready: false,
    });
  }
});

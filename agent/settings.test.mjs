import assert from 'node:assert/strict';
import * as fs from 'node:fs';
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


function channelFixture(t) {
  const settingsDirectory = mkdtempSync(join(tmpdir(), 'agent-channels-'));
  t.after(() => rmSync(settingsDirectory, { recursive: true, force: true }));
  const channels = [
    { id: 'one', api: 'relay', baseUrl: 'https://one.example', apiKey: 'fixture-key-one',
      models: [{ id: 'regular', reasoning: true }] },
    { id: 'two', api: 'relay', baseUrl: 'https://two.example', apiKey: 'fixture-key-two',
      models: [{ id: 'limited', reasoning: true, thinking: ['medium', 'high'] }, { id: 'plain' }] },
  ];
  const listModels = configured => configured.flatMap(channel => channel.models.map(model => ({
    channel: channel.id, model: model.id, ready: Boolean(channel.apiKey),
  })));
  const options = { settingsDirectory, channels, listModels, protocols: ['relay'] };
  return { options, store: createSettingsStore(options) };
}

test('channel settings import existing keys and selections and persist under one revision', t => {
  const { options, store } = channelFixture(t);
  const legacyPath = join(options.settingsDirectory, 'settings.json');
  const legacy = JSON.stringify({
    revision: 7,
    global: { model: { channel: 'two', model: 'limited' }, thinking: 'medium' },
    agents: {
      category: { model: null, thinking: 'high' },
      product: { model: { channel: 'one', model: 'regular' }, thinking: null },
      voc: { model: null, thinking: null },
    },
  });
  fs.writeFileSync(legacyPath, legacy);
  const before = store.read();
  const view = store.readChannels();
  assert.equal(view.revision, 7);
  assert.deepEqual(view.channels[0], {
    id: 'one', name: 'one', protocol: 'relay', baseUrl: 'https://one.example', hasKey: true, enabled: true,
    models: [{ id: 'regular', enabled: true, thinking: ['low'], contextWindow: null, maxTokens: null }],
  });
  assert.equal(store.resolve('product', undefined, before).thinking, 'low');
  assert.equal(store.resolve('category', undefined, before).thinking, 'high');
  const changed = store.saveChannels({ revision: 7, op: 'updateChannel', channelId: 'one', patch: { name: 'Primary' } });
  assert.equal(changed.revision, 8);
  assert.equal(changed.channels[0].name, 'Primary');
  assert.equal(JSON.stringify(changed).includes('fixture-key-'), false);
  assert.throws(() => store.save(before), { status: 409, code: 'settingsConflict' });
  assert.equal(store.save(store.read()).revision, 9);
  assert.throws(() => store.saveChannels({ revision: 8, op: 'deleteChannel', channelId: 'one' }),
    { status: 409, code: 'settingsConflict' });

  const resumed = createSettingsStore(options);
  assert.equal(resumed.readChannels().revision, 9);
  assert.equal(resumed.getChannels()[0].apiKey, 'fixture-key-one');
  for (const id of ['category', 'product', 'voc']) {
    assert.deepEqual(resumed.resolve(id, undefined, resumed.read()), store.resolve(id, undefined, before));
  }
  assert.equal(fs.readFileSync(legacyPath, 'utf8'), legacy);
  const directory = join(options.settingsDirectory, 'channel-settings');
  assert.deepEqual(readdirSync(directory), ['store.json']);
  if (process.platform !== 'win32') {
    assert.equal(fs.statSync(directory).mode & 0o777, 0o700);
    assert.equal(fs.statSync(join(directory, 'store.json')).mode & 0o777, 0o600);
  }
});

test('channel edits require a fresh key for a changed URL and support model registration', t => {
  const { store } = channelFixture(t);
  const update = (revision, patch) => store.saveChannels({ revision, op: 'updateChannel', channelId: 'one', patch });
  assert.equal(update(0, { baseUrl: 'https://ONE.example:443/' }).revision, 1);
  assert.throws(() => update(1, { baseUrl: 'https://new.example/path' }), error => {
    assert.equal(error.code, 'keyRequired');
    assert.doesNotMatch(error.stack, /fixture-key/);
    return true;
  });
  assert.equal(store.readChannels().revision, 1);
  assert.throws(() => update(1, { name: 'fixture-key-one', key: 'replacement-credential' }), error => {
    assert.equal(error.code, 'invalidChannel');
    assert.doesNotMatch(error.stack, /fixture-key|replacement-credential/);
    return true;
  });
  const rotated = update(1, { baseUrl: 'https://new.example/path', key: 'replacement-credential' });
  assert.equal(rotated.channels[0].baseUrl, 'https://new.example/path');
  assert.equal(JSON.stringify(rotated).includes('replacement-credential'), false);
  assert.equal(store.getChannels()[0].apiKey, 'replacement-credential');

  store.saveChannels({ revision: 2, op: 'updateModel', channelId: 'one', modelId: 'regular',
    patch: { thinking: ['low', 'high'] } });
  assert.equal(store.resolve('voc', { thinking: 'high' }, store.read()).thinking, 'high');
  const fallback = store.resolve('voc', { thinking: 'medium' }, store.read());
  assert.equal(fallback.ready, true);
  assert.equal(fallback.thinking, 'low');
  const copy = store.getChannels();
  copy[0].apiKey = 'unsaved';
  assert.equal(store.getChannels()[0].apiKey, 'replacement-credential');
});

test('channels and models in use by saved or inherited settings are protected', t => {
  const { store } = channelFixture(t);
  for (const change of [
    { op: 'deleteChannel' },
    { op: 'updateChannel', patch: { enabled: false } },
    { op: 'deleteModel', modelId: 'regular' },
    { op: 'updateModel', modelId: 'regular', patch: { enabled: false } },
    { op: 'updateModel', modelId: 'regular', patch: { id: 'replacement' } },
  ]) {
    assert.throws(() => store.saveChannels({ revision: 0, channelId: 'one', ...change }), {
      code: 'channelInUse', usedBy: ['global', 'category', 'product', 'voc'],
      message: '以下设置正在使用此渠道、模型或思考档：全局默认、类目市场调研、指定产品调研、VOC 分析。',
    });
  }
  const settings = store.read();
  settings.agents.voc = { model: { channel: 'two', model: 'limited' }, thinking: 'high' };
  store.save(settings);
  assert.throws(() => store.saveChannels({ revision: 1, op: 'deleteChannel', channelId: 'two' }), {
    code: 'channelInUse', usedBy: ['voc'],
  });
  assert.throws(() => store.saveChannels({ revision: 1, op: 'updateModel', channelId: 'two', modelId: 'limited',
    patch: { thinking: ['medium'] } }), { code: 'channelInUse', usedBy: ['voc'] });
  assert.equal(store.readChannels().revision, 1);
  const updated = store.read();
  updated.agents.voc.thinking = 'low';
  assert.equal(store.save(updated).agents.voc.thinking, 'low');
  assert.equal(store.resolve('voc', undefined, store.read()).thinking, 'medium');
});

test('startup channels are read-only without a settings directory', t => {
  const { options } = channelFixture(t);
  const store = createSettingsStore({ ...options, settingsDirectory: undefined });
  assert.equal(store.readChannels().writable, false);
  assert.equal(store.readChannels().channels[0].hasKey, true);
  assert.throws(() => store.saveChannels({ revision: 0, op: 'deleteChannel', channelId: 'one' }),
    { status: 503, code: 'settingsUnavailable' });
});

test('model batches save atomically and retain limits and registered xhigh', t => {
  const { store, options } = channelFixture(t);
  const model = { id: 'registered', enabled: true, thinking: ['xhigh'], contextWindow: 65536, maxTokens: 32768 };
  const creation = store.saveChannels({ revision: 0, op: 'createChannel',
    channel: { name: 'Third', protocol: 'relay', baseUrl: 'https://three.example', key: 'fixture-key-three',
      enabled: true, models: [model] } });
  const third = creation.channels[2];
  assert.deepEqual(third.models, [model]);
  assert.equal(creation.revision, 1);
  assert.throws(() => store.saveChannels({ revision: 1, op: 'createChannel',
    channel: { name: 'Failed', protocol: 'relay', baseUrl: 'https://four.example', key: 'fixture-key-four',
      enabled: true, models: [model, model] } }), { code: 'invalidChannel' });
  assert.deepEqual(store.readChannels(), creation);

  const first = { id: 'first', enabled: true, thinking: [] };
  for (const second of [first, { ...model, id: 'bad-limit', maxTokens: 0 }]) {
    assert.throws(() => store.saveChannels({
      revision: 1, op: 'createModels', channelId: third.id, models: [first, second],
    }), { code: 'invalidChannel' });
    assert.deepEqual(store.readChannels(), creation);
  }
  const added = store.saveChannels({ revision: 1, op: 'createModels', channelId: third.id, models: [
    first, { ...first, id: 'second' },
  ] });
  assert.equal(added.revision, 2);
  assert.deepEqual(added.channels[2].models[1], { ...first, contextWindow: null, maxTokens: null });

  const settings = store.read();
  settings.global = { model: { channel: third.id, model: model.id }, thinking: 'xhigh' };
  const saved = store.save(settings);
  assert.equal(store.resolve('voc', undefined, saved).thinking, 'xhigh');
  const edited = store.saveChannels({ revision: 3, op: 'updateModel', channelId: third.id,
    modelId: model.id, patch: { thinking: ['high', 'xhigh'] } });
  assert.deepEqual(edited.channels[2].models[0], { ...model, thinking: ['high', 'xhigh'] });
  const resumed = createSettingsStore(options);
  assert.equal(resumed.resolve('voc', undefined, resumed.read()).thinking, 'xhigh');
  assert.deepEqual(resumed.readChannels(), edited);
});

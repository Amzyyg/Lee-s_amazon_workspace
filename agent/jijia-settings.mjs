import { createHash, randomUUID } from 'node:crypto';
import { closeSync, lstatSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { jijiaCapabilities } from './jijia-capabilities.mjs';
import { createJijiaMcp, credential, dataError, jijiaCredentialSecrets, object, safeCell, sharedJijiaRateLimit } from './jijia-mcp.mjs';

export const jijiaSettingsPath = '/api/agent/v2/jijia/settings';
const statuses = new Set(['enabled', 'unchecked', 'notFound', 'schemaMismatch', 'notReadOnly', 'changed', 'error']);
const checkStatuses = new Set(['ok', 'partial', 'failed']);
const drafts = { save: ['op', 'revision', 'appId', 'appKey'], check: ['op', 'revision'], clear: ['op', 'revision'] };
const emptyDocument = { revision: 0, page: null, checkedAccount: null, lastCheck: null, pins: [] };
const validRevision = value => Number.isSafeInteger(value) && value >= 0;
const account = config => [config?.appId, config?.appKey];
const validAccount = config => account(config).every(credential);
const accountHash = config => validAccount(config)
  ? createHash('sha256').update(JSON.stringify(account(config))).digest('hex') : null;
const hash = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const nullableText = value => value === null || typeof value === 'string';
const exactFields = (value, fields) => object(value) && Object.keys(value).length === fields.length &&
  fields.every(field => Object.hasOwn(value, field));
const pinFields = ['id', 'status', 'module', 'detail'];

function checkPath(path, directory) {
  let stat;
  try { stat = lstatSync(path); } catch (error) {
    if (error.code === 'ENOENT') return false;
    throw error;
  }
  if ((directory ? !stat.isDirectory() : !stat.isFile()) ||
      process.platform !== 'win32' && (stat.mode & (directory ? 0o7077 : 0o7177)) !== 0) {
    throw dataError('settingsUnavailable');
  }
  return true;
}

function validDocument(value) {
  if (!exactFields(value, ['revision', 'page', 'checkedAccount', 'lastCheck', 'pins']) || !validRevision(value.revision) ||
      !(value.page === null || exactFields(value.page, ['appId', 'appKey']) && validAccount(value.page)) ||
      !(value.checkedAccount === null || hash(value.checkedAccount)) ||
      !Array.isArray(value.pins) || value.pins.length > jijiaCapabilities.length) return false;
  const { lastCheck } = value;
  if (lastCheck !== null && (!exactFields(lastCheck, ['at', 'status', 'code', 'message']) ||
      typeof lastCheck.at !== 'string' || !Number.isFinite(Date.parse(lastCheck.at)) ||
      !checkStatuses.has(lastCheck.status) || !nullableText(lastCheck.code) || !nullableText(lastCheck.message))) return false;
  return new Set(value.pins.map(pin => pin?.id)).size === value.pins.length && value.pins.every(pin => {
    const capability = jijiaCapabilities.find(item => item.id === pin?.id);
    const enabled = pin?.status === 'enabled';
    const fields = enabled ? [...pinFields, 'schemaRevision'] : pinFields;
    return capability && exactFields(pin, fields) && statuses.has(pin.status) && nullableText(pin.detail) &&
      (pin.module === null || capability.modules.includes(pin.module)) &&
      (!enabled || capability.modules.includes(pin.module) && hash(pin.schemaRevision));
  });
}

export function createJijiaSettings({ settingsDirectory, config, fetchImpl, now = Date.now,
  rateLimit = sharedJijiaRateLimit }) {
  const directory = settingsDirectory ? join(settingsDirectory, 'jijia-settings') : null;
  const path = directory ? join(directory, 'store.json') : null;
  const serverSecrets = jijiaCredentialSecrets(config ?? {});

  function read() {
    try {
      if (!path || !checkPath(directory, true) || !checkPath(path, false)) return emptyDocument;
      const document = JSON.parse(readFileSync(path, 'utf8'));
      if (validDocument(document)) return document;
    } catch { /* Storage failures use a fixed public message. */ }
    throw dataError('settingsUnavailable');
  }

  function write(document) {
    if (!path || !validRevision(document.revision)) throw dataError('settingsUnavailable');
    let temporary;
    try {
      mkdirSync(directory, { recursive: true, mode: 0o700 });
      checkPath(directory, true);
      checkPath(path, false);
      temporary = join(directory, randomUUID() + '.tmp');
      const fd = openSync(temporary, 'wx', 0o600);
      try { writeFileSync(fd, JSON.stringify(document)); } finally { closeSync(fd); }
      renameSync(temporary, path);
    } catch {
      if (temporary) {
        try { rmSync(temporary, { force: true }); } catch { /* Keep reporting the storage failure. */ }
      }
      throw dataError('settingsUnavailable');
    }
  }

  function secrets() {
    try { return [...serverSecrets, ...jijiaCredentialSecrets(read().page ?? {})]; } catch { return serverSecrets; }
  }

  function snapshot(protectedSecrets = []) {
    const document = read();
    const selected = document.page ?? config;
    const checked = document.checkedAccount !== null && document.checkedAccount === accountHash(selected);
    const pins = checked ? document.pins : [];
    const lastCheck = checked ? document.lastCheck : null;
    const currentSecrets = [...serverSecrets, ...jijiaCredentialSecrets(document.page ?? {}), ...protectedSecrets];
    const client = createJijiaMcp(selected, {
      fetchImpl, now, rateLimit, protectedSecrets: currentSecrets, pins, approvalRevision: document.revision,
    });
    const options = client.options();
    const state = options.state === 'pendingApproval' && pins.length && pins.every(pin => pin.status === 'error')
      ? 'unavailable' : options.state;
    const safeText = value => safeCell(value, currentSecrets);
    const view = {
      revision: document.revision, writable: directory !== null, hasCredentials: validAccount(selected),
      source: document.page ? 'page' : serverSecrets.length ? 'server' : 'none',
      state, lastCheck: lastCheck && { at: new Date(lastCheck.at).toISOString(), status: lastCheck.status,
        code: safeText(lastCheck.code), message: safeText(lastCheck.message) },
      tools: jijiaCapabilities.map(({ id, label }) => {
        const pin = pins.find(item => item.id === id);
        return { id, label, status: pin?.status ?? 'unchecked', module: pin?.module ?? null, detail: safeText(pin?.detail) };
      }),
    };
    return { document, client, options: { ...options, state }, view, selected };
  }

  function assertRevision(revision) {
    const document = read();
    if (document.revision !== revision) throw dataError('settingsConflict');
    return document;
  }

  function markChanged(id, revision) {
    const document = read();
    if (document.revision !== revision || !document.pins.some(pin => pin.id === id && pin.status === 'enabled')) return;
    write({ ...document, revision: revision + 1, pins: document.pins.map(pin => pin.id === id
      ? { id, module: pin.module, status: 'changed', detail: '工具指纹已变化，请点击核对。' } : pin) });
  }

  async function change(body, { signal, verify, protectedSecrets }) {
    const fields = typeof body.op === 'string' && Object.hasOwn(drafts, body.op) && drafts[body.op];
    if (!fields || Object.keys(body).length !== fields.length || !fields.every(key => Object.hasOwn(body, key)) ||
        !validRevision(body.revision) || body.op === 'save' &&
          (typeof body.appId !== 'string' || typeof body.appKey !== 'string')) throw dataError('invalidRequest');
    if (!path) throw dataError('settingsUnavailable');
    let document = assertRevision(body.revision);
    if (body.op === 'clear') {
      await verify();
      assertRevision(body.revision);
      write({ ...emptyDocument, revision: body.revision + 1 });
      return snapshot(protectedSecrets).view;
    }
    if (body.op === 'save') {
      const page = { appId: body.appId.trim(), appKey: body.appKey.trim() };
      if (!validAccount(page)) throw dataError('invalidCredentials');
      const keep = document.checkedAccount === accountHash(page);
      document = { ...(keep ? document : emptyDocument), page, revision: body.revision + 1 };
      write(document);
    }
    const { client, selected } = snapshot(protectedSecrets);
    if (!validAccount(selected)) throw dataError('invalidCredentials');
    const deadline = AbortSignal.timeout(45_000);
    let pins, rateError, rateLimitedTools;
    try {
      ({ pins, rateError, rateLimitedTools } = await client.checkPresets(AbortSignal.any([signal, deadline])));
    } catch (error) {
      if (!deadline.aborted || signal.aborted) throw error;
      pins = jijiaCapabilities.map(({ id }) => ({ id, status: 'error', module: null, detail: '核对超过 45 秒。' }));
    }
    await verify();
    document = assertRevision(document.revision);
    const enabled = pins.filter(pin => pin.status === 'enabled').length;
    const status = enabled === pins.length ? 'ok' : enabled ? 'partial' : 'failed';
    const code = rateError ? 'rateLimited' : deadline.aborted ? 'checkTimeout' : status === 'ok' ? null
      : pins.every(pin => pin.status === 'error') ? 'upstreamFailed' : 'toolsUnavailable';
    const message = {
      rateLimited: '积加暂时限流，请稍后核对。',
      checkTimeout: '积加核对超过 45 秒。',
      upstreamFailed: '积加未返回可用工具目录，请查看各项的候选模块结果。',
      toolsUnavailable: '部分或全部预置工具未开通，请查看各项核对结果。',
    }[code] ?? null;
    const checkedAccount = accountHash(selected);
    if (rateError && checkedAccount === document.checkedAccount) {
      pins = pins.map(pin => rateLimitedTools.has(pin.id)
        ? document.pins.find(previous => previous.id === pin.id && previous.status === 'enabled') ?? pin : pin);
    }
    write({ ...document, revision: document.revision + 1, checkedAccount,
      lastCheck: { at: new Date(now()).toISOString(), status, code, message }, pins });
    return snapshot(protectedSecrets).view;
  }

  return { snapshot, secrets, change, markChanged };
}

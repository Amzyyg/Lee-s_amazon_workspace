// Developer-side tooling only. Never loaded by the operating Agent or granted to its model.
import { mkdirSync, readdirSync, readFileSync, writeFileSync, lstatSync, existsSync, mkdtempSync, rmSync } from 'node:fs';
import { resolve, join, relative, dirname, isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import { createHash } from 'node:crypto';
import { SkillPackageStore, SKILL_DIRECTORIES, skillTemplate, validateFiles, validateSkillFormat, packageConfig } from '../src/skill-packages.mjs';
import { writeJson } from '../src/storage.mjs';

const PROJECT = fileURLToPath(new URL('../../', import.meta.url));
const ID = /^[a-z0-9][a-z0-9-]{0,79}$/;
const CHECKS = ['methodAuthority', 'inputsAndOutput', 'counterexamples', 'triggerScope', 'permissions', 'sourcesAndPrivacy'];
const fail = code => { throw new Error(code); };
export const hash = value => createHash('sha256').update(typeof value === 'string' ? value : JSON.stringify(value)).digest('hex');
const sorted = files => Object.fromEntries(Object.entries(files).sort(([a], [b]) => a.localeCompare(b)));
export const filesHash = files => hash(Object.entries(sorted(files)));
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
function exact(value, keys) { if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).some(key => !keys.includes(key))) fail('WORKFLOW_INVALID_FIELDS'); }
function canonical(value, max) { return typeof value === 'string' && value.length > 0 && value.length <= max && value === value.trim(); }
function json(path) { return JSON.parse(readFileSync(path, 'utf8')); }
function createJson(path, value) { mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, JSON.stringify(value, null, 2) + '\n', { flag: 'wx', mode: 0o600 }); }
function rewriteJson(path, value) { writeJson(path, value); }
function safeFolder(path) {
  const full = resolve(path); let cursor = full;
  while (true) { if (existsSync(cursor) && lstatSync(cursor).isSymbolicLink()) fail('WORKFLOW_LINK_REJECTED'); const parent = dirname(cursor); if (parent === cursor) break; cursor = parent; }
  if (full.split(/[\\/]/).some(part => part.toLowerCase() === 'private')) fail('WORKFLOW_PRIVATE_PATH_REJECTED');
  return full;
}
export function initSource(path, id, title) {
  if (!ID.test(id) || !canonical(title, 100)) fail('WORKFLOW_INVALID_ID_TITLE');
  const root = safeFolder(path); if (existsSync(root)) fail('WORKFLOW_SOURCE_EXISTS');
  mkdirSync(join(root, 'package'), { recursive: true });
  for (const name of SKILL_DIRECTORIES) mkdirSync(join(root, 'package', name));
  createJson(join(root, 'authoring.json'), { schemaVersion: 1, id, title, source: 'development', methodAuthority: '待讨论确认：包内SOP或原稿→生成，二选一', cloudBase: null });
  createJson(join(root, 'review.json'), { status: 'draft', checks: Object.fromEntries(CHECKS.map(key => [key, false])), cases: [], knownLimits: [], trials: [] });
  writeFileSync(join(root, 'package', 'SKILL.md'), skillTemplate(title), { flag: 'wx' });
  createJson(join(root, 'package', 'skill.json'), { description: '待填写具体用途、适用与不适用场景', triggers: [], access: 'none', collaborators: [], guides: [], requiresExecution: false });
  writeFileSync(join(root, 'BRIEF.md'), '# ' + title + '｜创作说明\n\n## 目标与不适用场景\n待讨论。\n\n## 输入、输出与可观察验收\n待讨论。\n\n## 方法权威来源与原文保全\n待讨论；不要独立维护两份规则。\n\n## 反例与缺数处理\n待讨论。\n\n## 云端交付意图\n新包首次发布默认未启用；明确是否正式启用。更新保留云端现有启用状态及精确版本绑定。\n', { flag: 'wx' });
  return { id, path: root, created: true, published: false };
}
export function readSource(path) {
  const root = safeFolder(path), authoring = json(join(root, 'authoring.json'));
  exact(authoring, ['schemaVersion', 'id', 'title', 'source', 'methodAuthority', 'cloudBase']);
  if (authoring.schemaVersion !== 1 || !ID.test(authoring.id) || !canonical(authoring.title, 100) || !canonical(authoring.source, 500)) fail('WORKFLOW_INVALID_AUTHORING');
  const files = {}, packageRoot = safeFolder(join(root, 'package'));
  function walk(directory, prefix = '') {
    for (const item of readdirSync(directory, { withFileTypes: true })) {
      if (item.isSymbolicLink()) fail('WORKFLOW_LINK_REJECTED');
      const path = prefix + item.name, full = join(directory, item.name);
      if (item.isDirectory()) { if (!SKILL_DIRECTORIES.includes(path.split('/')[0])) fail('WORKFLOW_INVALID_DIRECTORY'); walk(full, path + '/'); }
      else if (item.isFile()) { if (lstatSync(full).size > 300000 || Object.keys(files).length >= 100) fail('WORKFLOW_FILE_LIMIT'); const bytes = readFileSync(full); const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes); if (!Buffer.from(text, 'utf8').equals(bytes)) fail('WORKFLOW_UTF8_REQUIRED'); files[path] = text; }
      else fail('WORKFLOW_REGULAR_FILES_ONLY');
    }
  }
  walk(packageRoot); validateFiles(files);
  for (const name of SKILL_DIRECTORIES) if (!existsSync(join(packageRoot, name)) || !lstatSync(join(packageRoot, name)).isDirectory()) fail('WORKFLOW_FIXED_DIRECTORY_MISSING');
  if (!files['skill.json']) fail('WORKFLOW_CONFIG_REQUIRED');
  const validation = validateSkillFormat(files, 2), config = packageConfig(files, authoring.id);
  if (!validation.valid) fail('WORKFLOW_INVALID_SKILL_FORMAT');
  return { root, authoring, files: sorted(files), config, validation };
}
export function validateSource(path) {
  const source = readSource(path), dir = mkdtempSync(join(process.env.PI_SCRATCH_DIR || tmpdir(), 'skill-workflow-'));
  try {
    const store = new SkillPackageStore(dir), p = store.save(payloadOf(source));
    const published = store.publish(p.id, { version: p.version }), exported = store.export(p.id, published.publishedVersion);
    const copyStore = new SkillPackageStore(join(dir, 'copy')), copy = copyStore.save({ ...payloadOf(source), files: exported.files, directories: exported.directories });
    if (!same(exported.files, source.files) || !same(copy.files, source.files) || !same(exported.directories, SKILL_DIRECTORIES) || exported.title !== source.authoring.title || exported.source !== source.authoring.source || copy.title !== source.authoring.title || copy.source !== source.authoring.source) fail('WORKFLOW_ROUNDTRIP_MISMATCH');
    return { id: p.id, valid: true, files: Object.keys(source.files).length, filesHash: filesHash(source.files), runnable: source.config.runnable, checks: ['host-save', 'format', 'references', 'config', 'publish', 'export', 'reimport'], businessQuality: 'not-evaluated' };
  } finally { rmSync(dir, { recursive: true, force: true }); }
}
function payloadOf(source) { return { id: source.authoring.id, title: source.authoring.title, source: source.authoring.source, schemaVersion: 2, directories: [...SKILL_DIRECTORIES], provenance: { kind: 'development' }, files: source.files }; }
function reviewOf(root) {
  const review = json(join(root, 'review.json'));
  exact(review, ['status', 'checks', 'cases', 'knownLimits', 'trials']); exact(review.checks, CHECKS);
  if (review.status !== 'approved' || CHECKS.some(key => review.checks[key] !== true) || !Array.isArray(review.cases) || !review.cases.length || !Array.isArray(review.knownLimits) || !Array.isArray(review.trials)) fail('WORKFLOW_REVIEW_REQUIRED');
  for (const c of review.cases) { exact(c, ['name', 'input', 'expected', 'kind']); if (!['positive', 'negative', 'missing-data'].includes(c.kind) || ['name', 'input', 'expected'].some(key => typeof c[key] !== 'string' || !c[key].trim())) fail('WORKFLOW_INVALID_CASE'); }
  return review;
}
export function bundleSource(path, output) {
  const source = readSource(path), validation = validateSource(path), review = reviewOf(source.root);
  if (!source.config.runnable || !source.authoring.methodAuthority?.trim() || source.authoring.methodAuthority.startsWith('待')) fail('WORKFLOW_NOT_DELIVERABLE');
  const bundle = { schemaVersion: 1, kind: 'yfn-skill-candidate', payload: payloadOf(source), methodAuthority: source.authoring.methodAuthority, cloudBase: source.authoring.cloudBase, review, validation, manifest: Object.entries(source.files).map(([path, text]) => ({ path, bytes: Buffer.byteLength(text), sha256: hash(text) })) };
  bundle.candidateHash = hash(bundle); createJson(output, bundle);
  return { id: source.authoring.id, candidateHash: bundle.candidateHash, output: resolve(output), published: false };
}
export function readBundle(path) {
  const b = json(path), { candidateHash, ...body } = b;
  if (b.schemaVersion !== 1 || b.kind !== 'yfn-skill-candidate' || candidateHash !== hash(body)) fail('WORKFLOW_CANDIDATE_CHANGED');
  const p = b.payload; exact(p, ['id', 'title', 'source', 'schemaVersion', 'directories', 'provenance', 'files']);
  if (!ID.test(p.id) || !canonical(p.title, 100) || !canonical(p.source, 500) || p.schemaVersion !== 2 || !same(p.directories, SKILL_DIRECTORIES)) fail('WORKFLOW_INVALID_CANDIDATE');
  validateFiles(p.files); if (!validateSkillFormat(p.files, 2).valid || !packageConfig(p.files, p.id).runnable) fail('WORKFLOW_NOT_DELIVERABLE');
  return b;
}
const stateOf = draft => draft === null ? null : ({ version: draft.version, draftVersion: draft.draftVersion, publishedVersion: draft.publishedVersion, enabled: draft.enabled, auto: draft.auto, hasUnpublishedChanges: draft.hasUnpublishedChanges, title: draft.title, source: draft.source, filesHash: filesHash(draft.files), schemaVersion: draft.schemaVersion, directories: draft.directories });
const baseOf = (draft, targetHash) => ({ targetHash, state: stateOf(draft) });
function checkedDraft(draft, id) {
  if (draft === null) return null;
  if (draft?.id !== id || !Number.isSafeInteger(draft.version) || draft.version < 1 || !Number.isSafeInteger(draft.draftVersion) || typeof draft.enabled !== 'boolean' || typeof draft.auto !== 'boolean' || typeof draft.hasUnpublishedChanges !== 'boolean' || !Array.isArray(draft.releases) || !draft.files) fail('WORKFLOW_HOST_INCOMPATIBLE');
  validateFiles(draft.files); return draft;
}
export function createApi(config, fetcher = fetch) {
  exact(config, ['baseUrl', 'headers', 'protectedLoopback']);
  const url = new URL(config.baseUrl);
  if (url.username || url.password || url.pathname !== '/' || url.search || url.hash || !['https:', 'http:'].includes(url.protocol)) fail('WORKFLOW_INVALID_BASE_URL');
  if (url.protocol === 'http:' && (!['127.0.0.1', '[::1]'].includes(url.hostname) || config.protectedLoopback !== true)) fail('WORKFLOW_PROTECTED_TRANSPORT_REQUIRED');
  const headers = config.headers ?? {}; exact(headers, ['X-Yfn-Agent-Key', 'Cookie', 'Origin']);
  if ((!headers['X-Yfn-Agent-Key'] && !headers.Cookie) || Object.values(headers).some(value => typeof value !== 'string' || /[\r\n]/.test(value))) fail('WORKFLOW_AUTH_REQUIRED');
  const targetHash = hash(url.origin);
  return { targetHash, async request(method, path, body, absent = false) {
    if (!/^\/api\/agent\/(?:assets\/skills(?:\/[a-z0-9][a-z0-9-]{0,79}(?:\/(?:publish|configure|export|history))?)?|workspace|health)$/.test(path.split('?')[0])) fail('WORKFLOW_ENDPOINT_REJECTED');
    let response;
    try { response = await fetcher(new URL(path, url), { method, headers: { ...headers, Accept: 'application/json', ...(body ? { 'Content-Type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}), redirect: 'error', signal: AbortSignal.timeout(20000) }); }
    catch { fail(method === 'GET' ? 'WORKFLOW_READ_FAILED' : 'WORKFLOW_WRITE_OUTCOME_UNKNOWN_RECONCILE_FIRST'); }
    if (absent && response.status === 404) return null;
    if (!response.ok) fail(response.status === 409 ? 'WORKFLOW_VERSION_CONFLICT_REBASE_REQUIRED' : `WORKFLOW_HTTP_${response.status}`);
    try { return await response.json(); } catch { fail(method === 'GET' ? 'WORKFLOW_INVALID_RESPONSE' : 'WORKFLOW_WRITE_OUTCOME_UNKNOWN_RECONCILE_FIRST'); }
  } };
}
const endpoint = id => '/api/agent/assets/skills/' + id;
async function current(api, id) { return checkedDraft(await api.request('GET', endpoint(id), undefined, true), id); }
function matchesPayload(draft, payload) { return draft && draft.id === payload.id && draft.title === payload.title && draft.source === payload.source && draft.schemaVersion === 2 && same(draft.directories, SKILL_DIRECTORIES) && filesHash(draft.files) === filesHash(payload.files); }
function diffOf(old, p) {
  const paths = new Set([...Object.keys(old?.files ?? {}), ...Object.keys(p.files)]);
  return [...paths].sort().map(path => ({ path, state: !(path in p.files) ? 'removed' : !(path in (old?.files ?? {})) ? 'added' : old.files[path] === p.files[path] ? 'same' : 'changed' })).filter(row => row.state !== 'same');
}
async function dependencies(api, b) {
  const config = packageConfig(b.payload.files, b.payload.id);
  const all = await api.request('GET', '/api/agent/assets/skills');
  if (!Array.isArray(all.items)) fail('WORKFLOW_HOST_INCOMPATIBLE');
  for (const id of config.collaborators) { const p = all.items.find(row => row.id === id); if (!p?.enabled || !p.publishedVersion || p.publishedConfig?.runnable !== true) fail('WORKFLOW_COLLABORATOR_UNAVAILABLE'); }
  // The server validates guide references again at publish; never bypass it.
}
export async function inspect(api, bundlePath, output) {
  const b = readBundle(bundlePath); await dependencies(api, b); const draft = await current(api, b.payload.id);
  const baseline = { schemaVersion: 1, kind: 'yfn-skill-baseline', id: b.payload.id, candidateHash: b.candidateHash, targetHash: api.targetHash, state: stateOf(draft), diff: diffOf(draft, b.payload), baseMatches: b.cloudBase === null ? null : same(b.cloudBase, baseOf(draft, api.targetHash)) };
  createJson(output, baseline); return baseline;
}
export async function checkout(api, id, path) {
  if (!ID.test(id)) fail('WORKFLOW_INVALID_ID_TITLE'); const draft = await current(api, id); if (!draft) fail('WORKFLOW_SKILL_NOT_FOUND');
  if (draft.schemaVersion !== 2) fail('WORKFLOW_LEGACY_REQUIRES_EXPLICIT_CONVERSION');
  if (!validateSkillFormat(draft.files, 2).valid) fail('WORKFLOW_INVALID_SKILL_FORMAT');
  initSource(path, id, draft.title); const root = safeFolder(path), manifest = json(join(root, 'authoring.json'));
  for (const [name, text] of Object.entries(draft.files)) { const full = join(root, 'package', name); mkdirSync(dirname(full), { recursive: true }); writeFileSync(full, text); }
  if (!draft.files['skill.json']) rmSync(join(root, 'package', 'skill.json'));
  rewriteJson(join(root, 'authoring.json'), { ...manifest, source: draft.source, cloudBase: baseOf(draft, api.targetHash) });
  return { id, checkedOut: true, version: draft.version, publishedVersion: draft.publishedVersion, published: false };
}
function baselineFor(api, b, path) { const value = json(path); if (value.kind !== 'yfn-skill-baseline' || value.candidateHash !== b.candidateHash || value.targetHash !== api.targetHash) fail('WORKFLOW_BASELINE_MISMATCH'); return value; }
function readReceipt(api, b, path) { const r = json(path); if (r.kind !== 'yfn-skill-delivery' || r.id !== b.payload.id || r.candidateHash !== b.candidateHash || r.targetHash !== api.targetHash) fail('WORKFLOW_RECEIPT_MISMATCH'); return r; }
export async function saveDraft(api, bundlePath, baselinePath, receiptPath, { acceptDiff = false } = {}) {
  const b = readBundle(bundlePath), baseline = baselineFor(api, b, baselinePath), old = await current(api, b.payload.id);
  if (!same(stateOf(old), baseline.state)) fail('WORKFLOW_CLOUD_CHANGED_INSPECT_AGAIN');
  if ((old && (!same(b.cloudBase, baseOf(old, api.targetHash)) || old.hasUnpublishedChanges) || baseline.diff.some(row => row.state === 'removed')) && !acceptDiff) fail('WORKFLOW_EXPLICIT_DIFF_ACCEPTANCE_REQUIRED');
  await dependencies(api, b);
  const receipt = { schemaVersion: 1, kind: 'yfn-skill-delivery', candidateHash: b.candidateHash, targetHash: api.targetHash, id: b.payload.id, baseline: baseline.state, status: 'save-pending', releaseVersion: null, businessQuality: 'not-evaluated' };
  createJson(receiptPath, receipt); // Intent recorded BEFORE a non-idempotent write. Never retry blindly.
  const p = b.payload, { id, ...fields } = p;
  try {
    await api.request(old ? 'PUT' : 'POST', old ? endpoint(id) : '/api/agent/assets/skills', old ? { ...fields, version: old.version } : p);
    const saved = await current(api, id);
    if (!matchesPayload(saved, p) || saved.version !== (old?.version ?? 0) + 1 || saved.draftVersion !== (old?.draftVersion ?? 0) + 1 || !same(saved.releases, old?.releases ?? []) || saved.enabled !== (old?.enabled ?? false) || saved.auto !== (old?.auto ?? false) || saved.publishedVersion !== (old?.publishedVersion ?? null)) fail('WORKFLOW_READBACK_MISMATCH');
    receipt.status = 'saved'; receipt.savedState = stateOf(saved); rewriteJson(receiptPath, receipt); return receipt;
  } catch (error) { receipt.status = 'save-unknown'; rewriteJson(receiptPath, receipt); throw error; }
}
async function verifyRelease(api, b, version) {
  const release = await api.request('GET', endpoint(b.payload.id) + '/export?version=' + version);
  if (!matchesPayload(release, b.payload) || release.version !== version || release.filesHash !== filesHash(b.payload.files)) fail('WORKFLOW_RELEASE_MISMATCH');
  return release;
}
export async function publishDraft(api, bundlePath, receiptPath) {
  const b = readBundle(bundlePath), r = readReceipt(api, b, receiptPath); if (r.status !== 'saved') fail('WORKFLOW_SAVED_RECEIPT_REQUIRED');
  const draft = await current(api, b.payload.id); if (!same(stateOf(draft), r.savedState)) fail('WORKFLOW_CLOUD_CHANGED_INSPECT_AGAIN');
  await dependencies(api, b); r.releaseBefore = draft.releases.map(row => row.version); r.status = 'publish-pending'; rewriteJson(receiptPath, r);
  try {
    const result = await api.request('POST', endpoint(b.payload.id) + '/publish', { version: draft.version });
    await verifyRelease(api, b, result.publishedVersion); const after = await current(api, r.id);
    if (after.version !== draft.version + 1 || after.draftVersion !== draft.draftVersion || after.releases.length !== draft.releases.length + 1 || !same(after.releases.slice(0, -1), draft.releases) || after.publishedVersion !== result.publishedVersion || after.enabled !== draft.enabled || after.auto !== draft.auto || !matchesPayload(after, b.payload)) fail('WORKFLOW_READBACK_MISMATCH');
    r.releaseVersion = result.publishedVersion; r.status = 'published'; r.publishedState = stateOf(after); rewriteJson(receiptPath, r); return r;
  } catch (error) { r.status = 'publish-unknown'; rewriteJson(receiptPath, r); throw error; }
}
export async function enableSkill(api, bundlePath, receiptPath) {
  const b = readBundle(bundlePath), r = readReceipt(api, b, receiptPath); if (r.status !== 'published' || r.baseline !== null) fail('WORKFLOW_NEW_PUBLICATION_REQUIRED');
  const draft = await current(api, r.id); if (!same(stateOf(draft), r.publishedState)) fail('WORKFLOW_CLOUD_CHANGED_INSPECT_AGAIN');
  r.status = 'enable-pending'; rewriteJson(receiptPath, r);
  try {
    await api.request('POST', endpoint(b.payload.id) + '/configure', { version: draft.version, enabled: true }); const after = await current(api, b.payload.id);
    if (after.version !== draft.version + 1 || after.draftVersion !== draft.draftVersion || !same(after.releases, draft.releases) || !after.enabled || after.publishedVersion !== r.releaseVersion || after.auto !== draft.auto || !matchesPayload(after, b.payload)) fail('WORKFLOW_READBACK_MISMATCH');
    r.status = 'enabled'; r.publishedState = stateOf(after); rewriteJson(receiptPath, r); return r;
  } catch (error) { r.status = 'enable-unknown'; rewriteJson(receiptPath, r); throw error; }
}
export async function reconcile(api, bundlePath, receiptPath) {
  const b = readBundle(bundlePath), r = readReceipt(api, b, receiptPath), draft = await current(api, r.id);
  if (!matchesPayload(draft, b.payload)) fail('WORKFLOW_RECONCILE_MANUAL_REVIEW_REQUIRED');
  if (r.status.startsWith('save-') && draft.version === (r.baseline?.version ?? 0) + 1 && draft.draftVersion === (r.baseline?.draftVersion ?? 0) + 1 && draft.publishedVersion === (r.baseline?.publishedVersion ?? null) && draft.enabled === (r.baseline?.enabled ?? false) && draft.auto === (r.baseline?.auto ?? false)) { r.status = 'saved'; r.savedState = stateOf(draft); }
  else if (r.status.startsWith('publish-') && draft.version === r.savedState.version + 1 && draft.releases.length === r.releaseBefore.length + 1 && draft.releases.slice(0, -1).every((row, index) => row.version === r.releaseBefore[index]) && draft.publishedVersion === draft.releases.at(-1).version && draft.enabled === r.savedState.enabled && draft.auto === r.savedState.auto) { await verifyRelease(api, b, draft.publishedVersion); r.status = 'published'; r.releaseVersion = draft.publishedVersion; r.publishedState = stateOf(draft); }
  else if (r.status.startsWith('enable-') && draft.enabled && draft.version === r.publishedState.version + 1 && draft.publishedVersion === r.releaseVersion && draft.auto === r.publishedState.auto) { r.status = 'enabled'; r.publishedState = stateOf(draft); }
  else fail('WORKFLOW_RECONCILE_MANUAL_REVIEW_REQUIRED');
  rewriteJson(receiptPath, r); return r;
}
export async function verifyDelivery(api, bundlePath, receiptPath) {
  const b = readBundle(bundlePath), r = readReceipt(api, b, receiptPath); if (!['published', 'enabled', 'verified'].includes(r.status)) fail('WORKFLOW_PUBLISHED_RECEIPT_REQUIRED');
  const release = await verifyRelease(api, b, r.releaseVersion), draft = await current(api, r.id);
  if (!same(stateOf(draft), r.publishedState)) fail('WORKFLOW_CLOUD_CHANGED_INSPECT_AGAIN');
  const workspace = await api.request('GET', '/api/agent/workspace');
  if (typeof workspace.preferences?.skillsEnabled !== 'boolean') fail('WORKFLOW_HOST_INCOMPATIBLE');
  r.status = 'verified'; r.verified = { releaseVersion: release.version, filesHash: release.filesHash, enabled: draft.enabled, skillsEnabled: workspace.preferences.skillsEnabled, runnable: release.config.runnable, normalCatalogEligible: draft.enabled && workspace.preferences.skillsEnabled && release.config.runnable, actualSelection: 'not-evaluated', businessQuality: 'not-evaluated' };
  rewriteJson(receiptPath, r); return r;
}

const REMOTE = new Set(['checkout', 'inspect', 'save', 'publish', 'enable', 'verify', 'reconcile']);
const quotePS = value => "'" + value.replace(/'/g, "''") + "'";
function commandText(args) { const { command, options } = parseArgs(args), actual = [command, ...Object.entries(options).flatMap(([key, value]) => value === true ? ['--' + key] : ['--' + key, value])]; return '# 单步命令；执行前核对本次用户授权、目标与受保护连接。无自动下一步。\nSet-Location ' + quotePS(PROJECT) + '\n& node ' + quotePS(fileURLToPath(import.meta.url)) + ' ' + actual.map(quotePS).join(' ') + '\n'; }
export function stageCommand(args) {
  if (args[0] !== 'stage' || args[1] !== '--out' || !args[2]) fail('WORKFLOW_STAGE_USAGE');
  const actual = args.slice(3), { command, options } = parseArgs(actual);
  if (!REMOTE.has(command) || !options['command-file'] || options['command-file'] !== resolve(PROJECT, args[2])) fail('WORKFLOW_STAGE_COMMAND_FILE_REQUIRED');
  const path = resolve(PROJECT, args[2]); if (!path.endsWith('.txt')) fail('WORKFLOW_TXT_REQUIRED');
  mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, commandText(actual), { flag: 'wx' });
  return { command, commandFile: path, executed: false };
}
function requireCommandFile(args, path) { if (readFileSync(path, 'utf8') !== commandText(args)) fail('WORKFLOW_COMMAND_FILE_MISMATCH'); }
const OPTIONS = { init: ['source', 'id', 'title'], validate: ['source'], bundle: ['source', 'out'], checkout: ['connection', 'id', 'source'], inspect: ['connection', 'bundle', 'out'], save: ['connection', 'bundle', 'baseline', 'receipt', 'accept-diff'], publish: ['connection', 'bundle', 'receipt'], enable: ['connection', 'bundle', 'receipt'], verify: ['connection', 'bundle', 'receipt'], reconcile: ['connection', 'bundle', 'receipt'] };
for (const command of REMOTE) OPTIONS[command].push('command-file');
export function parseArgs(args) {
  const [command, ...rest] = args; if (!Object.hasOwn(OPTIONS, command)) fail('WORKFLOW_COMMAND_REQUIRED'); const options = {};
  for (let i = 0; i < rest.length; i++) { const name = rest[i].replace(/^--/, ''); if (!rest[i].startsWith('--') || !OPTIONS[command].includes(name) || name in options) fail('WORKFLOW_UNKNOWN_OPTION'); if (name === 'accept-diff') options[name] = true; else { if (!rest[i + 1] || rest[i + 1].startsWith('--')) fail('WORKFLOW_OPTION_VALUE_REQUIRED'); options[name] = rest[++i]; } }
  if (OPTIONS[command].filter(key => key !== 'accept-diff').some(key => !options[key])) fail('WORKFLOW_MISSING_OPTION');
  for (const key of ['source', 'out', 'bundle', 'baseline', 'receipt', 'connection', 'command-file']) if (options[key]) options[key] = resolve(PROJECT, options[key]);
  return { command, options };
}
function connection(path) {
  const full = resolve(path), rel = relative(join(PROJECT, 'private'), full);
  if (rel.startsWith('..') || isAbsolute(rel)) fail('WORKFLOW_CONNECTION_MUST_BE_PRIVATE');
  return createApi(json(full));
}
export async function main(args) {
  if (args[0] === 'stage') return stageCommand(args);
  const { command, options: o } = parseArgs(args);
  if (command === 'init') return initSource(o.source, o.id, o.title);
  if (command === 'validate') return validateSource(o.source);
  if (command === 'bundle') return bundleSource(o.source, o.out);
  requireCommandFile(args, o['command-file']);
  const api = connection(o.connection);
  if (command === 'checkout') return checkout(api, o.id, o.source);
  if (command === 'inspect') return inspect(api, o.bundle, o.out);
  if (command === 'save') return saveDraft(api, o.bundle, o.baseline, o.receipt, { acceptDiff: o['accept-diff'] === true });
  if (command === 'publish') return publishDraft(api, o.bundle, o.receipt);
  if (command === 'enable') return enableSkill(api, o.bundle, o.receipt);
  if (command === 'verify') return verifyDelivery(api, o.bundle, o.receipt);
  return reconcile(api, o.bundle, o.receipt);
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).then(result => console.log(JSON.stringify(['init', 'validate', 'bundle', 'checkout', 'stage'].includes(process.argv[2]) ? result : { id: result.id ?? null, status: result.status ?? 'inspected', candidateHash: result.candidateHash, verified: result.verified ?? null }, null, 2))).catch(error => { console.error(JSON.stringify({ error: /^WORKFLOW_[A-Z0-9_]+$/.test(error.message) ? error.message : error.code === 'assetVersionConflict' ? 'WORKFLOW_VERSION_CONFLICT_REBASE_REQUIRED' : 'WORKFLOW_FAILED_CHECK_INPUT_OR_RECEIPT' })); process.exitCode = 1; });
}

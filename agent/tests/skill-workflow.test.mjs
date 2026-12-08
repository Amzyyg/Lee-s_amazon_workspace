import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync, writeFileSync, mkdirSync, existsSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { SkillPackageStore, SKILL_DIRECTORIES } from '../src/skill-packages.mjs';
import { assetRoutes } from '../src/asset-routes.mjs';
import { createAgentServer } from '../src/server.mjs';
import { initSource, readSource, validateSource, bundleSource, readBundle, createApi, inspect, checkout, saveDraft, publishDraft, enableSkill, reconcile, verifyDelivery, parseArgs, stageCommand, main } from '../scripts/skill-workflow.mjs';
const read = path => JSON.parse(readFileSync(path, 'utf8'));
const write = (path, value) => writeFileSync(path, JSON.stringify(value, null, 2) + '\n');
function temp(t) { const path = mkdtempSync(join(process.env.PI_SCRATCH_DIR || tmpdir(), 'skill-workflow-test-')); t.after(() => rmSync(path, { force: true, recursive: true })); return path; }
function approve(source) {
 const authoring = read(join(source, 'authoring.json')); authoring.methodAuthority = 'package/SKILL.md'; write(join(source, 'authoring.json'), authoring);
 const review = read(join(source, 'review.json')); review.status = 'approved'; for (const key of Object.keys(review.checks)) review.checks[key] = true;
 review.cases = [{ name: 'missing-data', input: '数据不完整，请分析', expected: '说明缺口，不补零', kind: 'missing-data' }]; write(join(source, 'review.json'), review);
}
function candidate(root, id = 'sample') { const source = join(root, id + '-source'), bundle = join(root, id + '-candidate.json'); initSource(source, id, '离线样例'); approve(source); bundleSource(source, bundle); return { source, bundle }; }
function transport(t, root) {
 const store = new SkillPackageStore(join(root, 'host')), requests = [], host = { packages: store, validateGuide() {} };
 let lose = null, workspaceEnabled = true, racing = null;
 const api = createApi({ baseUrl: 'http://127.0.0.1:9999', protectedLoopback: true, headers: { 'X-Yfn-Agent-Key': 'fixture-not-a-real-secret' } }, async (url, options) => {
  const path = url.pathname, method = options.method, body = options.body ? JSON.parse(options.body) : undefined;
  requests.push({ method, path, body });
  if (racing && method !== 'GET') { const run = racing; racing = null; run(); }
  let status = 404, value = { error: 'notFound' };
  if (path === '/api/agent/workspace') { status = 200; value = { preferences: { skillsEnabled: workspaceEnabled } }; }
  else try { await assetRoutes({ pathname: path, method, req: { url: url.pathname + url.search }, res: {}, body: async () => body, json: (_res, s, v) => { status = s; value = v; }, sessions: host }); }
  catch (error) { status = error.status ?? 500; value = { error: error.code }; }
  if (lose === path && method !== 'GET') { lose = null; throw new Error('fixture response lost AFTER host commit'); }
  return new Response(JSON.stringify(value), { status });
 });
 return { store, api, requests, host, lose(path) { lose = path; }, race(fn) { racing = fn; }, setWorkspace(value) { workspaceEnabled = value; } };
}
async function saved(t, root) { const c = candidate(root), h = transport(t, root), baseline = join(root, 'baseline.json'), receipt = join(root, 'receipt.json'); await inspect(h.api, c.bundle, baseline); await saveDraft(h.api, c.bundle, baseline, receipt); return { ...c, ...h, baseline, receipt }; }

test('new source has fixed folders; isolated host round trip preserves original text and same ID', t => {
 const root = temp(t), { source } = candidate(root, 'roundtrip-copy');
 const text = '\n  完整原文\n\n' + 'SOP分支\n'.repeat(2000); writeFileSync(join(source, 'package', 'sops', 'original.md'), text);
 const result = validateSource(source); assert.equal(result.valid, true); assert.equal(result.businessQuality, 'not-evaluated');
 assert.equal(readFileSync(join(source, 'package', 'sops', 'original.md'), 'utf8'), text);
 for (const directory of SKILL_DIRECTORIES) assert.ok(existsSync(join(source, 'package', directory)));
 assert.throws(() => initSource(source, 'sample', 'Do not overwrite'), /WORKFLOW_SOURCE_EXISTS/);
});

test('bundle needs reviewed method and cases; execution dependency cannot be delivered', t => {
 const root = temp(t), source = join(root, 'source'), bundle = join(root, 'candidate.json'); initSource(source, 'sample', 'Sample');
 assert.throws(() => bundleSource(source, bundle), /WORKFLOW_REVIEW_REQUIRED/); approve(source);
 const cfg = join(source, 'package', 'skill.json'); write(cfg, { requiresExecution: true });
 assert.equal(validateSource(source).runnable, false); assert.throws(() => bundleSource(source, bundle), /WORKFLOW_NOT_DELIVERABLE/);
 write(cfg, { access: 'none', description: 'sample' }); bundleSource(source, bundle); assert.equal(readBundle(bundle).payload.id, 'sample');
 assert.throws(() => bundleSource(source, bundle), e => e.code === 'EEXIST');
});

test('invalid format, missing resources, external directories and non-UTF8 bytes fail locally', t => {
 const root = temp(t), { source } = candidate(root), path = join(source, 'package', 'SKILL.md'), original = readFileSync(path, 'utf8');
 writeFileSync(path, original + '\n[missing](references/missing.md)'); assert.throws(() => validateSource(source), /WORKFLOW_INVALID_SKILL_FORMAT/);
 writeFileSync(path, '# no sections'); assert.throws(() => validateSource(source), /WORKFLOW_INVALID_SKILL_FORMAT/);
 writeFileSync(path, original); mkdirSync(join(source, 'package', 'evals')); assert.throws(() => readSource(source), /WORKFLOW_INVALID_DIRECTORY/);
 rmSync(join(source, 'package', 'evals'), { recursive: true }); writeFileSync(join(source, 'package', 'references', 'bad.txt'), Buffer.from([0xff])); assert.throws(() => readSource(source));
});

test('links and private source folders are rejected before package reads', t => {
 const root = temp(t), source = join(root, 'source'), target = join(root, 'actual'); mkdirSync(target); symlinkSync(target, source, 'junction');
 assert.throws(() => initSource(source, 'sample', 'Sample'), /WORKFLOW_LINK_REJECTED/);
 assert.throws(() => initSource(join(root, 'private', 'source'), 'sample', 'Sample'), /WORKFLOW_PRIVATE_PATH_REJECTED/);
});

test('protected transport, header allowlist and redirect policy do not leak error bodies', async t => {
 assert.throws(() => createApi({ baseUrl: 'http://public.example', headers: { Cookie: 'fake' }, protectedLoopback: true }), /WORKFLOW_PROTECTED_TRANSPORT_REQUIRED/);
 assert.throws(() => createApi({ baseUrl: 'http://localhost:5091', headers: { Cookie: 'fake' }, protectedLoopback: true }), /WORKFLOW_PROTECTED_TRANSPORT_REQUIRED/);
 assert.throws(() => createApi({ baseUrl: 'https://user:password@example.com', headers: { Cookie: 'fake' } }), /WORKFLOW_INVALID_BASE_URL/);
 assert.throws(() => createApi({ baseUrl: 'https://example.com', headers: { Authorization: 'fake' } }), /WORKFLOW_INVALID_FIELDS/);
 const api = createApi({ baseUrl: 'https://offline.invalid', headers: { Cookie: 'fake' } }, async (_url, options) => { assert.equal(options.redirect, 'error'); return new Response('SENSITIVE_RAW_BODY', { status: 500 }); });
 await assert.rejects(api.request('GET', '/api/agent/assets/skills'), /WORKFLOW_HTTP_500/);
 await assert.rejects(api.request('GET', '/api/agent/settings'), /WORKFLOW_ENDPOINT_REJECTED/);
});

test('candidate hashes reject edits; endpoint absence cannot be mistaken for an empty asset store', async t => {
 const root = temp(t), c = candidate(root), b = read(c.bundle); b.payload.files['SKILL.md'] += '\nchanged'; write(c.bundle, b); assert.throws(() => readBundle(c.bundle), /WORKFLOW_CANDIDATE_CHANGED/);
 const c2 = candidate(root, 'other'), api = createApi({ baseUrl: 'https://offline.invalid', headers: { Cookie: 'fake' } }, async () => new Response('{}', { status: 404 }));
 await assert.rejects(inspect(api, c2.bundle, join(root, 'base.json')), /WORKFLOW_HTTP_404/);
});

test('new Skill save -> publication -> explicit enable -> verified readback uses real asset routes', async t => {
 const root = temp(t), h = await saved(t, root); assert.equal(h.store.current('sample').enabled, false); assert.equal(h.store.current('sample').publishedVersion, null);
 await publishDraft(h.api, h.bundle, h.receipt); assert.equal(h.store.current('sample').enabled, false);
 await enableSkill(h.api, h.bundle, h.receipt); const result = await verifyDelivery(h.api, h.bundle, h.receipt);
 assert.equal(result.verified.normalCatalogEligible, true); assert.equal(result.verified.actualSelection, 'not-evaluated');
 assert.equal(h.requests.filter(row => row.path.endsWith('/publish')).length, 1);
 assert.deepEqual(h.store.export('sample', 1).files, readBundle(h.bundle).payload.files);
});

test('workspace total switch is checked, never enabled silently', async t => {
 const root = temp(t), h = await saved(t, root); await publishDraft(h.api, h.bundle, h.receipt); await enableSkill(h.api, h.bundle, h.receipt); h.setWorkspace(false);
 const result = await verifyDelivery(h.api, h.bundle, h.receipt); assert.equal(result.verified.normalCatalogEligible, false);
 assert.ok(h.requests.filter(row => row.path === '/api/agent/workspace').every(row => row.method === 'GET'));
});

test('cloud checkout and update preserve enabled state, legacy auto flag and old exact releases', async t => {
 const root = temp(t), h = await saved(t, root); await publishDraft(h.api, h.bundle, h.receipt); await enableSkill(h.api, h.bundle, h.receipt);
 const first = h.store.export('sample', 1), old = h.store.current('sample'); h.store.configure('sample', { version: old.version, enabled: true, auto: true });
 const source = join(root, 'updated'); await checkout(h.api, 'sample', source); approve(source); writeFileSync(join(source, 'package', 'references', 'new.md'), 'new');
 const bundle = join(root, 'new.json'), base = join(root, 'new-base.json'), receipt = join(root, 'new-receipt.json'); bundleSource(source, bundle); const info = await inspect(h.api, bundle, base); assert.equal(info.baseMatches, true);
 await saveDraft(h.api, bundle, base, receipt); await publishDraft(h.api, bundle, receipt); assert.equal(h.store.current('sample').enabled, true); assert.equal(h.store.current('sample').auto, true);
 assert.equal(h.store.current('sample').publishedVersion, 2); assert.deepEqual(h.store.export('sample', 1), first);
 await assert.rejects(enableSkill(h.api, bundle, receipt), /WORKFLOW_NEW_PUBLICATION_REQUIRED/);
 assert.ok(h.requests.every(row => !row.path.includes('/sessions') && !row.path.includes('/roles')));
});

test('cloud unpublished edits, missing base and removed files require explicit reviewed diff', async t => {
 const root = temp(t), h = await saved(t, root); await publishDraft(h.api, h.bundle, h.receipt);
 let draft = h.store.draft('sample'); h.store.save({ title: draft.title, source: draft.source, version: draft.version, files: { ...draft.files, 'references/cloud-only.md': 'unpublished web edit' } }, draft.id);
 const base = join(root, 'new-base.json'), receipt = join(root, 'new-receipt.json'); const view = await inspect(h.api, h.bundle, base); assert.equal(view.state.hasUnpublishedChanges, true); assert.ok(view.diff.some(row => row.state === 'removed'));
 await assert.rejects(saveDraft(h.api, h.bundle, base, receipt), /WORKFLOW_EXPLICIT_DIFF_ACCEPTANCE_REQUIRED/); assert.equal(h.store.draft('sample').files['references/cloud-only.md'], 'unpublished web edit');
 await saveDraft(h.api, h.bundle, base, receipt, { acceptDiff: true }); assert.equal(h.store.current('sample').publishedVersion, 1);
 assert.equal(h.store.export('sample', 1).files['SKILL.md'], readBundle(h.bundle).payload.files['SKILL.md']);
});

test('fresh baseline changes and in-flight optimistic concurrency conflicts never overwrite', async t => {
 const root = temp(t), h = await saved(t, root), base = join(root, 'new-base.json'), receipt = join(root, 'new-receipt.json'); await inspect(h.api, h.bundle, base);
 let p = h.store.draft('sample'); h.store.save({ title: p.title, source: p.source, version: p.version, files: { ...p.files, 'references/race.md': 'newer' } }, p.id);
 await assert.rejects(saveDraft(h.api, h.bundle, base, receipt, { acceptDiff: true }), /WORKFLOW_CLOUD_CHANGED_INSPECT_AGAIN/);
 const base2 = join(root, 'base2.json'); await inspect(h.api, h.bundle, base2);
 h.race(() => { const v = h.store.current('sample'); h.store.configure('sample', { version: v.version, enabled: false }); });
 await assert.rejects(saveDraft(h.api, h.bundle, base2, receipt, { acceptDiff: true }), /WORKFLOW_VERSION_CONFLICT_REBASE_REQUIRED/);
 assert.equal(h.store.draft('sample').files['references/race.md'], 'newer'); assert.equal(read(receipt).status, 'save-unknown');
});

test('lost save response is reconciled by GETs; same receipt cannot repeat the write', async t => {
 const root = temp(t), c = candidate(root), h = transport(t, root), base = join(root, 'base.json'), receipt = join(root, 'receipt.json'); await inspect(h.api, c.bundle, base); h.lose('/api/agent/assets/skills');
 await assert.rejects(saveDraft(h.api, c.bundle, base, receipt), /WORKFLOW_WRITE_OUTCOME_UNKNOWN_RECONCILE_FIRST/); const before = h.requests.length;
 const result = await reconcile(h.api, c.bundle, receipt); assert.equal(result.status, 'saved'); assert.ok(h.requests.slice(before).every(row => row.method === 'GET'));
 await assert.rejects(saveDraft(h.api, c.bundle, base, receipt), /WORKFLOW_CLOUD_CHANGED_INSPECT_AGAIN/); assert.equal(h.store.current('sample').draftVersion, 1);
});

test('lost publish response cannot double-publish and is reconciled by exact new release', async t => {
 const root = temp(t), h = await saved(t, root); h.lose('/api/agent/assets/skills/sample/publish');
 await assert.rejects(publishDraft(h.api, h.bundle, h.receipt), /WORKFLOW_WRITE_OUTCOME_UNKNOWN_RECONCILE_FIRST/);
 await assert.rejects(publishDraft(h.api, h.bundle, h.receipt), /WORKFLOW_SAVED_RECEIPT_REQUIRED/);
 const result = await reconcile(h.api, h.bundle, h.receipt); assert.equal(result.status, 'published'); assert.equal(result.releaseVersion, 1);
 assert.equal(h.store.current('sample').releases.length, 1);
});

test('lost enable response can be reconciled without changing unrelated state', async t => {
 const root = temp(t), h = await saved(t, root); await publishDraft(h.api, h.bundle, h.receipt); h.lose('/api/agent/assets/skills/sample/configure');
 await assert.rejects(enableSkill(h.api, h.bundle, h.receipt), /WORKFLOW_WRITE_OUTCOME_UNKNOWN_RECONCILE_FIRST/);
 const result = await reconcile(h.api, h.bundle, h.receipt); assert.equal(result.status, 'enabled'); assert.equal(h.store.current('sample').version, 3);
});

test('stale publication, absent collaborators and invalid guide cannot silently become usable', async t => {
 const root = temp(t), h = await saved(t, root), v = h.store.current('sample'); h.store.configure('sample', { version: v.version, enabled: false });
 await assert.rejects(publishDraft(h.api, h.bundle, h.receipt), /WORKFLOW_CLOUD_CHANGED_INSPECT_AGAIN/);
 const c = candidate(root, 'dependent'); write(join(c.source, 'package', 'skill.json'), { collaborators: ['missing'] }); const b = join(root, 'dependent2.json'); bundleSource(c.source, b);
 await assert.rejects(inspect(h.api, b, join(root, 'dep-base.json')), /WORKFLOW_COLLABORATOR_UNAVAILABLE/);
 const c2 = candidate(root, 'guide'); write(join(c2.source, 'package', 'skill.json'), { guides: [{ kind: 'method', id: 'absent', version: 1 }] }); const b2 = join(root, 'guide2.json'); bundleSource(c2.source, b2);
 const base = join(root, 'guide-base.json'), receipt = join(root, 'guide-receipt.json'); await inspect(h.api, b2, base); await saveDraft(h.api, b2, base, receipt);
 h.host.validateGuide = () => { const error = new Error('fixture guide absent'); error.status = 409; throw error; }; await assert.rejects(publishDraft(h.api, b2, receipt), /WORKFLOW_VERSION_CONFLICT_REBASE_REQUIRED/); assert.equal(h.store.current('guide').publishedVersion, null);
});

test('CLI staging generates exactly one nonsecret command and rejects changed execution parameters', async t => {
 const root = temp(t), path = join(root, 'step.txt'), args = ['inspect', '--connection', 'private/agent/skill-delivery.json', '--bundle', join(root, "candidate's.json"), '--out', join(root, 'base.json'), '--command-file', path];
 assert.throws(() => parseArgs(['publish', '--connection', 'private/agent/c.json', '--bundle', 'b.json', '--receipt', 'r.json']), /WORKFLOW_MISSING_OPTION/);
 const result = stageCommand(['stage', '--out', path, ...args]); assert.equal(result.executed, false); const text = readFileSync(path, 'utf8'); assert.ok(text.includes("candidate''s.json")); assert.ok(text.includes("'--command-file'")); assert.equal(text.match(/& node/g).length, 1);
 await assert.rejects(main([...args.slice(0, -2), '--command-file', path, '--receipt', 'extra']), /WORKFLOW_UNKNOWN_OPTION/);
 await assert.rejects(main(args.map(value => value.endsWith('base.json') ? join(root, 'other.json') : value)), /WORKFLOW_COMMAND_FILE_MISMATCH/);
 assert.throws(() => stageCommand(['stage', '--out', path, ...args]), e => e.code === 'EEXIST');
});

test('actual temporary loopback HTTP server authenticates and completes asset-only delivery without model calls', async t => {
 const root = temp(t), c = candidate(root), key = 'offline-internal-key-'.repeat(3); let modelCalls = 0;
 const { server } = createAgentServer({ directory: join(root, 'runtime'), internalKey: key, businessClient: null, researchClient: null, workbenchClient: null, runner: async () => { modelCalls++; throw new Error('No models allowed'); } });
 await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
 t.after(() => new Promise(resolve => { server.closeAllConnections(); server.close(resolve); }));
 const baseUrl = 'http://127.0.0.1:' + server.address().port;
 const wrong = createApi({ baseUrl, protectedLoopback: true, headers: { 'X-Yfn-Agent-Key': 'wrong' } });
 await assert.rejects(inspect(wrong, c.bundle, join(root, 'wrong.json')), /WORKFLOW_HTTP_401/);
 const api = createApi({ baseUrl, protectedLoopback: true, headers: { 'X-Yfn-Agent-Key': key } });
 const base = join(root, 'http-baseline.json'), receipt = join(root, 'http-receipt.json');
 await inspect(api, c.bundle, base); await saveDraft(api, c.bundle, base, receipt); await publishDraft(api, c.bundle, receipt); await enableSkill(api, c.bundle, receipt);
 const result = await verifyDelivery(api, c.bundle, receipt); assert.equal(result.verified.normalCatalogEligible, true); assert.equal(modelCalls, 0);
 assert.equal(result.verified.businessQuality, 'not-evaluated');
});

test('receipt ID tampering is rejected before any request or unrelated mutation', async t => {
 const root = temp(t), h = await saved(t, root), receipt = read(h.receipt); receipt.id = 'unrelated'; write(h.receipt, receipt);
 const before = h.requests.length;
 await assert.rejects(publishDraft(h.api, h.bundle, h.receipt), /WORKFLOW_RECEIPT_MISMATCH/);
 await assert.rejects(enableSkill(h.api, h.bundle, h.receipt), /WORKFLOW_RECEIPT_MISMATCH/);
 await assert.rejects(reconcile(h.api, h.bundle, h.receipt), /WORKFLOW_RECEIPT_MISMATCH/);
 await assert.rejects(verifyDelivery(h.api, h.bundle, h.receipt), /WORKFLOW_RECEIPT_MISMATCH/);
 assert.equal(h.requests.length, before); assert.equal(h.store.current('sample').publishedVersion, null);
});

test('relative CLI paths and generated TXT have one project-root meaning from another cwd', t => {
 const root = temp(t), c = candidate(root), project = fileURLToPath(new URL('../../', import.meta.url));
 const args = ['inspect', '--connection', 'private/agent/connection.json', '--bundle', 'tmp/candidate.json', '--out', 'tmp/base.json', '--command-file', join(root, 'step.txt')];
 const before = parseArgs(args), previous = process.cwd();
 try { process.chdir(root); assert.deepEqual(parseArgs(args), before); stageCommand(['stage', '--out', join(root, 'step.txt'), ...args]); }
 finally { process.chdir(previous); }
 assert.ok(before.options.connection.startsWith(project.replace(/[\\/]$/, '')));
 const text = readFileSync(join(root, 'step.txt'), 'utf8'); assert.ok(text.includes(before.options.bundle)); assert.ok(text.includes(before.options.connection));
 const result = spawnSync(process.execPath, [fileURLToPath(new URL('../scripts/skill-workflow.mjs', import.meta.url)), 'validate', '--source', c.source], { cwd: root, encoding: 'utf8' });
 assert.equal(result.status, 0, result.stderr); assert.equal(JSON.parse(result.stdout).valid, true);
});

test('noncanonical title or source is rejected before cloud save and cannot create unknown commits', t => {
 const root = temp(t); assert.throws(() => initSource(join(root, 'bad'), 'sample', ' Sample '), /WORKFLOW_INVALID_ID_TITLE/);
 const c = candidate(root), path = join(c.source, 'authoring.json'), authoring = read(path);
 write(path, { ...authoring, title: ' Sample ' }); assert.throws(() => validateSource(c.source), /WORKFLOW_INVALID_AUTHORING/);
 write(path, { ...authoring, source: ' development ' }); assert.throws(() => bundleSource(c.source, join(root, 'bad.json')), /WORKFLOW_INVALID_AUTHORING/);
 assert.equal(existsSync(join(root, 'bad.json')), false);
});

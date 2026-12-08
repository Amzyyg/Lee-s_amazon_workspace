import { createHash, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { LIBRARY_CONTENT_LIMITS, libraryPrompt } from '../src/library.mjs';
import { readJson } from '../src/storage.mjs';

const AGENT = fileURLToPath(new URL('../', import.meta.url));
const PROJECT = path.resolve(AGENT, '..');
const PRIVATE = path.join(PROJECT, 'private/agent');
const BACKUPS = path.join(PRIVATE, 'import-backups');
export const SOURCE_PATH = path.join(PROJECT, 'docs/agent/methods/单ASIN诊断SOP-讨论整合版.mmd');
export const BUNDLE_DIR = path.join(AGENT, 'resources/single-asin-sop');
export const SOURCE_ID = 'local-methodology:single-asin-diagnosis-complete';
export const TITLE = '单ASIN诊断｜完整SOP';
const OPEN = '```mermaid\n', CLOSE = '\n```';
const hash = value => createHash('sha256').update(value).digest('hex');
const requireThat = (condition, code) => { if (!condition) throw new Error(code); };
const nonblank = text => text.split(/\r?\n/).filter(line => line.trim().length > 0);
const introduction = `# ${TITLE}
完整使用以下方法，不用摘要、旧方法或部分节点替代。按00–24及适用分支下钻，区分事实、假设、正向证据、反向核查和未知边界，引用实际证据。
仅使用宿主本轮已授权的只读工具，不新增SQL/Shell/文件工具，不执行广告、价格、采集或付费调用。普通会话选Skill仍无经营工具；工作台授权不等于可任意查库。
原文的本地文件、协作模型、维护进度及“未实践”等注记属于文档来源/人工参考，不授予额外能力，也不禁止本次已授权的经营只读调查。没有查询过不能称已核实；人工动作不是Agent执行步骤。
以下MMD全文逐字符保留，原始文件另有逐字节快照。方法版本v0.3；字段契约及实际经营效果仍待用户后续验证。
`;

export function extractMermaid(content) {
  const start = content.indexOf(OPEN);
  requireThat(start >= 0 && content.endsWith(CLOSE), 'SKILL_MERMAID_BLOCK_INVALID');
  return content.slice(start + OPEN.length, -CLOSE.length);
}

export function createBundle(raw = readFileSync(SOURCE_PATH)) {
  const source = raw.toString('utf8');
  requireThat(Buffer.from(source, 'utf8').equals(raw), 'SOURCE_UTF8_NOT_LOSSLESS');
  requireThat((source.match(/^flowchart TB$/gm) ?? []).length === 1 && !source.includes('```'), 'SOURCE_NOT_SINGLE_RAW_FLOWCHART');
  const content = introduction + '\n' + OPEN + source + CLOSE;
  requireThat(content.length <= LIBRARY_CONTENT_LIMITS.skills, `FULL_SKILL_EXCEEDS_${LIBRARY_CONTENT_LIMITS.skills}_NO_TRUNCATION`);
  requireThat(extractMermaid(content) === source, 'SOURCE_TEXT_CHANGED');
  const body = source.split('\n').filter(line => !line.trimStart().startsWith('%%')).join('\n');
  const nodes = new Set([...body.matchAll(/\b([A-Z][A-Z0-9_]*)\s*(?:\["|\{")/g)].map(m => m[1]).filter(id => !/^SEC\d+$/.test(id))).size;
  const stages = (body.match(/^\s*subgraph SEC\d+\[/gm) ?? []).length;
  let edges = 0;
  for (const line of body.split('\n')) if (/^\s*[A-Z][A-Z0-9_]*\s+(-->|-\.->)/.test(line)) edges += (line.replace(/\|[^|]*\|/g, '').match(/-->|-\.->/g) ?? []).length;
  const manifest = {
    schemaVersion: 1, sourceId: SOURCE_ID, methodVersion: 'v0.3',
    sourcePath: path.relative(PROJECT, SOURCE_PATH).replaceAll('\\', '/'),
    sourceSha256: hash(raw), originalCharacters: source.length, originalBytes: raw.length,
    contentCharacters: content.length, contentBytes: Buffer.byteLength(content), contentLimit: LIBRARY_CONTENT_LIMITS.skills,
    contentSha256: hash(content), preservedNonblankLines: nonblank(source).length,
    nodes, edges, stages,
    transformation: 'None inside the Mermaid block: preserve complete source text, blank lines, indentation, comments, nodes, conditions, formulas, edges and styles. Snapshot is byte-for-byte identical.',
  };
  const payload = {
    title: TITLE,
    summary: `完整v0.3：${stages}分区、${nodes}节点、${edges}连接；含时间线、双层词分析、利润桥、正反证据、人工参考。只读分析，不自动执行；全文非摘要，显式选用。`,
    content,
    source: `${SOURCE_ID}; MMD SHA256=${manifest.sourceSha256}; 用户确认的本地方法全文快照`,
    scopeMode: 'workspace',
  };
  return { raw, source, payload, manifest };
}

export function verifyBundle() {
  const bundle = createBundle();
  requireThat(readFileSync(path.join(BUNDLE_DIR, '原始流程.mmd')).equals(bundle.raw), 'RAW_SNAPSHOT_CHANGED');
  requireThat(readFileSync(path.join(BUNDLE_DIR, 'SKILL.md'), 'utf8') === bundle.payload.content + '\n', 'SKILL_ARTIFACT_CHANGED');
  requireThat(JSON.stringify(readJson(path.join(BUNDLE_DIR, 'manifest.json'), null)) === JSON.stringify(bundle.manifest), 'MANIFEST_CHANGED');
  return bundle;
}

function build() {
  const bundle = createBundle();
  mkdirSync(BUNDLE_DIR, { recursive: true });
  writeFileSync(path.join(BUNDLE_DIR, '原始流程.mmd'), bundle.raw);
  writeFileSync(path.join(BUNDLE_DIR, 'SKILL.md'), bundle.payload.content + '\n', 'utf8');
  writeFileSync(path.join(BUNDLE_DIR, 'manifest.json'), JSON.stringify(bundle.manifest, null, 2) + '\n');
  verifyBundle();
  console.log(JSON.stringify({ ok: true, action: 'build', ...bundle.manifest }));
}

function guardFiles() {
  const result = {};
  for (const dir of [PRIVATE, path.join(PRIVATE, 'sessions')]) {
    if (!existsSync(dir)) continue;
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (!entry.isFile() || !entry.name.endsWith('.json') || (dir === PRIVATE && entry.name === 'skills.json')) continue;
      const full = path.join(dir, entry.name);
      result[path.relative(PRIVATE, full).replaceAll('\\', '/')] = hash(readFileSync(full));
    }
  }
  return Object.fromEntries(Object.entries(result).sort(([a], [b]) => a.localeCompare(b)));
}

function localClient() {
  const runtime = readJson(path.join(PRIVATE, 'runtime.json'), null);
  requireThat(runtime?.port === 5091 && typeof runtime.internalKey === 'string' && runtime.internalKey.length >= 32, 'LOCAL_RUNTIME_INVALID');
  return async (suffix, method = 'GET', data) => {
    const response = await fetch(`http://127.0.0.1:5091/api/agent${suffix}`, {
      method, headers: { 'x-yfn-agent-key': runtime.internalKey, 'content-type': 'application/json' },
      ...(data === undefined ? {} : { body: JSON.stringify(data) }), signal: AbortSignal.timeout(15000),
    });
    // Never print response bodies, runtime values, request headers or private records on failure.
    requireThat(response.ok, `LOCAL_AGENT_HTTP_${response.status}`);
    try { return await response.json(); } catch { throw new Error('LOCAL_AGENT_RESPONSE_INVALID'); }
  };
}

async function idle(api) {
  const health = await api('/health');
  requireThat(health.textSkills === true && health.libraryManagement === true, 'LOCAL_LIBRARY_UNAVAILABLE');
  const state = await api('/sessions');
  requireThat(Array.isArray(state.sessions) && state.sessions.every(item => item.state === 'idle'), 'LOCAL_AGENT_NOT_IDLE');
  return state.sessions.length;
}

async function preflight() {
  const bundle = verifyBundle(), api = localClient();
  const sessions = await idle(api);
  const listed = await api('/library/skills');
  requireThat(Array.isArray(listed.items), 'SKILL_LIST_INVALID');
  const storeFile = path.join(PRIVATE, 'skills.json');
  const store = readJson(storeFile, { schemaVersion: 1, entries: [] });
  requireThat(store.schemaVersion === 1 && Array.isArray(store.entries), 'SKILL_STORE_INVALID');
  mkdirSync(BACKUPS, { recursive: true, mode: 0o700 });
  const id = randomUUID();
  if (existsSync(storeFile)) writeFileSync(path.join(BACKUPS, `${id}.skills.json`), readFileSync(storeFile), { flag: 'wx', mode: 0o600 });
  const record = { id, createdAt: new Date().toISOString(), sourceSha256: bundle.manifest.sourceSha256, guards: guardFiles(), skills: store, sessions };
  writeFileSync(path.join(BACKUPS, `${id}.checkpoint.json`), JSON.stringify(record, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
  console.log(JSON.stringify({ ok: true, action: 'preflight', checkpointId: id, sessions, previousSkillIds: listed.items.length, previousVersions: store.entries.length, protectedFiles: Object.keys(record.guards).length, businessQueries: 0, realModelCalls: 0 }));
}

async function importOnline(id) {
  requireThat(process.argv.includes('--confirm'), 'IMPORT_REQUIRES_CONFIRM');
  requireThat(typeof id === 'string' && /^[0-9a-f-]{36}$/.test(id), 'CHECKPOINT_ID_REQUIRED');
  const checkpoint = readJson(path.join(BACKUPS, `${id}.checkpoint.json`), null);
  const bundle = verifyBundle(), api = localClient();
  requireThat(checkpoint?.id === id && checkpoint.sourceSha256 === bundle.manifest.sourceSha256, 'CHECKPOINT_SOURCE_MISMATCH');
  await idle(api);
  requireThat(JSON.stringify(guardFiles()) === JSON.stringify(checkpoint.guards), 'PROTECTED_STATE_CHANGED_RECONCILE_BEFORE_IMPORT');
  const before = readJson(path.join(PRIVATE, 'skills.json'), { schemaVersion: 1, entries: [] });
  requireThat(JSON.stringify(before) === JSON.stringify(checkpoint.skills), 'SKILLS_CHANGED_RECONCILE_BEFORE_IMPORT');
  const list = await api('/library/skills');
  requireThat(Array.isArray(list.items), 'SKILL_LIST_INVALID');
  const matches = list.items.filter(item => typeof item.source === 'string' && item.source.startsWith(SOURCE_ID + ';'));
  requireThat(matches.length <= 1, 'MULTIPLE_SOURCE_MATCHES');
  requireThat(!list.items.some(item => item.title === TITLE && !matches.some(match => match.id === item.id)), 'TITLE_ALREADY_USED_RECONCILE');
  let target = matches[0] ?? null;
  if (target) {
    requireThat(['title', 'summary', 'content', 'source'].every(key => target[key] === bundle.payload[key]), 'EXISTING_SOURCE_DIFFERS_VERSIONED_DECISION_REQUIRED');
    requireThat(target.status !== 'retired', 'EXISTING_SKILL_RETIRED_NO_AUTOMATIC_REACTIVATION');
  }
  let wrote = false;
  // No mutation is automatically retried after an unknown result. Reconcile the stable source ID first.
  if (!target) { target = await api('/library/skills', 'POST', bundle.payload); wrote = true; }
  if (target.status === 'draft') { target = await api(`/library/skills/${encodeURIComponent(target.id)}/activate`, 'POST', { version: target.version }); wrote = true; }
  const readback = await api('/library/skills');
  const selected = readback.items.find(item => item.id === target.id);
  requireThat(selected?.status === 'active' && selected.scope === null && selected.version === target.version, 'ACTIVE_READBACK_MISMATCH');
  requireThat(['title', 'summary', 'content', 'source'].every(key => selected[key] === bundle.payload[key]), 'FULL_CONTENT_READBACK_MISMATCH');
  const after = readJson(path.join(PRIVATE, 'skills.json'), null);
  requireThat(JSON.stringify(after.entries.slice(0, before.entries.length)) === JSON.stringify(before.entries), 'PREVIOUS_SKILL_VERSIONS_CHANGED');
  requireThat(JSON.stringify(guardFiles()) === JSON.stringify(checkpoint.guards), 'PROTECTED_STATE_CHANGED_AFTER_IMPORT');
  const prompt = libraryPrompt('仅核对资料拼接，不调用模型。', [], [selected]);
  const encoded = prompt.split('\n').find(line => line.startsWith('{"memories":'));
  requireThat(JSON.parse(encoded).skills[0].content === bundle.payload.content, 'PROMPT_CONTENT_MISMATCH');
  const previousEntriesPreserved = list.items.filter(item => item.id !== selected.id).every(item => JSON.stringify(readback.items.find(next => next.id === item.id)) === JSON.stringify(item));
  requireThat(previousEntriesPreserved, 'OTHER_LATEST_SKILLS_CHANGED');
  const receipt = {
    ok: true, importedAt: new Date().toISOString(), action: wrote ? 'created-or-activated' : 'already-present',
    id: selected.id, version: selected.version, status: selected.status, scope: selected.scope, title: selected.title,
    methodVersion: bundle.manifest.methodVersion, contentCharacters: selected.content.length, contentSha256: hash(selected.content),
    sourceSha256: bundle.manifest.sourceSha256, nodes: bundle.manifest.nodes, edges: bundle.manifest.edges, stages: bundle.manifest.stages,
    previousSkillIds: list.items.length, previousStoredVersions: before.entries.length, preservedPreviousVersions: true,
    otherLatestSkillsPreserved: true, protectedFilesPreserved: Object.keys(checkpoint.guards).length,
    importedVia: 'authenticated loopback management API', realModelCalls: 0, businessQueries: 0, cloudOperations: 0,
    automaticallySelected: false, offlineSdkTransportVerifiedSeparately: true,
  };
  writeFileSync(path.join(BUNDLE_DIR, 'import-receipt.json'), JSON.stringify(receipt, null, 2) + '\n');
  console.log(JSON.stringify(receipt));
}

const entry = process.argv[1] ? realpathSync(process.argv[1]) : null;
if (entry === realpathSync(fileURLToPath(import.meta.url))) {
  try {
    const action = process.argv[2];
    if (action === 'build') build();
    else if (action === 'verify') console.log(JSON.stringify({ ok: true, action, ...verifyBundle().manifest }));
    else if (action === 'preflight') await preflight();
    else if (action === 'import') await importOnline(process.argv[process.argv.indexOf('--checkpoint') + 1]);
    else throw new Error('USAGE: build | verify | preflight | import --confirm --checkpoint ID');
  } catch (error) {
    // Fixed codes only: never echo private parsing errors, failed assertions or response bodies.
    const code = error instanceof Error && /^[A-Z0-9_: |=-]+$/.test(error.message) ? error.message : 'LOCAL_SKILL_OPERATION_FAILED_NO_AUTOMATIC_RETRY';
    console.error(code); process.exitCode = 1;
  }
}
